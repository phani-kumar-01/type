import { AI_RIVALS, getCarById, getDifficultyById, getTrackById } from '../data/cars.js';
import { buildPassage } from '../data/passages.js';
import { sound } from './audio.js';

export class RaceEngine {
  constructor({ onUpdate, onFinish, onCountdown }) {
    this.onUpdate = onUpdate;
    this.onFinish = onFinish;
    this.onCountdown = onCountdown;
    this.phase = 'idle'; // idle | countdown | racing | finished
    this.rafId = null;
    this.lastTs = 0;
    this.countdownTimer = 0;
    this.lastCountdownNum = 4;
    this.elapsed = 0;
    this.worldScroll = 0;
    this.sampleTimer = 0;
    this.wpmHistory = [];
    this.lastCheckpoints = new Set();
    this.passage = '';
    this.typed = '';
    this.errorIndex = -1;
    this.totalKeystrokes = 0;
    this.errorKeystrokes = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.nitro = 0; // 0..100
    this.nitroActive = false;
    this.nitroTimeLeft = 0;
    this.nitroUses = 0;
    this.slipstreamTarget = null;
    this.racers = [];
    this.trackId = 'neon-expressway';
    this.difficultyId = 'street';
    this.mode = 'battle';
    this.playerCarId = 'civic-pulse';
    this.playerPaintId = 'cyan';
    this.playerName = 'You';
  }

  setup({ trackId, difficultyId, category, customText, mode, playerCarId, playerPaintId, playerName }) {
    this.stop();
    this.trackId = trackId;
    this.difficultyId = difficultyId;
    this.mode = mode || 'battle';
    this.playerCarId = playerCarId;
    this.playerPaintId = playerPaintId;
    this.playerName = playerName || 'You';

    const track = getTrackById(trackId);
    const diff = getDifficultyById(difficultyId);

    this.passage = buildPassage(category, track.targetWords, customText);
    this.typed = '';
    this.errorIndex = -1;
    this.totalKeystrokes = 0;
    this.errorKeystrokes = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.nitro = 20;
    this.nitroActive = false;
    this.nitroTimeLeft = 0;
    this.nitroUses = 0;
    this.elapsed = 0;
    this.worldScroll = 0;
    this.sampleTimer = 0;
    this.wpmHistory = [];
    this.lastCheckpoints = new Set();
    this.slipstreamTarget = null;

    const playerCar = getCarById(playerCarId);
    const player = {
      id: 'player',
      name: this.playerName,
      flag: 'YOU',
      isPlayer: true,
      carId: playerCar.id,
      paintId: playerPaintId,
      progress: 0,
      wpm: 0,
      accuracy: 100,
      wheelSpin: 0,
      nitroActive: false,
      errorFlash: 0,
      finishTime: null,
      place: 1,
    };

    const aiRacers = [];
    if (this.mode === 'battle') {
      const pool = [...AI_RIVALS].sort(() => Math.random() - 0.5).slice(0, 3);
      pool.forEach((rival, idx) => {
        const targetWpm = diff.minWpm + Math.random() * (diff.maxWpm - diff.minWpm);
        aiRacers.push({
          id: `ai-${idx}`,
          name: rival.name,
          flag: rival.flag,
          style: rival.style,
          isPlayer: false,
          carId: rival.carId,
          paintId: rival.paintId,
          baseWpm: targetWpm,
          wpm: 0,
          progress: 0,
          wheelSpin: 0,
          nitroActive: false,
          errorFlash: 0,
          finishTime: null,
          place: idx + 2,
          phaseSeed: Math.random() * Math.PI * 2,
        });
      });
    }

    this.racers = [player, ...aiRacers];
    this.phase = 'countdown';
    this.countdownTimer = 1.65;
    this.lastCountdownNum = 4;
    this.lastTs = performance.now();
    this.loop(this.lastTs);
    this.emit();
  }

  startIdlePreview({ trackId, playerCarId, playerPaintId, playerName }) {
    this.stop();
    this.trackId = trackId;
    this.playerCarId = playerCarId;
    this.playerPaintId = playerPaintId;
    this.playerName = playerName || 'You';
    this.phase = 'idle';
    this.racers = [
      {
        id: 'player',
        name: this.playerName,
        isPlayer: true,
        carId: playerCarId,
        paintId: playerPaintId,
        progress: 0.12,
        wpm: 42,
        wheelSpin: 0,
        nitroActive: false,
        errorFlash: 0,
      },
      {
        id: 'ai-0',
        name: 'Verstappen',
        isPlayer: false,
        carId: 'redbull-rb20',
        paintId: 'bull',
        progress: 0.16,
        wpm: 48,
        wheelSpin: 0,
        nitroActive: false,
        errorFlash: 0,
      },
      {
        id: 'ai-1',
        name: 'Leclerc',
        isPlayer: false,
        carId: 'ferrari-sf24',
        paintId: 'rosso',
        progress: 0.09,
        wpm: 44,
        wheelSpin: 0,
        nitroActive: false,
        errorFlash: 0,
      },
      {
        id: 'ai-2',
        name: 'Norris',
        isPlayer: false,
        carId: 'mclaren-mcl38',
        paintId: 'papaya',
        progress: 0.14,
        wpm: 46,
        wheelSpin: 0,
        nitroActive: false,
        errorFlash: 0,
      },
    ];
    this.lastTs = performance.now();
    this.loop(this.lastTs);
    this.emit();
  }

