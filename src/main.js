import { io } from 'socket.io-client';
import './styles.css';
import { CARS, getCarById, getTrackById } from './data/cars.js';
import { sound } from './game/audio.js';
import { drawCar } from './game/carRenderer.js';
import { TrackRenderer } from './game/trackRenderer.js';

document.body.classList.add('player-lock');

const app = document.getElementById('app');
const SERVER_URL = (import.meta.env.VITE_SERVER_URL || '').trim().replace(/\/+$/, '');
const socket = SERVER_URL ? io(SERVER_URL, { withCredentials: true }) : io();

// Persistent device token (enforces 1 device per roll number)
function getDeviceToken() {
  let tok = localStorage.getItem('tr_device_token');
  if (!tok) {
    tok = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    localStorage.setItem('tr_device_token', tok);
  }
  return tok;
}

const state = {
  screen: 'roll', // roll | confirm | unknown_name | pending | car | lobby | race | waiting_round | result | spectator | removed
  roll: localStorage.getItem('tr_roll') || '',
  name: '',
  username: '',
  carIndex: 0,
  deviceToken: getDeviceToken(),
  joinedCount: 0,
  error: '',
  // Race state
  heatId: null,
  roundNumber: 0,
  heatNumber: 0,
  stageLabel: 'Round 1',
  trackId: 'neon-expressway',
  text: '',
  correctChars: 0,
  errorActive: false,
  tapeCharW: 0,
  tapeScrollX: 0,
  streak: 0,
  wrongStreak: 0,
  retroBoost: false,
  blastTimer: 0,
  popups: [], // { text, color, ox, rise, life }
  startTimeMs: 0,
  endTimeMs: 0,
  durationMs: 120_000,
  serverOffsetMs: 0,
  lastKeyAt: 0,
  phase: 'idle', // countdown | running | finished
  racers: [], // [{ roll, username, carId, lane, correctChars, wpm, errorActive }]
  smoothProgress: new Map(), // roll -> smoothed visual progress
  wheelSpin: new Map(), // roll -> spin angle
  soundEnabled: localStorage.getItem('tr_muted') !== '1',
  disconnected: false,
  blurred: false,
  availableHeats: [],
  watchingHeatId: null,
  // Result
  result: null,
};

sound.setEnabled(state.soundEnabled);

let raceRafId = null;
let carouselRafId = null;
let currentRenderer = null;
let lastFrameTs = 0;

