import { getCarById, getPaintById } from '../data/cars.js';

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function shadeHex(hex, factor) {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  const r = Math.max(0, Math.min(255, Math.round(((n >> 16) & 255) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(((n >> 8) & 255) * factor)));
  const b = Math.max(0, Math.min(255, Math.round((n & 255) * factor)));
  return `rgb(${r},${g},${b})`;
}

/**
 * Realistic Pirelli-style Formula 1 slick tire with color-coded compound ring,
 * satin rubber PBR sidewall, aero wheel cover / BBS spokes, and center lock nut.
 */
function drawF1Wheel(ctx, cx, cy, r, spin, compoundColor = '#FF2A3C', rimAccent = '#FFFFFF', isClassic = false) {
  ctx.save();
  ctx.translate(cx, cy);

  // Soft contact occlusion
  const ao = ctx.createRadialGradient(0, 0, r * 0.78, 0, 0, r * 1.24);
  ao.addColorStop(0, 'rgba(0,0,0,0.85)');
  ao.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = ao;
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.24, 0, Math.PI * 2);
  ctx.fill();

  // Matte-satin slick rubber tire
  const tireGrad = ctx.createRadialGradient(-r * 0.22, -r * 0.35, r * 0.25, 0, 0, r);
  tireGrad.addColorStop(0, '#323A48');
  tireGrad.addColorStop(0.58, '#141820');
  tireGrad.addColorStop(1, '#080A0F');
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = tireGrad;
  ctx.fill();

  // Compound stripe ring (Soft Red / Medium Yellow / Hard White)
  ctx.save();
  ctx.rotate(spin * 0.8);
  ctx.strokeStyle = compoundColor;
  ctx.lineWidth = Math.max(1.5, r * 0.11);
  ctx.setLineDash([r * 0.9, r * 0.28]);
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.82, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  const rimR = isClassic ? r * 0.56 : r * 0.64;

  // Modern 18-inch aero wheel cover OR classic multi-spoke gold/silver BBS rim
  const coverGrad = ctx.createRadialGradient(-rimR * 0.25, -rimR * 0.28, rimR * 0.1, 0, 0, rimR);
  if (isClassic) {
    coverGrad.addColorStop(0, '#E8C56E');
    coverGrad.addColorStop(0.55, '#8F7128');
    coverGrad.addColorStop(1, '#2B220B');
  } else {
    coverGrad.addColorStop(0, '#3A4352');
    coverGrad.addColorStop(0.5, '#171C26');
    coverGrad.addColorStop(1, '#0A0D13');
  }
  ctx.beginPath();
  ctx.arc(0, 0, rimR, 0, Math.PI * 2);
  ctx.fillStyle = coverGrad;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.stroke();

  // Spinning wheel fin/spoke details
  ctx.save();
  ctx.rotate(spin);
  const count = isClassic ? 8 : 6;
  ctx.strokeStyle = isClassic ? '#F5D98E' : 'rgba(215,228,245,0.5)';
  ctx.lineWidth = isClassic ? 1.3 : 1.1;
  for (let i = 0; i < count; i++) {
    const a = (i * Math.PI * 2) / count;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * rimR * 0.28, Math.sin(a) * rimR * 0.28);
    ctx.lineTo(Math.cos(a) * rimR * 0.9, Math.sin(a) * rimR * 0.9);
    ctx.stroke();
  }

  // Modern LED wheel rim accent stripe
  if (!isClassic) {
    ctx.strokeStyle = rimAccent;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, rimR * 0.88, -0.5, 0.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, rimR * 0.88, Math.PI - 0.5, Math.PI + 0.5);
    ctx.stroke();
  }
  ctx.restore();

  // Center-lock wheel nut
  const nutGrad = ctx.createRadialGradient(-1, -1, 0.5, 0, 0, r * 0.17);
  nutGrad.addColorStop(0, '#FFFFFF');
  nutGrad.addColorStop(0.5, compoundColor);
  nutGrad.addColorStop(1, '#11151E');
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.17, 0, Math.PI * 2);
  ctx.fillStyle = nutGrad;
  ctx.fill();

  // Top studio specular highlight arc
  ctx.beginPath();
  ctx.arc(0, 0, rimR + 0.8, Math.PI * 1.12, Math.PI * 1.62);
  ctx.strokeStyle = 'rgba(255,255,255,0.42)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.restore();
}

