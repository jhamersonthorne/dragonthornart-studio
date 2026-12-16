require('dotenv').config();
const express = require('express');
const multer = require('multer');
const sharp = require('sharp');
const PDFDocument = require('pdfkit');
const axios = require('axios');
const cloudinary = require('cloudinary').v2;
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

if (!fs.existsSync('uploads/temp')) fs.mkdirSync('uploads/temp', { recursive: true });
const upload = multer({ dest: 'uploads/temp/' });
const shopSessions = {};

const PRINTFUL_TEMPLATES = {
  'gildan-64000': {
    name: 'Gildan 64000 Unisex Softstyle T-Shirt',
    provider: 'Printful',
    material: '100% ring-spun cotton (4.5 oz/yd²), pre-shrunk, shoulder-to-shoulder taping',
    origin: 'Blank product sourced from Bangladesh, Nicaragua, Honduras, or Dominican Republic',
    tags: ['dark fantasy shirt', 'gothic graphic tee', 'dragon streetwear', 'unisex cotton t-shirt', 'dragonthornart']
  },
  'gildan-18500': {
    name: 'Gildan 18500 Heavy Blend Hoodie',
    provider: 'Printful',
    material: '50% pre-shrunk cotton, 50% polyester (8.0 oz/yd²), double-lined hood',
    origin: 'Blank product sourced from Bangladesh, Nicaragua, Honduras, or El Salvador',
    tags: ['dark fantasy hoodie', 'gothic pullover', 'graphic sweatshirt', 'streetwear hoodie', 'dragonthornart']
  }
};

async function createShopifyProduct(shop, token, inputData, imageUrl) {
  const endpoint = 'https://' + shop + '/admin/api/2026-01/graphql.json';
  const headers = { 'X-Shopify-Access-Token': token, 'Content-Type': 'application/json' };
  const query = `
    mutation productCreate($product: ProductCreateInput!, $media: [CreateMediaInput!]) {
      productCreate(product: $product, media: $media) {
        product { id handle onlineStorePreviewUrl }
        userErrors { field message }
      }
    }
  `;
  const variables = {
    product: inputData,
    media: [{ originalSource: imageUrl, mediaContentType: 'IMAGE', alt: inputData.title }]
  };
  const res = await axios.post(endpoint, { query, variables }, { headers });
  return res.data;
}

app.get('/auth', (req, res) => {
  const shop = req.query.shop;
  if (!shop) return res.status(400).send('Missing shop parameter.');
  const scopes = 'write_products,read_products,write_orders,read_orders';
  const redirectUri = process.env.HOST + '/auth/callback';
  res.redirect('https://' + shop + '/admin/oauth/authorize?client_id=' + process.env.SHOPIFY_API_KEY + '&scope=' + scopes + '&redirect_uri=' + redirectUri);
});

app.get('/auth/callback', async (req, res) => {
  const { shop, code } = req.query;
  if (!shop || !code) return res.status(400).send('Missing shop or code.');
  try {
    const tokenRes = await axios.post('https://' + shop + '/admin/oauth/access_token', {
      client_id: process.env.SHOPIFY_API_KEY,
      client_secret: process.env.SHOPIFY_API_SECRET,
      code: code,
      expiring: 1
    });
    shopSessions[shop] = tokenRes.data.access_token;
    res.redirect('/?shop=' + shop + '&installed=true');
      } catch (err) {
    res.status(500).send('Shopify OAuth Error: ' + JSON.stringify(err.response?.data || err.message));
  }
});

