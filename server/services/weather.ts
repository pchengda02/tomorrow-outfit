import {
  SHANGHAI_TIMEZONE,
  WEATHER_CACHE_TTL_MS,
  describeWeatherCode,
  windSpeedToLevel,
} from '../config/defaults.js';
import { getDb } from '../db/database.js';
import { getUserSettings } from './settings.js';

export interface HourlyWeatherPoint {
  time: string; // YYYY-MM-DDTHH:00
  hour: number;
  temperature: number;
  apparent_temperature: number;
  wind_speed: number;
  precipitation_probability: number;
  weather_code: number;
  weather_text: string;
}

export interface CommuteSnapshot {
  hour: number;
  label: string;
  apparent_temp: number;
  temperature: number;
  wind_speed: number;
  wind_level_label: string;
  precip_prob: number;
  weather_text: string;
}

export interface TomorrowWeatherResponse {
  city_name: string;
  latitude: number;
  longitude: number;
  target_date: string;
  weekday_label: string;
  weather_text: string;
  temp_max: number;
  temp_min: number;
  temp_diff: number;
  morning_apparent_temp: number;
  evening_apparent_temp: number;
  morning_commute: CommuteSnapshot;
  evening_commute: CommuteSnapshot;
  max_wind_speed: number;
  max_wind_level_label: string;
  max_precip_prob: number;
  hourly: HourlyWeatherPoint[];
  fetched_at: string;
  from_cache: boolean;
  stale: boolean;
  stale_reason?: string;
}

export interface CitySearchItem {
  name: string;
  admin1: string;
  country: string;
  latitude: number;
  longitude: number;
  display_name: string;
}

interface WeatherCacheRow {
  id: number;
  city_name: string;
  latitude: number;
  longitude: number;
  target_date: string;
  temp_max: number;
  temp_min: number;
  temp_diff: number;
  morning_apparent_temp: number;
  evening_apparent_temp: number;
  max_wind_speed: number;
  max_precip_prob: number;
  hourly_json: string;
  fetched_at: number;
}

export const WEATHER_CACHE_VERSION = 2;
export const WEATHER_MODELS = [
  'ecmwf_ifs025',
  'gfs_seamless',
  'icon_seamless',
  'cma_grapes_global',
] as const;
export type WeatherModelId = (typeof WEATHER_MODELS)[number];

/** 单模型超时（6 秒）：某个上游模型慢或失败不拖垮整体，其余模型正常参与平均 */
const SINGLE_MODEL_TIMEOUT_MS = 6_000;

/** 并发防击穿：同一城市+日期同时进来的天气请求共享一次外网拉取 */
const inFlightWeatherRequests = new Map<string, Promise<WeatherCacheRow>>();

interface OpenMeteoForecastPayload {
  hourly?: Record<string, unknown>;
}

interface ModelHourSample {
  temperature: number | null;
  apparent_temperature: number | null;
  wind_speed: number | null;
  precipitation_probability: number | null;
  weather_code: number | null;
}

interface OpenMeteoGeoPayload {
  results?: Array<{
    name: string;
    admin1?: string;
    country?: string;
    latitude: number;
    longitude: number;
    feature_code?: string;
    population?: number;
  }>;
}

const WEEKDAYS_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** 精确按 Asia/Shanghai 计算明天日期 (YYYY-MM-DD)，不受本机时区影响 */
export function getShanghaiTomorrowDate(now: Date = new Date()): {
  today: string;
  tomorrow: string;
  weekdayLabel: string;
} {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: SHANGHAI_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const year = Number(parts.find((p) => p.type === 'year')?.value);
  const month = Number(parts.find((p) => p.type === 'month')?.value);
  const day = Number(parts.find((p) => p.type === 'day')?.value);

  const today = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const tomorrowUtc = new Date(Date.UTC(year, month - 1, day + 1));
  const tYear = tomorrowUtc.getUTCFullYear();
  const tMonth = String(tomorrowUtc.getUTCMonth() + 1).padStart(2, '0');
  const tDay = String(tomorrowUtc.getUTCDate()).padStart(2, '0');
  const tomorrow = `${tYear}-${tMonth}-${tDay}`;
  const weekdayLabel = WEEKDAYS_ZH[tomorrowUtc.getUTCDay()];

  return { today, tomorrow, weekdayLabel };
}

