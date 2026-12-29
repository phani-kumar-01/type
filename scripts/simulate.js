/**
 * Full tournament simulation script.
 * Usage: node scripts/simulate.js [playerCount]
 * Example: node scripts/simulate.js 67
 */
import {
  assignUsernames,
  computeNextRoundSize,
  evaluateRound,
  splitIntoBalancedHeats,
} from '../server/tournament.js';
import { generateRoundText } from '../server/words.js';

const FIRST_NAMES = ['Aarav', 'Diya', 'Rohan', 'Meera', 'Kabir', 'Ananya', 'Vikram', 'Sneha', 'Arjun', 'Priya'];
const LAST_NAMES = ['Sharma', 'Reddy', 'Patel', 'Nair', 'Singh', 'Iyer', 'Verma', 'Rao'];

function makePlayers(count) {
  const players = [];
  for (let i = 1; i <= count; i++) {
    const roll = `CS${String(i).padStart(3, '0')}`;
    const name = `${FIRST_NAMES[i % FIRST_NAMES.length]} ${LAST_NAMES[i % LAST_NAMES.length]}`;
    players.push({ roll, name, skill: 42 + (i % 7) * 14 + Math.random() * 18 });
  }
  return players;
}

function assert(cond, msg) {
  if (!cond) throw new Error(`SIM ASSERTION FAILED: ${msg}`);
}

export function runSimulation(count, { forceTie = false } = {}) {
  assert(Number.isInteger(count) && count >= 1, `Invalid player count: ${count}`);

  const allPlayers = makePlayers(count);
  const usernames = assignUsernames(allPlayers);
  const uniqueNames = new Set(usernames.values());
  assert(uniqueNames.size === count, `Expected ${count} unique usernames, got ${uniqueNames.size}`);

  let active = [...allPlayers];
  let roundNum = 1;
  let rematchCount = 0;
  let totalResultsSaved = 0;
  let champion = null;

  console.log(`\n=== SIMULATING ${count} PLAYERS ===`);

  while (active.length > 0 && roundNum < 25) {
    const text = generateRoundText(520);
    assert(text.split(' ').length >= 500, 'Round text should have >= 500 words');
    assert(text === text.toLowerCase(), 'Round text must be lowercase');

    const heats = splitIntoBalancedHeats(active, 5, true);
    const maxHeat = Math.max(...heats.map((h) => h.length));
    const minHeat = Math.min(...heats.map((h) => h.length));
    assert(maxHeat <= 5, `Heat exceeded 5 players: ${maxHeat}`);
    assert(maxHeat - minHeat <= 1, `Heats unbalanced: min=${minHeat}, max=${maxHeat}`);

    const isFinal = active.length <= 5;
    const expectedNext = computeNextRoundSize(active.length, heats.length);

    const heatEntries = heats.map((group, idx) => ({
      heatId: roundNum * 1000 + idx,
      heatNumber: idx + 1,
      results: group.map((p) => {
        const correctChars = Math.round(p.skill * 10 + (Math.random() - 0.5) * 20);
        const accuracy = Number((90 + Math.random() * 10).toFixed(2));
        return {
          roll: p.roll,
          name: p.name,
          correctChars: Math.max(0, correctChars),
          accuracy,
          wpm: Number(((correctChars / 5) / 2).toFixed(2)),
        };
      }),
    }));

    // Optional forced tie test at the exact 1st-place cutoff
    if (forceTie && roundNum === 1 && heatEntries.length === 1 && heatEntries[0].results.length >= 2) {
      heatEntries[0].results[0].correctChars = 999;
      heatEntries[0].results[0].accuracy = 99.5;
      heatEntries[0].results[1].correctChars = 999;
      heatEntries[0].results[1].accuracy = 99.5;
    }

    const ev = evaluateRound(heatEntries);
    totalResultsSaved += heatEntries.reduce((s, h) => s + h.results.length, 0);

    console.log(
      `Round ${roundNum} (${isFinal ? 'FINAL' : 'HEAT'}): ${active.length} players -> ${heats.length} heat(s) [${heats.map((h) => h.length).join(',')}] -> target ${expectedNext}`
    );

    if (ev.rematchNeeded) {
      rematchCount += 1;
      console.log(`  ↳ Rematch triggered: ${ev.rematchReason} (${ev.rematchPlayers.length} tied for ${ev.rematchSlots} slot(s))`);
      // Resolve rematch with distinct random tie-breaker scores
      const rematchHeat = [
        {
          heatId: roundNum * 1000 + 999,
          heatNumber: 1,
          results: ev.rematchPlayers.map((p, i) => ({
            roll: p.roll,
            name: p.name,
            correctChars: 600 - i * 3,
            accuracy: 99,
            wpm: Number((((600 - i * 3) / 5) / 2).toFixed(2)),
          })),
        },
      ];
      const remEv = evaluateRound(rematchHeat, ev.rematchSlots);
      assert(!remEv.rematchNeeded, 'Rematch should resolve cleanly with distinct scores');
      const nextQualifiers = [...ev.qualified, ...remEv.qualified];
      assert(nextQualifiers.length === expectedNext, `Expected ${expectedNext} qualifiers after rematch, got ${nextQualifiers.length}`);
      active = nextQualifiers.map((q) => allPlayers.find((p) => p.roll === q.roll));
    } else {
      assert(ev.qualified.length === expectedNext, `Expected ${expectedNext} qualifiers, got ${ev.qualified.length}`);
      active = ev.qualified.map((q) => allPlayers.find((p) => p.roll === q.roll));
    }

    if (isFinal) {
      assert(active.length === 1, `Final must yield 1 champion, got ${active.length}`);
      champion = active[0];
      break;
    }

    roundNum++;
  }

  assert(Boolean(champion), `No champion produced for ${count} players`);
  console.log(`  ✓ Champion: ${champion.name} (${champion.roll}) | Total results logged: ${totalResultsSaved} | Rematches: ${rematchCount}`);
}

const argCount = process.argv[2] ? Number(process.argv[2]) : null;
const counts = argCount ? [argCount] : [4, 12, 67, 80, 200];

for (const c of counts) {
  runSimulation(c, { forceTie: c === 4 });
}
console.log('\nALL SIMULATIONS PASSED.');
