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

      // Tire outer rubber with subtle top-left studio light & bottom contact shadow
      if (dist > r - 1.35) {
        const shade = dy < -2 && dx < 2 ? '#343e4f' : dy > 2 ? '#080a0f' : '#151a24';
        px(ctx, x, y, 1, 1, shade);
      } else if (dist > r - 2.35) {
        // Pirelli compound ring (with rotating sidewall lettering gaps)
        const ang = Math.atan2(dy, dx) + frame * 1.1;
        const gap = Math.abs(Math.sin(ang * 2)) < 0.28;
        px(ctx, x, y, 1, 1, gap ? '#12161f' : compound);
      } else if (dist > r - 3.25) {
        // Inner dark rubber sidewall / rim flange
        const flange = dy < -1 && dx < 1 ? '#2a3242' : '#0f131b';
        px(ctx, x, y, 1, 1, flange);
      } else if (dist <= 1.15) {
        // Center lock nut with bright top-left specular dot
        px(ctx, x, y, 1, 1, dx <= 0 && dy <= 0 ? '#eef4ff' : compound);
      } else if (dist <= 1.95) {
        // Recessed wheel hub collar shadow
        px(ctx, x, y, 1, 1, isClassic ? '#3b2e10' : '#111620');
      } else {
        // Classic gold BBS spokes vs modern 18" aero wheel cover with rim highlight depth
        const ang = Math.atan2(dy, dx) + frame * 0.9;
        if (isClassic) {
          const outerLip = dist > r - 3.95;
          const spoke = Math.abs(Math.sin(ang * 4)) < 0.38;
          if (outerLip) {
            px(ctx, x, y, 1, 1, dy < 0 ? '#f7dc84' : '#9c7822');
          } else {
            px(ctx, x, y, 1, 1, spoke ? (dy < 0 ? '#f0cf72' : '#b89128') : '#241c0d');
          }
        } else {
          const fin = Math.abs(Math.sin(ang * 3)) < 0.25;
          const rimOuter = dist > r - 3.95;
          const topLeft = dy < -0.5 && dx < 1;
          const bottomRight = dy > 0.8 && dx > -0.5;
          if (rimOuter && topLeft) {
            px(ctx, x, y, 1, 1, rimAccent);
          } else if (rimOuter && bottomRight) {
            px(ctx, x, y, 1, 1, '#0d1119');
          } else if (fin) {
            px(ctx, x, y, 1, 1, topLeft ? '#7b8aa6' : '#4a566b');
          } else {
            px(ctx, x, y, 1, 1, topLeft ? '#293244' : '#181e29');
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

  // 1. Carbon floor plank, floor-edge aero flicks & rear diffuser vertical strakes
  px(ctx, 14, 24, 52, 2, '#0b0e14');
  px(ctx, 18, 25, 44, 1, '#1d2433'); // carbon twill highlight
  // Subtle floor-edge aero slot flicks (modern ground-effect cars)
  if (!liv.classic) {
    px(ctx, 29, 24, 1, 1, '#364156');
    px(ctx, 37, 24, 1, 1, '#364156');
    px(ctx, 45, 24, 1, 1, '#364156');
    px(ctx, 53, 24, 2, 1, '#2b3446');
  }
  px(ctx, 19, 25, 36, 1, liv.wingAccent); // floor edge pin-stripe

  // Rear diffuser tunnel + vertical aero strakes
  px(ctx, 8, 23, 8, 3, '#07090e');
  px(ctx, 9, 22, 6, 1, '#1b2230'); // upper diffuser lip
  px(ctx, 9, 23, 1, 3, '#3c485e'); // vertical strake 1
  px(ctx, 11, 23, 1, 3, '#333e52'); // vertical strake 2
  px(ctx, 13, 23, 1, 3, '#283142'); // vertical strake 3

  // 2. Exposed steel suspension wishbones & pushrod/pullrod links
  px(ctx, 56, 19, 10, 1, '#4f5d75'); // front upper wishbone highlight
  px(ctx, 58, 20, 8, 1, '#262e3d'); // front upper shadow
  px(ctx, 58, 22, 8, 1, '#2d3546'); // front lower wishbone
  px(ctx, 60, 21, 1, 1, '#3d485d'); // pushrod diagonal step
  px(ctx, 62, 20, 1, 1, '#46536b');
  px(ctx, 21, 20, 7, 1, '#3c475c'); // rear upper link
  px(ctx, 22, 22, 7, 1, '#232a38'); // rear lower link

  // 3. Exhaust tip opening & rear crash structure
  px(ctx, 11, 19, 4, 3, '#171c26'); // exhaust shroud
  px(ctx, 10, 19, 2, 3, '#6b7a94'); // titanium lip
  px(ctx, 10, 20, 1, 1, '#050608'); // dark exhaust bore
  px(ctx, 12, 20, 1, 1, '#0d1017'); // inner soot ring

  // 4. Multi-element Rear Wing + Swan-neck Pylon + Endplate + DRS Flap
  px(ctx, 12, 10, 3, 5, '#19202c'); // rear wing swan-neck pylon
  px(ctx, 13, 10, 1, 4, '#39445a'); // pylon highlight
  px(ctx, 5, 6, 10, 17, liv.wing); // endplate body
  px(ctx, 4, 7, 1, 15, '#090c12'); // outer rim shadow
  px(ctx, 5, 6, 10, 1, '#4d5c78'); // top bevel highlight
  px(ctx, 6, 8, 8, 2, liv.wingAccent); // team endplate stripe
  px(ctx, 6, 17, 6, 1, '#2c3547'); // lower beam wing element
  px(ctx, 7, 12, 5, 1, '#0a0d14'); // endplate aero slot cutout
  // Ferrari Italian flag tri-color micro-pixels on rear wing endplate
  if (carId === 'ferrari-sf24') {
    px(ctx, 7, 14, 2, 2, '#009246');
    px(ctx, 9, 14, 2, 2, '#ffffff');
    px(ctx, 11, 14, 2, 2, '#ce2b37');
  } else if (carId === 'alpine-a524') {
    // BWT pink lower endplate accent
    px(ctx, 6, 14, 7, 2, '#ff72b6');
  } else if (carId === 'mclaren-mcl38') {
    // Papaya + stealth carbon rear wing slash
    px(ctx, 6, 14, 6, 1, '#00b2ff');
  }
  // DRS actuator pod
  px(ctx, 11, 4, 2, 2, '#1f2634');
  // DRS upper flap (lifts open cleanly when nitro/DRS active!)
  if (drsOpen) {
    px(ctx, 7, 2, 9, 2, '#edf3ff');
    px(ctx, 8, 1, 7, 1, '#9fb0cc'); // upper Gurney lip
    px(ctx, 6, 4, 2, 2, '#3d485c');
  } else {
    px(ctx, 6, 5, 9, 2, '#e2ebfa');
    px(ctx, 6, 4, 2, 1, '#8fa0bd'); // trailing edge Gurney flap
  }

  // 5. FIA Rear Rain Light (bright crisp pixel LED)
  px(ctx, 4, 19, 3, 4, '#24070b'); // dark housing
  px(ctx, 5, 19, 2, 4, '#ff1e38');
  px(ctx, 5, 20, 1, 2, '#ffd0d8');

  // 6. Monocoque / Engine Cover / Shark Fin / Sidepod Louvres / Mirror Pod / Nose Cameras
  if (liv.classic) {
    // 1988 McLaren MP4/4 classic low open-cockpit wedge silhouette
    px(ctx, 15, 16, 24, 8, body);
    px(ctx, 15, 14, 18, 3, body);
    px(ctx, 24, 11, 13, 4, body);
    px(ctx, 24, 10, 12, 1, light); // glossy top edge
    px(ctx, 15, 13, 10, 1, '#d8dee8'); // classic fin edge highlight
    // Classic red chevron across sidepod & engine cover
    px(ctx, 15, 14, 14, 10, '#e10600');
    px(ctx, 29, 16, 6, 8, '#e10600');
    px(ctx, 35, 19, 4, 5, '#e10600');
    px(ctx, 28, 15, 1, 9, '#ff4d47'); // sharp chevron edge highlight
    // Classic intake snorkel recess behind roll hoop
    px(ctx, 28, 11, 4, 2, '#0a0d14');
    // Subtle turbo sidepod cooling gills
    px(ctx, 22, 19, 1, 3, '#7a0500');
    px(ctx, 24, 19, 1, 3, '#7a0500');
    px(ctx, 26, 19, 1, 3, '#7a0500');
    // Flat low wedge nose cone
    px(ctx, 39, 17, 26, 6, body);
    px(ctx, 41, 16, 14, 1, light);
    px(ctx, 54, 18, 16, 5, body);
    px(ctx, 64, 19, 11, 4, liv.noseTip);
    px(ctx, 73, 21, 3, 2, '#141923'); // front nose tip
    // Classic number/sponsor micro-block accent
    px(ctx, 44, 19, 5, 2, '#1b2029');
    px(ctx, 45, 19, 1, 2, '#ffffff');
    px(ctx, 47, 19, 2, 1, '#ffffff');
    // Classic rectangular wing mirror pod + stalk
    px(ctx, 47, 15, 1, 2, '#1a202c');
    px(ctx, 47, 13, 3, 2, '#e10600');
    px(ctx, 48, 13, 1, 1, '#ffffff');
    // Tiny vintage nose camera pod
    px(ctx, 58, 16, 2, 1, '#1a1f28');
    // Silver open-cockpit roll hoop
    px(ctx, 34, 9, 2, 4, '#b8c4d6');
    px(ctx, 35, 8, 2, 2, '#eef4ff');
  } else {
    // Modern 2024 ground-effect F1 silhouette
    // Rear engine cover & shark fin
    px(ctx, 15, 12, 18, 12, body);
    px(ctx, 15, 10, 14, 3, body);
    px(ctx, 15, 9, 13, 1, light); // crisp shark fin top edge highlight
    px(ctx, 15, 10, 2, 4, light); // shark fin rear bevel
    // Sculpted airbox tower + dark intake recess + divider
    px(ctx, 26, 7, 13, 5, body);
    px(ctx, 27, 6, 11, 1, light); // top clearcoat highlight
    px(ctx, 29, 8, 5, 3, '#06080d'); // deep airbox intake recess
    px(ctx, 31, 8, 1, 3, '#2d374a'); // central airbox divider
    px(ctx, 28, 9, 1, 2, '#1f2636'); // side ear recess

    // Cockpit tub & mid-chassis
    px(ctx, 37, 14, 18, 10, body);
    px(ctx, 39, 13, 12, 1, light);

    // Dropped aero nose cone
    px(ctx, 54, 16, 14, 7, body);
    px(ctx, 54, 15, 11, 1, light);
    px(ctx, 66, 18, 9, 5, body);
    px(ctx, 72, 19, 6, 4, liv.noseTip);
    px(ctx, 76, 21, 3, 2, '#141923'); // front tip carbon
    // Nose aero camera pods (twin subtle sensor bumps)
    px(ctx, 57, 14, 2, 2, '#181e29');
    px(ctx, 58, 14, 1, 1, '#586985'); // camera lens glint
    px(ctx, 64, 16, 2, 2, '#181e29');
    px(ctx, 65, 16, 1, 1, '#586985');

    // Sculpted sidepod body + undercut shadow + radiator inlet
    px(ctx, 24, 17, 25, 7, sidepod);
    px(ctx, 25, 16, 22, 1, light); // shoulder crease specular
    px(ctx, 26, 22, 22, 2, dark); // deep ground-effect undercut
    px(ctx, 47, 17, 3, 5, '#06080e'); // shark-mouth radiator inlet
    px(ctx, 46, 16, 4, 1, light); // overhanging inlet lip highlight

    // Sidepod cooling gills / louvres along upper shoulder
    px(ctx, 28, 16, 1, 2, '#0b0f17');
    px(ctx, 31, 16, 1, 2, '#0b0f17');
    px(ctx, 34, 16, 1, 2, '#0b0f17');
    px(ctx, 37, 16, 1, 2, '#0b0f17');
    px(ctx, 40, 16, 1, 2, '#0b0f17');
    px(ctx, 29, 17, 1, 1, light); // gill lip micro-highlight
    px(ctx, 32, 17, 1, 1, light);
    px(ctx, 35, 17, 1, 1, light);
    px(ctx, 38, 17, 1, 1, light);

    // Aerodynamic wing mirror pod + stalk
    px(ctx, 47, 14, 1, 2, '#222a38'); // stalk
    px(ctx, 48, 13, 3, 2, body); // mirror pod housing
    px(ctx, 48, 13, 2, 1, light); // pod top highlight
    px(ctx, 50, 14, 1, 1, '#9cd8ff'); // reflective glass glint

    // Team signature livery pin-stripe
    px(ctx, 16, 15, 22, 2, stripe);
    px(ctx, 38, 17, 18, 1, stripe);
    px(ctx, 56, 19, 14, 1, stripe);

    // Per-team authentic livery micro-accents
    if (carId === 'redbull-rb20') {
      px(ctx, 29, 11, 6, 3, '#ffd600'); // yellow airbox accent
      px(ctx, 20, 14, 8, 2, '#ff1e42'); // bull crimson flash
      px(ctx, 70, 19, 4, 2, '#ffd600'); // yellow nose band
      px(ctx, 71, 21, 3, 1, '#ff1e42'); // red nose accent
    } else if (carId === 'ferrari-sf24') {
      px(ctx, 16, 12, 10, 1, '#ffffff'); // white dorsal line
      px(ctx, 28, 11, 4, 2, '#ffd600'); // yellow Scuderia shield pixel
      px(ctx, 54, 18, 3, 2, '#ffd600'); // yellow nose stripe accent
      px(ctx, 43, 15, 3, 1, '#ffffff'); // white cockpit trim
    } else if (carId === 'mercedes-w15') {
      px(ctx, 26, 11, 10, 1, '#eef5fc'); // silver top spine
      px(ctx, 16, 19, 26, 1, '#00d2be'); // Petronas teal bottom line
      px(ctx, 27, 8, 2, 1, '#d91e2b'); // subtle INEOS red airbox ear
    } else if (carId === 'mclaren-mcl38') {
      px(ctx, 28, 10, 8, 2, '#1b202b'); // stealth carbon contrast
      px(ctx, 40, 15, 10, 1, '#00b2ff'); // Google blue micro-accent
      px(ctx, 62, 18, 5, 1, '#00b2ff'); // front nose blue accent
      px(ctx, 18, 12, 6, 1, '#1b202b'); // rear fin carbon slash
    } else if (carId === 'alpine-a524') {
      px(ctx, 26, 17, 18, 1, '#ff72b6'); // BWT pink sidepod crease
      px(ctx, 30, 12, 5, 1, '#ff72b6'); // pink airbox highlight
      px(ctx, 71, 20, 4, 1, '#ff72b6'); // pink nose flash
    } else if (carId === 'aston-amr24') {
      px(ctx, 16, 14, 12, 1, '#cedc00'); // lime shark fin trace
      px(ctx, 26, 19, 20, 1, '#0da18f'); // metallic green contour
      px(ctx, 56, 18, 10, 1, '#cedc00'); // lime nose aero stripe
    } else if (carId === 'williams-fw46') {
      px(ctx, 28, 7, 5, 1, '#d48a46'); // subtle copper airbox cap accent
      px(ctx, 28, 11, 5, 2, '#00c8ff'); // cyan intake trim
      px(ctx, 17, 18, 12, 1, '#3b8bff'); // blue sidepod bevel
    }
  }

  // 7. Cockpit opening, Driver Helmet, Visor & Titanium Halo
  px(ctx, 37, 12, 11, 3, '#090c12'); // dark cockpit interior
  // Padded headrest collar
  px(ctx, 36, 11, 2, 2, liv.wingAccent);
  // Helmet
  px(ctx, 39, 9, 6, 5, liv.helmet);
  px(ctx, 40, 8, 4, 1, liv.helmet);
  px(ctx, 40, 9, 4, 1, '#ffffff'); // helmet gloss pixel
  px(ctx, 39, 12, 5, 1, liv.helmetStripe);
  if (liv.classic) {
    // Classic Senna yellow/green/blue stripe detail
    px(ctx, 39, 11, 5, 1, '#0056b3');
  }
  px(ctx, 43, 10, 3, 2, '#0c233a'); // dark iridium visor
  px(ctx, 44, 10, 1, 1, '#7cebff'); // visor glint
  px(ctx, 45, 11, 1, 1, '#2f7ea6'); // secondary glint

  if (!liv.classic) {
    // Titanium Halo safety hoop
    px(ctx, 35, 10, 2, 4, '#242c3b');
    px(ctx, 37, 7, 11, 2, '#242c3b');
    px(ctx, 38, 7, 9, 1, '#6e809e'); // top titanium specular
    px(ctx, 47, 8, 2, 6, '#242c3b');
    // FIA T-Cam pod on airbox
    if (liv.tcam) {
      px(ctx, 30, 4, 5, 2, liv.tcam);
      px(ctx, 31, 4, 1, 1, '#0a0d14'); // left T-cam lens
      px(ctx, 33, 4, 1, 1, '#0a0d14'); // right T-cam lens
      px(ctx, 32, 6, 1, 1, '#10141d');
    }
  }

  // 8. Multi-Element Front Wing + Endplate Details
  px(ctx, 70, 21, 13, 4, liv.wing);
  px(ctx, 70, 24, 12, 1, '#090c12'); // carbon underside shadow
  px(ctx, 71, 20, 9, 1, '#39455b'); // upper cascade aero flap
  px(ctx, 72, 19, 7, 1, '#52627e'); // flap leading highlight
  px(ctx, 75, 21, 1, 2, '#232b3a'); // flap adjuster bracket
  px(ctx, 73, 24, 9, 1, liv.wingAccent); // front wing accent edge
  px(ctx, 81, 19, 1, 5, '#2b3446'); // endplate inner wall
  px(ctx, 82, 20, 2, 5, liv.wingAccent); // endplate tip
  px(ctx, 82, 19, 2, 1, '#edf3ff'); // top diveplane glint

  // 9. Front & Rear Pixel-Art Pirelli Slick Tires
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
