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

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

const ADMIN_PIN = process.env.ADMIN_PIN || '7777';
const upload = multer({ storage: multer.memoryStorage() });
const lt = '<';
const gt = '>';
const SVG_NS = ['http:', '', 'www.w3.org', '2000', 'svg'].join('/');

function makeDefaultIcon() {
  const svg =
    lt + 'svg xmlns="' + SVG_NS + '" width="512" height="512" viewBox="0 0 512 512"' + gt +
    lt + 'rect width="512" height="512" rx="100" fill="#120507"/' + gt +
    lt + 'circle cx="256" cy="256" r="210" fill="none" stroke="#dc143c" stroke-width="20"/' + gt +
    lt + 'text x="256" y="275" text-anchor="middle" fill="#ffffff" font-family="Georgia,serif" font-size="125" font-weight="bold"' + gt + 'TOD' + lt + '/text' + gt +
    lt + 'text x="256" y="335" text-anchor="middle" fill="#f5c542" font-family="Arial,sans-serif" font-size="34" font-weight="bold"' + gt + 'STUDIO' + lt + '/text' + gt +
    lt + '/svg' + gt;
  return 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
}

const DEFAULT_ICON_URI = makeDefaultIcon();

let appConfig = {
  appName: 'DragonThornArt Studio',
  version: 'v8.0',
  brandName: 'Thorne of Dragon',
  badgeText: 'TOD',
  iconUrl: DEFAULT_ICON_URI,
  gallery: [
    {
      id: 'demo-1',
      title: 'Thorne of Dragon Studio v8.0',
      type: 'Multi-Product Engine',
      url: DEFAULT_ICON_URI,
      watermarked: true,
      badge: true,
      date: new Date().toLocaleDateString()
    }
  ],
  auditLogs: [
    { time: new Date().toISOString(), event: 'DragonThornArt Studio v8.0 started', ip: 'System', status: 'OK' }
  ]
};

app.use((req, res, next) => {
  const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'Unknown';
  if (req.path.startsWith('/api/')) {
    appConfig.auditLogs.unshift({
      time: new Date().toISOString(),
      event: req.method + ' ' + req.path,
      ip: ip.split(',')[0].trim(),
      status: '200'
    });
    if (appConfig.auditLogs.length > 50) appConfig.auditLogs.pop();
  }
  next();
});

