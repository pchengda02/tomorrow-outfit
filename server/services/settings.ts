import { getDb } from '../db/database.js';
import { bumpSettingsVersion } from './cacheVersions.js';

export interface UserSettings {
  id: number;
  city_name: string;
  latitude: number;
  longitude: number;
  commute_morning_hour: number;
  commute_evening_hour: number;
  temp_offset: number;
  ai_provider: string;
  updated_at: string;
}

export interface UpdateSettingsInput {
  city_name?: string;
  latitude?: number;
  longitude?: number;
  commute_morning_hour?: number;
  commute_evening_hour?: number;
}

export function getUserSettings(): UserSettings {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT id, city_name, latitude, longitude,
              commute_morning_hour, commute_evening_hour,
              temp_offset, ai_provider, updated_at
       FROM user_settings WHERE id = 1`,
    )
    .get() as unknown as UserSettings | undefined;

  if (!row) {
    throw new Error('user_settings 初始化异常：未找到默认配置');
  }
  return row;
}

export function updateUserSettings(input: UpdateSettingsInput): UserSettings {
  const current = getUserSettings();
  const nextCity = input.city_name?.trim() || current.city_name;
  const nextLat = typeof input.latitude === 'number' ? input.latitude : current.latitude;
  const nextLon = typeof input.longitude === 'number' ? input.longitude : current.longitude;
  const nextMorning =
    typeof input.commute_morning_hour === 'number'
      ? Math.max(0, Math.min(23, Math.round(input.commute_morning_hour)))
      : current.commute_morning_hour;
  const nextEvening =
    typeof input.commute_evening_hour === 'number'
      ? Math.max(0, Math.min(23, Math.round(input.commute_evening_hour)))
      : current.commute_evening_hour;

  const now = new Date().toISOString();
  const db = getDb();
  db.prepare(
    `UPDATE user_settings
     SET city_name = ?, latitude = ?, longitude = ?,
         commute_morning_hour = ?, commute_evening_hour = ?,
         updated_at = ?
     WHERE id = 1`,
  ).run(nextCity, nextLat, nextLon, nextMorning, nextEvening, now);

  bumpSettingsVersion();
  return getUserSettings();
}
