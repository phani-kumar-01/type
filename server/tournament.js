/**
 * Pure tournament logic for TypeRush Lab Contest.
 * Reusable by both server/index.js and scripts/simulate.js.
 */

export function extractLastName(fullName) {
  const clean = String(fullName || '').trim().replace(/\s+/g, ' ');
  if (!clean) return 'Driver';
  const parts = clean.split(' ');
  const last = parts[parts.length - 1];
  return last.replace(/[^a-zA-Z0-9'-]/g, '') || 'Driver';
}

export function lastTwoDigits(roll) {
  const digits = String(roll || '').replace(/\D/g, '');
  if (digits.length >= 2) return digits.slice(-2);
  const raw = String(roll || '').trim();
  return raw.slice(-2).padStart(2, '0');
}

/**
 * Username is the last name; add last 2 roll digits if duplicated.
 * Returns a Map<roll, username>.
 */
export function assignUsernames(players) {
  const baseCounts = new Map();
  for (const p of players) {
    const base = extractLastName(p.name).toLowerCase();
    baseCounts.set(base, (baseCounts.get(base) || 0) + 1);
  }

  const used = new Set();
  const result = new Map();

  for (const p of players) {
    const base = extractLastName(p.name);
    const key = base.toLowerCase();
    let candidate = baseCounts.get(key) > 1 ? `${base}${lastTwoDigits(p.roll)}` : base;

    if (used.has(candidate.toLowerCase())) {
      let suffix = 2;
      while (used.has(`${candidate}_${suffix}`.toLowerCase())) {
        suffix++;
      }
      candidate = `${candidate}_${suffix}`;
    }

    used.add(candidate.toLowerCase());
    result.set(p.roll, candidate);
  }

  return result;
}

/**
 * Fisher-Yates shuffle (non-mutating).
 */
export function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Split players into balanced heats of at most maxPerHeat (default 5).
 * Examples:
 *  - 4 -> [4]
 *  - 12 -> [4, 4, 4]
 *  - 67 -> 14 heats (11 heats of 5, 3 heats of 4)
 *  - 80 -> 16 heats of 5
 *  - 200 -> 40 heats of 5
 */
export function splitIntoBalancedHeats(players, maxPerHeat = 5, shouldShuffle = true) {
  if (!players.length) return [];
  const pool = shouldShuffle ? shuffle(players) : [...players];
  const numHeats = Math.ceil(pool.length / maxPerHeat);
  const baseSize = Math.floor(pool.length / numHeats);
  const remainder = pool.length % numHeats;

  const heats = [];
  let offset = 0;
  for (let h = 0; h < numHeats; h++) {
    const size = baseSize + (h < remainder ? 1 : 0);
    heats.push(pool.slice(offset, offset + size));
    offset += size;
  }
  return heats;
}

/**
 * Ranking comparator: correctChars DESC, then accuracy DESC.
 */
export function comparePerformance(a, b) {
  const charDiff = (b.correctChars || 0) - (a.correctChars || 0);
  if (charDiff !== 0) return charDiff;
  const accDiff = (b.accuracy || 0) - (a.accuracy || 0);
  if (Math.abs(accDiff) > 0.0001) return accDiff;
  return 0;
}

export function isTie(a, b) {
  return (a.correctChars || 0) === (b.correctChars || 0) &&
    Math.abs((a.accuracy || 0) - (b.accuracy || 0)) <= 0.0001;
}

/**
 * Compute qualification size for a round with `numHeats` heats.
 * If more than 5 players originally, next round size = number of heats rounded up to multiple of 5.
 * With 5 or fewer total players, it is the Final (only 1st place wins).
 */
export function computeNextRoundSize(totalPlayers, numHeats) {
  if (totalPlayers <= 5) return 1; // Final: top 1 champion
  return Math.ceil(numHeats / 5) * 5;
}

/**
 * Evaluate a completed round across all its heats.
 * Each heat entry: { heatId, heatNumber, results: [{ roll, name, correctChars, accuracy, wpm, ... }] }
 *
 * Returns:
 * {
 *   isFinal: boolean,
 *   targetQualifiers: number,
 *   rankedHeats: [...],        // each result annotated with heatPosition, qualified
 *   qualified: [...],          // guaranteed qualifiers
 *   eliminated: [...],         // guaranteed eliminated
 *   rematchNeeded: boolean,
 *   rematchPlayers: [...],     // players tied at qualification boundary
 *   rematchSlots: number,      // how many of rematchPlayers advance
 *   rematchReason: string | null
 * }
 */
export function evaluateRound(heatEntries, targetOverride = null) {
  const totalPlayers = heatEntries.reduce((s, h) => s + h.results.length, 0);
  const numHeats = heatEntries.length;
  const isFinal = targetOverride == null && totalPlayers <= 5;
  const targetQualifiers = targetOverride != null
    ? targetOverride
    : computeNextRoundSize(totalPlayers, numHeats);

  const rankedHeats = [];
  const winners = [];
  const nonWinners = [];

  for (const heat of heatEntries) {
    const sorted = [...heat.results].sort(comparePerformance);
    const ranks = [];
    const ranked = sorted.map((r, idx) => {
      // Competition ranking (1, 1, 3) for ties inside the heat
      let pos = idx + 1;
      if (idx > 0 && isTie(sorted[idx], sorted[idx - 1])) {
        pos = ranks[idx - 1];
      }
      ranks.push(pos);
      return { ...r, heatId: heat.heatId, heatNumber: heat.heatNumber, position: pos, qualified: false };
    });

    rankedHeats.push({ heatId: heat.heatId, heatNumber: heat.heatNumber, results: ranked });

    // For non-final multi-heat rounds: all heat winners (position === 1) qualify!
    if (!isFinal && targetOverride == null && numHeats > 1) {
      const topScore = ranked[0];
      const heatWinners = ranked.filter((r) => isTie(r, topScore));
      if (heatWinners.length > 1) {
        // Check if we can safely give all tied heat winners a winner slot
        winners.push(...heatWinners);
        nonWinners.push(...ranked.filter((r) => !isTie(r, topScore)));
      } else if (ranked.length > 0) {
        winners.push(ranked[0]);
        nonWinners.push(...ranked.slice(1));
      }
    } else {
      // Final or rematch: rank everyone together
      nonWinners.push(...ranked);
    }
  }

  // Edge case: if tied heat winners exceed targetQualifiers, rematch those tied winners
  if (winners.length > targetQualifiers) {
    const sortedW = [...winners].sort(comparePerformance);
    return {
      isFinal,
      targetQualifiers,
      rankedHeats,
      qualified: [],
      eliminated: nonWinners,
      rematchNeeded: true,
      rematchPlayers: sortedW,
      rematchSlots: targetQualifiers,
      rematchReason: 'Tie among heat winners exceeds qualifying slots',
    };
  }

  const remainingSlots = targetQualifiers - winners.length;
  const sortedRest = [...nonWinners].sort(comparePerformance);

  let qualified = [...winners];
  let eliminated = [];
  let rematchNeeded = false;
  let rematchPlayers = [];
  let rematchSlots = 0;
  let rematchReason = null;

  if (remainingSlots <= 0) {
    eliminated = sortedRest;
  } else if (sortedRest.length <= remainingSlots) {
    qualified = [...qualified, ...sortedRest];
  } else {
    const cutoff = sortedRest[remainingSlots - 1];
    const nextAfter = sortedRest[remainingSlots];

    if (isTie(cutoff, nextAfter)) {
      // Split into strictly above cutoff, tied AT cutoff, strictly below cutoff
      const strictlyAbove = sortedRest.filter((r) => comparePerformance(r, cutoff) < 0);
      const tiedAtCutoff = sortedRest.filter((r) => isTie(r, cutoff));
      const strictlyBelow = sortedRest.filter((r) => comparePerformance(r, cutoff) > 0);

      qualified = [...qualified, ...strictlyAbove];
      eliminated = strictlyBelow;
      rematchNeeded = true;
      rematchPlayers = tiedAtCutoff;
      rematchSlots = remainingSlots - strictlyAbove.length;
      rematchReason = isFinal
        ? 'Tie for 1st place in the Final'
        : `Tie for final ${rematchSlots} qualifying slot${rematchSlots === 1 ? '' : 's'}`;
    } else {
      qualified = [...qualified, ...sortedRest.slice(0, remainingSlots)];
      eliminated = sortedRest.slice(remainingSlots);
    }
  }

  const qualifiedRolls = new Set(qualified.map((r) => r.roll));
  for (const h of rankedHeats) {
    for (const r of h.results) {
      r.qualified = qualifiedRolls.has(r.roll);
    }
  }

  return {
    isFinal,
    targetQualifiers,
    rankedHeats,
    qualified,
    eliminated,
    rematchNeeded,
    rematchPlayers,
    rematchSlots,
    rematchReason,
  };
}

/**
 * Parse a simple students.csv string (columns: roll,name).
 * Handles BOM, CRLF/LF, optional header row, and quoted fields.
 */
export function parseStudentsCsv(csvText) {
  const clean = String(csvText || '').replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const rows = [];

  for (let i = 0; i < lines.length; i++) {
    const parts = splitCsvLine(lines[i]);
    if (parts.length < 2) continue;
    const roll = parts[0].trim();
    const name = parts[1].trim();
    if (i === 0 && /^roll/i.test(roll) && /^name/i.test(name)) continue;
    if (!roll || !name) continue;
    rows.push({ roll: roll.toUpperCase(), name });
  }
  return rows;
}

function splitCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}