function stopLoops() {
  if (raceRafId) {
    cancelAnimationFrame(raceRafId);
    raceRafId = null;
  }
  if (carouselRafId) {
    cancelAnimationFrame(carouselRafId);
    carouselRafId = null;
  }
  if (currentRenderer) {
    currentRenderer.destroy();
    currentRenderer = null;
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatClock(ms) {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/* ---- Socket Events ---- */
socket.on('connect', () => {
  state.disconnected = false;
  updateRaceBadges();
  if (state.roll) {
    socket.emit('player:reconnect', { roll: state.roll, deviceToken: state.deviceToken }, (res) => {
      if (!res?.ok) return;
      state.name = res.player.name;
      state.username = res.player.username;
      const carIdx = CARS.findIndex((c) => c.id === res.player.carId);
      if (carIdx >= 0) state.carIndex = carIdx;
      state.serverOffsetMs = (res.serverTimeMs || Date.now()) - Date.now();
      state.availableHeats = res.availableHeats || [];

      if (res.activeHeat && res.text && res.player.status === 'racing') {
        enterRaceState(res.activeHeat, res.text);
      } else if (res.player.status === 'pending_approval') {
        state.screen = 'pending';
        render();
      } else if (res.player.isLate || res.player.status === 'spectator') {
        state.screen = 'spectator';
        if (res.activeHeat) {
          state.racers = res.activeHeat.players;
          state.trackId = res.activeHeat.trackId || 'neon-expressway';
          state.stageLabel = res.activeHeat.stageLabel || 'Round 1';
          state.startTimeMs = res.activeHeat.startTimeMs || Date.now();
          state.endTimeMs = res.activeHeat.endTimeMs || Date.now();
          state.phase = res.activeHeat.status;
          state.watchingHeatId = res.activeHeat.id;
        }
        render();
      } else if (res.player.status === 'eliminated') {
        state.screen = 'result';
        state.result = res.lastResult
          ? { ...res.lastResult, outcome: 'eliminated' }
          : state.result || { position: '-', qualified: false, outcome: 'eliminated' };
        render();
      } else if (res.player.status === 'lobby' || res.player.status === 'qualified') {
        state.screen = 'lobby';
        render();
      }
    });
  }
});

socket.on('disconnect', () => {
  state.disconnected = true;
  updateRaceBadges();
});

function updateRaceBadges() {
  const tape = document.getElementById('tape-box');
  if (tape) {
    tape.classList.toggle('is-blurred', state.blurred || state.disconnected);
  }
  const flag = document.getElementById('focus-cue');
  if (flag) {
    if (state.disconnected) {
      flag.textContent = 'RECONNECTING…';
      flag.style.display = 'inline-flex';
    } else if (state.blurred) {
      flag.textContent = 'CLICK TO FOCUS';
      flag.style.display = 'inline-flex';
    } else {
      flag.style.display = 'none';
    }
  }
}

window.addEventListener('blur', () => {
  state.blurred = true;
  updateRaceBadges();
});

window.addEventListener('focus', () => {
  state.blurred = false;
  updateRaceBadges();
});

socket.on('lobby:count', ({ joinedCount }) => {
  state.joinedCount = joinedCount;
  const el = document.getElementById('lobby-count');
  if (el) el.textContent = String(joinedCount);
});

socket.on('player:approved', ({ status }) => {
  state.screen = status === 'spectator' ? 'spectator' : 'car';
  render();
});

socket.on('player:removed', () => {
  localStorage.removeItem('tr_roll');
  state.roll = '';
  state.screen = 'removed';
  render();
});

socket.on('heat:countdown', (data) => {
  state.serverOffsetMs = (data.serverTimeMs || Date.now()) - Date.now();
  enterRaceState(
    {
      id: data.heatId,
      roundNumber: data.roundNumber,
      heatNumber: data.heatNumber,
      stageLabel: data.stageLabel || `Round ${data.roundNumber}`,
      trackId: data.trackId || 'neon-expressway',
      startTimeMs: data.startTimeMs,
      endTimeMs: data.endTimeMs,
      status: 'countdown',
      players: data.players,
    },
    data.text
  );
  sound.playCountdown(false);
});

socket.on('heat:start', (data) => {
  state.phase = 'running';
  state.startTimeMs = data.startTimeMs;
  state.endTimeMs = data.endTimeMs;
  state.serverOffsetMs = (data.serverTimeMs || Date.now()) - Date.now();
  sound.playCountdown(true);
  const cd = document.getElementById('countdown-el');
  if (cd) cd.style.display = 'none';
});

socket.on('heat:tick', (heat) => {
  state.racers = heat.players || [];
  state.phase = heat.status;
  if (heat.startTimeMs) state.startTimeMs = heat.startTimeMs;
  if (heat.endTimeMs) state.endTimeMs = heat.endTimeMs;

  if (state.screen === 'race') {
    const me = state.racers.find((r) => r.roll === state.roll);
    if (me) {
      const idleMs = Date.now() - (state.lastKeyAt || 0);
      // Reconcile server-verified state promptly if server rejected keys or client drifted while idle
      const countDrifted = me.correctChars < state.correctChars - 1 || state.correctChars === 0;
      const errDesynced = idleMs > 450 && Boolean(me.errorActive) !== Boolean(state.errorActive);
      if (countDrifted || errDesynced) {
        state.correctChars = me.correctChars;
        state.errorActive = Boolean(me.errorActive);
        updateTape();
      }
    }
    updateClock();
  } else if (state.screen === 'spectator') {
    updateClock();
  }
});

socket.on('heat:waiting_round', () => {
  state.phase = 'finished';
  state.screen = 'waiting_round';
  stopLoops();
  sound.playFinish(false);
  render();
});

socket.on('race:result', (res) => {
  state.phase = 'finished';
  state.result = res;
  state.screen = 'result';
  stopLoops();
  sound.playFinish(Boolean(res.qualified));
  render();
});

function enterRaceState(heat, text) {
  stopLoops();
  state.heatId = heat.id;
  state.roundNumber = heat.roundNumber;
  state.heatNumber = heat.heatNumber;
  state.stageLabel = heat.stageLabel || `Round ${heat.roundNumber}`;
  state.trackId = heat.trackId || 'neon-expressway';
  state.text = text;
  state.startTimeMs = heat.startTimeMs || Date.now();
  state.endTimeMs = heat.endTimeMs || Date.now() + 120_000;
  state.durationMs = Math.max(1000, state.endTimeMs - state.startTimeMs);
  state.phase = heat.status || 'countdown';
  state.racers = heat.players || [];

  const me = state.racers.find((r) => r.roll === state.roll);
  state.correctChars = me ? me.correctChars : 0;
  state.errorActive = me ? Boolean(me.errorActive) : false;
  state.tapeCharW = 0;
  state.tapeScrollX = 0;
  state.streak = 0;
  state.wrongStreak = 0;
  state.retroBoost = false;
  state.blastTimer = 0;
  state.popups = [];

  // Reset visual car smoothing on fresh start / rerun so cars snap to start line
  state.smoothProgress.clear();
  state.wheelSpin.clear();

  state.screen = 'race';
  render();
}

function attachMuteButton() {
  const existing = document.getElementById('corner-mute');
  if (existing) existing.remove();
  const btn = document.createElement('button');
  btn.id = 'corner-mute';
  btn.className = 'corner-mute';
  btn.type = 'button';
  btn.title = 'Toggle sound';
  btn.textContent = state.soundEnabled ? 'SFX ON' : 'MUTE';
  btn.addEventListener('click', () => {
    state.soundEnabled = !state.soundEnabled;
    localStorage.setItem('tr_muted', state.soundEnabled ? '0' : '1');
    sound.setEnabled(state.soundEnabled);
    btn.textContent = state.soundEnabled ? 'SFX ON' : 'MUTE';
  });
  document.body.appendChild(btn);
}

/* ---- Render Views ---- */
function render() {
  stopLoops();

  if (state.screen === 'roll') {
    app.innerHTML = `
      <main class="screen">
        <form class="task-box" id="roll-form" autocomplete="off">
          <div class="brand-mark-min">TYPERUSH</div>
          <h1 class="title">Enter roll number</h1>
          <input class="field" id="roll-input" type="text" placeholder="e.g. 23CS001" value="${escapeHtml(state.roll)}" autocomplete="off" spellcheck="false" autofocus />
          <div class="error-msg">${escapeHtml(state.error)}</div>
          <button class="btn" type="submit">Continue</button>
        </form>
      </main>
    `;
    const input = document.getElementById('roll-input');
    input?.focus();
    document.getElementById('roll-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const roll = (input.value || '').trim().toUpperCase();
      if (!roll) {
        state.error = 'Enter your roll number.';
        render();
        return;
      }
      state.error = '';
      socket.emit('player:lookup', roll, (res) => {
        if (!res?.ok) {
          state.error = res?.error || 'Lookup failed.';
          render();
          return;
        }
        state.roll = res.roll;
        state.name = res.name || '';
        state.screen = res.found ? 'confirm' : 'unknown_name';
        render();
      });
    });
    return;
  }

  if (state.screen === 'confirm') {
    app.innerHTML = `
      <main class="screen">
        <div class="task-box">
          <div class="subtitle">${escapeHtml(state.roll)}</div>
          <h1 class="title">${escapeHtml(state.name)}</h1>
          <div class="error-msg">${escapeHtml(state.error)}</div>
          <div class="row-btns">
            <button class="btn btn-ghost" id="btn-back">Back</button>
            <button class="btn" id="btn-confirm">Confirm</button>
          </div>
        </div>
      </main>
    `;
    document.getElementById('btn-back')?.addEventListener('click', () => {
      state.error = '';
      state.screen = 'roll';
      render();
    });
    document.getElementById('btn-confirm')?.addEventListener('click', () => registerPlayer());
    return;
  }

  if (state.screen === 'unknown_name') {
    app.innerHTML = `
      <main class="screen">
        <form class="task-box" id="name-form" autocomplete="off">
          <div class="subtitle">${escapeHtml(state.roll)}</div>
          <h1 class="title">Enter your name</h1>
          <input class="field" id="name-input" type="text" placeholder="Full name" value="${escapeHtml(state.name)}" autocomplete="off" autofocus />
          <div class="error-msg">${escapeHtml(state.error)}</div>
          <div class="row-btns">
            <button class="btn btn-ghost" type="button" id="btn-back">Back</button>
            <button class="btn" type="submit">Request Approval</button>
          </div>
        </form>
      </main>
    `;
    document.getElementById('btn-back')?.addEventListener('click', () => {
      state.error = '';
      state.screen = 'roll';
      render();
    });
    document.getElementById('name-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      state.name = (document.getElementById('name-input')?.value || '').trim();
      if (!state.name) {
        state.error = 'Enter your name.';
        render();
        return;
      }
      registerPlayer();
    });
    return;
  }

  if (state.screen === 'pending') {
    app.innerHTML = `
      <main class="screen">
        <div class="task-box">
          <h1 class="title">${escapeHtml(state.name)}</h1>
          <p class="subtitle">Waiting for admin approval</p>
        </div>
      </main>
    `;
    return;
  }

  if (state.screen === 'car') {
    const car = CARS[state.carIndex];
    app.innerHTML = `
      <main class="screen">
        <div class="task-box" style="width:min(600px,100%)">
          <h1 class="title">Choose a car</h1>
          <div class="carousel-wrap">
            <button class="arrow-btn" id="car-prev" aria-label="Previous car">&lt;</button>
            <canvas class="carousel-canvas" id="car-preview"></canvas>
            <button class="arrow-btn" id="car-next" aria-label="Next car">&gt;</button>
          </div>
          <div class="car-label">${escapeHtml(car.name)}</div>
          <button class="btn" id="car-ready">Ready</button>
        </div>
      </main>
    `;
    document.getElementById('car-prev')?.addEventListener('click', () => {
      state.carIndex = (state.carIndex - 1 + CARS.length) % CARS.length;
      render();
    });
    document.getElementById('car-next')?.addEventListener('click', () => {
      state.carIndex = (state.carIndex + 1) % CARS.length;
      render();
    });
    document.getElementById('car-ready')?.addEventListener('click', () => {
      const chosen = CARS[state.carIndex];
      socket.emit('player:selectCar', { carId: chosen.id }, () => {
        state.screen = 'lobby';
        render();
      });
    });
    startCarouselPreview(car.id);
    return;
  }

  if (state.screen === 'lobby') {
    app.innerHTML = `
      <main class="screen">
        <div class="task-box">
          <div class="brand-mark-min">${escapeHtml(state.username || state.roll)}</div>
          <div class="count-big" id="lobby-count">${state.joinedCount}</div>
          <p class="subtitle"><span class="pulse-dot"></span>Waiting for start</p>
        </div>
      </main>
    `;
    return;
  }

  if (state.screen === 'spectator') {
    const heatBtns = state.availableHeats
      .map(
        (h) =>
          `<button class="spec-heat-btn ${state.watchingHeatId === h.id ? 'active' : ''}" data-watch="${h.id}">H${h.heatNumber}</button>`
      )
      .join('');
    app.innerHTML = `
      <main class="race-screen">
        <div class="track-wrap">
          <canvas class="race-canvas" id="race-canvas"></canvas>
        </div>
        <div class="timer-wrap">
          <div class="stage-micro">${escapeHtml(state.stageLabel)} · SPECTATING</div>
          <div class="timer-display" id="timer-el">LIVE</div>
          ${heatBtns ? `<div class="spec-switcher">${heatBtns}</div>` : ''}
        </div>
        <div class="spectator-bar">CONTEST IN PROGRESS</div>
      </main>
    `;
    app.querySelectorAll('[data-watch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const hid = Number(btn.getAttribute('data-watch'));
        socket.emit('spectator:watchHeat', hid, (res) => {
          if (!res?.ok) return;
          state.watchingHeatId = hid;
          state.smoothProgress.clear();
          state.wheelSpin.clear();
          state.racers = res.heat.players || [];
          state.trackId = res.heat.trackId || 'neon-expressway';
          state.stageLabel = res.heat.stageLabel || 'Round 1';
          state.phase = res.heat.status;
          render();
        });
      });
    });
    if (!state.availableHeats.length) {
      socket.emit('spectator:listHeats', (res) => {
        if (res?.heats?.length) {
          state.availableHeats = res.heats;
          state.watchingHeatId = state.watchingHeatId || res.heats[0].id;
          render();
        }
      });
    }
    startTrackLoop();
    return;
  }

  if (state.screen === 'waiting_round') {
    app.innerHTML = `
      <main class="screen">
        <div class="task-box">
          <h1 class="title">Heat finished</h1>
          <p class="subtitle">Waiting for other heats</p>
        </div>
      </main>
    `;
    return;
  }

  if (state.screen === 'result') {
    const r = state.result || {};
    const statusText = r.champion
      ? 'Champion'
      : r.outcome === 'rematch'
      ? 'Rematch'
      : r.qualified
      ? 'Qualified'
      : 'Eliminated';
    app.innerHTML = `
      <main class="screen">
        <div class="task-box">
          <div class="result-pos">#${r.position || '-'}</div>
          <div class="result-status ${r.qualified || r.outcome === 'rematch' ? '' : 'eliminated'}">${statusText}</div>
          ${
            r.wpm != null
              ? `<div class="result-stats">${Math.round(Number(r.wpm) || 0)} WPM · ${Number(r.accuracy ?? 100).toFixed(1)}% ACC · ${r.correctChars ?? 0} CH</div>`
              : ''
          }
          <p class="subtitle">${r.qualified || r.outcome === 'rematch' ? 'Waiting for next round' : 'Thank you for racing'}</p>
        </div>
      </main>
    `;
    return;
  }

  if (state.screen === 'removed') {
    app.innerHTML = `
      <main class="screen">
        <div class="task-box">
          <h1 class="title">Removed</h1>
          <p class="subtitle">Ask the admin if this was a mistake</p>
          <button class="btn btn-ghost" id="btn-rejoin">Start over</button>
        </div>
      </main>
    `;
    document.getElementById('btn-rejoin')?.addEventListener('click', () => {
      state.screen = 'roll';
      render();
    });
    return;
  }

  if (state.screen === 'race') {
    const trackInfo = getTrackById(state.trackId);
    const stageLine = `${state.stageLabel} · Heat ${state.heatNumber} · LAP 1/3 · ${trackInfo.name}`;
    // Strictly: stage micro-label + timer, up to 5 cars on track, and 1 line of text
    app.innerHTML = `
      <main class="race-screen">
        <div class="timer-wrap">
          <div class="stage-micro" id="stage-micro-el">${escapeHtml(stageLine)}</div>
          <div class="timer-row">
            <div class="timer-display" id="timer-el">${formatClock(state.durationMs)}</div>
            <div class="timer-wpm" id="wpm-el">0 WPM</div>
          </div>
          <div class="timer-bar"><div class="timer-bar-fill" id="timer-bar-fill"></div></div>
        </div>

        <div class="track-wrap">
          <canvas class="race-canvas" id="race-canvas"></canvas>
          <div class="countdown-big" id="countdown-el" style="display:${state.phase === 'countdown' ? 'grid' : 'none'}">3</div>
        </div>

        <div class="tape-box" id="tape-box">
          <div class="tape-anchor"></div>
          <div class="tape-line" id="tape-line"></div>
          <span class="focus-cue" id="focus-cue" style="display:none">CLICK TO FOCUS</span>
          <input
            id="block-input"
            class="hidden-input"
            type="text"
            autocomplete="new-password"
            autocorrect="off"
            autocapitalize="off"
            spellcheck="false"
          />
        </div>
      </main>
    `;

    // Block paste, drop, and autofill
    const blockInput = document.getElementById('block-input');
    const tapeBox = document.getElementById('tape-box');
    const block = (e) => e.preventDefault();
    blockInput?.addEventListener('paste', block);
    blockInput?.addEventListener('drop', block);
    blockInput?.addEventListener('copy', block);
    blockInput?.addEventListener('cut', block);
    tapeBox?.addEventListener('click', () => blockInput?.focus());
    tapeBox?.addEventListener('paste', block);
    tapeBox?.addEventListener('contextmenu', block);

    updateTape();
    updateClock();
    updateRaceBadges();
    startTrackLoop();
    blockInput?.focus();
  }
}

