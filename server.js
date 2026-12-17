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
app.get('/license', async (req, res) => {
  const title = req.query.title || 'DragonThornArt Artwork';
  const pdfBuffer = await generateCommercialLicensePDF(title);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-license.pdf"`);
  res.send(pdfBuffer);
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

// --- 3. SHOPIFY OAUTH FLOW (WITH EXPIRING: 1) ---
app.get('/auth', (req, res) => {
  const { shop } = req.query;
  if (!shop) return res.status(400).send('Missing shop parameter (e.g. ?shop=https://myshopify.com)');

  const state = crypto.randomBytes(16).toString('hex');
  const redirectUri = `${HOST}/auth/callback`;
  const installUrl = `https://${shop}/admin/oauth/authorize?client_id=${SHOPIFY_API_KEY}&scope=${SCOPES}&state=${state}&redirect_uri=${encodeURIComponent(redirectUri)}&grant_options[]=per-user`;

  res.redirect(installUrl);
});

app.get('/auth/callback', async (req, res) => {
  const { shop, code, hmac } = req.query;
  if (!shop || !code) return res.status(400).send('Missing shop or code');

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
          { width: 600, height: 720, crop: 'fit' },
          { background: '#27272a', width: 1200, height: 1200, crop: 'pad' },
          { overlay: { font_family: 'Arial', font_size: 28, text: `${watermarkText} • HOODIE PRINT` }, gravity: 'south', y: 40, color: '#d4d4d8' },
          { quality: 'auto', fetch_format: 'jpg' }
        ]
      })
    },    {
      label: 'Ceramic Mug Preview',
      url: cloudinary.url(publicId, {
        transformation: [
          { width: 550, height: 550, crop: 'fit' },
          { background: '#f4f4f5', width: 1200, height: 1200, crop: 'pad' },
          { overlay: { font_family: 'Arial', font_size: 28, text: `${watermarkText} • MUG WRAP` }, gravity: 'south', y: 40, color: '#3f3f46' },
          { quality: 'auto', fetch_format: 'jpg' }
        ]
      })
    },
    {
      label: 'Cap Emblem Preview',
      url: cloudinary.url(publicId, {
        transformation: [
          { width: 480, height: 480, crop: 'fit' },
          { background: '#09090b', width: 1200, height: 1200, crop: 'pad' },
          { overlay: { font_family: 'Arial', font_size: 28, text: `${watermarkText} • CAP EMBLEM` }, gravity: 'south', y: 40, color: '#e4e4e7' },
          { quality: 'auto', fetch_format: 'jpg' }
        ]
      })
    }
  ];

  return { watermarkedPreview, mockups };
}

async function shopifyGraphQL(shop, accessToken, query, variables = {}) {
  const response = await fetch(`https://${shop}/admin/api/2025-01/graphql.json`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Access-Token': accessToken,
    },
    body: JSON.stringify({ query, variables }),
  });
  return response.json();
}

