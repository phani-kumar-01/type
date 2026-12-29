import { getCarById } from '../data/cars.js';

const STORAGE_KEY = 'typerush_car_battle_v1';

const DEFAULT_STATE = {
  driverName: 'You',
  cash: 650,
  xp: 0,
  level: 1,
  lp: 120,
  ownedCars: ['williams-fw46'],
  equippedCar: 'williams-fw46',
  carPaints: { 'williams-fw46': 'williams' },
  bestWpm: 0,
  totalRaces: 0,
  wins: 0,
  winStreak: 0,
  bestWinStreak: 0,
  totalCharsTyped: 0,
  trackBestWpm: {},
  history: [],
  achievements: [],
  soundEnabled: true,
  selectedTrack: 'neon-expressway',
  selectedDifficulty: 'street',
  selectedCategory: 'racing',
  selectedMode: 'battle', // 'battle' | 'solo'
};

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_STATE);
    const parsed = JSON.parse(raw);
    const validIds = new Set(['williams-fw46', 'alpine-a524', 'aston-amr24', 'mercedes-w15', 'mclaren-mp4-4', 'ferrari-sf24', 'mclaren-mcl38', 'redbull-rb20']);
    const owned = Array.isArray(parsed.ownedCars) ? parsed.ownedCars.filter((id) => validIds.has(id)) : [];
    const safeOwned = owned.length ? owned : ['williams-fw46'];
    const safeEquipped = validIds.has(parsed.equippedCar) && safeOwned.includes(parsed.equippedCar) ? parsed.equippedCar : safeOwned[0];
    return {
      ...structuredClone(DEFAULT_STATE),
      ...parsed,
      carPaints: { ...DEFAULT_STATE.carPaints, ...(parsed.carPaints || {}) },
      ownedCars: safeOwned,
      equippedCar: safeEquipped,
      history: Array.isArray(parsed.history) ? parsed.history : [],
      achievements: Array.isArray(parsed.achievements) ? parsed.achievements : [],
      trackBestWpm: parsed.trackBestWpm || {},
    };
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

export function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

export function xpForNextLevel(level) {
  return 180 + (level - 1) * 95;
}

export function applyXp(state, amount) {
  state.xp += amount;
  let leveledUp = false;
  while (state.xp >= xpForNextLevel(state.level)) {
    state.xp -= xpForNextLevel(state.level);
    state.level += 1;
    leveledUp = true;
  }
  return leveledUp;
}

export function evaluateAchievements(state, raceSummary = null) {
  const unlocked = new Set(state.achievements);
  const newlyUnlocked = [];
  const grant = (id) => {
    if (!unlocked.has(id)) {
      unlocked.add(id);
      newlyUnlocked.push(id);
    }
  };

  if (state.wins >= 1) grant('first-win');
  if (state.bestWpm >= 80) grant('speed-80');
  if (state.bestWpm >= 100) grant('speed-100');
  if (state.ownedCars.length >= 4) grant('collector-4');
  if (state.ownedCars.includes('redbull-rb20')) grant('apex-owner');
  if (state.bestWinStreak >= 3) grant('streak-3');
  if (state.totalRaces >= 10) grant('veteran-10');

  if (raceSummary) {
    if (raceSummary.accuracy >= 100) grant('flawless');
    if (raceSummary.nitroUses >= 3) grant('nitro-master');
    if (raceSummary.place === 1 && raceSummary.trackId === 'apex-grand-prix') grant('grand-prix-win');
  }

  state.achievements = [...unlocked];
  return newlyUnlocked;
}

export function getEquippedPaintId(state) {
  const car = getCarById(state.equippedCar);
  return state.carPaints[car.id] || car.defaultPaint;
}

export function generateLeaderboard(state) {
  const bots = [
    { name: 'VortexKai', flag: 'JP', lp: 3480, bestWpm: 146, wins: 194 },
    { name: 'TurboElena', flag: 'DE', lp: 2940, bestWpm: 138, wins: 162 },
    { name: 'ApexNora', flag: 'GB', lp: 2420, bestWpm: 129, wins: 131 },
    { name: 'ByteSoren', flag: 'SE', lp: 1890, bestWpm: 118, wins: 109 },
    { name: 'RedlineZara', flag: 'BR', lp: 1460, bestWpm: 109, wins: 88 },
    { name: 'NitroRiku', flag: 'KR', lp: 1020, bestWpm: 97, wins: 67 },
    { name: 'ShiftLucas', flag: 'FR', lp: 740, bestWpm: 88, wins: 51 },
    { name: 'DriftMilo', flag: 'US', lp: 460, bestWpm: 76, wins: 34 },
    { name: 'GearheadMax', flag: 'CA', lp: 260, bestWpm: 63, wins: 19 },
    { name: 'ClutchSam', flag: 'AU', lp: 95, bestWpm: 49, wins: 7 },
  ];

  const entries = [
    ...bots.map((b) => ({ ...b, isPlayer: false })),
    {
      name: state.driverName || 'You',
      flag: 'YOU',
      lp: state.lp,
      bestWpm: state.bestWpm,
      wins: state.wins,
      isPlayer: true,
    },
  ];

  entries.sort((a, b) => b.lp - a.lp);
  return entries.map((e, i) => ({ ...e, rank: i + 1 }));
}
