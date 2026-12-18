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

let customAppIcon = process.env.APP_ICON_URL || 'data:image/svg+xml,%3Csvg xmlns="http://w3.org" viewBox="0 0 512 512"%3E%3Crect width="512" height="512" rx="90" fill="%239b111e"/%3E%3Ctext x="50%25" y="55%25" font-size="240" text-anchor="middle" dominant-baseline="middle"%3E%F0%9F%90%89%3C/text%3E%3C/svg%3E';


function buildStudioUrls(publicId) {
  const wmText = encodeURIComponent(process.env.WATERMARK_TEXT || '© 2026 Thorne of Dragon | DragonThornArt');
  const watermarkedPreview = cloudinary.url(publicId, {
    transformation: [
      { width: 1200, height: 1200, crop: 'limit', quality: 'auto' },
      { overlay: { font_family: 'Arial', font_size: 26, font_weight: 'bold', text: wmText }, color: '#FFFFFF', opacity: 35, flags: 'tiled', angle: -25 },
      { overlay: { font_family: 'Arial', font_size: 30, font_weight: 'bold', text: wmText }, color: '#DC143C', opacity: 85, gravity: 'south', y: 25 }
    ]
  });
  const mockups = {
    tshirt: cloudinary.url(publicId, {
      transformation: [
        { width: 500, height: 600, crop: 'fit' },
        { background: '#111115', width: 1000, height: 1000, crop: 'pad' },
        { overlay: { font_family: 'Arial', font_size: 22, text: encodeURIComponent('POD T-SHIRT • 300 DPI') }, color: '#9A9AA6', gravity: 'south', y: 30 }
      ]
    }),
    hoodie: cloudinary.url(publicId, {
      transformation: [
        { width: 460, height: 550, crop: 'fit' },
        { background: '#16090c', width: 1000, height: 1000, crop: 'pad' },
        { overlay: { font_family: 'Arial', font_size: 22, text: encodeURIComponent('POD HOODIE • 300 DPI') }, color: '#9A9AA6', gravity: 'south', y: 30 }
      ]
    }),
    mug: cloudinary.url(publicId, {
      transformation: [
        { width: 550, height: 450, crop: 'fit' },
        { background: '#1a1a1f', width: 1000, height: 1000, crop: 'pad' },
        { overlay: { font_family: 'Arial', font_size: 22, text: encodeURIComponent('CERAMIC MUG WRAP') }, color: '#9A9AA6', gravity: 'south', y: 30 }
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
    '<select id="dPreset" onchange="updateDemo()"><option value="Ruby Bloodward">Ruby Bloodward (4500x5400 PNG)</option><option value="Voidveil Serpent">Voidveil Serpent (4500x5400 PNG)</option><option value="Astral Prism">Astral Prism (4500x5400 PNG)</option></select></div>',
    '<div><label style="font-size:0.8rem;color:var(--muted);">2. Output Mode:</label>',
    '<select id="dMode" onchange="updateDemo()"><option value="watermark">Tiled Copyright Watermark</option><option value="tshirt">Dark POD T-Shirt Mockup</option><option value="hoodie">Crimson Hoodie Mockup</option></select></div>',
    '</div>',
    '<div id="demoBox" style="margin-top:1rem;background:#0c0c0f;border:1px dashed var(--glow);padding:1rem;border-radius:10px;text-align:center;"></div>',
        '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:0.8rem;">',
    '<button class="btn-sub" style="flex:1;min-width:130px;" onclick="window.open(\'https://google.com\')">📂 Google Drive</button>',
    '<button class="btn-sub" style="flex:1;min-width:110px;" onclick="shareSocial(\'fb\')">📘 Facebook</button>',
    '<button class="btn-sub" style="flex:1;min-width:110px;" onclick="shareSocial(\'pin\')">📌 Pinterest</button>',
    '<button class="btn-sub" style="flex:1;min-width:110px;" onclick="shareSocial(\'wa\')">💬 WhatsApp</button>',
    '<button class="btn-sub" style="flex:1;min-width:110px;" onclick="shareApp()">🔗 Copy / Share</button>',
    '</div></div></div>',

    '<div id="tab-studio" class="section"><div class="panel">',
    '<h2>Upload PNG, Auto-Watermark &amp; Shopify Sync</h2>',
    '<form id="upForm">',
    '<div style="margin-bottom:0.7rem;"><label style="font-size:0.8rem;color:var(--muted);">1. Select PNG File (Auto-reads filename &amp; description)</label><input type="file" id="artFile" name="artwork" accept="image/*" required /></div>',
    '<div class="grid">',
    '<div><label style="font-size:0.8rem;color:var(--muted);">2. Artwork Title (Auto-filled)</label><input type="text" id="artTitle" name="title" placeholder="Auto-fills from filename..." required /></div>',
    '<div><label style="font-size:0.8rem;color:var(--muted);">Category</label><select id="artCat" name="category" onchange="autoFillDesc()"><option value="Single PNG">Single PNG ($7.99)</option><option value="Bundle">Creator Bundle ($14.99)</option><option value="POD Merch">POD Apparel</option></select></div>',
    '<div><label style="font-size:0.8rem;color:var(--muted);">Price (USD)</label><input type="number" step="0.01" name="price" placeholder="7.99" value="7.99" /></div>',
    '</div>',
    '<div style="margin-top:0.7rem;"><label style="font-size:0.8rem;color:var(--muted);">3. Shopify Description (Auto-generated)</label><textarea id="artDesc" name="description" rows="3" placeholder="Auto-generates when you select a file..."></textarea></div>',
    '<label style="display:flex;align-items:center;gap:8px;margin-top:0.7rem;font-size:0.84rem;color:var(--muted);"><input type="checkbox" name="syncShopify" value="true" checked style="width:auto;" /> Auto-publish to Shopify Store + Mockups</label>',
    '<button type="submit" class="btn" id="upBtn">Process Artwork &amp; Sync</button>',
    '<div id="upStatus" style="margin-top:0.7rem;font-size:0.85rem;color:#ffb3ba;"></div>',
    '</form></div></div>',

    '<div id="tab-plans" class="section"><div class="panel">',
    '<h2>Creator Subscription Plans</h2>',
    '<div class="grid">',
    '<div class="plan"><span class="badge" style="background:#2b2b35;">FREE</span><h3 style="margin-top:0.5rem;">Apprentice</h3><div class="price">$0/mo</div><ul class="perks"><li>5 Watermarked Exports</li><li>Standard Tiled Stamp</li><li>Gallery Showcase</li></ul><button class="btn-sub" onclick="alert(\'Active Free Plan\')">Current Tier</button></div>',
    '<div class="plan pro"><span class="badge">PRO CREATOR</span><h3 style="margin-top:0.5rem;">Dragon Forge Pro</h3><div class="price">$9.99/mo</div><ul class="perks"><li>Unlimited 300 DPI Watermark</li><li>T-Shirt, Hoodie &amp; Mug Mockups</li><li>1-Click Shopify Auto-Publish</li><li>Commercial License PDF</li></ul><button class="btn" onclick="alert(\'Connect PayPal / Gumroad / Shopify Billing\')">Subscribe Pro</button></div>',
    '<div class="plan"><span class="badge" style="background:#5a0b13;">AGENCY</span><h3 style="margin-top:0.5rem;">Thorne Empire</h3><div class="price">$24.99/mo</div><ul class="perks"><li>Custom Brand Watermark</li><li>Bulk ZIP Packaging</li><li>Multi-Store Sync</li></ul><button class="btn-sub" onclick="alert(\'Connect PayPal / Gumroad / Shopify Billing\')">Subscribe Empire</button></div>',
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
    'document.getElementById("artFile").addEventListener("change",function(e){if(e.target.files&&e.target.files[0]){var name=e.target.files[0].name.replace(/\\.[^/.]+$/,"").replace(/[_-]+/g," ");document.getElementById("artTitle").value=name;autoFillDesc();}});',
        'function updateDemo(){var p=document.getElementById("dPreset").value;var m=document.getElementById("dMode").value;var shirt="<svg viewBox=\'0 0 300 240\' style=\'width:100%;max-width:260px;\'><path d=\'M80 30 L115 18 L185 18 L220 30 L260 75 L230 100 L205 78 L205 220 L95 220 L95 78 L70 100 L40 75 Z\' fill=\'#1a1a22\' stroke=\'#dc143c\' stroke-width=\'2.5\'/><text x=\'150\' y=\'125\' font-size=\'48\' text-anchor=\'middle\'>🐉</text><text x=\'150\' y=\'165\' fill=\'#dc143c\' font-size=\'11\' font-weight=\'bold\' text-anchor=\'middle\'>"+p+"</text></svg>";var hoodie="<svg viewBox=\'0 0 300 240\' style=\'width:100%;max-width:260px;\'><path d=\'M75 35 L115 15 L185 15 L225 35 L265 90 L235 115 L210 85 L210 225 L90 225 L90 85 L65 115 L35 90 Z\' fill=\'#26090e\' stroke=\'#ff4d6d\' stroke-width=\'2.5\'/><text x=\'150\' y=\'130\' font-size=\'48\' text-anchor=\'middle\'>🐉</text><text x=\'150\' y=\'170\' fill=\'#ffb3ba\' font-size=\'11\' font-weight=\'bold\' text-anchor=\'middle\'>"+p+"</text></svg>";var wm="<div style=\'padding:1.5rem;background:#14070a;border:1px solid #dc143c;border-radius:10px;position:relative;overflow:hidden;\'><div style=\'font-size:3.2rem;\'>🐉</div><div style=\'color:#dc143c;font-weight:800;margin-top:6px;\'>"+p+"</div><div style=\'color:rgba(255,255,255,0.35);font-size:0.75rem;letter-spacing:1px;margin-top:6px;\'>© 2026 THORNE OF DRAGON • WATERMARKED</div></div>";var view=m==="tshirt"?shirt:(m==="hoodie"?hoodie:wm);document.getElementById("demoBox").innerHTML=view+"<p style=\'font-size:0.8rem;color:#9a9aa6;margin-top:8px;\'>Auto-Price: $7.99 • Digital Download + Commercial License Included</p>";}',

    'function shareSocial(net){var u=encodeURIComponent(window.location.href);var t=encodeURIComponent("Check out DragonThornArt Studio v7.0 by Thorne of Dragon!");var map={fb:"https://facebook.com"+u,pin:"https://pinterest.com"+u+"&description="+t,wa:"https://whatsapp.com"+t+"%20"+u};window.open(map[net],"_blank");}',
    'function shareApp(){if(navigator.share){navigator.share({title:"DragonThornArt Studio",url:window.location.href});}else{navigator.clipboard.writeText(window.location.href);alert("Studio link copied!");}}',
    'function shareApp(){if(navigator.share){navigator.share({title:"DragonThornArt Studio",url:window.location.href});}else{navigator.clipboard.writeText(window.location.href);alert("Studio link copied!");}}',
    'async function loadIp(){try{var r=await fetch("/api/client-info");var d=await r.json();if(d.success){document.getElementById("cIp").textContent=d.ip;document.getElementById("cUa").textContent=d.userAgent;document.getElementById("cTime").textContent=d.serverTime;}}catch(e){document.getElementById("cIp").textContent="Unavailable";}}',
        'async function shrinkPng(file){if(file.size<=9500000)return file;return new Promise(function(res){var img=new Image();img.onload=function(){var scale=Math.min(1,Math.sqrt(9000000/file.size));var w=Math.round(img.width*scale);var h=Math.round(img.height*scale);var c=document.createElement("canvas");c.width=w;c.height=h;c.getContext("2d").drawImage(img,0,0,w,h);c.toBlob(function(b){res(new File([b],file.name,{type:"image/png"}));},"image/png",0.9);};img.src=URL.createObjectURL(file);});}document.getElementById("upForm").addEventListener("submit",async function(e){e.preventDefault();var b=document.getElementById("upBtn");var st=document.getElementById("upStatus");b.disabled=true;st.textContent="Optimizing & Uploading...";var rawFile=document.getElementById("artFile").files[0];var safeFile=await shrinkPng(rawFile);var fd=new FormData(e.target);fd.set("artwork",safeFile);if(!fd.get("syncShopify"))fd.set("syncShopify","false");try{var r=await fetch("/api/upload",{method:"POST",body:fd});var d=await r.json();st.textContent=d.success?(d.shopifyProduct?"✅ Uploaded & Published to Shopify!":"✅ Uploaded & Watermarked!"):"❌ "+d.error;if(d.success)e.target.reset();}catch(err){st.textContent="❌ "+err.message;}finally{b.disabled=false;}});',

    'document.getElementById("upForm").addEventListener("submit",async function(e){e.preventDefault();var b=document.getElementById("upBtn");var st=document.getElementById("upStatus");b.disabled=true;st.textContent="Processing...";var fd=new FormData(e.target);if(!fd.get("syncShopify"))fd.set("syncShopify","false");try{var r=await fetch("/api/upload",{method:"POST",body:fd});var d=await r.json();st.textContent=d.success?(d.shopifyProduct?"✅ Uploaded & Published to Shopify!":"✅ Uploaded & Watermarked!"):"❌ "+d.error;if(d.success)e.target.reset();}catch(err){st.textContent="❌ "+err.message;}finally{b.disabled=false;}});',
    'document.getElementById("iconForm").addEventListener("submit",async function(e){e.preventDefault();var st=document.getElementById("iconStatus");st.textContent="Updating icon...";var fd=new FormData(e.target);var r=await fetch("/api/update-icon",{method:"POST",body:fd});var d=await r.json();st.textContent=d.success?"✅ App Icon Updated! Refresh page & tap Install app.":"❌ "+d.error;});',
    'updateDemo();',
    '</script>',
    '</body>',
    '</html>'
  ].join('\n');
  res.send(html);
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`🐉 DragonThornArt Studio v7.0 running on port ${PORT}`);
});