function registerPlayer() {
  const chosenCar = CARS[state.carIndex]?.id || CARS[0].id;
  socket.emit(
    'player:register',
    {
      roll: state.roll,
      name: state.name,
      deviceToken: state.deviceToken,
      carId: chosenCar,
    },
    (res) => {
      if (!res?.ok) {
        state.error = res?.error || 'Could not join.';
        render();
        return;
      }
      localStorage.setItem('tr_roll', res.player.roll);
      state.roll = res.player.roll;
      state.name = res.player.name;
      state.username = res.player.username;
      state.error = '';

      if (res.activeHeat && res.text && res.player.status === 'racing') {
        enterRaceState(res.activeHeat, res.text);
      } else if (res.player.status === 'pending_approval') {
        state.screen = 'pending';
        render();
      } else if (res.player.isLate || res.player.status === 'spectator') {
        state.screen = 'spectator';
        if (res.activeHeat) state.racers = res.activeHeat.players || [];
        render();
      } else {
        state.screen = 'car';
        render();
      }
    }
  );
}

/* ---- Car Carousel Preview (reuses drawCar) ---- */
function startCarouselPreview(carId) {
  const canvas = document.getElementById('car-preview');
  if (!canvas) return;
  let last = performance.now();
  let spin = 0;

  const frame = (ts) => {
    const dt = Math.min(0.05, (ts - last) / 1000);
    last = ts;
    spin += dt * 7;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = 340;
    const h = 150;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Minimal horizon line
    ctx.strokeStyle = '#232a38';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(20, 108);
    ctx.lineTo(w - 20, 108);
    ctx.stroke();

    drawCar(ctx, {
      x: w / 2,
      y: 86,
      scale: 1.55,
      carId,
      paintId: getCarById(carId).defaultPaint,
      wheelSpin: spin,
      bob: Math.sin(ts * 0.009) * 1.4,
      showHeadlights: false,
      time: ts / 1000,
    });

    carouselRafId = requestAnimationFrame(frame);
  };
  carouselRafId = requestAnimationFrame(frame);
}

