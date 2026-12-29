import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import { ContestDB } from './db.js';
import { createAdminRealtime } from './realtime.js';
import {
  assignUsernames,
  evaluateRound,
  parseStudentsCsv,
  splitIntoBalancedHeats,
} from './tournament.js';
import { generateRoundText } from './words.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const PORT = Number(process.env.PORT || 3000);
if (process.env.NODE_ENV === 'production' && !process.env.ADMIN_PASSWORD) {
  console.error('[FATAL] ADMIN_PASSWORD must be set in production.');
  process.exit(1);
}
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';
const RACE_DURATION_MS = Number(process.env.RACE_DURATION_MS || 120_000); // 2 minutes
const COUNTDOWN_MS = Number(process.env.COUNTDOWN_MS || 3_500);
const MAX_SUSTAINED_WPM = 230;
const MAX_BURST_CPS = 24;
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const VALID_CAR_IDS = new Set([
  'williams-fw46',
  'alpine-a524',
  'aston-amr24',
  'mercedes-w15',
  'mclaren-mp4-4',
  'ferrari-sf24',
  'mclaren-mcl38',
  'redbull-rb20',
]);
const loginAttempts = new Map(); // ip -> { count, resetAt }

const allowedOrigins = process.env.CORS_ORIGINS
  ? process.env.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean)
  : null;

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: allowedOrigins || (process.env.NODE_ENV === 'production' ? false : true),
    credentials: true,
  },
  maxHttpBufferSize: 1e6,
});

app.use(express.json({ limit: '5mb' }));
app.use(express.text({ type: 'text/csv', limit: '5mb' }));

const db = new ContestDB();
const adminRealtime = createAdminRealtime();

// Live in-memory contest runtime state
const runtime = {
  contestStarted: false,
  tournamentComplete: false,
  champion: null,
  activeRound: null, // { id, roundNumber, isFinal, isRematch, targetQualifiers, text, heats: Map<heatId, HeatRuntime> }
  pendingRematch: null, // { players: [...], slots: number, reason: string, parentRoundNumber: number }
  socketToRoll: new Map(), // socket.id -> roll
  rollToSocket: new Map(), // roll -> socket.id
  broadcastTimer: null,
};

