import { createRealtime, rawSql } from '@neon/realtime/server';

function getDatabaseName(connectionString) {
  if (!connectionString) return 'neondb';
  try {
    const parsed = new URL(connectionString);
    const name = parsed.pathname.replace(/^\/+/, '');
    return name || 'neondb';
  } catch {
    return 'neondb';
  }
}

export function createAdminRealtime() {
  const url = process.env.NEON_REALTIME_URL || '';
  const secret = process.env.NEON_REALTIME_SECRET || '';
  const dbUrl = process.env.DATABASE_URL || '';

  if (!url || !secret || !dbUrl) {
    return null;
  }

  const realtime = createRealtime({
    secret,
    db: getDatabaseName(dbUrl),
    debugMode: process.env.NODE_ENV === 'development',
  });

  const playersQuery = rawSql(
    `SELECT roll, name, username, car_id, status, approved, is_late, (device_token IS NOT NULL) AS has_device, created_at FROM players ORDER BY created_at ASC`,
    []
  );

  const resultsQuery = rawSql(
    `SELECT id, round_id, round_number, heat_id, heat_number, roll, name, correct_chars, wpm, accuracy, position, qualified, created_at FROM results ORDER BY round_number DESC, heat_number ASC, position ASC`,
    []
  );

  return {
    url,
    async sealAdminQueries() {
      const [players, results] = await Promise.all([
        realtime.seal({ query: playersQuery }),
        realtime.seal({ query: resultsQuery }),
      ]);
      return { url, players, results };
    },
  };
}