  stop() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    sound.stopEngine();
  }

  activateNitro() {
    if (this.phase !== 'racing') return false;
    if (this.nitroActive || this.nitro < 35) return false;
    this.nitroActive = true;
    this.nitroTimeLeft = 2.6 + (this.nitro / 100) * 1.4;
    this.nitro = 0;
    this.nitroUses += 1;
    sound.playNitro();
    return true;
  }

  handleInput(char) {
    if (this.phase !== 'racing') return;
    if (!this.passage) return;

    if (char === 'BACKSPACE') {
      if (this.errorIndex >= 0) {
        this.errorIndex = -1;
      } else if (this.typed.length > 0) {
        this.typed = this.typed.slice(0, -1);
      }
      this.emit();
      return;
    }

    if (char.length !== 1) return;
    this.totalKeystrokes += 1;
    const expected = this.passage[this.typed.length];

    if (char === expected) {
      this.typed += char;
      this.errorIndex = -1;
      this.streak += 1;
      if (this.streak > this.bestStreak) this.bestStreak = this.streak;

      const car = getCarById(this.playerCarId);
      const draftBonus = this.slipstreamTarget ? 1.85 : 1.0;
      if (!this.nitroActive) {
        this.nitro = Math.min(100, this.nitro + 1.9 * car.nitroChargeRate * draftBonus);
      }
      sound.playKey(this.streak);

      // Update player progress immediately
      const player = this.racers.find((r) => r.isPlayer);
      if (player) {
        const boostFactor = this.nitroActive ? 1.0 + Math.min(0.055, (this.typed.length / this.passage.length) * 0.08) : 1.0;
        const rawProg = this.typed.length / this.passage.length;
        player.progress = Math.min(1, Math.max(player.progress, rawProg * boostFactor));
        if (this.typed.length >= this.passage.length) {
          player.progress = 1;
          this.finishRace(player);
        }
      }
      this.emit();
    } else {
      this.errorKeystrokes += 1;
      this.errorIndex = this.typed.length;
      this.streak = 0;
      const player = this.racers.find((r) => r.isPlayer);
      if (player) player.errorFlash = 1;
      sound.playError();
      this.emit();
    }
  }

  finishRace(player) {
    if (this.phase === 'finished') return;
    player.finishTime = this.elapsed;
    this.phase = 'finished';
    sound.stopEngine();

    // Assign final standings
    const sorted = [...this.racers].sort((a, b) => {
      if (a.finishTime != null && b.finishTime != null) return a.finishTime - b.finishTime;
      if (a.finishTime != null) return -1;
      if (b.finishTime != null) return 1;
      return b.progress - a.progress;
    });
    sorted.forEach((r, i) => {
      r.place = i + 1;
    });

    const won = player.place === 1;
    sound.playFinish(won);

    const summary = {
      trackId: this.trackId,
      difficultyId: this.difficultyId,
      mode: this.mode,
      place: player.place,
      wpm: this.getPlayerWpm(),
      accuracy: this.getPlayerAccuracy(),
      elapsed: this.elapsed,
      charsTyped: this.typed.length,
      bestStreak: this.bestStreak,
      nitroUses: this.nitroUses,
      wpmHistory: [...this.wpmHistory],
      standings: sorted.map((r) => ({
        name: r.name,
        flag: r.flag,
        isPlayer: r.isPlayer,
        carId: r.carId,
        paintId: r.paintId,
        place: r.place,
        wpm: Math.round(r.wpm),
        progress: r.progress,
        finishTime: r.finishTime,
      })),
    };

    this.onFinish?.(summary);
    this.emit();
  }

  getPlayerWpm() {
    if (this.elapsed < 0.5) return 0;
    const words = this.typed.length / 5;
    return Math.round(words / (this.elapsed / 60));
  }

  getPlayerAccuracy() {
    if (this.totalKeystrokes === 0) return 100;
    return Math.max(0, Math.round(((this.totalKeystrokes - this.errorKeystrokes) / this.totalKeystrokes) * 100));
  }

  getSnapshot() {
    const player = this.racers.find((r) => r.isPlayer);
    const wpm = this.phase === 'idle' ? 42 : this.getPlayerWpm();
    return {
      phase: this.phase,
      trackId: this.trackId,
      difficultyId: this.difficultyId,
      mode: this.mode,
      passage: this.passage,
      typed: this.typed,
      errorIndex: this.errorIndex,
      elapsed: this.elapsed,
      worldScroll: this.worldScroll,
      playerSpeedNorm: Math.min(1.5, wpm / 90),
      playerProgress: player ? player.progress : 0,
      playerNitroActive: this.nitroActive,
      nitro: this.nitro,
      nitroUses: this.nitroUses,
      streak: this.streak,
      bestStreak: this.bestStreak,
      wpm,
      accuracy: this.getPlayerAccuracy(),
      place: player ? player.place : 1,
      totalRacers: this.racers.length,
      countdown: Math.max(0, Math.ceil(this.countdownTimer)),
      racers: this.racers,
      slipstreamTarget: this.slipstreamTarget,
      compactTrack: this.phase !== 'idle',
    };
  }

  emit() {
    this.onUpdate?.(this.getSnapshot());
  }

  loop(ts) {
    const dt = Math.min(0.05, Math.max(0.001, (ts - this.lastTs) / 1000));
    this.lastTs = ts;

    if (this.phase === 'idle') {
      this.worldScroll += dt * 240;
      this.racers.forEach((r) => {
        r.wheelSpin += dt * 14;
      });
    } else if (this.phase === 'countdown') {
      this.countdownTimer -= dt * 1.9;
      this.worldScroll += dt * 80;
      const num = Math.ceil(this.countdownTimer);
      if (num < this.lastCountdownNum && num >= 1 && num <= 3) {
        this.lastCountdownNum = num;
        sound.playCountdown(false);
        this.onCountdown?.(num);
      }
      if (this.countdownTimer <= 0) {
        this.phase = 'racing';
        sound.playCountdown(true);
        this.onCountdown?.(0);
      }
    } else if (this.phase === 'racing') {
      this.elapsed += dt;
      const player = this.racers.find((r) => r.isPlayer);
      const car = getCarById(this.playerCarId);

      // Nitro timer
      if (this.nitroActive) {
        this.nitroTimeLeft -= dt;
        if (this.nitroTimeLeft <= 0) {
          this.nitroActive = false;
          this.nitroTimeLeft = 0;
        }
      }

      const wpm = this.getPlayerWpm();
      const speedMult = this.nitroActive ? 1.85 : 1.0;
      const scrollPxPerSec = (190 + wpm * 7.8 * car.speedBonus) * speedMult;
      this.worldScroll += scrollPxPerSec * dt;

      if (player) {
        player.wpm = wpm;
        player.accuracy = this.getPlayerAccuracy();
        player.nitroActive = this.nitroActive;
        player.wheelSpin += dt * (4 + wpm * 0.28) * speedMult;
        player.errorFlash = Math.max(0, player.errorFlash - dt * 3.2);

        // Checkpoints audio cue
        for (const cp of [0.25, 0.5, 0.75]) {
          if (player.progress >= cp && !this.lastCheckpoints.has(cp)) {
            this.lastCheckpoints.add(cp);
            sound.playCheckpoint();
          }
        }
      }

      sound.updateEngine(wpm, this.nitroActive);

      // AI racers update
      let slipTarget = null;
      const totalChars = Math.max(1, this.passage.length);
      this.racers.forEach((r) => {
        if (r.isPlayer) return;
        let mod = 1.0;
        if (r.style === 'sprinter') mod = 1.12 - r.progress * 0.22;
        else if (r.style === 'closer') mod = 0.88 + r.progress * 0.26;
        else if (r.style === 'wildcard') mod = 0.9 + Math.sin(this.elapsed * 0.7 + r.phaseSeed) * 0.16;

        const targetWpm = r.baseWpm * mod;
        r.wpm += (targetWpm - r.wpm) * Math.min(1, dt * 3);
        const charsPerSec = (r.wpm * 5) / 60;
        if (r.progress < 1) {
          r.progress = Math.min(1, r.progress + (charsPerSec / totalChars) * dt);
          if (r.progress >= 1 && r.finishTime == null) {
            r.finishTime = this.elapsed;
          }
        }
        r.wheelSpin += dt * (4 + r.wpm * 0.28);
        r.nitroActive = r.style === 'closer' && r.progress > 0.72 && r.progress < 0.96;

        if (player && r.progress > player.progress && r.progress - player.progress < 0.085) {
          slipTarget = r;
        }
      });
      this.slipstreamTarget = slipTarget;

      // Update live places
      const ordered = [...this.racers].sort((a, b) => {
        if (a.finishTime != null && b.finishTime != null) return a.finishTime - b.finishTime;
        if (a.finishTime != null) return -1;
        if (b.finishTime != null) return 1;
        return b.progress - a.progress;
      });
      ordered.forEach((r, idx) => {
        r.place = idx + 1;
      });

      // Record WPM timeline
      this.sampleTimer += dt;
      if (this.sampleTimer >= 0.85) {
        this.sampleTimer = 0;
        this.wpmHistory.push({ t: Number(this.elapsed.toFixed(1)), wpm });
      }
    }

    this.emit();
    this.rafId = requestAnimationFrame((nextTs) => this.loop(nextTs));
  }
}