function makeAdminToken() {
  const exp = Date.now() + TOKEN_TTL_MS;
  const payload = String(exp);
  const sig = crypto.createHmac('sha256', ADMIN_PASSWORD).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function verifyAdminToken(token) {
  if (!token || typeof token !== 'string') return false;
  const dot = token.indexOf('.');
  if (dot <= 0) return false;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const exp = Number(payload);
  if (!Number.isFinite(exp) || Date.now() > exp) return false;
  const expected = crypto.createHmac('sha256', ADMIN_PASSWORD).update(payload).digest('hex');
  if (sig.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

function safePasswordEqual(input, expected) {
  if (typeof input !== 'string' || typeof expected !== 'string') return false;
  const h1 = crypto.createHash('sha256').update(input).digest();
  const h2 = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(h1, h2);
}

function checkLoginRateLimit(ip) {
  const now = Date.now();
  if (loginAttempts.size > 100) {
    for (const [k, v] of loginAttempts) {
      if (now > v.resetAt) loginAttempts.delete(k);
    }
  }
  const entry = loginAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  entry.count += 1;
  return entry.count <= 10;
}

function requireAdmin(req, res, next) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!verifyAdminToken(token)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
}

function safePlayerPayload(p) {
  return {
    roll: p.roll,
    name: p.name,
    username: p.username,
    carId: p.carId,
    status: p.status,
    approved: p.approved,
    isLate: p.isLate,
    connected: runtime.rollToSocket.has(p.roll),
    hasDevice: Boolean(p.deviceToken),
  };
}

function createHeatRuntime(heatRecord, round, playerObjs) {
  const players = new Map();
  playerObjs.forEach((p, lane) => {
    players.set(p.roll, {
      roll: p.roll,
      name: p.name,
      username: p.username,
      carId: p.carId,
      lane,
      correctChars: 0,
      totalKeystrokes: 0,
      errorKeystrokes: 0,
      errorActive: false,
      lastCharAt: 0,
      recentKeys: [],
      rejectedCount: 0,
      accuracy: 100,
      wpm: 0,
      position: lane + 1,
      qualified: false,
    });
  });

  return {
    id: heatRecord.id,
    roundId: round.id,
    roundNumber: round.roundNumber,
    heatNumber: heatRecord.heatNumber,
    status: heatRecord.status || 'pending', // pending | countdown | running | finished | interrupted
    startTimeMs: null,
    endTimeMs: null,
    timer: null,
    countdownTimer: null,
    players,
  };
}

function getStageInfo({ roundNumber, isFinal, isRematch, totalPlayers }) {
  if (isRematch) {
    return { key: 'rematch', label: 'Rematch', trackId: 'frostbite-pass' };
  }
  if (isFinal || totalPlayers <= 5) {
    return { key: 'final', label: 'Final', trackId: 'apex-grand-prix' };
  }
  if (totalPlayers <= 10) {
    return { key: 'semi', label: 'Semi-Final', trackId: 'redline-canyon' };
  }
  if (roundNumber >= 2) {
    return { key: 'sub', label: 'Sub-Final', trackId: 'harbor-overdrive' };
  }
  return { key: 'heat', label: `Round ${roundNumber}`, trackId: 'neon-expressway' };
}

function serializeHeat(heat) {
  const now = Date.now();
  const list = [...heat.players.values()].sort(
    (a, b) => b.correctChars - a.correctChars || b.accuracy - a.accuracy || a.lane - b.lane
  );
  const stage = runtime.activeRound?.stage || { key: 'heat', label: `Round ${heat.roundNumber}`, trackId: 'neon-expressway' };
  return {
    id: heat.id,
    roundId: heat.roundId,
    roundNumber: heat.roundNumber,
    heatNumber: heat.heatNumber,
    stageLabel: stage.label,
    stageKey: stage.key,
    trackId: stage.trackId,
    status: heat.status,
    startTimeMs: heat.startTimeMs,
    endTimeMs: heat.endTimeMs,
    remainingMs:
      heat.status === 'running' && heat.endTimeMs
        ? Math.max(0, heat.endTimeMs - now)
        : heat.status === 'countdown' && heat.startTimeMs
        ? Math.max(0, heat.startTimeMs - now)
        : 0,
    players: list.map((p) => {
      const liveWpm =
        heat.status === 'running' && heat.startTimeMs
          ? (p.correctChars / 5) / (Math.max(0.5, (now - heat.startTimeMs) / 1000) / 60)
          : p.wpm;
      return {
        roll: p.roll,
        username: p.username,
        name: p.name,
        carId: p.carId,
        lane: p.lane,
        correctChars: p.correctChars,
        errorActive: p.errorActive,
        accuracy: Number(p.accuracy.toFixed(1)),
        wpm: Number(liveWpm.toFixed(1)),
        position: p.position,
        qualified: p.qualified,
        rejectedCount: p.rejectedCount || 0,
      };
    }),
  };
}

async function recomputeAllUsernames() {
  const all = await db.getAllPlayers();
  const map = assignUsernames(all);
  for (const p of all) {
    const newName = map.get(p.roll);
    if (newName && newName !== p.username) {
      await db.updatePlayerUsername(p.roll, newName);
      if (runtime.activeRound) {
        for (const heat of runtime.activeRound.heats.values()) {
          const hp = heat.players.get(p.roll);
          if (hp) hp.username = newName;
        }
      }
    }
  }
}

async function emitLobbyCount() {
  const all = await db.getAllPlayers();
  const joinedCount = all.filter((p) => p.approved && !p.isLate && p.status === 'lobby').length;
  const totalCount = all.filter((p) => !p.isLate).length;
  io.emit('lobby:count', { joinedCount, totalCount, contestStarted: runtime.contestStarted });
}

async function emitAdminState() {
  const players = await db.getAllPlayers();
  const studentCount = await db.countStudents();
  const activeHeats = runtime.activeRound
    ? [...runtime.activeRound.heats.values()].map(serializeHeat)
    : [];

  io.to('admin').emit('admin:state', {
    contestStarted: runtime.contestStarted,
    tournamentComplete: runtime.tournamentComplete,
    champion: runtime.champion,
    studentCount,
    players: players.map(safePlayerPayload),
    activeRound: runtime.activeRound
      ? {
          id: runtime.activeRound.id,
          roundNumber: runtime.activeRound.roundNumber,
          isFinal: runtime.activeRound.isFinal,
          isRematch: runtime.activeRound.isRematch,
          targetQualifiers: runtime.activeRound.targetQualifiers,
          heats: activeHeats,
        }
      : null,
    pendingRematch: runtime.pendingRematch
      ? {
          reason: runtime.pendingRematch.reason,
          slots: runtime.pendingRematch.slots,
          players: runtime.pendingRematch.players.map((p) => ({
            roll: p.roll,
            name: p.name,
            correctChars: p.correctChars,
            accuracy: p.accuracy,
          })),
        }
      : null,
  });
}

function findPlayerHeat(roll) {
  if (!runtime.activeRound) return null;
  for (const heat of runtime.activeRound.heats.values()) {
    if (heat.players.has(roll)) return heat;
  }
  return null;
}

function startHeatClock(heat, text) {
  clearTimeout(heat.countdownTimer);
  clearTimeout(heat.timer);

  const now = Date.now();
  heat.status = 'countdown';
  heat.startTimeMs = now + COUNTDOWN_MS;
  heat.endTimeMs = heat.startTimeMs + RACE_DURATION_MS;

  const stage = runtime.activeRound?.stage || { key: 'heat', label: `Round ${heat.roundNumber}`, trackId: 'neon-expressway' };
  const room = `heat:${heat.id}`;
  io.to(room).emit('heat:countdown', {
    heatId: heat.id,
    roundNumber: heat.roundNumber,
    heatNumber: heat.heatNumber,
    stageLabel: stage.label,
    stageKey: stage.key,
    trackId: stage.trackId,
    isFinal: runtime.activeRound?.isFinal || false,
    isRematch: runtime.activeRound?.isRematch || false,
    text,
    startTimeMs: heat.startTimeMs,
    endTimeMs: heat.endTimeMs,
    durationMs: RACE_DURATION_MS,
    serverTimeMs: now,
    players: serializeHeat(heat).players,
  });

  const expectedRoundId = heat.roundId;
  const expectedStartMs = heat.startTimeMs;
  heat.countdownTimer = setTimeout(async () => {
    if (
      !runtime.activeRound ||
      runtime.activeRound.id !== expectedRoundId ||
      heat.status !== 'countdown' ||
      heat.startTimeMs !== expectedStartMs
    ) {
      return;
    }
    heat.status = 'running';
    await db.markHeatStatus(heat.id, 'running', new Date(heat.startTimeMs).toISOString(), null);
    if (
      !runtime.activeRound ||
      runtime.activeRound.id !== expectedRoundId ||
      heat.status !== 'running' ||
      heat.startTimeMs !== expectedStartMs
    ) {
      return;
    }
    io.to(room).emit('heat:start', {
      heatId: heat.id,
      startTimeMs: heat.startTimeMs,
      endTimeMs: heat.endTimeMs,
      serverTimeMs: Date.now(),
    });
    emitAdminState();

    heat.timer = setTimeout(() => {
      if (runtime.activeRound?.id === expectedRoundId && heat.startTimeMs === expectedStartMs) {
        finishHeat(heat.id);
      }
    }, Math.max(0, heat.endTimeMs - Date.now()));
  }, COUNTDOWN_MS);
}

async function finishHeat(heatId) {
  if (!runtime.activeRound) return;
  const heat = runtime.activeRound.heats.get(heatId);
  if (!heat || heat.status === 'finished') return;

  clearTimeout(heat.timer);
  clearTimeout(heat.countdownTimer);
  heat.status = 'finished';

  const durationMin = Math.max(RACE_DURATION_MS / 60_000, 0.05);
  for (const hp of heat.players.values()) {
    hp.accuracy = hp.totalKeystrokes > 0
      ? Number((((hp.totalKeystrokes - hp.errorKeystrokes) / hp.totalKeystrokes) * 100).toFixed(2))
      : 100;
    hp.wpm = Number(((hp.correctChars / 5) / durationMin).toFixed(2));
  }

  await db.markHeatStatus(heat.id, 'finished', null, new Date().toISOString());

  // Save preliminary heat results immediately so a crash never loses this heat
  const rankedPreliminary = [...heat.players.values()].sort(
    (a, b) => b.correctChars - a.correctChars || b.accuracy - a.accuracy
  );
  const prelimRows = rankedPreliminary.map((hp, i) => ({
    roundId: heat.roundId,
    roundNumber: heat.roundNumber,
    heatId: heat.id,
    heatNumber: heat.heatNumber,
    roll: hp.roll,
    name: hp.name,
    correctChars: hp.correctChars,
    wpm: hp.wpm,
    accuracy: hp.accuracy,
    position: i + 1,
    qualified: false,
  }));
  await db.saveResultsBatch(prelimRows);

  // Check if ALL heats in the active round are finished
  const allHeats = [...runtime.activeRound.heats.values()];
  const allDone = allHeats.every((h) => h.status === 'finished');

  if (!allDone) {
    io.to(`heat:${heat.id}`).emit('heat:waiting_round', {
      heatId: heat.id,
      players: serializeHeat(heat).players,
    });
    await emitAdminState();
    return;
  }

  await finalizeActiveRound();
}

async function finalizeActiveRound() {
  const round = runtime.activeRound;
  if (!round) return;

  const allDbResults = await db.getResultsForRound(round.id);
  const heatEntries = [];
  for (const heat of round.heats.values()) {
    const mine = allDbResults.filter((r) => r.heatId === heat.id);
    if (mine.length) {
      heatEntries.push({
        heatId: heat.id,
        heatNumber: heat.heatNumber,
        results: mine,
      });
    } else {
      heatEntries.push({
        heatId: heat.id,
        heatNumber: heat.heatNumber,
        results: [...heat.players.values()].map((hp) => ({
          roll: hp.roll,
          name: hp.name,
          correctChars: hp.correctChars,
          accuracy: hp.accuracy,
          wpm: hp.wpm,
        })),
      });
    }
  }

  const evaluation = evaluateRound(
    heatEntries,
    round.isRematch ? round.targetQualifiers : null
  );

  // Persist final ranked positions & qualification flags for every player in the round
  const saveRows = [];
  for (const h of evaluation.rankedHeats) {
    for (const r of h.results) {
      saveRows.push({
        roundId: round.id,
        roundNumber: round.roundNumber,
        heatId: h.heatId,
        heatNumber: h.heatNumber,
        roll: r.roll,
        name: r.name,
        correctChars: r.correctChars,
        wpm: r.wpm,
        accuracy: r.accuracy,
        position: r.position,
        qualified: r.qualified,
      });
    }
  }
  await db.saveResultsBatch(saveRows);
  await db.completeRound(round.id);

  // Update player statuses
  const qualifiedSet = new Set(evaluation.qualified.map((r) => r.roll));
  const eliminatedSet = new Set(evaluation.eliminated.map((r) => r.roll));
  const rematchSet = new Set(evaluation.rematchPlayers.map((r) => r.roll));

  for (const r of evaluation.qualified) {
    await db.updatePlayerStatus(r.roll, 'qualified');
  }
  for (const r of evaluation.eliminated) {
    await db.updatePlayerStatus(r.roll, 'eliminated');
  }
  for (const r of evaluation.rematchPlayers) {
    await db.updatePlayerStatus(r.roll, 'qualified');
  }

  // Emit individual result to each player in their heat
  for (const h of evaluation.rankedHeats) {
    for (const r of h.results) {
      const sockId = runtime.rollToSocket.get(r.roll);
      if (sockId) {
        const outcome = rematchSet.has(r.roll)
          ? 'rematch'
          : qualifiedSet.has(r.roll)
          ? 'qualified'
          : 'eliminated';
        io.to(sockId).emit('race:result', {
          roundNumber: round.roundNumber,
          heatNumber: h.heatNumber,
          isFinal: round.isFinal || evaluation.isFinal,
          isRematch: round.isRematch,
          position: r.position,
          correctChars: r.correctChars,
          wpm: r.wpm,
          accuracy: r.accuracy,
          qualified: qualifiedSet.has(r.roll),
          outcome,
          champion:
            (round.isFinal || (evaluation.isFinal && !evaluation.rematchNeeded)) &&
            qualifiedSet.has(r.roll),
        });
      }
    }
  }

  if (evaluation.rematchNeeded) {
    runtime.pendingRematch = {
      players: evaluation.rematchPlayers,
      slots: evaluation.rematchSlots,
      reason: evaluation.rematchReason,
      parentRoundNumber: round.roundNumber,
      wasFinal: round.isFinal || evaluation.isFinal,
    };
  } else {
    runtime.pendingRematch = null;
    if (round.isFinal || evaluation.isFinal) {
      runtime.tournamentComplete = true;
      runtime.champion = evaluation.qualified[0] || null;
    }
  }

  runtime.activeRound = null;
  await emitAdminState();
}

async function launchRound({ isRematch = false } = {}) {
  if (runtime.activeRound) {
    throw new Error('A round is already running.');
  }

  const allPlayers = await db.getAllPlayers();
  let contenders = [];
  let targetQualifiers = 1;
  let isFinal = false;

  if (isRematch && runtime.pendingRematch) {
    const rollSet = new Set(runtime.pendingRematch.players.map((p) => p.roll));
    contenders = allPlayers.filter((p) => rollSet.has(p.roll));
    targetQualifiers = runtime.pendingRematch.slots;
    isFinal = runtime.pendingRematch.wasFinal || contenders.length <= 1;
    runtime.pendingRematch = null;
  } else {
    contenders = allPlayers.filter(
      (p) => p.approved && !p.isLate && (p.status === 'lobby' || p.status === 'qualified')
    );
    if (contenders.length < 1) {
      throw new Error('No eligible players in lobby.');
    }
    const heatGroups = splitIntoBalancedHeats(contenders, 5, true);
    isFinal = contenders.length <= 5;
    targetQualifiers = isFinal ? 1 : Math.ceil(heatGroups.length / 5) * 5;
  }

  runtime.contestStarted = true;
  runtime.tournamentComplete = false;
  runtime.champion = null;

  const roundNumber = (await db.getRoundCount()) + 1;
  const stage = getStageInfo({
    roundNumber,
    isFinal,
    isRematch,
    totalPlayers: contenders.length,
  });
  const text = generateRoundText(520, stage.key);
  const roundRec = await db.createRound({
    roundNumber,
    isFinal,
    isRematch,
    targetQualifiers,
    text,
  });

  const heatGroups = splitIntoBalancedHeats(contenders, 5, true);
  const heatsMap = new Map();

  for (let i = 0; i < heatGroups.length; i++) {
    const group = heatGroups[i];
    const heatRec = await db.createHeat({
      roundId: roundRec.id,
      heatNumber: i + 1,
      playerRolls: group.map((p) => p.roll),
    });
    const hr = createHeatRuntime(heatRec, roundRec, group);
    heatsMap.set(heatRec.id, hr);

    for (const p of group) {
      await db.updatePlayerStatus(p.roll, 'racing');
      const sockId = runtime.rollToSocket.get(p.roll);
      if (sockId) {
        const s = io.sockets.sockets.get(sockId);
        if (s) {
          for (const r of s.rooms) {
            if (r.startsWith('heat:')) s.leave(r);
          }
          s.join(`heat:${heatRec.id}`);
        }
      }
    }
  }

  runtime.activeRound = {
    id: roundRec.id,
    roundNumber: roundRec.roundNumber,
    isFinal: roundRec.isFinal,
    isRematch: roundRec.isRematch,
    targetQualifiers: roundRec.targetQualifiers,
    text: roundRec.text,
    stage,
    heats: heatsMap,
  };

  for (const heat of heatsMap.values()) {
    startHeatClock(heat, text);
  }

  await emitLobbyCount();
  await emitAdminState();
  return roundRec;
}

async function rerunHeat(heatId) {
  if (!runtime.activeRound) {
    throw new Error('No active round.');
  }
  const heat = runtime.activeRound.heats.get(Number(heatId));
  if (!heat) {
    throw new Error('Heat not found.');
  }

  clearTimeout(heat.timer);
  clearTimeout(heat.countdownTimer);
  await db.clearHeatResults(heat.id);

  for (const hp of heat.players.values()) {
    hp.correctChars = 0;
    hp.totalKeystrokes = 0;
    hp.errorKeystrokes = 0;
    hp.errorActive = false;
    hp.recentKeys = [];
    hp.lastCharAt = 0;
    hp.rejectedCount = 0;
    hp.accuracy = 100;
    hp.wpm = 0;
    hp.position = hp.lane + 1;
    hp.qualified = false;
    await db.updatePlayerStatus(hp.roll, 'racing');
    const sockId = runtime.rollToSocket.get(hp.roll);
    if (sockId) {
      const s = io.sockets.sockets.get(sockId);
      if (s) s.join(`heat:${heat.id}`);
    }
  }

  startHeatClock(heat, runtime.activeRound.text);
  await emitAdminState();
}

/* ---- Live 10Hz Broadcast Loop ---- */
function startBroadcastLoop() {
  if (runtime.broadcastTimer) clearInterval(runtime.broadcastTimer);
  runtime.broadcastTimer = setInterval(() => {
    if (!runtime.activeRound) return;
    let anyActive = false;
    for (const heat of runtime.activeRound.heats.values()) {
      if (heat.status === 'running' || heat.status === 'countdown') {
        anyActive = true;
        const payload = serializeHeat(heat);
        io.to(`heat:${heat.id}`).emit('heat:tick', payload);
      }
    }
    if (anyActive) {
      io.to('admin').emit('admin:heats', [...runtime.activeRound.heats.values()].map(serializeHeat));
    }
  }, 100);
}

/* ---- Recover active round on restart ---- */
async function recoverOnBoot() {
  const active = await db.getActiveRound();
  if (!active) return;
  runtime.contestStarted = true;
  const dbHeats = await db.getHeatsForRound(active.id);
  const allPlayers = await db.getAllPlayers();
  const byRoll = new Map(allPlayers.map((p) => [p.roll, p]));
  const heatsMap = new Map();

  for (const h of dbHeats) {
    const group = h.players.map((roll) => byRoll.get(roll)).filter(Boolean);
    const hr = createHeatRuntime(h, active, group);
    if (hr.status === 'running' || hr.status === 'countdown') {
      hr.status = 'interrupted';
      await db.markHeatStatus(hr.id, 'interrupted');
    }
    heatsMap.set(hr.id, hr);
  }

  const totalRecovered = [...heatsMap.values()].reduce((s, h) => s + h.players.size, 0);
  runtime.activeRound = {
    id: active.id,
    roundNumber: active.roundNumber,
    isFinal: active.isFinal,
    isRematch: active.isRematch,
    targetQualifiers: active.targetQualifiers,
    text: active.text,
    stage: getStageInfo({
      roundNumber: active.roundNumber,
      isFinal: active.isFinal,
      isRematch: active.isRematch,
      totalPlayers: totalRecovered,
    }),
    heats: heatsMap,
  };
  console.log(`[Boot] Recovered active Round ${active.roundNumber} (${heatsMap.size} heats). Interrupted heats can be rerun from /admin.`);
}

/* ---- REST API ---- */
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, contestStarted: runtime.contestStarted });
});

