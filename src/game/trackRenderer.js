import { getTrackById } from '../data/cars.js';
import { drawCar } from './carRenderer.js';

export class TrackRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.particles = [];
    this.skylineSeed = [];
    this.asphaltPattern = null;
    this.asphaltTile = null;
    this.cachedW = 0;
    this.cachedH = 0;
    this.cachedDpr = 1;
    this.bgCache = null;
    this.bgCacheKey = '';
    this.initParticles();
    this.initSkyline();
    this.initAsphaltTexture();

    window.addEventListener('resize', () => {
      this.cachedW = 0;
      this.cachedH = 0;
      this.bgCacheKey = '';
    });
  }

  initParticles() {
    this.particles = Array.from({ length: 24 }, () => ({
      x: Math.random(),
      y: Math.random(),
      speed: 0.55 + Math.random() * 0.75,
      size: 1 + Math.random() * 1.4,
      alpha: 0.14 + Math.random() * 0.24,
    }));
  }

  initSkyline() {
    this.skylineSeed = Array.from({ length: 28 }, (_, i) => ({
      x: i * 110,
      w: 58 + ((i * 37) % 64),
      h: 36 + ((i * 41) % 88),
    }));
  }

  initAsphaltTexture() {
    const tile = document.createElement('canvas');
    tile.width = 128;
    tile.height = 128;
    const tctx = tile.getContext('2d');
    const img = tctx.createImageData(128, 128);
    const data = img.data;
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < data.length; i += 4) {
      const n = Math.floor(rand() * 255);
      const val = n > 195 ? 255 : n < 60 ? 0 : 128;
      data[i] = val;
      data[i + 1] = val;
      data[i + 2] = val;
      data[i + 3] = n > 195 || n < 60 ? 16 : 0;
    }
    tctx.putImageData(img, 0, 0);
    this.asphaltTile = tile;
  }

  resize() {
    if (this.cachedW > 0 && this.cachedH > 0) {
      return { w: this.cachedW, h: this.cachedH };
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.max(320, window.innerWidth);
    const h = Math.max(240, window.innerHeight);
    this.cachedW = w;
    this.cachedH = h;
    this.cachedDpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.asphaltPattern = this.asphaltTile ? this.ctx.createPattern(this.asphaltTile, 'repeat') : null;
    this.bgCacheKey = '';
    return { w, h };
  }

  /**
   * Pre-render the blurred distant skyline & sky gradient ONCE per track/resize
   * so each 60fps animation frame is a single ultra-fast drawImage blit.
   */
  ensureBgCache(w, horizonY, track) {
    const key = `${track.id}:${w}:${horizonY}`;
    if (this.bgCache && this.bgCacheKey === key) return this.bgCache;

    const c = document.createElement('canvas');
    c.width = w;
    c.height = horizonY + 12;
    const bctx = c.getContext('2d');

    const sky = bctx.createLinearGradient(0, 0, 0, horizonY + 10);
    sky.addColorStop(0, track.skyTop);
    sky.addColorStop(0.58, track.skyMid);
    sky.addColorStop(1, track.skyBot);
    bctx.fillStyle = sky;
    bctx.fillRect(0, 0, w, horizonY + 12);

    const glowGrad = bctx.createRadialGradient(w * 0.52, horizonY - 8, 20, w * 0.52, horizonY - 8, w * 0.6);
    glowGrad.addColorStop(0, track.horizonGlow);
    glowGrad.addColorStop(1, 'rgba(0,0,0,0)');
    bctx.fillStyle = glowGrad;
    bctx.fillRect(0, 0, w, horizonY + 12);

    // One-time soft blur for shallow depth of field (0ms cost per frame!)
    bctx.save();
    try {
      bctx.filter = 'blur(4px)';
    } catch {}
    bctx.globalAlpha = 0.85;
    bctx.fillStyle = track.buildingPalette[0];
    for (let i = -1; i < Math.ceil(w / 160) + 2; i++) {
      const item = this.skylineSeed[(i + 1000) % this.skylineSeed.length];
      const bx = i * 160;
      if (track.id === 'redline-canyon' || track.id === 'frostbite-pass') {
        bctx.beginPath();
        bctx.moveTo(bx - 60, horizonY + 8);
        bctx.lineTo(bx + 50, horizonY - item.h * 0.78);
        bctx.lineTo(bx + 180, horizonY + 8);
        bctx.closePath();
        bctx.fill();
      } else {
        bctx.fillRect(bx, horizonY - item.h * 0.65, item.w * 1.4, item.h * 0.65 + 8);
      }
    }
    bctx.fillStyle = track.buildingPalette[1];
    for (let i = -1; i < Math.ceil(w / 140) + 2; i++) {
      const item = this.skylineSeed[(i + 500) % this.skylineSeed.length];
      const bx = i * 140;
      const bh = item.h * 0.52;
      if (track.id === 'redline-canyon') {
        bctx.beginPath();
        bctx.moveTo(bx - 20, horizonY + 8);
        bctx.lineTo(bx + 14, horizonY - bh);
        bctx.lineTo(bx + 88, horizonY - bh);
        bctx.lineTo(bx + 122, horizonY + 8);
        bctx.closePath();
        bctx.fill();
      } else if (track.id === 'frostbite-pass') {
        bctx.beginPath();
        bctx.moveTo(bx - 28, horizonY + 8);
        bctx.lineTo(bx + 52, horizonY - bh * 1.15);
        bctx.lineTo(bx + 132, horizonY + 8);
        bctx.closePath();
        bctx.fill();
      } else {
        bctx.fillRect(bx, horizonY - bh, item.w * 1.15, bh + 8);
      }
    }
    bctx.restore();

    // Soft atmospheric horizon haze
    const haze = bctx.createLinearGradient(0, horizonY - 36, 0, horizonY + 12);
    haze.addColorStop(0, 'rgba(10,14,22,0)');
    haze.addColorStop(1, 'rgba(10,14,22,0.55)');
    bctx.fillStyle = haze;
    bctx.fillRect(0, horizonY - 36, w, 48);

    this.bgCache = c;
    this.bgCacheKey = key;
    return c;
  }

  render(snapshot, time) {
    const { w, h } = this.resize();
    const ctx = this.ctx;
    const track = getTrackById(snapshot.trackId);
    const scroll = snapshot.worldScroll;
    const playerSpeed = snapshot.playerSpeedNorm || 0;
    const nitroActive = snapshot.playerNitroActive;

    const horizonY = Math.round(h * (snapshot.compactTrack ? 0.2 : 0.26));
    const roadTop = horizonY + 8;
    const roadBottom = Math.round(snapshot.compactTrack ? h * 0.56 : h - 102);
    const roadHeight = roadBottom - roadTop;

    // 1. Instant blit of cached blurred sky & skyline
    const bg = this.ensureBgCache(w, horizonY, track);
    ctx.drawImage(bg, 0, 0);

    // 2. Shoulder / runoff apron
    ctx.fillStyle = track.shoulder;
    ctx.fillRect(0, horizonY, w, h - horizonY);

    // 3. Asphalt road + cached grain
    const roadGrad = ctx.createLinearGradient(0, roadTop, 0, roadBottom);
    roadGrad.addColorStop(0, track.roadTop);
    roadGrad.addColorStop(0.5, track.roadBot);
    roadGrad.addColorStop(1, track.roadTop);
    ctx.fillStyle = roadGrad;
    ctx.fillRect(0, roadTop, w, roadHeight);

    if (this.asphaltPattern) {
      ctx.save();
      ctx.translate(-((scroll * 1.4) % 128), roadTop);
      ctx.fillStyle = this.asphaltPattern;
      ctx.fillRect(-128, 0, w + 256, roadHeight);
      ctx.restore();
    }

    // Wet-asphalt PBR Fresnel sheen reflecting the diffused horizon light
    const wetSheen = ctx.createLinearGradient(0, roadTop, 0, roadBottom);
    wetSheen.addColorStop(0, 'rgba(180,220,255,0.08)');
    wetSheen.addColorStop(0.28, 'rgba(255,255,255,0.03)');
    wetSheen.addColorStop(0.52, 'rgba(120,200,255,0.06)');
    wetSheen.addColorStop(1, 'rgba(0,0,0,0.16)');
    ctx.fillStyle = wetSheen;
    ctx.fillRect(0, roadTop, w, roadHeight);

    // 4. Crisp FIA rumble curbs + drainage grates along apron
    const curbSeg = 52;
    const curbOffset = (scroll * 1.4) % (curbSeg * 2);
    for (let x = -curbSeg * 2 - curbOffset; x < w + curbSeg * 2; x += curbSeg) {
      const isA = Math.floor((x + curbOffset) / curbSeg) % 2 === 0;
      ctx.fillStyle = isA ? track.curbA : track.curbB;
      ctx.fillRect(x, roadTop, curbSeg, 6);
      ctx.fillRect(x, roadBottom - 6, curbSeg, 6);
      // Small crisp pixel apron stripe
      if (isA) {
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fillRect(x + 12, roadTop - 6, 18, 3);
      }
    }

    // 4b. Rich asphalt markings: rubberized racing grooves & directional chevrons
    const racers = snapshot.racers || [];
    const laneCount = Math.max(4, racers.length);
    const laneH = (roadHeight - 12) / laneCount;

    for (let i = 0; i < laneCount; i++) {
      const ly = roadTop + 6 + i * laneH;
      ctx.fillStyle = 'rgba(0,0,0,0.14)';
      ctx.fillRect(0, ly + laneH * 0.25, w, laneH * 0.5);
    }

    // Painted directional chevrons along the asphalt
    const chevPeriod = 260;
    const chevOffset = (scroll * 1.4) % chevPeriod;
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let x = -chevPeriod - chevOffset; x < w + chevPeriod; x += chevPeriod) {
      for (let i = 0; i < laneCount; i++) {
        const cy = roadTop + 6 + i * laneH + laneH * 0.5;
        ctx.moveTo(x - 10, cy - 10);
        ctx.lineTo(x + 4, cy);
        ctx.lineTo(x - 10, cy + 10);
      }
    }
    ctx.stroke();

    // 4c. Animated/rotating trackside props (wind turbines, rotating beacons, cones, flags)
    this.drawTrackProps(ctx, w, roadTop, roadBottom, scroll, track, time);

    // 5. Lanes & dashes

    ctx.strokeStyle = track.laneColor;
    ctx.lineWidth = 1.6;
    const dashLen = 48;
    const dashGap = 52;
    const period = dashLen + dashGap;
    const dashOffset = (scroll * 1.4) % period;

    ctx.beginPath();
    for (let i = 1; i < laneCount; i++) {
      const ly = roadTop + 6 + i * laneH;
      for (let x = -period - dashOffset; x < w + period; x += period) {
        ctx.moveTo(x, ly);
        ctx.lineTo(x + dashLen, ly);
      }
    }
    ctx.stroke();

    // Fast trackside lamp poles + diffused wet-road light pools
    const lampPeriod = 360;
    const lampOffset = (scroll * 1.4) % lampPeriod;
    for (let x = -lampPeriod - lampOffset; x < w + lampPeriod; x += lampPeriod) {
      ctx.fillStyle = 'rgba(220,232,248,0.1)';
      ctx.fillRect(x, roadTop - 38, 3, 38);
      ctx.fillStyle = 'rgba(235,244,255,0.38)';
      ctx.fillRect(x - 4, roadTop - 40, 11, 2.5);

      // Soft elliptical specular pool on wet asphalt
      const pool = ctx.createRadialGradient(x + 2, roadTop + 26, 4, x + 2, roadTop + 26, 76);
      pool.addColorStop(0, 'rgba(190,232,255,0.14)');
      pool.addColorStop(1, 'rgba(190,232,255,0)');
      ctx.fillStyle = pool;
      ctx.beginPath();
      ctx.ellipse(x + 2, roadTop + 26, 76, 22, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 6. Clean checkered Finish line at right end of visible track
    const maxProg = Math.max(0, ...racers.map((r) => r.progress || 0));
    const finishScreenX = Math.round(w - 86);
    if (maxProg >= 0.85) {
      const sq = 12;
      const rows = Math.ceil((roadHeight - 12) / sq);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < 3; c++) {
          ctx.fillStyle = (r + c) % 2 === 0 ? '#F3F6FA' : '#0D1017';
          ctx.fillRect(finishScreenX + c * sq, roadTop + 6 + r * sq, sq, sq);
        }
      }
    }

    // 7. Sector lines
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.strokeStyle = '#FFFFFF';
    ctx.setLineDash([5, 7]);
    for (const pct of [0.25, 0.5, 0.75]) {
      const px = w * 0.26 + (pct - snapshot.playerProgress) * (w * 3.8);
      if (px > -40 && px < w + 40) {
        ctx.beginPath();
        ctx.moveTo(px, roadTop + 6);
        ctx.lineTo(px, roadBottom - 6);
        ctx.stroke();
      }
    }
    ctx.restore();

    // 8. Sharp Formula 1 Cars — evenly spread across visible road width (never pinned past finish line!)
    const carScale = Math.max(0.62, Math.min(1.05, laneH / 52));
    const startX = 110;
    const endX = Math.max(startX + 120, w - 135);
    const spanX = endX - startX;

    racers.forEach((racer, idx) => {
      const laneY = roadTop + 6 + idx * laneH + laneH * 0.54;
      const prog = Math.max(0, Math.min(1, racer.progress || 0));
      const rx = Math.round(startX + prog * spanX);
      const clampedX = Math.max(startX, Math.min(endX, rx));

      if (racer.isPlayer) {
        ctx.fillStyle = 'rgba(0,212,255,0.06)';
        ctx.fillRect(0, roadTop + 6 + idx * laneH, w, laneH);
      }

      drawCar(ctx, {
        x: clampedX,
        y: laneY,
        scale: carScale,
        carId: racer.carId,
        paintId: racer.paintId,
        wheelSpin: racer.wheelSpin || 0,
        nitro: Boolean(racer.nitroActive),
        errorFlash: racer.errorFlash || 0,
        bob: 0,
        showHeadlights: true,
        time,
      });

      // Clean crisp nameplate
      ctx.font = `600 ${Math.max(10, Math.round(10 * carScale + 1))}px "Inter", sans-serif`;
      const tw = ctx.measureText(racer.name).width + 12;
      const bx = clampedX - tw / 2;
      const by = laneY - 34 * carScale - 8;
      ctx.fillStyle = racer.isPlayer ? 'rgba(0,212,255,0.22)' : 'rgba(9,12,18,0.62)';
      ctx.fillRect(bx, by, tw, 16);
      ctx.fillStyle = racer.isPlayer ? '#F2FBFF' : 'rgba(226,234,246,0.9)';
      ctx.textAlign = 'center';
      ctx.fillText(racer.name, clampedX, by + 11.5);
    });

    // 9. Fast weather streaks
    this.drawWeather(ctx, w, h, track, playerSpeed, time);

    // 10. Nitro speed lines
    if (nitroActive) {
      ctx.strokeStyle = 'rgba(255,255,255,0.24)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let i = 0; i < 14; i++) {
        const y = ((i * 89 + time * 240) % roadHeight) + roadTop;
        const x = w - ((time * 2100 + i * 240) % (w + 260));
        ctx.moveTo(x, y);
        ctx.lineTo(x + 96, y);
      }
      ctx.stroke();
    }

    // Bottom fade into scrolling stream
    const botVig = ctx.createLinearGradient(0, roadBottom - 30, 0, h);
    botVig.addColorStop(0, 'rgba(7,10,16,0)');
    botVig.addColorStop(0.55, 'rgba(7,10,16,0.75)');
    botVig.addColorStop(1, 'rgba(7,10,16,0.97)');
    ctx.fillStyle = botVig;
    ctx.fillRect(0, roadBottom - 30, w, h - roadBottom + 30);
  }

  drawTrackProps(ctx, w, roadTop, roadBottom, scroll, track, time) {
    // A. Rotating trackside hazard beacons & waving marshal flags along top barrier
    const propPeriod = 220;
    const propOffset = (scroll * 1.4) % propPeriod;
    for (let x = -propPeriod - propOffset; x < w + propPeriod; x += propPeriod) {
      const idx = Math.abs(Math.floor((x + scroll * 1.4) / propPeriod)) % 4;
      if (idx === 0) {
        // Spinning traffic cone / chicane bollard on top shoulder
        ctx.save();
        ctx.translate(x + 12, roadTop - 10);
        ctx.rotate(Math.sin(time * 5 + x * 0.01) * 0.14);
        ctx.fillStyle = '#ff6b1a';
        ctx.fillRect(-5, -10, 10, 10);
        ctx.fillStyle = '#f5f7fa';
        ctx.fillRect(-4, -7, 8, 3);
        ctx.fillStyle = '#181c24';
        ctx.fillRect(-7, 0, 14, 3);
        ctx.restore();
      } else if (idx === 1) {
        // Rotating amber/cyan trackside safety beacon
        const bx = x + 16;
        const by = roadTop - 18;
        ctx.fillStyle = '#262f40';
        ctx.fillRect(bx - 2, by, 4, 18);
        ctx.save();
        ctx.translate(bx, by);
        ctx.rotate(time * 6.5);
        ctx.fillStyle = track.accent;
        ctx.fillRect(-6, -2, 12, 4);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(-2, -6, 4, 12);
        ctx.restore();
      } else if (idx === 2) {
        // Rotating tire barrier stack
        const tx = x + 22;
        const ty = roadTop - 11;
        ctx.save();
        ctx.translate(tx, ty);
        ctx.rotate(time * 3.8);
        ctx.fillStyle = '#141820';
        ctx.fillRect(-9, -9, 18, 18);
        ctx.fillStyle = '#2f384a';
        ctx.fillRect(-5, -5, 10, 10);
        ctx.fillStyle = track.curbA;
        ctx.fillRect(-2, -9, 4, 5);
        ctx.fillRect(-2, 4, 4, 5);
        ctx.restore();
      } else {
        // Waving checkered marshal flag
        const fx = x + 10;
        const fy = roadTop - 28;
        ctx.fillStyle = '#cfd8e8';
        ctx.fillRect(fx, fy, 2, 28);
        const wave = Math.round(Math.sin(time * 10 + x) * 2);
        for (let r = 0; r < 3; r++) {
          for (let c = 0; c < 4; c++) {
            ctx.fillStyle = (r + c) % 2 === 0 ? '#f3f6fa' : '#0c0f16';
            ctx.fillRect(fx + 2 + c * 4, fy + r * 4 + (c > 1 ? wave : 0), 4, 4);
          }
        }
      }
    }

    // B. Distant spinning wind turbines / radar fans along the skyline ridge
    const turbPeriod = 460;
    const turbOffset = (scroll * 0.5) % turbPeriod;
    for (let x = -turbPeriod - turbOffset; x < w + turbPeriod; x += turbPeriod) {
      const tx = x + 80;
      const baseY = roadTop - 2;
      const hubY = roadTop - 74;
      ctx.fillStyle = 'rgba(200,218,240,0.28)';
      ctx.fillRect(tx - 2, hubY, 4, baseY - hubY);
      ctx.save();
      ctx.translate(tx, hubY);
      ctx.rotate(time * 2.2 + (x % 3));
      ctx.fillStyle = 'rgba(225,238,255,0.45)';
      for (let b = 0; b < 3; b++) {
        ctx.rotate((Math.PI * 2) / 3);
        ctx.fillRect(-2, -26, 4, 24);
      }
      ctx.fillStyle = track.accent;
      ctx.fillRect(-3, -3, 6, 6);
      ctx.restore();
    }

    // C. Subtle bottom-edge hazard stripes / painted marker blocks
    const botPeriod = 180;
    const botOffset = (scroll * 1.4) % botPeriod;
    for (let x = -botPeriod - botOffset; x < w + botPeriod; x += botPeriod) {
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(x, roadBottom + 2, 24, 3);
    }
  }

  drawWeather(ctx, w, h, track, speedNorm, time) {
    ctx.save();
    for (const p of this.particles) {
      const px = ((p.x * w - time * (track.weather === 'rain' ? 380 : 140) * p.speed * (0.5 + speedNorm)) % w + w) % w;
      const py = ((p.y * h + time * (track.weather === 'rain' ? 420 : track.weather === 'snow' ? 46 : 10) * p.speed) % h + h) % h;
      ctx.globalAlpha = p.alpha;
      if (track.weather === 'rain') {
        ctx.strokeStyle = '#CBEAFF';
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px - 8, py + 12);
        ctx.stroke();
      } else if (track.weather === 'snow') {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(px, py, p.size * 1.4, p.size * 1.4);
      } else if (track.weather === 'dust') {
        ctx.fillStyle = '#FFC278';
        ctx.fillRect(px, py, p.size * 2.4, p.size);
      }
    }
    ctx.restore();
  }
}
