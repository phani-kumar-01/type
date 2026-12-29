import { createRealtimeClient } from '@neon/realtime/client';
import { io } from 'socket.io-client';
import './styles.css';

const root = document.getElementById('admin-app');
let token = sessionStorage.getItem('tr_admin_token') || '';
let socket = null;
let rtClient = null;
let rtSubs = [];
let rtStopRenewers = [];
let rtStatus = 'off'; // off | connecting | live | stale | error
let data = {
  contestStarted: false,
  tournamentComplete: false,
  champion: null,
  studentCount: 0,
  players: [],
  activeRound: null,
  pendingRematch: null,
  results: [],
};

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

async function api(url, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (opts.body && typeof opts.body === 'object' && !(opts.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(opts.body);
  }
  const res = await fetch(url, { ...opts, headers });
  if (res.status === 401) {
    token = '';
    sessionStorage.removeItem('tr_admin_token');
    renderLogin('Session expired.');
    throw new Error('Unauthorized');
  }
  return res;
}

let searchQuery = '';
let adminDisconnected = false;
let resetArmed = false;
let actionError = '';
let dashboardMounted = false;

function showAdminError(err) {
  actionError = err?.message || String(err || 'Request failed');
  const el = document.getElementById('admin-error-banner');
  if (el) {
    el.textContent = actionError;
    el.style.display = actionError ? 'block' : 'none';
  }
}

async function runAdminAction(fn) {
  actionError = '';
  const el = document.getElementById('admin-error-banner');
  if (el) el.style.display = 'none';
  try {
    await fn();
  } catch (err) {
    if (err?.message !== 'Unauthorized') showAdminError(err);
  }
}

async function apiJson(url, opts = {}) {
  const res = await api(url, opts);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
  return json;
}

async function downloadCsv() {
  const res = await api('/api/admin/export-csv');
  if (!res.ok) throw new Error(`Export failed (HTTP ${res.status})`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'typerush-results.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function stopNeonRealtime() {
  for (const stop of rtStopRenewers) stop();
  rtStopRenewers = [];
  for (const sub of rtSubs) {
    try {
      sub.unsubscribe();
    } catch {}
  }
  rtSubs = [];
  if (rtClient) {
    try {
      rtClient.close();
    } catch {}
    rtClient = null;
  }
  rtStatus = 'off';
}

function scheduleRenewal(sub, sealed, fetchNext) {
  let timer = null;
  let stopped = false;
  const plan = (exp) => {
    clearTimeout(timer);
    if (stopped) return;
    timer = setTimeout(async () => {
      try {
        const next = await fetchNext();
        if (stopped) return;
        await sub.renew(next);
        plan(next.expiresAt);
      } catch {
        if (!stopped) timer = setTimeout(() => plan(Date.now() + 1000), 1000);
      }
    }, Math.max(0, exp - Date.now() - 10_000));
  };
  plan(sealed.expiresAt);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

async function fetchAdminRealtimeQueries() {
  return apiJson('/api/admin/realtime/live', { method: 'POST' });
}

function mapRealtimePlayer(row) {
  const existing = data.players.find((p) => p.roll === row.roll);
  return {
    roll: row.roll,
    name: row.name,
    username: row.username,
    carId: row.car_id,
    status: row.status,
    approved: Boolean(row.approved),
    isLate: Boolean(row.is_late),
    connected: existing ? existing.connected : false,
    hasDevice: Boolean(row.has_device),
  };
}

function mapRealtimeResult(row) {
  return {
    id: row.id,
    roundId: row.round_id,
    roundNumber: row.round_number,
    heatId: row.heat_id,
    heatNumber: row.heat_number,
    roll: row.roll,
    name: row.name,
    correctChars: Number(row.correct_chars),
    wpm: Number(row.wpm),
    accuracy: Number(row.accuracy),
    position: Number(row.position),
    qualified: Boolean(row.qualified),
  };
}

async function connectNeonRealtime() {
  stopNeonRealtime();
  try {
    const res = await fetchAdminRealtimeQueries();
    if (!res?.enabled || !res.url || !res.players || !res.results) {
      rtStatus = 'off';
      return;
    }
    rtStatus = 'connecting';
    rtClient = createRealtimeClient({ url: res.url });

    const playersSub = rtClient.subscribe(res.players);
    playersSub.onChange((snap) => {
      rtStatus = snap.status;
      if (snap.data) {
        data.players = snap.data.map(mapRealtimePlayer);
        if (dashboardMounted) {
          const eligible = data.players.filter(
            (p) => p.approved && !p.isLate && (p.status === 'lobby' || p.status === 'qualified')
          ).length;
          const pending = data.players.filter((p) => !p.approved);
          renderHeaderActions(eligible, pending);
          renderPlayersSection();
        }
      }
    });

    const resultsSub = rtClient.subscribe(res.results);
    resultsSub.onChange((snap) => {
      if (snap.data) {
        data.results = snap.data.map(mapRealtimeResult);
        if (dashboardMounted) renderResultsSection();
      }
    });

    rtSubs.push(playersSub, resultsSub);
    rtStopRenewers.push(
      scheduleRenewal(playersSub, res.players, async () => (await fetchAdminRealtimeQueries()).players),
      scheduleRenewal(resultsSub, res.results, async () => (await fetchAdminRealtimeQueries()).results)
    );
  } catch {
    rtStatus = 'off';
  }
}

function connectSocket() {
  if (socket) socket.disconnect();
  socket = io();
  socket.on('connect', () => {
    adminDisconnected = false;
    socket.emit('admin:join', token);
    renderDashboard();
  });
  socket.on('disconnect', () => {
    adminDisconnected = true;
    renderDashboard();
  });
  socket.on('admin:state', (state) => {
    data = { ...data, ...state };
    renderDashboard();
  });
  socket.on('admin:heats', (heats) => {
    if (data.activeRound) {
      data.activeRound.heats = heats;
      renderHeatsSection();
    }
  });
  connectNeonRealtime();
}

window.addEventListener('beforeunload', stopNeonRealtime);

function renderLogin(err = '') {
  dashboardMounted = false;
  root.innerHTML = `
    <main class="screen">
      <form class="task-box" id="login-form" autocomplete="off">
        <h1 class="title">Admin</h1>
        <input class="field" id="pw-input" type="password" placeholder="Admin password" autofocus />
        <div class="error-msg">${esc(err)}</div>
        <button class="btn" type="submit">Enter</button>
      </form>
    </main>
  `;
  document.getElementById('login-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const password = document.getElementById('pw-input')?.value || '';
    const res = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    if (!res.ok) {
      renderLogin('Wrong password.');
      return;
    }
    const json = await res.json();
    token = json.token;
    sessionStorage.setItem('tr_admin_token', token);
    await loadFullState();
    connectSocket();
  });
}

async function loadFullState() {
  const res = await api('/api/admin/state');
  data = await res.json();
  renderDashboard();
}

function renderHeatsSection() {
  const el = document.getElementById('heats-container');
  if (!el) return;
  if (!data.activeRound?.heats?.length) {
    el.innerHTML = '<div class="subtitle">No active round running.</div>';
    return;
  }
  el.innerHTML = `
    <div class="heat-grid">
      ${data.activeRound.heats
        .map((h) => {
          const maxCh = Math.max(100, ...h.players.map((p) => p.correctChars || 0));
          return `
          <div class="heat-card">
            <div class="heat-card-head">
              <strong>${esc(h.stageLabel || 'Heat')} · H${h.heatNumber}</strong>
              <div class="row-btns" style="gap:8px">
                <span class="status-pill ${h.status === 'running' ? 'live' : ''}"><span class="dot"></span>${esc(h.status)}</span>
                <button class="admin-btn" data-rerun="${h.id}">Rerun</button>
              </div>
            </div>
            ${h.players
              .map((p, i) => {
                const pct = Math.min(100, Math.round(((p.correctChars || 0) / maxCh) * 100));
                return `
                <div class="heat-row">
                  <div class="heat-row-top">
                    <span>${i + 1}. ${esc(p.username)} <span style="color:var(--dim)">${esc(p.roll)}</span>${p.rejectedCount > 0 ? ` <span class="flag-warn" title="Rejected impossible keys">!${p.rejectedCount}</span>` : ''}</span>
                    <span>${p.correctChars} ch · ${p.accuracy}%</span>
                  </div>
                  <div class="heat-bar"><div class="heat-bar-fill" style="width:${pct}%"></div></div>
                </div>`;
              })
              .join('')}
          </div>`;
        })
        .join('')}
    </div>
  `;
  el.querySelectorAll('[data-rerun]').forEach((btn) => {
    btn.addEventListener('click', () => {
      runAdminAction(async () => {
        await apiJson(`/api/admin/rerun-heat/${btn.getAttribute('data-rerun')}`, { method: 'POST' });
      });
    });
  });
}

function renderPlayersSection() {
  const tbody = document.getElementById('players-tbody');
  const countEl = document.getElementById('players-heading');
  if (!tbody || !countEl) return;

  const q = searchQuery.trim().toLowerCase();
  const filteredPlayers = q
    ? data.players.filter((p) => p.roll.toLowerCase().includes(q) || p.name.toLowerCase().includes(q))
    : data.players;

  countEl.textContent = `Players (${filteredPlayers.length}/${data.players.length})`;
  tbody.innerHTML = filteredPlayers.length
    ? filteredPlayers
        .map(
          (p) => `
          <tr>
            <td>${esc(p.roll)}</td>
            <td>${esc(p.name)}</td>
            <td>${esc(p.username)}</td>
            <td>${esc(p.status)}${p.connected ? ' •' : ''}</td>
            <td>${p.hasDevice ? 'Locked' : 'Open'}</td>
            <td class="row-btns" style="justify-content:flex-start">
              ${!p.approved ? `<button class="admin-btn primary" data-approve="${esc(p.roll)}">Approve</button>` : ''}
              <button class="admin-btn" data-reset="${esc(p.roll)}">Reset Device</button>
              <button class="admin-btn" data-remove="${esc(p.roll)}">Remove</button>
            </td>
          </tr>`
        )
        .join('')
    : '<tr><td colspan="6" style="color:var(--dim)">No players yet</td></tr>';

  tbody.querySelectorAll('[data-approve]').forEach((btn) => {
    btn.addEventListener('click', () => {
      runAdminAction(async () => {
        await apiJson(`/api/admin/approve/${encodeURIComponent(btn.getAttribute('data-approve'))}`, { method: 'POST' });
        await loadFullState();
      });
    });
  });

  tbody.querySelectorAll('[data-reset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      runAdminAction(async () => {
        await apiJson(`/api/admin/reset-device/${encodeURIComponent(btn.getAttribute('data-reset'))}`, { method: 'POST' });
        await loadFullState();
      });
    });
  });

  tbody.querySelectorAll('[data-remove]').forEach((btn) => {
    btn.addEventListener('click', () => {
      runAdminAction(async () => {
        await apiJson(`/api/admin/remove/${encodeURIComponent(btn.getAttribute('data-remove'))}`, { method: 'POST' });
        await loadFullState();
      });
    });
  });
}

