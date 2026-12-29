import { getCarById, getPaintById } from '../data/cars.js';

const W = 88;
const H = 34;

// Per-car authentic pixel-art livery definitions
const LIVERIES = {
  'williams-fw46': {
    body: '#0056e0',
    light: '#3b8bff',
    dark: '#002870',
    sidepod: '#0b1838',
    stripe: '#00c8ff',
    wing: '#141923',
    wingAccent: '#00c8ff',
    noseTip: '#00c8ff',
    helmet: '#f5f7fa',
    helmetStripe: '#00a3e0',
    tcam: '#ffd600',
    compound: '#ffffff',
    classic: false,
  },
  'alpine-a524': {
    body: '#151922',
    light: '#2d3648',
    dark: '#0a0d14',
    sidepod: '#007be5',
    stripe: '#ff72b6',
    wing: '#11151d',
    wingAccent: '#ff72b6',
    noseTip: '#0090ff',
    helmet: '#0090ff',
    helmetStripe: '#ff72b6',
    tcam: '#ffd600',
    compound: '#ffd600',
    classic: false,
  },
  'aston-amr24': {
    body: '#006f62',
    light: '#0da18f',
    dark: '#003831',
    sidepod: '#004f46',
    stripe: '#cedc00',
    wing: '#0b211e',
    wingAccent: '#cedc00',
    noseTip: '#cedc00',
    helmet: '#1e6fff',
    helmetStripe: '#cedc00',
    tcam: '#ffd600',
    compound: '#ffd600',
    classic: false,
  },
  'mercedes-w15': {
    body: '#b4c2cf',
    light: '#e8f1fa',
    dark: '#526070',
    sidepod: '#181e28',
    stripe: '#00d2be',
    wing: '#12161f',
    wingAccent: '#00d2be',
    noseTip: '#dce6f0',
    helmet: '#a8ff00',
    helmetStripe: '#000000',
    tcam: '#00d2be',
    compound: '#ff2a3c',
    classic: false,
  },
  'mclaren-mp4-4': {
    body: '#eef2f7',
    light: '#ffffff',
    dark: '#9aa4b2',
    sidepod: '#e10600',
    stripe: '#e10600',
    wing: '#14171f',
    wingAccent: '#e10600',
    noseTip: '#e10600',
    helmet: '#ffd600',
    helmetStripe: '#009246',
    tcam: null,
    compound: '#e8eef5',
    classic: true,
  },
  'ferrari-sf24': {
    body: '#dc0000',
    light: '#ff4242',
    dark: '#750000',
    sidepod: '#a80000',
    stripe: '#ffd600',
    wing: '#14161c',
    wingAccent: '#ffd600',
    noseTip: '#dc0000',
    helmet: '#dc0000',
    helmetStripe: '#ffffff',
    tcam: '#10141d',
    compound: '#ff2a3c',
    classic: false,
  },
  'mclaren-mcl38': {
    body: '#ff8000',
    light: '#ffb048',
    dark: '#a84700',
    sidepod: '#1b202b',
    stripe: '#00b2ff',
    wing: '#141821',
    wingAccent: '#ff8000',
    noseTip: '#ff8000',
    helmet: '#b9ff00',
    helmetStripe: '#11151d',
    tcam: '#ffd600',
    compound: '#ff2a3c',
    classic: false,
  },
  'redbull-rb20': {
    body: '#1c2a63',
    light: '#344ca8',
    dark: '#0b1230',
    sidepod: '#131d47',
    stripe: '#ff1e42',
    wing: '#0d1220',
    wingAccent: '#ffd600',
    noseTip: '#ffd600',
    helmet: '#f5f7fa',
    helmetStripe: '#ff1e42',
    tcam: '#10141d',
    compound: '#ff2a3c',
    classic: false,
  },
};