app.get('/', async (req, res) => {
  const shop = req.query.shop || '';
  const idToken = req.query.id_token || '';

  if (shop && idToken && !shopSessions[shop]) {
    try {
      const tokenRes = await axios.post('https://' + shop + '/admin/oauth/access_token', {
        client_id: process.env.SHOPIFY_API_KEY,
        client_secret: process.env.SHOPIFY_API_SECRET,
        grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
        subject_token: idToken,
        subject_token_type: 'urn:ietf:params:oauth:token-type:id_token',
        requested_token_type: 'urn:shopify:params:oauth:token-type:offline-access-token'
      });
      shopSessions[shop] = tokenRes.data.access_token;
    } catch (err) {
      console.log('Token exchange note:', err.response?.data || err.message);
    }
  }

  const badge = shop && shopSessions[shop]
    ? '<div style="background:#064e3b;color:#34d399;padding:8px;border-radius:8px;font-size:12px;margin-bottom:12px;">✅ Connected to Shopify (GraphQL Ready): <strong>' + shop + '</strong></div>'
    : '<div style="background:#1e293b;color:#94a3b8;padding:8px;border-radius:8px;font-size:12px;margin-bottom:12px;">☁️ Cloudinary Cloud Ready | Open via /auth?shop=https://myshopify.com to Auto-Post</div>';

  res.send('<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>DragonThornArt Studio</title><style>body{font-family:system-ui,sans-serif;background:#0f1115;color:#f1f5f9;padding:16px;max-width:600px;margin:auto}.card{background:#181b20;border:1px solid #2d333b;border-radius:12px;padding:16px;margin-bottom:16px}h1{font-size:20px;color:#f59e0b;margin-top:0}label{display:block;font-size:13px;color:#94a3b8;margin:10px 0 4px}input,select{width:100%;padding:10px;border-radius:8px;border:1px solid #334155;background:#0f1115;color:#fff;box-sizing:border-box}button{width:100%;padding:14px;background:#d97706;color:#fff;font-weight:bold;border:none;border-radius:8px;margin-top:16px;font-size:15px;cursor:pointer}</style></head><body><div class="card"><h1>🐉 DragonThornArt All-in-One Studio</h1>' + badge + '<form action="/publish-design" method="POST" enctype="multipart/form-data"><input type="hidden" name="shop" value="' + shop + '" /><label>1. Piliin ang Malinis na PNG File (4500x5400)</label><input type="file" name="designFile" accept="image/png" required /><label>2. Design Title</label><input type="text" name="title" placeholder="Hal. Celestial Wyrm" required /><label>3. Digital PNG Price (USD)</label><input type="number" step="0.01" name="digitalPrice" value="9.99" required /><label>4. Printful POD Template (Auto-Fill Material & Origin)</label><select name="podTemplate"><option value="gildan-64000">Gildan 64000 Unisex Softstyle T-Shirt</option><option value="gildan-18500">Gildan 18500 Heavy Blend Hoodie</option></select><label>5. POD Apparel Selling Price (USD)</label><input type="number" step="0.01" name="podPrice" value="24.99" required /><button type="submit">🚀 Save to Cloud, Publish to Store & Create Social Kit</button></form></div></body></html>');
});

