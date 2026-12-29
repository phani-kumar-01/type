import { io } from 'socket.io-client';
import './styles.css';

const root = document.getElementById('admin-app');
let token = sessionStorage.getItem('tr_admin_token') || '';
let socket = null;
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
}

function renderLogin(err = '') {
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
    btn.addEventListener('click', async () => {
      await api(`/api/admin/rerun-heat/${btn.getAttribute('data-rerun')}`, { method: 'POST' });
    });
  });
}

function renderDashboard() {
  const eligible = data.players.filter(
    (p) => p.approved && !p.isLate && (p.status === 'lobby' || p.status === 'qualified')
  ).length;
  const pending = data.players.filter((p) => !p.approved);
  const q = searchQuery.trim().toLowerCase();
  const filteredPlayers = q
    ? data.players.filter((p) => p.roll.toLowerCase().includes(q) || p.name.toLowerCase().includes(q))
    : data.players;

  root.innerHTML = `
    <div class="admin-wrap">
      ${adminDisconnected ? '<div class="admin-banner">Disconnected from server — standings paused. Reconnecting…</div>' : ''}
      <header class="admin-header">
        <div>
          <h1 class="title">TypeRush Admin</h1>
          <div class="subtitle">Students: ${data.studentCount} · Ready: ${eligible} · Pending: ${pending.length}</div>
        </div>
        <div class="row-btns" style="flex-wrap:wrap">
          <a class="admin-btn" href="/api/admin/export-csv?token=${encodeURIComponent(token)}" target="_blank">Export CSV</a>
          ${pending.length ? `<button class="admin-btn" id="approve-all-btn">Approve All (${pending.length})</button>` : ''}
          <button class="admin-btn ${resetArmed ? 'danger' : ''}" id="reset-contest-btn">${resetArmed ? 'Confirm Reset' : 'Reset Contest'}</button>
          ${
            data.pendingRematch
              ? `<button class="admin-btn primary" id="start-rematch-btn">Start Rematch (${data.pendingRematch.players.length})</button>`
              : `<button class="admin-btn primary" id="start-round-btn" ${data.activeRound || eligible === 0 ? 'disabled' : ''}>Start Round (${eligible})</button>`
          }
        </div>
      </header>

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

      <section class="admin-section">
        <h2>Upload students.csv (columns: roll,name)</h2>
        <div class="row-btns" style="justify-content:flex-start">
          <input type="file" id="csv-file" accept=".csv,text/csv" style="font-size:12px" />
          <button class="admin-btn primary" id="csv-upload-btn">Upload</button>
          <span class="subtitle" id="csv-status"></span>
        </div>
      </section>

      <section class="admin-section">
        <h2>Live Heats ${data.activeRound ? `— Round ${data.activeRound.roundNumber}${data.activeRound.isFinal ? ' (FINAL)' : ''}` : ''}</h2>
        <div id="heats-container"></div>
      </section>

      <section class="admin-section">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
          <h2>Players (${filteredPlayers.length}/${data.players.length})</h2>
          <input id="player-search" class="admin-search" type="text" placeholder="Filter roll or name" value="${esc(searchQuery)}" />
        </div>
        <div style="overflow-x:auto">
          <table class="admin-table">
            <thead>
              <tr><th>Roll</th><th>Name</th><th>User</th><th>Status</th><th>Device</th><th>Actions</th></tr>
            </thead>
            <tbody>
              ${
                filteredPlayers.length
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
                  : '<tr><td colspan="6" style="color:var(--dim)">No players yet</td></tr>'
              }
            </tbody>
          </table>
        </div>
      </section>

      <section class="admin-section">
        <h2>Saved Results (${data.results?.length || 0})</h2>
        <div style="overflow-x:auto">
          <table class="admin-table">
            <thead>
              <tr><th>Roll</th><th>Name</th><th>R</th><th>H</th><th>Chars</th><th>WPM</th><th>Acc</th><th>Pos</th><th>Qualified</th></tr>
            </thead>
            <tbody>
              ${
                data.results?.length
                  ? data.results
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
                  : '<tr><td colspan="9" style="color:var(--dim)">No results yet</td></tr>'
              }
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `;

  renderHeatsSection();

  document.getElementById('start-round-btn')?.addEventListener('click', async () => {
    await api('/api/admin/start-round', { method: 'POST', body: { isRematch: false } });
    await loadFullState();
  });

  document.getElementById('start-rematch-btn')?.addEventListener('click', async () => {
    await api('/api/admin/start-round', { method: 'POST', body: { isRematch: true } });
    await loadFullState();
  });

  document.getElementById('approve-all-btn')?.addEventListener('click', async () => {
    await api('/api/admin/approve-all', { method: 'POST' });
    await loadFullState();
  });

  document.getElementById('reset-contest-btn')?.addEventListener('click', async () => {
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
    await api('/api/admin/reset-contest', { method: 'POST' });
    await loadFullState();
  });

  document.getElementById('player-search')?.addEventListener('input', (e) => {
    searchQuery = e.target.value;
    renderDashboard();
    const el = document.getElementById('player-search');
    if (el) {
      el.focus();
      el.setSelectionRange(searchQuery.length, searchQuery.length);
    }
  });

  document.getElementById('csv-upload-btn')?.addEventListener('click', async () => {
    const fileInput = document.getElementById('csv-file');
    const statusEl = document.getElementById('csv-status');
    const file = fileInput?.files?.[0];
    if (!file) {
      if (statusEl) statusEl.textContent = 'Select a CSV file first.';
      return;
    }
    const text = await file.text();
    const res = await api('/api/admin/students-csv', {
      method: 'POST',
      headers: { 'Content-Type': 'text/csv' },
      body: text,
    });
    const json = await res.json();
    if (statusEl) statusEl.textContent = res.ok ? `Imported ${json.imported} students.` : json.error;
    await loadFullState();
  });

  root.querySelectorAll('[data-approve]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await api(`/api/admin/approve/${encodeURIComponent(btn.getAttribute('data-approve'))}`, { method: 'POST' });
      await loadFullState();
    });
  });

  root.querySelectorAll('[data-reset]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await api(`/api/admin/reset-device/${encodeURIComponent(btn.getAttribute('data-reset'))}`, { method: 'POST' });
      await loadFullState();
    });
  });

  root.querySelectorAll('[data-remove]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await api(`/api/admin/remove/${encodeURIComponent(btn.getAttribute('data-remove'))}`, { method: 'POST' });
      await loadFullState();
    });
  });
}

if (token) {
  loadFullState()
    .then(connectSocket)
    .catch(() => renderLogin());
} else {
  renderLogin();
}
