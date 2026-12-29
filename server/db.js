import pg from 'pg';
import { FAKE_STUDENTS, loadFakeDbFile, saveFakeDbFile } from './fakeDb.js';

const { Pool } = pg;

export class ContestDB {
  constructor() {
    this.useMemory = process.env.USE_MEMORY_DB === 'true' || !process.env.DATABASE_URL;
    this.pool = null;

    // In-memory store (strictly for local dev / simulation without Postgres)
    this.mem = {
      students: new Map(), // roll -> { roll, name }
      players: new Map(), // roll -> playerObj
      rounds: new Map(), // id -> roundObj
      heats: new Map(), // id -> heatObj
      heatPlayers: [], // { heat_id, roll, lane }
      results: [], // resultObj[]
      nextRoundId: 1,
      nextHeatId: 1,
      nextResultId: 1,
    };
  }

  async init() {
    if (this.useMemory) {
      const saved = loadFakeDbFile();
      if (saved) {
        this.mem.students = new Map((saved.students || []).map((s) => [s.roll, s]));
        this.mem.players = new Map((saved.players || []).map((p) => [p.roll, p]));
        this.mem.rounds = new Map((saved.rounds || []).map((r) => [r.id, r]));
        this.mem.heats = new Map((saved.heats || []).map((h) => [h.id, h]));
        this.mem.heatPlayers = saved.heatPlayers || [];
        this.mem.results = saved.results || [];
        this.mem.nextRoundId = saved.nextRoundId || 1;
        this.mem.nextHeatId = saved.nextHeatId || 1;
        this.mem.nextResultId = saved.nextResultId || 1;
      }
      if (this.mem.students.size === 0) {
        for (const s of FAKE_STUDENTS) {
          this.mem.students.set(s.roll, { ...s });
        }
        saveFakeDbFile(this.mem);
      }
      console.log(
        `[DB] Running with persistent fake JSON DB (fake-db.json) — ${this.mem.students.size} sample students loaded`
      );
      return;
    }

    const needsSsl =
      process.env.NODE_ENV === 'production' ||
      String(process.env.DATABASE_URL).includes('neon.tech') ||
      String(process.env.DATABASE_URL).includes('render.com') ||
      String(process.env.DATABASE_URL).includes('sslmode=require');

    this.pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: needsSsl ? { rejectUnauthorized: process.env.PG_SSL_REJECT_UNAUTHORIZED !== 'false' } : false,
      max: Number(process.env.PG_MAX_CONNECTIONS || 15),
      idleTimeoutMillis: 30_000,
    });

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS students (
        roll TEXT PRIMARY KEY,
        name TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS players (
        roll TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        username TEXT NOT NULL,
        car_id TEXT NOT NULL DEFAULT 'williams-fw46',
        device_token TEXT,
        status TEXT NOT NULL DEFAULT 'lobby',
        approved BOOLEAN NOT NULL DEFAULT TRUE,
        is_late BOOLEAN NOT NULL DEFAULT FALSE,
        current_round_id INTEGER,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS rounds (
        id SERIAL PRIMARY KEY,
        round_number INTEGER NOT NULL,
        is_final BOOLEAN NOT NULL DEFAULT FALSE,
        is_rematch BOOLEAN NOT NULL DEFAULT FALSE,
        target_qualifiers INTEGER NOT NULL DEFAULT 1,
        text TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'running',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        completed_at TIMESTAMPTZ
      );

      CREATE TABLE IF NOT EXISTS heats (
        id SERIAL PRIMARY KEY,
        round_id INTEGER NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
        heat_number INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        start_time TIMESTAMPTZ,
        end_time TIMESTAMPTZ
      );

      CREATE TABLE IF NOT EXISTS heat_players (
        heat_id INTEGER NOT NULL REFERENCES heats(id) ON DELETE CASCADE,
        roll TEXT NOT NULL REFERENCES players(roll) ON DELETE CASCADE,
        lane INTEGER NOT NULL,
        PRIMARY KEY (heat_id, roll)
      );

      CREATE TABLE IF NOT EXISTS results (
        id SERIAL PRIMARY KEY,
        round_id INTEGER NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
        round_number INTEGER NOT NULL,
        heat_id INTEGER NOT NULL REFERENCES heats(id) ON DELETE CASCADE,
        heat_number INTEGER NOT NULL,
        roll TEXT NOT NULL,
        name TEXT NOT NULL,
        correct_chars INTEGER NOT NULL,
        wpm NUMERIC(6,2) NOT NULL,
        accuracy NUMERIC(6,2) NOT NULL,
        position INTEGER NOT NULL,
        qualified BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (heat_id, roll)
      );
    `);

    console.log('[DB] PostgreSQL connected & schema verified (Neon/Render ready)');
  }

  async approveAllPending() {
    if (this.useMemory) {
      const updated = [];
      for (const p of this.mem.players.values()) {
        if (!p.approved) {
          p.approved = true;
          p.status = p.isLate ? 'spectator' : 'lobby';
          updated.push(p);
        }
      }
      if (updated.length) saveFakeDbFile(this.mem);
      return updated;
    }
    const { rows } = await this.pool.query(
      `UPDATE players
       SET approved = TRUE,
           status = CASE WHEN is_late THEN 'spectator' ELSE 'lobby' END
       WHERE approved = FALSE
       RETURNING *`
    );
    return rows.map(this._mapPlayer);
  }

  async getLatestResultForRoll(roll) {
    if (this.useMemory) {
      const mine = this.mem.results
        .filter((r) => r.roll === roll)
        .sort((a, b) => b.roundNumber - a.roundNumber || b.id - a.id);
      return mine[0] || null;
    }
    const { rows } = await this.pool.query(
      `SELECT * FROM results WHERE roll = $1 ORDER BY round_number DESC, id DESC LIMIT 1`,
      [roll]
    );
    if (!rows[0]) return null;
    const r = rows[0];
    return {
      id: r.id,
      roundId: r.round_id,
      roundNumber: r.round_number,
      heatId: r.heat_id,
      heatNumber: r.heat_number,
      roll: r.roll,
      name: r.name,
      correctChars: r.correct_chars,
      wpm: Number(r.wpm),
      accuracy: Number(r.accuracy),
      position: r.position,
      qualified: r.qualified,
      createdAt: r.created_at,
    };
  }

  async resetContestKeepStudents() {
    if (this.useMemory) {
      this.mem.players.clear();
      this.mem.rounds.clear();
      this.mem.heats.clear();
      this.mem.heatPlayers = [];
      this.mem.results = [];
      this.mem.nextRoundId = 1;
      this.mem.nextHeatId = 1;
      this.mem.nextResultId = 1;
      saveFakeDbFile(this.mem);
      return;
    }
    await this.pool.query(`
      TRUNCATE TABLE results, heat_players, heats, rounds, players RESTART IDENTITY CASCADE;
    `);
  }

  /* ---- Students CSV ---- */
  async upsertStudents(rows) {
    if (this.useMemory) {
      for (const r of rows) this.mem.students.set(r.roll, { roll: r.roll, name: r.name });
      saveFakeDbFile(this.mem);
      return rows.length;
    }
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      for (const r of rows) {
        await client.query(
          `INSERT INTO students (roll, name) VALUES ($1, $2)
           ON CONFLICT (roll) DO UPDATE SET name = EXCLUDED.name`,
          [r.roll, r.name]
        );
      }
      await client.query('COMMIT');
      return rows.length;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async findStudent(roll) {
    if (this.useMemory) return this.mem.students.get(roll) || null;
    const { rows } = await this.pool.query('SELECT roll, name FROM students WHERE roll = $1', [roll]);
    return rows[0] || null;
  }

  async countStudents() {
    if (this.useMemory) return this.mem.students.size;
    const { rows } = await this.pool.query('SELECT COUNT(*)::int AS cnt FROM students');
    return rows[0].cnt;
  }

  /* ---- Players ---- */
  async getAllPlayers() {
    if (this.useMemory) return [...this.mem.players.values()];
    const { rows } = await this.pool.query('SELECT * FROM players ORDER BY created_at ASC');
    return rows.map(this._mapPlayer);
  }

  async getPlayer(roll) {
    if (this.useMemory) return this.mem.players.get(roll) || null;
    const { rows } = await this.pool.query('SELECT * FROM players WHERE roll = $1', [roll]);
    return rows[0] ? this._mapPlayer(rows[0]) : null;
  }

  async upsertPlayer(p) {
    if (this.useMemory) {
      const existing = this.mem.players.get(p.roll);
      const saved = { ...(existing || {}), ...p };
      this.mem.players.set(p.roll, saved);
      saveFakeDbFile(this.mem);
      return saved;
    }
    const { rows } = await this.pool.query(
      `INSERT INTO players (roll, name, username, car_id, device_token, status, approved, is_late, current_round_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (roll) DO UPDATE SET
         name = EXCLUDED.name,
         username = EXCLUDED.username,
         car_id = EXCLUDED.car_id,
         device_token = EXCLUDED.device_token,
         status = EXCLUDED.status,
         approved = EXCLUDED.approved,
         is_late = EXCLUDED.is_late,
         current_round_id = EXCLUDED.current_round_id
       RETURNING *`,
      [
        p.roll,
        p.name,
        p.username,
        p.carId || 'williams-fw46',
        p.deviceToken || null,
        p.status || 'lobby',
        Boolean(p.approved),
        Boolean(p.isLate),
        p.currentRoundId || null,
      ]
    );
    return this._mapPlayer(rows[0]);
  }

  async updatePlayerCar(roll, carId) {
    if (this.useMemory) {
      const p = this.mem.players.get(roll);
      if (p) {
        p.carId = carId;
        saveFakeDbFile(this.mem);
      }
      return p;
    }
    const { rows } = await this.pool.query(
      'UPDATE players SET car_id = $2 WHERE roll = $1 RETURNING *',
      [roll, carId]
    );
    return rows[0] ? this._mapPlayer(rows[0]) : null;
  }

  async updatePlayerUsername(roll, username) {
    if (this.useMemory) {
      const p = this.mem.players.get(roll);
      if (p) {
        p.username = username;
        saveFakeDbFile(this.mem);
      }
      return p;
    }
    await this.pool.query('UPDATE players SET username = $2 WHERE roll = $1', [roll, username]);
  }

  async updatePlayerStatus(roll, status, approved = null) {
    if (this.useMemory) {
      const p = this.mem.players.get(roll);
      if (p) {
        p.status = status;
        if (approved !== null) p.approved = approved;
        saveFakeDbFile(this.mem);
      }
      return p;
    }
    if (approved !== null) {
      const { rows } = await this.pool.query(
        'UPDATE players SET status = $2, approved = $3 WHERE roll = $1 RETURNING *',
        [roll, status, approved]
      );
      return rows[0] ? this._mapPlayer(rows[0]) : null;
    }
    const { rows } = await this.pool.query(
      'UPDATE players SET status = $2 WHERE roll = $1 RETURNING *',
      [roll, status]
    );
    return rows[0] ? this._mapPlayer(rows[0]) : null;
  }

  async resetDevice(roll) {
    if (this.useMemory) {
      const p = this.mem.players.get(roll);
      if (p) {
        p.deviceToken = null;
        saveFakeDbFile(this.mem);
      }
      return p;
    }
    const { rows } = await this.pool.query(
      'UPDATE players SET device_token = NULL WHERE roll = $1 RETURNING *',
      [roll]
    );
    return rows[0] ? this._mapPlayer(rows[0]) : null;
  }

  async deletePlayer(roll) {
    if (this.useMemory) {
      this.mem.players.delete(roll);
      this.mem.heatPlayers = this.mem.heatPlayers.filter((hp) => hp.roll !== roll);
      saveFakeDbFile(this.mem);
      return;
    }
    await this.pool.query('DELETE FROM players WHERE roll = $1', [roll]);
  }

  /* ---- Rounds & Heats ---- */
  async createRound({ roundNumber, isFinal, isRematch, targetQualifiers, text }) {
    if (this.useMemory) {
      const id = this.mem.nextRoundId++;
      const r = {
        id,
        roundNumber,
        isFinal,
        isRematch,
        targetQualifiers,
        text,
        status: 'running',
        createdAt: new Date().toISOString(),
        completedAt: null,
      };
      this.mem.rounds.set(id, r);
      saveFakeDbFile(this.mem);
      return r;
    }
    const { rows } = await this.pool.query(
      `INSERT INTO rounds (round_number, is_final, is_rematch, target_qualifiers, text, status)
       VALUES ($1,$2,$3,$4,$5,'running') RETURNING *`,
      [roundNumber, Boolean(isFinal), Boolean(isRematch), targetQualifiers, text]
    );
    return this._mapRound(rows[0]);
  }

  async completeRound(roundId) {
    if (this.useMemory) {
      const r = this.mem.rounds.get(roundId);
      if (r) {
        r.status = 'completed';
        r.completedAt = new Date().toISOString();
        saveFakeDbFile(this.mem);
      }
      return;
    }
    await this.pool.query(
      `UPDATE rounds SET status = 'completed', completed_at = NOW() WHERE id = $1`,
      [roundId]
    );
  }

  async getActiveRound() {
    if (this.useMemory) {
      return [...this.mem.rounds.values()].reverse().find((r) => r.status === 'running') || null;
    }
    const { rows } = await this.pool.query(
      `SELECT * FROM rounds WHERE status = 'running' ORDER BY id DESC LIMIT 1`
    );
    return rows[0] ? this._mapRound(rows[0]) : null;
  }

  async getRoundCount() {
    if (this.useMemory) return this.mem.rounds.size;
    const { rows } = await this.pool.query('SELECT COUNT(*)::int AS cnt FROM rounds');
    return rows[0].cnt;
  }

  async createHeat({ roundId, heatNumber, playerRolls }) {
    if (this.useMemory) {
      const id = this.mem.nextHeatId++;
      const h = { id, roundId, heatNumber, status: 'pending', startTime: null, endTime: null };
      this.mem.heats.set(id, h);
      playerRolls.forEach((roll, idx) => {
        this.mem.heatPlayers.push({ heatId: id, roll, lane: idx });
      });
      saveFakeDbFile(this.mem);
      return h;
    }
    const { rows } = await this.pool.query(
      `INSERT INTO heats (round_id, heat_number, status) VALUES ($1,$2,'pending') RETURNING *`,
      [roundId, heatNumber]
    );
    const heat = this._mapHeat(rows[0]);
    for (let i = 0; i < playerRolls.length; i++) {
      await this.pool.query(
        'INSERT INTO heat_players (heat_id, roll, lane) VALUES ($1,$2,$3)',
        [heat.id, playerRolls[i], i]
      );
    }
    return heat;
  }

  async getHeatsForRound(roundId) {
    if (this.useMemory) {
      return [...this.mem.heats.values()]
        .filter((h) => h.roundId === roundId)
        .sort((a, b) => a.heatNumber - b.heatNumber)
        .map((h) => ({
          ...h,
          players: this.mem.heatPlayers
            .filter((hp) => hp.heatId === h.id)
            .sort((a, b) => a.lane - b.lane)
            .map((hp) => hp.roll),
        }));
    }
    const { rows: heatRows } = await this.pool.query(
      'SELECT * FROM heats WHERE round_id = $1 ORDER BY heat_number ASC',
      [roundId]
    );
    const { rows: hpRows } = await this.pool.query(
      `SELECT hp.heat_id, hp.roll, hp.lane
       FROM heat_players hp
       JOIN heats h ON h.id = hp.heat_id
       WHERE h.round_id = $1
       ORDER BY hp.lane ASC`,
      [roundId]
    );
    return heatRows.map((hr) => ({
      ...this._mapHeat(hr),
      players: hpRows.filter((x) => x.heat_id === hr.id).map((x) => x.roll),
    }));
  }

  async markHeatStatus(heatId, status, startTime = null, endTime = null) {
    if (this.useMemory) {
      const h = this.mem.heats.get(heatId);
      if (h) {
        h.status = status;
        if (startTime) h.startTime = startTime;
        if (endTime) h.endTime = endTime;
        saveFakeDbFile(this.mem);
      }
      return;
    }
    await this.pool.query(
      `UPDATE heats
       SET status = $2,
           start_time = COALESCE($3, start_time),
           end_time = COALESCE($4, end_time)
       WHERE id = $1`,
      [heatId, status, startTime, endTime]
    );
  }

  async clearHeatResults(heatId) {
    if (this.useMemory) {
      this.mem.results = this.mem.results.filter((r) => r.heatId !== heatId);
      saveFakeDbFile(this.mem);
      return;
    }
    await this.pool.query('DELETE FROM results WHERE heat_id = $1', [heatId]);
  }

  async saveResultsBatch(results) {
    if (!results.length) return;
    if (this.useMemory) {
      for (const r of results) {
        const idx = this.mem.results.findIndex((x) => x.heatId === r.heatId && x.roll === r.roll);
        const rec = { id: idx >= 0 ? this.mem.results[idx].id : this.mem.nextResultId++, ...r };
        if (idx >= 0) this.mem.results[idx] = rec;
        else this.mem.results.push(rec);
      }
      saveFakeDbFile(this.mem);
      return;
    }
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      for (const r of results) {
        await client.query(
          `INSERT INTO results (round_id, round_number, heat_id, heat_number, roll, name, correct_chars, wpm, accuracy, position, qualified)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
           ON CONFLICT (heat_id, roll) DO UPDATE SET
             correct_chars = EXCLUDED.correct_chars,
             wpm = EXCLUDED.wpm,
             accuracy = EXCLUDED.accuracy,
             position = EXCLUDED.position,
             qualified = EXCLUDED.qualified`,
          [
            r.roundId,
            r.roundNumber,
            r.heatId,
            r.heatNumber,
            r.roll,
            r.name,
            r.correctChars,
            r.wpm,
            r.accuracy,
            r.position,
            Boolean(r.qualified),
          ]
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async getAllResults() {
    if (this.useMemory) {
      return [...this.mem.results].sort(
        (a, b) => b.roundNumber - a.roundNumber || a.heatNumber - b.heatNumber || a.position - b.position
      );
    }
    const { rows } = await this.pool.query(
      'SELECT * FROM results ORDER BY round_number DESC, heat_number ASC, position ASC'
    );
    return rows.map((r) => ({
      id: r.id,
      roundId: r.round_id,
      roundNumber: r.round_number,
      heatId: r.heat_id,
      heatNumber: r.heat_number,
      roll: r.roll,
      name: r.name,
      correctChars: r.correct_chars,
      wpm: Number(r.wpm),
      accuracy: Number(r.accuracy),
      position: r.position,
      qualified: r.qualified,
      createdAt: r.created_at,
    }));
  }

  async getResultsForRound(roundId) {
    if (this.useMemory) {
      return this.mem.results.filter((r) => r.roundId === roundId);
    }
    const { rows } = await this.pool.query(
      'SELECT * FROM results WHERE round_id = $1 ORDER BY heat_number ASC, position ASC',
      [roundId]
    );
    return rows.map((r) => ({
      id: r.id,
      roundId: r.round_id,
      roundNumber: r.round_number,
      heatId: r.heat_id,
      heatNumber: r.heat_number,
      roll: r.roll,
      name: r.name,
      correctChars: r.correct_chars,
      wpm: Number(r.wpm),
      accuracy: Number(r.accuracy),
      position: r.position,
      qualified: r.qualified,
      createdAt: r.created_at,
    }));
  }

  _mapPlayer(r) {
    return {
      roll: r.roll,
      name: r.name,
      username: r.username,
      carId: r.car_id,
      deviceToken: r.device_token,
      status: r.status,
      approved: r.approved,
      isLate: r.is_late,
      currentRoundId: r.current_round_id,
      createdAt: r.created_at,
    };
  }

  _mapRound(r) {
    return {
      id: r.id,
      roundNumber: r.round_number,
      isFinal: r.is_final,
      isRematch: r.is_rematch,
      targetQualifiers: r.target_qualifiers,
      text: r.text,
      status: r.status,
      createdAt: r.created_at,
      completedAt: r.completed_at,
    };
  }

  _mapHeat(r) {
    return {
      id: r.id,
      roundId: r.round_id,
      heatNumber: r.heat_number,
      status: r.status,
      startTime: r.start_time,
      endTime: r.end_time,
    };
  }
}
