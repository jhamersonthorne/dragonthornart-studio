import express from 'express';
import multer from 'multer';
import { v2 as cloudinary } from 'cloudinary';
import crypto from 'crypto';
import PDFDocument from 'pdfkit';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
const upload = multer({ storage: multer.memoryStorage() });
const PORT = process.env.PORT || 3000;

// --- CONFIGURATION ---
const SHOPIFY_API_KEY = process.env.SHOPIFY_API_KEY;
const SHOPIFY_API_SECRET = process.env.SHOPIFY_API_SECRET;
const SCOPES = 'write_products,read_products,write_publications,read_publications,write_files,read_files';
const HOST = process.env.HOST || 'https://onrender.com';

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// In-memory store para sa tokens (i-upgrade sa Postgres/Redis kung marami nang public users)
const shopTokens = new Map();

// --- MIDDLEWARE PARA SA RAW BODY (GDPR HMAC VERIFICATION) ---
app.use(express.json({
  verify: (req, res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: true }));

// --- 1. SHOPIFY APP STORE REQUIRED PAGES (/privacy & /support) ---
app.get('/privacy', (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html lang="en">
    <head><title>Privacy Policy - DragonThornArt Studio</title><meta name="viewport" content="width=device-width, initial-scale=1"></head>
    <body style="font-family: sans-serif; max-width: 700px; margin: 40px auto; padding: 20px; line-height: 1.6;">
      <h1>Privacy Policy</h1>
      <p><strong>Effective Date:</strong> December 2026</p>
      <p>DragonThornArt Studio ("we", "our", or "us") respects your privacy. This policy explains how we handle data when you install and use our Shopify application.</p>
      <h3>1. Data We Collect</h3>
      <p>We only collect your Shopify store domain, OAuth access token, and the artwork files/metadata you voluntarily upload to generate product listings, mockups, and commercial licenses.</p>
      <h3>2. How We Use Data</h3>
      <p>Your data is used strictly to upload watermarked previews and digital/POD product listings to your connected Shopify store via Cloudinary and the Shopify Admin API. We do not sell or share your data with third parties.</p>
      <h3>3. Data Retention & Deletion</h3>
      <p>Upon uninstalling the app or receiving a GDPR redaction request, store tokens and associated session data are purged.</p>
      <p>Contact: <a href="mailto:support@dragonthornart.com">support@dragonthornart.com</a></p>
    </body>
    </html>
  `);
});

app.get('/support', (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html lang="en">
    <head><title>Support - DragonThornArt Studio</title><meta name="viewport" content="width=device-width, initial-scale=1"></head>
    <body style="font-family: sans-serif; max-width: 700px; margin: 40px auto; padding: 20px; line-height: 1.6;">
      <h1>DragonThornArt Studio Support</h1>
      <p>Need help publishing your digital PNG designs or Print-on-Demand (POD) mockups to Shopify?</p>
      <ul>
        <li><strong>Supported File Format:</strong> High-resolution PNG (4500x5400 px recommended)</li>
        <li><strong>Included Features:</strong> Automatic Tiled Watermarking, T-Shirt/Hoodie/Mug/Cap Mockups, Commercial License PDF, and Instant Online Store Publishing.</li>
        <li><strong>Email Support:</strong> <a href="mailto:support@dragonthornart.com">support@dragonthornart.com</a> (Response within 24 hours)</li>
      </ul>
    </body>
    </html>
  `);
});

// --- 2. SHOPIFY MANDATORY GDPR WEBHOOKS ---
function verifyShopifyWebhook(req, res, next) {
  const hmacHeader = req.get('X-Shopify-Hmac-Sha256');
  if (!hmacHeader || !req.rawBody || !SHOPIFY_API_SECRET) {
    return res.status(401).send('Unauthorized');
  }
  const generatedHash = crypto
    .createHmac('sha256', SHOPIFY_API_SECRET)
    .update(req.rawBody)
    .digest('base64');

  if (crypto.timingSafeEqual(Buffer.from(generatedHash), Buffer.from(hmacHeader))) {
    return next();
  }
  return res.status(401).send('HMAC verification failed');
}

app.post('/webhooks/customers/data_request', verifyShopifyWebhook, (req, res) => {
  console.log('GDPR customers/data_request received:', req.body.shop_domain);
  res.status(200).send('OK');
});

app.post('/webhooks/customers/redact', verifyShopifyWebhook, (req, res) => {
  console.log('GDPR customers/redact received:', req.body.shop_domain);
  res.status(200).send('OK');
});

app.post('/webhooks/shop/redact', verifyShopifyWebhook, (req, res) => {
  const shop = req.body.shop_domain;
  if (shop) shopTokens.delete(shop);
  console.log('GDPR shop/redact purged data for:', shop);
  res.status(200).send('OK');
});