function buildCommuteSnapshot(
  hourly: HourlyWeatherPoint[],
  targetHour: number,
  label: string,
): CommuteSnapshot {
  const exact = hourly.find((h) => h.hour === targetHour) ?? hourly[0];
  const windowPoints = hourly.filter(
    (h) => h.hour >= Math.max(0, targetHour - 1) && h.hour <= Math.min(23, targetHour + 1),
  );
  const maxWindowWind = windowPoints.length
    ? Math.max(...windowPoints.map((p) => p.wind_speed))
    : exact.wind_speed;
  const maxWindowPrecip = windowPoints.length
    ? Math.max(...windowPoints.map((p) => p.precipitation_probability))
    : exact.precipitation_probability;

  return {
    hour: targetHour,
    label,
    apparent_temp: round1(exact.apparent_temperature),
    temperature: round1(exact.temperature),
    wind_speed: round1(maxWindowWind),
    wind_level_label: windSpeedToLevel(maxWindowWind).label,
    precip_prob: Math.round(maxWindowPrecip),
    weather_text: exact.weather_text,
  };
}

function summarizeDayWeather(hourly: HourlyWeatherPoint[]): string {
  // 优先取白天 07:00-20:00 中最显著的天气现象（雨/雪优先）
  const daytime = hourly.filter((h) => h.hour >= 7 && h.hour <= 20);
  const list = daytime.length > 0 ? daytime : hourly;
  const severe = list.find((h) => h.weather_code >= 51);
  if (severe) return severe.weather_text;
  const noon = list.find((h) => h.hour === 12) ?? list[Math.floor(list.length / 2)];
  return noon?.weather_text ?? '多云';
}

function formatCacheRowToResponse(
  row: WeatherCacheRow,
  morningHour: number,
  eveningHour: number,
  weekdayLabel: string,
  fromCache: boolean,
  stale: boolean,
  staleReason?: string,
): TomorrowWeatherResponse {
  const hourly = JSON.parse(row.hourly_json) as HourlyWeatherPoint[];
  const morningCommute = buildCommuteSnapshot(hourly, morningHour, `${morningHour}:00 出门`);
  const eveningCommute = buildCommuteSnapshot(hourly, eveningHour, `${eveningHour}:00 下班`);

  return {
    city_name: row.city_name,
    latitude: row.latitude,
    longitude: row.longitude,
    target_date: row.target_date,
    weekday_label: weekdayLabel,
    weather_text: summarizeDayWeather(hourly),
    temp_max: round1(row.temp_max),
    temp_min: round1(row.temp_min),
    temp_diff: round1(row.temp_diff),
    morning_apparent_temp: morningCommute.apparent_temp,
    evening_apparent_temp: eveningCommute.apparent_temp,
    morning_commute: morningCommute,
    evening_commute: eveningCommute,
    max_wind_speed: round1(row.max_wind_speed),
    max_wind_level_label: windSpeedToLevel(row.max_wind_speed).label,
    max_precip_prob: Math.round(row.max_precip_prob),
    hourly,
    fetched_at: new Date(row.fetched_at).toISOString(),
    from_cache: fromCache,
    stale,
    ...(staleReason ? { stale_reason: staleReason } : {}),
  };
}

function getLatestCache(cityName: string, targetDate: string): WeatherCacheRow | undefined {
  const db = getDb();
  return db
    .prepare(
      `SELECT id, city_name, latitude, longitude, target_date,
              temp_max, temp_min, temp_diff,
              morning_apparent_temp, evening_apparent_temp,
              max_wind_speed, max_precip_prob, hourly_json, fetched_at
       FROM weather_cache
       WHERE city_name = ? AND target_date = ? AND cache_version = ?
       ORDER BY fetched_at DESC
       LIMIT 1`,
    )
    .get(cityName, targetDate, WEATHER_CACHE_VERSION) as unknown as WeatherCacheRow | undefined;
}

/** 兜底缓存：当同城同日缓存不存在且全部模型失败时，退回同城最近一次（或全局最近一次）缓存 */
function getFallbackLatestCache(cityName: string): WeatherCacheRow | undefined {
  const db = getDb();
  const sameCity = db
    .prepare(
      `SELECT id, city_name, latitude, longitude, target_date,
              temp_max, temp_min, temp_diff,
              morning_apparent_temp, evening_apparent_temp,
              max_wind_speed, max_precip_prob, hourly_json, fetched_at
       FROM weather_cache
       WHERE city_name = ? AND cache_version = ?
       ORDER BY fetched_at DESC
       LIMIT 1`,
    )
    .get(cityName, WEATHER_CACHE_VERSION) as unknown as WeatherCacheRow | undefined;
  if (sameCity) return sameCity;

  return db
    .prepare(
      `SELECT id, city_name, latitude, longitude, target_date,
              temp_max, temp_min, temp_diff,
              morning_apparent_temp, evening_apparent_temp,
              max_wind_speed, max_precip_prob, hourly_json, fetched_at
       FROM weather_cache
       WHERE cache_version = ?
       ORDER BY fetched_at DESC
       LIMIT 1`,
    )
    .get(WEATHER_CACHE_VERSION) as unknown as WeatherCacheRow | undefined;
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return null;
}