/**
 * Draw authentic side-profile Formula 1 monocoque + engine cover + shark fin + nose cone.
 */
function drawF1ChassisPath(ctx, isClassic) {
  ctx.beginPath();
  if (isClassic) {
    // 1988 McLaren MP4/4 ultra-low classic wedge profile
    ctx.moveTo(-66, 9);
    ctx.lineTo(-64, -5);
    ctx.lineTo(-42, -9);
    ctx.quadraticCurveTo(-24, -18, -10, -19); // low roll hoop
    ctx.lineTo(10, -8); // cockpit opening
    ctx.lineTo(42, -1); // long flat low nose
    ctx.lineTo(68, 5);
    ctx.lineTo(68, 10);
    ctx.lineTo(-66, 10);
  } else {
    // Modern 2024 ground-effect F1 profile with airbox, shark fin & dropped nose
    ctx.moveTo(-68, 9);
    ctx.lineTo(-64, -2);
    ctx.lineTo(-52, -14); // engine cover / shark fin edge
    ctx.lineTo(-32, -18);
    ctx.quadraticCurveTo(-18, -22, -10, -21); // airbox intake top
    ctx.lineTo(-6, -12); // cockpit rear headrest
    ctx.lineTo(11, -11); // cockpit front bulkhead
    ctx.lineTo(28, -6); // monocoque slope
    ctx.quadraticCurveTo(50, -1, 70, 5); // sleek low nose cone
    ctx.lineTo(70, 10);
    ctx.lineTo(-68, 10);
  }
  ctx.closePath();
}