function renderResultsSection() {
  const tbody = document.getElementById('results-tbody');
  const countEl = document.getElementById('results-heading');
  if (!tbody || !countEl) return;

  const results = data.results || [];
  countEl.textContent = `Saved Results (${results.length})`;
  tbody.innerHTML = results.length
    ? results
        .map(
          (r) => `
          <tr>
            <td>${esc(r.roll)}</td>
            <td>${esc(r.name)}</td>
            <td>${r.roundNumber}</td>
            <td>${r.heatNumber}</td>
            <td>${r.correctChars}</td>
            <td>${r.wpm}</td>
            <td>${r.accuracy}%</td>
            <td>#${r.position}</td>
            <td>${r.qualified ? 'Yes' : 'No'}</td>
          </tr>`
        )
        .join('')
    : '<tr><td colspan="9" style="color:var(--dim)">No results yet</td></tr>';
}

function renderHeaderActions(eligible, pending) {
  const stats = document.getElementById('admin-stats');
  if (stats) {
    const rtBadge = rtStatus === 'live' ? ' · DB Live' : rtStatus === 'connecting' ? ' · DB Connecting' : '';
    stats.textContent = `Students: ${data.studentCount} · Ready: ${eligible} · Pending: ${pending.length}${rtBadge}`;
  }

  const actions = document.getElementById('admin-actions');
  if (!actions) return;
  actions.innerHTML = `
    <button class="admin-btn" id="export-csv-btn">Export CSV</button>
    ${pending.length ? `<button class="admin-btn" id="approve-all-btn">Approve All (${pending.length})</button>` : ''}
    <button class="admin-btn ${resetArmed ? 'danger' : ''}" id="reset-contest-btn">${resetArmed ? 'Confirm Reset' : 'Reset Contest'}</button>
    ${
      data.pendingRematch
        ? `<button class="admin-btn primary" id="start-rematch-btn">Start Rematch (${data.pendingRematch.players.length})</button>`
        : `<button class="admin-btn primary" id="start-round-btn" ${data.activeRound || eligible === 0 ? 'disabled' : ''}>Start Round (${eligible})</button>`
    }
  `;

  document.getElementById('export-csv-btn')?.addEventListener('click', () => runAdminAction(downloadCsv));
  document.getElementById('start-round-btn')?.addEventListener('click', () => {
    runAdminAction(async () => {
      await apiJson('/api/admin/start-round', { method: 'POST', body: { isRematch: false } });
      await loadFullState();
    });
  });
  document.getElementById('start-rematch-btn')?.addEventListener('click', () => {
    runAdminAction(async () => {
      await apiJson('/api/admin/start-round', { method: 'POST', body: { isRematch: true } });
      await loadFullState();
    });
  });
  document.getElementById('approve-all-btn')?.addEventListener('click', () => {
    runAdminAction(async () => {
      await apiJson('/api/admin/approve-all', { method: 'POST' });
      await loadFullState();
    });
  });
  document.getElementById('reset-contest-btn')?.addEventListener('click', () => {
    if (!resetArmed) {
      resetArmed = true;
      renderDashboard();
      setTimeout(() => {
        if (resetArmed) {
          resetArmed = false;
          renderDashboard();
        }
      }, 4500);
      return;
    }
    resetArmed = false;
    runAdminAction(async () => {
      await apiJson('/api/admin/reset-contest', { method: 'POST' });
      await loadFullState();
    });
  });
}

