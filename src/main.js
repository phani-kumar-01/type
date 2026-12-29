import './styles.css';
import { CARS, TRACKS, getCarById, getTrackById } from './data/cars.js';
import { sound } from './game/audio.js';
import { RaceEngine } from './game/engine.js';
import { TrackRenderer } from './game/trackRenderer.js';

const app = document.getElementById('app');

let selectedTrackId = TRACKS[0].id;
let selectedCarId = CARS[7].id; // Start in the Red Bull RB20 — all 8 real F1 cars unlocked!
let soundEnabled = true;

let canvasEl = null;
let trackRenderer = null;
let engine = null;

// O(1) incremental typing DOM cache
let lastBuiltPassage = '';
let streamCharEls = [];
let lastActiveIdx = -1;
let lastErrorIdx = -1;
let lastTypedLen = 0;
let minimapDots = new Map();
let lastHudUpdate = 0;

function formatTime(sec) {
  const s = Math.max(0, sec || 0);
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${rem.toFixed(1).padStart(4, '0')}`;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function getSelectedPaint() {
  return getCarById(selectedCarId).defaultPaint;
}

function mountShell() {
  app.innerHTML = `
    <div class="app-shell">
      <canvas class="bg-canvas" id="race-canvas"></canvas>

      <header class="topbar" id="topbar">
        <div class="brand" id="brand-home">
          <div class="brand-mark">F1</div>
          <div class="brand-text">
            <span class="brand-title">TypeRush</span>
          </div>
        </div>

        <div class="bar-selectors">
          <select id="track-select" class="clean-select" aria-label="Circuit">
            ${TRACKS.map((t) => `<option value="${t.id}" ${t.id === selectedTrackId ? 'selected' : ''}>${escapeHtml(t.name)} (${t.lengthLabel})</option>`).join('')}
          </select>

          <select id="car-select" class="clean-select" aria-label="Formula 1 Car">
            ${CARS.map((c) => `<option value="${c.id}" ${c.id === selectedCarId ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}
          </select>
        </div>

        <div class="hud-profile">
          <button class="icon-btn active" id="toggle-sound" title="Toggle Sound" aria-label="Toggle Sound">🔊</button>
          <button class="primary-cta compact-cta" id="quick-race-btn">Race</button>
        </div>
      </header>

      <main class="main-stage" id="main-stage"></main>
    </div>
  `;

  canvasEl = document.getElementById('race-canvas');
  trackRenderer = new TrackRenderer(canvasEl);

  engine = new RaceEngine({
    onUpdate: (snap) => {
      if (trackRenderer) {
        trackRenderer.render(snap, performance.now() / 1000);
      }
      if (snap.phase === 'countdown' || snap.phase === 'racing') {
        updateLiveRaceDOM(snap);
      }
    },
    onCountdown: (num) => {
      const cd = document.getElementById('countdown-overlay');
      if (!cd) return;
      if (num > 0) {
        cd.innerHTML = `<div class="countdown-num">${num}</div>`;
      } else {
        cd.innerHTML = `<div class="countdown-num go">GO!</div>`;
        setTimeout(() => {
          const el = document.getElementById('countdown-overlay');
          if (el) el.innerHTML = '';
        }, 420);
      }
    },
    onFinish: (summary) => showResultsModal(summary),
  });

  document.getElementById('track-select')?.addEventListener('change', (e) => {
    selectedTrackId = e.target.value;
    startIdle();
    if (engine.phase === 'idle') renderLobbyDOM();
  });

  document.getElementById('car-select')?.addEventListener('change', (e) => {
    selectedCarId = e.target.value;
    startIdle();
    if (engine.phase === 'idle') renderLobbyDOM();
  });

  document.getElementById('brand-home')?.addEventListener('click', () => {
    removeResults();
    startIdle();
    renderLobbyDOM();
  });

  document.getElementById('toggle-sound')?.addEventListener('click', (e) => {
    soundEnabled = !soundEnabled;
    sound.setEnabled(soundEnabled);
    e.currentTarget.textContent = soundEnabled ? '🔊' : '🔇';
    e.currentTarget.classList.toggle('active', soundEnabled);
  });

  document.getElementById('quick-race-btn')?.addEventListener('click', () => {
    removeResults();
    startRace();
  });

  bindGlobalKeys();
  startIdle();
  renderLobbyDOM();
}

function startIdle() {
  engine.startIdlePreview({
    trackId: selectedTrackId,
    playerCarId: selectedCarId,
    playerPaintId: getSelectedPaint(),
    playerName: 'You',
  });
}

function removeResults() {
  document.getElementById('results-overlay')?.remove();
}

function renderLobbyDOM() {
  const stage = document.getElementById('main-stage');
  if (!stage) return;
  const track = getTrackById(selectedTrackId);
  const car = getCarById(selectedCarId);

  stage.innerHTML = `
    <div class="lobby-wrap">
      <div class="lobby-hero">
        <h1>${escapeHtml(track.name)}</h1>
        <p>${escapeHtml(car.name)} · ${track.lengthLabel} · Press <kbd>Enter</kbd> or hit Race</p>
      </div>

      <div class="lobby-deck minimal-deck">
        <div class="track-strip">
          ${TRACKS.map(
            (t) => `
              <button class="track-card ${t.id === selectedTrackId ? 'selected' : ''}" data-track="${t.id}" style="--track-accent:${t.accent}">
                <div class="track-swatch" style="background:linear-gradient(90deg, ${t.accent}, ${t.skyBot})"></div>
                <div class="track-name">${escapeHtml(t.name)}</div>
                <div class="track-meta"><span>${t.lengthLabel}</span><span>${t.targetWords}w</span></div>
              </button>
            `
          ).join('')}
        </div>
        <button class="primary-cta" id="start-race-btn" style="align-self:flex-end">Start Race</button>
      </div>
    </div>
  `;

  stage.querySelectorAll('[data-track]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedTrackId = btn.getAttribute('data-track');
      const sel = document.getElementById('track-select');
      if (sel) sel.value = selectedTrackId;
      startIdle();
      renderLobbyDOM();
    });
  });

  document.getElementById('start-race-btn')?.addEventListener('click', startRace);
}

