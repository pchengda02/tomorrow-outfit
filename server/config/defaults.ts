export const DEFAULT_CITY = {
  city_name: '杭州',
  latitude: 30.2741,
  longitude: 120.1551,
} as const;

export const DEFAULT_COMMUTE = {
  morning_hour: 8,
  evening_hour: 17,
} as const;

export const WEATHER_CACHE_TTL_MS = 2 * 60 * 60 * 1000; // 2 小时
export const SHANGHAI_TIMEZONE = 'Asia/Shanghai';

export function describeWeatherCode(code: number): string {
  if (code === 0) return '晴';
  if (code === 1) return '大部晴朗';
  if (code === 2) return '多云';
  if (code === 3) return '阴';
  if (code === 45 || code === 48) return '雾';
  if (code === 51 || code === 53 || code === 55) return '毛毛雨';
  if (code === 56 || code === 57) return '冻毛毛雨';
  if (code === 61) return '小雨';
  if (code === 63) return '中雨';
  if (code === 65) return '大雨';
  if (code === 66 || code === 67) return '冻雨';
  if (code === 71 || code === 73 || code === 75 || code === 77) return '降雪';
  if (code === 80 || code === 81 || code === 82) return '阵雨';
  if (code === 85 || code === 86) return '阵雪';
  if (code === 95 || code === 96 || code === 99) return '雷阵雨';
  return '多云';
}

/** 将风速 (km/h) 换算为常见蒲福风力等级 */
export function windSpeedToLevel(speedKmh: number): { level: number; label: string } {
  if (speedKmh < 1) return { level: 0, label: '0级 无风' };
  if (speedKmh < 6) return { level: 1, label: '1级 软风' };
  if (speedKmh < 12) return { level: 2, label: '2级 轻风' };
  if (speedKmh < 20) return { level: 3, label: '3级 微风' };
  if (speedKmh < 29) return { level: 4, label: '4级 和风' };
  if (speedKmh < 39) return { level: 5, label: '5级 清风' };
  if (speedKmh < 50) return { level: 6, label: '6级 强风' };
  if (speedKmh < 62) return { level: 7, label: '7级 疾风' };
  return { level: 8, label: '8级+ 大风' };
}
