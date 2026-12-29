/**
 * Connects N real Socket.IO fake players to the live server, registers them,
 * optionally starts the round as admin, and types characters live during the race.
 *
 * Usage: node scripts/liveBots.js [count=10] [url=http://localhost:3000] [adminPassword=admin123]
 */
import { io } from 'socket.io-client';

const COUNT = Number(process.argv[2] || 10);
const URL = process.argv[3] || 'http://localhost:3000';
const ADMIN_PASSWORD = process.argv[4] || process.env.ADMIN_PASSWORD || 'admin123';
const CARS = [
  'williams-fw46',
  'alpine-a524',
  'aston-amr24',
  'mercedes-w15',
  'mclaren-mp4-4',
  'ferrari-sf24',
  'mclaren-mcl38',
  'redbull-rb20',
];

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  console.log(`[LiveBots] Connecting ${COUNT} players to ${URL}...`);

  const loginRes = await fetch(`${URL}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: ADMIN_PASSWORD }),
  });
  if (!loginRes.ok) throw new Error(`Admin login failed: ${loginRes.status}`);
  const { token } = await loginRes.json();

  const bots = [];

  for (let i = 1; i <= COUNT; i++) {
    const roll = `23CS${String(i).padStart(3, '0')}`;
    const carId = CARS[(i - 1) % CARS.length];
    const targetWpm = 38 + i * 7 + Math.floor(Math.random() * 10);
    const socket = io(URL, { transports: ['websocket'] });

    const bot = {
      roll,
      carId,
      targetWpm,
      socket,
      text: '',
      cursor: 0,
      typingTimer: null,
      errorPending: false,
      name: '',
      username: '',
    };

    await new Promise((resolve) => {
      socket.on('connect', () => {
        socket.emit(
          'player:register',
          { roll, name: `Bot ${i}`, deviceToken: `live-bot-${roll}-${Date.now()}`, carId },
          (res) => {
            if (!res?.ok) {
              console.warn(`  [${roll}] register failed:`, res?.error);
            } else {
              bot.name = res.player.name;
              bot.username = res.player.username;
              console.log(`  [${roll}] joined as ${bot.username} (${carId}, ~${targetWpm} WPM)`);
            }
            resolve();
          }
        );
      });
    });

    socket.on('heat:countdown', (data) => {
      bot.text = data.text || '';
      bot.cursor = 0;
      bot.errorPending = false;
      console.log(`  [${roll}] Heat ${data.heatNumber} countdown (${data.isFinal ? 'FINAL' : 'R' + data.roundNumber})`);
    });

    socket.on('heat:start', () => {
      if (bot.typingTimer) clearInterval(bot.typingTimer);
      const charsPerSec = (bot.targetWpm * 5) / 60;
      const intervalMs = Math.max(65, Math.round(1000 / charsPerSec));
      bot.typingTimer = setInterval(() => {
        if (!bot.text || bot.cursor >= bot.text.length) return;
        if (bot.errorPending) {
          bot.errorPending = false;
          socket.emit('race:key', { type: 'backspace' });
          return;
        }
        // ~4% typo rate to exercise Backspace recovery live
        if (Math.random() < 0.04) {
          bot.errorPending = true;
          socket.emit('race:key', { type: 'char', char: '~' });
          return;
        }
        const ch = bot.text[bot.cursor++];
        socket.emit('race:key', { type: 'char', char: ch });
      }, intervalMs);
    });

    socket.on('heat:waiting_round', () => {
      if (bot.typingTimer) {
        clearInterval(bot.typingTimer);
        bot.typingTimer = null;
      }
      console.log(`  [${roll}] heat finished, waiting for round results`);
    });

    socket.on('race:result', (res) => {
      if (bot.typingTimer) {
        clearInterval(bot.typingTimer);
        bot.typingTimer = null;
      }
      console.log(
        `  [${roll}] RESULT: R${res.roundNumber} H${res.heatNumber} #${res.position} | ${res.correctChars} ch | ${res.wpm} WPM | ${res.accuracy}% | ${res.outcome.toUpperCase()}`
      );
    });

    bots.push(bot);
  }

  await sleep(600);
  console.log(`\n[LiveBots] Starting round with ${COUNT} players...`);
  const startRes = await fetch(`${URL}/api/admin/start-round`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ isRematch: false }),
  });
  const startJson = await startRes.json();
  if (!startRes.ok) {
    console.error('[LiveBots] Failed to start round:', startJson);
    process.exit(1);
  }
  console.log(`[LiveBots] Round ${startJson.roundNumber} LIVE! Open ${URL}/admin to watch the live heats.`);
}

main().catch((err) => {
  console.error('[LiveBots] Error:', err);
  process.exit(1);
});
