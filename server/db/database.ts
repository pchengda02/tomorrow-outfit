import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_CITY, DEFAULT_COMMUTE, SHANGHAI_TIMEZONE } from '../config/defaults.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** 向上定位项目根目录（包含 package.json 的目录） */
export function getProjectRoot(): string {
  let dir = __dirname;
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(dir, 'package.json'))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

export const PROJECT_ROOT = getProjectRoot();
export const DATA_DIR = path.join(PROJECT_ROOT, 'data');
export const IMAGES_DIR = path.join(DATA_DIR, 'images');
export const DB_PATH = path.join(DATA_DIR, 'wardrobe.db');

let dbInstance: DatabaseSync | null = null;

export function initDatabase(): DatabaseSync {
  if (dbInstance) return dbInstance;

  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(IMAGES_DIR, { recursive: true });

  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  // 1. 衣物表
  db.exec(`
    CREATE TABLE IF NOT EXISTS garments (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      image_path TEXT NOT NULL,
      thumb_path TEXT,
      category TEXT NOT NULL CHECK (category IN ('outer', 'top', 'bottom', 'shoes', 'accessory')),
      sub_category TEXT,
      color TEXT NOT NULL,
      thickness TEXT NOT NULL CHECK (thickness IN ('thin', 'medium', 'thick')),
      warmth_level INTEGER NOT NULL CHECK (warmth_level BETWEEN 1 AND 5),
      style TEXT NOT NULL CHECK (style IN ('commute', 'casual', 'sport')),
      is_windproof INTEGER NOT NULL DEFAULT 0,
      is_waterproof INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      ai_raw_json TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  // 兼容旧库：补齐 thumb_path 列（旧数据为空时前端/接口自动回退原图）
  const garmentCols = db.prepare(`PRAGMA table_info(garments)`).all() as Array<{ name: string }>;
  if (!garmentCols.some((col) => col.name === 'thumb_path')) {
    db.exec(`ALTER TABLE garments ADD COLUMN thumb_path TEXT;`);
  }
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_garments_category
    ON garments (category);
  `);
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_garments_active_category_created
    ON garments (is_active, category, created_at DESC);
  `);

  // 2. 天气缓存表（cache_version = 2 表示多模型平均）
  db.exec(`
    CREATE TABLE IF NOT EXISTS weather_cache (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      city_name TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      target_date TEXT NOT NULL,
      temp_max REAL NOT NULL,
      temp_min REAL NOT NULL,
      temp_diff REAL NOT NULL,
      morning_apparent_temp REAL NOT NULL,
      evening_apparent_temp REAL NOT NULL,
      max_wind_speed REAL NOT NULL,
      max_precip_prob INTEGER NOT NULL,
      hourly_json TEXT NOT NULL,
      fetched_at INTEGER NOT NULL,
      cache_version INTEGER NOT NULL DEFAULT 2
    );
  `);
  // 兼容旧库：补齐 cache_version 列并清理旧版单模型天气缓存（不动 user_settings 和 garments）
  const weatherCols = db.prepare(`PRAGMA table_info(weather_cache)`).all() as Array<{
    name: string;
  }>;
  if (!weatherCols.some((col) => col.name === 'cache_version')) {
    db.exec(`ALTER TABLE weather_cache ADD COLUMN cache_version INTEGER NOT NULL DEFAULT 1;`);
  }
  db.exec(`DELETE FROM weather_cache WHERE cache_version < 2;`);
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_weather_cache_lookup
    ON weather_cache (city_name, target_date, fetched_at DESC);
  `);
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_weather_cache_key_v2
    ON weather_cache (city_name, target_date, cache_version, fetched_at DESC);
  `);

  // 3. 穿搭推荐与采纳表
  db.exec(`
    CREATE TABLE IF NOT EXISTS outfit_records (
      id TEXT PRIMARY KEY,
      target_date TEXT NOT NULL,
      weather_snapshot_json TEXT NOT NULL,
      outer_id TEXT,
      top_id TEXT NOT NULL,
      bottom_id TEXT NOT NULL,
      shoes_id TEXT NOT NULL,
      accessory_id TEXT,
      score REAL NOT NULL,
      reason TEXT NOT NULL,
      is_selected INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (outer_id) REFERENCES garments(id) ON DELETE SET NULL,
      FOREIGN KEY (top_id) REFERENCES garments(id) ON DELETE CASCADE,
      FOREIGN KEY (bottom_id) REFERENCES garments(id) ON DELETE CASCADE,
      FOREIGN KEY (shoes_id) REFERENCES garments(id) ON DELETE CASCADE,
      FOREIGN KEY (accessory_id) REFERENCES garments(id) ON DELETE SET NULL
    );
  `);
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_outfit_records_target_date
    ON outfit_records (target_date, is_selected DESC, created_at ASC);
  `);

  // 4. 穿搭反馈表
  db.exec(`
    CREATE TABLE IF NOT EXISTS outfit_feedbacks (
      id TEXT PRIMARY KEY,
      outfit_record_id TEXT NOT NULL,
      target_date TEXT NOT NULL,
      feedback_type TEXT NOT NULL CHECK (feedback_type IN ('worn', 'too_cold', 'too_hot')),
      apparent_temp_ref REAL NOT NULL,
      warmth_sum_ref REAL NOT NULL,
      note TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (outfit_record_id) REFERENCES outfit_records(id) ON DELETE CASCADE
    );
  `);
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_outfit_feedbacks_target_date
    ON outfit_feedbacks (target_date, created_at DESC);
  `);
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_outfit_feedbacks_record_id
    ON outfit_feedbacks (outfit_record_id, created_at DESC);
  `);

  // 5. 个人配置表（单行 id = 1）
  db.exec(`
    CREATE TABLE IF NOT EXISTS user_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      city_name TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      commute_morning_hour INTEGER NOT NULL,
      commute_evening_hour INTEGER NOT NULL,
      temp_offset REAL NOT NULL DEFAULT 0.0,
      ai_provider TEXT NOT NULL DEFAULT 'none',
      updated_at TEXT NOT NULL
    );
  `);

  // 写入默认配置（杭州，通勤 8:00 / 17:00）
  const now = new Date().toISOString();
  const insertDefault = db.prepare(`
    INSERT OR IGNORE INTO user_settings (
      id, city_name, latitude, longitude,
      commute_morning_hour, commute_evening_hour,
      temp_offset, ai_provider, updated_at
    ) VALUES (1, ?, ?, ?, ?, ?, 0.0, 'none', ?)
  `);
  insertDefault.run(
    DEFAULT_CITY.city_name,
    DEFAULT_CITY.latitude,
    DEFAULT_CITY.longitude,
    DEFAULT_COMMUTE.morning_hour,
    DEFAULT_COMMUTE.evening_hour,
    now,
  );

  dbInstance = db;

  // 启动时顺带清理 30 天前的历史推荐与反馈记录，保留最近 30 天全部数据
  try {
    cleanupOldOutfitData(30);
  } catch (err) {
    console.warn('[DB] 历史推荐数据清理失败（已忽略）:', err instanceof Error ? err.message : err);
  }

  return db;
}

