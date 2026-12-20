require('dotenv').config();
const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const multer = require('multer');
const cloudinary = require('cloudinary').v2;
const axios = require('axios');

const app = express();
const PORT = process.env.PORT || 3000;

app.set('trust proxy', true);
app.use(cors());
app.use(express.json({ verify: (req, res, buf) => { req.rawBody = buf; } }));
app.use(express.urlencoded({ extended: true }));

const upload = multer({ storage: multer.memoryStorage() });

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true
});


  let customAppIcon = process.env.APP_ICON_URL || '/icon-512.png';

const fallbackPngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
app.get(['/icon-192.png', '/icon-512.png'], (req, res) => {
  if (customAppIcon && customAppIcon.startsWith('http')) return res.redirect(customAppIcon);
  const img = Buffer.from(fallbackPngBase64, 'base64');
  res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': img.length });
  res.end(img);
});

function buildStudioUrls(publicId) {
  const wmText = encodeURIComponent(process.env.WATERMARK_TEXT || '© TOD/DRAGONTHORNART');
  const watermarkedPreview = cloudinary.url(publicId, {
    transformation: [
      { width: 1200, height: 1200, crop: 'limit', quality: 'auto' },
      { overlay: { font_family: 'Arial', font_size: 24, font_weight: 'bold', text: wmText }, color: '#FFFFFF', opacity: 32, flags: 'tiled', angle: -30 }
    ]
  });
  const mockups = {
    tshirt: cloudinary.url(publicId, {
      transformation: [
        { width: 420, height: 480, crop: 'fit' },
        { background: '#121215', width: 1000, height: 1200, crop: 'pad' },
        { overlay: { font_family: 'Arial', font_size: 24, font_weight: 'bold', text: wmText }, color: '#FFFFFF', opacity: 30, flags: 'tiled', angle: -30 }
      ]
    }),
    hoodie: cloudinary.url(publicId, {
      transformation: [
        { width: 400, height: 460, crop: 'fit' },
        { background: '#18090c', width: 1000, height: 1200, crop: 'pad' },
        { overlay: { font_family: 'Arial', font_size: 24, font_weight: 'bold', text: wmText }, color: '#FFFFFF', opacity: 30, flags: 'tiled', angle: -30 }
      ]
    }),
    mug: cloudinary.url(publicId, {
      transformation: [
        { width: 480, height: 420, crop: 'fit' },
        { background: '#1a1a1f', width: 1000, height: 1000, crop: 'pad' },
        { overlay: { font_family: 'Arial', font_size: 24, font_weight: 'bold', text: wmText }, color: '#FFFFFF', opacity: 30, flags: 'tiled', angle: -30 }
      ]
    })
  };
  return { watermarkedPreview, mockups };
}

app.get('/api/health', (req, res) => res.status(200).json({ status: 'OK', app: 'DragonThornArt Studio v7.0' }));

app.get('/api/client-info', (req, res) => {
  const forwarded = req.headers['x-forwarded-for'];
  const clientIp = forwarded ? forwarded.split(',')[0].trim() : req.socket.remoteAddress;
  res.json({ success: true, ip: clientIp || 'Unavailable', userAgent: req.headers['user-agent'] || 'Unknown Device', serverTime: new Date().toISOString() });
});