function readHourlySeries(
  hourlyObj: Record<string, unknown>,
  field: string,
  model: WeatherModelId,
  singleModelFallback: boolean,
): unknown[] | null {
  const suffixed = hourlyObj[`${field}_${model}`];
  if (Array.isArray(suffixed)) return suffixed;
  if (singleModelFallback) {
    const plain = hourlyObj[field];
    if (Array.isArray(plain)) return plain;
  }
  return null;
}

function extractModelSamplesForDate(
  payload: OpenMeteoForecastPayload,
  models: readonly WeatherModelId[],
  targetDate: string,
): Map<WeatherModelId, Map<string, ModelHourSample>> {
  const hourlyObj = payload.hourly;
  if (!hourlyObj || !Array.isArray(hourlyObj.time)) {
    return new Map();
  }

  const times = hourlyObj.time as unknown[];
  const prefix = `${targetDate}T`;
  const singleModelFallback = models.length === 1;
  const byModel = new Map<WeatherModelId, Map<string, ModelHourSample>>();

  for (const model of models) {
    const tempArr = readHourlySeries(hourlyObj, 'temperature_2m', model, singleModelFallback);
    const apparentArr = readHourlySeries(
      hourlyObj,
      'apparent_temperature',
      model,
      singleModelFallback,
    );
    const precipArr = readHourlySeries(
      hourlyObj,
      'precipitation_probability',
      model,
      singleModelFallback,
    );
    const windArr = readHourlySeries(hourlyObj, 'wind_speed_10m', model, singleModelFallback);
    const codeArr = readHourlySeries(hourlyObj, 'weather_code', model, singleModelFallback);

    const timeMap = new Map<string, ModelHourSample>();
    for (let i = 0; i < times.length; i++) {
      const t = times[i];
      if (typeof t !== 'string' || !t.startsWith(prefix)) continue;

      const sample: ModelHourSample = {
        temperature: tempArr ? toFiniteNumber(tempArr[i]) : null,
        apparent_temperature: apparentArr ? toFiniteNumber(apparentArr[i]) : null,
        wind_speed: windArr ? toFiniteNumber(windArr[i]) : null,
        precipitation_probability: precipArr ? toFiniteNumber(precipArr[i]) : null,
        weather_code: codeArr ? toFiniteNumber(codeArr[i]) : null,
      };
      if (
        sample.temperature !== null ||
        sample.apparent_temperature !== null ||
        sample.wind_speed !== null ||
        sample.precipitation_probability !== null ||
        sample.weather_code !== null
      ) {
        timeMap.set(t, sample);
      }
    }

    if (timeMap.size > 0) {
      byModel.set(model, timeMap);
    }
  }

  return byModel;
}

async function requestSingleOpenMeteoModel(
  latitude: number,
  longitude: number,
  model: WeatherModelId,
): Promise<OpenMeteoForecastPayload> {
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.searchParams.set('latitude', String(latitude));
  url.searchParams.set('longitude', String(longitude));
  url.searchParams.set(
    'hourly',
    'temperature_2m,apparent_temperature,precipitation_probability,wind_speed_10m,weather_code',
  );
  url.searchParams.set('models', model);
  url.searchParams.set('timezone', SHANGHAI_TIMEZONE);
  url.searchParams.set('forecast_days', '3');

  const res = await fetch(url, {
    signal: AbortSignal.timeout(SINGLE_MODEL_TIMEOUT_MS),
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`模型 ${model} 请求失败 (HTTP ${res.status})`);
  }
  return (await res.json()) as OpenMeteoForecastPayload;
}

function averageNumbers(values: Array<number | null>): number | null {
  const valid = values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (valid.length === 0) return null;
  const sum = valid.reduce((acc, n) => acc + n, 0);
  return sum / valid.length;
}