app.post('/api/admin/login', (req, res) => {
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  if (!checkLoginRateLimit(ip)) {
    return res.status(429).json({ error: 'Too many attempts. Wait a minute and try again.' });
  }
  const { password } = req.body || {};
  if (!safePasswordEqual(password, ADMIN_PASSWORD)) {
    return res.status(401).json({ error: 'Invalid password' });
  }
  const token = makeAdminToken();
  res.json({ token });
});

app.post('/api/admin/realtime/live', requireAdmin, async (_req, res) => {
  if (!adminRealtime) {
    return res.json({ enabled: false });
  }
  try {
    const sealed = await adminRealtime.sealAdminQueries();
    res.json({ enabled: true, ...sealed });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/state', requireAdmin, async (_req, res) => {
  const players = await db.getAllPlayers();
  const studentCount = await db.countStudents();
  const results = await db.getAllResults();
  res.json({
    contestStarted: runtime.contestStarted,
    tournamentComplete: runtime.tournamentComplete,
    champion: runtime.champion,
    studentCount,
    players: players.map(safePlayerPayload),
    activeRound: runtime.activeRound
      ? {
          id: runtime.activeRound.id,
          roundNumber: runtime.activeRound.roundNumber,
          isFinal: runtime.activeRound.isFinal,
          isRematch: runtime.activeRound.isRematch,
          targetQualifiers: runtime.activeRound.targetQualifiers,
          heats: [...runtime.activeRound.heats.values()].map(serializeHeat),
        }
      : null,
    pendingRematch: runtime.pendingRematch,
    results,
  });
});

app.post('/api/admin/students-csv', requireAdmin, async (req, res) => {
  try {
    const csvText = typeof req.body === 'string' ? req.body : req.body?.csv || '';
    const rows = parseStudentsCsv(csvText);
    if (!rows.length) {
      return res.status(400).json({ error: 'No valid rows found. Expected columns: roll,name' });
    }
    const count = await db.upsertStudents(rows);
    await emitAdminState();
    res.json({ imported: count });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/approve/:roll', requireAdmin, async (req, res) => {
  const roll = String(req.params.roll || '').toUpperCase();
  const p = await db.getPlayer(roll);
  if (!p) return res.status(404).json({ error: 'Player not found' });
  const nextStatus = p.isLate ? 'spectator' : 'lobby';
  await db.updatePlayerStatus(roll, nextStatus, true);
  const sockId = runtime.rollToSocket.get(roll);
  if (sockId) {
    io.to(sockId).emit('player:approved', { status: nextStatus });
  }
  await emitLobbyCount();
  await emitAdminState();
  res.json({ ok: true });
});

app.post('/api/admin/remove/:roll', requireAdmin, async (req, res) => {
  const roll = String(req.params.roll || '').toUpperCase();
  const sockId = runtime.rollToSocket.get(roll);
  if (sockId) {
    io.to(sockId).emit('player:removed');
  }
  await db.deletePlayer(roll);
  await recomputeAllUsernames();
  await emitLobbyCount();
  await emitAdminState();
  res.json({ ok: true });
});

app.post('/api/admin/approve-all', requireAdmin, async (_req, res) => {
  const updated = await db.approveAllPending();
  for (const p of updated) {
    const sockId = runtime.rollToSocket.get(p.roll);
    if (sockId) {
      io.to(sockId).emit('player:approved', { status: p.status });
    }
  }
  await emitLobbyCount();
  await emitAdminState();
  res.json({ ok: true, approved: updated.length });
});

app.post('/api/admin/reset-contest', requireAdmin, async (_req, res) => {
  if (runtime.activeRound) {
    for (const h of runtime.activeRound.heats.values()) {
      clearTimeout(h.timer);
      clearTimeout(h.countdownTimer);
    }
  }
  runtime.activeRound = null;
  runtime.pendingRematch = null;
  runtime.contestStarted = false;
  runtime.tournamentComplete = false;
  runtime.champion = null;
  await db.resetContestKeepStudents();
  io.emit('player:removed');
  await emitLobbyCount();
  await emitAdminState();
  res.json({ ok: true });
});

app.post('/api/admin/reset-device/:roll', requireAdmin, async (req, res) => {
  const roll = String(req.params.roll || '').toUpperCase();
  await db.resetDevice(roll);
  await emitAdminState();
  res.json({ ok: true });
});

app.post('/api/admin/start-round', requireAdmin, async (req, res) => {
  try {
    const isRematch = Boolean(req.body?.isRematch);
    const round = await launchRound({ isRematch });
    res.json({ ok: true, roundId: round.id, roundNumber: round.roundNumber });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/admin/rerun-heat/:heatId', requireAdmin, async (req, res) => {
  try {
    await rerunHeat(req.params.heatId);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

function csvSafeCell(value) {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

app.get('/api/admin/export-csv', requireAdmin, async (_req, res) => {
  const results = await db.getAllResults();
  const header = 'roll,name,round,heat,correct_chars,wpm,accuracy,position,qualified';
  const lines = results.map((r) => {
    return `${csvSafeCell(r.roll)},${csvSafeCell(r.name)},${r.roundNumber},${r.heatNumber},${r.correctChars},${r.wpm},${r.accuracy},${r.position},${r.qualified}`;
  });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="typerush-results.csv"');
  res.send([header, ...lines].join('\n'));
});

/* ---- Socket.IO Events ---- */
io.on('connection', (socket) => {
  const socketRate = { lookup: 0, register: 0, resetAt: Date.now() + 10_000 };
  const allowSocketAction = (key, max) => {
    const now = Date.now();
    if (now > socketRate.resetAt) {
      socketRate.lookup = 0;
      socketRate.register = 0;
      socketRate.resetAt = now + 10_000;
    }
    socketRate[key] += 1;
    return socketRate[key] <= max;
  };
  socket.on('admin:join', (token, cb) => {
    if (!verifyAdminToken(token)) {
      cb?.({ ok: false });
      return;
    }
    socket.join('admin');
    cb?.({ ok: true });
    emitAdminState();
  });

  socket.on('spectator:listHeats', (cb) => {
    if (!runtime.activeRound) return cb?.({ heats: [] });
    const list = [...runtime.activeRound.heats.values()].map((h) => ({
      id: h.id,
      heatNumber: h.heatNumber,
      stageLabel: runtime.activeRound.stage?.label || `Round ${h.roundNumber}`,
      status: h.status,
    }));
    cb?.({ heats: list });
  });

  socket.on('spectator:watchHeat', (heatId, cb) => {
    if (!runtime.activeRound) return cb?.({ ok: false });
    const heat = runtime.activeRound.heats.get(Number(heatId));
    if (!heat) return cb?.({ ok: false });
    for (const r of socket.rooms) {
      if (r.startsWith('heat:')) socket.leave(r);
    }
    socket.join(`heat:${heat.id}`);
    cb?.({ ok: true, heat: serializeHeat(heat) });
  });

  socket.on('player:lookup', async (rawRoll, cb) => {
    if (!allowSocketAction('lookup', 20)) {
      return cb?.({ ok: false, error: 'Too many requests. Wait a moment.' });
    }
    const roll = String(rawRoll || '').trim().toUpperCase();
    if (!roll) return cb?.({ ok: false, error: 'Enter a valid roll number.' });
    const student = await db.findStudent(roll);
    const existing = await db.getPlayer(roll);
    cb?.({
      ok: true,
      roll,
      found: Boolean(student),
      name: student?.name || existing?.name || '',
      alreadyRegistered: Boolean(existing),
    });
  });

  socket.on('player:register', async ({ roll: rawRoll, name: rawName, deviceToken, carId }, cb) => {
    if (!allowSocketAction('register', 10)) {
      return cb?.({ ok: false, error: 'Too many requests. Wait a moment.' });
    }
    try {
      const roll = String(rawRoll || '').trim().toUpperCase();
      if (!roll) return cb?.({ ok: false, error: 'Roll number is required.' });
      if (!deviceToken) return cb?.({ ok: false, error: 'Device token missing.' });

      const existing = await db.getPlayer(roll);
      if (existing && existing.deviceToken && existing.deviceToken !== deviceToken) {
        return cb?.({
          ok: false,
          error: 'This roll number is already active on another device. Ask the admin to reset it.',
        });
      }

      const student = await db.findStudent(roll);
      const finalName = student ? student.name : String(rawName || '').trim();
      if (!finalName) return cb?.({ ok: false, error: 'Please enter your name.' });

      const isLate = Boolean(!existing && runtime.contestStarted);
      const approved = existing ? existing.approved : Boolean(student);
      const status = existing
        ? existing.status
        : isLate
        ? 'spectator'
        : approved
        ? 'lobby'
        : 'pending_approval';

      const safeCarId = VALID_CAR_IDS.has(carId) ? carId : existing?.carId || 'williams-fw46';
      const player = await db.upsertPlayer({
        roll,
        name: finalName,
        username: existing?.username || finalName.split(' ').pop(),
        carId: safeCarId,
        deviceToken,
        status,
        approved,
        isLate,
        currentRoundId: existing?.currentRoundId || null,
      });

      await recomputeAllUsernames();
      const updated = await db.getPlayer(roll);

      runtime.socketToRoll.set(socket.id, roll);
      runtime.rollToSocket.set(roll, socket.id);

      const heat = findPlayerHeat(roll);
      if (heat) {
        socket.join(`heat:${heat.id}`);
      } else if (isLate && runtime.activeRound) {
        const firstHeat = runtime.activeRound.heats.values().next().value;
        if (firstHeat) socket.join(`heat:${firstHeat.id}`);
      }

      await emitLobbyCount();
      await emitAdminState();

      cb?.({
        ok: true,
        player: safePlayerPayload(updated),
        contestStarted: runtime.contestStarted,
        activeHeat: heat ? serializeHeat(heat) : null,
        text: heat && runtime.activeRound ? runtime.activeRound.text : null,
        serverTimeMs: Date.now(),
      });
    } catch (err) {
      cb?.({ ok: false, error: err.message });
    }
  });

  socket.on('player:reconnect', async ({ roll: rawRoll, deviceToken }, cb) => {
    const roll = String(rawRoll || '').trim().toUpperCase();
    const player = await db.getPlayer(roll);
    if (!player) return cb?.({ ok: false });
    if (player.deviceToken && player.deviceToken !== deviceToken) {
      return cb?.({ ok: false, error: 'Roll locked to another device.' });
    }
    runtime.socketToRoll.set(socket.id, roll);
    runtime.rollToSocket.set(roll, socket.id);

    const heat = findPlayerHeat(roll);
    if (heat) socket.join(`heat:${heat.id}`);

    const lastResult = await db.getLatestResultForRoll(roll);
    const availableHeats = runtime.activeRound
      ? [...runtime.activeRound.heats.values()].map((h) => ({
          id: h.id,
          heatNumber: h.heatNumber,
          stageLabel: runtime.activeRound.stage?.label || `Round ${h.roundNumber}`,
          status: h.status,
        }))
      : [];

    await emitAdminState();
    cb?.({
      ok: true,
      player: safePlayerPayload(player),
      contestStarted: runtime.contestStarted,
      activeHeat: heat ? serializeHeat(heat) : null,
      text: heat && runtime.activeRound ? runtime.activeRound.text : null,
      lastResult,
      availableHeats,
      serverTimeMs: Date.now(),
    });
  });

  socket.on('player:selectCar', async ({ carId }, cb) => {
    const roll = runtime.socketToRoll.get(socket.id);
    const safeCarId = typeof carId === 'string' && VALID_CAR_IDS.has(carId) ? carId : null;
    if (!roll || !safeCarId) return cb?.({ ok: false });
    await db.updatePlayerCar(roll, safeCarId);
    const heat = findPlayerHeat(roll);
    if (heat && heat.players.has(roll)) {
      heat.players.get(roll).carId = safeCarId;
    }
    await emitAdminState();
    cb?.({ ok: true });
  });

  socket.on('race:key', ({ type, char }) => {
    const roll = runtime.socketToRoll.get(socket.id);
    if (!roll || !runtime.activeRound) return;
    const heat = findPlayerHeat(roll);
    if (!heat || heat.status !== 'running') return;
    const hp = heat.players.get(roll);
    if (!hp) return;

    const now = Date.now();
    if (heat.endTimeMs && now > heat.endTimeMs + 500) return;

    if (type === 'backspace') {
      if (hp.errorActive) {
        hp.errorActive = false;
      }
      return;
    }

    if (type !== 'char' || typeof char !== 'string' || char.length !== 1) return;
    if (hp.errorActive) {
      // Must fix typo with Backspace before continuing
      return;
    }

    // Anti-cheat speed check: reject impossible bursts or sustained WPM
    hp.recentKeys.push(now);
    const cutoff500 = now - 500;
    while (hp.recentKeys.length && hp.recentKeys[0] < cutoff500) {
      hp.recentKeys.shift();
    }
    if (hp.recentKeys.length > MAX_BURST_CPS * 0.5) {
      hp.rejectedCount += 1;
      return;
    }
    const elapsedSec = Math.max(0.5, (now - heat.startTimeMs) / 1000);
    if (elapsedSec > 3) {
      const currentWpm = (hp.correctChars / 5) / (elapsedSec / 60);
      if (currentWpm > MAX_SUSTAINED_WPM) {
        hp.rejectedCount += 1;
        return;
      }
    }

    hp.totalKeystrokes += 1;
    const expected = runtime.activeRound.text[hp.correctChars];
    if (expected === undefined) return;

    if (char === expected) {
      hp.correctChars += 1;
      hp.lastCharAt = now;
    } else {
      hp.errorKeystrokes += 1;
      hp.errorActive = true;
    }

    hp.accuracy = hp.totalKeystrokes > 0
      ? ((hp.totalKeystrokes - hp.errorKeystrokes) / hp.totalKeystrokes) * 100
      : 100;
    hp.wpm = (hp.correctChars / 5) / (elapsedSec / 60);
  });

  socket.on('disconnect', () => {
    const roll = runtime.socketToRoll.get(socket.id);
    if (roll) {
      runtime.socketToRoll.delete(socket.id);
      if (runtime.rollToSocket.get(roll) === socket.id) {
        runtime.rollToSocket.delete(roll);
      }
      emitAdminState();
    }
  });
});

/* ---- Static Vite build serving ---- */
app.get('/admin', (_req, res) => {
  res.sendFile(path.join(DIST_DIR, 'admin.html'));
});

app.use(express.static(DIST_DIR));

app.get('*', (_req, res) => {
  res.sendFile(path.join(DIST_DIR, 'index.html'));
});

/* ---- Boot ---- */
await db.init();
await recoverOnBoot();
startBroadcastLoop();

server.listen(PORT, () => {
  console.log(`[TypeRush Lab Contest] Listening on http://localhost:${PORT}`);
});