let _carbonPattern = null;
function getCarbonPattern(ctx) {
  if (_carbonPattern) return _carbonPattern;
  const c = document.createElement('canvas');
  c.width = 8;
  c.height = 8;
  const t = c.getContext('2d');
  t.fillStyle = '#121620';
  t.fillRect(0, 0, 8, 8);
  t.fillStyle = '#1d2433';
  t.fillRect(0, 0, 4, 4);
  t.fillRect(4, 4, 4, 4);
  t.fillStyle = 'rgba(255,255,255,0.06)';
  t.fillRect(0, 0, 2, 2);
  t.fillRect(4, 4, 2, 2);
  _carbonPattern = ctx.createPattern(c, 'repeat');
  return _carbonPattern;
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
  const car = getCarById(carId);
  const paint = getPaintById(paintId || car.defaultPaint);
  const isClassic = car.shape === 'f1-classic';
  const isError = errorFlash > 0.15;

  const baseMid = isError ? '#FF3B5C' : paint.body;
  const baseDark = isError ? '#7D0B1F' : paint.dark;
  const baseLight = isError ? '#FFB2C0' : paint.accent;
  const stripe = isError ? '#FFFFFF' : car.stripeColor || paint.accent;

  ctx.save();
  ctx.translate(x, y + bob);
  ctx.scale(scale, scale);

  // 1. Soft ambient occlusion ground shadow + plank shadow + subtle wet-asphalt reflection
  const reflGrad = ctx.createLinearGradient(0, 14, 0, 32);
  reflGrad.addColorStop(0, paint.glow);
  reflGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save();
  ctx.globalAlpha = 0.24;
  ctx.fillStyle = reflGrad;
  ctx.beginPath();
  ctx.ellipse(0, 21, 64, 9, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const softShadow = ctx.createRadialGradient(0, 19, 12, 0, 19, 80);
  softShadow.addColorStop(0, 'rgba(0,0,0,0.72)');
  softShadow.addColorStop(0.55, 'rgba(0,0,0,0.28)');
  softShadow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = softShadow;
  ctx.beginPath();
  ctx.ellipse(2, 19, 80, 11, 0, 0, Math.PI * 2);
  ctx.fill();

  // Floor plank tight contact shadow
  ctx.fillStyle = 'rgba(0,0,0,0.78)';
  ctx.beginPath();
  ctx.ellipse(0, 14.5, 62, 4.2, 0, 0, Math.PI * 2);
  ctx.fill();

  // 2. Underfloor sparks (real F1 titanium skid-block sparks at high speed or nitro!)
  if (nitro || (showHeadlights && Math.sin(time * 31 + x) > 0.86)) {
    ctx.save();
    ctx.strokeStyle = nitro ? '#FFE066' : 'rgba(255,190,65,0.85)';
    ctx.lineWidth = 1.4;
    const sparkCount = nitro ? 9 : 3;
    for (let i = 0; i < sparkCount; i++) {
      const sx = -20 - Math.random() * 48;
      const sy = 13 + (Math.random() - 0.5) * 3;
      const len = 8 + Math.random() * (nitro ? 26 : 12);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx - len, sy - Math.random() * 4);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 3. ERS / DRS plasma boost exhaust plume
  if (nitro) {
    const flicker = 0.84 + Math.sin(time * 48) * 0.16;
    const len = 68 * flicker;
    const flameGrad = ctx.createLinearGradient(-64, 5, -64 - len, 5);
    flameGrad.addColorStop(0, '#FFFFFF');
    flameGrad.addColorStop(0.24, car.nitroColor);
    flameGrad.addColorStop(0.7, 'rgba(255,110,20,0.62)');
    flameGrad.addColorStop(1, 'rgba(255,110,20,0)');
    ctx.fillStyle = flameGrad;
    ctx.beginPath();
    ctx.moveTo(-64, 1);
    ctx.quadraticCurveTo(-64 - len * 0.45, -1, -64 - len, 5);
    ctx.quadraticCurveTo(-64 - len * 0.45, 11, -64, 9);
    ctx.closePath();
    ctx.fill();
  }

  // 4. Subtle forward track beam (clean ambient speed cone)
  if (showHeadlights) {
    const beam = ctx.createLinearGradient(68, 4, 185, 4);
    beam.addColorStop(0, 'rgba(220,242,255,0.22)');
    beam.addColorStop(1, 'rgba(220,242,255,0)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(68, 2);
    ctx.lineTo(185, -16);
    ctx.lineTo(185, 18);
    ctx.lineTo(68, 10);
    ctx.closePath();
    ctx.fill();
  }

  // 5. Rear carbon fiber floor & diffuser edge (woven PBR carbon twill)
  const carbon = getCarbonPattern(ctx);
  ctx.fillStyle = carbon || '#0D1017';
  ctx.fillRect(-52, 9, 92, 4.8);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(-52, 9, 92, 1);
  ctx.fillStyle = stripe;
  ctx.globalAlpha = 0.72;
  ctx.fillRect(-46, 12.2, 76, 1.3);
  ctx.globalAlpha = 1;

  // 6. Exposed carbon suspension wishbones (visible open-wheel detail)
  ctx.strokeStyle = '#2B3445';
  ctx.lineWidth = 2;
  ctx.beginPath();
  // Front wishbones
  ctx.moveTo(32, 3);
  ctx.lineTo(48, 8);
  ctx.moveTo(34, 8);
  ctx.lineTo(48, 11);
  // Rear wishbones
  ctx.moveTo(-30, 5);
  ctx.lineTo(-46, 9);
  ctx.stroke();

  // 7. Rear Wing Assembly (DRS flap opens slightly during Nitro boost!)
  const wingX = -70;
  const wingTopY = isClassic ? -22 : -25;
  // Carbon endplate
  const plateGrad = ctx.createLinearGradient(wingX, wingTopY, wingX + 20, 4);
  plateGrad.addColorStop(0, '#2E384B');
  plateGrad.addColorStop(0.5, baseDark);
  plateGrad.addColorStop(1, '#0B0F18');
  ctx.fillStyle = plateGrad;
  drawRoundedRect(ctx, wingX - 3, wingTopY, 17, isClassic ? 28 : 30, 2.5);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 0.8;
  ctx.stroke();

  // Team accent stripe on rear wing endplate
  ctx.fillStyle = stripe;
  ctx.fillRect(wingX - 1, wingTopY + 3, 13, 3);

  // DRS upper flap visual open animation when boosting
  ctx.save();
  ctx.translate(wingX + 6, wingTopY + 4);
  ctx.rotate(nitro ? -0.45 : -0.08);
  ctx.fillStyle = '#EBF2FF';
  ctx.fillRect(-8, -2, 16, 3.2);
  ctx.restore();

  // Rear FIA blinking rain light LED (fast glow disc, zero shadowBlur cost)
  const blinkOn = Math.sin(time * 18) > -0.2;
  if (blinkOn) {
    ctx.fillStyle = 'rgba(255,30,56,0.34)';
    ctx.beginPath();
    ctx.arc(-67.5, 5, 7, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = blinkOn ? '#FF1E38' : '#550912';
  ctx.fillRect(-69, 2, 3.5, 6);

  // 8. MAIN F1 MONOCOQUE — PBR Metallic Clearcoat Paint
  ctx.save();
  drawF1ChassisPath(ctx, isClassic);

  const metalGrad = ctx.createLinearGradient(0, -24, 0, 12);
  metalGrad.addColorStop(0, baseLight);
  metalGrad.addColorStop(0.18, baseMid);
  metalGrad.addColorStop(0.46, baseMid);
  metalGrad.addColorStop(0.68, baseDark);
  metalGrad.addColorStop(0.88, shadeHex(paint.body, 0.34));
  metalGrad.addColorStop(1, '#090C12');
  ctx.fillStyle = metalGrad;
  ctx.fill();

  ctx.clip();

  // Clearcoat overhead studio highlight + animated passing-lamp reflection sweep
  const sheen = ctx.createLinearGradient(-56, -24, 58, 4);
  sheen.addColorStop(0, 'rgba(255,255,255,0)');
  sheen.addColorStop(0.32, 'rgba(255,255,255,0.38)');
  sheen.addColorStop(0.5, 'rgba(255,255,255,0.06)');
  sheen.addColorStop(0.76, 'rgba(255,255,255,0.26)');
  sheen.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(-72, -26, 146, 22);

  // Dynamic environment specular sweep gliding across clearcoat
  const sweepX = ((time * 95 + x * 0.4) % 240) - 120;
  const envSweep = ctx.createLinearGradient(sweepX - 24, -24, sweepX + 24, 12);
  envSweep.addColorStop(0, 'rgba(255,255,255,0)');
  envSweep.addColorStop(0.5, 'rgba(255,255,255,0.22)');
  envSweep.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = envSweep;
  ctx.fillRect(-72, -26, 146, 38);

  // Sculpted upper shoulder bevel highlight (crisp anodized reflection line)
  ctx.beginPath();
  ctx.moveTo(-48, -12);
  ctx.quadraticCurveTo(-8, -15, 56, 2);
  ctx.strokeStyle = 'rgba(255,255,255,0.44)';
  ctx.lineWidth = 1.05;
  ctx.stroke();

  // Authentic team livery swoosh / pin-stripe
  ctx.fillStyle = stripe;
  if (isClassic) {
    // Classic red/white chevron stripe
    ctx.beginPath();
    ctx.moveTo(-66, -12);
    ctx.lineTo(-4, -18);
    ctx.lineTo(14, 12);
    ctx.lineTo(-66, 12);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(-54, -8);
    ctx.quadraticCurveTo(-8, -10, 48, 2);
    ctx.lineTo(48, 5.2);
    ctx.quadraticCurveTo(-8, -6.5, -54, -4);
    ctx.closePath();
    ctx.fill();
  }

  // Sculpted sidepod undercut shadow (gives real 2024 ground-effect depth)
  const podGrad = ctx.createLinearGradient(0, -5, 0, 10);
  podGrad.addColorStop(0, 'rgba(255,255,255,0.2)');
  podGrad.addColorStop(0.45, 'rgba(0,0,0,0.45)');
  podGrad.addColorStop(1, 'rgba(0,0,0,0.82)');
  ctx.fillStyle = podGrad;
  ctx.beginPath();
  ctx.moveTo(-36, -2);
  ctx.quadraticCurveTo(-6, -4, 14, 1);
  ctx.lineTo(12, 10);
  ctx.lineTo(-36, 10);
  ctx.closePath();
  ctx.fill();

  // Sidepod radiator inlet dark slot
  ctx.fillStyle = '#07090F';
  ctx.fillRect(10, -4, 5, 11);

  // Racing number decal on engine cover / nose
  ctx.fillStyle = isClassic ? '#11151E' : '#FFFFFF';
  ctx.globalAlpha = 0.88;
  ctx.font = '700 8px "Chakra Petch", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(car.carNumber || '1', -30, -8);
  ctx.globalAlpha = 1;

  ctx.restore();

  // Crisp Fresnel chassis edge
  drawF1ChassisPath(ctx, isClassic);
  ctx.strokeStyle = 'rgba(255,255,255,0.32)';
  ctx.lineWidth = 0.9;
  ctx.stroke();

  // 9. Driver Helmet + Cockpit + Titanium Halo + T-Cam
  // Dark cockpit interior tub
  ctx.fillStyle = '#0B0F17';
  ctx.beginPath();
  ctx.ellipse(2, -10.5, 9, 3.2, 0.08, 0, Math.PI * 2);
  ctx.fill();

  // Driver glossy racing helmet
  const helmetGrad = ctx.createRadialGradient(-2, -16, 1, 0, -14, 6);
  helmetGrad.addColorStop(0, '#FFFFFF');
  helmetGrad.addColorStop(0.45, stripe);
  helmetGrad.addColorStop(1, '#111622');
  ctx.fillStyle = helmetGrad;
  ctx.beginPath();
  ctx.arc(0, -14.5, 5.2, 0, Math.PI * 2);
  ctx.fill();

  // Helmet dark iridium visor
  ctx.fillStyle = '#0E2438';
  ctx.beginPath();
  ctx.arc(2.2, -14.5, 3.1, -0.7, 0.8);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(130,225,255,0.75)';
  ctx.lineWidth = 0.8;
  ctx.stroke();

  // Modern Titanium Halo safety hoop & overhead FIA T-Cam
  if (!isClassic) {
    ctx.strokeStyle = '#1E2532';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-6, -13);
    ctx.quadraticCurveTo(2, -21, 14, -10.5);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 0.7;
    ctx.stroke();

    // T-Cam pod on airbox
    ctx.fillStyle = car.carNumber === '1' || car.carNumber === '44' ? '#10141D' : '#FFD600';
    ctx.fillRect(-13, -24.5, 6, 3);
  }

  // 10. Multi-element Carbon Fiber Front Wing
  const fwGrad = ctx.createLinearGradient(58, 3, 76, 12);
  fwGrad.addColorStop(0, '#364155');
  fwGrad.addColorStop(0.5, '#151A25');
  fwGrad.addColorStop(1, baseDark);
  ctx.fillStyle = fwGrad;
  ctx.beginPath();
  ctx.moveTo(58, 10);
  ctx.lineTo(66, 4.5);
  ctx.lineTo(76, 7);
  ctx.lineTo(76, 12);
  ctx.lineTo(58, 12.5);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = stripe;
  ctx.fillRect(62, 10.2, 12, 1.5);

  // 11. Front & Rear Open-Wheel Pirelli Slick Tires
  drawF1Wheel(ctx, -46, 10.5, 13.6, wheelSpin, car.tireCompound || '#FF2A3C', stripe, isClassic);
  drawF1Wheel(ctx, 48, 11.4, 12.4, wheelSpin, car.tireCompound || '#FF2A3C', stripe, isClassic);

  // 12. Clean error sparks on typo stall
  if (errorFlash > 0) {
    ctx.save();
    ctx.globalAlpha = errorFlash;
    ctx.fillStyle = '#FF5271';
    for (let i = 0; i < 6; i++) {
      const ang = Math.PI + (Math.random() - 0.5) * 1.4;
      const dist = 16 + Math.random() * 28;
      ctx.beginPath();
      ctx.arc(-48 + Math.cos(ang) * dist, 10 + Math.sin(ang) * dist, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  ctx.restore();
}
