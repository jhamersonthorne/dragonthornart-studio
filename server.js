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
app.use(express.json({
  verify: (req, res, buf) => { req.rawBody = buf; }
}));
app.use(express.urlencoded({ extended: true }));

const upload = multer({ storage: multer.memoryStorage() });

// Cloudinary Configuration
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true
});

// Helper: Tiled Watermark + Built-in POD Mockup URLs
function buildStudioUrls(publicId) {
  const wmText = encodeURIComponent(process.env.WATERMARK_TEXT || '© 2026 Thorne of Dragon | DragonThornArt');

  const watermarkedPreview = cloudinary.url(publicId, {
    transformation: [
      { width: 1200, height: 1200, crop: 'limit', quality: 'auto' },
      {
        overlay: { font_family: 'Arial', font_size: 26, font_weight: 'bold', text: wmText },
        color: '#FFFFFF',
        opacity: 35,
        flags: 'tiled',
        angle: -25
      },
      {
        overlay: { font_family: 'Arial', font_size: 30, font_weight: 'bold', text: wmText },
        color: '#DC143C',
        opacity: 85,
        gravity: 'south',
        y: 25
      }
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
    }),
    cap: cloudinary.url(publicId, {
      transformation: [
        { width: 420, height: 420, crop: 'fit' },
        { background: '#0e0e12', width: 1000, height: 1000, crop: 'pad' },
        { overlay: { font_family: 'Arial', font_size: 22, text: encodeURIComponent('EMBROIDERED CAP EMBLEM') }, color: '#9A9AA6', gravity: 'south', y: 30 }
      ]
    })
  };

  return { watermarkedPreview, mockups };
}

// 1. Health Check (Render)
app.get('/api/health', (req, res) => {
  res.status(200).json({ status: 'OK', app: 'DragonThornArt Studio v7.0', timestamp: new Date().toISOString() });
});

// 2. Client IP & Session Audit Info
app.get('/api/client-info', (req, res) => {
  const forwarded = req.headers['x-forwarded-for'];
  const clientIp = forwarded ? forwarded.split(',')[0].trim() : req.socket.remoteAddress;
  res.json({
    success: true,
    ip: clientIp || 'Unavailable',
    userAgent: req.headers['user-agent'] || 'Unknown Device',
    serverTime: new Date().toISOString(),
    studioVersion: 'DragonThornArt Studio v7.0'
  });
});

