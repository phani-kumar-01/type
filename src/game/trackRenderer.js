import { getTrackById } from '../data/cars.js';
import { drawCar } from './carRenderer.js';

const BAYER_4X4 = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
];

function parseHex(hex) {
  const clean = (hex || '#000000').replace('#', '');
  const full = clean.length === 3
    ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
    : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbToHex(r, g, b) {
  const cr = Math.max(0, Math.min(255, r | 0));
  const cg = Math.max(0, Math.min(255, g | 0));
  const cb = Math.max(0, Math.min(255, b | 0));
  return `#${((1 << 24) + (cr << 16) + (cg << 8) + cb).toString(16).slice(1)}`;
}

function mixHex(a, b, t) {
  const [ar, ag, ab] = parseHex(a);
  const [br, bg, bb] = parseHex(b);
  return rgbToHex(ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t);
}

function shadeHex(hex, factor) {
  const [r, g, b] = parseHex(hex);
  return rgbToHex(r * factor, g * factor, b * factor);
}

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
    this.pixelScale = 3;
    this.initParticles();
    this.initSkyline();
    this.initAsphaltTexture();

    this._onResize = () => {
      this.cachedW = 0;
      this.cachedH = 0;
      this.bgCacheKey = '';
    };
    window.addEventListener('resize', this._onResize);
  }

  destroy() {
    window.removeEventListener('resize', this._onResize);
    this.bgCache = null;
    this.asphaltTile = null;
    this.asphaltPattern = null;
  }

  initParticles() {
    this.particles = Array.from({ length: 30 }, (_, i) => ({
      x: ((i * 73 + 17) % 100) / 100,
      y: ((i * 41 + 29) % 100) / 100,
      speed: 0.55 + ((i * 19) % 10) * 0.08,
      size: i % 3 === 0 ? 4 : 2,
      alpha: 0.22 + ((i * 13) % 7) * 0.06,
    }));
  }

  initSkyline() {
    this.skylineSeed = Array.from({ length: 32 }, (_, i) => ({
      x: i * 110,
      w: 18 + ((i * 17) % 22),
      h: 12 + ((i * 23) % 28),
      roof: i % 5,
      seed: (i * 37 + 11) % 97,
    }));
  }

  initAsphaltTexture() {
    const tile = document.createElement('canvas');
    tile.width = 96;
    tile.height = 96;
    const tctx = tile.getContext('2d');
    tctx.imageSmoothingEnabled = false;
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    // Chunky 2x2 pixel asphalt speckles for crisp retro-arcade road grain
    for (let y = 0; y < 96; y += 2) {
      for (let x = 0; x < 96; x += 2) {
        const n = rand();
        if (n > 0.9) {
          tctx.fillStyle = 'rgba(255,255,255,0.065)';
          tctx.fillRect(x, y, 2, 2);
        } else if (n > 0.84) {
          tctx.fillStyle = 'rgba(200,220,255,0.04)';
          tctx.fillRect(x, y, 4, 2);
        } else if (n < 0.14) {
          tctx.fillStyle = 'rgba(0,0,0,0.16)';
          tctx.fillRect(x, y, 2, 2);
        } else if (n < 0.17) {
          tctx.fillStyle = 'rgba(0,0,0,0.1)';
          tctx.fillRect(x, y, 4, 2);
        }
      }
    }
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
    this.ctx.imageSmoothingEnabled = false;
    this.asphaltPattern = this.asphaltTile ? this.ctx.createPattern(this.asphaltTile, 'repeat') : null;
    this.bgCacheKey = '';
    return { w, h };
  }

  /**
   * Pre-render stepped pixel sky bands, ordered Bayer 4x4 dither, pixel stars/sun,
   * and multi-layered pixel skyline/mountains/grandstands into a low-res offscreen
   * canvas ONCE per track/resize. Blitted crisply with imageSmoothingEnabled = false.
   */
  ensureBgCache(w, horizonY, track) {
    const key = `${track.id}:${w}:${horizonY}`;
    if (this.bgCache && this.bgCacheKey === key) return this.bgCache;

    const p = this.pixelScale;
    const cw = Math.ceil(w / p);
    const ch = Math.ceil((horizonY + 12) / p);

    const c = document.createElement('canvas');
    c.width = cw;
    c.height = ch;
    const bctx = c.getContext('2d');
    bctx.imageSmoothingEnabled = false;

    // 1. Stepped pixel sky bands with subtle ordered Bayer 4x4 dither transitions
    const bandStops = [
      track.skyTop,
      mixHex(track.skyTop, track.skyMid, 0.48),
      track.skyMid,
      mixHex(track.skyMid, track.skyBot, 0.46),
      mixHex(track.skyMid, track.skyBot, 0.8),
      track.skyBot,
    ];
    const bandCount = bandStops.length;
    const bandH = ch / bandCount;

    for (let y = 0; y < ch; y++) {
      const f = y / bandH;
      const idx = Math.min(bandCount - 1, Math.floor(f));
      const nextIdx = Math.min(bandCount - 1, idx + 1);
      const frac = f - idx;
      const baseColor = bandStops[idx];
      bctx.fillStyle = baseColor;
      bctx.fillRect(0, y, cw, 1);

      // Subtle ordered dither zone at the lower edge of each sky band
      if (nextIdx !== idx && frac > 0.62) {
        const ditherAmt = (frac - 0.62) / 0.38;
        const threshold = ditherAmt * 16;
        bctx.fillStyle = bandStops[nextIdx];
        const row = (y & 3) * 4;
        for (let x = 0; x < cw; x++) {
          if (BAYER_4X4[row + (x & 3)] < threshold) {
            bctx.fillRect(x, y, 1, 1);
          }
        }
      }
    }

    // 2. Subtle pixel horizon glow dome (ordered dither, zero blur)
    const glowCenterX = Math.floor(cw * 0.52);
    const glowCenterY = ch - 3;
    const glowRx = Math.floor(cw * 0.42);
    const glowRy = Math.floor(ch * 0.68);
    bctx.fillStyle = track.horizonGlow;
    for (let y = Math.max(0, glowCenterY - glowRy); y < ch; y++) {
      const dy = (y - glowCenterY) / Math.max(1, glowRy);
      const row = (y & 3) * 4;
      for (let x = Math.max(0, glowCenterX - glowRx); x < Math.min(cw, glowCenterX + glowRx); x++) {
        const dx = (x - glowCenterX) / Math.max(1, glowRx);
        const dist = dx * dx + dy * dy;
        if (dist < 1) {
          const strength = (1 - dist) * 14;
          if (BAYER_4X4[row + (x & 3)] < strength) {
            bctx.fillRect(x, y, 1, 1);
          }
        }
      }
    }

    // 3. Track-specific sky celestial body (pixel sun disc for Bahrain; stars/moon/aurora for night)
    if (track.id === 'redline-canyon') {
      const sunX = Math.floor(cw * 0.64);
      const sunY = Math.floor(ch * 0.62);
      const sunR = Math.max(12, Math.floor(ch * 0.34));
      for (let dy = -sunR; dy <= sunR; dy++) {
        const y = sunY + dy;
        if (y < 0 || y >= ch) continue;
        // Arcade synth/desert horizontal slice bands near bottom of sun
        const normY = (dy + sunR) / (sunR * 2);
        if (normY > 0.62 && (dy % 3 === 0)) continue;
        const halfW = Math.floor(Math.sqrt(sunR * sunR - dy * dy));
        bctx.fillStyle = normY < 0.32 ? '#FFF3B0' : normY < 0.62 ? '#FFBE55' : '#FF7A2F';
        bctx.fillRect(sunX - halfW, y, halfW * 2, 1);
      }
      // Subtle warm pixel cloud strips
      bctx.fillStyle = mixHex(track.skyMid, '#FF9E57', 0.35);
      for (let i = 0; i < 6; i++) {
        const cx = Math.floor(((i * 97 + 20) % Math.max(40, cw - 30)));
        const cy = Math.floor(ch * (0.22 + (i % 3) * 0.14));
        const clw = 18 + (i % 3) * 10;
        bctx.fillRect(cx, cy, clw, 2);
        bctx.fillRect(cx + 4, cy - 1, clw - 8, 1);
      }
    } else {
      // Crisp pixel stars for night circuits
      let starSeed = 4219 + track.id.length * 131;
      const srand = () => {
        starSeed = (starSeed * 16807) % 2147483647;
        return (starSeed - 1) / 2147483646;
      };
      const starCount = Math.max(36, Math.floor(cw * 0.24));
      for (let i = 0; i < starCount; i++) {
        const sx = Math.floor(srand() * cw);
        const sy = Math.floor(srand() * (ch * 0.66));
        const bright = srand();
        if (bright > 0.9) {
          // Cross twinkle star
          bctx.fillStyle = '#FFFFFF';
          bctx.fillRect(sx, sy, 1, 1);
          bctx.fillStyle = 'rgba(200,232,255,0.55)';
          bctx.fillRect(sx - 1, sy, 1, 1);
          bctx.fillRect(sx + 1, sy, 1, 1);
          bctx.fillRect(sx, sy - 1, 1, 1);
          bctx.fillRect(sx, sy + 1, 1, 1);
        } else if (bright > 0.55) {
          bctx.fillStyle = 'rgba(235,244,255,0.85)';
          bctx.fillRect(sx, sy, 1, 1);
        } else {
          bctx.fillStyle = 'rgba(190,210,240,0.48)';
          bctx.fillRect(sx, sy, 1, 1);
        }
      }

      if (track.id === 'harbor-overdrive') {
        // Crisp pixel crescent moon over Monaco harbor
        const mx = Math.floor(cw * 0.78);
        const my = Math.floor(ch * 0.28);
        const mr = Math.max(6, Math.floor(ch * 0.14));
        for (let dy = -mr; dy <= mr; dy++) {
          for (let dx = -mr; dx <= mr; dx++) {
            const d2 = dx * dx + dy * dy;
            const cut2 = (dx + Math.floor(mr * 0.45)) ** 2 + (dy + Math.floor(mr * 0.15)) ** 2;
            if (d2 <= mr * mr && cut2 > mr * mr * 0.85) {
              bctx.fillStyle = '#FFF0B8';
              bctx.fillRect(mx + dx, my + dy, 1, 1);
            }
          }
        }
      }

      if (track.id === 'frostbite-pass') {
        // Stepped pixel aurora ribbon across the Ardennes night sky
        for (let x = 0; x < cw; x += 2) {
          const wave = Math.round(Math.sin(x * 0.045) * 3 + Math.cos(x * 0.02) * 2);
          const ay = Math.floor(ch * 0.28) + wave;
          bctx.fillStyle = 'rgba(16,232,138,0.16)';
          bctx.fillRect(x, ay, 2, 5);
          bctx.fillStyle = 'rgba(127,227,255,0.18)';
          bctx.fillRect(x, ay - 3, 2, 3);
        }
      }
    }

    // 4. Far pixel mountain/skyline silhouette layer
    const farColor = track.buildingPalette[0];
    const farHi = mixHex(farColor, track.horizonGlow ? track.skyBot : '#FFFFFF', 0.22);
    bctx.fillStyle = farColor;
    for (let i = 0; i < Math.ceil(cw / 56) + 2; i++) {
      const item = this.skylineSeed[(i + 7) % this.skylineSeed.length];
      const bx = i * 56 - 12;
      if (track.id === 'redline-canyon') {
        // Stepped desert mesas
        const mh = Math.min(ch - 8, item.h + 6);
        this.drawPixelMesa(bctx, bx, ch, 62, mh, farColor, mixHex(farColor, '#FF7A18', 0.16));
      } else if (track.id === 'frostbite-pass') {
        // Snow-capped alpine peaks
        const mh = Math.min(ch - 6, item.h + 14);
        this.drawPixelPeak(bctx, bx + 28, ch, 34, mh, farColor, '#9FD8F0');
      } else if (track.id === 'harbor-overdrive') {
        // Coastal headland ridge
        const mh = Math.min(ch - 8, Math.floor(item.h * 0.85) + 6);
        this.drawPixelMesa(bctx, bx, ch, 66, mh, farColor, farHi);
      } else {
        // Distant stepped towers
        const bh = Math.min(ch - 8, Math.floor(item.h * 0.92) + 8);
        const bw = 20 + (item.w % 16);
        bctx.fillStyle = farColor;
        bctx.fillRect(bx, ch - bh, bw, bh);
        bctx.fillStyle = farHi;
        bctx.fillRect(bx, ch - bh, bw, 1);
        if (item.roof === 0) {
          bctx.fillStyle = farColor;
          bctx.fillRect(bx + Math.floor(bw / 2), ch - bh - 5, 1, 5);
          bctx.fillStyle = track.accent;
          bctx.fillRect(bx + Math.floor(bw / 2), ch - bh - 6, 1, 1);
        }
      }
    }

    // 5. Midground pixel skyline: buildings, grandstands, pine trees, mesas
    const midColor = track.buildingPalette[1];
    const midLit = track.buildingPalette[2] || mixHex(midColor, '#FFFFFF', 0.14);
    for (let i = 0; i < Math.ceil(cw / 42) + 2; i++) {
      const item = this.skylineSeed[(i + 15) % this.skylineSeed.length];
      const bx = i * 42 - 6;
      const bh = Math.min(ch - 14, Math.floor(item.h * 0.68) + 6);

      if (track.id === 'redline-canyon') {
        // Closer flat-topped canyon ridges + Sakhir floodlight pylons
        this.drawPixelMesa(bctx, bx, ch, 48, Math.floor(bh * 0.72), midColor, midLit);
        if (i % 5 === 1) {
          const lx = bx + 20;
          bctx.fillStyle = '#241816';
          bctx.fillRect(lx, ch - 28, 2, 28);
          bctx.fillStyle = '#FFD28A';
          bctx.fillRect(lx - 3, ch - 30, 8, 3);
        }
      } else if (track.id === 'frostbite-pass') {
        // Layered pixel pine forest silhouettes
        const treeH = 12 + (item.h % 14);
        this.drawPixelPine(bctx, bx + 14, ch, treeH, midColor, midLit);
        this.drawPixelPine(bctx, bx + 29, ch, Math.max(10, treeH - 4), shadeHex(midColor, 0.85), midColor);
      } else if (track.id === 'apex-grand-prix') {
        if (i % 4 === 0) {
          // Tiered pixel grandstand with awning & seat dots
          this.drawPixelGrandstand(bctx, bx, ch, 42, Math.max(14, bh), midColor, midLit, track.accent, track.windowGlow);
        } else if (i % 7 === 2) {
          // Tall pixel race control tower
          const tw = 16;
          const th = Math.min(ch - 8, 32);
          bctx.fillStyle = midColor;
          bctx.fillRect(bx + 8, ch - th, tw, th);
          bctx.fillStyle = midLit;
          bctx.fillRect(bx + 6, ch - th - 5, tw + 4, 6);
          bctx.fillStyle = track.windowGlow;
          bctx.fillRect(bx + 7, ch - th - 3, tw + 2, 2);
        } else {
          // Trackside paddock trees/buildings
          this.drawPixelPine(bctx, bx + 14, ch, 12 + (item.h % 10), '#11251D', '#1B382C');
        }
      } else if (track.id === 'harbor-overdrive') {
        // Terraced Monaco hillside apartment blocks + sailboat masts
        const bw = 24 + (item.w % 12);
        bctx.fillStyle = midColor;
        bctx.fillRect(bx, ch - bh, bw, bh);
        bctx.fillStyle = midLit;
        bctx.fillRect(bx, ch - bh, bw, 2);
        bctx.fillStyle = track.windowGlow;
        for (let wy = ch - bh + 4; wy < ch - 5; wy += 4) {
          for (let wx = bx + 3; wx < bx + bw - 3; wx += 4) {
            if (((wx * 7 + wy * 13 + item.seed) % 5) < 2) {
              bctx.fillRect(wx, wy, 2, 2);
            }
          }
        }
        if (i % 6 === 3) {
          bctx.fillStyle = '#CFD8E8';
          bctx.fillRect(bx + bw + 4, ch - 18, 1, 16);
          bctx.fillStyle = '#FFFFFF';
          bctx.fillRect(bx + bw + 5, ch - 16, 4, 6);
        }
      } else {
        // Suzuka Night GP: neon city towers + occasional Ferris wheel silhouette
        if (i === 5 || i === 18) {
          const fx = bx + 18;
          const fy = ch - 18;
          const fr = 11;
          bctx.fillStyle = midLit;
          for (let a = 0; a < 16; a++) {
            const ang = (a / 16) * Math.PI * 2;
            const px = Math.round(fx + Math.cos(ang) * fr);
            const py = Math.round(fy + Math.sin(ang) * fr);
            bctx.fillRect(px, py, 1, 1);
            if (a % 4 === 0) {
              bctx.fillStyle = track.accent;
              bctx.fillRect(px, py, 1, 1);
              bctx.fillStyle = midLit;
            }
          }
          bctx.fillRect(fx - 1, fy - 1, 2, 18);
        } else {
          const bw = 20 + (item.w % 14);
          bctx.fillStyle = midColor;
          bctx.fillRect(bx, ch - bh, bw, bh);
          bctx.fillStyle = midLit;
          bctx.fillRect(bx, ch - bh, bw, 1);
          bctx.fillRect(bx, ch - bh, 1, bh);
          for (let wy = ch - bh + 3; wy < ch - 5; wy += 4) {
            for (let wx = bx + 3; wx < bx + bw - 3; wx += 4) {
              const pick = (wx * 11 + wy * 5 + item.seed) % 9;
              if (pick < 3) {
                bctx.fillStyle = pick === 0 ? track.windowGlow : mixHex(track.windowGlow, '#FFFFFF', 0.45);
                bctx.fillRect(wx, wy, 2, 2);
              }
            }
          }
        }
      }
    }

    // 6. Ordered Bayer dither horizon ground haze strip (zero blur!)
    bctx.fillStyle = 'rgba(8,12,20,0.62)';
    for (let y = ch - 8; y < ch; y++) {
      const amt = ((y - (ch - 8)) / 8) * 14;
      const row = (y & 3) * 4;
      for (let x = 0; x < cw; x++) {
        if (BAYER_4X4[row + (x & 3)] < amt) {
          bctx.fillRect(x, y, 1, 1);
        }
      }
    }

    this.bgCache = c;
    this.bgCacheKey = key;
    return c;
  }

  drawPixelMesa(ctx, x, baseY, w, h, bodyColor, topColor) {
    ctx.fillStyle = bodyColor;
    const steps = 4;
    for (let s = 0; s < steps; s++) {
      const inset = (steps - 1 - s) * 3;
      const sh = Math.ceil(h / steps);
      const sy = baseY - h + s * sh;
      ctx.fillRect(x + inset, sy, Math.max(4, w - inset * 2), baseY - sy);
    }
    ctx.fillStyle = topColor;
    ctx.fillRect(x + (steps - 1) * 3, baseY - h, Math.max(4, w - (steps - 1) * 6), 2);
  }

  drawPixelPeak(ctx, cx, baseY, halfW, h, bodyColor, snowColor) {
    for (let y = 0; y < h; y++) {
      const span = Math.max(1, Math.round((y / h) * halfW));
      const sy = baseY - h + y;
      ctx.fillStyle = y < h * 0.28 ? snowColor : bodyColor;
      ctx.fillRect(cx - span, sy, span * 2, 1);
      if (y >= h * 0.28 && y < h * 0.36 && (y % 2 === 0)) {
        ctx.fillStyle = snowColor;
        ctx.fillRect(cx - Math.floor(span * 0.6), sy, Math.floor(span * 1.2), 1);
      }
    }
  }

  drawPixelPine(ctx, cx, baseY, h, color, hiColor) {
    const tiers = 3;
    ctx.fillStyle = color;
    ctx.fillRect(cx - 1, baseY - 4, 2, 4);
    for (let t = 0; t < tiers; t++) {
      const topY = baseY - h + t * Math.floor(h * 0.26);
      const th = Math.floor(h * 0.36);
      for (let y = 0; y < th; y++) {
        const hw = Math.max(1, Math.floor((y / th) * (4 + t * 2.2)));
        ctx.fillStyle = y === 0 ? hiColor : color;
        ctx.fillRect(cx - hw, topY + y, hw * 2, 1);
      }
    }
  }

  drawPixelGrandstand(ctx, x, baseY, w, h, bodyColor, roofColor, accentColor, lightColor) {
    // Support pillars
    ctx.fillStyle = bodyColor;
    ctx.fillRect(x + 2, baseY - h + 4, w - 4, h - 4);
    // Roof awning
    ctx.fillStyle = roofColor;
    ctx.fillRect(x, baseY - h, w, 4);
    ctx.fillStyle = accentColor;
    ctx.fillRect(x, baseY - h + 3, w, 1);
    // Tiered seat rows & spectator pixel dots
    for (let sy = baseY - h + 7; sy < baseY - 3; sy += 3) {
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(x + 3, sy, w - 6, 1);
      for (let sx = x + 4; sx < x + w - 4; sx += 3) {
        if ((sx + sy) % 2 === 0) {
          ctx.fillStyle = (sx % 4 === 0) ? lightColor : 'rgba(240,244,250,0.55)';
          ctx.fillRect(sx, sy - 1, 1, 1);
        }
      }
    }
  }

  render(snapshot, time) {
    const { w, h } = this.resize();
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;

    const track = getTrackById(snapshot.trackId);
    const scroll = snapshot.worldScroll;
    const playerSpeed = snapshot.playerSpeedNorm || 0;
    const nitroActive = snapshot.playerNitroActive;

    const horizonY = Math.round(h * (snapshot.compactTrack ? 0.2 : 0.26));
    const roadTop = horizonY + 8;
    const roadBottom = Math.round(snapshot.compactTrack ? h * 0.56 : h - 102);
    const roadHeight = roadBottom - roadTop;

    // 1. Instant crisp blit of pre-rendered pixel sky & skyline
    const bg = this.ensureBgCache(w, horizonY, track);
    ctx.drawImage(bg, 0, 0, bg.width, bg.height, 0, 0, w, horizonY + 12);

    // 2. Crisp pixel shoulder / runoff apron
    ctx.fillStyle = track.shoulder;
    ctx.fillRect(0, horizonY, w, h - horizonY);
    // Subtle shoulder turf/gravel pixel stripe
    ctx.fillStyle = shadeHex(track.shoulder, 1.35);
    ctx.fillRect(0, roadTop - 6, w, 6);
    ctx.fillRect(0, roadBottom, w, 8);

    // 3. Pit-wall barrier panels above the road
    this.drawPitWall(ctx, w, roadTop, scroll, track);

    // 4. Stepped pixel asphalt road surface + scrolling chunky pixel grain
    const roadMidColor = mixHex(track.roadTop, track.roadBot, 0.5);
    const roadBandH = Math.ceil(roadHeight / 4);
    ctx.fillStyle = track.roadTop;
    ctx.fillRect(0, roadTop, w, roadBandH);
    ctx.fillStyle = roadMidColor;
    ctx.fillRect(0, roadTop + roadBandH, w, roadBandH);
    ctx.fillStyle = track.roadBot;
    ctx.fillRect(0, roadTop + roadBandH * 2, w, roadBandH);
    ctx.fillStyle = shadeHex(track.roadTop, 0.92);
    ctx.fillRect(0, roadTop + roadBandH * 3, w, Math.max(0, roadHeight - roadBandH * 3));

    if (this.asphaltPattern) {
      ctx.save();
      const grainOffset = Math.round((scroll * 1.4) % 96);
      ctx.translate(-grainOffset, roadTop);
      ctx.fillStyle = this.asphaltPattern;
      ctx.fillRect(-96, 0, w + 192, roadHeight);
      ctx.restore();
    }

    // Crisp horizontal pixel sheen bands (replaces smooth Fresnel gradient)
    ctx.fillStyle = 'rgba(180,220,255,0.06)';
    ctx.fillRect(0, roadTop + 8, w, 4);
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    ctx.fillRect(0, Math.round(roadTop + roadHeight * 0.44), w, 6);
    ctx.fillStyle = 'rgba(0,0,0,0.14)';
    ctx.fillRect(0, roadBottom - 16, w, 10);

    // 5. Crisp pixel FIA rumble curbs + drainage grates along apron
    const curbSeg = 48;
    const curbOffset = Math.round((scroll * 1.4) % (curbSeg * 2));
    for (let x = -curbSeg * 2 - curbOffset; x < w + curbSeg * 2; x += curbSeg) {
      const ix = Math.round(x);
      const isA = Math.floor((x + curbOffset) / curbSeg) % 2 === 0;
      ctx.fillStyle = isA ? track.curbA : track.curbB;
      ctx.fillRect(ix, roadTop, curbSeg, 6);
      ctx.fillRect(ix, roadBottom - 6, curbSeg, 6);
      // Inner pixel shadow lip for crisp separation
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(ix, roadTop + 6, curbSeg, 2);
      ctx.fillRect(ix, roadBottom - 8, curbSeg, 2);
      // Pixel apron grate / stripe
      if (isA) {
        ctx.fillStyle = 'rgba(255,255,255,0.14)';
        ctx.fillRect(ix + 10, roadTop - 5, 16, 2);
        ctx.fillStyle = 'rgba(0,0,0,0.4)';
        ctx.fillRect(ix + 32, roadTop - 5, 8, 2);
      }
    }

    // 6. Rubberized pixel racing grooves & stair-stepped directional chevrons
    const racers = snapshot.racers || [];
    const laneCount = Math.max(4, racers.length);
    const laneH = (roadHeight - 16) / laneCount;

    for (let i = 0; i < laneCount; i++) {
      const ly = Math.round(roadTop + 8 + i * laneH);
      const grooveH = Math.max(3, Math.round(laneH * 0.16));
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      ctx.fillRect(0, Math.round(ly + laneH * 0.24), w, grooveH);
      ctx.fillRect(0, Math.round(ly + laneH * 0.62), w, grooveH);
    }

    // Crisp pixel directional chevrons (no anti-aliased strokes)
    const chevPeriod = 240;
    const chevOffset = Math.round((scroll * 1.4) % chevPeriod);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    for (let x = -chevPeriod - chevOffset; x < w + chevPeriod; x += chevPeriod) {
      const ix = Math.round(x);
      for (let i = 0; i < laneCount; i++) {
        const cy = Math.round(roadTop + 8 + i * laneH + laneH * 0.5);
        this.drawPixelChevron(ctx, ix, cy);
      }
    }

    // 7. Crisp pixel lane dashes
    ctx.fillStyle = track.laneColor;
    const dashLen = 40;
    const dashGap = 48;
    const period = dashLen + dashGap;
    const dashOffset = Math.round((scroll * 1.4) % period);

    for (let i = 1; i < laneCount; i++) {
      const ly = Math.round(roadTop + 8 + i * laneH);
      for (let x = -period - dashOffset; x < w + period; x += period) {
        const ix = Math.round(x);
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        ctx.fillRect(ix, ly + 1, dashLen, 2);
        ctx.fillStyle = track.laneColor;
        ctx.fillRect(ix, ly - 1, dashLen, 2);
      }
    }

    // 8. Animated/rotating pixel trackside props
    this.drawTrackProps(ctx, w, roadTop, roadBottom, scroll, track, time);

    // 9. Pixel trackside lamp poles + stepped pixel road light pools
    const lampPeriod = 360;
    const lampOffset = Math.round((scroll * 1.4) % lampPeriod);
    for (let x = -lampPeriod - lampOffset; x < w + lampPeriod; x += lampPeriod) {
      const lx = Math.round(x);
      // Pole & arm
      ctx.fillStyle = '#1D2534';
      ctx.fillRect(lx - 1, roadTop - 44, 4, 44);
      ctx.fillStyle = '#3B4860';
      ctx.fillRect(lx, roadTop - 44, 2, 42);
      ctx.fillStyle = '#2B364A';
      ctx.fillRect(lx - 4, roadTop - 46, 12, 4);
      // Pixel bulb glow
      ctx.fillStyle = '#EAF4FF';
      ctx.fillRect(lx - 2, roadTop - 42, 8, 2);
      // Stepped pixel light pool on asphalt (zero radial gradients!)
      ctx.fillStyle = 'rgba(190,232,255,0.04)';
      ctx.fillRect(lx - 48, roadTop + 12, 96, 20);
      ctx.fillStyle = 'rgba(190,232,255,0.05)';
      ctx.fillRect(lx - 30, roadTop + 14, 60, 12);
      ctx.fillStyle = 'rgba(220,242,255,0.06)';
      ctx.fillRect(lx - 14, roadTop + 16, 28, 6);
    }

    // 10. Pixel checkered Finish line & overhead gantry arch at right end of visible track
    const maxProg = Math.max(0, ...racers.map((r) => r.progress || 0));
    const finishScreenX = Math.round(w - 86);
    if (maxProg >= 0.85) {
      this.drawFinishArch(ctx, finishScreenX, roadTop, roadBottom, roadHeight, track, time);
    }

    // 11. Sector lines (crisp pixel ticks)
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    for (const pct of [0.25, 0.5, 0.75]) {
      const px = Math.round(w * 0.26 + (pct - snapshot.playerProgress) * (w * 3.8));
      if (px > -40 && px < w + 40) {
        for (let sy = roadTop + 8; sy < roadBottom - 8; sy += 10) {
          ctx.fillRect(px, sy, 2, 5);
        }
      }
    }

    // 11b. Clean weathered asphalt cracks & curved tire-scrub marks
    const crackPeriod = 310;
    const crackOffset = (scroll * 1.4) % crackPeriod;
    ctx.strokeStyle = 'rgba(0,0,0,0.42)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let x = -crackPeriod - crackOffset; x < w + crackPeriod; x += crackPeriod) {
      const cy = roadTop + 26 + (Math.abs(Math.floor((x + scroll * 1.4) / crackPeriod)) % 3) * (roadHeight * 0.28);
      ctx.moveTo(Math.round(x), Math.round(cy));
      ctx.lineTo(Math.round(x + 14), Math.round(cy + 6));
      ctx.lineTo(Math.round(x + 26), Math.round(cy + 3));
      ctx.lineTo(Math.round(x + 38), Math.round(cy + 12));
      ctx.moveTo(Math.round(x + 14), Math.round(cy + 6));
      ctx.lineTo(Math.round(x + 20), Math.round(cy + 16));
    }
    ctx.stroke();

    const arcPeriod = 420;
    const arcOffset = (scroll * 1.4) % arcPeriod;
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = -arcPeriod - arcOffset; x < w + arcPeriod; x += arcPeriod) {
      ctx.moveTo(Math.round(x), roadTop + 14);
      ctx.quadraticCurveTo(Math.round(x + 48), roadTop + 30, Math.round(x + 96), roadTop + 16);
      ctx.moveTo(Math.round(x + 160), roadBottom - 16);
      ctx.quadraticCurveTo(Math.round(x + 210), roadBottom - 32, Math.round(x + 260), roadBottom - 14);
    }
    ctx.stroke();

    // 12. Sharp Formula 1 Cars — personal camera fixed on OUR car when racing, full spread when spectating
    const carScale = Math.max(0.62, Math.min(1.05, laneH / 52));
    const startX = 110;
    const endX = Math.max(startX + 120, w - 135);
    const spanX = endX - startX;
    const player = racers.find((r) => r.isPlayer);
    const anchorX = Math.round(w * 0.30);

    racers.forEach((racer, idx) => {
      const laneTop = Math.round(roadTop + 8 + idx * laneH);
      const laneY = Math.round(laneTop + laneH * 0.54);
      const prog = Math.max(0, Math.min(1, racer.progress || 0));
      let rx;
      if (player) {
        rx = racer.isPlayer
          ? anchorX
          : Math.round(anchorX + (prog - (player.progress || 0)) * (w * 1.45));
      } else {
        rx = Math.round(startX + prog * spanX);
      }
      const clampedX = Math.max(76, Math.min(w - 92, rx));

      if (racer.isPlayer) {
        ctx.fillStyle = 'rgba(255,46,76,0.08)';
        ctx.fillRect(0, laneTop, w, Math.round(laneH));
        ctx.fillStyle = 'rgba(255,46,76,0.34)';
        ctx.fillRect(0, laneTop, 6, Math.round(laneH));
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

      // Pixel floating +1 / BOOST! / BOOM! effects
      if (Array.isArray(racer.popups) && racer.popups.length) {
        ctx.save();
        ctx.font = '700 12px "Silkscreen", monospace';
        ctx.textAlign = 'center';
        for (const pop of racer.popups) {
          ctx.globalAlpha = Math.max(0, Math.min(1, pop.life));
          ctx.fillStyle = pop.color || '#ffffff';
          ctx.fillText(pop.text, Math.round(clampedX + (pop.ox || 0)), Math.round(laneY - 38 * carScale - pop.rise));
        }
        ctx.restore();
      }

      // Pixel explosion blast particles (3 consecutive typos)
      if (racer.blastTimer > 0) {
        const t = racer.blastTimer;
        const spread = (1 - t) * 44;
        ctx.save();
        ctx.globalAlpha = Math.max(0, t);
        for (let b = 0; b < 10; b++) {
          const ang = (b * Math.PI * 2) / 10;
          const bx = Math.round(clampedX + Math.cos(ang) * spread);
          const by = Math.round(laneY - 6 + Math.sin(ang) * spread * 0.65);
          ctx.fillStyle = b % 3 === 0 ? '#ffffff' : b % 2 === 0 ? '#ffb020' : '#ff2e4c';
          ctx.fillRect(bx - 4, by - 4, 8, 8);
        }
        ctx.restore();
      }

      // Crisp pixel nameplate box
      ctx.font = `700 ${Math.max(10, Math.round(10 * carScale + 1))}px "Inter", monospace, sans-serif`;
      const tw = Math.ceil(ctx.measureText(racer.name).width) + 12;
      const bx = Math.round(clampedX - tw / 2);
      const by = Math.round(laneY - 34 * carScale - 8);
      ctx.fillStyle = racer.isPlayer ? '#00D4FF' : '#263042';
      ctx.fillRect(bx - 1, by - 1, tw + 2, 18);
      ctx.fillStyle = racer.isPlayer ? 'rgba(0,68,94,0.88)' : 'rgba(9,12,18,0.84)';
      ctx.fillRect(bx, by, tw, 16);
      ctx.fillStyle = racer.isPlayer ? '#F2FBFF' : '#E2EAF6';
      ctx.textAlign = 'center';
      ctx.fillText(racer.name, clampedX, by + 11.5);
    });

    // 13. Crisp square pixel weather particles
    this.drawWeather(ctx, w, h, track, playerSpeed, time);

    // 13b. Mario Kart-style closed circuit mini-map (top-right corner)
    this.drawCircuitMiniMap(ctx, w, track, racers, snapshot.currentLap || 1, snapshot.lapPhase || 0);

    // 14. Crisp pixel nitro speed lines
    if (nitroActive) {
      for (let i = 0; i < 14; i++) {
        const y = Math.round(((i * 89 + time * 240) % roadHeight) + roadTop);
        const x = Math.round(w - ((time * 2100 + i * 240) % (w + 260)));
        const len = 48 + (i % 3) * 28;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.28)' : track.accent;
        ctx.globalAlpha = i % 2 === 0 ? 1 : 0.28;
        ctx.fillRect(x, y, len, 2);
      }
      ctx.globalAlpha = 1;
    }

    // 15. Crisp stepped pixel bottom transition band into typing bar
    const fadeSteps = [
      { y: roadBottom + 6, h: 10, a: 0.35 },
      { y: roadBottom + 16, h: 12, a: 0.58 },
      { y: roadBottom + 28, h: 14, a: 0.78 },
      { y: roadBottom + 42, h: Math.max(0, h - (roadBottom + 42)), a: 0.96 },
    ];
    for (const st of fadeSteps) {
      if (st.h <= 0) continue;
      ctx.fillStyle = `rgba(7,10,16,${st.a})`;
      ctx.fillRect(0, st.y, w, st.h);
    }
  }

  drawPitWall(ctx, w, roadTop, scroll, track) {
    const wallH = 14;
    const wallY = roadTop - 6 - wallH;
    const panelW = 56;
    const offset = Math.round((scroll * 1.4) % (panelW * 2));

    // Catch-fence horizontal pixel wires behind pit wall
    ctx.fillStyle = 'rgba(210,226,245,0.14)';
    ctx.fillRect(0, wallY - 12, w, 2);
    ctx.fillRect(0, wallY - 7, w, 1);

    for (let x = -panelW * 2 - offset; x < w + panelW * 2; x += panelW) {
      const ix = Math.round(x);
      const isAlt = Math.floor((x + offset) / panelW) % 2 === 0;

      // Fence vertical stanchion
      ctx.fillStyle = 'rgba(180,198,224,0.24)';
      ctx.fillRect(ix, wallY - 14, 2, 14);

      // Concrete barrier panel
      ctx.fillStyle = isAlt ? '#1D2432' : '#252E3F';
      ctx.fillRect(ix, wallY, panelW, wallH);
      // Top bevel highlight & seam
      ctx.fillStyle = isAlt ? '#364257' : '#404D66';
      ctx.fillRect(ix, wallY, panelW, 2);
      ctx.fillStyle = '#0B0F17';
      ctx.fillRect(ix, wallY, 2, wallH);
      // Crisp sponsor accent stripe block
      ctx.fillStyle = isAlt ? track.accent : track.curbB;
      ctx.fillRect(ix + 8, wallY + 5, panelW - 16, 4);
      ctx.fillStyle = '#0B0F17';
      ctx.fillRect(ix + 14, wallY + 6, 4, 2);
      ctx.fillRect(ix + panelW - 18, wallY + 6, 4, 2);
    }
  }

  drawPixelChevron(ctx, x, y) {
    // Stair-stepped pixel chevron pointing right
    ctx.fillRect(x - 10, y - 9, 4, 3);
    ctx.fillRect(x - 6, y - 6, 4, 3);
    ctx.fillRect(x - 2, y - 3, 4, 3);
    ctx.fillRect(x + 2, y - 1, 4, 3);
    ctx.fillRect(x - 2, y + 1, 4, 3);
    ctx.fillRect(x - 6, y + 4, 4, 3);
    ctx.fillRect(x - 10, y + 7, 4, 3);
  }

  drawFinishArch(ctx, finishX, roadTop, roadBottom, roadHeight, track, time) {
    const sq = 12;
    const rows = Math.ceil((roadHeight - 16) / sq);
    // Checkered road line
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < 3; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#F3F6FA' : '#0D1017';
        ctx.fillRect(finishX + c * sq, roadTop + 8 + r * sq, sq, sq);
      }
    }

    // Crisp pixel arch support pillar (top & bottom)
    const pillarX = finishX + 12;
    ctx.fillStyle = '#18202E';
    ctx.fillRect(pillarX - 4, roadTop - 36, 12, 36);
    ctx.fillStyle = '#38465E';
    ctx.fillRect(pillarX - 2, roadTop - 36, 4, 36);
    ctx.fillStyle = '#18202E';
    ctx.fillRect(pillarX - 4, roadBottom, 12, 10);

    // Overhead checkered banner header
    const bannerX = finishX - 6;
    const bannerY = roadTop - 38;
    const bannerW = 48;
    const bannerH = 14;
    ctx.fillStyle = '#0D1017';
    ctx.fillRect(bannerX - 2, bannerY - 2, bannerW + 4, bannerH + 4);
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 6; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#F3F6FA' : '#121620';
        ctx.fillRect(bannerX + c * 8, bannerY + r * 7, 8, 7);
      }
    }
    // Blinking pixel start/finish gantry lights
    const blink = Math.floor(time * 6) % 2 === 0;
    ctx.fillStyle = blink ? track.accent : '#FFFFFF';
    ctx.fillRect(bannerX + 4, bannerY - 5, 6, 3);
    ctx.fillRect(bannerX + bannerW - 10, bannerY - 5, 6, 3);
  }

  drawTrackProps(ctx, w, roadTop, roadBottom, scroll, track, time) {
    // A. Distant spinning pixel wind turbines along the skyline ridge
    const turbPeriod = 460;
    const turbOffset = Math.round((scroll * 0.5) % turbPeriod);
    const bladeStep = Math.floor(time * 10) % 12;
    for (let x = -turbPeriod - turbOffset; x < w + turbPeriod; x += turbPeriod) {
      const tx = Math.round(x + 80);
      const baseY = roadTop - 18;
      const hubY = roadTop - 76;
      ctx.fillStyle = 'rgba(180,202,228,0.34)';
      ctx.fillRect(tx - 2, hubY, 4, baseY - hubY);
      ctx.fillStyle = 'rgba(230,242,255,0.52)';
      const baseAng = (bladeStep / 12) * Math.PI * 2;
      for (let b = 0; b < 3; b++) {
        const ang = baseAng + (b * Math.PI * 2) / 3;
        for (let r = 4; r <= 24; r += 4) {
          const bx = Math.round(tx + Math.cos(ang) * r);
          const by = Math.round(hubY + Math.sin(ang) * r);
          ctx.fillRect(bx - 2, by - 2, 4, 4);
        }
      }
      ctx.fillStyle = track.accent;
      ctx.fillRect(tx - 3, hubY - 3, 6, 6);
    }

    // B. Crisp pixel trackside props along the pit-wall edge
    const propPeriod = 220;
    const propOffset = Math.round((scroll * 1.4) % propPeriod);
    for (let x = -propPeriod - propOffset; x < w + propPeriod; x += propPeriod) {
      const ix = Math.round(x);
      const idx = Math.abs(Math.floor((x + scroll * 1.4) / propPeriod)) % 4;
      if (idx === 0) {
        // Stepped pixel traffic cone / bollard with gentle pixel sway
        const sway = Math.round(Math.sin(time * 6 + x * 0.01));
        const cx = ix + 14;
        const cy = roadTop - 6;
        ctx.fillStyle = '#141822';
        ctx.fillRect(cx - 7, cy - 3, 14, 3);
        ctx.fillStyle = '#FF6B1A';
        ctx.fillRect(cx - 5, cy - 7, 10, 4);
        ctx.fillStyle = '#F5F7FA';
        ctx.fillRect(cx - 4 + sway, cy - 10, 8, 3);
        ctx.fillStyle = '#FF6B1A';
        ctx.fillRect(cx - 2 + sway, cy - 14, 4, 4);
      } else if (idx === 1) {
        // Rotating pixel safety beacon (4-frame flash cross)
        const bx = ix + 18;
        const by = roadTop - 22;
        ctx.fillStyle = '#262F40';
        ctx.fillRect(bx - 2, by, 4, 16);
        const phase = Math.floor(time * 8 + x * 0.02) % 4;
        ctx.fillStyle = '#111622';
        ctx.fillRect(bx - 5, by - 5, 10, 10);
        if (phase === 0 || phase === 2) {
          ctx.fillStyle = track.accent;
          ctx.fillRect(bx - 8, by - 2, 16, 4);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(bx - 2, by - 2, 4, 4);
        } else {
          ctx.fillStyle = track.accent;
          ctx.fillRect(bx - 2, by - 8, 4, 16);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(bx - 2, by - 2, 4, 4);
        }
      } else if (idx === 2) {
        // Rotating pixel tire barrier stack
        const tx = ix + 24;
        const ty = roadTop - 13;
        const rot = Math.floor(time * 6) % 4;
        ctx.fillStyle = '#0D1017';
        ctx.fillRect(tx - 9, ty - 7, 18, 14);
        ctx.fillRect(tx - 7, ty - 9, 14, 18);
        ctx.fillStyle = '#2B3445';
        ctx.fillRect(tx - 5, ty - 5, 10, 10);
        ctx.fillStyle = track.curbA;
        if (rot % 2 === 0) {
          ctx.fillRect(tx - 2, ty - 9, 4, 4);
          ctx.fillRect(tx - 2, ty + 5, 4, 4);
        } else {
          ctx.fillRect(tx - 9, ty - 2, 4, 4);
          ctx.fillRect(tx + 5, ty - 2, 4, 4);
        }
        ctx.fillStyle = '#E6ECF5';
        ctx.fillRect(tx - 2, ty - 2, 4, 4);
      } else {
        // Waving pixel checkered marshal flag
        const fx = ix + 12;
        const fy = roadTop - 32;
        ctx.fillStyle = '#CFD8E8';
        ctx.fillRect(fx, fy, 2, 26);
        const wave = Math.round(Math.sin(time * 10 + x) * 2);
        for (let r = 0; r < 3; r++) {
          for (let c = 0; c < 4; c++) {
            ctx.fillStyle = (r + c) % 2 === 0 ? '#F3F6FA' : '#0C0F16';
            ctx.fillRect(fx + 2 + c * 4, fy + r * 4 + (c > 1 ? wave : 0), 4, 4);
          }
        }
      }
    }

    // C. Bottom-edge pixel hazard marker blocks
    const botPeriod = 160;
    const botOffset = Math.round((scroll * 1.4) % botPeriod);
    for (let x = -botPeriod - botOffset; x < w + botPeriod; x += botPeriod) {
      const ix = Math.round(x);
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(ix, roadBottom + 2, 16, 4);
      ctx.fillStyle = track.curbA;
      ctx.globalAlpha = 0.35;
      ctx.fillRect(ix + 16, roadBottom + 2, 8, 4);
      ctx.globalAlpha = 1;
    }
  }

  getCircuitPath(trackId) {
    const shapes = {
      'neon-expressway': [
        [0.14, 0.72], [0.42, 0.72], [0.58, 0.56], [0.72, 0.24], [0.88, 0.28],
        [0.86, 0.62], [0.68, 0.78], [0.48, 0.44], [0.24, 0.26], [0.10, 0.42],
      ],
      'redline-canyon': [
        [0.14, 0.78], [0.72, 0.78], [0.88, 0.58], [0.76, 0.26], [0.58, 0.34],
        [0.52, 0.58], [0.36, 0.58], [0.32, 0.22], [0.14, 0.28],
      ],
      'frostbite-pass': [
        [0.16, 0.76], [0.54, 0.80], [0.84, 0.62], [0.86, 0.30], [0.64, 0.20],
        [0.44, 0.38], [0.28, 0.26], [0.12, 0.46],
      ],
      'harbor-overdrive': [
        [0.12, 0.68], [0.34, 0.80], [0.74, 0.76], [0.88, 0.54], [0.82, 0.26],
        [0.62, 0.22], [0.48, 0.42], [0.32, 0.28], [0.16, 0.36],
      ],
      'apex-grand-prix': [
        [0.12, 0.74], [0.78, 0.74], [0.88, 0.56], [0.80, 0.24], [0.46, 0.24],
        [0.34, 0.36], [0.16, 0.34], [0.10, 0.54],
      ],
    };
    return shapes[trackId] || shapes['apex-grand-prix'];
  }

  sampleCircuitPoint(pts, t) {
    const n = pts.length;
    const wrapped = ((t % 1) + 1) % 1;
    const f = wrapped * n;
    const i0 = Math.floor(f) % n;
    const i1 = (i0 + 1) % n;
    const alpha = f - Math.floor(f);
    return {
      x: pts[i0][0] + (pts[i1][0] - pts[i0][0]) * alpha,
      y: pts[i0][1] + (pts[i1][1] - pts[i0][1]) * alpha,
    };
  }

  drawCircuitMiniMap(ctx, w, track, racers, currentLap) {
    const mw = 192;
    const mh = 112;
    const mx = w - mw - 18;
    const my = 48;
    const cx = mx + mw / 2;
    const cy = my + mh / 2 + 7;
    const rx = 68;
    const ry = 31;

    ctx.save();
    // Clean transparent oval mini-map — no shaded box or border

    // Outer & inner oval track surface (clean stationary stadium oval loop)
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.strokeStyle = '#242d3e';
    ctx.lineWidth = 12;
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.strokeStyle = '#7585a3';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Dashed center racing line
    ctx.save();
    ctx.setLineDash([5, 6]);
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(240,245,255,0.28)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    // Fixed checkered start/finish line at bottom center of oval (angle = PI/2)
    const sx = cx;
    const sy = cy + ry;
    ctx.fillStyle = '#f5f7fa';
    ctx.fillRect(Math.round(sx - 3), Math.round(sy - 7), 6, 14);
    ctx.fillStyle = '#ff2e4c';
    ctx.fillRect(Math.round(sx - 1), Math.round(sy - 7), 2, 14);

    // Header showing pure lap count (no time!)
    ctx.font = '700 8px "Silkscreen", monospace';
    ctx.fillStyle = '#f0f5ff';
    ctx.textAlign = 'left';
    ctx.fillText(`OVAL · LAP ${Math.min(3, Math.max(1, currentLap))}/3`, mx + 8, my + 12);

    // Plot ALL racers smoothly clockwise around the oval strictly by typed lapProgress (0..1)
    const palette = ['#ffd600', '#00d2be', '#ff8000', '#e8eef5', '#b4c2cf'];
    racers.forEach((r, idx) => {
      const t = ((r.lapProgress || 0) % 1 + 1) % 1;
      const angle = Math.PI / 2 - t * Math.PI * 2; // start at bottom center, move smoothly around oval
      const dx = Math.round(cx + Math.cos(angle) * rx);
      const dy = Math.round(cy + Math.sin(angle) * ry);
      const color = r.isPlayer ? '#ff2e4c' : palette[idx % palette.length];
      ctx.fillStyle = '#05070b';
      ctx.fillRect(dx - 5, dy - 5, 10, 10);
      ctx.fillStyle = color;
      ctx.fillRect(dx - 4, dy - 4, 8, 8);
      ctx.font = '700 7px "Silkscreen", monospace';
      ctx.fillStyle = r.isPlayer ? '#ff2e4c' : '#e8eef5';
      ctx.textAlign = 'center';
      ctx.fillText(String((r.name || '').slice(0, 3)).toUpperCase(), dx, dy - 7);
    });

    ctx.restore();
  }

  drawWeather(ctx, w, h, track, speedNorm, time) {
    ctx.save();
    for (const p of this.particles) {
      const px = Math.round(((p.x * w - time * (track.weather === 'rain' ? 380 : 150) * p.speed * (0.5 + speedNorm)) % w + w) % w);
      const py = Math.round(((p.y * h + time * (track.weather === 'rain' ? 420 : track.weather === 'snow' ? 48 : 16) * p.speed) % h + h) % h);
      ctx.globalAlpha = p.alpha;
      if (track.weather === 'rain') {
        // Crisp stepped diagonal pixel rain streak
        ctx.fillStyle = '#CBEAFF';
        ctx.fillRect(px, py, 2, 3);
        ctx.fillRect(px - 2, py + 3, 2, 3);
        ctx.fillRect(px - 4, py + 6, 2, 3);
      } else if (track.weather === 'snow') {
        ctx.fillStyle = '#FFFFFF';
        const s = p.size;
        ctx.fillRect(px, py, s, s);
      } else if (track.weather === 'dust') {
        ctx.fillStyle = '#FFC278';
        ctx.fillRect(px, py, p.size * 2, 2);
      } else if (track.weather === 'sparks') {
        ctx.fillStyle = (p.size === 4) ? '#FFD600' : '#FF7A18';
        ctx.fillRect(px, py, p.size, 2);
      } else {
        ctx.fillStyle = '#DCEBFF';
        ctx.fillRect(px, py, p.size * 3, 2);
      }
    }
    ctx.restore();
  }
}