// --- 3. SHOPIFY OAUTH FLOW (WITH EXPIRING: 1 / ONLINE OR OFFLINE TOKEN SUPPORT) ---
app.get('/auth', (req, res) => {
  const { shop } = req.query;
  if (!shop) return res.status(400).send('Missing shop parameter (e.g. ?shop=https://myshopify.com)');

  const state = crypto.randomBytes(16).toString('hex');
  const redirectUri = `${HOST}/auth/callback`;
  // Note: Gamit ang expiring=1 kung online user session token ang gusto, o alisin kung offline background token
  const installUrl = `https://${shop}/admin/oauth/authorize?client_id=${SHOPIFY_API_KEY}&scope=${SCOPES}&state=${state}&redirect_uri=${encodeURIComponent(redirectUri)}&grant_options[]=per-user`;

  res.redirect(installUrl);
});

app.get('/auth/callback', async (req, res) => {
  const { shop, code, hmac } = req.query;
  if (!shop || !code) return res.status(400).send('Missing shop or code');

  // Verify HMAC
  const queryParams = { ...req.query };
  delete queryParams.hmac;
  const message = Object.keys(queryParams).sort().map(key => `${key}=${queryParams[key]}`).join('&');
  const generatedHmac = crypto.createHmac('sha256', SHOPIFY_API_SECRET).update(message).digest('hex');

  if (generatedHmac !== hmac) {
    return res.status(403).send('Invalid HMAC signature');
  }

  try {
    const tokenRes = await fetch(`https://${shop}/admin/oauth/access_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: SHOPIFY_API_KEY,
        client_secret: SHOPIFY_API_SECRET,
        code,
        expiring: 1
      }),
    });

    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) {
      return res.status(500).json({ error: 'Failed to retrieve access token', details: tokenData });
    }

    shopTokens.set(shop, tokenData.access_token);
    res.redirect(`/?shop=${encodeURIComponent(shop)}&connected=true`);
  } catch (err) {
    console.error('OAuth Callback Error:', err);
    res.status(500).send('OAuth failed');
  }
});

// --- 4. HELPER FUNCTIONS (CLOUDINARY, PDF LICENSE, GRAPHQL) ---
function uploadBufferToCloudinary(buffer, options) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(options, (error, result) => {
      if (error) reject(error);
      else resolve(result);
    });
    stream.end(buffer);
  });
}

function generateCommercialLicensePDF(title, brandName = 'DragonThornArt') {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50 });
    const chunks = [];
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fontSize(22).text(`${brandName} - Commercial Use License`, { align: 'center' });
    doc.moveDown();
    doc.fontSize(12).text(`Artwork Title: ${title}`);
    doc.text(`Issued Date: ${new Date().toISOString().split('T')[0]}`);
    doc.text(`Resolution Standard: 4500 x 5400 px (300 DPI Transparent PNG)`);
    doc.moveDown();
    doc.fontSize(14).text('GRANT OF LICENSE:', { underline: true });
    doc.moveDown(0.5);
    doc.fontSize(11).text(
      '1. Permitted Uses: Buyer is granted a non-exclusive, worldwide commercial license to print this artwork onto physical products (T-shirts, hoodies, mugs, caps, stickers, posters) for personal or commercial sale.\n\n' +
      '2. Restrictions: Buyer MAY NOT resell, redistribute, sublicense, or share the raw digital PNG file as-is or as part of another digital clipart/design bundle.\n\n' +
      '3. Copyright: All original copyright and intellectual property rights remain strictly with DragonThornArt / Thorne of Dragon.'
    );
    doc.end();
  });
}

// Built-in Cloudinary Mockup & Tiled Watermark URL Generator
function buildMockupAndWatermarkUrls(publicId, watermarkText = 'DRAGONTHORNART') {
  // 1. Tiled Watermarked Main Preview
  const watermarkedPreview = cloudinary.url(publicId, {
    transformation: [
      { width: 1200, crop: 'scale' },
      {
        overlay: { font_family: 'Arial', font_size: 48, font_weight: 'bold', text: watermarkText },
        opacity: 28,
        angle: -30,
        flags: 'tiled',
        color: '#ffffff'
      },
      { quality: 'auto', fetch_format: 'jpg' }
    ]
  });

  // 2. Built-in Apparel & Merch Mockups gamit ang Cloudinary dynamic overlays/backgrounds
  // Note: Maaari mong palitan ang base public_ids ('mockup_tshirt', 'mockup_hoodie', 'mockup_mug', 'mockup_cap')
  // kung may sarili kang base templates sa Cloudinary, o gamitin itong clean studio mockups:
  const mockups = [
    {
      label: 'T-Shirt Studio Preview',
      url: cloudinary.url(publicId, {
        transformation: [
          { width: 650, height: 780, crop: 'fit' },
          { background: '#18181b', width: 1200, height: 1200, crop: 'pad' },
          { overlay: { font_family: 'Arial', font_size: 28, text: `${watermarkText} • APPAREL EDITION` }, gravity: 'south', y: 40, color: '#a1a1aa' },
          { quality: 'auto', fetch_format: 'jpg' }
        ]
      })
    },
    {
      label: 'Hoodie Streetwear Preview',
      url: cloudinary.url(publicId, {
        transformation: [