// 3. Gallery Fetch Route
app.get('/api/gallery', async (req, res) => {
  try {
    const result = await cloudinary.search
      .expression('folder:dragonthornart/*')
      .sort_by('created_at', 'desc')
      .max_results(50)
      .execute();

    const items = result.resources.map((item) => {
      const urls = buildStudioUrls(item.public_id);
      return {
        id: item.public_id,
        title: item.filename,
        originalUrl: item.secure_url,
        previewUrl: urls.watermarkedPreview,
        mockups: urls.mockups,
        createdAt: item.created_at
      };
    });

    res.json({ success: true, items });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 4. Upload + Tiled Watermark + Auto-Price + Auto Online Store Publish (Shopify)
app.post('/api/upload', upload.single('artwork'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, error: 'Walang napiling PNG/artwork file.' });

    const { title, price, category, description, syncShopify } = req.body;
    const cleanTitle = (title || 'TOD_Dragon_Asset').replace(/[^a-zA-Z0-9_-]/g, '_');

    const finalPrice = price && parseFloat(price) > 0
      ? parseFloat(price).toFixed(2)
      : (category === 'Bundle' ? '14.99' : '7.99');

    const uploadResult = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder: 'dragonthornart', public_id: `${cleanTitle}_${Date.now()}`, resource_type: 'image' },
        (error, result) => (error ? reject(error) : resolve(result))
      );
      stream.end(req.file.buffer);
    });

    const { watermarkedPreview, mockups } = buildStudioUrls(uploadResult.public_id);
    let shopifyProduct = null;

    if (syncShopify === 'true' && process.env.SHOPIFY_STORE_URL && process.env.SHOPIFY_ACCESS_TOKEN) {
      const licenseNote = `<hr><p><strong>Commercial License Included:</strong> Non-exclusive commercial &amp; POD rights by <em>Thorne of Dragon / DragonThornArt</em>. High-Res 300 DPI (4500x5400 PNG) delivered upon purchase.</p>`;
      const shopifyEndpoint = `https://${process.env.SHOPIFY_STORE_URL}/admin/api/2024-10/products.json`;

      const payload = {
        product: {
          title: title || 'Thorne of Dragon Artwork',
          body_html: (description || '<p>Original Dark Fantasy Dragon Emblem by DragonThornArt.</p>') + licenseNote,
          vendor: 'DragonThornArt',
          product_type: category || 'Digital PNG & POD',
          published: true,
          status: 'active',
          tags: 'Thorne of Dragon, DragonThornArt, Dark Fantasy, PNG, Commercial Use',
          variants: [{ price: finalPrice, requires_shipping: false, inventory_management: null }],
          images: [
            { src: watermarkedPreview, alt: `${title} - Watermarked Master` },
            { src: mockups.tshirt, alt: `${title} - T-Shirt Mockup` },
            { src: mockups.hoodie, alt: `${title} - Hoodie Mockup` },
            { src: mockups.mug, alt: `${title} - Mug Mockup` },
            { src: mockups.cap, alt: `${title} - Cap Mockup` }
          ]
        }
      };

      const shopifyRes = await axios.post(shopifyEndpoint, payload, {
        headers: {
          'X-Shopify-Access-Token': process.env.SHOPIFY_ACCESS_TOKEN,
          'Content-Type': 'application/json'
        }
      });
      shopifyProduct = shopifyRes.data.product;
    }

    res.json({
      success: true,
      originalUrl: uploadResult.secure_url,
      watermarkedUrl: watermarkedPreview,
      mockups,
      shopifyProduct
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 5. Privacy, Support & Shopify GDPR Compliance Webhooks
app.get('/privacy', (req, res) => {
  res.send('<h1>Privacy Policy - DragonThornArt Studio</h1><p>We respect user privacy and only process artwork metadata required for Thorne of Dragon store management.</p>');
});

app.get('/support', (req, res) => {
  res.send('<h1>Support - Thorne of Dragon / DragonThornArt</h1><p>For licensing or download inquiries, contact DragonThornArt Studio support.</p>');
});

app.post('/webhooks/gdpr', (req, res) => {
  const hmac = req.get('X-Shopify-Hmac-Sha256');
  if (process.env.SHOPIFY_API_SECRET && hmac && req.rawBody) {
    const hash = crypto.createHmac('sha256', process.env.SHOPIFY_API_SECRET).update(req.rawBody).digest('base64');
    if (hash !== hmac) return res.status(401).send('Unauthorized webhook');
  }
  res.status(200).json({ received: true });
});
// 6. PWA Manifest (Sariling App Icon & Google Play Store Ready)
// 6. Dynamic PWA Manifest & Custom App Icon Route
let customAppIcon = process.env.APP_ICON_URL || 'https://cloudinary.com';

app.get('/manifest.json', (req, res) => {
  res.json({
    name: 'DragonThornArt Studio v7.0',
    short_name: 'DragonThornArt',
    description: 'Thorne of Dragon POD Mockup, Auto-Watermark & Shopify Studio',
    start_url: '/',
    display: 'standalone',
    background_color: '#0a0a0c',
    theme_color: '#9b111e',
    orientation: 'portrait',
    icons: [
      { src: customAppIcon, sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
      { src: customAppIcon, sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
    ]
  });
});

app.post('/api/update-icon', upload.single('iconFile'), async (req, res) => {
  try {
    if (req.file) {
      const up = await new Promise((resolve, reject) => {
        const s = cloudinary.uploader.upload_stream(
          { folder: 'dragonthornart', public_id: 'studio_app_icon_' + Date.now(), transformation: [{ width: 512, height: 512, crop: 'fill' }] },
          (err, r) => (err ? reject(err) : resolve(r))
        );
        s.end(req.file.buffer);
      });
      customAppIcon = up.secure_url;
    } else if (req.body.iconUrl) {
      customAppIcon = req.body.iconUrl.trim();
    } else {
      return res.status(400).json({ success: false, error: 'Pumili ng PNG file o maglagay ng image URL.' });
    }
    res.json({ success: true, iconUrl: customAppIcon });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 7. Main Studio UI (Dark Crimson & Black Theme)
app.get('/', (req, res) => {
  const page = [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="UTF-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
    '<meta name="theme-color" content="#9b111e" />',
    '<link rel="manifest" href="/manifest.json" />',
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
    '<button class="tab-btn" onclick="openTab(\'dev\',this)">🛡️ Dev &amp; IP Info</button>',
    '</div>',
    '<div class="container">',

    '<div id="tab-demo" class="section active"><div class="panel">',
    '<h2>Interactive App Demo (Preview Output)</h2>',
    '<div class="grid">',
    '<div><label style="font-size:0.8rem;color:var(--muted);">Sample Preset:</label>',
    '<select id="dPreset" onchange="updateDemo()"><option value="Ruby Bloodward">Ruby Bloodward (4500x5400 PNG)</option><option value="Voidveil Serpent">Voidveil Serpent (4500x5400 PNG)</option><option value="Astral Prism">Astral Prism (4500x5400 PNG)</option></select></div>',
    '<div><label style="font-size:0.8rem;color:var(--muted);">Mockup Output:</label>',
    '<select id="dMode" onchange="updateDemo()"><option value="Tiled Anti-Theft Watermark">Tiled Copyright Watermark</option><option value="T-Shirt POD Mockup">Dark T-Shirt Mockup</option><option value="Hoodie POD Mockup">Crimson Hoodie Mockup</option><option value="Mug & Cap Mockup">Mug &amp; Cap Merch Preview</option></select></div>',
    '</div>',
    '<div id="demoBox" style="margin-top:1rem;background:#0c0c0f;border:1px dashed var(--glow);padding:1rem;border-radius:10px;text-align:center;"></div>',
    '<div class="grid" style="margin-top:0.8rem;">',
    '<button class="btn-sub" onclick="window.open(\'https://google.com\')">📂 Open Google Drive Assets</button>',
    '<button class="btn-sub" onclick="shareApp()">🔗 Share Studio Demo Link</button>',
    '</div></div></div>',

    '<div id="tab-studio" class="section"><div class="panel">',
    '<h2>Upload PNG, Auto-Watermark &amp; Shopify Sync</h2>',
    '<form id="upForm">',
    '<div class="grid">',
    '<div><label style="font-size:0.8rem;color:var(--muted);">Title</label><input type="text" name="title" placeholder="Ruby Bloodward" required /></div>',
    '<div><label style="font-size:0.8rem;color:var(--muted);">Category</label><select name="category"><option value="Single PNG">Single PNG ($7.99)</option><option value="Bundle">Creator Bundle ($14.99)</option><option value="POD Merch">POD Apparel</option></select></div>',
    '<div><label style="font-size:0.8rem;color:var(--muted);">Price (USD)</label><input type="number" step="0.01" name="price" placeholder="7.99" /></div>',
    '</div>',
    '<div style="margin-top:0.7rem;"><label style="font-size:0.8rem;color:var(--muted);">PNG File</label><input type="file" name="artwork" accept="image/*" required /></div>',
    '<div style="margin-top:0.7rem;"><textarea name="description" rows="2" placeholder="Shopify description..."></textarea></div>',
    '<label style="display:flex;align-items:center;gap:8px;margin-top:0.7rem;font-size:0.84rem;color:var(--muted);"><input type="checkbox" name="syncShopify" value="true" style="width:auto;" /> Auto-publish to Shopify Store + Mockups</label>',
    '<button type="submit" class="btn" id="upBtn">Process Artwork &amp; Sync</button>',
    '<div id="upStatus" style="margin-top:0.7rem;font-size:0.85rem;color:#ffb3ba;"></div>',
    '</form></div></div>',

    '<div id="tab-plans" class="section"><div class="panel">',
    '<h2>Creator Subscription Plans</h2>',
    '<div class="grid">',
    '<div class="plan"><span class="badge" style="background:#2b2b35;">FREE</span><h3 style="margin-top:0.5rem;">Apprentice</h3><div class="price">$0/mo</div><ul class="perks"><li>5 Watermarked Exports</li><li>Standard Tiled Stamp</li><li>Gallery Showcase</li></ul><button class="btn-sub" onclick="alert(\'Active Free Plan\')">Current Tier</button></div>',
    '<div class="plan pro"><span class="badge">PRO CREATOR</span><h3 style="margin-top:0.5rem;">Dragon Forge Pro</h3><div class="price">$9.99/mo</div><ul class="perks"><li>Unlimited 300 DPI Watermark</li><li>T-Shirt, Hoodie, Mug &amp; Cap Mockups</li><li>1-Click Shopify Auto-Publish</li><li>Commercial License PDF</li></ul><button class="btn" onclick="alert(\'Connect PayPal / Gumroad / Shopify Billing\')">Subscribe Pro</button></div>',
    '<div class="plan"><span class="badge" style="background:#5a0b13;">AGENCY</span><h3 style="margin-top:0.5rem;">Thorne Empire</h3><div class="price">$24.99/mo</div><ul class="perks"><li>Custom Brand Watermark</li><li>Bulk ZIP Packaging</li><li>Multi-Store Sync</li></ul><button class="btn-sub" onclick="alert(\'Connect PayPal / Gumroad / Shopify Billing\')">Subscribe Empire</button></div>',
    '</div></div></div>',

    '<div id="tab-gallery" class="section"><div class="panel">',
    '<h2>Showcase Gallery (Watermarked)</h2>',
    '<div id="galGrid" class="grid"><p style="color:var(--muted);">Loading...</p></div>',
    '</div></div>',
    '<h2 style="margin-top:1.2rem;">🎨 Customize App Icon (Anytime)</h2>',
    '<form id="iconForm">',
    '<input type="file" name="iconFile" accept="image/png,image/jpeg" />',
    '<input type="url" name="iconUrl" placeholder="Or paste direct PNG image URL (https://...)" />',
    '<button type="submit" class="btn">Update App Icon Now</button>',
    '<div id="iconStatus" style="margin-top:0.6rem;font-size:0.84rem;color:#ffb3ba;"></div>',
    '</form>',

    '<div id="tab-dev" class="section"><div class="panel">',
    '<h2>🛡️ Developer &amp; Studio Information</h2>',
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
    '<div class="row"><span>App Icon &amp; Play Store</span><span>PWA Active (/manifest.json)</span></div>',
    '</div></div>',

    '</div>',
    '<script>',
    'function openTab(id,btn){document.querySelectorAll(".section").forEach(function(s){s.classList.remove("active");});document.querySelectorAll(".tab-btn").forEach(function(b){b.classList.remove("active");});document.getElementById("tab-"+id).classList.add("active");btn.classList.add("active");if(id==="gallery")loadGal();if(id==="dev")loadIp();}',
    'function updateDemo(){var p=document.getElementById("dPreset").value;var m=document.getElementById("dMode").value;document.getElementById("demoBox").innerHTML="<p style=\'color:#dc143c;font-weight:bold;\'>"+p+"</p><p style=\'font-size:0.85rem;margin:6px 0;\'>Output: "+m+"</p><p style=\'font-size:0.78rem;color:#9a9aa6;\'>Auto-Price: $7.99 • Digital Download + Commercial License Included</p>";}',
    'function shareApp(){if(navigator.share){navigator.share({title:"DragonThornArt Studio",url:window.location.href});}else{navigator.clipboard.writeText(window.location.href);alert("Studio link copied!");}}',
    'async function loadIp(){try{var r=await fetch("/api/client-info");var d=await r.json();if(d.success){document.getElementById("cIp").textContent=d.ip;document.getElementById("cUa").textContent=d.userAgent;document.getElementById("cTime").textContent=d.serverTime;}}catch(e){document.getElementById("cIp").textContent="Unavailable";}}',
    'async function loadGal(){var g=document.getElementById("galGrid");try{var r=await fetch("/api/gallery");var d=await r.json();if(!d.success||!d.items.length){g.innerHTML="<p style=\'color:#9a9aa6;\'>No artworks yet.</p>";return;}g.innerHTML=d.items.map(function(i){return "<div class=\'art-card\'><img src=\'"+i.previewUrl+"\'/><div class=\'art-body\'><h4>"+i.title+"</h4><p style=\'font-size:0.75rem;color:#9a9aa6;\'>© Thorne of Dragon</p></div></div>";}).join("");}catch(e){g.innerHTML="Error loading gallery.";}}',
    'document.getElementById("upForm").addEventListener("submit",async function(e){e.preventDefault();var b=document.getElementById("upBtn");var st=document.getElementById("upStatus");b.disabled=true;st.textContent="Processing...";var fd=new FormData(e.target);if(!fd.get("syncShopify"))fd.set("syncShopify","false");try{var r=await fetch("/api/upload",{method:"POST",body:fd});var d=await r.json();st.textContent=d.success?(d.shopifyProduct?"✅ Uploaded & Published to Shopify!":"✅ Uploaded & Watermarked!"):"❌ "+d.error;if(d.success)e.target.reset();}catch(err){st.textContent="❌ "+err.message;}finally{b.disabled=false;}});',
        'document.getElementById("iconForm").addEventListener("submit",async function(e){e.preventDefault();var st=document.getElementById("iconStatus");st.textContent="Updating icon...";var fd=new FormData(e.target);var r=await fetch("/api/update-icon",{method:"POST",body:fd});var d=await r.json();st.textContent=d.success?"✅ App Icon Updated! Re-install app on Home Screen to apply.":"❌ "+d.error;});',
    'updateDemo();',
    '</script>',
    '</body>',
    '</html>'
  ].join('\n');
  res.send(page);
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`🐉 DragonThornArt Studio v7.0 running on port ${PORT}`);
});
