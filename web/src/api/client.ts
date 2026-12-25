export interface HourlyWeatherPoint {
  time: string;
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

export interface TomorrowWeather {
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

interface ApiEnvelope<T> {
  ok: boolean;
  data?: T;
  code?: string;
  message?: string;
  error?: string;
}

export class ApiError extends Error {
  readonly code?: string;
  readonly status: number;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

const DEFAULT_TIMEOUT_MS = 12_000;
const UPLOAD_TIMEOUT_MS = 30_000;
const AI_RECOGNIZE_TIMEOUT_MS = 45_000;
const GET_RETRY_BASE_DELAY_MS = 300;

function sleepWithAbort(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('请求已取消', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException('请求已取消', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function requestJsonOnce<T>(
  url: string,
  init: RequestInit | undefined,
  timeoutMs: number,
): Promise<T> {
  const timeoutController = new AbortController();
  const externalSignal = init?.signal;
  let timedOut = false;

  const onExternalAbort = () => timeoutController.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      throw new DOMException('请求已取消', 'AbortError');
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = window.setTimeout(() => {
    timedOut = true;
    timeoutController.abort();
  }, timeoutMs);

  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      signal: timeoutController.signal,
    });
  } catch (err) {
    if (timedOut) {
      throw new ApiError('请求超时，请检查网络连接后重试', 408, 'TIMEOUT');
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw new ApiError(
      '网络连接失败，请确认手机与电脑在同一 WiFi 且服务已启动',
      0,
      'NETWORK_ERROR',
    );
  } finally {
    window.clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }

  let body: ApiEnvelope<T> | null = null;
  try {
    body = (await res.json()) as ApiEnvelope<T>;
  } catch {
    body = null;
  }
  if (!res.ok || !body?.ok || body.data === undefined) {
    const errMsg = body?.message || body?.error || `请求失败 (${res.status})`;
    throw new ApiError(errMsg, res.status, body?.code);
  }
  return body.data;
}

async function requestJson<T>(
  url: string,
  init?: RequestInit,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<T> {
  const method = (init?.method ?? 'GET').toUpperCase();
  // 仅 GET 请求在网络错误时自动重试 1 次（指数退避短延迟），写操作绝不自动重试防重复提交
  const maxRetries = method === 'GET' ? 1 : 0;

  let attempt = 0;
  while (true) {
    try {
      return await requestJsonOnce<T>(url, init, timeoutMs);
    } catch (err) {
      const isNetworkFailure =
        err instanceof ApiError && err.code === 'NETWORK_ERROR';
      if (!isNetworkFailure || attempt >= maxRetries) {
        throw err;
      }
      const delayMs = GET_RETRY_BASE_DELAY_MS * Math.pow(2, attempt);
      attempt += 1;
      await sleepWithAbort(delayMs, init?.signal);
    }
  }
}

export function fetchTomorrowWeather(refresh = false): Promise<TomorrowWeather> {
  const query = refresh ? '?refresh=1' : '';
  return requestJson<TomorrowWeather>(`/api/weather/tomorrow${query}`);
}

export function searchCities(
  keyword: string,
  signal?: AbortSignal,
): Promise<CitySearchItem[]> {
  return requestJson<CitySearchItem[]>(
    `/api/weather/cities?q=${encodeURIComponent(keyword.trim())}`,
    { signal },
  );
}

export function fetchSettings(): Promise<UserSettings> {
  return requestJson<UserSettings>('/api/settings');
}

export function saveSettings(payload: {
  city_name?: string;
  latitude?: number;
  longitude?: number;
  commute_morning_hour?: number;
  commute_evening_hour?: number;
}): Promise<UserSettings> {
  return requestJson<UserSettings>('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export type GarmentCategory = 'outer' | 'top' | 'bottom' | 'shoes' | 'accessory';
export type GarmentColor =
  | '黑'
  | '白'
  | '灰'
  | '藏青'
  | '卡其'
  | '棕'
  | '军绿'
  | '蓝'
  | '红'
  | '其他';
export type GarmentThickness = 'thin' | 'medium' | 'thick';
export type GarmentStyle = 'commute' | 'casual' | 'sport';

export interface AiStatus {
  configured: boolean;
  model: string;
}

export interface GarmentRecognitionResult {
  name: string;
  category: GarmentCategory;
  sub_category: string;
  color: GarmentColor;
  thickness: GarmentThickness;
  warmth_level: number;
  style: GarmentStyle;
  is_windproof: boolean;
  is_waterproof: boolean;
  model: string;
  ai_raw_json: string;
}

export interface GarmentItem {
  id: string;
  name: string;
  image_path: string;
  image_url: string;
  thumb_path?: string | null;
  thumb_url?: string;
  category: GarmentCategory;
  sub_category: string | null;
  color: GarmentColor;
  thickness: GarmentThickness;
  warmth_level: number;
  style: GarmentStyle;
  is_windproof: boolean;
  is_waterproof: boolean;
  is_active: boolean;
  ai_raw_json?: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateGarmentPayload {
  image: Blob;
  thumbnail?: Blob;
  filename?: string;
  name?: string;
  category: GarmentCategory;
  sub_category?: string;
  color: GarmentColor;
  thickness: GarmentThickness;
  warmth_level: number;
  style: GarmentStyle;
  is_windproof: boolean;
  is_waterproof: boolean;
  ai_raw_json?: string | null;
}

export interface UpdateGarmentPayload {
  name?: string;
  category?: GarmentCategory;
  sub_category?: string | null;
  color?: GarmentColor;
  thickness?: GarmentThickness;
  warmth_level?: number;
  style?: GarmentStyle;
  is_windproof?: boolean;
  is_waterproof?: boolean;
}

export function fetchGarments(
  category?: GarmentCategory | 'all',
): Promise<GarmentItem[]> {
  const query =
    category && category !== 'all'
      ? `?category=${encodeURIComponent(category)}`
      : '';
  return requestJson<GarmentItem[]>(`/api/garments${query}`);
}

export function createGarment(
  payload: CreateGarmentPayload,
): Promise<GarmentItem> {
  const form = new FormData();
  form.append('image', payload.image, payload.filename ?? 'garment.jpg');
  if (payload.thumbnail) {
    form.append('thumbnail', payload.thumbnail, 'garment_thumb.jpg');
  }
  if (payload.name && payload.name.trim()) {
    form.append('name', payload.name.trim());
  }
  if (payload.sub_category && payload.sub_category.trim()) {
    form.append('sub_category', payload.sub_category.trim());
  }
  form.append('category', payload.category);
  form.append('color', payload.color);
  form.append('thickness', payload.thickness);
  form.append('warmth_level', String(payload.warmth_level));
  form.append('style', payload.style);
  form.append('is_windproof', payload.is_windproof ? '1' : '0');
  form.append('is_waterproof', payload.is_waterproof ? '1' : '0');
  if (payload.ai_raw_json && payload.ai_raw_json.trim()) {
    form.append('ai_raw_json', payload.ai_raw_json.trim());
  }

  return requestJson<GarmentItem>(
    '/api/garments',
    {
      method: 'POST',
      body: form,
    },
    UPLOAD_TIMEOUT_MS,
  );
}

export function uploadGarmentThumbnail(
  id: string,
  thumbnail: Blob,
): Promise<GarmentItem> {
  const form = new FormData();
  form.append('thumbnail', thumbnail, 'garment_thumb.jpg');
  return requestJson<GarmentItem>(
    `/api/garments/${encodeURIComponent(id)}/thumbnail`,
    {
      method: 'POST',
      body: form,
    },
    UPLOAD_TIMEOUT_MS,
  );
}

export function fetchAiStatus(): Promise<AiStatus> {
  return requestJson<AiStatus>('/api/ai/status');
}

export function recognizeGarment(
  image: Blob,
  filename = 'garment.jpg',
  signal?: AbortSignal,
): Promise<GarmentRecognitionResult> {
  const form = new FormData();
  form.append('image', image, filename);
  return requestJson<GarmentRecognitionResult>(
    '/api/garments/recognize',
    {
      method: 'POST',
      body: form,
      signal,
    },
    AI_RECOGNIZE_TIMEOUT_MS,
  );
}

export function updateGarment(
  id: string,
  payload: UpdateGarmentPayload,
): Promise<GarmentItem> {
  return requestJson<GarmentItem>(`/api/garments/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function deleteGarment(
  id: string,
): Promise<{ id: string; deleted: boolean }> {
  return requestJson<{ id: string; deleted: boolean }>(
    `/api/garments/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
    },
  );
}

export type OutfitFeedbackType = 'worn' | 'too_cold' | 'too_hot';
export type EnvTag = '风大且冷' | '易下雨' | '温差大';

export interface TargetWarmthSpec {
  needs_outer: boolean;
  upper_min: number;
  upper_max: number;
  upper_center: number;
  bottom_min: number;
  bottom_max: number;
  label: string;
}

export interface ScoreBreakdown {
  warmth: number;
  wind: number;
  rain: number;
  style: number;
  color: number;
}

export interface MissingItemNotice {
  category: GarmentCategory;
  title: string;
  detail: string;
}

export interface OutfitFeedbackSummary {
  id: string;
  feedback_type: OutfitFeedbackType;
  note: string | null;
  created_at: string;
}

export interface OutfitRecommendationItem {
  id: string;
  target_date: string;
  score: number;
  score_breakdown: ScoreBreakdown;
  upper_warmth: number;
  reason: string;
  rain_tip: string | null;
  is_selected: boolean;
  feedback: OutfitFeedbackSummary | null;
  items: {
    outer: GarmentItem | null;
    top: GarmentItem;
    bottom: GarmentItem;
    shoes: GarmentItem;
    accessory: GarmentItem | null;
  };
}

export interface TomorrowOutfitsData {
  target_date: string;
  effective_temp: number;
  temp_offset: number;
  target_warmth: TargetWarmthSpec;
  env_tags: EnvTag[];
  is_blocked: boolean;
  wardrobe_empty: boolean;
  missing_items: MissingItemNotice[];
  wardrobe_hint: string | null;
  rain_reminder: string | null;
  outfits: OutfitRecommendationItem[];
}

export interface SelectOutfitResult {
  id: string;
  target_date: string;
  is_selected: boolean;
}

export interface SubmitFeedbackResult {
  id: string;
  outfit_record_id: string;
  target_date: string;
  feedback_type: OutfitFeedbackType;
  temp_offset: number;
  previous_temp_offset: number;
  delta: number;
  already_recorded: boolean;
  created_at: string;
}

export function fetchTomorrowOutfits(refresh = false): Promise<TomorrowOutfitsData> {
  const query = refresh ? '?refresh=1' : '';
  return requestJson<TomorrowOutfitsData>(`/api/outfits/tomorrow${query}`);
}

export function selectOutfit(id: string): Promise<SelectOutfitResult> {
  return requestJson<SelectOutfitResult>(
    `/api/outfits/${encodeURIComponent(id)}/select`,
    {
      method: 'POST',
    },
  );
}

export function submitOutfitFeedback(
  id: string,
  feedbackType: OutfitFeedbackType,
  note?: string,
): Promise<SubmitFeedbackResult> {
  return requestJson<SubmitFeedbackResult>(
    `/api/outfits/${encodeURIComponent(id)}/feedback`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        feedback_type: feedbackType,
        ...(note ? { note } : {}),
      }),
    },
  );
}
