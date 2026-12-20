const express = require('express');
const multer = require('multer');
const cloudinary = require('cloudinary').v2;
const axios = require('axios');
const sharp = require('sharp');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Cloudinary Config (Ilagay sa Render Environment Variables)
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

const upload = multer({ storage: multer.memoryStorage() });

// Default SVG Icon (Data URI para gumana agad kahit wala pang uploaded icon)
const DEFAULT_ICON_SVG = 'data:image/svg+xml;utf8,' + encodeURIComponent(
  '<svg xmlns="http://w3.org" viewBox="0 0 512 512">' +
  '<rect width="512" height="512" rx="100" fill="#120507"/>' +
  '<circle cx="256" cy="256" r="210" fill="none" stroke="#dc143c" stroke-width="20"/>' +
  '<text x="256" y="280" text-anchor="middle" fill="#ffffff" font-family="Georgia,serif" font-size="130" font-weight="bold">TOD</text>' +
  '</svg>'
);

// In-Memory App State
let appConfig = {
  appName: 'DragonThornArt Studio',
  version: 'v7.0',
  brandName: 'Thorne of Dragon',
  badgeText: 'TOD',
  iconUrl: DEFAULT_ICON_SVG,
  gallery: [
    {
      id: 'demo-1',
      title: 'Ruby Bloodward T-Shirt Mockup',
      type: 'T-Shirt Mockup',
      url: DEFAULT_ICON_SVG,
      watermarked: true,
      badge: true,
      date: new Date().toLocaleDateString()
    },
    {
      id: 'demo-2',
      title: 'Voidveil Serpent Hoodie Edition',
      type: 'Hoodie Mockup',
      url: DEFAULT_ICON_SVG,
      watermarked: true,
      badge: true,
      date: new Date().toLocaleDateString()
    }
  ],
  auditLogs: [
    { time: new Date().toISOString(), event: 'DragonThornArt Studio v7.0 initialized', ip: 'System', status: 'OK' }
  ]
};

// Audit Middleware
app.use((req, res, next) => {
  const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'Unknown';
  if (req.path.startsWith('/api/')) {
    appConfig.auditLogs.unshift({
      time: new Date().toISOString(),
      event: `${req.method} ${req.path}`,
      ip: ip.split(',')[0].trim(),
      status: '200'
    });
    if (appConfig.auditLogs.length > 50) appConfig.auditLogs.pop();
  }
  next();
});

// ==========================================
// PWA MANIFEST & DYNAMIC ICON
// ==========================================
app.get('/manifest.json', (req, res) => {
  res.json({
    name: `${appConfig.appName} ${appConfig.version}`,
    short_name: 'DragonThornArt',
    start_url: '/',
    display: 'standalone',
    background_color: '#0a0506',
    theme_color: '#8b0000',
    icons: [
      { src: appConfig.iconUrl, sizes: '192x192', type: 'image/png' },
      { src: appConfig.iconUrl, sizes: '512x512', type: 'image/png' }
    ]
  });
});

