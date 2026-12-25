import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { DB_PATH, PROJECT_ROOT, getDb } from '../db/database.js';
import { getShanghaiTomorrowDate } from '../services/weather.js';

function readAppVersion(): string {
  try {
    const raw = fs.readFileSync(path.join(PROJECT_ROOT, 'package.json'), 'utf8');
    const parsed = JSON.parse(raw) as { version?: string };
    return typeof parsed.version === 'string' && parsed.version.trim()
      ? parsed.version.trim()
      : '0.1.0';
  } catch {
    return '0.1.0';
  }
}

const APP_VERSION = readAppVersion();

export const healthRoute = new Hono();

healthRoute.get('/health', (c) => {
  const db = getDb();
  const tables = db
    .prepare(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`,
    )
    .all() as Array<{ name: string }>;

  const { today, tomorrow } = getShanghaiTomorrowDate();
  return c.json({
    ok: true,
    version: APP_VERSION,
    uptime: Math.floor(process.uptime()),
    stage: '4',
    database: {
      engine: 'node:sqlite',
      path: DB_PATH,
      tables: tables.map((t) => t.name),
    },
    shanghai_today: today,
    shanghai_tomorrow: tomorrow,
    timestamp: new Date().toISOString(),
  });
});
