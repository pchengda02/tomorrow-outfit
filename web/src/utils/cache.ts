const STORAGE_PREFIX = 'tomorrow-outfit:cache:v1:';

interface CacheEnvelope<T> {
  data: T;
  updatedAt: number;
}

const memoryCache = new Map<string, CacheEnvelope<unknown>>();

export const CACHE_KEYS = {
  weather: 'weather',
  outfits: 'outfits',
  garments: 'garments',
  settings: 'settings',
  aiStatus: 'ai_status',
} as const;

export type CacheKey = (typeof CACHE_KEYS)[keyof typeof CACHE_KEYS];

export function readCache<T>(key: CacheKey): T | null {
  const mem = memoryCache.get(key) as CacheEnvelope<T> | undefined;
  if (mem) return mem.data;

  try {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEnvelope<T>;
    if (parsed && 'data' in parsed) {
      memoryCache.set(key, parsed);
      return parsed.data;
    }
  } catch {
    // 缓存损坏时静默忽略
  }
  return null;
}

export function writeCache<T>(key: CacheKey, data: T): void {
  const entry: CacheEnvelope<T> = {
    data,
    updatedAt: Date.now(),
  };
  memoryCache.set(key, entry);
  try {
    window.localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(entry));
  } catch {
    // 空间不足或隐私模式时仅保留内存缓存
  }
}

export function removeCache(key: CacheKey): void {
  memoryCache.delete(key);
  try {
    window.localStorage.removeItem(STORAGE_PREFIX + key);
  } catch {
    // 忽略异常
  }
}