/* ---- Single-Line Right-to-Left Scrolling Tape ---- */
function measureTapeCharWidth(line) {
  const probe = document.createElement('span');
  probe.textContent = '0000000000';
  probe.style.position = 'absolute';
  probe.style.visibility = 'hidden';
  probe.style.pointerEvents = 'none';
  line.appendChild(probe);
  const w = probe.getBoundingClientRect().width / 10;
  probe.remove();
  return w > 0 ? w : 18;
}

function updateTape() {
  const line = document.getElementById('tape-line');
  const box = document.getElementById('tape-box');
  if (!line || !state.text) return;

  if (!state.tapeCharW) {
    state.tapeCharW = measureTapeCharWidth(line);
    state.tapeScrollX = state.correctChars * state.tapeCharW;
  }

  const idx = state.correctChars;
  const before = state.text.slice(0, idx);
  const current = state.text[idx] || '';
  const after = state.text.slice(idx + 1);

  const curChar = current === ' ' ? '·' : current;
  line.innerHTML =
    `<span class="tape-done">${escapeHtml(before)}</span>` +
    `<span class="${state.errorActive ? 'tape-err' : 'tape-cur'}">${escapeHtml(curChar)}</span>` +
    `<span class="tape-rest">${escapeHtml(after)}</span>`;

  if (box) {
    box.classList.toggle('has-error', Boolean(state.errorActive));
  }
}