export function getDb(): DatabaseSync {
  return initDatabase();
}

function getShanghaiCutoffDate(retentionDays: number, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: SHANGHAI_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const year = Number(parts.find((p) => p.type === 'year')?.value);
  const month = Number(parts.find((p) => p.type === 'month')?.value);
  const day = Number(parts.find((p) => p.type === 'day')?.value);

  const cutoffUtc = new Date(Date.UTC(year, month - 1, day - retentionDays));
  const cYear = cutoffUtc.getUTCFullYear();
  const cMonth = String(cutoffUtc.getUTCMonth() + 1).padStart(2, '0');
  const cDay = String(cutoffUtc.getUTCDate()).padStart(2, '0');
  return `${cYear}-${cMonth}-${cDay}`;
}

/** 清理超过 retentionDays 天前的历史 outfit_feedbacks 和 outfit_records，保留最近记录 */
export function cleanupOldOutfitData(retentionDays = 30): {
  cutoffDate: string;
  deletedFeedbacks: number;
  deletedRecords: number;
} {
  const db = getDb();
  const cutoffDate = getShanghaiCutoffDate(retentionDays);
  const fbRes = db
    .prepare(`DELETE FROM outfit_feedbacks WHERE target_date < ?`)
    .run(cutoffDate);
  const recRes = db
    .prepare(`DELETE FROM outfit_records WHERE target_date < ?`)
    .run(cutoffDate);
  return {
    cutoffDate,
    deletedFeedbacks: Number(fbRes.changes ?? 0),
    deletedRecords: Number(recRes.changes ?? 0),
  };
}