async function fetchOpenMeteoTomorrow(
  cityName: string,
  latitude: number,
  longitude: number,
  targetDate: string,
  morningHour: number,
  eveningHour: number,
): Promise<WeatherCacheRow> {
  const modelSamples = new Map<WeatherModelId, Map<string, ModelHourSample>>();
  const errors: string[] = [];

  // 4 模型并行独立请求（Promise.allSettled），单模型 6 秒超时不拖垮整体，成功几个平均几个
  const settled = await Promise.allSettled(
    WEATHER_MODELS.map(async (model) => {
      const payload = await requestSingleOpenMeteoModel(latitude, longitude, model);
      const extracted = extractModelSamplesForDate(payload, [model], targetDate);
      return { model, timeMap: extracted.get(model) };
    }),
  );

  for (const item of settled) {
    if (item.status === 'fulfilled' && item.value.timeMap && item.value.timeMap.size > 0) {
      modelSamples.set(item.value.model, item.value.timeMap);
    } else if (item.status === 'rejected') {
      const reason = item.reason instanceof Error ? item.reason.message : String(item.reason);
      errors.push(reason);
    }
  }

  if (modelSamples.size === 0) {
    const detail = errors[0] ? `（${errors[0]}）` : '';
    throw new Error(`所有气象模型均未返回 ${targetDate} 的预报数据${detail}`);
  }

  // 收集明天所有时间点并按小时排序
  const timeSet = new Set<string>();
  for (const timeMap of modelSamples.values()) {
    for (const t of timeMap.keys()) {
      timeSet.add(t);
    }
  }
  const sortedTimes = Array.from(timeSet).sort();

  const hourly: HourlyWeatherPoint[] = [];
  for (const t of sortedTimes) {
    const hour = Number(t.slice(11, 13));
    const samples: Array<{ model: WeatherModelId; sample: ModelHourSample }> = [];
    for (const model of WEATHER_MODELS) {
      const s = modelSamples.get(model)?.get(t);
      if (s) samples.push({ model, sample: s });
    }

    const avgTemp = averageNumbers(samples.map((x) => x.sample.temperature));
    if (avgTemp === null) continue;

    const avgApparent = averageNumbers(samples.map((x) => x.sample.apparent_temperature));
    const avgWind = averageNumbers(samples.map((x) => x.sample.wind_speed));
    const avgPrecip = averageNumbers(samples.map((x) => x.sample.precipitation_probability));

    // weather_code 优先采用 ecmwf_ifs025，没有则按顺序取第一个成功的模型
    const ecmwfCode = modelSamples.get('ecmwf_ifs025')?.get(t)?.weather_code ?? null;
    const fallbackCode =
      samples.find((x) => x.sample.weather_code !== null)?.sample.weather_code ?? 0;
    const weatherCode = Math.round(ecmwfCode ?? fallbackCode);

    hourly.push({
      time: t,
      hour,
      temperature: round1(avgTemp),
      apparent_temperature: round1(avgApparent ?? avgTemp),
      wind_speed: round1(avgWind ?? 0),
      precipitation_probability: Math.round(avgPrecip ?? 0),
      weather_code: weatherCode,
      weather_text: describeWeatherCode(weatherCode),
    });
  }

  if (hourly.length === 0) {
    throw new Error(`未在多模型预报中找到目标日期 ${targetDate} 的逐小时数据`);
  }

  // daily 指标由平均后的逐小时结果直接汇总，保证口吻与曲线一致
  const tempMax = round1(Math.max(...hourly.map((h) => h.temperature)));
  const tempMin = round1(Math.min(...hourly.map((h) => h.temperature)));
  const tempDiff = round1(tempMax - tempMin);
  const maxWindSpeed = round1(Math.max(...hourly.map((h) => h.wind_speed)));
  const maxPrecipProb = Math.round(Math.max(...hourly.map((h) => h.precipitation_probability)));

  const morningSnap = buildCommuteSnapshot(hourly, morningHour, `${morningHour}:00 出门`);
  const eveningSnap = buildCommuteSnapshot(hourly, eveningHour, `${eveningHour}:00 下班`);

  const fetchedAt = Date.now();
  const hourlyJson = JSON.stringify(hourly);

  const db = getDb();
  const insertResult = db
    .prepare(
      `INSERT INTO weather_cache (
        city_name, latitude, longitude, target_date,
        temp_max, temp_min, temp_diff,
        morning_apparent_temp, evening_apparent_temp,
        max_wind_speed, max_precip_prob, hourly_json, fetched_at, cache_version
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      cityName,
      latitude,
      longitude,
      targetDate,
      tempMax,
      tempMin,
      tempDiff,
      morningSnap.apparent_temp,
      eveningSnap.apparent_temp,
      maxWindSpeed,
      maxPrecipProb,
      hourlyJson,
      fetchedAt,
      WEATHER_CACHE_VERSION,
    );

  // 清理同城同日旧缓存，只保留最新 1 条
  db.prepare(
    `DELETE FROM weather_cache
     WHERE city_name = ? AND target_date = ? AND id != ?`,
  ).run(cityName, targetDate, Number(insertResult.lastInsertRowid));

  return {
    id: Number(insertResult.lastInsertRowid),
    city_name: cityName,
    latitude,
    longitude,
    target_date: targetDate,
    temp_max: tempMax,
    temp_min: tempMin,
    temp_diff: tempDiff,
    morning_apparent_temp: morningSnap.apparent_temp,
    evening_apparent_temp: eveningSnap.apparent_temp,
    max_wind_speed: maxWindSpeed,
    max_precip_prob: maxPrecipProb,
    hourly_json: hourlyJson,
    fetched_at: fetchedAt,
  };
}

export async function getTomorrowWeather(forceRefresh = false): Promise<TomorrowWeatherResponse> {
  const settings = getUserSettings();
  const { tomorrow, weekdayLabel } = getShanghaiTomorrowDate();
  const cached = getLatestCache(settings.city_name, tomorrow);

  const isFresh = cached && Date.now() - cached.fetched_at < WEATHER_CACHE_TTL_MS;
  if (!forceRefresh && isFresh && cached) {
    return formatCacheRowToResponse(
      cached,
      settings.commute_morning_hour,
      settings.commute_evening_hour,
      weekdayLabel,
      true,
      false,
    );
  }

  const inflightKey = `${settings.city_name}|${settings.latitude}|${settings.longitude}|${tomorrow}`;
  let pending = inFlightWeatherRequests.get(inflightKey);
  if (!pending) {
    pending = fetchOpenMeteoTomorrow(
      settings.city_name,
      settings.latitude,
      settings.longitude,
      tomorrow,
      settings.commute_morning_hour,
      settings.commute_evening_hour,
    ).finally(() => {
      inFlightWeatherRequests.delete(inflightKey);
    });
    inFlightWeatherRequests.set(inflightKey, pending);
  }

  try {
    const freshRow = await pending;
    return formatCacheRowToResponse(
      freshRow,
      settings.commute_morning_hour,
      settings.commute_evening_hour,
      weekdayLabel,
      false,
      false,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : '天气服务暂时不可用';
    const fallbackRow = cached ?? getFallbackLatestCache(settings.city_name);
    if (fallbackRow) {
      return formatCacheRowToResponse(
        fallbackRow,
        settings.commute_morning_hour,
        settings.commute_evening_hour,
        weekdayLabel,
        true,
        true,
        `数据可能不是最新（实时天气获取失败，暂展示上次缓存：${message}）`,
      );
    }
    throw new Error(`获取明天天气失败：${message}`);
  }
}

export async function searchCities(query: string): Promise<CitySearchItem[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.searchParams.set('name', trimmed);
  // 多取一些候选，再按城市级别过滤（同名村镇很多，如「上海」在云南/四川都有村子）
  url.searchParams.set('count', '20');
  url.searchParams.set('language', 'zh');
  url.searchParams.set('format', 'json');

  const res = await fetch(url, {
    signal: AbortSignal.timeout(10000),
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`城市搜索失败 (HTTP ${res.status})`);
  }

  const data = (await res.json()) as OpenMeteoGeoPayload;
  if (!data.results?.length) return [];

  // 只保留城市级地点：PPLC=首都，PPLA=省级首府/直辖市，PPLA2=地级市，PPLA3=县级市/区县驻地。
  // 村镇（PPL/PPLL 等）同名太多，全部过滤；若一个城市级结果都没有（搜的是小地方），退回原始结果。
  const CITY_FEATURE_CODES = new Set(['PPLC', 'PPLA', 'PPLA2', 'PPLA3']);
  const cityLevel = data.results.filter(
    (item) => item.feature_code && CITY_FEATURE_CODES.has(item.feature_code),
  );
  const candidates = (cityLevel.length > 0 ? cityLevel : data.results)
    .slice()
    .sort((a, b) => (b.population ?? 0) - (a.population ?? 0));

  const seen = new Set<string>();
  const items: CitySearchItem[] = [];
  for (const item of candidates) {
    const parts = [item.name, item.admin1, item.country].filter(Boolean);
    const displayName = parts.join(' · ');
    if (seen.has(displayName)) continue;
    seen.add(displayName);
    items.push({
      name: item.name,
      admin1: item.admin1 ?? '',
      country: item.country ?? '',
      latitude: Math.round(item.latitude * 10000) / 10000,
      longitude: Math.round(item.longitude * 10000) / 10000,
      display_name: displayName,
    });
    if (items.length >= 6) break;
  }
  return items;
}