window.addEventListener('resize', () => {
  state.tapeCharW = 0;
  if (state.screen === 'race') updateTape();
});

function updateClock() {
  const nowServer = Date.now() + state.serverOffsetMs;
  const timerEl = document.getElementById('timer-el');
  const cdEl = document.getElementById('countdown-el');

  if (state.phase === 'countdown') {
    const left = Math.max(0, state.startTimeMs - nowServer);
    const num = Math.max(1, Math.ceil(left / 1000));
    if (cdEl) {
      cdEl.style.display = 'grid';
      cdEl.textContent = String(num);
    }
    if (timerEl) timerEl.textContent = formatClock(state.durationMs);
  } else if (state.phase === 'running') {
    if (cdEl) cdEl.style.display = 'none';
    const left = Math.max(0, state.endTimeMs - nowServer);
    if (timerEl) timerEl.textContent = formatClock(left);
    const wpmEl = document.getElementById('wpm-el');
    if (wpmEl) {
      const elapsedMin = Math.max(0.5, (nowServer - state.startTimeMs) / 1000) / 60;
      const liveWpm = state.correctChars > 0 ? Math.round((state.correctChars / 5) / elapsedMin) : 0;
      wpmEl.textContent = `${liveWpm} WPM`;
    }
    const bar = document.getElementById('timer-bar-fill');
    if (bar && state.endTimeMs > state.startTimeMs) {
      const pct = Math.max(0, Math.min(100, (left / (state.endTimeMs - state.startTimeMs)) * 100));
      bar.style.width = `${pct}%`;
    }
  }
}