app.get('/api/gallery', async (req, res) => {
  try {
    const result = await cloudinary.search.expression('folder:dragonthornart/*').sort_by('created_at', 'desc').max_results(50).execute();
    const items = result.resources.map((item) => {
      const urls = buildStudioUrls(item.public_id);
      return { id: item.public_id, title: item.filename, previewUrl: urls.watermarkedPreview, mockups: urls.mockups };
    });
    res.json({ success: true, items });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/upload', upload.single('artwork'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, error: 'Walang napiling PNG file.' });
    const rawName = req.file.originalname ? req.file.originalname.replace(/\.[^/.]+$/, '') : 'TOD_Dragon_Asset';
    const finalTitle = (req.body.title && req.body.title.trim()) ? req.body.title.trim() : rawName;
    const cleanId = finalTitle.replace(/[^a-zA-Z0-9_-]/g, '_');
    const finalPrice = req.body.price && parseFloat(req.body.price) > 0 ? parseFloat(req.body.price).toFixed(2) : (req.body.category === 'Bundle' ? '14.99' : '7.99');

    const uploadResult = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder: 'dragonthornart', public_id: `${cleanId}_${Date.now()}`, resource_type: 'image' },
        (error, result) => (error ? reject(error) : resolve(result))
      );
      stream.end(req.file.buffer);
    });

    const { watermarkedPreview, mockups } = buildStudioUrls(uploadResult.public_id);
    let shopifyProduct = null;

    if (req.body.syncShopify === 'true' && process.env.SHOPIFY_STORE_URL && process.env.SHOPIFY_ACCESS_TOKEN) {
      const licenseNote = `<hr><p><strong>Commercial License Included:</strong> Non-exclusive commercial &amp; POD rights by <em>Thorne of Dragon / DragonThornArt</em>. High-Res 300 DPI (4500x5400 PNG).</p>`;
      const shopifyEndpoint = `https://${process.env.SHOPIFY_STORE_URL}/admin/api/2024-10/products.json`;
      const payload = {
        product: {
          title: finalTitle,
          body_html: (req.body.description || '<p>Original Dark Fantasy Artwork by DragonThornArt.</p>') + licenseNote,
          vendor: 'DragonThornArt',
          product_type: req.body.category || 'Digital PNG & POD',
          published: true,
          status: 'active',
          variants: [{ price: finalPrice, requires_shipping: false, inventory_management: null }],
          images: [{ src: watermarkedPreview }, { src: mockups.tshirt }, { src: mockups.hoodie }, { src: mockups.mug }]
        }
      };
      const shopifyRes = await axios.post(shopifyEndpoint, payload, {
        headers: { 'X-Shopify-Access-Token': process.env.SHOPIFY_ACCESS_TOKEN, 'Content-Type': 'application/json' }
      });
      shopifyProduct = shopifyRes.data.product;
    }

    res.json({ success: true, title: finalTitle, watermarkedUrl: watermarkedPreview, mockups, shopifyProduct });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/update-icon', upload.single('iconFile'), async (req, res) => {
  try {
    if (req.file) {
      const up = await new Promise((resolve, reject) => {
        const s = cloudinary.uploader.upload_stream(
          { folder: 'dragonthornart', public_id: 'app_icon_' + Date.now(), format: 'png', transformation: [{ width: 512, height: 512, crop: 'fill' }] },
          (err, r) => (err ? reject(err) : resolve(r))
        );
        s.end(req.file.buffer);
      });
      customAppIcon = up.secure_url;
    } else if (req.body.iconUrl) {
      customAppIcon = req.body.iconUrl.trim();
    } else {
      return res.status(400).json({ success: false, error: 'Pumili ng PNG/JPG file o maglagay ng URL.' });
    }
    res.json({ success: true, iconUrl: customAppIcon });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/manifest.json', (req, res) => {
  res.json({
    id: '/',
    name: 'DragonThornArt Studio v7.0',
    short_name: 'DragonThornArt',
    description: 'Thorne of Dragon POD Mockup, Auto-Watermark & Shopify Studio',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#0a0a0c',
    theme_color: '#9b111e',
    icons: [
      { src: customAppIcon, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: customAppIcon, sizes: '512x512', type: 'image/png', purpose: 'any' }
    ]
  });
});

app.get('/sw.js', (req, res) => {
  res.type('application/javascript');
  res.send('self.addEventListener("install",function(){self.skipWaiting();});self.addEventListener("fetch",function(e){});');
});