function startRace() {
  removeResults();
  lastBuiltPassage = '';
  engine.setup({
    trackId: selectedTrackId,
    difficultyId: 'street',
    category: 'racing',
    customText: '',
    mode: 'battle',
    playerCarId: selectedCarId,
    playerPaintId: getSelectedPaint(),
    playerName: 'You',
  });
  renderActiveRaceDOM();
}

function renderActiveRaceDOM() {
  const stage = document.getElementById('main-stage');
  if (!stage) return;
  const track = getTrackById(selectedTrackId);
  const snap = engine.getSnapshot();

  stage.innerHTML = `
    <div class="race-stage">
      <div class="minimap-bar">
        <span class="minimap-label">${escapeHtml(track.name)}</span>
        <div class="minimap-track" id="minimap-track">
          <div class="minimap-progress-fill" id="minimap-fill" style="width:0%"></div>
        </div>
        <span class="minimap-label" id="minimap-pct">0%</span>
      </div>

      <div class="countdown-overlay" id="countdown-overlay"></div>

      <section class="typing-deck">
        <div class="telemetry-strip">
          <div class="tele-metrics">
            <div class="tele-item"><span class="tele-val cyan" id="hud-wpm">0</span><span class="tele-lbl">WPM</span></div>
            <div class="tele-item"><span class="tele-val emerald" id="hud-acc">100%</span><span class="tele-lbl">ACC</span></div>
            <div class="tele-item"><span class="tele-val gold" id="hud-place">1/${snap.totalRacers}</span><span class="tele-lbl">POS</span></div>
            <div class="tele-item"><span class="tele-val" id="hud-time">0:00.0</span><span class="tele-lbl">TIME</span></div>
          </div>

          <div class="nitro-control">
            <div class="nitro-bar-wrap"><div class="nitro-bar-fill" id="nitro-fill" style="width:20%"></div></div>
            <button class="nitro-btn" id="nitro-btn" disabled>Nitro [Tab]</button>
            <button class="secondary-cta" id="quit-race-btn" style="padding:5px 12px;font-size:11px">Back</button>
          </div>
        </div>

        <div class="scroll-stream-viewport" id="stream-viewport">
          <div class="scroll-stream-text" id="stream-text"></div>
        </div>
      </section>
    </div>
  `;

  document.getElementById('nitro-btn')?.addEventListener('click', () => engine.activateNitro());
  document.getElementById('quit-race-btn')?.addEventListener('click', () => {
    startIdle();
    renderLobbyDOM();
  });

  renderStreamText(snap);
  updateLiveRaceDOM(snap);
}