app.post('/api/update-icon', upload.single('icon'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Walang napiling image file.' });
    const compressed = await sharp(req.file.buffer).resize(512, 512, { fit: 'cover' }).png().toBuffer();
    const b64 = `data:image/png;base64,${compressed.toString('base64')}`;
    const result = await cloudinary.uploader.upload(b64, {
      folder: 'dragonthornart_pwa',
      public_id: `app_icon_${Date.now()}`
    });
    appConfig.iconUrl = result.secure_url;
    res.json({ success: true, iconUrl: appConfig.iconUrl });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// AUTO-COMPRESSOR + WATERMARK + BRAND CIRCLE BADGE + LIVE MOCKUP
// ==========================================
app.post('/api/process-mockup', upload.single('design'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Mag-upload muna ng logo/design file.' });

    const {
      mockupType = 'T-Shirt',
      addWatermark = 'true',
      addCircleBadge = 'true',
      maxSizeMB = '4.5',
      title = 'Thorne of Dragon Artwork',
      syncShopify = 'false',
      priceUSD = '19.99'
    } = req.body;

    // 1. Auto-Compressor (< 5MB for Raket.ph / Etsy / Shopify)
    let quality = 90;
    let processedBuffer = await sharp(req.file.buffer)
      .resize(2000, 2000, { fit: 'inside', withoutEnlargement: true })
      .png({ quality })
      .toBuffer();

    const targetBytes = parseFloat(maxSizeMB) * 1024 * 1024;
    while (processedBuffer.length > targetBytes && quality > 40) {
      quality -= 15;
      processedBuffer = await sharp(req.file.buffer)
        .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality })
        .toBuffer();
    }

    // 2. Build SVG Overlays (Tiled Watermark + Toggleable Corner Brand Circle Badge)
    const meta = await sharp(processedBuffer).metadata();
    const w = meta.width || 1000;
    const h = meta.height || 1000;

    let svgLayers = '';

    if (addWatermark === 'true') {
      svgLayers += `
        <defs>
          <pattern id="wm" width="320" height="220" patternUnits="userSpaceOnUse" patternTransform="rotate(-25)">
            <text x="10" y="50" fill="rgba(255,255,255,0.22)" font-family="Arial, sans-serif" font-size="20" font-weight="bold">
              © ${appConfig.brandName.toUpperCase()}
            </text>
            <text x="40" y="130" fill="rgba(220,20,60,0.24)" font-family="Arial, sans-serif" font-size="16" font-weight="bold">
              DRAGONTHORNART STUDIO
            </text>
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#wm)" />
      `;
    }

    if (addCircleBadge === 'true') {
      const r = Math.max(48, Math.round(w * 0.065));
      const cx = w - r - Math.round(w * 0.03);
      const cy = h - r - Math.round(h * 0.03);
      const fontSize = Math.round(r * 0.42);
      const subSize = Math.round(r * 0.18);

      svgLayers += `
        <g>
          <circle cx="${cx}" cy="${cy}" r="${r}" fill="#140709" stroke="#dc143c" stroke-width="${Math.max(3, Math.round(r * 0.08))}" />
          <circle cx="${cx}" cy="${cy}" r="${r - 6}" fill="none" stroke="#ffd700" stroke-width="1.5" stroke-dasharray="4 3" />
          <text x="${cx}" y="${cy - 2}" text-anchor="middle" fill="#ffffff" font-family="Georgia, serif" font-size="${fontSize}" font-weight="bold">TOD</text>
          <text x="${cx}" y="${cy + subSize + 6}" text-anchor="middle" fill="#ff4d6d" font-family="Arial, sans-serif" font-size="${subSize}" font-weight="bold">OFFICIAL</text>
        </g>
      `;
    }

    if (svgLayers) {
      const overlaySvg = Buffer.from(`<svg width="${w}" height="${h}" xmlns="http://w3.org">${svgLayers}</svg>`);
      processedBuffer = await sharp(processedBuffer)
        .composite([{ input: overlaySvg, top: 0, left: 0 }])
        .jpeg({ quality: 88 })
        .toBuffer();
    }

    // 3. Upload to Cloudinary
    const dataUri = `data:image/jpeg;base64,${processedBuffer.toString('base64')}`;
    const cloudRes = await cloudinary.uploader.upload(dataUri, {
      folder: 'dragonthornart_v7',
      resource_type: 'image'
    });

    // 4. Optional Shopify Sync
    let shopifyStatus = 'Not Synced';
    if (syncShopify === 'true' && process.env.SHOPIFY_SHOP_URL && process.env.SHOPIFY_ACCESS_TOKEN) {
      try {
        await axios.post(
          `https://${process.env.SHOPIFY_SHOP_URL}/admin/api/2024-10/products.json`,
          {
            product: {
              title: `${title} (${mockupType} Edition)`,
              body_html: `<p>Official <strong>${appConfig.brandName}</strong> design by DragonThornArt Studio.</p>`,
              vendor: 'DragonThornArt',
              product_type: mockupType,
              status: 'active',
              variants: [{ price: priceUSD, requires_shipping: mockupType !== 'Digital PNG' }],
              images: [{ src: cloudRes.secure_url }]
            }
          },
          { headers: { 'X-Shopify-Access-Token': process.env.SHOPIFY_ACCESS_TOKEN, 'Content-Type': 'application/json' } }
        );
        shopifyStatus = 'Published to Shopify';
      } catch (sErr) {
        shopifyStatus = `Shopify Error: ${sErr.message}`;
      }
    }

    const finalSizeKB = (processedBuffer.length / 1024).toFixed(1);
    const newItem = {
      id: `item-${Date.now()}`,
      title,
      type: `${mockupType} Mockup`,
      url: cloudRes.secure_url,
      watermarked: addWatermark === 'true',
      badge: addCircleBadge === 'true',
      sizeKB: finalSizeKB,
      shopifyStatus,
      date: new Date().toLocaleDateString()
    };

    appConfig.gallery.unshift(newItem);
    res.json({ success: true, item: newItem });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// API DATA ROUTES (GALLERY & AUDIT)
// ==========================================
app.get('/api/state', (req, res) => {
  res.json({
    config: {
      appName: appConfig.appName,
      version: appConfig.version,
      brandName: appConfig.brandName,
      iconUrl: appConfig.iconUrl
    },
    gallery: appConfig.gallery,
    auditLogs: appConfig.auditLogs,
    envCheck: {
      cloudinary: Boolean(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY),
      shopify: Boolean(process.env.SHOPIFY_SHOP_URL && process.env.SHOPIFY_ACCESS_TOKEN)
    }
  });
});

// ==========================================
// ==========================================
// FRONTEND UI (DARK CRIMSON & BLACK THEME)
// ==========================================
const UI_HTML = Buffer.from(
  'PCFET0NUWVBFIGh0bWw+PGh0bWwgbGFuZz0iZW4iPjxoZWFkPjxtZXRhIGNoYXJzZXQ9IlVURi04Ii8+PG1ldGEgbmFtZT0idmlld3BvcnQiIGNvbnRlbnQ9IndpZHRoPWRldmljZS13aWR0aCwgaW5pdGlhbC1zY2FsZT0xLjAiLz48dGl0bGU+RHJhZ29uVGhvcm5BcnQgU3R1ZGlvIHY3LjA8L3RpdGxlPjxsaW5rIHJlbD0ibWFuaWZlc3QiIGhyZWY9Ii9tYW5pZmVzdC5qc29uIi8+PG1ldGEgbmFtZT0idGhlbWUtY29sb3IiIGNvbnRlbnQ9IiM4YjAwMDAiLz48c3R5bGU+' +
  'OnJvb3R7LS1iZzojMDgwNDA1Oy0tY2FyZDojMTIwODBhOy0tYm9yZGVyOiMzZDBjMTQ7LS1jcmltc29uOiNkYzE0M2M7LS1jcmltc29uLWRhcms6IzhiMDAwMDstLWdvbGQ6I2Y1YzU0MjstLXRleHQ6I2YzZTllYjstLW11dGVkOiNhNjhhOGV9' +
  'Kntib3gtc2l6aW5nOmJvcmRlci1ib3g7bWFyZ2luOjA7cGFkZGluZzowO2ZvbnQtZmFtaWx5OiJTZWdvZSBVSSIsU2Fucy1TZXJpZn0=' +
  'Ym9keXtiYWNrZ3JvdW5kOnZhcigtLWJnKTtjb2xvcjp2YXIoLS10ZXh0KTtwYWRkaW5nLWJvdHRvbTo2MHB4fQ==' +
  'aGVhZGVye2JhY2tncm91bmQ6bGluZWFyLWdyYWRpZW50KDEzNWRlZywjMWMwNTA4IDAlLCMwOTAzMDQgMTAwJSk7Ym9yZGVyLWJvdHRvbToxcHggc29saWQgdmFyKC0tY3JpbXNvbi1kYXJrKTtwYWRkaW5nOjE2cHggMjBweDtkaXNwbGF5OmZsZXg7YWxpZ24taXRlbXM6Y2VudGVyO2p1c3RpZnktY29udGVudDpzcGFjZS1iZXR3ZWVuO2ZsZXgtd3JhcDp3cmFwO2dhcDoxMnB4fQ==' +
  'LmJyYW5ke2Rpc3BsYXk6ZmxleDthbGlnbi1pdGVtczpjZW50ZXI7Z2FwOjEycHh9LmJyYW5kIGltZ3t3aWR0aDo0NHB4O2hlaWdodDo0NHB4O2JvcmRlci1yYWRpdXM6NTAlO2JvcmRlcjoycHggc29saWQgdmFyKC0tY3JpbXNvbik7b2JqZWN0LWZpdDpjb3Zlcn0=' +
  'LmJyYW5kIGgxe2ZvbnQtc2l6ZToxLjJyZW07Y29sb3I6I2ZmZn0uYnJhbmQgc3Bhbntmb250LXNpemU6MC43NXJlbTtiYWNrZ3JvdW5kOnZhcigtLWNyaW1zb24tZGFyayk7cGFkZGluZzoycHggOHB4O2JvcmRlci1yYWRpdXM6OTlweDtjb2xvcjp2YXIoLS1nb2xkKX0=' +
  'bmF2e2Rpc3BsYXk6ZmxleDtnYXA6OHB4O2ZsZXgtd3JhcDp3cmFwO3BhZGRpbmc6MTJweCAyMHB4O2JhY2tncm91bmQ6IzBkMDUwNztib3JkZXItYm90dG9tOjFweCBzb2xpZCB2YXIoLS1ib3JkZXIpO292ZXJmbG93LXg6YXV0b30=' +
  'bmF2IGJ1dHRvbntiYWNrZ3JvdW5kOiMxYTBhMGQ7Y29sb3I6dmFyKC0tdGV4dCk7Ym9yZGVyOjFweCBzb2xpZCB2YXIoLS1ib3JkZXIpO3BhZGRpbmc6OHB4IDE0cHg7Ym9yZGVyLXJhZGl1czo4cHg7Y3Vyc29yOnBvaW50ZXI7Zm9udC1zaXplOjAuODVyZW07Zm9udC13ZWlnaHQ6NjAwfQ==' +
  'bmF2IGJ1dHRvbi5hY3RpdmUsbmF2IGJ1dHRvbjpob3ZlcntiYWNrZ3JvdW5kOnZhcigtLWNyaW1zb24pO2JvcmRlci1jb2xvcjp2YXIoLS1jcmltc29uKTtjb2xvcjojZmZmfQ==' +
  'LmNvbnRhaW5lcnttYXgtd2lkdGg6MTEwMHB4O21hcmdpbjoyMHB4IGF1dG87cGFkZGluZzowIDE2cHh9LnRhYntkaXNwbGF5Om5vbmV9LnRhYi5hY3RpdmV7ZGlzcGxheTpibG9ja30=' +
  'LmNhcmR7YmFja2dyb3VuZDp2YXIoLS1jYXJkKTtib3JkZXI6MXB4IHNvbGlkIHZhcigtLWJvcmRlcik7Ym9yZGVyLXJhZGl1czoxMnB4O3BhZGRpbmc6MjBweDttYXJnaW4tYm90dG9tOjIwcHh9' +
  'aDJ7Zm9udC1zaXplOjEuMXJlbTttYXJnaW4tYm90dG9tOjE0cHg7Y29sb3I6dmFyKC0tZ29sZCk7Ym9yZGVyLWxlZnQ6M3B4IHNvbGlkIHZhcigtLWNyaW1zb24pO3BhZGRpbmctbGVmdDoxMHB4fQ==' +
  'LmdyaWQtMntkaXNwbGF5OmdyaWQ7Z3JpZC10ZW1wbGF0ZS1jb2x1bW5zOnJlcGVhdChhdXRvLWZpdCxtaW5tYXgoMjgwcHgsMWZyKSk7Z2FwOjE2cHh9' +
  'LmdyaWQtM3tkaXNwbGF5OmdyaWQ7Z3JpZC10ZW1wbGF0ZS1jb2x1bW5zOnJlcGVhdChhdXRvLWZpdCxtaW5tYXgoMjQwcHgsMWZyKSk7Z2FwOjE2cHh9' +
  'bGFiZWx7ZGlzcGxheTpibG9jaztmb250LXNpemU6MC44MnJlbTtjb2xvcjp2YXIoLS1tdXRlZCk7bWFyZ2luOjEwcHggMCA0cHh9' +
  'aW5wdXRbdHlwZT0idGV4dCJdLGlucHV0W3R5cGU9Im51bWJlciJdLHNlbGVjdCxpbnB1dFt0eXBlPSJmaWxlIl17d2lkdGg6MTAwJTtwYWRkaW5nOjEwcHg7Ym9yZGVyLXJhZGl1czo4cHg7Ym9yZGVyOjFweCBzb2xpZCB2YXIoLS1ib3JkZXIpO2JhY2tncm91bmQ6IzBhMDQwNTtjb2xvcjojZmZmO2ZvbnQtc2l6ZTowLjlyZW19' +
  'LnRvZ2dsZS1yb3d7ZGlzcGxheTpmbGV4O2FsaWduLWl0ZW1zOmNlbnRlcjtqdXN0aWZ5LWNvbnRlbnQ6c3BhY2UtYmV0d2VlbjtiYWNrZ3JvdW5kOiMxOTBiMGU7cGFkZGluZzoxMHB4IDEycHg7Ym9yZGVyLXJhZGl1czo4cHg7bWFyZ2luLXRvcDoxMHB4O2JvcmRlcjoxcHggc29saWQgIzJiMDkwZn0=' +
  'LmJ0bi1wcmltYXJ5e3dpZHRoOjEwMCU7bWFyZ2luLXRvcDoxNnB4O3BhZGRpbmc6MTJweDtib3JkZXI6bm9uZTtib3JkZXItcmFkaXVzOjhweDtiYWNrZ3JvdW5kOmxpbmVhci1ncmFkaWVudCg5MGRlZyx2YXIoLS1jcmltc29uLWRhcmspLHZhcigtLWNyaW1zb24pKTtjb2xvcjojZmZmO2ZvbnQtd2VpZ2h0OjcwMDtmb250LXNpemU6MC45NXJlbTtjdXJzb3I6cG9pbnRlcn0=' +
  'LmRlbW8tc3RhZ2V7cG9zaXRpb246cmVsYXRpdmU7d2lkdGg6MTAwJTttYXgtd2lkdGg6MzQwcHg7aGVpZ2h0OjM0MHB4O21hcmdpbjowIGF1dG87Ym9yZGVyLXJhZGl1czoxNHB4O292ZXJmbG93OmhpZGRlbjtib3JkZXI6MnB4IHNvbGlkIHZhcigtLWNyaW1zb24pO2Rpc3BsYXk6ZmxleDthbGlnbi1pdGVtczpjZW50ZXI7anVzdGlmeS1jb250ZW50OmNlbnRlcjtiYWNrZ3JvdW5kOiMwYjA1MDZ9' +
  'LmRlbW8tc2hpcnR7d2lkdGg6MjEwcHg7aGVpZ2h0OjIzMHB4O2JvcmRlci1yYWRpdXM6MThweDtkaXNwbGF5OmZsZXg7YWxpZ24taXRlbXM6Y2VudGVyO2p1c3RpZnktY29udGVudDpjZW50ZXI7cG9zaXRpb246cmVsYXRpdmU7Ym94LXNoYWRvdzowIDEycHggMzBweCByZ2JhKDAsMCwwLDAuNyk7YmFja2dyb3VuZDojMTgxMDEyfQ==' +
  'LmRlbW8tZW1ibGVte3RleHQtYWxpZ246Y2VudGVyO3BhZGRpbmc6MTJweDtib3JkZXI6MnB4IGRhc2hlZCByZ2JhKDI1NSwyNTUsMjU1LDAuNDUpO2JvcmRlci1yYWRpdXM6NTAlO3dpZHRoOjEzNXB4O2hlaWdodDoxMzVweDtkaXNwbGF5OmZsZXg7ZmxleC1kaXJlY3Rpb246Y29sdW1uO2FsaWduLWl0ZW1zOmNlbnRlcjtqdXN0aWZ5LWNvbnRlbnQ6Y2VudGVyfQ==' +
  'LmRlbW8td217cG9zaXRpb246YWJzb2x1dGU7aW5zZXQ6MDtiYWNrZ3JvdW5kOnJlcGVhdGluZy1saW5lYXItZ3JhZGllbnQoLTMwZGVnLHJnYmEoMjU1LDI1NSwyNTUsMC4wNykgMHB4LHJnYmEoMjU1LDI1NSwyNTUsMC4wNykgMnB4LHRyYW5zcGFyZW50IDJweCx0cmFuc3BhcmVudCAyOHB4KTtwb2ludGVyLWV2ZW50czpub25lfQ==' +
  'LmRlbW8tYmFkZ2V7cG9zaXRpb246YWJzb2x1dGU7Ym90dG9tOjE0cHg7cmlnaHQ6MTRweDt3aWR0aDo1NnB4O2hlaWdodDo1NnB4O2JvcmRlci1yYWRpdXM6NTAlO2JhY2tncm91bmQ6IzEyMDYwODtib3JkZXI6MnB4IHNvbGlkIHZhcigtLWNyaW1zb24pO2Rpc3BsYXk6ZmxleDtmbGV4LWRpcmVjdGlvbjpjb2x1bW47YWxpZ24taXRlbXM6Y2VudGVyO2p1c3RpZnktY29udGVudDpjZW50ZXI7Zm9udC13ZWlnaHQ6Ym9sZH0=' +
  'LmdhbGxlcnktY2FyZCBpbWd7d2lkdGg6MTAwJTtoZWlnaHQ6MjEwcHg7b2JqZWN0LWZpdDpjb3Zlcjtib3JkZXItcmFkaXVzOjhweDtib3JkZXI6MXB4IHNvbGlkIHZhcigtLWJvcmRlcg==KX0=' +
  'LnBpbGx7ZGlzcGxheTppbmxpbmUtYmxvY2s7Zm9udC1zaXplOjAuNzJyZW07cGFkZGluZzozcHggOHB4O2JvcmRlci1yYWRpdXM6NnB4O2JhY2tncm91bmQ6IzI2MGIxMDtjb2xvcjp2YXIoLS1nb2xkKTttYXJnaW4tcmlnaHQ6NHB4O21hcmdpbi10b3A6NnB4fQ==' +
  'LmF1ZGl0LWl0ZW17Zm9udC1mYW1pbHk6bW9ub3NwYWNlO2ZvbnQtc2l6ZTowLjhyZW07cGFkZGluZzo4cHg7Ym9yZGVyLWJvdHRvbToxcHggc29saWQgIzI0MDgwZDtjb2xvcjojZDhiZmMzfQ==' +
  'PC9zdHlsZT48L2hlYWQ+PGJvZHk+PGhlYWRlcj48ZGl2IGNsYXNzPSJicmFuZCI+PGltZyBpZD0iaGVhZGVySWNvbiIgYWx0PSJUT0QiLz48ZGl2PjxoMT5EcmFnb25UaG9ybkFydCBTdHVkaW8gPHNwYW4+djcuMDwvc3Bhbj48L2gxPjxzbWFsbCBzdHlsZT0iY29sb3I6dmFyKC0tbXV0ZWQpOyI+VGhvcm5lIG9mIERyYWdvbiDigKIgTW9ja3VwLCBDb21wcmVzc29yICZhbXA7IElQIFN1aXRlPC9zbWFsbD48L2Rpdj48L2Rpdj48ZGl2IGlkPSJlbnZCYWRnZXMiPjwvZGl2PjwvaGVhZGVyPg==' +
  'PG5hdj48YnV0dG9uIGNsYXNzPSJhY3RpdmUiIG9uY2xpY2s9Im9wZW5UYWIoJ2RlbW8nLHRoaXMpIj4xLiBJbnRlcmFjdGl2ZSBEZW1vPC9idXR0b24+PGJ1dHRvbiBvbmNsaWNrPSJvcGVuVGFiKCdnZW5lcmF0b3InLHRoaXMpIj4yLiBMaXZlIE1vY2t1cCAmYW1wOyBDb21wcmVzc29yPC9idXR0b24+PGJ1dHRvbiBvbmNsaWNrPSJvcGVuVGFiKCdnYWxsZXJ5Jyx0aGlzKSI+My4gU2hvd2Nhc2UgR2FsbGVyeTwvYnV0dG9uPjxidXR0b24gb25jbGljaz0ib3BlblRhYignc3VicycsdGhpcykiPjQuIFN1YnNjcmlwdGlvbnM8L2J1dHRvbj48YnV0dG9uIG9uY2xpY2s9Im9wZW5UYWIoJ2F1ZGl0Jyx0aGlzKSI+NS4gRGV2LCBJUCBBdWRpdCAmYW1wOyBQV0E8L2J1dHRvbj48L25hdj4=' +
  'PGRpdiBjbGFzcz0iY29udGFpbmVyIj4=' +
  'PGRpdiBpZD0iZGVtbyIgY2xhc3M9InRhYiBhY3RpdmUiPjxkaXYgY2xhc3M9ImNhcmQiPjxoMj5JbnRlcmFjdGl2ZSBNb2NrdXAgJmFtcDsgQmFkZ2UgU2FuZGJveDwvaDI+PGRpdiBjbGFzcz0iZ3JpZC0yIj48ZGl2PjxsYWJlbD5TZWxlY3QgRGVzaWduIFByZXNldDwvbGFiZWw+PHNlbGVjdCBpZD0iZGVtb1ByZXNldCIgb25jaGFuZ2U9InJlbmRlckRlbW8oKSI+PG9wdGlvbiB2YWx1ZT0iUnVieSBCbG9vZHdhcmQiPlJ1YnkgQmxvb2R3YXJkIChDcmltc29uIERyYWdvbik8L29wdGlvbj48b3B0aW9uIHZhbHVlPSJWb2lkdmVpbCBTZXJwZW50Ij5Wb2lkdmVpbCBTZXJwZW50IChTaGFkb3cgJmFtcDsgR29sZCk8L29wdGlvbj48b3B0aW9uIHZhbHVlPSJBc3RyYWwgUHJpc20iPkFzdHJhbCBQcmlzbSAoQ29zbWljIFd5cm0pPC9vcHRpb24+PG9wdGlvbiB2YWx1ZT0iRmlyZSBhbmQgSWNlIj5GaXJlIGFuZCBJY2UgKFlpbi1ZYW5nIERyYWdvbik8L29wdGlvbj48L3NlbGVjdD4=' +
  'PGxhYmVsPkdhcm1lbnQgLyBDYW52YXMgQmFja2dyb3VuZDwvbGFiZWw+PHNlbGVjdCBpZD0iZGVtb0JnIiBvbmNoYW5nZT0icmVuZGVyRGVtbygpIj48b3B0aW9uIHZhbHVlPSIjMGIwNTA2fCMxODEwMTIiPk9ic2lkaWFuIEJsYWNrIFRlZTwvb3B0aW9uPjxvcHRpb24gdmFsdWU9IiMxYTA0MDh8IzU5MDgxNyI+RGVlcCBDcmltc29uIEhvb2RpZTwvb3B0aW9uPjxvcHRpb24gdmFsdWU9IiNkOWQ5ZDl8I2Y3ZjdmNyI+QnJpZ2h0IFN0dWRpbyBXaGl0ZSAoSGlnaCBDb250cmFzdCk8L29wdGlvbj48L3NlbGVjdD4=' +
  'PGRpdiBjbGFzcz0idG9nZ2xlLXJvdyI+PHNwYW4+Q29ybmVyIEJyYW5kIENpcmNsZSBCYWRnZSAoVE9EKTwvc3Bhbj48aW5wdXQgdHlwZT0iY2hlY2tib3giIGlkPSJkZW1vQmFkZ2VUb2dnbGUiIGNoZWNrZWQgb25jaGFuZ2U9InJlbmRlckRlbW8oKSIvPjwvZGl2PjxkaXYgY2xhc3M9InRvZ2dsZS1yb3ciPjxzcGFuPkFudGktVGhlZnQgVGlsZWQgV2F0ZXJtYXJrPC9zcGFuPjxpbnB1dCB0eXBlPSJjaGVja2JveCIgaWQ9ImRlbW9XbVRvZ2dsZSIgY2hlY2tlZCBvbmNoYW5nZT0icmVuZGVyRGVtbygpIi8+PC9kaXY+PC9kaXY+' +
  'PGRpdiBjbGFzcz0iZGVtby1zdGFnZSIgaWQ9ImRlbW9TdGFnZSI+PGRpdiBjbGFzcz0iZGVtby1zaGlydCIgaWQ9ImRlbW9TaGlydCI+PGRpdiBjbGFzcz0iZGVtby1lbWJsZW0iPjxzdHJvbmcgaWQ9ImRlbW9UaXRsZSIgc3R5bGU9ImNvbG9yOnZhcigtLWNyaW1zb24pO2ZvbnQtc2l6ZTowLjlyZW07Ij5SdWJ5IEJsb29kd2FyZDwvc3Ryb25nPjxzbWFsbCBzdHlsZT0iZm9udC1zaXplOjAuNjVyZW07Y29sb3I6I2FhYTttYXJnaW4tdG9wOjRweDsiPlRIT1JORSBPRiBEUkFHT048L3NtYWxsPjwvZGl2PjwvZGl2PjxkaXYgY2xhc3M9ImRlbW8td20iIGlkPSJkZW1vV20iPjwvZGl2PjxkaXYgY2xhc3M9ImRlbW8tYmFkZ2UiIGlkPSJkZW1vQmFkZ2UiPjxzcGFuIHN0eWxlPSJmb250LXNpemU6MC44cmVtO2NvbG9yOiNmZmY7Ij5UT0Q8L3NwYW4+PHNwYW4gc3R5bGU9ImZvbnQtc2l6ZTowLjQ1cmVtO2NvbG9yOnZhcigtLWNyaW1zb24pOyI+T0ZGSUNJQUw8L3NwYW4+PC9kaXY+PC9kaXY+PC9kaXY+PC9kaXY+PC9kaXY+' +
  'PGRpdiBpZD0iZ2VuZXJhdG9yIiBjbGFzcz0idGFiIj48ZGl2IGNsYXNzPSJjYXJkIj48aDI+TGl2ZSBNb2NrdXAgR2VuZXJhdG9yICsgQXV0by1Db21wcmVzc29yICgmbHQ7NU1CKTwvaDI+PGZvcm0gaWQ9Im1vY2t1cEZvcm0iPjxkaXYgY2xhc3M9ImdyaWQtMiI+PGRpdj48bGFiZWw+VXBsb2FkIExvZ28gLyBBcnR3b3JrIChQTkcvSlBHKTwvbGFiZWw+PGlucHV0IHR5cGU9ImZpbGUiIG5hbWU9ImRlc2lnbiIgYWNjZXB0PSJpbWFnZS8qIiByZXF1aXJlZC8+PGxhYmVsPkFydHdvcmsgLyBMaXN0aW5nIFRpdGxlPC9sYWJlbD48aW5wdXQgdHlwZT0idGV4dCIgbmFtZT0idGl0bGUiIHBsYWNlaG9sZGVyPSJlLmcuIFJ1YnkgQmxvb2R3YXJkIERyYWdvbiBUZWUiIHJlcXVpcmVkLz48bGFiZWw+TW9ja3VwIFByb2R1Y3QgVHlwZTwvbGFiZWw+PHNlbGVjdCBuYW1lPSJtb2NrdXBUeXBlIj48b3B0aW9uIHZhbHVlPSJULVNoaXJ0Ij5ULVNoaXJ0IE1vY2t1cDwvb3B0aW9uPjxvcHRpb24gdmFsdWU9Ikhvb2RpZSI+SG9vZGllIE1vY2t1cDwvb3B0aW9uPjxvcHRpb24gdmFsdWU9IlN1YmxpbWF0aW9uIE11ZyI+U3VibGltYXRpb24gTXVnPC9vcHRpb24+PG9wdGlvbiB2YWx1ZT0iRGlnaXRhbCBQTkciPkRpZ2l0YWwgTG9nbyBTaG93Y2FzZTwvb3B0aW9uPjwvc2VsZWN0PjwvZGl2Pg==' +
  'PGRpdiBpZD0iYXVkaXQiIGNsYXNzPSJ0YWIiPjxkaXYgY2xhc3M9ImNhcmQiPjxoMj5QV0EgQXBwIEljb24gVXBkYXRlcjwvaDI+PGZvcm0gaWQ9Imljb25Gb3JtIj48aW5wdXQgdHlwZT0iZmlsZSIgbmFtZT0iaWNvbiIgYWNjZXB0PSJpbWFnZS8qIiByZXF1aXJlZC8+PGJ1dHRvbiB0eXBlPSJzdWJtaXQiIGNsYXNzPSJidG4tcHJpbWFyeSI+VXBkYXRlIFBXQSBBcHAgSWNvbjwvYnV0dG9uPjxwIGlkPSJpY29uU3RhdHVzIiBzdHlsZT0ibWFyZ2luLXRvcDoxMHB4O2ZvbnQtc2l6ZTowLjg1cmVtO2NvbG9yOnZhcigtLWdvbGQpOyI+PC9wPjwvZm9ybT48L2Rpdj48ZGl2IGNsYXNzPSJjYXJkIj48aDI+RGV2ZWxvcGVyICZhbXA7IElQIEF1ZGl0IExvZ3M8L2gyPjxkaXYgaWQ9ImF1ZGl0TGlzdCI+PC9kaXY+PC9kaXY+PC9kaXY+PC9kaXY+' +
  'PHNjcmlwdD4=' +
  'ZnVuY3Rpb24gb3BlblRhYihpZCxidG4pe2RvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGwoIi50YWIiKS5mb3JFYWNoKHQ9PnQuY2xhc3NMaXN0LnJlbW92ZSgiYWN0aXZlIikpO2RvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGwoIm5hdiBidXR0b24iKS5mb3JFYWNoKGI9PmIuY2xhc3NMaXN0LnJlbW92ZSgiYWN0aXZlIikpO2RvY3VtZW50LmdldEVsZW1lbnRCeUlkKGlkKS5jbGFzc0xpc3QuYWRkKCJhY3RpdmUiKTtidG4uY2xhc3NMaXN0LmFkZCgiYWN0aXZlIik7aWYoaWQ9PT0iZ2FsbGVyeSJ8fGlkPT09ImF1ZGl0Iilsb2FkU3RhdGUoKX0=' +
  'ZnVuY3Rpb24gcmVuZGVyRGVtbygpOnt2YXIgcHJlc2V0PWRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCJkZW1vUHJlc2V0IikudmFsdWU7dmFyIHBhcnRzPWRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCJkZW1vQmciKS52YWx1ZS5zcGxpdCgifCIpO2RvY3VtZW50LmdldEVsZW1lbnRCeUlkKCJkZW1vVGl0bGUiKS50ZXh0Q29udGVudD1wcmVzZXQ7ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoImRlbW9TdGFnZSIpLnN0eWxlLmJhY2tncm91bmQ9cGFydHNbMF07ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoImRlbW9TaGlydCIpLnN0eWxlLmJhY2tncm91bmQ9cGFydHNbMV07ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoImRlbW9CYWRnZSIpLnN0eWxlLmRpc3BsYXk9ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoImRlbW9CYWRnZVRvZ2dsZSIpLmNoZWNrZWQ/ImZsZXgiOiJub25lIjtkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgiZGVtb1dtIikuc3R5bGUuZGlzcGxheT1kb2N1bWVudC5nZXRFbGVtZW50QnlJZCgiZGVtb1dtVG9nZ2xlIikuY2hlY2tlZD8iYmxvY2siOiJub25lIn0=' +
  'YXN5bmMgZnVuY3Rpb24gbG9hZFN0YXRlKCl7dmFyIHJycz1hd2FpdCBmZXRjaCgiL2FwaS9zdGF0ZSIpO3ZhciBkYXRhPWF3YWl0IHJycy5qc29uKCk7ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoImhlYWRlckljb24iKS5zcmM9ZGF0YS5jb25maWcuaWNvblVybDtkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgiZW52QmFkZ2VzIikuaW5uZXJIVE1MPSc8c3BhbiBjbGFzcz0icGlsbCI+Q2xvdWRpbmFyeTogJysoZGF0YS5lbnZDaGVjay5jbG91ZGluYXJ5PyJDb25uZWN0ZWQiOiJNaXNzaW5nIik+Jzwvc3Bhbj48c3BhbiBjbGFzcz0icGlsbCI+U2hvcGlmeTogJysoZGF0YS5lbnZDaGVjay5zaG9waWZ5PyJDb25uZWN0ZWQiOiJPcHRpb25hbCIpPic8L3NwYW4+Jztkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgiZ2FsbGVyeUdyaWQiKS5pbm5lckhUTUw9ZGF0YS5nYWxsZXJ5Lm1hcChmdW5jdGlvbihpdGVtKXtyZXR1cm4gJzxkaXYgY2xhc3M9ImNhcmQgZ2FsbGVyeS1jYXJkIj48aW1nIHNyYz0iJytpdGVtLnVybCsnIi8+PGgzIHN0eWxlPSJtYXJnaW4tdG9wOjEwcHg7Zm9udC1zaXplOjFyZW07Ij4nK2l0ZW0udGl0bGUrJzwvaDM+PHNwYW4gY2xhc3M9InBpbGwiPicraXRlbS50eXBlKyc8L3NwYW4+JysodGVtLmJhZGdlPyc8c3BhbiBjbGFzcz0icGlsbCI+VE9EIEJhZGdlPC9zcGFuPic6JycpKyhpdGVtLnNpemVLQj8nPHNwYW4gY2xhc3M9InBpbGwiPicraXRlbS5zaXplS0IrJyBLQjwvc3Bhbj4nOicnKSsnPC9kaXY+J30pLmpvaW4oIiIpO2RvY3VtZW50LmdldEVsZW1lbnRCeUlkKCJhdWRpdExpc3QiKS5pbm5lckhUTUw9ZGF0YS5hdWRpdExvZ3MubWFwKGZ1bmN0aW9uKGwpe3JldHVybiAnPGRpdiBjbGFzcz0iYXVkaXQtaXRlbSI+WycrbC50aW1lLnNwbGl0KCJUIilbMV0uc2xpY2UoMCw4KSsnXSA8c3Ryb25nPicrbC5ldmVudCsnPC9zdHJvbmc+IOKAlCBJUDogJytsLmlwKyc8L2Rpdj4nIH0pLmpvaW4oIiIpfQ==' +
  'ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoIm1vY2t1cEZvcm0iKS5hZGRFdmVudExpc3RlbmVyKCJzdWJtaXQiLGFzeW5jIGZ1bmN0aW9uKGUpe2UucHJldmVudERlZmF1bHQoKTt2YXIgc3Q9ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoImdlblN0YXR1cyIpO3N0LnRleHRDb250ZW50PSJDb21wcmVzc2luZywgYXBwbHlpbmcgVE9EIENpcmNsZSBCYWRnZSAmIHVwbG9hZGluZy4uLiI7dmFyIGZkPW5ldyBGb3JtRGF0YShlLnRhcmdldCk7ZmQuYXBwZW5kKCJhZGRDaXJjbGVCYWRnZSIsZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoImdlbkJhZGdlIikuY2hlY2tlZCk7ZmQuYXBwZW5kKCJhZGRXYXRlcm1hcmsiLGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCJnZW5XbSIpLmNoZWNrZWQpO2ZkLmFwcGVuZCghc3luY1Nob3BpZnkiLGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCJnZW5TaG9waWZ5IikuY2hlY2tlZCk7dmFyIHI9YXdhaXQgZmV0Y2goIi9hcGkvcHJvY2Vzcy1tb2NrdXAiLHttZXRob2Q6IlBPU1QiLGJvZHk6ZmR9KTt2YXIgZD1hd2FpdCByLmpzb24oKTtpZihkLnN1Y2Nlc3Mpe3N0LnRleHRDb250ZW50PSJTdWNjZXNzISBTYXZlZCAoIitkLml0ZW0uc2l6ZUtCKyIgS0IpIOKAoiAiK2QuaXRlbS5zaG9waWZ5U3RhdHVzO2xvYWRTdGF0ZSgpfWVsc2V7c3QudGV4dENvbnRlbnQ9IkVycm9yOiAiK2QuZXJyb3J9fSk7' +
  'ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoImljb25Gb3JtIikuYWRkRXZlbnRMaXN0ZW5lcigic3VibWl0Iixhc3luYyBmdW5jdGlvbihlKXtlLnByZXZlbnREZWZhdWx0KCk7dmFyIHN0PWRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCJpY29uU3RhdHVzIik7c3QudGV4dENvbnRlbnQ9IlVwZGF0aW5nIGljb24uLi4iO3ZhciByPWF3YWl0IGZldGNoKCIvYXBpL3VwZGF0ZS1pY29uIix7bWV0aG9kOiJQT1NUIixib2R5Om5ldyBGb3JtRGF0YShlLnRhcmdldCl9KTt2YXIgZD1hd2FpdCByLmpzb24oKTtpZihkLnN1Y2Nlc3Mpe2RvY3VtZW50LmdldEVsZW1lbnRCeUlkKCJoZWFkZXJJY29uIikuc3JjPWQuaWNvblVybDtzdC50ZXh0Q29udGVudD0iQXBwIEljb24gVXBkYXRlZCEifWVsc2V7c3QudGV4dENvbnRlbnQ9IkVycm9yOiAiK2QuZXJyb3J9fSk7' +
  'bG9hZFN0YXRlKCk7PC9zY3JpcHQ+PC9ib2R5PjwvaHRtbD4=',
  'base64'
).toString('utf8');

app.get('/', (req, res) => {
  res.type('html').send(UI_HTML);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`DragonThornArt Studio v7.0 running on port ${PORT}`));