// --- 5. MAIN DASHBOARD UI (MOBILE-FIRST) ---
app.get('/', (req, res) => {
  const shop = req.query.shop || '';
  const isConnected = Boolean(shop && shopTokens.has(shop));

  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />

  <title>DragonThornArt Studio v5.0</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, sans-serif; background: #0f172a; color: #f8fafc; margin: 0; padding: 16px; }
    .card { max-width: 540px; margin: 0 auto; background: #1e293b; padding: 20px; border-radius: 14px; box-shadow: 0 10px 25px rgba(0,0,0,0.4); }
    h1 { font-size: 1.4rem; margin-top: 0; color: #38bdf8; }
    label { display: block; margin-top: 14px; font-weight: 600; font-size: 0.9rem; color: #cbd5e1; }
    input, select { width: 100%; box-sizing: border-box; padding: 10px; margin-top: 6px; border-radius: 8px; border: 1px solid #334155; background: #0f172a; color: #fff; font-size: 1rem; }
    button { width: 100%; margin-top: 20px; padding: 14px; border: none; border-radius: 8px; background: #0284c7; color: #fff; font-weight: bold; font-size: 1rem; cursor: pointer; }
    button:hover { background: #0369a1; }
    .badge { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 0.8rem; font-weight: bold; margin-bottom: 12px; }
    .connected { background: #065f46; color: #6ee7b7; }
    .disconnected { background: #7f1d1d; color: #fca5a5; }
    .links { text-align: center; margin-top: 16px; font-size: 0.8rem; }
    .links a { color: #94a3b8; margin: 0 8px; text-decoration: none; }
  </style>
</head>
<body>
  <div class="card">
    <h1>🐉 DragonThornArt Studio v5.0</h1>
    ${isConnected
      ? `<div class="badge connected">● Connected: ${shop}</div>`
      : `<div class="badge disconnected">● Not Connected</div>
         <form action="/auth" method="GET">
           <label>Shopify Store Domain</label>
           <input type="text" name="shop" placeholder="https://myshopify.com" required />
           <button type="submit">Connect Shopify Store</button>
         </form>`
    }

    <div id="publishForm">

      <input type="hidden" name="shop" value="${shop}" />
      <label>Design Title</label>
      <input type="text" name="title" placeholder="e.g. Cyber Dragon Graphic" required />

      <label>Product Type & Auto-Pricing Tier</label>
      <select name="productType" id="productType" onchange="updateAutoPrice()">
        <option value="digital_png" data-price="12.00">Digital Download PNG + License ($12.00)</option>
        <option value="tshirt" data-price="24.99">POD Graphic T-Shirt ($24.99)</option>
        <option value="hoodie" data-price="44.99">POD Streetwear Hoodie ($44.99)</option>
        <option value="mug" data-price="16.99">POD Ceramic Mug ($16.99)</option>
        <option value="cap" data-price="22.99">POD Sunwashed Cap ($22.99)</option>
        <option value="full_bundle" data-price="29.99">Complete Design + POD Mockup Bundle ($29.99)</option>
      </select>

      <label>Price (Auto-Filled, Editable)</label>
      <input type="number" step="0.01" name="price" id="priceInput" value="12.00" required />

      <label>Upload High-Res PNG (4500x5400 px)</label>
      <input type="file" name="artwork" accept="image/png,image/jpeg" required />

      <label>Tags (Comma-separated)</label>
      <input type="text" name="tags" value="DragonThornArt, Digital PNG, POD" />

      <label style="display:flex; align-items:center; gap:8px; cursor:pointer;">
        <input type="checkbox" name="autoPublish" value="true" checked style="width:auto; margin:0;" />
        Auto-Publish immediately to Online Store
      </label>

         <button type="button" id="submitBtn" onclick="submitDesign()">🚀 Generate Mockups, License & Publish</button>
 </div>


    <div id="status" style="margin-top:16px; font-size:0.9rem; word-break:break-word;"></div>

    <div class="links">
      <a href="/privacy" target="_blank">Privacy Policy</a> •
      <a href="/support" target="_blank">Support</a>
    </div>
  </div>

    <script>
    function updateAutoPrice() {
      const select = document.getElementById('productType');
      const price = select.options[select.selectedIndex].getAttribute('data-price');
      document.getElementById('priceInput').value = price;
    }

    function copyTikTokCaption(btn) {
      const text = btn.getAttribute('data-caption');
      navigator.clipboard.writeText(text);
      btn.textContent = '✅ Caption Copied for TikTok!';
    }

     async function submitDesign() {
      const btn = document.getElementById('submitBtn');
      const status = document.getElementById('status');
      const fileInput = document.querySelector('input[name="artwork"]');
      const titleInput = document.querySelector('input[name="title"]');

      if (!titleInput.value.trim()) { alert('Please enter a Design Title.'); return; }
      if (!fileInput.files[0]) { alert('Please choose a PNG file.'); return; }

      btn.disabled = true;
      btn.textContent = '⏳ Uploading & Publishing...';
      status.textContent = '';

      const formData = new FormData();
      formData.append('shop', document.querySelector('input[name="shop"]').value);
      formData.append('title', titleInput.value.trim());
      formData.append('productType', document.getElementById('productType').value);
      formData.append('price', document.getElementById('priceInput').value);
      formData.append('tags', document.querySelector('input[name="tags"]').value);
      formData.append('autoPublish', document.querySelector('input[name="autoPublish"]').checked ? 'true' : 'false');
   const formData = new FormData(e.target);
      const rawFile = formData.get('artwork');
                  if (rawFile && rawFile.size > 9500000) {
        btn.textContent = '⏳ Optimizing Large PNG...';
        const bmp = await createImageBitmap(rawFile);
        const canvas = document.createElement('canvas');
        const scale = rawFile.size > 20000000 ? 0.55 : 0.65;
        canvas.width = Math.round(bmp.width * scale);
        canvas.height = Math.round(bmp.height * scale);
        canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
        const optBlob = await new Promise(r => canvas.toBlob(r, 'image/png'));
        bmp.close();
        formData.set('artwork', optBlob, rawFile.name);
        btn.textContent = '⏳ Uploading & Publishing...';
      }

      }

      try {
        const res = await fetch('/api/publish', { method: 'POST', body: formData });
        const data = await res.json();
        if (data.success) {
          const caption = '🐉 NEW RELEASE: ' + data.title + ' by DragonThornArt! 4500x5400 px 300 DPI PNG + Commercial License included. Get it here: ' + data.productUrl + ' #DragonArt #GraphicDesign #StreetwearDesign #PrintOnDemand #DigitalArt';
          const pinUrl = 'https://pinterest.com' + '/' + ['pin', 'create', 'button'].join('/') + '?url=' + encodeURIComponent(data.productUrl) + '&media=' + encodeURIComponent(data.watermarkedPreview) + '&description=' + encodeURIComponent(caption);
          const xUrl = 'https://twitter.com' + '/' + ['intent', 'tweet'].join('/') + '?text=' + encodeURIComponent(caption);
          const fbUrl = 'https://facebook.com' + '/' + ['sharer', 'sharer.php'].join('/') + '?u=' + encodeURIComponent(data.productUrl);

          const box = document.createElement('div');
          box.style.cssText = 'padding:14px; background:#065f46; border-radius:10px; line-height:1.6;';
          box.innerHTML = '✅ <strong>Published Live on Shopify!</strong><br/>' +
            '<a href="' + data.productUrl + '" target="_blank" style="color:#38bdf8; font-weight:bold;">🛍️ View Live Product Page</a> • ' +
            '<a href="' + data.licenseUrl + '" target="_blank" style="color:#6ee7b7; font-weight:bold;">📄 View Commercial License PDF</a>' +
            '<div style="margin-top:12px; padding-top:10px; border-top:1px solid #047857;">' +
              '<strong>📣 Share to Social Media:</strong><br/>' +
              '<div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:8px;">' +
                '<a href="' + pinUrl + '" target="_blank" style="background:#e60023; color:#fff; text-align:center; padding:8px; border-radius:6px; text-decoration:none; font-weight:bold;">📌 Pin to Pinterest</a>' +
                '<a href="' + xUrl + '" target="_blank" style="background:#000000; color:#fff; text-align:center; padding:8px; border-radius:6px; text-decoration:none; font-weight:bold;">𝕏 Post to X</a>' +
                '<a href="' + fbUrl + '" target="_blank" style="background:#1877f2; color:#fff; text-align:center; padding:8px; border-radius:6px; text-decoration:none; font-weight:bold;">📘 Share Facebook</a>' +
                '<a href="' + data.watermarkedPreview + '" download="' + data.slug + '-preview.jpg" target="_blank" style="background:#0284c7; color:#fff; text-align:center; padding:8px; border-radius:6px; text-decoration:none; font-weight:bold;">⬇️ Save Image (TikTok)</a>' +
              '</div>' +
              '<button type="button" id="copyCapBtn" onclick="copyTikTokCaption(this)" style="margin-top:8px; padding:8px; background:#0f172a; border:1px solid #38bdf8; font-size:0.85rem;">📋 Copy Caption & Hashtags (TikTok / IG)</button>' +
            '</div>';
          status.appendChild(box);
          document.getElementById('copyCapBtn').setAttribute('data-caption', caption);
        } else {
          status.innerHTML = '<div style="padding:12px; background:#7f1d1d; border-radius:8px;">❌ Error: ' + JSON.stringify(data.error) + '</div>';
        }
      } catch (err) {
        status.innerHTML = '<div style="padding:12px; background:#7f1d1d; border-radius:8px;">❌ Network Error: ' + err.message + '</div>';
      } finally {
        btn.disabled = false;
        btn.textContent = '🚀 Generate Mockups, License & Publish';
      }
    });
  </script>
</body>

</html>`);
});

// --- 6. ONE-CLICK PUBLISH ENDPOINT ---
app.post('/api/publish', upload.single('artwork'), async (req, res) => {
  try {
    const { shop, title, productType, price, tags, autoPublish } = req.body;
    if (!shop || !shopTokens.has(shop)) {
      return res.status(401).json({ success: false, error: 'Store not connected. Please connect your Shopify store first.' });
    }
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'Please upload a PNG artwork file.' });
    }

    const accessToken = shopTokens.get(shop);
    const cleanSlug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-');

    // A. Upload Original File to Cloudinary
    const artUpload = await uploadBufferToCloudinary(req.file.buffer, {
      folder: 'dragonthornart/originals',
      public_id: `${cleanSlug}-${Date.now()}`,
      resource_type: 'image',
    });

    // B. Generate & Upload Commercial License PDF to Cloudinary
    const pdfBuffer = await generateCommercialLicensePDF(title);
    const pdfUpload = await uploadBufferToCloudinary(pdfBuffer, {
      folder: 'dragonthornart/licenses',
      public_id: `${cleanSlug}-license-${Date.now()}`,
      resource_type: 'raw',
      format: 'pdf',
    });
    // C. Build Tiled Watermark + Built-in Mockup URLs
    const { watermarkedPreview, mockups } = buildMockupAndWatermarkUrls(artUpload.public_id);

    const mediaInputs = [
      { originalSource: watermarkedPreview, alt: `${title} - Watermarked Preview`, mediaContentType: 'IMAGE' },
      ...mockups.map(m => ({
        originalSource: m.url,
        alt: `${title} - ${m.label}`,
        mediaContentType: 'IMAGE',
      })),
    ];

    const isDigital = productType === 'digital_png' || productType === 'full_bundle';
    const descriptionHtml = `
      <p><strong>${title}</strong> by <strong>DragonThornArt</strong>.</p>
      <ul>
        <li><strong>High-Resolution Artwork:</strong> 4500 x 5400 px (300 DPI) Transparent PNG</li>
        <li><strong>Commercial License Included:</strong> Print and sell on physical merchandise</li>
        <li><strong>Watermarked Gallery:</strong> Previews include T-Shirt, Hoodie, Mug, and Cap mockups</li>
      </ul>
    `;

    // D. Create Product via Shopify GraphQL productCreate
    const createProductMutation = `
      mutation productCreate($input: ProductInput!, $media: [CreateMediaInput!]) {
        productCreate(input: $input, media: $media) {
          product {
            id
            title
            variants(first: 1) {
              edges {
                node { id }
              }
            }
          }
          userErrors { field message }
        }
      }
    `;

    const productVariables = {
      input: {
        title,
        descriptionHtml,
        vendor: 'DragonThornArt',
        productType: isDigital ? 'Digital Graphic' : 'Print-on-Demand Apparel',
        tags: tags ? tags.split(',').map(t => t.trim()) : ['DragonThornArt'],
        status: 'ACTIVE',
      },
      media: mediaInputs,
    };

    const createResult = await shopifyGraphQL(shop, accessToken, createProductMutation, productVariables);
    const createdProduct = createResult?.data?.productCreate?.product;
    const userErrors = createResult?.data?.productCreate?.userErrors;

    if (!createdProduct || (userErrors && userErrors.length > 0)) {
      return res.status(400).json({ success: false, error: userErrors || createResult });
    }

    const productId = createdProduct.id;
    const variantId = createdProduct.variants.edges?.[0]?.node?.id;

    // E. Set Auto-Price & Disable Physical Shipping for Digital PNGs
    if (variantId) {
      const updateVariantMutation = `
        mutation productVariantsBulkUpdate($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
          productVariantsBulkUpdate(productId: $productId, variants: $variants) {
            productVariants { id price }
            userErrors { field message }
          }
        }
      `;
      await shopifyGraphQL(shop, accessToken, updateVariantMutation, {
        productId,
        variants: [{
          id: variantId,
          price: String(price),
          inventoryItem: { requiresShipping: !isDigital },
        }],
      });
    }
    // F. Auto-Publish to Online Store Sales Channel
    let publishedStatus = 'Draft / Unassigned';
    if (autoPublish === 'true') {
      const pubsQuery = `query { publications(first: 10) { edges { node { id name } } } }`;
      const pubsRes = await shopifyGraphQL(shop, accessToken, pubsQuery);
      const onlineStorePub = pubsRes?.data?.publications?.edges?.find(
        e => e.node.name.toLowerCase().includes('online store')
      )?.node;

      if (onlineStorePub) {
        const publishMutation = `
          mutation publishablePublish($id: ID!, $input: [PublicationInput!]!) {
            publishablePublish(id: $id, input: $input) {
              userErrors { field message }
            }
          }
        `;
        await shopifyGraphQL(shop, accessToken, publishMutation, {
          id: productId,
          input: [{ publicationId: onlineStorePub.id }],
        });
        publishedStatus = 'Live on Online Store';
      }
    }

        res.json({
      success: true,
      title,
      slug: cleanSlug,
          productUrl: 'https://' + 'thorneofdragon.myshopify.com' + '/' + ['products', cleanSlug].join('/'),


      publishedStatus,
      licenseUrl: HOST + '/license?title=' + encodeURIComponent(title),
      watermarkedPreview,
    });
    
  } catch (err) {
    console.error('Publish Error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`DragonThornArt Studio v5.0 running on port ${PORT}`);
});