function renderBanners() {
  const dcEl = document.getElementById('admin-dc-banner');
  if (dcEl) dcEl.style.display = adminDisconnected ? 'block' : 'none';

  const errEl = document.getElementById('admin-error-banner');
  if (errEl) {
    errEl.textContent = actionError;
    errEl.style.display = actionError ? 'block' : 'none';
  }

  const slot = document.getElementById('admin-dynamic-banners');
  if (!slot) return;
  slot.innerHTML = `
    ${
      data.tournamentComplete && data.champion
        ? `<section class="admin-section"><h2>Champion</h2><div><strong>${esc(data.champion.name)}</strong> (${esc(data.champion.roll)}) — ${data.champion.correctChars} chars, ${data.champion.accuracy}%</div></section>`
        : ''
    }
    ${
      data.pendingRematch
        ? `<section class="admin-section">
            <h2>Rematch Required</h2>
            <div class="subtitle">${esc(data.pendingRematch.reason)} (${data.pendingRematch.slots} slot${data.pendingRematch.slots === 1 ? '' : 's'})</div>
            <div>${data.pendingRematch.players.map((p) => `${esc(p.name)} (${esc(p.roll)})`).join(', ')}</div>
          </section>`
        : ''
    }
  `;

  const heatsTitle = document.getElementById('heats-heading');
  if (heatsTitle) {
    heatsTitle.textContent = `Live Heats ${data.activeRound ? `— Round ${data.activeRound.roundNumber}${data.activeRound.isFinal ? ' (FINAL)' : ''}` : ''}`;
  }
}