/* ---- Real TrackRenderer Canvas (road texture, curbs, skyline, weather, F1 cars) ---- */
function startTrackLoop() {
  const canvas = document.getElementById('race-canvas');
  if (!canvas) return;
  const renderer = new TrackRenderer(canvas);
  currentRenderer = renderer;
  // Scope TrackRenderer sizing cleanly to the framed .track-wrap box
  renderer.resize = function () {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(320, Math.round(rect.width));
    const h = Math.max(180, Math.round(rect.height));
    if (this.cachedW !== w || this.cachedH !== h) {
      this.cachedW = w;
      this.cachedH = h;
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.asphaltPattern = this.asphaltTile ? this.ctx.createPattern(this.asphaltTile, 'repeat') : null;
      this.bgCacheKey = '';
    }
    return { w, h };
  };

  let worldScroll = 0;
  lastFrameTs = performance.now();

  const frame = (ts) => {
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastFrameTs) / 1000));
    lastFrameTs = ts;
    updateClock();

    // Smooth 60fps right-to-left scrolling tape synced to frame loop (zero pop / zero thrash)
    if (state.screen === 'race' && state.tapeCharW > 0) {
      const line = document.getElementById('tape-line');
      if (line) {
        const targetX = state.correctChars * state.tapeCharW;
        state.tapeScrollX += (targetX - state.tapeScrollX) * Math.min(1, dt * 18);
        if (Math.abs(targetX - state.tapeScrollX) < 0.25) state.tapeScrollX = targetX;
        line.style.transform = `translate3d(${-state.tapeScrollX.toFixed(2)}px, 0, 0)`;
      }
    }

    const racers = (state.racers || []).slice(0, 5);
    const leaderWpm = Math.max(20, ...racers.map((r) => r.wpm || 0));

    // PURE TYPING-BASED 3-LAP MATH (zero time dependence, zero backward jumps!)
    const CHARS_PER_LAP = 300;
    const maxChars = Math.max(1, ...racers.map((r) => r.correctChars || 0), state.correctChars || 0);
    const leaderLap = Math.min(3, Math.floor(maxChars / CHARS_PER_LAP) + 1);
    const stageEl = document.getElementById('stage-micro-el');
    if (stageEl && state.screen === 'race') {
      stageEl.textContent = `${state.stageLabel} · Heat ${state.heatNumber} · LAP ${leaderLap}/3 · ${getTrackById(state.trackId).name}`;
    }

    // Decay popups & explosion timer smoothly
    if (state.blastTimer > 0) state.blastTimer = Math.max(0, state.blastTimer - dt * 1.9);
    for (const pop of state.popups) {
      pop.rise += dt * 42;
      pop.life -= dt * 1.45;
    }
    state.popups = state.popups.filter((p) => p.life > 0);

    const speedMult = state.retroBoost ? 1.55 : 1.0;
    if (state.phase === 'running') {
      worldScroll += dt * (110 + leaderWpm * 2.8) * speedMult;
    } else if (state.phase === 'countdown') {
      worldScroll += dt * 45;
    }

    const mappedRacers = racers.map((r, idx) => {
      const isMe = r.roll === state.roll;
      const rawChars = isMe ? Math.max(state.correctChars, r.correctChars || 0) : (r.correctChars || 0);
      // Smooth continuous chars for buttery non-jumping dot movement on mini-map
      const smoothKey = `ch_${r.roll}`;
      const prevChars = state.smoothProgress.get(smoothKey) ?? rawChars;
      const smoothChars = prevChars + (rawChars - prevChars) * Math.min(1, dt * 10);
      state.smoothProgress.set(smoothKey, smoothChars);

      // Position across full visible track relative to total 3-lap distance (never jumps backwards!)
      const totalRaceChars = Math.max(CHARS_PER_LAP * 3, maxChars * 1.05);
      const targetNorm = Math.max(0.02, Math.min(0.96, smoothChars / totalRaceChars));
      const lapProgress = (smoothChars / CHARS_PER_LAP) % 1;

      const speed = state.phase === 'running' ? Math.max(3, (r.wpm || 0) * 0.24) * (isMe && state.retroBoost ? 1.5 : 1) : 0;
      const spin = (state.wheelSpin.get(r.roll) || 0) + dt * speed;
      state.wheelSpin.set(r.roll, spin);

      return {
        id: r.roll,
        name: r.username || r.name || '',
        isPlayer: isMe,
        carId: r.carId || 'williams-fw46',
        paintId: getCarById(r.carId || 'williams-fw46').defaultPaint,
        progress: targetNorm,
        lapProgress,
        wpm: r.wpm || 0,
        wheelSpin: spin,
        nitroActive: isMe ? state.retroBoost : false,
        errorFlash: r.errorActive ? 0.75 : 0,
        popups: isMe ? state.popups : [],
        blastTimer: isMe ? state.blastTimer : 0,
        lane: idx,
      };
    });

    const me = mappedRacers.find((r) => r.isPlayer);

    renderer.render(
      {
        trackId: state.trackId || 'neon-expressway',
        worldScroll,
        playerSpeedNorm: Math.min(1.5, (leaderWpm / 85) * speedMult),
        playerProgress: me ? me.progress : mappedRacers[0]?.progress || 0,
        playerNitroActive: state.retroBoost,
        compactTrack: false,
        racers: mappedRacers,
        slipstreamTarget: null,
        currentLap: leaderLap,
      },
      ts / 1000
    );

    raceRafId = requestAnimationFrame(frame);
  };

  raceRafId = requestAnimationFrame(frame);
}