app.get('/manifest.json', (req, res) => {
  res.json({
    name: appConfig.appName + ' ' + appConfig.version,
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
    if (req.body.adminPin !== ADMIN_PIN) {
      return res.status(403).json({ error: 'Invalid Admin PIN.' });
    }
    if (!req.file) return res.status(400).json({ error: 'Walang napiling image file.' });
    const compressed = await sharp(req.file.buffer).resize(512, 512, { fit: 'cover' }).png().toBuffer();
    const b64 = 'data:image/png;base64,' + compressed.toString('base64');
    const result = await cloudinary.uploader.upload(b64, {
      folder: 'dragonthornart_pwa',
      public_id: 'app_icon_' + Date.now()
    });
    appConfig.iconUrl = result.secure_url;
    res.json({ success: true, iconUrl: appConfig.iconUrl });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

function buildProductBaseSvg(productType, garmentColor, w, h) {
  const colorMap = {
    'Obsidian Black': { fill: '#161618', stroke: '#2c2c30', bg1: '#1c191a', bg2: '#090607' },
    'Studio White': { fill: '#f4f4f6', stroke: '#d1d1d6', bg1: '#262223', bg2: '#120e0f' },
    'Crimson Red': { fill: '#6e0b1b', stroke: '#991127', bg1: '#1a0a0d', bg2: '#080304' },
    'Royal Navy': { fill: '#101d38', stroke: '#1e3563', bg1: '#141924', bg2: '#07090d' },
    'Charcoal Gray': { fill: '#33353a', stroke: '#4d5057', bg1: '#1b1c1f', bg2: '#0a0a0c' },
    'Forest Emerald': { fill: '#0e3324', stroke: '#18543c', bg1: '#101c17', bg2: '#060a08' },
    'Royal Gold': { fill: '#b8861b', stroke: '#dba42c', bg1: '#1f190d', bg2: '#0a0804' }
  };
  const c = colorMap[garmentColor] || colorMap['Obsidian Black'];

  let shape = '';
  if (productType === 'T-Shirt') {
    shape =
      lt + 'path d="M 330 160 L 420 130 Q 500 185 580 130 L 670 160 L 840 290 L 760 400 L 680 340 L 680 870 L 320 870 L 320 340 L 240 400 L 160 290 Z" fill="' + c.fill + '" stroke="' + c.stroke + '" stroke-width="8" stroke-linejoin="round"/' + gt +
      lt + 'path d="M 420 130 Q 500 205 580 130" fill="none" stroke="' + c.stroke + '" stroke-width="10"/' + gt;
  } else if (productType === 'Hoodie') {
    shape =
      lt + 'path d="M 310 175 L 400 135 L 600 135 L 690 175 L 860 330 L 780 430 L 695 360 L 695 880 L 305 880 L 305 360 L 220 430 L 140 330 Z" fill="' + c.fill + '" stroke="' + c.stroke + '" stroke-width="8" stroke-linejoin="round"/' + gt +
      lt + 'path d="M 385 140 Q 500 70 615 140 Q 585 225 500 225 Q 415 225 385 140 Z" fill="' + c.fill + '" stroke="' + c.stroke + '" stroke-width="8"/' + gt +
      lt + 'path d="M 375 650 L 625 650 L 650 830 L 350 830 Z" fill="none" stroke="' + c.stroke + '" stroke-width="6"/' + gt;
  } else if (productType === 'Sublimation Mug') {
    shape =
      lt + 'path d="M 650 320 C 800 320, 800 680, 650 680" fill="none" stroke="' + c.fill + '" stroke-width="46" stroke-linecap="round"/' + gt +
      lt + 'path d="M 650 320 C 800 320, 800 680, 650 680" fill="none" stroke="' + c.stroke + '" stroke-width="6"/' + gt +
      lt + 'rect x="250" y="250" width="420" height="500" rx="28" fill="' + c.fill + '" stroke="' + c.stroke + '" stroke-width="8"/' + gt +
      lt + 'ellipse cx="460" cy="255" rx="205" ry="26" fill="' + c.stroke + '"/' + gt;
  } else if (productType === 'Baseball Cap') {
    shape =
      lt + 'path d="M 240 540 C 240 270, 760 270, 760 540 Z" fill="' + c.fill + '" stroke="' + c.stroke + '" stroke-width="8"/' + gt +
      lt + 'path d="M 190 540 Q 500 640 810 540 Q 750 690 500 690 Q 250 690 190 540 Z" fill="' + c.fill + '" stroke="' + c.stroke + '" stroke-width="8"/' + gt +
      lt + 'circle cx="500" cy="332" r="14" fill="' + c.stroke + '"/' + gt;
  } else if (productType === 'Die-Cut Sticker') {
    shape =
      lt + 'circle cx="500" cy="500" r="330" fill="#ffffff" stroke="#d4d4d8" stroke-width="10"/' + gt +
      lt + 'circle cx="500" cy="500" r="305" fill="' + c.fill + '"/' + gt;
  } else if (productType === 'Tote Bag') {
    shape =
      lt + 'path d="M 380 310 C 380 120, 620 120, 620 310" fill="none" stroke="' + c.fill + '" stroke-width="28" stroke-linecap="round"/' + gt +
      lt + 'rect x="270" y="300" width="460" height="540" rx="14" fill="' + c.fill + '" stroke="' + c.stroke + '" stroke-width="8"/' + gt;
  } else if (productType === 'Phone Case') {
    shape =
      lt + 'rect x="330" y="140" width="340" height="720" rx="54" fill="' + c.fill + '" stroke="' + c.stroke + '" stroke-width="10"/' + gt +
      lt + 'rect x="365" y="180" width="110" height="125" rx="24" fill="#09090b" stroke="' + c.stroke + '" stroke-width="4"/' + gt +
      lt + 'circle cx="400" cy="215" r="16" fill="#27272a"/' + gt +
      lt + 'circle cx="400" cy="268" r="16" fill="#27272a"/' + gt +
      lt + 'circle cx="445" cy="242" r="14" fill="#27272a"/' + gt;
  }

  return (
    lt + 'svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" xmlns="' + SVG_NS + '"' + gt +
    lt + 'defs' + gt +
    lt + 'radialGradient id="studioBg" cx="50%" cy="45%" r="65%"' + gt +
    lt + 'stop offset="0%" stop-color="' + c.bg1 + '"/' + gt +
    lt + 'stop offset="100%" stop-color="' + c.bg2 + '"/' + gt +
    lt + '/radialGradient' + gt +
    lt + '/defs' + gt +
    lt + 'rect width="' + w + '" height="' + h + '" fill="url(#studioBg)"/' + gt +
    shape +
    lt + '/svg' + gt
  );
}

app.post('/api/process-mockup', upload.single('design'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Mag-upload muna ng logo/design file.' });

    const mockupType = req.body.mockupType || 'T-Shirt';
    const garmentColor = req.body.garmentColor || 'Obsidian Black';
    const addWatermark = req.body.addWatermark || 'true';
    const addCircleBadge = req.body.addCircleBadge || 'true';
    const maxSizeMB = req.body.maxSizeMB || '4.5';
    const title = req.body.title || 'Thorne of Dragon Artwork';
    const syncShopify = req.body.syncShopify || 'false';
    const priceUSD = req.body.priceUSD || '24.99';
    const adminPin = (req.body.adminPin || '').trim();
    const isAdmin = adminPin === ADMIN_PIN;

    let w = 1000;
    let h = 1000;
    let composedBuffer;

    if (mockupType === 'Digital PNG') {
      composedBuffer = await sharp(req.file.buffer)
        .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
        .png()
        .toBuffer();
      const m = await sharp(composedBuffer).metadata();
      w = m.width || 1000;
      h = m.height || 1000;
    } else {
      const placementMap = {
        'T-Shirt': { box: 290, top: 270, left: 355 },
        'Hoodie': { box: 275, top: 295, left: 362 },
        'Sublimation Mug': { box: 270, top: 365, left: 325 },
        'Baseball Cap': { box: 185, top: 355, left: 407 },
        'Die-Cut Sticker': { box: 440, top: 280, left: 280 },
        'Tote Bag': { box: 310, top: 410, left: 345 },
        'Phone Case': { box: 240, top: 390, left: 380 }
      };
      const pos = placementMap[mockupType] || placementMap['T-Shirt'];

      const baseSvg = buildProductBaseSvg(mockupType, garmentColor, w, h);
      const resizedLogo = await sharp(req.file.buffer)
        .resize(pos.box, pos.box, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .png()
        .toBuffer();

      composedBuffer = await sharp(Buffer.from(baseSvg))
        .composite([{ input: resizedLogo, top: pos.top, left: pos.left }])
        .png()
        .toBuffer();
    }

    let svgLayers = '';

    if (addWatermark === 'true') {
      svgLayers +=
        lt + 'defs' + gt +
        lt + 'pattern id="wm" width="320" height="220" patternUnits="userSpaceOnUse" patternTransform="rotate(-25)"' + gt +
        lt + 'text x="10" y="50" fill="rgba(255,255,255,0.22)" font-family="Arial, sans-serif" font-size="20" font-weight="bold"' + gt + '© ' + appConfig.brandName.toUpperCase() + lt + '/text' + gt +
        lt + 'text x="40" y="130" fill="rgba(220,20,60,0.24)" font-family="Arial, sans-serif" font-size="16" font-weight="bold"' + gt + 'DRAGONTHORNART STUDIO' + lt + '/text' + gt +
        lt + '/pattern' + gt +
        lt + '/defs' + gt +
        lt + 'rect width="100%" height="100%" fill="url(#wm)" /' + gt;
    }

    if (addCircleBadge === 'true') {
      const r = Math.max(48, Math.round(w * 0.065));
      const cx = w - r - Math.round(w * 0.03);
      const cy = h - r - Math.round(h * 0.03);
      const fontSize = Math.round(r * 0.42);
      const subSize = Math.round(r * 0.18);

      svgLayers +=
        lt + 'g' + gt +
        lt + 'circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="#140709" stroke="#dc143c" stroke-width="' + Math.max(3, Math.round(r * 0.08)) + '" /' + gt +
        lt + 'circle cx="' + cx + '" cy="' + cy + '" r="' + (r - 6) + '" fill="none" stroke="#ffd700" stroke-width="1.5" stroke-dasharray="4 3" /' + gt +
        lt + 'text x="' + cx + '" y="' + (cy - 2) + '" text-anchor="middle" fill="#ffffff" font-family="Georgia, serif" font-size="' + fontSize + '" font-weight="bold"' + gt + 'TOD' + lt + '/text' + gt +
        lt + 'text x="' + cx + '" y="' + (cy + subSize + 6) + '" text-anchor="middle" fill="#ff4d6d" font-family="Arial, sans-serif" font-size="' + subSize + '" font-weight="bold"' + gt + 'OFFICIAL' + lt + '/text' + gt +
        lt + '/g' + gt;
    }

    if (svgLayers) {
      const svgStr = lt + 'svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" xmlns="' + SVG_NS + '"' + gt + svgLayers + lt + '/svg' + gt;
      composedBuffer = await sharp(composedBuffer)
        .composite([{ input: Buffer.from(svgStr), top: 0, left: 0 }])
        .jpeg({ quality: 90 })
        .toBuffer();
    } else {
      composedBuffer = await sharp(composedBuffer).jpeg({ quality: 90 }).toBuffer();
    }

    let quality = 88;
    const targetBytes = parseFloat(maxSizeMB) * 1024 * 1024;
    while (composedBuffer.length > targetBytes && quality > 40) {
      quality -= 15;
      composedBuffer = await sharp(composedBuffer).jpeg({ quality: quality }).toBuffer();
    }

    const finalSizeKB = (composedBuffer.length / 1024).toFixed(1);
    const dataUri = 'data:image/jpeg;base64,' + composedBuffer.toString('base64');
    const labelType = mockupType === 'Digital PNG' ? 'Digital PNG' : garmentColor + ' ' + mockupType;

    if (!isAdmin) {
      return res.json({
        success: true,
        mode: 'Guest Instant Mode',
        item: {
          id: 'guest-' + Date.now(),
          title: title,
          type: labelType,
          url: dataUri,
          watermarked: addWatermark === 'true',
          badge: addCircleBadge === 'true',
          sizeKB: finalSizeKB,
          shopifyStatus: 'Guest Download Only (Cloud Saved: Off)',
          date: new Date().toLocaleDateString()
        }
      });
    }

    const cloudRes = await cloudinary.uploader.upload(dataUri, {
      folder: 'dragonthornart_v8',
      resource_type: 'image'
    });

    let shopifyStatus = 'Saved to Cloudinary';
    if (syncShopify === 'true' && process.env.SHOPIFY_SHOP_URL && process.env.SHOPIFY_ACCESS_TOKEN) {
      try {
        await axios.post(
          'https://' + process.env.SHOPIFY_SHOP_URL + '/admin/api/2024-10/products.json',
          {
            product: {
              title: title + ' (' + labelType + ')',
              body_html: appConfig.brandName,
              vendor: 'DragonThornArt',
              product_type: mockupType,
              status: 'active',
              variants: [{ price: priceUSD, requires_shipping: mockupType !== 'Digital PNG' }],
              images: [{ src: cloudRes.secure_url }]
            }
          },
          { headers: { 'X-Shopify-Access-Token': process.env.SHOPIFY_ACCESS_TOKEN, 'Content-Type': 'application/json' } }
        );
        shopifyStatus = 'Saved to Cloudinary & Published to Shopify';
      } catch (sErr) {
        shopifyStatus = 'Shopify Error: ' + sErr.message;
      }
    }

    const newItem = {
      id: 'item-' + Date.now(),
      title: title,
      type: labelType,
      url: cloudRes.secure_url,
      watermarked: addWatermark === 'true',
      badge: addCircleBadge === 'true',
      sizeKB: finalSizeKB,
      shopifyStatus: shopifyStatus,
      date: new Date().toLocaleDateString()
    };

    appConfig.gallery.unshift(newItem);
    res.json({ success: true, mode: 'Owner Admin Mode', item: newItem });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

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

function buildPage(iconUrl) {
  return [
    lt + '!DOCTYPE html' + gt,
    lt + 'html lang="en"' + gt,
    lt + 'head' + gt,
    lt + 'meta charset="UTF-8" /' + gt,
    lt + 'meta name="viewport" content="width=device-width, initial-scale=1.0" /' + gt,
    lt + 'title' + gt + 'DragonThornArt Studio v8.0' + lt + '/title' + gt,
    lt + 'link rel="manifest" href="/manifest.json" /' + gt,
    lt + 'meta name="theme-color" content="#8b0000" /' + gt,
    lt + 'style' + gt,
    ':root { --bg:#080405; --card:#12080a; --border:#3d0c14; --crimson:#dc143c; --crimson-dark:#8b0000; --gold:#f5c542; --text:#f3e9eb; --muted:#a68a8e; }',
    '* { box-sizing:border-box; margin:0; padding:0; font-family:"Segoe UI",system-ui,sans-serif; }',
    'body { background:var(--bg); color:var(--text); padding-bottom:60px; }',
    'header { background:linear-gradient(135deg,#1c0508 0%,#090304 100%); border-bottom:1px solid var(--crimson-dark); padding:16px 20px; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:12px; }',
    '.brand { display:flex; align-items:center; gap:12px; }',
    '.brand img { width:44px; height:44px; border-radius:50%; border:2px solid var(--crimson); object-fit:cover; }',
    '.brand h1 { font-size:1.2rem; color:#fff; }',
    '.brand span { font-size:0.75rem; background:var(--crimson-dark); padding:2px 8px; border-radius:99px; color:var(--gold); }',
    'nav { display:flex; gap:8px; flex-wrap:wrap; padding:12px 20px; background:#0d0507; border-bottom:1px solid var(--border); overflow-x:auto; }',
    'nav button { background:#1a0a0d; color:var(--text); border:1px solid var(--border); padding:8px 14px; border-radius:8px; cursor:pointer; font-size:0.85rem; font-weight:600; }',
    'nav button.active, nav button:hover { background:var(--crimson); border-color:var(--crimson); color:#fff; }',
    '.container { max-width:1100px; margin:20px auto; padding:0 16px; }',
    '.tab { display:none; }',
    '.tab.active { display:block; }',
    '.card { background:var(--card); border:1px solid var(--border); border-radius:12px; padding:20px; margin-bottom:20px; }',
    'h2 { font-size:1.1rem; margin-bottom:14px; color:var(--gold); border-left:3px solid var(--crimson); padding-left:10px; }',
    '.grid-2 { display:grid; grid-template-columns:repeat(auto-fit,minmax(280px,1fr)); gap:16px; }',
    '.grid-3 { display:grid; grid-template-columns:repeat(auto-fit,minmax(240px,1fr)); gap:16px; }',
    'label { display:block; font-size:0.82rem; color:var(--muted); margin:10px 0 4px; }',
    'input[type="text"], input[type="number"], input[type="password"], select, input[type="file"] { width:100%; padding:10px; border-radius:8px; border:1px solid var(--border); background:#0a0405; color:#fff; font-size:0.9rem; }',
    '.toggle-row { display:flex; align-items:center; justify-content:space-between; background:#190b0e; padding:10px 12px; border-radius:8px; margin-top:10px; border:1px solid #2b090f; }',
    '.btn-primary { width:100%; margin-top:16px; padding:12px; border:none; border-radius:8px; background:linear-gradient(90deg,var(--crimson-dark),var(--crimson)); color:#fff; font-weight:700; font-size:0.95rem; cursor:pointer; }',
    '.btn-dl { display:inline-block; margin-top:10px; padding:10px 16px; background:var(--gold); color:#0a0405; font-weight:bold; border-radius:8px; text-decoration:none; font-size:0.88rem; }',
    '.demo-stage { position:relative; width:100%; max-width:340px; height:340px; margin:0 auto; border-radius:14px; overflow:hidden; border:2px solid var(--crimson); display:flex; align-items:center; justify-content:center; background:#0b0506; }',
    '.demo-shirt { width:210px; height:230px; border-radius:18px; display:flex; align-items:center; justify-content:center; position:relative; box-shadow:0 12px 30px rgba(0,0,0,0.7); background:#181012; }',
    '.demo-emblem { text-align:center; padding:12px; border:2px dashed rgba(255,255,255,0.45); border-radius:50%; width:135px; height:135px; display:flex; flex-direction:column; align-items:center; justify-content:center; }',
    '.demo-wm { position:absolute; inset:0; background:repeating-linear-gradient(-30deg,rgba(255,255,255,0.07) 0px,rgba(255,255,255,0.07) 2px,transparent 2px,transparent 28px); pointer-events:none; }',
    '.demo-badge { position:absolute; bottom:14px; right:14px; width:56px; height:56px; border-radius:50%; background:#120608; border:2px solid var(--crimson); display:flex; flex-direction:column; align-items:center; justify-content:center; font-weight:bold; }',
    '.gallery-card img { width:100%; height:240px; object-fit:contain; background:#090405; border-radius:8px; border:1px solid var(--border); }',
    '.pill { display:inline-block; font-size:0.72rem; padding:3px 8px; border-radius:6px; background:#260b10; color:var(--gold); margin-right:4px; margin-top:6px; }',
    '.audit-item { font-family:monospace; font-size:0.8rem; padding:8px; border-bottom:1px solid #24080d; color:#d8bfc3; }',
    lt + '/style' + gt,
    lt + '/head' + gt,
    lt + 'body' + gt,
    lt + 'header' + gt,
    '  ' + lt + 'div class="brand"' + gt,
    '    ' + lt + 'img id="headerIcon" src="' + iconUrl + '" alt="TOD" /' + gt,
    '    ' + lt + 'div' + gt,
    '      ' + lt + 'h1' + gt + 'DragonThornArt Studio ' + lt + 'span' + gt + 'v8.0' + lt + '/span' + gt + lt + '/h1' + gt,
    '      ' + lt + 'small style="color:var(--muted);"' + gt + 'Thorne of Dragon • Multi-Product Mockup &amp; IP Suite' + lt + '/small' + gt,
    '    ' + lt + '/div' + gt,
    '  ' + lt + '/div' + gt,
    '  ' + lt + 'div id="envBadges"' + gt + lt + '/div' + gt,
    lt + '/header' + gt,
    lt + 'nav' + gt,
    '  ' + lt + 'button class="active" onclick="openTab(\'demo\',this)"' + gt + '1. Interactive Demo' + lt + '/button' + gt,
    '  ' + lt + 'button onclick="openTab(\'generator\',this)"' + gt + '2. Multi-Product Mockup Studio' + lt + '/button' + gt,
    '  ' + lt + 'button onclick="openTab(\'gallery\',this)"' + gt + '3. Showcase Gallery' + lt + '/button' + gt,
    '  ' + lt + 'button onclick="openTab(\'subs\',this)"' + gt + '4. Subscriptions' + lt + '/button' + gt,
    '  ' + lt + 'button onclick="openTab(\'audit\',this)"' + gt + '5. Dev, IP Audit &amp; PWA' + lt + '/button' + gt,
    lt + '/nav' + gt,
    lt + 'div class="container"' + gt,
    '  ' + lt + 'div id="demo" class="tab active"' + gt,
    '    ' + lt + 'div class="card"' + gt,
    '      ' + lt + 'h2' + gt + 'Interactive Mockup &amp; Badge Sandbox' + lt + '/h2' + gt,
    '      ' + lt + 'div class="grid-2"' + gt,
    '        ' + lt + 'div' + gt,
    '          ' + lt + 'label' + gt + 'Select Design Preset' + lt + '/label' + gt,
    '          ' + lt + 'select id="demoPreset" onchange="renderDemo()"' + gt,
    '            ' + lt + 'option value="Ruby Bloodward"' + gt + 'Ruby Bloodward (Crimson Dragon)' + lt + '/option' + gt,
    '            ' + lt + 'option value="Voidveil Serpent"' + gt + 'Voidveil Serpent (Shadow &amp; Gold)' + lt + '/option' + gt,
    '            ' + lt + 'option value="Astral Prism"' + gt + 'Astral Prism (Cosmic Wyrm)' + lt + '/option' + gt,
    '            ' + lt + 'option value="Fire and Ice"' + gt + 'Fire and Ice (Yin-Yang Dragon)' + lt + '/option' + gt,
    '          ' + lt + '/select' + gt,
    '          ' + lt + 'label' + gt + 'Garment / Canvas Background' + lt + '/label' + gt,
    '          ' + lt + 'select id="demoBg" onchange="renderDemo()"' + gt,
    '            ' + lt + 'option value="#0b0506|#181012"' + gt + 'Obsidian Black Tee' + lt + '/option' + gt,
    '            ' + lt + 'option value="#1a0408|#6e0b1b"' + gt + 'Deep Crimson Hoodie' + lt + '/option' + gt,
    '            ' + lt + 'option value="#262223|#f4f4f6"' + gt + 'Studio White Tee' + lt + '/option' + gt,
    '            ' + lt + 'option value="#141924|#101d38"' + gt + 'Royal Navy Cap / Mug' + lt + '/option' + gt,
    '          ' + lt + '/select' + gt,
    '          ' + lt + 'div class="toggle-row"' + gt + lt + 'span' + gt + 'Corner Brand Circle Badge (TOD)' + lt + '/span' + gt + lt + 'input type="checkbox" id="demoBadgeToggle" checked onchange="renderDemo()" /' + gt + lt + '/div' + gt,
    '          ' + lt + 'div class="toggle-row"' + gt + lt + 'span' + gt + 'Anti-Theft Tiled Watermark' + lt + '/span' + gt + lt + 'input type="checkbox" id="demoWmToggle" checked onchange="renderDemo()" /' + gt + lt + '/div' + gt,
    '        ' + lt + '/div' + gt,
    '        ' + lt + 'div class="demo-stage" id="demoStage"' + gt,
    '          ' + lt + 'div class="demo-shirt" id="demoShirt"' + gt,
    '            ' + lt + 'div class="demo-emblem"' + gt,
    '              ' + lt + 'strong id="demoTitle" style="color:var(--crimson);font-size:0.9rem;"' + gt + 'Ruby Bloodward' + lt + '/strong' + gt,
    '              ' + lt + 'small style="font-size:0.65rem;color:#aaa;margin-top:4px;"' + gt + 'THORNE OF DRAGON' + lt + '/small' + gt,
    '            ' + lt + '/div' + gt,
    '          ' + lt + '/div' + gt,
    '          ' + lt + 'div class="demo-wm" id="demoWm"' + gt + lt + '/div' + gt,
    '          ' + lt + 'div class="demo-badge" id="demoBadge"' + gt,
    '            ' + lt + 'span style="font-size:0.8rem;color:#fff;"' + gt + 'TOD' + lt + '/span' + gt,
    '            ' + lt + 'span style="font-size:0.45rem;color:var(--crimson);"' + gt + 'OFFICIAL' + lt + '/span' + gt,
    '          ' + lt + '/div' + gt,
    '        ' + lt + '/div' + gt,
    '      ' + lt + '/div' + gt,
    '    ' + lt + '/div' + gt,
    '  ' + lt + '/div' + gt,
    '  ' + lt + 'div id="generator" class="tab"' + gt,
    '    ' + lt + 'div class="card"' + gt,
    '      ' + lt + 'h2' + gt + 'Multi-Product Mockup Studio + Auto-Compressor (&lt;5MB)' + lt + '/h2' + gt,
    '      ' + lt + 'form id="mockupForm"' + gt,
    '        ' + lt + 'div class="grid-2"' + gt,
    '          ' + lt + 'div' + gt,
    '            ' + lt + 'label' + gt + 'Upload Logo / Artwork (Transparent PNG Recommended)' + lt + '/label' + gt,
    '            ' + lt + 'input type="file" name="design" accept="image/*" required /' + gt,
    '            ' + lt + 'label' + gt + 'Artwork / Listing Title' + lt + '/label' + gt,
    '            ' + lt + 'input type="text" name="title" placeholder="e.g. Ruby Bloodward Edition" required /' + gt,
    '            ' + lt + 'label' + gt + 'Product / Merch Type' + lt + '/label' + gt,
    '            ' + lt + 'select name="mockupType"' + gt,
    '              ' + lt + 'option value="T-Shirt"' + gt + 'T-Shirt (Classic Tee)' + lt + '/option' + gt,
    '              ' + lt + 'option value="Hoodie"' + gt + 'Pullover Hoodie' + lt + '/option' + gt,
    '              ' + lt + 'option value="Sublimation Mug"' + gt + 'Ceramic Coffee Mug' + lt + '/option' + gt,
    '              ' + lt + 'option value="Baseball Cap"' + gt + 'Baseball Cap' + lt + '/option' + gt,
    '              ' + lt + 'option value="Die-Cut Sticker"' + gt + 'Die-Cut Vinyl Sticker' + lt + '/option' + gt,
    '              ' + lt + 'option value="Tote Bag"' + gt + 'Canvas Tote Bag' + lt + '/option' + gt,
    '              ' + lt + 'option value="Phone Case"' + gt + 'Tough Phone Case' + lt + '/option' + gt,
    '              ' + lt + 'option value="Digital PNG"' + gt + 'Digital Logo PNG Only (No Merch)' + lt + '/option' + gt,
    '            ' + lt + '/select' + gt,
    '            ' + lt + 'label' + gt + 'Assorted Product Color' + lt + '/label' + gt,
    '            ' + lt + 'select name="garmentColor"' + gt,
    '              ' + lt + 'option value="Obsidian Black"' + gt + 'Obsidian Black' + lt + '/option' + gt,
    '              ' + lt + 'option value="Studio White"' + gt + 'Studio White' + lt + '/option' + gt,
    '              ' + lt + 'option value="Crimson Red"' + gt + 'Crimson Red' + lt + '/option' + gt,
    '              ' + lt + 'option value="Royal Navy"' + gt + 'Royal Navy' + lt + '/option' + gt,
    '              ' + lt + 'option value="Charcoal Gray"' + gt + 'Charcoal Gray' + lt + '/option' + gt,
    '              ' + lt + 'option value="Forest Emerald"' + gt + 'Forest Emerald' + lt + '/option' + gt,
    '              ' + lt + 'option value="Royal Gold"' + gt + 'Royal Gold' + lt + '/option' + gt,
    '            ' + lt + '/select' + gt,
    '          ' + lt + '/div' + gt,
    '          ' + lt + 'div' + gt,
    '            ' + lt + 'label' + gt + 'Auto-Compressor Target Max Size (MB)' + lt + '/label' + gt,
    '            ' + lt + 'input type="number" name="maxSizeMB" value="4.5" step="0.1" max="4.9" /' + gt,
    '            ' + lt + 'div class="toggle-row"' + gt + lt + 'span' + gt + 'Corner Brand Circle Badge (TOD)' + lt + '/span' + gt + lt + 'input type="checkbox" id="genBadge" checked /' + gt + lt + '/div' + gt,
    '            ' + lt + 'div class="toggle-row"' + gt + lt + 'span' + gt + 'Tiled Copyright Watermark' + lt + '/span' + gt + lt + 'input type="checkbox" id="genWm" checked /' + gt + lt + '/div' + gt,
    '            ' + lt + 'label' + gt + 'Owner Admin PIN (Leave blank for Guest Download)' + lt + '/label' + gt,
    '            ' + lt + 'input type="password" name="adminPin" placeholder="Enter PIN to save to Cloudinary &amp; Shopify" /' + gt,
    '            ' + lt + 'div class="toggle-row"' + gt + lt + 'span' + gt + 'Auto-Publish to Shopify Store (Admin Only)' + lt + '/span' + gt + lt + 'input type="checkbox" id="genShopify" /' + gt + lt + '/div' + gt,
    '            ' + lt + 'label' + gt + 'Shopify Price (USD)' + lt + '/label' + gt,
    '            ' + lt + 'input type="number" name="priceUSD" value="24.99" step="0.01" /' + gt,
    '          ' + lt + '/div' + gt,
    '        ' + lt + '/div' + gt,
    '        ' + lt + 'button type="submit" class="btn-primary"' + gt + 'Generate Product Mockup' + lt + '/button' + gt,
    '        ' + lt + 'p id="genStatus" style="margin-top:12px;font-size:0.85rem;color:var(--gold);"' + gt + lt + '/p' + gt,
    '        ' + lt + 'div id="genResult" style="margin-top:14px;"' + gt + lt + '/div' + gt,
    '      ' + lt + '/form' + gt,
    '    ' + lt + '/div' + gt,
  '  ' + lt + '/div' + gt,
  '  ' + lt + 'div id="gallery" class="tab"' + gt + lt + 'div class="card"' + gt + lt + 'h2' + gt + 'DragonThornArt Showcase Gallery (Admin Cloud Saves)' + lt + '/h2' + gt + lt + 'div id="galleryGrid" class="grid-3"' + gt + lt + '/div' + gt + lt + '/div' + gt + lt + '/div' + gt,
  '  ' + lt + 'div id="subs" class="tab"' + gt,
  '    ' + lt + 'div class="grid-3"' + gt,
  '      ' + lt + 'div class="card"' + gt + lt + 'h2' + gt + 'Personal / Fan Tier' + lt + '/h2' + gt + lt + 'p style="font-size:1.5rem;font-weight:bold;margin:8px 0;"' + gt + '$9.99 ' + lt + 'small style="font-size:0.8rem;color:var(--muted);"' + gt + '/ mo' + lt + '/small' + gt + lt + '/p' + gt + lt + 'p style="font-size:0.85rem;color:var(--muted);line-height:1.6;"' + gt + '&bull; Standard watermarked previews' + lt + 'br/' + gt + '&bull; Personal wallpaper &amp; avatar use' + lt + 'br/' + gt + '&bull; Non-commercial rights only' + lt + '/p' + gt + lt + '/div' + gt,
  '      ' + lt + 'div class="card" style="border-color:var(--crimson);"' + gt + lt + 'h2' + gt + 'Merchant POD License' + lt + '/h2' + gt + lt + 'p style="font-size:1.5rem;font-weight:bold;margin:8px 0;color:var(--gold);"' + gt + '$29.00 ' + lt + 'small style="font-size:0.8rem;color:var(--muted);"' + gt + '/ mo' + lt + '/small' + gt + lt + '/p' + gt + lt + 'p style="font-size:0.85rem;color:var(--muted);line-height:1.6;"' + gt + '&bull; Up to 500 physical POD prints/mo' + lt + 'br/' + gt + '&bull; Includes Corner Brand Circle Badge' + lt + 'br/' + gt + '&bull; Authorized Etsy/Shopify merch usage' + lt + '/p' + gt + lt + '/div' + gt,
  '      ' + lt + 'div class="card"' + gt + lt + 'h2' + gt + 'Agency Royalty Partner' + lt + '/h2' + gt + lt + 'p style="font-size:1.5rem;font-weight:bold;margin:8px 0;"' + gt + '$79.00 ' + lt + 'small style="font-size:0.8rem;color:var(--muted);"' + gt + '/ mo' + lt + '/small' + gt + lt + '/p' + gt + lt + 'p style="font-size:0.85rem;color:var(--muted);line-height:1.6;"' + gt + '&bull; Unlimited apparel &amp; merch runs' + lt + 'br/' + gt + '&bull; Co-branded Thorne of Dragon certificate' + lt + 'br/' + gt + '&bull; Priority custom dragon drops' + lt + '/p' + gt + lt + '/div' + gt,
  '    ' + lt + '/div' + gt,
  '  ' + lt + '/div' + gt,
  '  ' + lt + 'div id="audit" class="tab"' + gt,
  '    ' + lt + 'div class="card"' + gt + lt + 'h2' + gt + 'PWA App Icon Updater (Admin PIN Required)' + lt + '/h2' + gt + lt + 'form id="iconForm"' + gt + lt + 'input type="file" name="icon" accept="image/*" required /' + gt + lt + 'label' + gt + 'Admin PIN' + lt + '/label' + gt + lt + 'input type="password" name="adminPin" placeholder="Enter Admin PIN" required /' + gt + lt + 'button type="submit" class="btn-primary"' + gt + 'Update PWA App Icon' + lt + '/button' + gt + lt + 'p id="iconStatus" style="margin-top:10px;font-size:0.85rem;color:var(--gold);"' + gt + lt + '/p' + gt + lt + '/form' + gt + lt + '/div' + gt,
  '    ' + lt + 'div class="card"' + gt + lt + 'h2' + gt + 'Developer &amp; IP Audit Logs' + lt + '/h2' + gt + lt + 'div id="auditList"' + gt + lt + '/div' + gt + lt + '/div' + gt,
  '  ' + lt + '/div' + gt,
  lt + '/div' + gt,
  lt + 'script' + gt,
  'function openTab(id,btn){document.querySelectorAll(\'.tab\').forEach(t=>t.classList.remove(\'active\'));document.querySelectorAll(\'nav button\').forEach(b=>b.classList.remove(\'active\'));document.getElementById(id).classList.add(\'active\');btn.classList.add(\'active\');if(id===\'gallery\'||id===\'audit\')loadState();}',
  'function renderDemo(){const p=document.getElementById(\'demoPreset\').value;const parts=document.getElementById(\'demoBg\').value.split(\'|\');document.getElementById(\'demoTitle\').textContent=p;document.getElementById(\'demoStage\').style.background=parts[0];document.getElementById(\'demoShirt\').style.background=parts[1];document.getElementById(\'demoBadge\').style.display=document.getElementById(\'demoBadgeToggle\').checked?\'flex\':\'none\';document.getElementById(\'demoWm\').style.display=document.getElementById(\'demoWmToggle\').checked?\'block\':\'none\';}',
  'async function loadState(){const res=await fetch(\'/api/state\');const data=await res.json();document.getElementById(\'headerIcon\').src=data.config.iconUrl;document.getElementById(\'envBadges\').innerHTML=\'<span class="pill">Cloudinary: \'+(data.envCheck.cloudinary?\'Connected\':\'Missing\')+\'</span><span class="pill">Shopify: \'+(data.envCheck.shopify?\'Connected\':\'Optional\')+\'</span>\';document.getElementById(\'galleryGrid\').innerHTML=data.gallery.map(item=>\'<div class="card gallery-card"><img src="\'+item.url+\'" alt="\'+item.title+\'"/><h3 style="margin-top:10px;font-size:1rem;">\'+item.title+\'</h3><span class="pill">\'+item.type+\'</span>\'+(item.badge?\'<span class="pill">TOD Badge</span>\':\'\')+(item.sizeKB?\'<span class="pill">\'+item.sizeKB+\' KB</span>\':\'\')+\'<br/><a href="\'+item.url+\'" download="\'+item.title+\'.jpg" target="_blank" class="btn-dl">Download Mockup</a></div>\').join(\'\');document.getElementById(\'auditList\').innerHTML=data.auditLogs.map(l=>\'<div class="audit-item">[\'+l.time.split(\'T\')[1].slice(0,8)+\'] <b>\'+l.event+\'</b> — IP: \'+l.ip+\'</div>\').join(\'\');}',
  'document.getElementById(\'mockupForm\').addEventListener(\'submit\',async(e)=>{e.preventDefault();const st=document.getElementById(\'genStatus\');const resBox=document.getElementById(\'genResult\');st.textContent=\'Rendering product mockup, applying TOD Circle Badge & compressing...\';resBox.innerHTML=\'\';const fd=new FormData(e.target);fd.append(\'addCircleBadge\',document.getElementById(\'genBadge\').checked);fd.append(\'addWatermark\',document.getElementById(\'genWm\').checked);fd.append(\'syncShopify\',document.getElementById(\'genShopify\').checked);const r=await fetch(\'/api/process-mockup\',{method:\'POST\',body:fd});const d=await r.json();if(d.success){st.textContent=d.mode+\' • \'+d.item.type+\' (\'+d.item.sizeKB+\' KB) • \'+d.item.shopifyStatus;resBox.innerHTML=\'<div class="card gallery-card" style="max-width:360px;"><img src="\'+d.item.url+\'"/><br/><a href="\'+d.item.url+\'" download="\'+d.item.title+\'.jpg" class="btn-dl">Download Mockup (\'+d.item.sizeKB+\' KB)</a></div>\';if(d.mode===\'Owner Admin Mode\')loadState();}else{st.textContent=\'Error: \'+d.error;}});',
  'document.getElementById(\'iconForm\').addEventListener(\'submit\',async(e)=>{e.preventDefault();const st=document.getElementById(\'iconStatus\');st.textContent=\'Updating icon...\';const r=await fetch(\'/api/update-icon\',{method:\'POST\',body:new FormData(e.target)});const d=await r.json();if(d.success){document.getElementById(\'headerIcon\').src=d.iconUrl;st.textContent=\'App Icon Updated!\';}else{st.textContent=\'Error: \'+d.error;}});',
  'loadState();',
  lt + '/script' + gt,
  lt + '/body' + gt,
  lt + '/html' + gt
  ].join('\n');
}

app.get('/', (req, res) => {
  res.type('html').send(buildPage(appConfig.iconUrl));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('DragonThornArt Studio v8.0 running on port ' + PORT));