function px(ctx, x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function drawPixelWheel(ctx, cx, cy, outerR, frame, compound, isClassic, rimAccent) {
  const r = Math.round(outerR);
  // Circle rasterization on integer pixel grid
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > r + 0.35) continue;

      const x = cx + dx;
      const y = cy + dy;

      // Tire outer rubber with subtle top-left studio light
      if (dist > r - 1.35) {
        const shade = dy < -2 && dx < 2 ? '#2c3442' : dy > 2 ? '#090b10' : '#151a24';
        px(ctx, x, y, 1, 1, shade);
      } else if (dist > r - 2.35) {
        // Pirelli compound ring (with 2-frame spinning gap)
        const ang = Math.atan2(dy, dx) + frame * 1.1;
        const gap = Math.abs(Math.sin(ang * 2)) < 0.28;
        px(ctx, x, y, 1, 1, gap ? '#12161f' : compound);
      } else if (dist > r - 3.35) {
        // Inner dark rubber sidewall
        px(ctx, x, y, 1, 1, '#10141c');
      } else if (dist <= 1.2) {
        // Center lock nut
        px(ctx, x, y, 1, 1, compound);
      } else {
        // Classic gold BBS spokes vs modern 18" aero wheel cover
        const ang = Math.atan2(dy, dx) + frame * 0.9;
        if (isClassic) {
          const spoke = Math.abs(Math.sin(ang * 4)) < 0.38;
          px(ctx, x, y, 1, 1, spoke ? (dy < 0 ? '#f0cf72' : '#9c7b28') : '#1c1810');
        } else {
          const fin = Math.abs(Math.sin(ang * 3)) < 0.25;
          const rimHighlight = dist > r - 4.1 && dy < -1 && dx < 1;
          if (rimHighlight) {
            px(ctx, x, y, 1, 1, rimAccent);
          } else {
            px(ctx, x, y, 1, 1, fin ? '#525f76' : '#1d2431');
          }
        }
      }
    }
  }
}

const spriteCache = new Map();