function mountDashboardShell() {
  root.innerHTML = `
    <div class="admin-wrap">
      <div id="admin-dc-banner" class="admin-banner" style="display:none">Disconnected from server — standings paused. Reconnecting…</div>
      <div id="admin-error-banner" class="admin-banner" style="display:none"></div>
      <header class="admin-header">
        <div>
          <h1 class="title">TypeRush Admin</h1>
          <div class="subtitle" id="admin-stats"></div>
        </div>
        <div class="row-btns" id="admin-actions" style="flex-wrap:wrap"></div>
      </header>

      <div id="admin-dynamic-banners" style="display:flex;flex-direction:column;gap:20px"></div>

      <section class="admin-section">
        <h2>Upload students.csv (columns: roll,name)</h2>
        <div class="row-btns" style="justify-content:flex-start">
          <input type="file" id="csv-file" accept=".csv,text/csv" style="font-size:12px" />
          <button class="admin-btn primary" id="csv-upload-btn">Upload</button>
          <span class="subtitle" id="csv-status"></span>
        </div>
      </section>

      <section class="admin-section">
        <h2 id="heats-heading">Live Heats</h2>
        <div id="heats-container"></div>
      </section>

      <section class="admin-section">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
          <h2 id="players-heading">Players</h2>
          <input id="player-search" class="admin-search" type="text" placeholder="Filter roll or name" value="${esc(searchQuery)}" />
        </div>
        <div style="overflow-x:auto">
          <table class="admin-table">
            <thead>
              <tr><th>Roll</th><th>Name</th><th>User</th><th>Status</th><th>Device</th><th>Actions</th></tr>
            </thead>
            <tbody id="players-tbody"></tbody>
          </table>
        </div>
      </section>

      <section class="admin-section">
        <h2 id="results-heading">Saved Results</h2>
        <div style="overflow-x:auto">
          <table class="admin-table">
            <thead>
              <tr><th>Roll</th><th>Name</th><th>R</th><th>H</th><th>Chars</th><th>WPM</th><th>Acc</th><th>Pos</th><th>Qualified</th></tr>
            </thead>
            <tbody id="results-tbody"></tbody>
          </table>
        </div>
      </section>
    </div>
  `;

  document.getElementById('player-search')?.addEventListener('input', (e) => {
    searchQuery = e.target.value;
    renderPlayersSection();
  });

  document.getElementById('csv-upload-btn')?.addEventListener('click', () => {
    runAdminAction(async () => {
      const fileInput = document.getElementById('csv-file');
      const statusEl = document.getElementById('csv-status');
      const file = fileInput?.files?.[0];
      if (!file) {
        if (statusEl) statusEl.textContent = 'Select a CSV file first.';
        return;
      }
      const text = await file.text();
      const json = await apiJson('/api/admin/students-csv', {
        method: 'POST',
        headers: { 'Content-Type': 'text/csv' },
        body: text,
      });
      if (statusEl) statusEl.textContent = `Imported ${json.imported} students.`;
      await loadFullState();
    });
  });

  dashboardMounted = true;
}

function renderDashboard() {
  if (!dashboardMounted || !document.getElementById('players-tbody')) {
    mountDashboardShell();
  }
  const eligible = data.players.filter(
    (p) => p.approved && !p.isLate && (p.status === 'lobby' || p.status === 'qualified')
  ).length;
  const pending = data.players.filter((p) => !p.approved);

  renderBanners();
  renderHeaderActions(eligible, pending);
  renderHeatsSection();
  renderPlayersSection();
  renderResultsSection();
}

if (token) {
  loadFullState()
    .then(connectSocket)
    .catch(() => renderLogin());
} else {
  renderLogin();
}