function buildStreamOnce(passage) {
  const container = document.getElementById('stream-text');
  if (!container) return;
  const frag = document.createDocumentFragment();
  streamCharEls = new Array(passage.length);
  for (let i = 0; i < passage.length; i++) {
    const span = document.createElement('span');
    span.className = 'ch';
    span.textContent = passage[i];
    streamCharEls[i] = span;
    frag.appendChild(span);
  }
  container.textContent = '';
  container.appendChild(frag);
  lastBuiltPassage = passage;
  lastActiveIdx = -1;
  lastErrorIdx = -1;
  lastTypedLen = 0;
}

function renderStreamText(snap) {
  const container = document.getElementById('stream-text');
  if (!container) return;

  if (snap.passage !== lastBuiltPassage || streamCharEls.length !== snap.passage.length) {
    buildStreamOnce(snap.passage);
  }

  const typedLen = snap.typed.length;
  const errIdx = snap.errorIndex;

  if (typedLen > lastTypedLen) {
    for (let i = lastTypedLen; i < typedLen; i++) {
      const el = streamCharEls[i];
      if (el) el.className = snap.passage[i] === ' ' ? 'ch done done-space' : 'ch done';
    }
  } else if (typedLen < lastTypedLen) {
    for (let i = typedLen; i < lastTypedLen; i++) {
      const el = streamCharEls[i];
      if (el) el.className = 'ch';
    }
  }
  lastTypedLen = typedLen;

  if (lastActiveIdx >= 0 && lastActiveIdx !== typedLen && lastActiveIdx >= typedLen) {
    const prev = streamCharEls[lastActiveIdx];
    if (prev && prev.className.includes('active')) prev.className = 'ch';
  }
  if (lastErrorIdx >= 0 && lastErrorIdx !== errIdx && lastErrorIdx >= typedLen) {
    const prev = streamCharEls[lastErrorIdx];
    if (prev) prev.className = lastErrorIdx === typedLen ? 'ch active' : 'ch';
  }

  if (errIdx >= 0 && streamCharEls[errIdx]) {
    streamCharEls[errIdx].className = 'ch error';
  } else if (typedLen < streamCharEls.length && streamCharEls[typedLen]) {
    streamCharEls[typedLen].className = 'ch active';
  }

  const scrollTarget = errIdx >= 0 ? streamCharEls[errIdx] : streamCharEls[typedLen];
  if (scrollTarget && (typedLen !== lastActiveIdx || errIdx !== lastErrorIdx)) {
    const viewport = document.getElementById('stream-viewport');
    if (viewport) {
      const targetTop = scrollTarget.offsetTop - viewport.clientHeight * 0.34;
      viewport.scrollTop = Math.max(0, targetTop);
    }
  }

  lastActiveIdx = typedLen;
  lastErrorIdx = errIdx;
}