function getCarSprite(carId, paintId, wheelFrame, drsOpen, isError) {
  const key = `${carId}:${paintId}:${wheelFrame}:${drsOpen ? 1 : 0}:${isError ? 1 : 0}`;
  const cached = spriteCache.get(key);
  if (cached) return cached;

  const car = getCarById(carId);
  const paint = getPaintById(paintId || car.defaultPaint);
  const liv = LIVERIES[carId] || {
    body: paint.body,
    light: paint.accent,
    dark: paint.dark,
    sidepod: paint.dark,
    stripe: car.stripeColor || paint.accent,
    wing: '#141923',
    wingAccent: paint.accent,
    noseTip: paint.accent,
    helmet: '#ffffff',
    helmetStripe: paint.body,
    tcam: '#ffd600',
    compound: car.tireCompound || '#ff2a3c',
    classic: false,
  };

  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  const body = isError ? '#ff3b5c' : liv.body;
  const light = isError ? '#ffb0be' : liv.light;
  const dark = isError ? '#7a0a1e' : liv.dark;
  const sidepod = isError ? '#a6142e' : liv.sidepod;
  const stripe = isError ? '#ffffff' : liv.stripe;

  // 1. Carbon floor plank & rear diffuser
  px(ctx, 14, 24, 52, 2, '#0b0e14');
  px(ctx, 18, 25, 44, 1, '#1d2433'); // carbon twill highlight
  px(ctx, 10, 23, 6, 3, '#090c12'); // rear diffuser strakes
  px(ctx, 19, 25, 36, 1, liv.wingAccent); // floor edge pin-stripe

  // 2. Exposed steel suspension wishbones
  px(ctx, 56, 20, 10, 1, '#394356');
  px(ctx, 58, 22, 8, 1, '#262d3c');
  px(ctx, 22, 21, 8, 1, '#2c3445');

  // 3. Multi-element Rear Wing + Endplate + DRS Flap
  px(ctx, 5, 6, 10, 17, liv.wing); // endplate body
  px(ctx, 4, 7, 1, 15, '#090c12'); // outer rim
  px(ctx, 5, 6, 10, 1, '#3e4a61'); // top bevel highlight
  px(ctx, 6, 8, 8, 2, liv.wingAccent); // team endplate stripe
  // DRS upper flap (lifts open cleanly when nitro/DRS active!)
  if (drsOpen) {
    px(ctx, 7, 2, 9, 2, '#edf3ff');
    px(ctx, 6, 4, 2, 2, '#3d485c');
  } else {
    px(ctx, 6, 5, 9, 2, '#e2ebfa');
  }

  // 4. FIA Blinking Rear Rain Light (bright pixel LED)
  px(ctx, 5, 19, 2, 4, '#ff1e38');
  px(ctx, 5, 20, 1, 2, '#ffd0d8');

  // 5. Monocoque / Engine Cover / Shark Fin
  if (liv.classic) {
    // 1988 McLaren MP4/4 low wedge silhouette
    px(ctx, 15, 16, 24, 8, body);
    px(ctx, 15, 14, 18, 3, body);
    px(ctx, 24, 11, 13, 4, body);
    px(ctx, 24, 10, 12, 1, light); // glossy top edge
    // Classic red chevron across sidepod & engine cover
    px(ctx, 15, 14, 14, 10, '#e10600');
    px(ctx, 29, 16, 6, 8, '#e10600');
    px(ctx, 35, 19, 4, 5, '#e10600');
    // Flat low nose cone
    px(ctx, 39, 17, 26, 6, body);
    px(ctx, 41, 16, 14, 1, light);
    px(ctx, 54, 18, 16, 5, body);
    px(ctx, 64, 19, 11, 4, liv.noseTip);
  } else {
    // Modern 2024 ground-effect F1 silhouette
    // Rear engine cover & shark fin
    px(ctx, 15, 12, 18, 12, body);
    px(ctx, 15, 10, 14, 3, body);
    px(ctx, 26, 7, 13, 5, body); // airbox tower
    px(ctx, 27, 6, 11, 1, light); // top clearcoat highlight
    px(ctx, 29, 9, 4, 2, '#07090e'); // dark airbox intake recess

    // Cockpit tub & mid-chassis
    px(ctx, 37, 14, 18, 10, body);
    px(ctx, 39, 13, 12, 1, light);

    // Dropped aero nose cone
    px(ctx, 54, 16, 14, 7, body);
    px(ctx, 54, 15, 11, 1, light);
    px(ctx, 66, 18, 9, 5, body);
    px(ctx, 72, 19, 6, 4, liv.noseTip);
    px(ctx, 76, 21, 3, 2, '#141923'); // front tip carbon

    // Sculpted sidepod body + undercut shadow + radiator inlet
    px(ctx, 24, 17, 25, 7, sidepod);
    px(ctx, 25, 16, 22, 1, light); // shoulder crease specular
    px(ctx, 26, 22, 22, 2, dark); // deep ground-effect undercut
    px(ctx, 47, 17, 3, 5, '#07090f'); // radiator inlet slot

    // Team signature livery pin-stripe
    px(ctx, 16, 15, 22, 2, stripe);
    px(ctx, 38, 17, 18, 1, stripe);
    px(ctx, 56, 19, 14, 1, stripe);

    // Red Bull / Ferrari extra micro-details
    if (carId === 'redbull-rb20') {
      px(ctx, 29, 11, 6, 3, '#ffd600'); // yellow airbox accent
      px(ctx, 20, 14, 8, 2, '#ff1e42'); // bull crimson flash
    } else if (carId === 'ferrari-sf24') {
      px(ctx, 16, 12, 10, 1, '#ffffff');
      px(ctx, 28, 11, 4, 2, '#ffd600'); // yellow shield pixel
    } else if (carId === 'mercedes-w15') {
      px(ctx, 26, 11, 10, 1, '#ffffff'); // silver top spine
      px(ctx, 16, 19, 26, 1, '#00d2be'); // petronas bottom line
    } else if (carId === 'mclaren-mcl38') {
      px(ctx, 28, 10, 8, 2, '#1b202b'); // stealth carbon contrast
      px(ctx, 40, 15, 10, 1, '#00b2ff'); // google blue micro-accent
    }
  }

  // 6. Cockpit opening, Driver Helmet, Visor & Titanium Halo
  px(ctx, 37, 12, 11, 3, '#090c12'); // dark cockpit interior
  // Helmet
  px(ctx, 39, 9, 6, 5, liv.helmet);
  px(ctx, 40, 8, 4, 1, liv.helmet);
  px(ctx, 40, 9, 4, 1, '#ffffff'); // helmet gloss pixel
  px(ctx, 39, 12, 5, 1, liv.helmetStripe);
  px(ctx, 43, 10, 3, 2, '#0c233a'); // dark iridium visor
  px(ctx, 44, 10, 1, 1, '#7cebff'); // visor glint

  if (!liv.classic) {
    // Titanium Halo safety hoop
    px(ctx, 35, 10, 2, 4, '#242c3b');
    px(ctx, 37, 7, 11, 2, '#242c3b');
    px(ctx, 38, 7, 9, 1, '#586782'); // top titanium specular
    px(ctx, 47, 8, 2, 6, '#242c3b');
    // FIA T-Cam pod on airbox
    if (liv.tcam) {
      px(ctx, 30, 4, 5, 2, liv.tcam);
      px(ctx, 32, 6, 1, 1, '#10141d');
    }
  }

  // 7. Multi-Element Front Wing
  px(ctx, 70, 21, 13, 4, liv.wing);
  px(ctx, 72, 19, 8, 2, '#2b3446'); // upper aero flap
  px(ctx, 73, 24, 9, 1, liv.wingAccent); // front wing accent edge
  px(ctx, 82, 20, 2, 5, liv.wingAccent); // endplate tip

  // 8. Front & Rear Pixel-Art Pirelli Slick Tires
  drawPixelWheel(ctx, 18, 23, 6.2, wheelFrame, liv.compound, liv.classic, liv.wingAccent);
  drawPixelWheel(ctx, 68, 23, 5.7, wheelFrame, liv.compound, liv.classic, liv.wingAccent);

  spriteCache.set(key, c);
  return c;
}