app.post('/publish-design', upload.single('designFile'), async (req, res) => {
  try {
    const { title, digitalPrice, podTemplate, podPrice, shop } = req.body;
    const tempPath = req.file.path;
    const wmTempPath = tempPath + '-wm.png';

    const cleanUpload = await cloudinary.uploader.upload(tempPath, { folder: 'dragonthornart/clean_originals' });

    const svgWatermark = Buffer.from('<svg width="1000" height="1000"><text x="50%" y="25%" font-size="42" fill="rgba(255,255,255,0.45)" font-family="Arial" font-weight="bold" text-anchor="middle" transform="rotate(-30 500 250)">© DRAGONTHORNART PREVIEW</text><text x="50%" y="50%" font-size="48" fill="rgba(255,255,255,0.52)" font-family="Arial" font-weight="bold" text-anchor="middle" transform="rotate(-30 500 500)">© DRAGONTHORNART PREVIEW</text><text x="50%" y="75%" font-size="42" fill="rgba(255,255,255,0.45)" font-family="Arial" font-weight="bold" text-anchor="middle" transform="rotate(-30 500 750)">© DRAGONTHORNART PREVIEW</text></svg>');
    await sharp(tempPath).resize(1000, 1000, { fit: 'inside' }).flatten({ background: '#111827' }).composite([{ input: svgWatermark, gravity: 'center' }]).png().toFile(wmTempPath);

    const wmUpload = await cloudinary.uploader.upload(wmTempPath, { folder: 'dragonthornart/watermarked_previews' });

    fs.unlinkSync(tempPath);
    fs.unlinkSync(wmTempPath);

    const template = PRINTFUL_TEMPLATES[podTemplate];
    const baseTags = [title.toLowerCase(), ...template.tags, 'digital png download', 'transparent png'];
    let shopifyStatus = '☁️ Saved permanently in Cloudinary!';
    let productShareLink = shop ? 'https://' + shop : process.env.HOST;

    if (shop && shopSessions[shop]) {
      const token = shopSessions[shop];
      const digRes = await createShopifyProduct(shop, token, {
        title: title + ' - High-Res Digital PNG + Commercial License',
        descriptionHtml: '<p>Instant digital download of <strong>' + title + '</strong> (4500x5400px, 300 DPI Transparent PNG) + Commercial License PDF.</p>',
        vendor: 'DragonThornArt Digital',
        productType: 'Digital Download',
        tags: [...baseTags, 'digital-collection']
      }, wmUpload.secure_url);

      const podRes = await createShopifyProduct(shop, token, {
        title: title + ' - ' + template.name,
        descriptionHtml: '<p><strong>' + title + '</strong> Official Apparel.</p><ul><li><strong>Provider:</strong> ' + template.provider + '</li><li><strong>Material:</strong> ' + template.material + '</li><li><strong>Origin:</strong> ' + template.origin + '</li></ul>',
        vendor: 'DragonThornArt Apparel',
        productType: 'Print-On-Demand Apparel',
        tags: [...baseTags, 'pod-collection']
      }, wmUpload.secure_url);

      const createdHandle = digRes?.data?.productCreate?.product?.handle;
      if (createdHandle) productShareLink = 'https://' + shop + '/products/' + createdHandle;
      shopifyStatus = '✅ Dual-Published to Shopify Store (' + shop + ') via GraphQL API!';
    }

    const downloadLink = process.env.HOST + '/license-download?title=' + encodeURIComponent(title) + '&asset=' + encodeURIComponent(cleanUpload.secure_url);
    const shareText = encodeURIComponent('New Dark Fantasy Release: "' + title + '"! Available now as Instant Digital PNG & POD Apparel! #darkfantasy #graphicdesign');
    const encodedProductUrl = encodeURIComponent(productShareLink);
    const pinUrl = 'https://pinterest.com' + '/pin/create/button/?url=' + encodedProductUrl + '&media=' + encodeURIComponent(wmUpload.secure_url) + '&description=' + shareText;
    const fbUrl = 'https://facebook.com' + '/sharer/sharer.php?u=' + encodedProductUrl;
    const xUrl = 'https://x.com' + '/intent/tweet?text=' + shareText + '&url=' + encodedProductUrl;

    res.send('<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1.0"><style>body{font-family:system-ui,sans-serif;background:#0f1115;color:#f1f5f9;padding:16px;max-width:600px;margin:auto}.card{background:#181b20;border:1px solid #2d333b;border-radius:12px;padding:16px;margin-bottom:16px}img{width:100%;border-radius:8px;border:1px solid #334155}.btn{display:block;text-align:center;padding:12px;border-radius:8px;text-decoration:none;font-weight:bold;margin-top:8px;color:#fff;border:none;width:100%;font-size:14px;cursor:pointer}.pin{background:#E60023}.fb{background:#1877F2}.x{background:#000;border:1px solid #334155}.dl{background:#059669}.cp{background:#d97706}</style></head><body><div class="card"><h2 style="color:#10b981;margin-top:0">🎉 Success: "' + title + '"</h2><p style="font-size:13px;color:#38bdf8">' + shopifyStatus + '</p><img src="' + wmUpload.secure_url + '" /><p style="font-size:12px;color:#94a3b8"><strong>Auto-Filled POD Specs:</strong> ' + template.material + ' | ' + template.origin + '</p><a class="btn dl" href="' + downloadLink + '">📄 Preview Buyer Commercial License PDF</a></div><div class="card"><h3 style="margin-top:0">📲 1-Tap Social Media Sharing</h3><button class="btn cp" onclick="navigator.clipboard.writeText(decodeURIComponent(\'' + shareText + '\') + \' \' + decodeURIComponent(\'' + encodedProductUrl + '\'));this.innerText=\'✅ Copied Caption & Product Link!\'">📋 1-Tap Copy Caption & Product Link</button><a class="btn pin" href="' + pinUrl + '" target="_blank">📌 Post to Pinterest</a><a class="btn fb" href="' + fbUrl + '" target="_blank">📘 Share to Facebook Page</a><a class="btn x" href="' + xUrl + '" target="_blank">𝕏 Post to Twitter / X</a><a class="btn" style="background:#334155;margin-top:16px" href="/?shop=' + shop + '">⬅️ Upload Another Design</a></div></body></html>');
  } catch (err) {
    res.status(500).send('Error: ' + JSON.stringify(err.response?.data || err.message));
  }
});

app.get('/license-download', (req, res) => {
  const { title, asset } = req.query;
  const doc = new PDFDocument();
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="' + (title || 'Design') + '-Commercial-License.pdf"');
  doc.pipe(res);
  doc.fontSize(22).text('OFFICIAL COMMERCIAL & PERSONAL LICENSE', { align: 'center' });
  doc.moveDown().fontSize(12).text('Artwork Title: ' + (title || 'DragonThornArt Original Design'));
  doc.text('Issued By: DragonThornArt Studio').text('Date Issued: ' + new Date().toDateString()).moveDown();
  doc.text('GRANT OF RIGHTS: Non-exclusive, worldwide, perpetual license to use the 4500x5400 PNG file for personal and commercial end-products.').moveDown();
  doc.text('RESTRICTIONS: Reselling or redistributing the raw standalone PNG file is strictly prohibited.');
  if (asset) doc.moveDown().fillColor('blue').text('Click here to download your Clean 4500x5400 PNG File', { link: asset, underline: true });
  doc.end();
});

app.listen(PORT, () => console.log('DragonThornArt App running on port ' + PORT));