function updateLiveRaceDOM(snap) {
  renderStreamText(snap);

  const now = performance.now();
  if (now - lastHudUpdate < 70 && snap.phase === 'racing') return;
  lastHudUpdate = now;

  const wpmEl = document.getElementById('hud-wpm');
  if (!wpmEl) return;

  wpmEl.textContent = String(snap.wpm);
  document.getElementById('hud-acc').textContent = `${snap.accuracy}%`;
  document.getElementById('hud-place').textContent = `${snap.place}/${snap.totalRacers}`;
  document.getElementById('hud-time').textContent = formatTime(snap.elapsed);

  const nitroFill = document.getElementById('nitro-fill');
  const nitroBtn = document.getElementById('nitro-btn');
  if (nitroFill) {
    nitroFill.style.width = `${snap.playerNitroActive ? 100 : Math.round(snap.nitro)}%`;
    nitroFill.classList.toggle('active', snap.playerNitroActive);
  }
  if (nitroBtn) {
    const ready = !snap.playerNitroActive && snap.nitro >= 35;
    nitroBtn.disabled = !ready;
    nitroBtn.classList.toggle('ready', ready);
    nitroBtn.textContent = snap.playerNitroActive ? 'BOOST!' : `Nitro ${Math.round(snap.nitro)}%`;
  }

  const pct = Math.round(snap.playerProgress * 100);
  const fill = document.getElementById('minimap-fill');
  const pctEl = document.getElementById('minimap-pct');
  if (fill) fill.style.width = `${pct}%`;
  if (pctEl) pctEl.textContent = `${pct}%`;

  const mmTrack = document.getElementById('minimap-track');
  if (mmTrack) {
    if (minimapDots.size !== snap.racers.length || !mmTrack.contains(minimapDots.values().next().value)) {
      mmTrack.querySelectorAll('.minimap-dot').forEach((n) => n.remove());
      minimapDots.clear();
      snap.racers.forEach((r) => {
        const dot = document.createElement('div');
        dot.className = `minimap-dot ${r.isPlayer ? 'player' : ''}`;
        if (!r.isPlayer) dot.style.background = '#ff7a18';
        dot.title = r.name;
        mmTrack.appendChild(dot);
        minimapDots.set(r.id, dot);
      });
    }
    snap.racers.forEach((r) => {
      const dot = minimapDots.get(r.id);
      if (dot) dot.style.left = `${Math.min(100, Math.max(0, r.progress * 100))}%`;
    });
  }
}

function showResultsModal(res) {
  removeResults();
  const suffix = res.place === 1 ? '1st' : res.place === 2 ? '2nd' : res.place === 3 ? '3rd' : `${res.place}th`;
  const overlay = document.createElement('div');
  overlay.className = 'results-overlay';
  overlay.id = 'results-overlay';
  overlay.innerHTML = `
    <div class="results-card">
      <div class="results-head">
        <div>
          <div class="results-place ${res.place === 1 ? 'win' : ''}">${suffix} Place</div>
          <div style="color:var(--text-dim);font-size:13px;margin-top:2px">
            ${escapeHtml(getTrackById(res.trackId).name)} · ${res.wpm} WPM · ${res.accuracy}% Acc · ${formatTime(res.elapsed)}
          </div>
        </div>
      </div>

      <div class="data-table-wrap">
        <table class="data-table">
          <thead><tr><th>Pos</th><th>Driver</th><th>Car</th><th>WPM</th><th>Finish</th></tr></thead>
          <tbody>
            ${res.standings
              .map(
                (r) => `
                  <tr class="${r.isPlayer ? 'is-player' : ''}">
                    <td style="font-family:var(--font-mono);font-weight:700">#${r.place}</td>
                    <td>${escapeHtml(r.name)}</td>
                    <td style="color:var(--text-dim)">${escapeHtml(getCarById(r.carId).name)}</td>
                    <td style="font-family:var(--font-mono)">${r.wpm}</td>
                    <td style="font-family:var(--font-mono)">${r.finishTime != null ? formatTime(r.finishTime) : `${Math.round(r.progress * 100)}%`}</td>
                  </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>

      <div class="results-actions">
        <button class="secondary-cta" id="res-lobby">Tracks</button>
        <button class="primary-cta" id="res-rematch">Race Again</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  document.getElementById('res-lobby')?.addEventListener('click', () => {
    removeResults();
    startIdle();
    renderLobbyDOM();
  });
  document.getElementById('res-rematch')?.addEventListener('click', () => {
    removeResults();
    startRace();
  });
}

function bindGlobalKeys() {
  window.addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (engine.phase === 'idle' && e.key === 'Enter') {
      e.preventDefault();
      startRace();
      return;
    }

    if (engine.phase === 'finished' && e.key === 'Enter') {
      e.preventDefault();
      startRace();
      return;
    }

    if (engine.phase === 'countdown' || engine.phase === 'racing') {
      if (e.key === 'Escape') {
        e.preventDefault();
        startIdle();
        renderLobbyDOM();
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        engine.activateNitro();
        return;
      }
      if (e.key === 'Backspace') {
        e.preventDefault();
        engine.handleInput('BACKSPACE');
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.length === 1) {
        e.preventDefault();
        engine.handleInput(e.key);
      }
    }
  });
}

mountShell();