export function drawCar(
  ctx,
  {
    x = 0,
    y = 0,
    scale = 1,
    carId = 'redbull-rb20',
    paintId = null,
    wheelSpin = 0,
    nitro = false,
    errorFlash = 0,
    bob = 0,
    showHeadlights = true,
    time = 0,
  }
) {
  const wheelFrame = Math.floor(wheelSpin * 1.4) & 3;
  const sprite = getCarSprite(carId, paintId, wheelFrame, Boolean(nitro), false);

  // Crisp integer pixel scaling so every single pixel stays razor-sharp
  const pxScale = Math.max(1, Math.round(scale * 1.85));
  const dw = W * pxScale;
  const dh = H * pxScale;
  const dx = Math.round(x - dw * 0.5);
  const dy = Math.round(y - dh * 0.68);

  ctx.save();
  ctx.imageSmoothingEnabled = false;

  // Soft pixel ground shadow
  ctx.fillStyle = 'rgba(0,0,0,0.48)';
  ctx.fillRect(dx + 6 * pxScale, dy + 28 * pxScale, 74 * pxScale, 4 * pxScale);

  // Subtle wet-asphalt reflection bar beneath car
  const car = getCarById(carId);
  ctx.fillStyle = nitro ? car.nitroColor : 'rgba(255,255,255,0.08)';
  ctx.globalAlpha = nitro ? 0.34 : 0.18;
  ctx.fillRect(dx + 12 * pxScale, dy + 30 * pxScale, 60 * pxScale, 2 * pxScale);
  ctx.globalAlpha = 1;

  // Clean subtle rear spark indicator ONLY on nitro boost (no rapid blinking during normal race)
  if (nitro) {
    for (let i = 0; i < 4; i++) {
      const sx = dx + (16 - i * 6) * pxScale;
      const sy = dy + (25 + (i % 2)) * pxScale;
      ctx.fillStyle = i % 2 === 0 ? '#ffe066' : '#ff9f1c';
      ctx.fillRect(sx, sy, 4 * pxScale, pxScale);
    }
  }

  // Pixel plasma nitro exhaust flame
  if (nitro) {
    const len = 8 + (Math.floor(time * 18) % 3) * 2;
    ctx.fillStyle = car.nitroColor;
    ctx.fillRect(dx - len * pxScale, dy + 18 * pxScale, (len + 6) * pxScale, 4 * pxScale);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(dx - Math.floor(len * 0.45) * pxScale, dy + 19 * pxScale, Math.floor(len * 0.45 + 5) * pxScale, 2 * pxScale);
  }

  // Blit cached pixel-art F1 sprite with ZERO blur & ZERO blinking
  ctx.drawImage(sprite, dx, dy, dw, dh);

  // Subtle small rear warning pixel when typo needs Backspace (does NOT flash whole car!)
  if (errorFlash > 0.25) {
    ctx.fillStyle = '#ff4757';
    ctx.fillRect(dx + 2 * pxScale, dy + 18 * pxScale, 4 * pxScale, 5 * pxScale);
  }

  ctx.restore();
}