/* ---- Keyboard Handling ---- */
window.addEventListener('keydown', (e) => {
  if (state.screen !== 'race' || state.phase !== 'running') return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;

  if (e.key === 'Backspace') {
    e.preventDefault();
    state.lastKeyAt = Date.now();
    if (state.errorActive) {
      state.errorActive = false;
      updateTape();
    }
    socket.emit('race:key', { type: 'backspace' });
    return;
  }

  if (e.key.length === 1) {
    e.preventDefault();
    state.lastKeyAt = Date.now();
    if (state.errorActive) {
      state.wrongStreak += 1;
      if (state.wrongStreak >= 3) {
        state.blastTimer = 1.0;
        state.popups.push({ text: 'BOOM!', color: '#ff2e4c', ox: 0, rise: 4, life: 1.0 });
        state.wrongStreak = 0;
      }
      sound.playError();
      return;
    }
    const expected = state.text[state.correctChars];
    if (e.key === expected) {
      state.correctChars += 1;
      state.streak += 1;
      state.wrongStreak = 0;
      // Spawn crisp +1 pixel popup (capped for 60fps hygiene)
      if (state.popups.length < 10) {
        state.popups.push({
          text: state.retroBoost ? '+1!' : '+1',
          color: state.retroBoost ? '#ff2e4c' : '#f0f5ff',
          ox: Math.round((Math.random() - 0.5) * 28),
          rise: 0,
          life: 1.0,
        });
      }
      // Ignite simple retro boost on 15+ consecutive accurate keys!
      if (!state.retroBoost && state.streak >= 15) {
        state.retroBoost = true;
        sound.playNitro();
        state.popups.push({ text: 'BOOST!', color: '#ffb020', ox: 0, rise: 10, life: 1.15 });
      } else {
        sound.playKey(state.streak);
      }
    } else {
      state.errorActive = true;
      state.streak = 0;
      state.retroBoost = false;
      state.wrongStreak += 1;
      if (state.wrongStreak >= 3) {
        state.blastTimer = 1.0;
        state.popups.push({ text: 'BOOM!', color: '#ff2e4c', ox: 0, rise: 4, life: 1.0 });
        state.wrongStreak = 0;
      }
      sound.playError();
    }
    updateTape();
    socket.emit('race:key', { type: 'char', char: e.key });
  }
});

// Block paste globally during race
window.addEventListener('paste', (e) => {
  if (state.screen === 'race') e.preventDefault();
});

attachMuteButton();
render();
