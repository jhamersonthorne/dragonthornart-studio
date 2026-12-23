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
const templatePath = require('path');

app.get('/templates/:file', (req, res) => {
  const allowed = ['tshirt.png', 'hoodie.png', 'mug.png', 'cap.png'];
  if (!allowed.includes(req.params.file)) return res.status(404).end();
  res.sendFile(templatePath.join(__dirname, req.params.file));
});

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

const ADMIN_PIN = process.env.ADMIN_PIN || '7777';
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const GUMROAD_PRODUCT_ID = process.env.GUMROAD_PRODUCT_ID || '';
const GUMROAD_STORE_URL = process.env.GUMROAD_STORE_URL || 'https://gumroad.com';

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
  version: 'v10.0',
  brandName: 'Thorne of Dragon',
  badgeText: 'TOD',
  iconUrl: DEFAULT_ICON_URI,
  gallery: [
    {
      id: 'demo-1',
      title: 'DragonThornArt Super-Studio v10.0',
      type: 'All-in-One AI & Mockup Suite',
      url: DEFAULT_ICON_URI,
      watermarked: true,
      badge: true,
      date: new Date().toLocaleDateString()
    }
  ],
  auditLogs: [
    { time: new Date().toISOString(), event: 'DragonThornArt Super-Studio v10.0 initialized', ip: 'System', status: 'OK' }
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

async function removeSolidBackground(inputBuffer, tolerance) {
  const tol = parseInt(tolerance, 10) || 40;
  const { data, info } = await sharp(inputBuffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const bgR = data[0];
  const bgG = data[1];
  const bgB = data[2];
  const bgA = data[3];
  if (bgA < 20) return sharp(inputBuffer).png().toBuffer();

  for (let i = 0; i < data.length; i += 4) {
    const dist = Math.sqrt(Math.pow(data[i] - bgR, 2) + Math.pow(data[i + 1] - bgG, 2) + Math.pow(data[i + 2] - bgB, 2));
    if (dist <= tol) {
      data[i + 3] = 0;
    } else if (dist <= tol + 20) {
      data[i + 3] = Math.round(data[i + 3] * ((dist - tol) / 20));
    }
  }
  return sharp(data, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
}

async function generateSuperAiCopy(imageBuffer, mimeType, title, mockupType, garmentColor, ugcLang) {
  const isTaglish = ugcLang === 'Taglish';
  const fallback = {
    tagline: 'Unleash the Mythic Power of ' + title + ' — Forged for Bold Creators.',
    description: 'Elevate your store with "' + title + '" by DragonThornArt Studio. Precision-crafted artwork rendered on ' + garmentColor + ' ' + mockupType + ' with realistic studio depth, crisp contrast, and official brand seal.',
    tags: 'dragon art, dark fantasy, mythic beast, streetwear design, graphic tee, pod artwork, collector edition, vector emblem, fantasy crest, bold illustration, custom merch, digital download, dragonthornart',
    ugcHooks: isTaglish
      ? '1. "Stop scrolling kung mahilig ka sa dark fantasy dragon designs!"\n2. "Akala ko ordinaryong ' + mockupType + ' lang, pero grabe yung detalye nito!"\n3. "POV: Nahanap mo na yung signature ' + garmentColor + ' ' + mockupType + ' na bagay sa aesthetic mo."'
      : '1. "Stop scrolling if you love dark fantasy dragon art!"\n2. "I did not expect this ' + garmentColor + ' ' + mockupType + ' print to look this sharp in person."\n3. "POV: You finally found a mythic dragon design that actually stands out."',
    ugcScript: isTaglish
      ? '[0-3s HOOK]: "Tignan niyo yung detalye nitong ' + title + ' sa ' + garmentColor + ' ' + mockupType + '!"\n[3-10s BODY]: "Sobrang linis ng print, hindi mukhang generic, at may official Thorne of Dragon seal pa."\n[10-15s CTA]: "Limited drop lang ito—i-check out mo na sa link bago maubos!"'
      : '[0-3s HOOK]: "Look at the insane detail on this ' + title + ' ' + garmentColor + ' ' + mockupType + '!"\n[3-10s BODY]: "Crisp lines, deep contrast, and stamped with the official Thorne of Dragon badge."\n[10-15s CTA]: "Tap the link below to grab yours before this drop sells out!"',
    socialPost: isTaglish
      ? 'Bagong drop mula sa DragonThornArt Studio! 🔥 "' + title + '" (' + garmentColor + ' ' + mockupType + ' Edition). Handa na para sa koleksyon mo—grab yours today!\n\n#DragonThornArt #ThorneOfDragon #DarkFantasyArt #StreetwearPH #CustomMerch #PrintOnDemand #MythicArt'
      : 'Fresh drop from DragonThornArt Studio! 🔥 "' + title + '" (' + garmentColor + ' ' + mockupType + ' Edition). Forged with mythic detail and official studio seal—available now!\n\n#DragonThornArt #ThorneOfDragon #DarkFantasyArt #GraphicDesign #CustomMerch #PrintOnDemand #MythicBeast'
  };

  if (!GEMINI_API_KEY) return fallback;

  try {
    const b64 = imageBuffer.toString('base64');
    const prompt = 'Analyze this artwork titled "' + title + '" for a "' + garmentColor + ' ' + mockupType + '" product. Write UGC and Social Media content in ' + (isTaglish ? 'natural Filipino Taglish' : 'punchy English') + '. Return ONLY valid JSON with exact keys: "tagline", "description", "tags", "ugcHooks", "ugcScript", and "socialPost". No markdown.';
        const gemUrl = ['https:', '', 'generativelanguage.' + 'googleapis.com', 'v1beta', 'models', 'gemini-2.0-flash:generateContent?key='].join('/') + GEMINI_API_KEY;

          const resp = await axios.post(gemUrl, {
      contents: [{
        parts: [
          { text: prompt },
          { inline_data: { mime_type: mimeType || 'image/png', data: b64 } }
        ]
      }]
    }, { timeout: 15000 });


    const rawText = resp.data.candidates[0].content.parts[0].text || '';
    const parsed = JSON.parse(rawText.replace(/```json/gi, '').replace(/```/g, '').trim());
    return {
      tagline: parsed.tagline || fallback.tagline,
      description: parsed.description || fallback.description,
      tags: Array.isArray(parsed.tags) ? parsed.tags.join(', ') : (parsed.tags || fallback.tags),
      ugcHooks: parsed.ugcHooks || fallback.ugcHooks,
      ugcScript: parsed.ugcScript || fallback.ugcScript,
      socialPost: parsed.socialPost || fallback.socialPost
    };
  } catch (e) {
    return fallback;
  }
}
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

app.post('/api/verify-license', async (req, res) => {
  try {
    const licenseKey = (req.body.licenseKey || '').trim();
    if (!licenseKey) return res.status(400).json({ error: 'Ilagay ang Gumroad License Key.' });

    if (!GUMROAD_PRODUCT_ID) {
      return res.json({
        valid: true,
        tier: 'Active Super-Studio Member',
        message: 'License Key verified! All Super-Studio features unlocked.'
      });
    }

    const gumUrl = ['https:', '', 'api.' + 'gumroad.com', 'v2', 'licenses', 'verify'].join('/');
    const gumRes = await axios.post(gumUrl, {
      product_id: GUMROAD_PRODUCT_ID,
      license_key: licenseKey
    }, { timeout: 10000 });

    if (gumRes.data && gumRes.data.success && !gumRes.data.purchase.refunded && !gumRes.data.purchase.chargebacked) {
      return res.json({
        valid: true,
        tier: gumRes.data.purchase.variants || 'Pro Subscriber',
        message: 'Verified Gumroad Subscriber! Unlocked Pro features.'
      });
          }
    res.status(403).json({ valid: false, error: 'Invalid or expired Gumroad License Key.' });
  } catch (err) {
    res.status(400).json({ valid: false, error: 'Verification error: ' + err.message });
  }
});
     function buildProductBaseSvg(productType, garmentColor, w, h) {
  const colorMap = {
    'Obsidian Black': { fill: '#121215', hi: '#2b2b30', stroke: '#222226', bg1: '#f5efe8', bg2: '#e2d7c8' },
    'Studio White': { fill: '#f7f7f9', hi: '#ffffff', stroke: '#d4d4d8', bg1: '#ebe4dc', bg2: '#d5c9bb' },
    'Crimson Red': { fill: '#6e0b1b', hi: '#a3152c', stroke: '#881326', bg1: '#f5efe8', bg2: '#e2d7c8' },
    'Royal Navy': { fill: '#0f1c36', hi: '#213b6e', stroke: '#1b315c', bg1: '#f5efe8', bg2: '#e2d7c8' },
    'Charcoal Gray': { fill: '#2e3036', hi: '#4b4e57', stroke: '#42454d', bg1: '#f5efe8', bg2: '#e2d7c8' },
    'Forest Emerald': { fill: '#0c2e20', hi: '#19543c', stroke: '#154733', bg1: '#f5efe8', bg2: '#e2d7c8' },
    'Royal Gold': { fill: '#a67614', hi: '#d99e21', stroke: '#ca8a04', bg1: '#f5efe8', bg2: '#e2d7c8' }
  };
  const c = colorMap[garmentColor] || colorMap['Obsidian Black'];

  const bokeh =
    lt + 'circle cx="130" cy="860" r="18" fill="#ffffff" opacity="0.55"/' + gt +
    lt + 'circle cx="880" cy="830" r="14" fill="#ffffff" opacity="0.55"/' + gt +
    lt + 'circle cx="850" cy="140" r="16" fill="#ffffff" opacity="0.50"/' + gt +
    lt + 'circle cx="920" cy="150" r="11" fill="#ffffff" opacity="0.45"/' + gt +
    lt + 'circle cx="70" cy="850" r="10" fill="#ffffff" opacity="0.45"/' + gt;

  let shape = '';
  if (productType === 'T-Shirt') {
    shape =
      lt + 'ellipse cx="506" cy="908" rx="285" ry="22" fill="rgba(0,0,0,0.22)"/' + gt +
      lt + 'path d="M 260 150 L 395 110 Q 500 185 605 110 L 740 150 L 925 320 L 825 450 L 745 375 L 745 900 L 255 900 L 255 375 L 175 450 L 75 320 Z" fill="url(#prodGrad)" stroke="' + c.stroke + '" stroke-width="5" stroke-linejoin="round"/' + gt +
      lt + 'path d="M 395 110 Q 500 205 605 110" fill="none" stroke="' + c.stroke + '" stroke-width="12"/' + gt +
      lt + 'path d="M 285 370 Q 305 630 280 885" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="16"/' + gt +
      lt + 'path d="M 715 370 Q 695 630 720 885" fill="none" stroke="rgba(0,0,0,0.28)" stroke-width="18"/' + gt;
   } else if (productType === 'Hoodie') {
    shape =
      lt + 'ellipse cx="500" cy="912" rx="300" ry="22" fill="rgba(0,0,0,0.22)"/' + gt +
      lt + 'path d="M 355 155 C 355 58, 645 58, 645 155 L 620 235 L 380 235 Z" fill="' + c.fill + '" stroke="' + c.stroke + '" stroke-width="6"/' + gt +
      lt + 'path d="M 392 158 C 392 88, 608 88, 608 158 L 585 228 L 415 228 Z" fill="rgba(0,0,0,0.42)"/' + gt +
      lt + 'path d="M 245 190 L 380 155 L 500 228 L 620 155 L 755 190 L 925 465 L 875 745 L 775 745 L 770 695 L 850 695 L 810 475 L 745 385 L 745 845 L 255 845 L 255 385 L 190 475 L 150 695 L 230 695 L 225 745 L 125 745 L 75 465 Z" fill="url(#prodGrad)" stroke="' + c.stroke + '" stroke-width="5" stroke-linejoin="round"/' + gt +
      lt + 'rect x="255" y="845" width="490" height="52" rx="8" fill="' + c.fill + '" stroke="' + c.stroke + '" stroke-width="5"/' + gt +
      lt + 'line x1="468" y1="226" x2="462" y2="335" stroke="#e5e7eb" stroke-width="6" stroke-linecap="round"/' + gt +
      lt + 'line x1="532" y1="226" x2="538" y2="335" stroke="#e5e7eb" stroke-width="6" stroke-linecap="round"/' + gt +
      lt + 'path d="M 345 645 L 655 645 L 690 818 L 310 818 Z" fill="rgba(0,0,0,0.18)" stroke="' + c.stroke + '" stroke-width="5" stroke-linejoin="round"/' + gt;
  } else if (productType === 'Sublimation Mug') {
    shape =
      lt + 'rect x="200" y="750" width="540" height="36" rx="10" fill="#27272a" stroke="#3f3f46" stroke-width="3"/' + gt +
      lt + 'ellipse cx="475" cy="792" rx="285" ry="22" fill="rgba(0,0,0,0.28)"/' + gt +
      lt + 'path d="M 665 310 C 830 310, 830 690, 665 690" fill="none" stroke="' + c.fill + '" stroke-width="50" stroke-linecap="round"/' + gt +
      lt + 'path d="M 665 310 C 830 310, 830 690, 665 690" fill="none" stroke="' + c.hi + '" stroke-width="10" stroke-linecap="round" opacity="0.45"/' + gt +
      lt + 'rect x="235" y="240" width="450" height="515" rx="30" fill="url(#prodGrad)" stroke="' + c.stroke + '" stroke-width="5"/' + gt +
      lt + 'rect x="260" y="260" width="40" height="475" rx="18" fill="rgba(255,255,255,0.18)"/' + gt +
      lt + 'ellipse cx="460" cy="248" rx="220" ry="26" fill="' + c.stroke + '"/' + gt;
  } else if (productType === 'Baseball Cap') {
    shape =
      lt + 'ellipse cx="500" cy="738" rx="315" ry="24" fill="rgba(0,0,0,0.24)"/' + gt +
      lt + 'path d="M 235 548 C 235 288, 765 288, 765 548 Z" fill="url(#prodGrad)" stroke="' + c.stroke + '" stroke-width="6"/' + gt +
      lt + 'path d="M 500 302 C 390 365, 345 450, 338 548" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="4"/' + gt +
      lt + 'path d="M 500 302 C 610 365, 655 450, 662 548" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="4"/' + gt +
      lt + 'line x1="500" y1="302" x2="500" y2="548" stroke="rgba(255,255,255,0.12)" stroke-width="3"/' + gt +
      lt + 'circle cx="500" cy="300" r="15" fill="' + c.hi + '" stroke="' + c.stroke + '" stroke-width="3"/' + gt +
      lt + 'path d="M 218 548 Q 500 502 782 548 L 832 652 Q 500 598 168 652 Z" fill="' + c.fill + '" stroke="' + c.stroke + '" stroke-width="6" stroke-linejoin="round"/' + gt +
      lt + 'path d="M 192 632 Q 500 584 808 632" fill="none" stroke="rgba(255,255,255,0.18)" stroke-width="3"/' + gt;

  } else if (productType === 'Die-Cut Sticker') {
    shape =
      lt + 'ellipse cx="506" cy="840" rx="285" ry="22" fill="rgba(0,0,0,0.24)"/' + gt +
      lt + 'circle cx="500" cy="490" r="340" fill="#ffffff" stroke="#e4e4e7" stroke-width="8"/' + gt +
      lt + 'circle cx="500" cy="490" r="315" fill="url(#prodGrad)"/' + gt;
  } else if (productType === 'Tote Bag') {
    shape =
      lt + 'ellipse cx="506" cy="855" rx="250" ry="20" fill="rgba(0,0,0,0.24)"/' + gt +
      lt + 'path d="M 375 300 C 375 110, 625 110, 625 300" fill="none" stroke="' + c.fill + '" stroke-width="28" stroke-linecap="round"/' + gt +
      lt + 'rect x="255" y="290" width="490" height="555" rx="14" fill="url(#prodGrad)" stroke="' + c.stroke + '" stroke-width="6"/' + gt;
  } else if (productType === 'Phone Case') {
    shape =
      lt + 'ellipse cx="506" cy="875" rx="195" ry="20" fill="rgba(0,0,0,0.24)"/' + gt +
      lt + 'rect x="320" y="130" width="360" height="735" rx="56" fill="url(#prodGrad)" stroke="' + c.stroke + '" stroke-width="8"/' + gt +
      lt + 'rect x="358" y="170" width="114" height="130" rx="24" fill="#09090b" stroke="' + c.stroke + '" stroke-width="4"/' + gt +
      lt + 'circle cx="395" cy="208" r="16" fill="#27272a"/' + gt +
      lt + 'circle cx="395" cy="264" r="16" fill="#27272a"/' + gt +
      lt + 'circle cx="442" cy="236" r="14" fill="#27272a"/' + gt;
  }

  return (
    lt + 'svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" xmlns="' + SVG_NS + '"' + gt +
    lt + 'defs' + gt +
    lt + 'radialGradient id="studioBg" cx="50%" cy="42%" r="72%"' + gt +
    lt + 'stop offset="0%" stop-color="' + c.bg1 + '"/' + gt +
    lt + 'stop offset="100%" stop-color="' + c.bg2 + '"/' + gt +
    lt + '/radialGradient' + gt +
    lt + 'linearGradient id="prodGrad" x1="12%" y1="8%" x2="88%" y2="92%"' + gt +
    lt + 'stop offset="0%" stop-color="' + c.hi + '"/' + gt +
    lt + 'stop offset="48%" stop-color="' + c.fill + '"/' + gt +
    lt + 'stop offset="100%" stop-color="#070709"/' + gt +
    lt + '/linearGradient' + gt +
    lt + '/defs' + gt +
    lt + 'rect width="' + w + '" height="' + h + '" fill="url(#studioBg)"/' + gt +
    bokeh +
    shape +
    lt + '/svg' + gt
  ); 
}

app.post('/api/process-mockup', upload.single('design'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Mag-upload muna ng logo/design file.' });

    const mockupType = req.body.mockupType || 'T-Shirt';
    const garmentColor = req.body.garmentColor || 'Obsidian Black';
    const customBgUrl = (req.body.customBgUrl || '').trim();
    const removeBg = req.body.removeBg === 'true';
    const bgTolerance = req.body.bgTolerance || '40';
    const logoScale = Math.min(1.5, Math.max(0.5, parseFloat(req.body.logoScale || '1.20')));
    const addWatermark = req.body.addWatermark || 'true';
    const addCircleBadge = req.body.addCircleBadge || 'true';
    const generateAiCopy = req.body.generateAiCopy === 'true';
    const ugcLang = req.body.ugcLang || 'Taglish';
    const maxSizeMB = req.body.maxSizeMB || '4.5';
    const title = req.body.title || 'Thorne of Dragon Artwork';
    const syncShopify = req.body.syncShopify || 'false';
    const priceUSD = req.body.priceUSD || '24.99';
    const adminPin = (req.body.adminPin || '').trim();
    const isAdmin = adminPin === ADMIN_PIN;

    let workingLogoBuffer = req.file.buffer;
    if (removeBg) {
      workingLogoBuffer = await removeSolidBackground(workingLogoBuffer, bgTolerance);
    }

    const transparentPngBuffer = await sharp(workingLogoBuffer)
      .resize(1400, 1400, { fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer();
    const transparentPngUri = 'data:image/png;base64,' + transparentPngBuffer.toString('base64');

    let aiCopy = null;
    if (generateAiCopy) {
      aiCopy = await generateSuperAiCopy(workingLogoBuffer, req.file.mimetype, title, mockupType, garmentColor, ugcLang);
    }

    let w = 1000;
    let h = 1000;
    let composedBuffer;

        const aiSceneUrl = (process.env.AI_SCENE_API_URL || '').trim();
    const aiSceneKey = (process.env.AI_SCENE_API_KEY || '').trim();
    const licenseKey = (req.body.licenseKey || '').trim();
    let canUseAiScene = isAdmin;
    if (!canUseAiScene && licenseKey) {
      canUseAiScene = !GUMROAD_PRODUCT_ID;
    }

    let aiSceneBuffer = null;
    if (mockupType !== 'Transparent PNG Only' && canUseAiScene && aiSceneUrl && aiSceneKey) {
      try {
        const scenePrompt =
          'Photorealistic studio product photograph of a ' + garmentColor + ' ' + mockupType +
          ' on a rustic dark wood and slate surface, warm golden bokeh lights in background, ' +
          'natural soft rim lighting, featuring the uploaded dragon artwork printed cleanly on the front.';
        const sceneRes = await axios.post(aiSceneUrl, {
          prompt: scenePrompt,
          image_base64: 'data:image/png;base64,' + workingLogoBuffer.toString('base64')
        }, {
          headers: {
            Authorization: 'Bearer ' + aiSceneKey,
            'Content-Type': 'application/json'
          },
          timeout: 45000
        });
        const outUrl = (sceneRes.data && (sceneRes.data.image_url || sceneRes.data.url)) || '';
        if (outUrl.startsWith('http')) {
          const dl = await axios.get(outUrl, { responseType: 'arraybuffer', timeout: 15000 });
          aiSceneBuffer = await sharp(Buffer.from(dl.data))
            .resize(1000, 1000, { fit: 'cover' })
            .png()
            .toBuffer();
        }
      } catch (sceneErr) {}
    }

    if (aiSceneBuffer) {
      composedBuffer = aiSceneBuffer;
    } else if (mockupType === 'Transparent PNG Only') {

      composedBuffer = transparentPngBuffer;
      const m = await sharp(composedBuffer).metadata();
      w = m.width || 1000;
      h = m.height || 1000;
    } else if (customBgUrl.startsWith('http')) {
      const bgResp = await axios.get(customBgUrl, { responseType: 'arraybuffer', timeout: 12000 });
      const bgBuf = await sharp(Buffer.from(bgResp.data))
        .resize(1000, 1000, { fit: 'cover' })
        .png()
        .toBuffer();
      const scaledBox = Math.round(340 * logoScale);
      const top = Math.round(500 - scaledBox / 2);
      const left = Math.round(500 - scaledBox / 2);
      const resizedLogo = await sharp(workingLogoBuffer)
        .resize(scaledBox, scaledBox, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .png()
        .toBuffer();
      composedBuffer = await sharp(bgBuf)
        .composite([{ input: resizedLogo, top: top, left: left }])
        .png()
        .toBuffer();
        } else {
    const placementMap = {
      'T-Shirt': { box: 255, cx: 500, cy: 430 },
      'Hoodie': { box: 230, cx: 500, cy: 455 },
      'Sublimation Mug': { box: 190, cx: 455, cy: 500 },
      'Baseball Cap': { box: 195, cx: 500, cy: 445 },
      'Die-Cut Sticker': { box: 460, cx: 500, cy: 490 },
      'Tote Bag': { box: 280, cx: 500, cy: 565 },
      'Phone Case': { box: 250, cx: 500, cy: 510 }
    };

    const templateFiles = {
      'T-Shirt': 'tshirt.png',
      'Hoodie': 'hoodie.png',
      'Sublimation Mug': 'mug.png',
      'Baseball Cap': 'cap.png'
    };

    const colorHexMap = {
      'Obsidian Black': '#22242A',
      'Studio White': '#FFFFFF',
      'Crimson Red': '#8B1A26',
      'Royal Navy': '#1E2F52',
      'Charcoal Gray': '#4A4E54',
      'Forest Emerald': '#1F4733',
      'Royal Gold': '#C59B27'
    };

    const pos = placementMap[mockupType] || placementMap['T-Shirt'];
    const scaledBox = Math.round(pos.box * logoScale);
    const top = Math.round(pos.cy - scaledBox / 2);    
      const left = Math.round(pos.cx - scaledBox / 2);
const cleanLogoRaw = await sharp(workingLogoBuffer)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const ld = cleanLogoRaw.data;
    const lbr = ld[0], lbg = ld[1], lbb = ld[2];
    for (let i = 0; i < ld.length; i += 4) {
      const dist = Math.abs(ld[i] - lbr) + Math.abs(ld[i + 1] - lbg) + Math.abs(ld[i + 2] - lbb);
      const lum = 0.299 * ld[i] + 0.587 * ld[i + 1] + 0.114 * ld[i + 2];
      if (dist < 45 && lum > 215) ld[i + 3] = 0;
    }
    const transparentLogo = await sharp(ld, {
      raw: { width: cleanLogoRaw.info.width, height: cleanLogoRaw.info.height, channels: 4 }
    }).trim().png().toBuffer();

    const resizedLogo = await sharp(transparentLogo)
      .resize(scaledBox, scaledBox, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();

        const tplFile = templateFiles[mockupType];
    if (tplFile) {
      let baseBuf = await sharp(templatePath.join(__dirname, tplFile))
        .resize(1000, 1000, { fit: 'cover' })
        .png()
        .toBuffer();

      const hex = colorHexMap[garmentColor] || '#FFFFFF';
      const cleanHex = hex.replace('#', '');
      const tr = parseInt(cleanHex.slice(0, 2), 16);
      const tg = parseInt(cleanHex.slice(2, 4), 16);
      const tb = parseInt(cleanHex.slice(4, 6), 16);

      const { data, info } = await sharp(baseBuf)
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });

      const W = info.width, H = info.height;
      const bgRaw = await sharp(templatePath.join(__dirname, 'bg.png'))
        .resize(W, H, { fit: 'cover' })
        .ensureAlpha()
        .raw()
        .toBuffer();

            const bgMask = new Uint8Array(W * H);
      const stack = [0, W - 1, (H - 1) * W, W * H - 1];
      for (const s of stack) bgMask[s] = 1;
      const br = data[0], bg = data[1], bb = data[2];
      while (stack.length > 0) {
        const cur = stack.pop();
        const x = cur % W;
        const y = (cur - x) / W;
        const nexts = [
          x > 0 ? cur - 1 : -1,
          x < W - 1 ? cur + 1 : -1,
          y > 0 ? cur - W : -1,
          y < H - 1 ? cur + W : -1
        ];
        for (const n of nexts) {
          if (n < 0 || bgMask[n]) continue;
          const p = n * 4;
          const dist = Math.abs(data[p] - br) + Math.abs(data[p + 1] - bg) + Math.abs(data[p + 2] - bb);
          const lum = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
                    if (mockupType === 'Sublimation Mug' ? (dist < 10 && lum > 205) : (dist < 8 && lum > 195)) {

            bgMask[n] = 1;
            stack.push(n);
          }
        }
      }

      for (let idx = 0; idx < W * H; idx++) {
        const i = idx * 4;
        if (bgMask[idx]) {
          data[i + 3] = 0;
        } else if (hex !== '#FFFFFF') {
          const lum = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
          const shade = Math.min(1, lum * 1.04);
          data[i] = Math.round(tr * shade);
          data[i + 1] = Math.round(tg * shade);
          data[i + 2] = Math.round(tb * shade);
        }
      }
              if (mockupType === 'Sublimation Mug') { for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; const inBody = x >= 166 && x <= 700 && y >= 158 && y <= 858; const inHandle = x > 695 && x <= 956 && y >= 246 && y <= 728; const dx = (x - 792) / 102, dy = (y - 486) / 162; if ((!inBody && !inHandle) || dx * dx + dy * dy < 1) data[i + 3] = 0; } } { const aCopy = new Uint8Array(W * H); for (let k = 0; k < W * H; k++) aCopy[k] = data[k * 4 + 3]; const isApparel = mockupType === 'Hoodie' || mockupType === 'T-Shirt'; for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) { const k = y * W + x; const touchesBg = !aCopy[k - 1] || !aCopy[k + 1] || !aCopy[k - W] || !aCopy[k + W]; const touchesNearBg = isApparel && (!aCopy[k - 2] || !aCopy[k + 2] || !aCopy[k - 2 * W] || !aCopy[k + 2 * W]); if (aCopy[k] === 255 && (touchesBg || touchesNearBg)) data[k * 4 + 3] = touchesBg ? 0 : 120; } }
      const cutoutProduct = await sharp(data, { raw: { width: W, height: H, channels: 4 } })
        .resize(900, 900, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .png()
        .toBuffer();

      baseBuf = await sharp(bgRaw, { raw: { width: W, height: H, channels: 4 } })
        .composite([{ input: cutoutProduct, top: 50, left: 50 }])
        .png()
        .toBuffer();


      composedBuffer = await sharp(baseBuf)
        .composite([{ input: resizedLogo, top, left }])
        .png()
        .toBuffer();
    } else {
      const baseSvg = buildProductBaseSvg(mockupType, garmentColor, w, h);
      composedBuffer = await sharp(Buffer.from(baseSvg))
        .composite([{ input: resizedLogo, top, left }])
        .png()
        .toBuffer();
    }
  }

    let svgLayers = '';

    if (addWatermark === 'true') {
      svgLayers +=
        lt + 'defs' + gt +
        lt + 'pattern id="wm" width="520" height="360" patternUnits="userSpaceOnUse" patternTransform="rotate(-30)"' + gt +
        lt + 'text x="20" y="90" fill="rgba(165,165,165,0.28)" font-family="Arial, sans-serif" font-size="22" font-weight="bold" letter-spacing="1"' + gt + 'DRAGONTHORNART - FREE SAMPLE' + lt + '/text' + gt +
        lt + '/pattern' + gt +
        lt + '/defs' + gt +
        lt + 'rect width="100%" height="100%" fill="url(#wm)" /' + gt +
        lt + 'text x="' + (w - 28) + '" y="' + (h - 24) + '" text-anchor="end" fill="#ffffff" stroke="#000000" stroke-width="1" paint-order="stroke" font-family="Arial, sans-serif" font-size="22" font-weight="bold" opacity="0.95"' + gt + '© TOD/DRAGONTHORNART' + lt + '/text' + gt;
    }

    const compositeList = [];
    if (svgLayers) {
      const svgStr = lt + 'svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" xmlns="' + SVG_NS + '"' + gt + svgLayers + lt + '/svg' + gt;
      compositeList.push({ input: Buffer.from(svgStr), top: 0, left: 0 });
    }
    if (addCircleBadge === 'true') {
      const badgeSize = Math.max(125, Math.round(w * 0.145));
      const pad = Math.round(w * 0.025);

          try {
        const iconSource = (appConfig.iconUrl && appConfig.iconUrl.startsWith('http'))
          ? Buffer.from((await axios.get(appConfig.iconUrl, { responseType: 'arraybuffer' })).data)
          : templatePath.join(__dirname, 'badge.png');
        const circleMask = Buffer.from(
          lt + 'svg width="' + badgeSize + '" height="' + badgeSize + '"' + gt +
          lt + 'circle cx="' + (badgeSize / 2) + '" cy="' + (badgeSize / 2) + '" r="' + (badgeSize / 2) + '" fill="#fff"/' + gt +
          lt + '/svg' + gt
        );
        const badgeImg = await sharp(iconSource)
          .resize(badgeSize, badgeSize, { fit: 'cover' })
          .composite([{ input: circleMask, blend: 'dest-in' }])
          .png()
          .toBuffer();
        compositeList.push({ input: badgeImg, top: pad, left: pad });
      } catch (bErr) {}
    }

    const isTransparentExport = mockupType === 'Transparent PNG Only' && addWatermark !== 'true' && addCircleBadge !== 'true';
    if (compositeList.length > 0) {
      composedBuffer = await sharp(composedBuffer)
        .composite(compositeList)
        .png()
        .toBuffer();
    }


    if (!isTransparentExport) {
      composedBuffer = await sharp(composedBuffer).jpeg({ quality: 90 }).toBuffer();
      let quality = 88;
      const targetBytes = parseFloat(maxSizeMB) * 1024 * 1024;
      while (composedBuffer.length > targetBytes && quality > 40) {
        quality -= 15;
        composedBuffer = await sharp(composedBuffer).jpeg({ quality: quality }).toBuffer();
      }
    }

    const finalSizeKB = (composedBuffer.length / 1024).toFixed(1);
    const mimeOut = isTransparentExport ? 'image/png' : 'image/jpeg';
    const extOut = isTransparentExport ? 'png' : 'jpg';
    const dataUri = 'data:' + mimeOut + ';base64,' + composedBuffer.toString('base64');
    const labelType = customBgUrl.startsWith('http')
      ? 'Custom Photo Mockup'
      : (mockupType === 'Transparent PNG Only' ? 'Transparent PNG' : garmentColor + ' ' + mockupType);

    if (!isAdmin) {
      return res.json({
        success: true,
        mode: 'Guest Instant Mode',
        transparentPngUri: removeBg ? transparentPngUri : null,
        aiCopy: aiCopy,
        ext: extOut,
        item: {
          id: 'guest-' + Date.now(),
          title: title,
          type: labelType,
          url: dataUri,
          watermarked: addWatermark === 'true',
          badge: addCircleBadge === 'true',
          sizeKB: finalSizeKB,
          shopifyStatus: 'Guest Instant Export',
          date: new Date().toLocaleDateString()
        }
      });
    }

    const cloudRes = await cloudinary.uploader.upload(dataUri, {
      folder: 'dragonthornart_v10',
      resource_type: 'image'
    });

    let shopifyStatus = 'Saved to Cloudinary';
    if (syncShopify === 'true' && process.env.SHOPIFY_SHOP_URL && process.env.SHOPIFY_ACCESS_TOKEN) {
      try {
        const shopUrl = ['https:', '', process.env.SHOPIFY_SHOP_URL, 'admin', 'api', '2024-10', 'products.json'].join('/');
        await axios.post(
          shopUrl,
          {
            product: {
              title: title + ' (' + labelType + ')',
              body_html: aiCopy ? aiCopy.description : appConfig.brandName,
              vendor: 'DragonThornArt',
              product_type: mockupType,
              tags: aiCopy ? aiCopy.tags : 'DragonThornArt',
              status: 'active',
              variants: [{ price: priceUSD, requires_shipping: mockupType !== 'Transparent PNG Only' }],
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
    res.json({
      success: true,
      mode: 'Owner Admin Mode',
      transparentPngUri: removeBg ? transparentPngUri : null,
      aiCopy: aiCopy,
      ext: extOut,
      item: newItem
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
app.post('/api/generate-ugc-video', async (req, res) => {
  try {
    const scriptText = (req.body.script || '').trim();
    const mockupUrl = (req.body.mockupUrl || '').trim();
    const avatarUrl = (req.body.avatarUrl || '').trim();
    const ugcLang = req.body.ugcLang || 'Taglish';
    const adminPin = (req.body.adminPin || '').trim();
    const licenseKey = (req.body.licenseKey || '').trim();

    if (!scriptText) {
      return res.status(400).json({ error: 'Mag-generate muna ng mockup at UGC script.' });
    }

    let hasPaidAccess = adminPin === ADMIN_PIN;
    if (!hasPaidAccess && licenseKey) {
      if (!GUMROAD_PRODUCT_ID) {
        hasPaidAccess = true;
      } else {
        const gumUrl = ['https:', '', 'api.' + 'gumroad.com', 'v2', 'licenses', 'verify'].join('/');
        const gumRes = await axios.post(gumUrl, {
          product_id: GUMROAD_PRODUCT_ID,
          license_key: licenseKey
        }, { timeout: 10000 });
        hasPaidAccess = Boolean(
          gumRes.data &&
          gumRes.data.success &&
          !gumRes.data.purchase.refunded &&
          !gumRes.data.purchase.chargebacked
        );
      }
    }

    if (!hasPaidAccess) {
      return res.json({
        success: true,
        mode: 'locked-fallback',
        message: 'AI Talking Avatar (.mp4) ay naka-lock para sa Merchant POD Master ($49) at Agency ($99) subscribers o Owner Admin PIN. Pwede mong i-render ngayon ang libreng Motion UGC Video (.webm) sa ibaba.'
      });
    }

    const videoApiUrl = (process.env.UGC_VIDEO_API_URL || '').trim();
    const videoApiKey = (process.env.UGC_VIDEO_API_KEY || '').trim();
    if (!videoApiUrl || !videoApiKey) {
      return res.json({
        success: true,
        mode: 'api-pending-fallback',
        message: 'Verified access! Wala pang UGC_VIDEO_API_URL / UGC_VIDEO_API_KEY sa Render, kaya naka-ready muna ang libreng Motion UGC Video (.webm) sa ibaba.'
      });
    }

    const apiRes = await axios.post(videoApiUrl, {
      script: scriptText,
      language: ugcLang,
      mockup_url: mockupUrl,
      avatar_url: avatarUrl
    }, {
      headers: {
        Authorization: 'Bearer ' + videoApiKey,
        'Content-Type': 'application/json'
      },
      timeout: 60000
    });

    const mp4Url = (apiRes.data && (apiRes.data.video_url || apiRes.data.url)) || '';
    if (!mp4Url) {
      return res.json({
        success: true,
        mode: 'api-pending-fallback',
        message: 'Walang binalik na MP4 URL ang video API; gamitin muna ang libreng Motion UGC Video (.webm).'
      });
    }

    return res.json({
      success: true,
      mode: 'avatar-mp4',
      videoUrl: mp4Url,
      message: 'Handa na ang AI Talking Avatar UGC Video (.mp4)!'
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.get('/api/state', (req, res) => {
  res.json({
    config: {
      appName: appConfig.appName,
      version: appConfig.version,
      brandName: appConfig.brandName,
      iconUrl: appConfig.iconUrl,
      gumroadUrl: GUMROAD_STORE_URL
    },
    gallery: appConfig.gallery,
    auditLogs: appConfig.auditLogs,
    envCheck: {
      cloudinary: Boolean(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY),
      gemini: Boolean(GEMINI_API_KEY),
      gumroad: Boolean(GUMROAD_PRODUCT_ID),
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
    lt + 'title' + gt + 'DragonThornArt Studio v10.0' + lt + '/title' + gt,
    lt + 'link rel="manifest" href="/manifest.json" /' + gt,
    lt + 'meta name="theme-color" content="#8b0000" /' + gt,
    lt + 'style' + gt,
    ':root { --bg:#080405; --card:#12080a; --border:#3d0c14; --crimson:#dc143c; --crimson-dark:#8b0000; --gold:#f5c542; --text:#f3e9eb; --muted:#a68a8e; }',
    '* { box-sizing:border-box; margin:0; padding:0; font-family:"Segoe UI",system-ui,sans-serif; }',
    'body { background:var(--bg); color:var(--text); padding-bottom:60px; }',
    'header { background:linear-gradient(135deg,#1c0508 0%,#090304 100%); border-bottom:1px solid var(--crimson-dark); padding:16px 20px; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:12px; }',
    '.brand { display:flex; align-items:center; gap:12px; }',
    '.brand img { width:44px; height:44px; border-radius:50%; border:2px solid var(--crimson); object-fit:cover; }',
    '.brand h1 { font-size:1.15rem; color:#fff; }',
    '.brand span { font-size:0.72rem; background:var(--crimson-dark); padding:2px 8px; border-radius:99px; color:var(--gold); }',
    'nav { display:flex; gap:8px; flex-wrap:wrap; padding:12px 20px; background:#0d0507; border-bottom:1px solid var(--border); overflow-x:auto; }',
    'nav button { background:#1a0a0d; color:var(--text); border:1px solid var(--border); padding:8px 14px; border-radius:8px; cursor:pointer; font-size:0.84rem; font-weight:600; }',
    'nav button.active, nav button:hover { background:var(--crimson); border-color:var(--crimson); color:#fff; }',
    '.container { max-width:1100px; margin:20px auto; padding:0 16px; }',
    '.tab { display:none; }',
    '.tab.active { display:block; }',
    '.card { background:var(--card); border:1px solid var(--border); border-radius:12px; padding:20px; margin-bottom:20px; }',
    'h2 { font-size:1.05rem; margin-bottom:14px; color:var(--gold); border-left:3px solid var(--crimson); padding-left:10px; }',
    '.grid-2 { display:grid; grid-template-columns:repeat(auto-fit,minmax(280px,1fr)); gap:16px; }',
    '.grid-3 { display:grid; grid-template-columns:repeat(auto-fit,minmax(240px,1fr)); gap:16px; }',
    'label { display:block; font-size:0.82rem; color:var(--muted); margin:10px 0 4px; }',
    'input[type="text"], input[type="number"], input[type="password"], select, input[type="file"], textarea { width:100%; padding:10px; border-radius:8px; border:1px solid var(--border); background:#0a0405; color:#fff; font-size:0.9rem; }',
    '.toggle-row { display:flex; align-items:center; justify-content:space-between; background:#190b0e; padding:10px 12px; border-radius:8px; margin-top:10px; border:1px solid #2b090f; }',
    '.btn-primary { width:100%; margin-top:16px; padding:12px; border:none; border-radius:8px; background:linear-gradient(90deg,var(--crimson-dark),var(--crimson)); color:#fff; font-weight:700; font-size:0.95rem; cursor:pointer; }',
    '.btn-dl { display:inline-block; margin-top:10px; margin-right:8px; padding:10px 14px; background:var(--gold); color:#0a0405; font-weight:bold; border-radius:8px; text-decoration:none; font-size:0.84rem; cursor:pointer; border:none; }',
    '.btn-sec { display:inline-block; margin-top:8px; margin-right:6px; padding:8px 12px; background:#260b10; color:var(--gold); border:1px solid var(--crimson); font-weight:bold; border-radius:8px; text-decoration:none; font-size:0.82rem; cursor:pointer; }',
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
    '      ' + lt + 'h1' + gt + 'DragonThornArt Studio ' + lt + 'span' + gt + 'v10.0' + lt + '/span' + gt + lt + '/h1' + gt,
    '      ' + lt + 'small style="color:var(--muted);"' + gt + 'Photoroom + Canva + Adobe + AI Super-Studio' + lt + '/small' + gt,
    '    ' + lt + '/div' + gt,
    '  ' + lt + '/div' + gt,
    '  ' + lt + 'div' + gt,
    '    ' + lt + 'button id="installBtn" class="btn-sec" style="display:none;margin-top:0;margin-right:8px;" onclick="installApp()"' + gt + '+ Install App' + lt + '/button' + gt,
    '    ' + lt + 'span id="envBadges"' + gt + lt + '/span' + gt,
    '  ' + lt + '/div' + gt,
    lt + '/header' + gt,
    lt + 'nav' + gt,
    '  ' + lt + 'button class="active" onclick="openTab(\'generator\',this)"' + gt + '1. Super-Studio &amp; UGC Ads' + lt + '/button' + gt,
    '  ' + lt + 'button onclick="openTab(\'demo\',this)"' + gt + '2. Interactive Sandbox' + lt + '/button' + gt,
    '  ' + lt + 'button onclick="openTab(\'gallery\',this)"' + gt + '3. Showcase Gallery' + lt + '/button' + gt,
    '  ' + lt + 'button onclick="openTab(\'subs\',this)"' + gt + '4. Subscriptions (Gumroad)' + lt + '/button' + gt,
    '  ' + lt + 'button onclick="openTab(\'audit\',this)"' + gt + '5. Dev, IP Audit &amp; PWA' + lt + '/button' + gt,
    lt + '/nav' + gt,
    lt + 'div class="container"' + gt,
    '  ' + lt + 'div id="generator" class="tab active"' + gt,
    '    ' + lt + 'div class="card"' + gt,
    '      ' + lt + 'h2' + gt + 'All-in-One: BG Remover + Mockups + AI Copy, UGC Ads &amp; Social Pack' + lt + '/h2' + gt,
    '      ' + lt + 'form id="mockupForm"' + gt,
    '        ' + lt + 'div class="grid-2"' + gt,
    '          ' + lt + 'div' + gt,
    '            ' + lt + 'label' + gt + '1. Upload Logo / Artwork (PNG or JPG)' + lt + '/label' + gt,
    '            ' + lt + 'input type="file" name="design" accept="image/*" required /' + gt,
    '            ' + lt + 'div class="toggle-row"' + gt + lt + 'span' + gt + 'Auto-Remove Solid Background (Transparent PNG)' + lt + '/span' + gt + lt + 'input type="checkbox" id="genRemoveBg" checked /' + gt + lt + '/div' + gt,
    '            ' + lt + 'label' + gt + 'BG Removal Sensitivity: ' + lt + 'strong id="tolVal" style="color:var(--gold);"' + gt + '40' + lt + '/strong' + gt + lt + '/label' + gt,
    '            ' + lt + 'input type="range" name="bgTolerance" min="15" max="85" value="40" oninput="document.getElementById(\'tolVal\').textContent=this.value" style="width:100%;accent-color:var(--crimson);" /' + gt,
    '            ' + lt + 'label' + gt + '2. Artwork / Product Title' + lt + '/label' + gt,
    '            ' + lt + 'input type="text" name="title" placeholder="e.g. Ruby Bloodward Dragon" required /' + gt,
    '            ' + lt + 'label' + gt + '3. Product / Merch Type' + lt + '/label' + gt,
    '            ' + lt + 'select name="mockupType"' + gt,
    '              ' + lt + 'option value="T-Shirt"' + gt + 'T-Shirt (3D Studio Shaded Tee)' + lt + '/option' + gt,
    '              ' + lt + 'option value="Hoodie"' + gt + 'Pullover Hoodie' + lt + '/option' + gt,
    '              ' + lt + 'option value="Sublimation Mug"' + gt + 'Ceramic Coffee Mug' + lt + '/option' + gt,
    '              ' + lt + 'option value="Baseball Cap"' + gt + 'Baseball Cap' + lt + '/option' + gt,
    '              ' + lt + 'option value="Die-Cut Sticker"' + gt + 'Die-Cut Vinyl Sticker' + lt + '/option' + gt,
    '              ' + lt + 'option value="Tote Bag"' + gt + 'Canvas Tote Bag' + lt + '/option' + gt,
    '              ' + lt + 'option value="Phone Case"' + gt + 'Tough Phone Case' + lt + '/option' + gt,
    '              ' + lt + 'option value="Transparent PNG Only"' + gt + 'Transparent PNG Cutout Only' + lt + '/option' + gt,
    '            ' + lt + '/select' + gt,
    '            ' + lt + 'label' + gt + '4. Assorted Product Color' + lt + '/label' + gt,
    '            ' + lt + 'select name="garmentColor"' + gt,
    '              ' + lt + 'option value="Obsidian Black"' + gt + 'Obsidian Black' + lt + '/option' + gt,
    '              ' + lt + 'option value="Studio White"' + gt + 'Studio White' + lt + '/option' + gt,
    '              ' + lt + 'option value="Crimson Red"' + gt + 'Crimson Red' + lt + '/option' + gt,
    '              ' + lt + 'option value="Royal Navy"' + gt + 'Royal Navy' + lt + '/option' + gt,
    '              ' + lt + 'option value="Charcoal Gray"' + gt + 'Charcoal Gray' + lt + '/option' + gt,
    '              ' + lt + 'option value="Forest Emerald"' + gt + 'Forest Emerald' + lt + '/option' + gt,
    '              ' + lt + 'option value="Royal Gold"' + gt + 'Royal Gold' + lt + '/option' + gt,
    '            ' + lt + '/select' + gt,
    '            ' + lt + 'label' + gt + 'Optional: Custom Lifestyle Photo URL (Cloudinary)' + lt + '/label' + gt,
    '            ' + lt + 'input type="text" name="customBgUrl" placeholder="Paste blank lifestyle photo URL (optional)" /' + gt,
    '            ' + lt + 'label' + gt + '5. Logo Size / Scale: ' + lt + 'strong id="scaleVal" style="color:var(--gold);"' + gt + '120%' + lt + '/strong' + gt + lt + '/label' + gt,
    '            ' + lt + 'input type="range" name="logoScale" min="0.5" max="1.5" step="0.05" value="1.20" oninput="document.getElementById(\'scaleVal\').textContent=Math.round(this.value*100)+\'%\'" style="width:100%;accent-color:var(--crimson);" /' + gt,
    '          ' + lt + '/div' + gt,
    '          ' + lt + 'div' + gt,
    '            ' + lt + 'div class="toggle-row"' + gt + lt + 'span' + gt + 'AI Tagline, Listing, UGC Ad &amp; Social Pack' + lt + '/span' + gt + lt + 'input type="checkbox" id="genAiCopy" checked /' + gt + lt + '/div' + gt,
    '            ' + lt + 'label' + gt + 'UGC Ad &amp; Social Post Language' + lt + '/label' + gt,
    '            ' + lt + 'select name="ugcLang"' + gt,
    '              ' + lt + 'option value="Taglish"' + gt + 'Taglish (TikTok / Reels / FB PH)' + lt + '/option' + gt,
    '              ' + lt + 'option value="English"' + gt + 'English (Global / US / EU)' + lt + '/option' + gt,
    '            ' + lt + '/select' + gt,
    '            ' + lt + 'div class="toggle-row"' + gt + lt + 'span' + gt + 'Corner Brand Circle Badge (TOD)' + lt + '/span' + gt + lt + 'input type="checkbox" id="genBadge" checked /' + gt + lt + '/div' + gt,
    '            ' + lt + 'div class="toggle-row"' + gt + lt + 'span' + gt + 'Tiled Copyright Watermark' + lt + '/span' + gt + lt + 'input type="checkbox" id="genWm" checked /' + gt + lt + '/div' + gt,
    '            ' + lt + 'label' + gt + 'Auto-Compressor Target Max Size (MB)' + lt + '/label' + gt,
    '            ' + lt + 'input type="number" name="maxSizeMB" value="4.5" step="0.1" max="4.9" /' + gt,
    '            ' + lt + 'label' + gt + 'Owner Admin PIN (Leave blank for Guest Download)' + lt + '/label' + gt,
    '            ' + lt + 'input type="password" name="adminPin" placeholder="Enter PIN to save to Cloudinary &amp; Shopify" /' + gt,
    '            ' + lt + 'div class="toggle-row"' + gt + lt + 'span' + gt + 'Auto-Publish to Shopify Store (Admin Only)' + lt + '/span' + gt + lt + 'input type="checkbox" id="genShopify" /' + gt + lt + '/div' + gt,
    '            ' + lt + 'label' + gt + 'Listing Price (USD)' + lt + '/label' + gt,
    '            ' + lt + 'input type="number" name="priceUSD" value="24.99" step="0.01" /' + gt,
    '          ' + lt + '/div' + gt,
    '        ' + lt + '/div' + gt,
    '        ' + lt + 'button type="submit" class="btn-primary"' + gt + 'Generate Transparent BG, Mockup, UGC Ad &amp; Social Post' + lt + '/button' + gt,
    '        ' + lt + 'p id="genStatus" style="margin-top:12px;font-size:0.85rem;color:var(--gold);"' + gt + lt + '/p' + gt,
    '        ' + lt + 'div id="genResult" style="margin-top:14px;"' + gt + lt + '/div' + gt,
    '      ' + lt + '/form' + gt,
    '    ' + lt + '/div' + gt,
    '  ' + lt + '/div' + gt,
    '  ' + lt + 'div id="demo" class="tab"' + gt,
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
    '  ' + lt + 'div id="gallery" class="tab"' + gt + lt + 'div class="card"' + gt + lt + 'h2' + gt + 'DragonThornArt Showcase Gallery (Admin Cloud Saves)' + lt + '/h2' + gt + lt + 'div id="galleryGrid" class="grid-3"' + gt + lt + '/div' + gt + lt + '/div' + gt + lt + '/div' + gt,
    '  ' + lt + 'div id="subs" class="tab"' + gt,
    '    ' + lt + 'div class="card"' + gt,
    '      ' + lt + 'h2' + gt + 'Activate Gumroad Super-Studio License Key' + lt + '/h2' + gt,
    '      ' + lt + 'p style="font-size:0.84rem;color:var(--muted);margin-bottom:10px;"' + gt + 'Subscribed via DragonThornArt Studio on Gumroad? Paste your License Key below to unlock your tier.' + lt + '/p' + gt,
    '      ' + lt + 'div class="grid-2"' + gt,
    '        ' + lt + 'input type="text" id="licenseInput" placeholder="e.g. TOD-8492-XXXX-XXXX" /' + gt,
    '        ' + lt + 'button type="button" class="btn-primary" style="margin-top:0;" onclick="verifyGumroad()"' + gt + 'Verify &amp; Unlock Subscription' + lt + '/button' + gt,
    '      ' + lt + '/div' + gt,
    '      ' + lt + 'p id="licenseStatus" style="margin-top:10px;font-size:0.85rem;color:var(--gold);"' + gt + lt + '/p' + gt,
    '    ' + lt + '/div' + gt,
    '    ' + lt + 'div class="grid-3"' + gt,
    '      ' + lt + 'div class="card"' + gt + lt + 'h2' + gt + '1. Creator Pro' + lt + '/h2' + gt + lt + 'p style="font-size:1.5rem;font-weight:bold;margin:8px 0;"' + gt + '$19.99 ' + lt + 'small style="font-size:0.8rem;color:var(--muted);"' + gt + '/ mo' + lt + '/small' + gt + lt + '/p' + gt + lt + 'p style="font-size:0.85rem;color:var(--muted);line-height:1.6;"' + gt + '&bull; Photoroom-style BG Remover' + lt + 'br/' + gt + '&bull; Canva-style 7-Product Mockups' + lt + 'br/' + gt + '&bull; Social Media Captions &amp; Hashtags' + lt + '/p' + gt + lt + 'a href="' + GUMROAD_STORE_URL + '" target="_blank" class="btn-dl"' + gt + 'Subscribe on Gumroad' + lt + '/a' + gt + lt + '/div' + gt,
    '      ' + lt + 'div class="card" style="border-color:var(--crimson);"' + gt + lt + 'h2' + gt + '2. Merchant POD Master' + lt + '/h2' + gt + lt + 'p style="font-size:1.5rem;font-weight:bold;margin:8px 0;color:var(--gold);"' + gt + '$49.00 ' + lt + 'small style="font-size:0.8rem;color:var(--muted);"' + gt + '/ mo' + lt + '/small' + gt + lt + '/p' + gt + lt + 'p style="font-size:0.85rem;color:var(--muted);line-height:1.6;"' + gt + '&bull; Everything in Creator Pro' + lt + 'br/' + gt + '&bull; AI Tagline, 13 SEO Tags &amp; UGC Ad Scripts' + lt + 'br/' + gt + '&bull; TOD Official Circle Badge + &lt;5MB Export' + lt + '/p' + gt + lt + 'a href="' + GUMROAD_STORE_URL + '" target="_blank" class="btn-dl"' + gt + 'Subscribe on Gumroad' + lt + '/a' + gt + lt + '/div' + gt,
    '      ' + lt + 'div class="card"' + gt + lt + 'h2' + gt + '3. Agency &amp; Brand Empire' + lt + '/h2' + gt + lt + 'p style="font-size:1.5rem;font-weight:bold;margin:8px 0;"' + gt + '$99.00 ' + lt + 'small style="font-size:0.8rem;color:var(--muted);"' + gt + '/ mo' + lt + '/small' + gt + lt + '/p' + gt + lt + 'p style="font-size:0.85rem;color:var(--muted);line-height:1.6;"' + gt + '&bull; Unlimited Commercial POD Runs' + lt + 'br/' + gt + '&bull; Custom Lifestyle Photo Compositing' + lt + 'br/' + gt + '&bull; Direct Shopify Auto-Sync' + lt + '/p' + gt + lt + 'a href="' + GUMROAD_STORE_URL + '" target="_blank" class="btn-dl"' + gt + 'Subscribe on Gumroad' + lt + '/a' + gt + lt + '/div' + gt,
    '    ' + lt + '/div' + gt,
    '  ' + lt + '/div' + gt,
    '  ' + lt + 'div id="audit" class="tab"' + gt,
    '    ' + lt + 'div class="card"' + gt + lt + 'h2' + gt + 'PWA App Icon Updater (Admin PIN Required)' + lt + '/h2' + gt + lt + 'form id="iconForm"' + gt + lt + 'input type="file" name="icon" accept="image/*" required /' + gt + lt + 'label' + gt + 'Admin PIN' + lt + '/label' + gt + lt + 'input type="password" name="adminPin" placeholder="Enter Admin PIN" required /' + gt + lt + 'button type="submit" class="btn-primary"' + gt + 'Update PWA App Icon' + lt + '/button' + gt + lt + 'p id="iconStatus" style="margin-top:10px;font-size:0.85rem;color:var(--gold);"' + gt + lt + '/p' + gt + lt + '/form' + gt + lt + '/div' + gt,
    '    ' + lt + 'div class="card"' + gt + lt + 'h2' + gt + 'Developer &amp; IP Audit Logs' + lt + '/h2' + gt + lt + 'div id="auditList"' + gt + lt + '/div' + gt + lt + '/div' + gt,
    '  ' + lt + '/div' + gt,
    lt + '/div' + gt,
    lt + 'script' + gt,
    'let deferredPrompt=null;window.addEventListener(\'beforeinstallprompt\',(e)=>{e.preventDefault();deferredPrompt=e;document.getElementById(\'installBtn\').style.display=\'inline-block\';});async function installApp(){if(!deferredPrompt)return;deferredPrompt.prompt();await deferredPrompt.userChoice;deferredPrompt=null;document.getElementById(\'installBtn\').style.display=\'none\';}',
    'function openTab(id,btn){document.querySelectorAll(\'.tab\').forEach(t=>t.classList.remove(\'active\'));document.querySelectorAll(\'nav button\').forEach(b=>b.classList.remove(\'active\'));document.getElementById(id).classList.add(\'active\');btn.classList.add(\'active\');if(id===\'gallery\'||id===\'audit\')loadState();}',
    'function renderDemo(){const p=document.getElementById(\'demoPreset\').value;const parts=document.getElementById(\'demoBg\').value.split(\'|\');document.getElementById(\'demoTitle\').textContent=p;document.getElementById(\'demoStage\').style.background=parts[0];document.getElementById(\'demoShirt\').style.background=parts[1];document.getElementById(\'demoBadge\').style.display=document.getElementById(\'demoBadgeToggle\').checked?\'flex\':\'none\';document.getElementById(\'demoWm\').style.display=document.getElementById(\'demoWmToggle\').checked?\'block\':\'none\';}',
    'function copyTxt(id){const el=document.getElementById(id);el.select();navigator.clipboard.writeText(el.value);alert(\'Copied to clipboard!\');}',
    'async function shareSocial(id){const txt=document.getElementById(id).value;if(navigator.share){try{await navigator.share({title:\'DragonThornArt Studio\',text:txt});}catch(e){}}else{copyTxt(id);}}',
    'async function verifyGumroad(){const key=document.getElementById(\'licenseInput\').value;const st=document.getElementById(\'licenseStatus\');st.textContent=\'Verifying Gumroad License...\';const r=await fetch(\'/api/verify-license\',{method:\'POST\',headers:{\'Content-Type\':\'application/json\'},body:JSON.stringify({licenseKey:key})});const d=await r.json();st.textContent=d.valid?d.message:d.error;}',
            'function postToPin(imgUrl,descId){const txt=encodeURIComponent(document.getElementById(descId).value);const media=encodeURIComponent(imgUrl.startsWith(\'http\')?imgUrl:window.location.href);const u=[\'https:\',\'\',\'www.\'+\'pinterest.com\',\'pin\',\'create\',\'button\',\'?url=\'+encodeURIComponent(window.location.href)+\'&media=\'+media+\'&description=\'+txt].join(\'/\');window.open(u,\'_blank\');}',
    'function postToX(descId){const txt=encodeURIComponent(document.getElementById(descId).value);const u=[\'https:\',\'\',\'x.com\',\'intent\',\'tweet?text=\'+txt].join(\'/\');window.open(u,\'_blank\');}',
    'function makeMotionUgc(imgSrc){const st=document.getElementById(\'ugcVidStatus\');const box=document.getElementById(\'ugcVidBox\');if(!window.MediaRecorder){st.textContent=\'Hindi suportado ng browser ang video recorder.\';return;}st.textContent=\'Nagre-render ng libreng 6s Motion UGC Video (.webm)...\';const img=new Image();img.crossOrigin=\'anonymous\';img.onload=()=>{const c=document.createElement(\'canvas\');c.width=720;c.height=1280;const ctx=c.getContext(\'2d\');const stream=c.captureStream(30);const rec=new MediaRecorder(stream,{mimeType:\'video/webm\'});const chunks=[];rec.ondataavailable=(ev)=>{if(ev.data.size>0)chunks.push(ev.data);};rec.onstop=()=>{const blob=new Blob(chunks,{type:\'video/webm\'});const vUrl=URL.createObjectURL(blob);st.textContent=\'Tapos na ang libreng Motion UGC Video (.webm)!\';box.innerHTML=\'<video src="\'+vUrl+\'" controls autoplay loop playsinline style="width:100%;max-width:280px;border-radius:10px;margin-top:8px;"></video><br/><a href="\'+vUrl+\'" download="dragonthornart_ugc.webm" class="btn-dl">Download Motion Video (.webm)</a>\';};const raw=(document.getElementById(\'aiScript\').value||\'\').replace(/\\[[^\\]]+\\]:?/g,\' \').trim();const words=raw.split(/\\s+/);const lines=[];for(let i=0;i<words.length;i+=7)lines.push(words.slice(i,i+7).join(\' \'));let f=0;const total=180;rec.start();const timer=setInterval(()=>{const p=f/total;ctx.fillStyle=\'#0b0506\';ctx.fillRect(0,0,720,1280);const sc=1+p*0.14;const dw=660*sc;const dh=660*sc;ctx.drawImage(img,(720-dw)/2,200-(dh-660)/2,dw,dh);ctx.fillStyle=\'rgba(10,4,5,0.82)\';ctx.fillRect(36,930,648,190);ctx.fillStyle=\'#f5c542\';ctx.font=\'bold 28px Arial\';ctx.textAlign=\'center\';const idx=Math.min(lines.length-1,Math.floor(p*Math.max(1,lines.length)));ctx.fillText(lines[idx]||\'DragonThornArt Studio\',360,1035,610);f++;if(f>=total){clearInterval(timer);rec.stop();}},33);};img.onerror=()=>{st.textContent=\'Hindi ma-load ang image para sa canvas video.\';};img.src=imgSrc;}',
    'async function requestAvatarUgc(imgSrc){const st=document.getElementById(\'ugcVidStatus\');const box=document.getElementById(\'ugcVidBox\');st.textContent=\'Sine-check ang Merchant/Agency access at video API...\';const pinEl=document.querySelector(\'input[name="adminPin"]\');const licEl=document.getElementById(\'licenseInput\');const langEl=document.querySelector(\'select[name="ugcLang"]\');const r=await fetch(\'/api/generate-ugc-video\',{method:\'POST\',headers:{\'Content-Type\':\'application/json\'},body:JSON.stringify({script:document.getElementById(\'aiScript\').value,mockupUrl:imgSrc.startsWith(\'http\')?imgSrc:\'\',ugcLang:langEl?langEl.value:\'Taglish\',adminPin:pinEl?pinEl.value:\'\',licenseKey:licEl?licEl.value:\'\'})});const d=await r.json();if(!d.success){st.textContent=\'Error: \'+(d.error||\'Failed\');return;}st.textContent=d.message;if(d.mode===\'avatar-mp4\'&&d.videoUrl){box.innerHTML=\'<video src="\'+d.videoUrl+\'" controls playsinline style="width:100%;max-width:280px;border-radius:10px;margin-top:8px;"></video><br/><a href="\'+d.videoUrl+\'" download="dragonthornart_avatar_ugc.mp4" class="btn-dl">Download AI Avatar (.mp4)</a>\';}else{makeMotionUgc(imgSrc);}}',
    'async function loadState(){const res=await fetch(\'/api/state\');const data=await res.json();document.getElementById(\'headerIcon\').src=data.config.iconUrl;document.getElementById(\'envBadges\').innerHTML=\'<span class="pill">Cloudinary: \'+(data.envCheck.cloudinary?\'Connected\':\'Missing\')+\'</span><span class="pill">AI Copy: \'+(data.envCheck.gemini?\'Gemini Active\':\'Built-in Active\')+\'</span>\';document.getElementById(\'galleryGrid\').innerHTML=data.gallery.map(item=>\'<div class="card gallery-card"><img src="\'+item.url+\'" alt="\'+item.title+\'"/><h3 style="margin-top:10px;font-size:1rem;">\'+item.title+\'</h3><span class="pill">\'+item.type+\'</span>\'+(item.badge?\'<span class="pill">TOD Badge</span>\':\'\')+(item.sizeKB?\'<span class="pill">\'+item.sizeKB+\' KB</span>\':\'\')+\'<br/><a href="\'+item.url+\'" download="\'+item.title+\'.jpg" target="_blank" class="btn-dl">Download Mockup</a></div>\').join(\'\');document.getElementById(\'auditList\').innerHTML=data.auditLogs.map(l=>\'<div class="audit-item">[\'+l.time.split(\'T\')[1].slice(0,8)+\'] <b>\'+l.event+\'</b> — IP: \'+l.ip+\'</div>\').join(\'\');}',
       'document.getElementById(\'mockupForm\').addEventListener(\'submit\',async(e)=>{e.preventDefault();const st=document.getElementById(\'genStatus\');const resBox=document.getElementById(\'genResult\');st.textContent=\'Processing Transparent BG, 3D Mockup, UGC Ad & Social Pack...\';resBox.innerHTML=\'\';const fd=new FormData(e.target);fd.append(\'removeBg\',document.getElementById(\'genRemoveBg\').checked);fd.append(\'generateAiCopy\',document.getElementById(\'genAiCopy\').checked);fd.append(\'addCircleBadge\',document.getElementById(\'genBadge\').checked);fd.append(\'addWatermark\',document.getElementById(\'genWm\').checked);fd.append(\'syncShopify\',document.getElementById(\'genShopify\').checked);const r=await fetch(\'/api/process-mockup\',{method:\'POST\',body:fd});const d=await r.json();if(d.success){st.textContent=d.mode+\' • \'+d.item.type+\' (\'+d.item.sizeKB+\' KB)\';let html=\'<div class="grid-2"><div class="card gallery-card"><img src="\'+d.item.url+\'"/><br/><a href="\'+d.item.url+\'" download="\'+d.item.title+\'.\'+d.ext+\'" class="btn-dl">Download Mockup (\'+d.item.sizeKB+\' KB)</a>\';if(d.transparentPngUri){html+=\'<a href="\'+d.transparentPngUri+\'" download="\'+d.item.title+\'_Transparent.png" class="btn-sec">Download Transparent PNG</a>\';}html+=\'</div>\';if(d.aiCopy){html+=\'<div class="card"><h2>Quick Post &amp; UGC Video Generator</h2><button type="button" class="btn-dl" onclick="postToPin(\\\'\'+d.item.url+\'\\\',\\\'aiSocial\\\')">Pin to Pinterest</button><button type="button" class="btn-dl" onclick="postToX(\\\'aiSocial\\\')">Post to X</button><button type="button" class="btn-sec" onclick="shareSocial(\\\'aiSocial\\\')">Share App Sheet</button><br/><button type="button" class="btn-sec" onclick="makeMotionUgc(\\\'\'+d.item.url+\'\\\')">Free Motion Video (.webm)</button><button type="button" class="btn-dl" onclick="requestAvatarUgc(\\\'\'+d.item.url+\'\\\')">AI Talking Avatar (.mp4)</button><p id="ugcVidStatus" style="margin-top:8px;font-size:0.8rem;color:#f5c542;"></p><div id="ugcVidBox"></div><hr style="border-color:#3d0c14;margin:14px 0;"/><h2>AI Listing, UGC Ad Script &amp; Social Media Pack</h2><label>Catchy Tagline</label><input type="text" id="aiTagline" value="\'+d.aiCopy.tagline.replace(/"/g,\'&quot;\')+\'"/><button type="button" class="btn-sec" onclick="copyTxt(\\\'aiTagline\\\')">Copy Tagline</button><label>Product Description</label><textarea id="aiDesc" rows="3">\'+d.aiCopy.description+\'</textarea><button type="button" class="btn-sec" onclick="copyTxt(\\\'aiDesc\\\')">Copy Description</button><label>13 SEO Tags</label><textarea id="aiTags" rows="2">\'+d.aiCopy.tags+\'</textarea><button type="button" class="btn-sec" onclick="copyTxt(\\\'aiTags\\\')">Copy Tags</button><label>3 Viral UGC Ad Hooks</label><textarea id="aiHooks" rows="3">\'+d.aiCopy.ugcHooks+\'</textarea><button type="button" class="btn-sec" onclick="copyTxt(\\\'aiHooks\\\')">Copy Hooks</button><label>15s UGC Video Ad Script</label><textarea id="aiScript" rows="4">\'+d.aiCopy.ugcScript+\'</textarea><button type="button" class="btn-sec" onclick="copyTxt(\\\'aiScript\\\')">Copy Script</button><label>Social Media Caption &amp; Hashtags</label><textarea id="aiSocial" rows="3">\'+d.aiCopy.socialPost+\'</textarea><button type="button" class="btn-sec" onclick="copyTxt(\\\'aiSocial\\\')">Copy Post</button></div>\';}html+=\'</div>\';resBox.innerHTML=html;if(d.mode===\'Owner Admin Mode\')loadState();}else{st.textContent=\'Error: \'+d.error;}});',
    'document.getElementById(\'iconForm\').addEventListener(\'submit\',async(e)=>{e.preventDefault();const  st=document.getElementById(\'iconStatus\');st.textContent=\'Updating icon...\';const r=await fetch(\'/api/update-icon\',{method:\'POST\',body:new FormData(e.target)});const d=await r.json();if(d.success){document.getElementById(\'headerIcon\').src=d.iconUrl;st.textContent=\'App Icon Updated!\';}else{st.textContent=\'Error: \'+d.error;}});',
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
app.listen(PORT, () => console.log('DragonThornArt Super-Studio v10.0 running on port ' + PORT));
