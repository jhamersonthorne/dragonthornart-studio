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
        // 2. Build SVG Overlays (Tiled Watermark + Toggleable Corner Brand Circle Badge)
    const meta = await sharp(processedBuffer).metadata();
    const w = meta.width || 1000;
    const h = meta.height || 1000;
    const lt = '<';
    const gt = '>';

    let svgLayers = '';

    if (addWatermark === 'true') {
      svgLayers += [
        `${lt}defs${gt}`,
        `  ${lt}pattern id="wm" width="320" height="220" patternUnits="userSpaceOnUse" patternTransform="rotate(-25)"${gt}`,
        `    ${lt}text x="10" y="50" fill="rgba(255,255,255,0.22)" font-family="Arial, sans-serif" font-size="20" font-weight="bold"${gt}© ${appConfig.brandName.toUpperCase()}${lt}/text${gt}`,
        `    ${lt}text x="40" y="130" fill="rgba(220,20,60,0.24)" font-family="Arial, sans-serif" font-size="16" font-weight="bold"${gt}DRAGONTHORNART STUDIO${lt}/text${gt}`,
        `  ${lt}/pattern${gt}`,
        `${lt}/defs${gt}`,
        `${lt}rect width="100%" height="100%" fill="url(#wm)" /${gt}`
      ].join('');
    }

    if (addCircleBadge === 'true') {
      const r = Math.max(48, Math.round(w * 0.065));
      const cx = w - r - Math.round(w * 0.03);
      const cy = h - r - Math.round(h * 0.03);
      const fontSize = Math.round(r * 0.42);
      const subSize = Math.round(r * 0.18);

      svgLayers += [
        `${lt}g${gt}`,
        `  ${lt}circle cx="${cx}" cy="${cy}" r="${r}" fill="#140709" stroke="#dc143c" stroke-width="${Math.max(3, Math.round(r * 0.08))}" /${gt}`,
        `  ${lt}circle cx="${cx}" cy="${cy}" r="${r - 6}" fill="none" stroke="#ffd700" stroke-width="1.5" stroke-dasharray="4 3" /${gt}`,
        `  ${lt}text x="${cx}" y="${cy - 2}" text-anchor="middle" fill="#ffffff" font-family="Georgia, serif" font-size="${fontSize}" font-weight="bold"${gt}TOD${lt}/text${gt}`,
        `  ${lt}text x="${cx}" y="${cy + subSize + 6}" text-anchor="middle" fill="#ff4d6d" font-family="Arial, sans-serif" font-size="${subSize}" font-weight="bold"${gt}OFFICIAL${lt}/text${gt}`,
        `${lt}/g${gt}`
      ].join('');
    }

    if (svgLayers) {
      const overlaySvg = Buffer.from(`${lt}svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" xmlns="http://w3.org"${gt}${svgLayers}${lt}/svg${gt}`);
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
// FRONTEND UI (DARK CRIMSON & BLACK THEME)
// ==========================================
function buildPage(iconUrl) {
  const lt = '<';
  const gt = '>';
  return [
    `${lt}!DOCTYPE html${gt}`,
    `${lt}html lang="en"${gt}`,
    `${lt}head${gt}`,
    `${lt}meta charset="UTF-8" /${gt}`,
    `${lt}meta name="viewport" content="width=device-width, initial-scale=1.0" /${gt}`,
    `${lt}title${gt}DragonThornArt Studio v7.0${lt}/title${gt}`,
    `${lt}link rel="manifest" href="/manifest.json" /${gt}`,
    `${lt}meta name="theme-color" content="#8b0000" /${gt}`,
    `${lt}style${gt}`,
    `:root { --bg:#080405; --card:#12080a; --border:#3d0c14; --crimson:#dc143c; --crimson-dark:#8b0000; --gold:#f5c542; --text:#f3e9eb; --muted:#a68a8e; }`,
    `* { box-sizing:border-box; margin:0; padding:0; font-family:"Segoe UI",system-ui,sans-serif; }`,
    `body { background:var(--bg); color:var(--text); padding-bottom:60px; }`,
    `header { background:linear-gradient(135deg,#1c0508 0%,#090304 100%); border-bottom:1px solid var(--crimson-dark); padding:16px 20px; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:12px; }`,
    `.brand { display:flex; align-items:center; gap:12px; }`,
    `.brand img { width:44px; height:44px; border-radius:50%; border:2px solid var(--crimson); object-fit:cover; }`,
    `.brand h1 { font-size:1.2rem; color:#fff; }`,
    `.brand span { font-size:0.75rem; background:var(--crimson-dark); padding:2px 8px; border-radius:99px; color:var(--gold); }`,
    `nav { display:flex; gap:8px; flex-wrap:wrap; padding:12px 20px; background:#0d0507; border-bottom:1px solid var(--border); overflow-x:auto; }`,
    `nav button { background:#1a0a0d; color:var(--text); border:1px solid var(--border); padding:8px 14px; border-radius:8px; cursor:pointer; font-size:0.85rem; font-weight:600; }`,
    `nav button.active, nav button:hover { background:var(--crimson); border-color:var(--crimson); color:#fff; }`,
    `.container { max-width:1100px; margin:20px auto; padding:0 16px; }`,
    `.tab { display:none; }`,
    `.tab.active { display:block; }`,
    `.card { background:var(--card); border:1px solid var(--border); border-radius:12px; padding:20px; margin-bottom:20px; }`,
    `h2 { font-size:1.1rem; margin-bottom:14px; color:var(--gold); border-left:3px solid var(--crimson); padding-left:10px; }`,
    `.grid-2 { display:grid; grid-template-columns:repeat(auto-fit,minmax(280px,1fr)); gap:16px; }`,
    `.grid-3 { display:grid; grid-template-columns:repeat(auto-fit,minmax(240px,1fr)); gap:16px; }`,
    `label { display:block; font-size:0.82rem; color:var(--muted); margin:10px 0 4px; }`,
    `input[type="text"], input[type="number"], select, input[type="file"] { width:100%; padding:10px; border-radius:8px; border:1px solid var(--border); background:#0a0405; color:#fff; font-size:0.9rem; }`,
    `.toggle-row { display:flex; align-items:center; justify-content:space-between; background:#190b0e; padding:10px 12px; border-radius:8px; margin-top:10px; border:1px solid #2b090f; }`,
    `.btn-primary { width:100%; margin-top:16px; padding:12px; border:none; border-radius:8px; background:linear-gradient(90deg,var(--crimson-dark),var(--crimson)); color:#fff; font-weight:700; font-size:0.95rem; cursor:pointer; }`,
    `.demo-stage { position:relative; width:100%; max-width:340px; height:340px; margin:0 auto; border-radius:14px; overflow:hidden; border:2px solid var(--crimson); display:flex; align-items:center; justify-content:center; background:#0b0506; }`,
    `.demo-shirt { width:210px; height:230px; border-radius:18px; display:flex; align-items:center; justify-content:center; position:relative; box-shadow:0 12px 30px rgba(0,0,0,0.7); background:#181012; }`,
    `.demo-emblem { text-align:center; padding:12px; border:2px dashed rgba(255,255,255,0.45); border-radius:50%; width:135px; height:135px; display:flex; flex-direction:column; align-items:center; justify-content:center; }`,
    `.demo-wm { position:absolute; inset:0; background:repeating-linear-gradient(-30deg,rgba(255,255,255,0.07) 0px,rgba(255,255,255,0.07) 2px,transparent 2px,transparent 28px); pointer-events:none; }`,
    `.demo-badge { position:absolute; bottom:14px; right:14px; width:56px; height:56px; border-radius:50%; background:#120608; border:2px solid var(--crimson); display:flex; flex-direction:column; align-items:center; justify-content:center; font-weight:bold; }`,
    `.gallery-card img { width:100%; height:210px; object-fit:cover; border-radius:8px; border:1px solid var(--border); }`,
    `.pill { display:inline-block; font-size:0.72rem; padding:3px 8px; border-radius:6px; background:#260b10; color:var(--gold); margin-right:4px; margin-top:6px; }`,
    `.audit-item { font-family:monospace; font-size:0.8rem; padding:8px; border-bottom:1px solid #24080d; color:#d8bfc3; }`,
    `${lt}/style${gt}`,
    `${lt}/head${gt}`,
    `${lt}body${gt}`,
    `${lt}header${gt}`,
    `  ${lt}div class="brand"${gt}`,
    `    ${lt}img id="headerIcon" src="${iconUrl}" alt="TOD" /${gt}`,
    `    ${lt}div${gt}`,
    `      ${lt}h1${gt}DragonThornArt Studio ${lt}span${gt}v7.0${lt}/span${gt}${lt}/h1${gt}`,
    `      ${lt}small style="color:var(--muted);"${gt}Thorne of Dragon • Mockup, Compressor &amp; IP Suite${lt}/small${gt}`,
    `    ${lt}/div${gt}`,
    `  ${lt}/div${gt}`,
    `  ${lt}div id="envBadges"${gt}${lt}/div${gt}`,
    `${lt}/header${gt}`,
    `${lt}nav${gt}`,
    `  ${lt}button class="active" onclick="openTab('demo',this)"${gt}1. Interactive Demo${lt}/button${gt}`,
    `  ${lt}button onclick="openTab('generator',this)"${gt}2. Live Mockup &amp; Compressor${lt}/button${gt}`,
    `  ${lt}button onclick="openTab('gallery',this)"${gt}3. Showcase Gallery${lt}/button${gt}`,
    `  ${lt}button onclick="openTab('subs',this)"${gt}4. Subscriptions${lt}/button${gt}`,
    `  ${lt}button onclick="openTab('audit',this)"${gt}5. Dev, IP Audit &amp; PWA${lt}/button${gt}`,
    `${lt}/nav${gt}`,
    `${lt}div class="container"${gt}`,
    `  ${lt}div id="demo" class="tab active"${gt}`,
    `    ${lt}div class="card"${gt}`,
    `      ${lt}h2${gt}Interactive Mockup &amp; Badge Sandbox${lt}/h2${gt}`,
    `      ${lt}div class="grid-2"${gt}`,
    `        ${lt}div${gt}`,
    `          ${lt}label${gt}Select Design Preset${lt}/label${gt}`,
    `          ${lt}select id="demoPreset" onchange="renderDemo()"${gt}`,
    `            ${lt}option value="Ruby Bloodward"${gt}Ruby Bloodward (Crimson Dragon)${lt}/option${gt}`,
    `            ${lt}option value="Voidveil Serpent"${gt}Voidveil Serpent (Shadow &amp; Gold)${lt}/option${gt}`,
    `            ${lt}option value="Astral Prism"${gt}Astral Prism (Cosmic Wyrm)${lt}/option${gt}`,
    `            ${lt}option value="Fire and Ice"${gt}Fire and Ice (Yin-Yang Dragon)${lt}/option${gt}`,
    `          ${lt}/select${gt}`,
    `          ${lt}label${gt}Garment / Canvas Background${lt}/label${gt}`,
    `          ${lt}select id="demoBg" onchange="renderDemo()"${gt}`,
    `            ${lt}option value="#0b0506|#181012"${gt}Obsidian Black Tee${lt}/option${gt}`,
    `            ${lt}option value="#1a0408|#590817"${gt}Deep Crimson Hoodie${lt}/option${gt}`,
    `            ${lt}option value="#d9d9d9|#f7f7f7"${gt}Bright Studio White (High Contrast)${lt}/option${gt}`,
    `          ${lt}/select${gt}`,
    `          ${lt}div class="toggle-row"${gt}${lt}span${gt}Corner Brand Circle Badge (TOD)${lt}/span${gt}${lt}input type="checkbox" id="demoBadgeToggle" checked onchange="renderDemo()" /${gt}${lt}/div${gt}`,
    `          ${lt}div class="toggle-row"${gt}${lt}span${gt}Anti-Theft Tiled Watermark${lt}/span${gt}${lt}input type="checkbox" id="demoWmToggle" checked onchange="renderDemo()" /${gt}${lt}/div${gt}`,
    `        ${lt}/div${gt}`,
    `        ${lt}div class="demo-stage" id="demoStage"${gt}`,
    `          ${lt}div class="demo-shirt" id="demoShirt"${gt}`,
    `            ${lt}div class="demo-emblem"${gt}`,
    `              ${lt}strong id="demoTitle" style="color:var(--crimson);font-size:0.9rem;"${gt}Ruby Bloodward${lt}/strong${gt}`,
    `              ${lt}small style="font-size:0.65rem;color:#aaa;margin-top:4px;"${gt}THORNE OF DRAGON${lt}/small${gt}`,
    `            ${lt}/div${gt}`,
    `          ${lt}/div${gt}`,
    `          ${lt}div class="demo-wm" id="demoWm"${gt}${lt}/div${gt}`,
    `          ${lt}div class="demo-badge" id="demoBadge"${gt}`,
    `            ${lt}span style="font-size:0.8rem;color:#fff;"${gt}TOD${lt}/span${gt}`,
    `            ${lt}span style="font-size:0.45rem;color:var(--crimson);"${gt}OFFICIAL${lt}/span${gt}`,
    `          ${lt}/div${gt}`,
    `        ${lt}/div${gt}`,
    `      ${lt}/div${gt}`,
    `    ${lt}/div${gt}`,
    `  ${lt}/div${gt}`,
    `  ${lt}div id="generator" class="tab"${gt}`,
    `    ${lt}div class="card"${gt}`,
    `      ${lt}h2${gt}Live Mockup Generator + Auto-Compressor (&lt;5MB)${lt}/h2${gt}`,
    `      ${lt}form id="mockupForm"${gt}`,
    `        ${lt}div class="grid-2"${gt}`,
    `          ${lt}div${gt}`,
    `            ${lt}label${gt}Upload Logo / Artwork (PNG/JPG)${lt}/label${gt}`,
    `            ${lt}input type="file" name="design" accept="image/*" required /${gt}`,
    `            ${lt}label${gt}Artwork / Listing Title${lt}/label${gt}`,
    `            ${lt}input type="text" name="title" placeholder="e.g. Ruby Bloodward Dragon Tee" required /${gt}`,
    `            ${lt}label${gt}Mockup Product Type${lt}/label${gt}`,
    `            ${lt}select name="mockupType"${gt}`,
    `              ${lt}option value="T-Shirt"${gt}T-Shirt Mockup${lt}/option${gt}`,
    `              ${lt}option value="Hoodie"${gt}Hoodie Mockup${lt}/option${gt}`,
    `              ${lt}option value="Sublimation Mug"${gt}Sublimation Mug${lt}/option${gt}`,
    `              ${lt}option value="Digital PNG"${gt}Digital Logo Showcase${lt}/option${gt}`,
                        `${lt}/select${gt}
          ${lt}/div${gt}
          ${lt}div${gt}
            ${lt}label${gt}Auto-Compressor Target Max Size (MB)${lt}/label${gt}
            ${lt}input type="number" name="maxSizeMB" value="4.5" step="0.1" max="4.9" /${gt}
            ${lt}div class="toggle-row"${gt}${lt}span${gt}Corner Brand Circle Badge (TOD)${lt}/span${gt}${lt}input type="checkbox" id="genBadge" checked /${gt}${lt}/div${gt}
            ${lt}div class="toggle-row"${gt}${lt}span${gt}Tiled Copyright Watermark${lt}/span${gt}${lt}input type="checkbox" id="genWm" checked /${gt}${lt}/div${gt}
            ${lt}div class="toggle-row"${gt}${lt}span${gt}Auto-Publish to Shopify Store${lt}/span${gt}${lt}input type="checkbox" id="genShopify" /${gt}${lt}/div${gt}
            ${lt}label${gt}Shopify Price (USD)${lt}/label${gt}
            ${lt}input type="number" name="priceUSD" value="24.99" step="0.01" /${gt}
           ${lt}/div${gt}
        ${lt}/div${gt}
        ${lt}button type="submit" class="btn-primary"${gt}Generate Mockup, Compress &amp; Upload${lt}/button${gt}
        ${lt}p id="genStatus" style="margin-top:12px;font-size:0.85rem;color:var(--gold);"${gt}${lt}/p${gt}
      ${lt}/form${gt}
    ${lt}/div${gt}
  ${lt}/div${gt}
  ${lt}div id="gallery" class="tab"${gt}${lt}div class="card"${gt}${lt}h2${gt}DragonThornArt Showcase Gallery${lt}/h2${gt}${lt}div id="galleryGrid" class="grid-3"${gt}${lt}/div${gt}${lt}/div${gt}${lt}/div${gt}
  ${lt}div id="subs" class="tab"${gt}
    ${lt}div class="grid-3"${gt}
      ${lt}div class="card"${gt}${lt}h2${gt}Personal / Fan Tier${lt}/h2${gt}${lt}p style="font-size:1.5rem;font-weight:bold;margin:8px 0;"${gt}$9.99 ${lt}small style="font-size:0.8rem;color:var(--muted);"${gt}/ mo${lt}/small${gt}${lt}/p${gt}${lt}p style="font-size:0.85rem;color:var(--muted);line-height:1.6;"${gt}&bull; Standard watermarked previews${lt}br/${gt}&bull; Personal wallpaper &amp; avatar use${lt}br/${gt}&bull; Non-commercial rights only${lt}/p${gt}${lt}/div${gt}
      ${lt}div class="card" style="border-color:var(--crimson);"${gt}${lt}h2${gt}Merchant POD License${lt}/h2${gt}${lt}p style="font-size:1.5rem;font-weight:bold;margin:8px 0;color:var(--gold);"${gt}$29.00 ${lt}small style="font-size:0.8rem;color:var(--muted);"${gt}/ mo${lt}/small${gt}${lt}/p${gt}${lt}p style="font-size:0.85rem;color:var(--muted);line-height:1.6;"${gt}&bull; Up to 500 physical POD prints/mo${lt}br/${gt}&bull; Includes Corner Brand Circle Badge${lt}br/${gt}&bull; Authorized Etsy/Shopify merch usage${lt}/p${gt}${lt}/div${gt}
      ${lt}div class="card"${gt}${lt}h2${gt}Agency Royalty Partner${lt}/h2${gt}${lt}p style="font-size:1.5rem;font-weight:bold;margin:8px 0;"${gt}$79.00 ${lt}small style="font-size:0.8rem;color:var(--muted);"${gt}/ mo${lt}/small${gt}${lt}/p${gt}${lt}p style="font-size:0.85rem;color:var(--muted);line-height:1.6;"${gt}&bull; Unlimited apparel &amp; merch runs${lt}br/${gt}&bull; Co-branded Thorne of Dragon certificate${lt}br/${gt}&bull; Priority custom dragon drops${lt}/p${gt}${lt}/div${gt}
    ${lt}/div${gt}
  ${lt}/div${gt}
  ${lt}div id="audit" class="tab"${gt}
    ${lt}div class="card"${gt}${lt}h2${gt}PWA App Icon Updater${lt}/h2${gt}${lt}form id="iconForm"${gt}${lt}input type="file" name="icon" accept="image/*" required /${gt}${lt}button type="submit" class="btn-primary"${gt}Update PWA App Icon${lt}/button${gt}${lt}p id="iconStatus" style="margin-top:10px;font-size:0.85rem;color:var(--gold);"${gt}${lt}/p${gt}${lt}/form${gt}${lt}/div${gt}
    ${lt}div class="card"${gt}${lt}h2${gt}Developer &amp; IP Audit Logs${lt}/h2${gt}${lt}div id="auditList"${gt}${lt}/div${gt}${lt}/div${gt}
  ${lt}/div${gt}
${lt}/div${gt}
${lt}script${gt}
function openTab(id,btn){document.querySelectorAll('.tab').forEach(t=>t.classList.remove('active'));document.querySelectorAll('nav button').forEach(b=>b.classList.remove('active'));document.getElementById(id).classList.add('active');btn.classList.add('active');if(id==='gallery'||id==='audit')loadState();}
function renderDemo(){const p=document.getElementById('demoPreset').value;const parts=document.getElementById('demoBg').value.split('|');document.getElementById('demoTitle').textContent=p;document.getElementById('demoStage').style.background=parts[0];document.getElementById('demoShirt').style.background=parts[1];document.getElementById('demoBadge').style.display=document.getElementById('demoBadgeToggle').checked?'flex':'none';document.getElementById('demoWm').style.display=document.getElementById('demoWmToggle').checked?'block':'none';}
async function loadState(){const res=await fetch('/api/state');const data=await res.json();document.getElementById('headerIcon').src=data.config.iconUrl;document.getElementById('envBadges').innerHTML='<span class="pill">Cloudinary: '+(data.envCheck.cloudinary?'Connected':'Missing')+'</span><span class="pill">Shopify: '+(data.envCheck.shopify?'Connected':'Optional')+'</span>';document.getElementById('galleryGrid').innerHTML=data.gallery.map(item=>'<div class="card gallery-card"><img src="'+item.url+'" alt="'+item.title+'"/><h3 style="margin-top:10px;font-size:1rem;">'+item.title+'</h3><span class="pill">'+item.type+'</span>'+(item.badge?'<span class="pill">TOD Badge</span>':'')+(item.sizeKB?'<span class="pill">'+item.sizeKB+' KB</span>':'')+'</div>').join('');document.getElementById('auditList').innerHTML=data.auditLogs.map(l=>'<div class="audit-item">['+l.time.split('T')[1].slice(0,8)+'] <b>'+l.event+'</b> — IP: '+l.ip+'</div>').join('');}
document.getElementById('mockupForm').addEventListener('submit',async(e)=>{e.preventDefault();const st=document.getElementById('genStatus');st.textContent='Compressing, applying TOD Circle Badge & uploading...';const fd=new FormData(e.target);fd.append('addCircleBadge',document.getElementById('genBadge').checked);fd.append('addWatermark',document.getElementById('genWm').checked);fd.append('syncShopify',document.getElementById('genShopify').checked);const r=await fetch('/api/process-mockup',{method:'POST',body:fd});const d=await r.json();if(d.success){st.textContent='Success! Saved ('+d.item.sizeKB+' KB) • '+d.item.shopifyStatus;loadState();}else{st.textContent='Error: '+d.error;}});
document.getElementById('iconForm').addEventListener('submit',async(e)=>{e.preventDefault();const st=document.getElementById('iconStatus');st.textContent='Updating icon...';const r=await fetch('/api/update-icon',{method:'POST',body:new FormData(e.target)});const d=await r.json();if(d.success){document.getElementById('headerIcon').src=d.iconUrl;st.textContent='App Icon Updated!';}else{st.textContent='Error: '+d.error;}});
loadState();
${lt}/script${gt}
${lt}/body${gt}
${lt}/html${gt}`
  ].join('\n');
}


app.get('/', (req, res) => {
  res.type('html').send(buildPage(appConfig.iconUrl));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`DragonThornArt Studio v7.0 running on port ${PORT}`));