app.get('/privacy', (req, res) => res.send('<h1>Privacy Policy - DragonThornArt Studio</h1><p>GDPR & Play Store Compliant.</p>'));
app.get('/support', (req, res) => res.send('<h1>Support - Thorne of Dragon</h1><p>Contact DragonThornArt Studio support.</p>'));
app.post('/webhooks/gdpr', (req, res) => res.status(200).json({ received: true }));
app.get('/', (req, res) => {
  const html = [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="UTF-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
    '<meta name="theme-color" content="#9b111e" />',
    '<link rel="manifest" href="/manifest.json" />',
    '<link rel="apple-touch-icon" href="' + customAppIcon + '" />',
    '<title>DragonThornArt Studio v7.0 | Thorne of Dragon</title>',
    '<style>',
    ':root { --bg:#0a0a0c; --card:#141418; --crimson:#9b111e; --glow:#dc143c; --text:#f2f2f5; --muted:#9a9aa6; --border:#2c1519; }',
    '* { box-sizing:border-box; margin:0; padding:0; font-family:system-ui,sans-serif; }',
    'body { background:var(--bg); color:var(--text); padding-bottom:3rem; }',
    'header { background:linear-gradient(135deg,#1f060a,#0a0a0c); border-bottom:1px solid var(--crimson); padding:1rem; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; }',
    'header h1 { font-size:1.1rem; } header h1 span { color:var(--glow); }',
    '.badge { background:var(--crimson); padding:4px 10px; border-radius:20px; font-size:0.72rem; font-weight:bold; }',
    '.nav-tabs { display:flex; gap:6px; padding:0.75rem 1rem; background:#0f0f13; border-bottom:1px solid var(--border); overflow-x:auto; }',
    '.tab-btn { background:#1a1a20; color:var(--muted); border:1px solid var(--border); padding:0.5rem 0.85rem; border-radius:8px; font-size:0.8rem; font-weight:600; cursor:pointer; white-space:nowrap; }',
    '.tab-btn.active { background:var(--crimson); color:#fff; border-color:var(--glow); }',
    '.container { max-width:1000px; margin:0 auto; padding:1rem; }',
    '.section { display:none; } .section.active { display:block; }',
    '.panel { background:var(--card); border:1px solid var(--border); border-radius:12px; padding:1.1rem; margin-bottom:1.2rem; }',
    '.panel h2 { font-size:1rem; color:var(--glow); margin-bottom:0.8rem; border-bottom:1px solid var(--border); padding-bottom:0.4rem; }',
    '.grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(230px,1fr)); gap:0.9rem; }',
    'input, select, textarea { width:100%; padding:0.65rem; background:#0c0c0f; border:1px solid #35181e; border-radius:8px; color:#fff; font-size:0.86rem; margin-top:4px; }',
    '.btn { background:linear-gradient(135deg,var(--crimson),var(--glow)); color:#fff; border:none; padding:0.75rem; border-radius:8px; font-weight:bold; cursor:pointer; width:100%; margin-top:0.8rem; }',
    '.btn-sub { background:#1c1c24; color:#fff; border:1px solid var(--glow); padding:0.6rem; border-radius:8px; font-weight:600; cursor:pointer; width:100%; margin-top:0.6rem; font-size:0.82rem; }',
    '.plan { background:#101014; border:1px solid var(--border); border-radius:10px; padding:1rem; }',
    '.plan.pro { border-color:var(--glow); }',
    '.price { font-size:1.4rem; font-weight:800; margin:0.4rem 0; }',
    '.perks { list-style:none; font-size:0.82rem; color:var(--muted); line-height:1.6; }',
    '.perks li::before { content:"🐉 "; }',
    '.row { display:flex; justify-content:space-between; padding:0.55rem 0; border-bottom:1px solid #221215; font-size:0.84rem; gap:8px; }',
    '.row span:first-child { color:var(--muted); } .row span:last-child { font-weight:600; text-align:right; word-break:break-all; }',
    '.art-card { background:#101014; border:1px solid var(--border); border-radius:10px; overflow:hidden; }',
    '.art-card img { width:100%; aspect-ratio:1/1; object-fit:cover; }',
    '.art-body { padding:0.75rem; }',
    '</style>',
    '</head>',
    '<body>',
    '<header><h1>🐉 THORNE OF DRAGON <span>// Studio v7.0</span></h1><span class="badge">PLAY STORE &amp; WEB READY</span></header>',
    '<div class="nav-tabs">',
    '<button class="tab-btn active" onclick="openTab(\'demo\',this)">🎮 App Demo</button>',
    '<button class="tab-btn" onclick="openTab(\'studio\',this)">⚡ Upload Studio</button>',
    '<button class="tab-btn" onclick="openTab(\'plans\',this)">💎 Subscriptions</button>',
    '<button class="tab-btn" onclick="openTab(\'gallery\',this)">🖼️ Gallery</button>',
    '<button class="tab-btn" onclick="openTab(\'dev\',this)">🛡️ Dev &amp; Icon</button>',
    '</div>',
    '<div class="container">',

    '<div id="tab-demo" class="section active"><div class="panel">',
    '<h2>Interactive App Demo (Visual Output Preview)</h2>',
            '<div class="grid">',
    '<div><label style="font-size:0.8rem;color:var(--muted);">1. Sample Preset:</label>',
    '<select id="dPreset" onchange="updateDemo()"><option value="ruby">Ruby Bloodward (4500x5400 PNG)</option><option value="void">Voidveil Serpent (4500x5400 PNG)</option><option value="astral">Astral Prism (4500x5400 PNG)</option></select></div>',
    '<div><label style="font-size:0.8rem;color:var(--muted);">2. Output Mode:</label>',
    '<select id="dMode" onchange="updateDemo()"><option value="tshirt">Dark Studio T-Shirt Mockup</option><option value="hoodie">Dark Fleece Hoodie Mockup</option><option value="watermark">Minimal Watermark PNG</option></select></div>',
    '</div>',
    '<div id="demoBox" style="margin-top:1rem;background:#0c0c0f;border:1px dashed var(--glow);padding:1rem;border-radius:10px;text-align:center;"></div>',
    '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:0.8rem;">',
    '<button type="button" class="btn-sub" style="flex:1;min-width:120px;" onclick="window.open(\'https://google.com\')">📂 Google Drive</button>',
    '<button type="button" class="btn-sub" style="flex:1;min-width:110px;" onclick="shareSocial(\'fb\')">📘 Facebook</button>',
    '<button type="button" class="btn-sub" style="flex:1;min-width:110px;" onclick="shareSocial(\'pin\')">📌 Pinterest</button>',
    '<button type="button" class="btn-sub" style="flex:1;min-width:110px;" onclick="shareSocial(\'wa\')">💬 WhatsApp</button>',
    '<button type="button" class="btn-sub" style="flex:1;min-width:110px;" onclick="shareApp()">🔗 Share Link</button>',
    '</div></div></div>',

    '<div id="tab-studio" class="section"><div class="panel">',
    '<h2>Upload PNG, Live Mockup &amp; Shopify Sync</h2>',
    '<form id="upForm">',
    '<div style="margin-bottom:0.7rem;"><label style="font-size:0.8rem;color:var(--muted);">1. Select PNG Artwork (Auto-generates Live Mockup)</label><input type="file" id="artFile" name="artwork" accept="image/*" required /></div>',

    '<div id="livePreviewWrap" style="display:none;background:#0c0c0f;border:1px solid #dc143c;border-radius:12px;padding:0.9rem;margin-bottom:0.9rem;text-align:center;">',
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.6rem;gap:8px;flex-wrap:wrap;">',
    '<span style="font-size:0.78rem;font-weight:700;color:#ff6b81;">👁️ LIVE MOCKUP STUDIO</span>',
    '<select id="liveMockMode" onchange="renderLiveMockup()" style="width:auto;padding:0.35rem 0.6rem;font-size:0.78rem;margin:0;"><option value="tshirt">Dark Studio T-Shirt</option><option value="hoodie">Dark Fleece Hoodie</option><option value="watermark">Minimal Watermark Only</option></select>',
    '</div>',
    '<div style="background:#14141a;border:1px solid #2c1519;border-radius:8px;padding:0.6rem;margin-bottom:0.7rem;text-align:left;">',
    '<label style="display:flex;align-items:center;gap:8px;font-size:0.82rem;color:#fff;cursor:pointer;">',
    '<input type="checkbox" id="toggleBadge" checked onchange="toggleBadgeBox()" style="width:auto;accent-color:#dc143c;" />',
    '<span>🔘 Compact Corner Brand Circle Badge (ON/OFF)</span>',
    '</label>',
    '<div id="badgeUploadBox" style="margin-top:0.5rem;">',
    '<label style="font-size:0.74rem;color:var(--muted);">Upload Your Shop Logo for Circle Badge (with TOD credit ring):</label>',
    '<input type="file" id="userBadgeFile" accept="image/*" style="padding:0.4rem;font-size:0.78rem;" />',
    '</div></div>',
       '<div style="background:#14141a;border:1px solid #2c1519;border-radius:8px;padding:0.6rem;margin-bottom:0.7rem;text-align:left;">',
    '<label style="font-size:0.74rem;color:var(--muted);">👕 Upload Blank Studio T-Shirt / Hoodie Photo (Photorealistic Base):</label>',
    '<input type="file" id="customBaseFile" accept="image/*" style="padding:0.4rem;font-size:0.78rem;" />',
    '</div>',
    '<canvas id="mockCanvas" width="900" height="900" style="width:100%;max-width:340px;border-radius:10px;border:1px solid #2e181d;background:#111;"></canvas>',
    '<button type="button" class="btn-sub" onclick="downloadMockup()" style="margin-top:0.6rem;border-color:#2ecc71;color:#a3ffcb;">⬇️ Download Mockup to Phone Gallery</button>',
    '</div>',

    '<div class="grid">',
    '<div><label style="font-size:0.8rem;color:var(--muted);">2. Artwork Title (Auto-filled)</label><input type="text" id="artTitle" name="title" placeholder="Auto-fills from filename..." required /></div>',
    '<div><label style="font-size:0.8rem;color:var(--muted);">Category</label><select id="artCat" name="category" onchange="autoFillDesc()"><option value="Single PNG">Single PNG ($7.99)</option><option value="Bundle">Creator Bundle ($14.99)</option><option value="POD Merch">POD Apparel</option></select></div>',
    '<div><label style="font-size:0.8rem;color:var(--muted);">Price (USD)</label><input type="number" step="0.01" name="price" value="7.99" /></div>',
    '</div>',
    '<div style="margin-top:0.7rem;"><label style="font-size:0.8rem;color:var(--muted);">3. Shopify Description (Auto-generated)</label><textarea id="artDesc" name="description" rows="3" placeholder="Auto-generates when you select a file..."></textarea></div>',
    '<label style="display:flex;align-items:center;gap:8px;margin-top:0.7rem;font-size:0.84rem;color:var(--muted);"><input type="checkbox" name="syncShopify" value="true" style="width:auto;" /> Auto-publish to Shopify Store + Mockups</label>',
    '<button type="submit" class="btn" id="upBtn">Process Artwork &amp; Sync</button>',
    '<div id="upStatus" style="margin-top:0.7rem;font-size:0.85rem;color:#ffb3ba;"></div>',
    '</form></div></div>',
    '<div id="tab-plans" class="section"><div class="panel">',
    '<h2>Creator Subscription Plans</h2>',
    '<div class="grid">',
    '<div class="plan"><span class="badge" style="background:#2b2b35;">FREE</span><h3 style="margin-top:0.5rem;">Apprentice</h3><div class="price">$0/mo</div><ul class="perks"><li>Unlimited Local Mockup Downloads</li><li>5 Cloud Watermarked Exports</li><li>Gallery Showcase</li></ul><button type="button" class="btn-sub" onclick="alert(\'Active Free Plan\')">Current Tier</button></div>',
    '<div class="plan pro"><span class="badge">PRO CREATOR</span><h3 style="margin-top:0.5rem;">Dragon Forge Pro</h3><div class="price">$9.99/mo</div><ul class="perks"><li>Unlimited 300 DPI Cloud Watermark</li><li>T-Shirt, Hoodie &amp; Mug Mockups</li><li>1-Click Shopify Auto-Publish</li><li>Commercial License PDF</li></ul><button type="button" class="btn" onclick="alert(\'Connect PayPal / Gumroad / Shopify Billing\')">Subscribe Pro</button></div>',
    '<div class="plan"><span class="badge" style="background:#5a0b13;">AGENCY</span><h3 style="margin-top:0.5rem;">Thorne Empire</h3><div class="price">$24.99/mo</div><ul class="perks"><li>Custom Brand Watermark</li><li>Bulk ZIP Packaging</li><li>Multi-Store Sync</li></ul><button type="button" class="btn-sub" onclick="alert(\'Connect PayPal / Gumroad / Shopify Billing\')">Subscribe Empire</button></div>',
    '</div></div></div>',

    '<div id="tab-gallery" class="section"><div class="panel">',
    '<h2>Showcase Gallery (Watermarked)</h2>',
    '<div id="galGrid" class="grid"><p style="color:var(--muted);">Loading...</p></div>',
    '</div></div>',

    '<div id="tab-dev" class="section"><div class="panel">',
    '<h2>🎨 Customize App Icon (Anytime)</h2>',
    '<form id="iconForm">',
    '<input type="file" name="iconFile" accept="image/png,image/jpeg" />',
    '<input type="url" name="iconUrl" placeholder="Or paste direct PNG image URL (https://...)" />',
    '<button type="submit" class="btn">Update App Icon Now</button>',
    '<div id="iconStatus" style="margin-top:0.6rem;font-size:0.84rem;color:#ffb3ba;"></div>',
    '</form>',
    '<h2 style="margin-top:1.2rem;">🛡️ Developer &amp; Studio Information</h2>',
    '<div class="row"><span>Studio / Brand</span><span>Thorne of Dragon / DragonThornArt</span></div>',
    '<div class="row"><span>Lead Developer</span><span>jhamersonthorne</span></div>',
    '<div class="row"><span>Build Version</span><span>v7.0.0 Production (Render + Cloudinary)</span></div>',
    '<div class="row"><span>Storefronts</span><span>Shopify • Etsy • Raket.ph</span></div>',
    '<div class="row"><span>Compliance</span><span><a href="/privacy" style="color:#dc143c;">Privacy</a> • <a href="/support" style="color:#dc143c;">Support</a></span></div>',
    '<div class="row"><span>Copyright</span><span>© 2026 Thorne of Dragon. All Rights Reserved.</span></div>',
    '<h2 style="margin-top:1.2rem;">🌐 Active IP Address &amp; Session Audit</h2>',
    '<div class="row"><span>Client IP Address</span><span id="cIp" style="color:#ffb3ba;font-family:monospace;">Detecting...</span></div>',
    '<div class="row"><span>Device / User-Agent</span><span id="cUa">Detecting...</span></div>',
    '<div class="row"><span>Server Timestamp</span><span id="cTime">--</span></div>',
    '</div></div>',
    '</div>',
    '<script>',
    'if("serviceWorker" in navigator){navigator.serviceWorker.register("/sw.js");}',
    'function openTab(id,btn){document.querySelectorAll(".section").forEach(function(s){s.classList.remove("active");});document.querySelectorAll(".tab-btn").forEach(function(b){b.classList.remove("active");});document.getElementById("tab-"+id).classList.add("active");btn.classList.add("active");if(id==="gallery")loadGal();if(id==="dev")loadIp();}',
    'function autoFillDesc(){var t=document.getElementById("artTitle").value||"Thorne of Dragon Emblem";var c=document.getElementById("artCat").value;document.getElementById("artDesc").value=t+" — Official "+c+" by Thorne of Dragon / DragonThornArt. Includes High-Resolution 300 DPI (4500x5400 px) Transparent PNG + Non-Exclusive Commercial & POD License.";}',
    'var loadedArtImg=null;var userBadgeImg=null;',
    'function toggleBadgeBox(){var on=document.getElementById("toggleBadge").checked;document.getElementById("badgeUploadBox").style.display=on?"block":"none";renderLiveMockup();}',
    'document.getElementById("userBadgeFile").addEventListener("change",function(e){if(e.target.files&&e.target.files[0]){var bi=new Image();bi.onload=function(){userBadgeImg=bi;renderLiveMockup();};bi.src=URL.createObjectURL(e.target.files[0]);}});',
        'var customBaseImg=null;document.getElementById("customBaseFile").addEventListener("change",function(e){if(e.target.files&&e.target.files[0]){var bi=new Image();bi.onload=function(){customBaseImg=bi;renderLiveMockup();};bi.src=URL.createObjectURL(e.target.files[0]);}});function renderLiveMockup(){if(!loadedArtImg)return;var c=document.getElementById("mockCanvas");var ctx=c.getContext("2d");var mode=document.getElementById("liveMockMode").value;ctx.clearRect(0,0,900,900);if(customBaseImg&&mode!=="watermark"){var bratio=Math.max(900/customBaseImg.width,900/customBaseImg.height);var bw=customBaseImg.width*bratio;var bh=customBaseImg.height*bratio;ctx.drawImage(customBaseImg,(900-bw)/2,(900-bh)/2,bw,bh);}else{var bg=ctx.createRadialGradient(450,380,60,450,450,620);bg.addColorStop(0,mode==="hoodie"?"#28181c":"#22242a");bg.addColorStop(1,"#0b0b0e");ctx.fillStyle=bg;ctx.fillRect(0,0,900,900);if(mode!=="watermark"){ctx.save();ctx.fillStyle=mode==="hoodie"?"#141215":"#121316";ctx.strokeStyle="#2b2d35";ctx.lineWidth=4;ctx.beginPath();ctx.moveTo(240,140);ctx.lineTo(350,105);ctx.quadraticCurveTo(450,155,550,105);ctx.lineTo(660,140);ctx.lineTo(830,300);ctx.lineTo(745,395);ctx.lineTo(665,320);ctx.lineTo(665,810);ctx.lineTo(235,810);ctx.lineTo(235,320);ctx.lineTo(155,395);ctx.lineTo(70,300);ctx.closePath();ctx.fill();ctx.stroke();if(mode==="hoodie"){ctx.fillStyle="#0e0c0f";ctx.beginPath();ctx.ellipse(450,135,115,58,0,0,Math.PI*2);ctx.fill();ctx.stroke();}ctx.restore();}}var maxW=mode==="watermark"?680:310;var maxH=mode==="watermark"?680:360;var ratio=Math.min(maxW/loadedArtImg.width,maxH/loadedArtImg.height);var dw=loadedArtImg.width*ratio;var dh=loadedArtImg.height*ratio;var dx=(900-dw)/2;var dy=mode==="watermark"?(900-dh)/2:265;ctx.save();ctx.globalAlpha=mode==="watermark"?1:0.93;ctx.shadowColor="rgba(0,0,0,0.55)";ctx.shadowBlur=12;ctx.drawImage(loadedArtImg,dx,dy,dw,dh);ctx.restore();ctx.save();ctx.translate(450,450);ctx.rotate(-28*Math.PI/180);ctx.fillStyle="rgba(255,255,255,0.14)";ctx.font="bold 18px sans-serif";ctx.textAlign="center";for(var y=-420;y<=420;y+=210){for(var x=-420;x<=420;x+=460){ctx.fillText("© TOD/DRAGONTHORNART",x,y);}}ctx.restore();if(document.getElementById("toggleBadge").checked){var bx=92,by=92,br=54;ctx.save();ctx.shadowColor="rgba(0,0,0,0.85)";ctx.shadowBlur=14;ctx.beginPath();ctx.arc(bx,by,br+6,0,Math.PI*2);ctx.fillStyle="#120c0e";ctx.fill();ctx.lineWidth=3.5;ctx.strokeStyle="#d4af37";ctx.stroke();ctx.beginPath();ctx.arc(bx,by,br,0,Math.PI*2);ctx.clip();if(userBadgeImg){ctx.drawImage(userBadgeImg,bx-br,by-br,br*2,br*2);}else{ctx.fillStyle="#1f080c";ctx.fillRect(bx-br,by-br,br*2,br*2);ctx.font="46px sans-serif";ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillText("🐉",bx,by+2);}ctx.restore();ctx.save();ctx.fillStyle="#0d0d10";ctx.strokeStyle="#d4af37";ctx.lineWidth=1.5;ctx.beginPath();ctx.roundRect(bx-46,by+br-4,92,18,9);ctx.fill();ctx.stroke();ctx.fillStyle="#f5d77f";ctx.font="bold 9px sans-serif";ctx.textAlign="center";ctx.fillText("TOD STUDIO",bx,by+br+8);ctx.restore();}ctx.fillStyle="rgba(0,0,0,0.78)";ctx.fillRect(625,846,252,32);ctx.fillStyle="#fff";ctx.font="bold 14px sans-serif";ctx.textAlign="left";ctx.fillText("© TOD/DRAGONTHORNART",638,867);}',

    'function downloadMockup(){var c=document.getElementById("mockCanvas");var t=(document.getElementById("artTitle").value||"TOD_Mockup").replace(/[^a-zA-Z0-9_-]/g,"_");var a=document.createElement("a");a.download=t+"_"+document.getElementById("liveMockMode").value+".png";a.href=c.toDataURL("image/png");a.click();}',
    'document.getElementById("artFile").addEventListener("change",function(e){if(e.target.files&&e.target.files[0]){var f=e.target.files[0];var name=f.name.replace(/\\.[^/.]+$/,"").replace(/[_-]+/g," ");document.getElementById("artTitle").value=name;autoFillDesc();var img=new Image();img.onload=function(){loadedArtImg=img;document.getElementById("livePreviewWrap").style.display="block";renderLiveMockup();};img.src=URL.createObjectURL(f);}});',
    'function updateDemo(){var p=document.getElementById("dPreset").value;var m=document.getElementById("dMode").value;var titleMap={ruby:"Ruby Bloodward — Dark Fantasy Dragon",void:"Voidveil Serpent — Arcane Wyrm",astral:"Astral Prism — Crystal Dragon"};var displayTitle=titleMap[p]||p;var fabric=m==="hoodie"?"linear-gradient(145deg,#1b1c20 0%,#0f1013 55%,#18191d 100%)":(m==="tshirt"?"linear-gradient(145deg,#16171a 0%,#0b0c0e 60%,#141518 100%)":"radial-gradient(circle at 50% 40%,#240b10 0%,#0b0b0e 85%)");var tag=m==="hoodie"?"FOLDED FLEECE HOODIE • 300 DPI":(m==="tshirt"?"STUDIO COTTON T-SHIRT • 300 DPI":"MINIMAL WATERMARK • 4500x5400 PNG");document.getElementById("demoBox").innerHTML="<div style=\'background:"+fabric+";border-radius:12px;padding:1.6rem 1rem;position:relative;overflow:hidden;box-shadow:inset 0 2px 18px rgba(255,255,255,0.06),inset 0 -12px 30px rgba(0,0,0,0.9),0 10px 25px rgba(0,0,0,0.8);border:1px solid #2e181d;\'>"+"<div style=\'position:absolute;top:12px;left:12px;width:46px;height:46px;border-radius:50%;background:#1a070b;border:2px solid #d4af37;display:flex;align-items:center;justify-content:center;font-size:1.3rem;box-shadow:0 4px 12px rgba(0,0,0,0.8);\'>🐉<span style=\'position:absolute;bottom:-7px;background:#0d0d10;border:1px solid #d4af37;color:#f5d77f;font-size:6px;font-weight:800;padding:1px 5px;border-radius:6px;\'>TOD</span></div>"+"<div style=\'position:absolute;inset:-40%;transform:rotate(-28deg);color:rgba(255,255,255,0.13);font-size:10px;font-weight:700;letter-spacing:2px;line-height:4.2;pointer-events:none;\'>© TOD/DRAGONTHORNART &nbsp;&nbsp;&nbsp;&nbsp; © TOD/DRAGONTHORNART<br>© TOD/DRAGONTHORNART &nbsp;&nbsp;&nbsp;&nbsp; © TOD/DRAGONTHORNART</div>"+"<div style=\'position:relative;z-index:2;max-width:215px;margin:0 auto;padding:1.1rem;background:radial-gradient(circle,rgba(220,20,60,0.16) 0%,rgba(10,10,12,0.75) 75%);border:1px solid rgba(220,20,60,0.4);border-radius:14px;\'>"+"<div style=\'font-size:4.2rem;filter:drop-shadow(0 0 14px rgba(0,180,255,0.65));\'>🐉</div>"+"<div style=\'color:#fff;font-weight:800;font-size:0.95rem;margin-top:4px;\'>"+displayTitle+"</div>"+"<div style=\'color:#ff6b81;font-size:0.66rem;font-weight:700;margin-top:3px;\'>"+tag+"</div></div>"+"<div style=\'position:absolute;bottom:8px;right:10px;background:rgba(0,0,0,0.78);color:#fff;font-size:9px;font-weight:700;padding:3px 7px;border-radius:4px;\'>© TOD/DRAGONTHORNART</div></div>"+"<p style=\'font-size:0.8rem;color:#9a9aa6;margin-top:8px;\'>Compact Corner Brand Badge (ON/OFF) + Subtle Watermark</p>";}',
    'function shareSocial(net){var u=encodeURIComponent(window.location.href);var t=encodeURIComponent("DragonThornArt Studio v7.0 by Thorne of Dragon");var map={fb:"https://facebook.com"+u,pin:"https://pinterest.com"+u+"&description="+t,wa:"https://whatsapp.com"+t+"%20"+u};window.open(map[net],"_blank");}',
    'function shareApp(){if(navigator.share){navigator.share({title:"DragonThornArt Studio",url:window.location.href});}else{navigator.clipboard.writeText(window.location.href);alert("Studio link copied!");}}',
    'async function loadIp(){try{var r=await fetch("/api/client-info");var d=await r.json();if(d.success){document.getElementById("cIp").textContent=d.ip;document.getElementById("cUa").textContent=d.userAgent;document.getElementById("cTime").textContent=d.serverTime;}}catch(e){document.getElementById("cIp").textContent="Unavailable";}}',
        'async function shrinkPng(file){if(file.size<=9500000)return file;return new Promise(function(res){var img=new Image();img.onload=async function(){var scale=Math.min(0.85,Math.sqrt(8500000/file.size));var blob=file;while(blob.size>9500000&&scale>0.15){var w=Math.round(img.width*scale);var h=Math.round(img.height*scale);var c=document.createElement("canvas");c.width=w;c.height=h;c.getContext("2d").drawImage(img,0,0,w,h);blob=await new Promise(function(r){c.toBlob(r,"image/png");});scale*=0.78;}res(new File([blob],file.name,{type:"image/png"}));};img.src=URL.createObjectURL(file);});}document.getElementById("upForm").addEventListener("submit",async function(e){e.preventDefault();var b=document.getElementById("upBtn");var st=document.getElementById("upStatus");b.disabled=true;st.textContent="Generating & Uploading Mockup...";var mode=document.getElementById("liveMockMode").value;var rawFile=document.getElementById("artFile").files[0];var uploadFile=rawFile;if(mode!=="watermark"&&loadedArtImg){var mc=document.getElementById("mockCanvas");var mblob=await new Promise(function(r){mc.toBlob(r,"image/png");});uploadFile=new File([mblob],rawFile.name,{type:"image/png"});}var safeFile=await shrinkPng(uploadFile);var fd=new FormData(e.target);fd.set("artwork",safeFile);if(!fd.get("syncShopify"))fd.set("syncShopify","false");try{var r=await fetch("/api/upload",{method:"POST",body:fd});var d=await r.json();st.textContent=d.success?(d.shopifyProduct?"✅ Mockup Uploaded & Published to Shopify!":"✅ Mockup Saved to Gallery!"):"❌ "+d.error;if(d.success){e.target.reset();document.getElementById("livePreviewWrap").style.display="none";}}catch(err){st.textContent="❌ "+err.message;}finally{b.disabled=false;}});',
        'document.getElementById("iconForm").addEventListener("submit",async function(e){e.preventDefault();var st=document.getElementById("iconStatus");st.textContent="Updating icon...";var fd=new FormData(e.target);var r=await fetch("/api/update-icon",{method:"POST",body:fd});var d=await r.json();st.textContent=d.success?"✅ App Icon Updated!":"❌ "+d.error;});',
    'updateDemo();',
    '</body>',
    '</html>'
  ].join('\n');
  res.send(html);
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`🐉 DragonThornArt Studio v7.0 running on port ${PORT}`);
});
