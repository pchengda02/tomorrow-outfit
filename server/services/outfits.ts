import crypto from 'node:crypto';
import { cleanupOldOutfitData, getDb } from '../db/database.js';
import {
  bumpOutfitSelectionVersion,
  bumpSettingsVersion,
  getCacheVersions,
} from './cacheVersions.js';
import {
  CATEGORY_LABELS,
  listGarments,
  type GarmentCategory,
  type GarmentColor,
  type GarmentRecord,
  type GarmentStyle,
} from './garments.js';
import { getUserSettings, type UserSettings } from './settings.js';
import { getTomorrowWeather, type TomorrowWeatherResponse } from './weather.js';

const OUTFIT_CACHE_MAX_ENTRIES = 8;
const outfitResultCache = new Map<string, TomorrowOutfitsResponse>();
let lastCleanupDate = '';

function setOutfitCache(key: string, value: TomorrowOutfitsResponse): void {
  if (outfitResultCache.has(key)) {
    outfitResultCache.delete(key);
  }
  outfitResultCache.set(key, value);
  if (outfitResultCache.size > OUTFIT_CACHE_MAX_ENTRIES) {
    const oldestKey = outfitResultCache.keys().next().value;
    if (oldestKey !== undefined) {
      outfitResultCache.delete(oldestKey);
    }
  }
}

export function clearOutfitCache(): void {
  outfitResultCache.clear();
}

export const OUTFIT_FEEDBACK_TYPES = ['worn', 'too_cold', 'too_hot'] as const;
export type OutfitFeedbackType = (typeof OUTFIT_FEEDBACK_TYPES)[number];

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
    outer: GarmentRecord | null;
    top: GarmentRecord;
    bottom: GarmentRecord;
    shoes: GarmentRecord;
    accessory: GarmentRecord | null;
  };
}

export interface WeatherSummaryForOutfit {
  city_name: string;
  target_date: string;
  weekday_label: string;
  weather_text: string;
  temp_max: number;
  temp_min: number;
  temp_diff: number;
  morning_hour: number;
  evening_hour: number;
  morning_apparent_temp: number;
  evening_apparent_temp: number;
  max_wind_speed: number;
  max_wind_level_label: string;
  max_precip_prob: number;
  fetched_at: string;
}

export interface TomorrowOutfitsResponse {
  target_date: string;
  effective_temp: number;
  temp_offset: number;
  target_warmth: TargetWarmthSpec;
  env_tags: EnvTag[];
  weather_summary: WeatherSummaryForOutfit;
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

export class OutfitServiceError extends Error {
  readonly status: 400 | 404;

  constructor(message: string, status: 400 | 404 = 400) {
    super(message);
    this.name = 'OutfitServiceError';
    this.status = status;
  }
}

interface CandidateOutfit {
  outer: GarmentRecord | null;
  top: GarmentRecord;
  bottom: GarmentRecord;
  shoes: GarmentRecord;
  accessory: GarmentRecord | null;
  upperWarmth: number;
  score: number;
  breakdown: ScoreBreakdown;
  reason: string;
  rainTip: string | null;
}

interface OutfitRecordRow {
  id: string;
  target_date: string;
  weather_snapshot_json: string;
  outer_id: string | null;
  top_id: string;
  bottom_id: string;
  shoes_id: string;
  accessory_id: string | null;
  score: number;
  reason: string;
  is_selected: number;
  created_at: string;
}

interface OutfitFeedbackRow {
  id: string;
  outfit_record_id: string;
  target_date: string;
  feedback_type: OutfitFeedbackType;
  apparent_temp_ref: number;
  warmth_sum_ref: number;
  note: string | null;
  created_at: string;
}

const NEUTRAL_COLORS = new Set<GarmentColor>(['黑', '白', '灰', '藏青', '卡其', '蓝']);
const DARK_STAIN_RESISTANT_SHOES = new Set<GarmentColor>(['黑', '藏青', '棕', '灰', '军绿']);
const STYLE_LABELS: Record<GarmentStyle, string> = {
  commute: '通勤',
  casual: '休闲',
  sport: '运动',
};

const TEMP_OFFSET_MIN = -5;
const TEMP_OFFSET_MAX = 5;
const WARMTH_SHORTAGE_THRESHOLD = 2.5;
const MAX_RECOMMENDATIONS = 3;
const MAX_CANDIDATES_PER_CATEGORY = 12;

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function clampTempOffset(value: number): number {
  return round1(Math.max(TEMP_OFFSET_MIN, Math.min(TEMP_OFFSET_MAX, value)));
}

export function isValidFeedbackType(value: string): value is OutfitFeedbackType {
  return (OUTFIT_FEEDBACK_TYPES as readonly string[]).includes(value);
}

/** 第一步：按 docs/方案.md 第 5 节，将有效通勤体感温度映射为目标保暖范围 */
export function resolveTargetWarmth(effectiveTemp: number): TargetWarmthSpec {
  if (effectiveTemp >= 24) {
    return {
      needs_outer: false,
      upper_min: 1,
      upper_max: 1,
      upper_center: 1,
      bottom_min: 1,
      bottom_max: 2,
      label: '无需外套，内搭 1 级，下装 1-2 级',
    };
  }
  if (effectiveTemp >= 18) {
    return {
      needs_outer: true,
      upper_min: 3,
      upper_max: 4,
      upper_center: 3.5,
      bottom_min: 1,
      bottom_max: 3,
      label: '外套+内搭总保暖 3-4 级',
    };
  }
  if (effectiveTemp >= 12) {
    return {
      needs_outer: true,
      upper_min: 5,
      upper_max: 6,
      upper_center: 5.5,
      bottom_min: 2,
      bottom_max: 4,
      label: '外套+内搭总保暖 5-6 级',
    };
  }
  if (effectiveTemp >= 6) {
    return {
      needs_outer: true,
      upper_min: 7,
      upper_max: 8,
      upper_center: 7.5,
      bottom_min: 3,
      bottom_max: 4,
      label: '外套+内搭总保暖 7-8 级',
    };
  }
  return {
    needs_outer: true,
    upper_min: 8,
    upper_max: 10,
    upper_center: 9,
    bottom_min: 4,
    bottom_max: 5,
    label: '外套+内搭总保暖 8-10 级',
  };
}

/** 计算环境标签：风大且冷 / 易下雨 / 温差大 */
export function resolveEnvTags(weather: TomorrowWeatherResponse, effectiveTemp: number): EnvTag[] {
  const tags: EnvTag[] = [];
  if (weather.max_wind_speed >= 20 && effectiveTemp <= 16) {
    tags.push('风大且冷');
  }
  if (weather.max_precip_prob >= 40) {
    tags.push('易下雨');
  }
  if (weather.temp_diff >= 8) {
    tags.push('温差大');
  }
  return tags;
}

function buildMissingCategoryNotice(
  category: GarmentCategory,
  target: TargetWarmthSpec,
  envTags: EnvTag[],
): MissingItemNotice {
  const isWindyCold = envTags.includes('风大且冷');
  const isRainy = envTags.includes('易下雨');
  const funcPrefix = [isWindyCold ? '防风' : '', isRainy ? '防水' : ''].filter(Boolean).join('');

  if (category === 'outer') {
    let warmthHint = '2-3 级外套';
    if (target.upper_min >= 8) warmthHint = `4-5 级${funcPrefix}厚外套`;
    else if (target.upper_min >= 7) warmthHint = `3-4 级${funcPrefix}中厚外套`;
    else if (target.upper_min >= 5) warmthHint = `2-3 级${funcPrefix}外套`;
    else warmthHint = `1-2 级${funcPrefix}薄外套`;

    return {
      category: 'outer',
      title: `缺保暖 ${warmthHint}`,
      detail: `明天目标上装保暖 ${target.upper_min}-${target.upper_max} 级，衣柜里还没有可用的外套。`,
    };
  }

  if (category === 'top') {
    let warmthHint = '2-3 级内搭';
    if (!target.needs_outer) warmthHint = '1 级透气薄内搭';
    else if (target.upper_min >= 8) warmthHint = '3-4 级厚内搭（卫衣/毛衣）';
    else if (target.upper_min >= 7) warmthHint = '2-3 级中厚内搭';
    else if (target.upper_min >= 5) warmthHint = '2-3 级长袖内搭';
    else warmthHint = '1-2 级轻薄内搭';

    return {
      category: 'top',
      title: `缺保暖 ${warmthHint}`,
      detail: '衣柜里还没有可用的内搭，无法配成完整穿搭。',
    };
  }

  if (category === 'bottom') {
    const warmthHint =
      target.bottom_min === target.bottom_max
        ? `${target.bottom_min} 级`
        : `${target.bottom_min}-${target.bottom_max} 级`;
    return {
      category: 'bottom',
      title: `缺保暖 ${warmthHint}下装`,
      detail: '衣柜里还没有可用的裤子/下装，无法配成完整穿搭。',
    };
  }

  return {
    category: 'shoes',
    title: isRainy ? '缺防水或深色耐脏鞋' : '缺日常通勤鞋',
    detail: isRainy
      ? '明天降雨概率较高，衣柜里还没有可用的鞋，建议优先录入耐雨耐脏款式。'
      : '衣柜里还没有可用的鞋，无法配成完整穿搭。',
  };
}

function buildWarmthDeficitNotices(
  outers: GarmentRecord[],
  tops: GarmentRecord[],
  target: TargetWarmthSpec,
  envTags: EnvTag[],
): MissingItemNotice[] {
  const maxOuter = outers.length > 0 ? Math.max(...outers.map((g) => g.warmth_level)) : 0;
  const maxTop = tops.length > 0 ? Math.max(...tops.map((g) => g.warmth_level)) : 0;
  const maxUpper = target.needs_outer ? maxOuter + maxTop : maxTop;
  const isWindyCold = envTags.includes('风大且冷');
  const isRainy = envTags.includes('易下雨');
  const funcPrefix = [isWindyCold ? '防风' : '', isRainy ? '防水' : ''].filter(Boolean).join('');

  const notices: MissingItemNotice[] = [];

  if (target.needs_outer) {
    const desiredOuterMin = target.upper_min >= 8 ? 4 : target.upper_min >= 7 ? 4 : 3;
    const desiredOuterMax = target.upper_min >= 7 ? 5 : 4;
    const desiredTopMin = target.upper_min >= 8 ? 3 : 2;
    const desiredTopMax = target.upper_min >= 7 ? 4 : 3;

    if (maxOuter < desiredOuterMin) {
      notices.push({
        category: 'outer',
        title: `缺保暖 ${desiredOuterMin}-${desiredOuterMax} 级${funcPrefix}厚外套`,
        detail: `现有最暖上装组合仅 ${maxUpper} 级（最暖外套 ${maxOuter} 级 + 最暖内搭 ${maxTop} 级），低于明天目标（${target.upper_min}-${target.upper_max} 级）超过 2.5 级，不硬凑推荐。`,
      });
    }
    if (maxTop < desiredTopMin) {
      notices.push({
        category: 'top',
        title: `缺保暖 ${desiredTopMin}-${desiredTopMax} 级厚内搭`,
        detail: `现有最暖内搭仅 ${maxTop} 级，搭配最暖外套也只有 ${maxUpper} 级，难以应对明天低温。`,
      });
    }
    if (notices.length === 0) {
      notices.push({
        category: 'outer',
        title: `缺保暖 ${desiredOuterMin}-${desiredOuterMax} 级${funcPrefix}厚外套`,
        detail: `现有最暖组合为 ${maxUpper} 级，明显低于明天目标（${target.upper_min}-${target.upper_max} 级），建议补录更保暖的外套或厚内搭。`,
      });
    }
  }

  return notices;
}

function scoreWarmth(
  outer: GarmentRecord | null,
  top: GarmentRecord,
  bottom: GarmentRecord,
  target: TargetWarmthSpec,
  effectiveTemp: number,
  isBigDiff: boolean,
): { score: number; upperWarmth: number; upperDev: number } {
  const upperWarmth = (outer?.warmth_level ?? 0) + top.warmth_level;
  let upperDev = 0;
  if (upperWarmth < target.upper_min) {
    upperDev = target.upper_min - upperWarmth;
  } else if (upperWarmth > target.upper_max) {
    upperDev = upperWarmth - target.upper_max;
  }

  // 上装保暖核心 35 分，每偏 1 级扣 12 分
  let upperScore = Math.max(0, 35 - upperDev * 12);
  // 极冷天气（≤ 0°C）同样在 8-10 级内时，9-10 级微幅优先于 8 级
  if (upperDev === 0 && effectiveTemp <= 0 && target.upper_min === 8 && upperWarmth === 8) {
    upperScore -= 1;
  }

  // 下装保暖 6 分
  let bottomDev = 0;
  if (bottom.warmth_level < target.bottom_min) {
    bottomDev = target.bottom_min - bottom.warmth_level;
  } else if (bottom.warmth_level > target.bottom_max) {
    bottomDev = bottom.warmth_level - target.bottom_max;
  }
  const bottomScore = bottomDev === 0 ? 6 : bottomDev === 1 ? 3 : 0;

  // 大温差穿脱便利性 4 分（温差不大时默认给满 4 分）
  let layeringScore = 4;
  if (isBigDiff) {
    if (outer && top.warmth_level >= 1 && top.warmth_level <= 3 && outer.warmth_level >= 2) {
      layeringScore = 4;
    } else if (outer && top.warmth_level <= 4) {
      layeringScore = 2;
    } else {
      layeringScore = 1;
    }
  }

  return {
    score: Math.min(45, upperScore + bottomScore + layeringScore),
    upperWarmth,
    upperDev,
  };
}

function scoreWind(
  outer: GarmentRecord | null,
  weather: TomorrowWeatherResponse,
  isWindyCold: boolean,
): number {
  if (isWindyCold) {
    if (outer?.is_windproof) return 15;
    if (outer && (outer.thickness === 'thick' || outer.warmth_level >= 4)) return 7;
    return 3;
  }
  if (weather.max_wind_speed >= 20) {
    return outer?.is_windproof ? 15 : 11;
  }
  return 15;
}

function scoreRain(
  outer: GarmentRecord | null,
  shoes: GarmentRecord,
  isRainy: boolean,
): { score: number; rainTip: string | null } {
  if (!isRainy) {
    return { score: 15, rainTip: null };
  }

  const outerScore = outer?.is_waterproof ? 8 : 0;
  let shoesScore = 0;
  if (shoes.is_waterproof) {
    shoesScore = 7;
  } else if (DARK_STAIN_RESISTANT_SHOES.has(shoes.color)) {
    shoesScore = 6;
  }

  const tips: string[] = [];
  if (!outer?.is_waterproof) {
    tips.push('记得带伞');
  }
  if (!shoes.is_waterproof && !DARK_STAIN_RESISTANT_SHOES.has(shoes.color)) {
    tips.push('鞋面较浅且不防水，注意护鞋');
  } else if (!shoes.is_waterproof) {
    tips.push('尽量避开积水护鞋');
  }

  return {
    score: outerScore + shoesScore,
    rainTip: tips.length > 0 ? `明日易下雨，${tips.join('，')}。` : null,
  };
}

function scoreStyle(items: GarmentRecord[]): number {
  const styles = new Set<GarmentStyle>(items.map((g) => g.style));
  if (styles.size <= 1) return 15;
  if (styles.has('commute') && styles.has('sport')) return 4;
  return 11;
}

function scoreColor(items: GarmentRecord[]): number {
  const colors = items.map((g) => g.color);
  const nonNeutrals = new Set<GarmentColor>(colors.filter((c) => !NEUTRAL_COLORS.has(c)));

  const hasRedGreenClash = nonNeutrals.has('红') && nonNeutrals.has('军绿');
  const hasRedOtherClash = nonNeutrals.has('红') && nonNeutrals.has('其他');

  if (hasRedGreenClash || hasRedOtherClash || nonNeutrals.size >= 3) {
    return 4;
  }
  if (nonNeutrals.size === 2) {
    return 7;
  }
  // 全身 0 或 1 种亮色/强调色且不撞色
  if (nonNeutrals.size === 1) {
    const uniqueAll = new Set(colors);
    if (uniqueAll.size === 1 && items.length >= 3) {
      return 7;
    }
    return 10;
  }
  return 10;
}

function pickBestAccessory(
  accessories: GarmentRecord[],
  coreItems: GarmentRecord[],
  effectiveTemp: number,
  isWindyCold: boolean,
): GarmentRecord | null {
  if (accessories.length === 0) return null;

  // 24°C 以上不配厚重冬季配饰（保暖 ≥ 3 的围巾/毛线帽等）
  const eligible =
    effectiveTemp >= 24 ? accessories.filter((a) => a.warmth_level <= 2) : accessories;
  if (eligible.length === 0) return null;

  const coreStyles = new Set(coreItems.map((g) => g.style));
  let best: GarmentRecord | null = null;
  let bestScore = -1;

  for (const acc of eligible) {
    let s = 0;
    if (effectiveTemp <= 11 || isWindyCold) {
      s += acc.warmth_level * 3;
      if (acc.is_windproof) s += 4;
    } else {
      s += 6 - acc.warmth_level;
    }
    if (coreStyles.has(acc.style)) s += 4;
    if (NEUTRAL_COLORS.has(acc.color)) s += 3;
    if (s > bestScore) {
      bestScore = s;
      best = acc;
    }
  }
  return best;
}

function buildRecommendationReason(params: {
  weather: TomorrowWeatherResponse;
  effectiveTemp: number;
  tempOffset: number;
  target: TargetWarmthSpec;
  envTags: EnvTag[];
  outer: GarmentRecord | null;
  top: GarmentRecord;
  bottom: GarmentRecord;
  shoes: GarmentRecord;
  accessory: GarmentRecord | null;
  upperWarmth: number;
  breakdown: ScoreBreakdown;
}): string {
  const {
    weather,
    effectiveTemp,
    tempOffset,
    target,
    envTags,
    outer,
    top,
    shoes,
    accessory,
    upperWarmth,
    breakdown,
  } = params;

  const morningIsColder = weather.morning_apparent_temp <= weather.evening_apparent_temp;
  const colderLabel = morningIsColder
    ? `明早${weather.morning_commute.hour}:00体感${weather.morning_apparent_temp}°C`
    : `明晚${weather.evening_commute.hour}:00体感${weather.evening_apparent_temp}°C`;
  const offsetNote =
    tempOffset !== 0 ? `（按你体感校准后按${effectiveTemp}°C算）` : '';

  const parts: string[] = [];

  if (!target.needs_outer) {
    parts.push(`${colderLabel}${offsetNote}，天较热无需外套，单穿${top.name}（保暖${top.warmth_level}级）更清爽`);
  } else if (upperWarmth >= target.upper_min && upperWarmth <= target.upper_max) {
    parts.push(`${colderLabel}${offsetNote}，这套外套+内搭保暖${upperWarmth}级正合适`);
  } else if (upperWarmth < target.upper_min) {
    parts.push(
      `${colderLabel}${offsetNote}，这套外套+内搭保暖${upperWarmth}级（目标${target.upper_min}-${target.upper_max}级，略偏凉可加件薄打底）`,
    );
  } else {
    parts.push(
      `${colderLabel}${offsetNote}，这套外套+内搭保暖${upperWarmth}级（略偏暖，怕热时可敞穿外套）`,
    );
  }

  if (envTags.includes('风大且冷')) {
    if (outer?.is_windproof) {
      parts.push(`风大，这件${outer.name}防风挡寒`);
    } else {
      parts.push(`风力较大（${weather.max_wind_level_label.split(' ')[0]}），出门注意挡风`);
    }
  }

  if (envTags.includes('易下雨')) {
    if (outer?.is_waterproof && shoes.is_waterproof) {
      parts.push(`降雨概率${weather.max_precip_prob}%，外套和鞋均防水`);
    } else if (outer?.is_waterproof) {
      parts.push(`降雨概率${weather.max_precip_prob}%，外套防水，注意护鞋`);
    } else if (shoes.is_waterproof) {
      parts.push(`降雨概率${weather.max_precip_prob}%，鞋子防水，出门记得带伞`);
    } else if (DARK_STAIN_RESISTANT_SHOES.has(shoes.color)) {
      parts.push(`降雨概率${weather.max_precip_prob}%，${shoes.name}较耐脏，出门记得带伞`);
    } else {
      parts.push(`降雨概率${weather.max_precip_prob}%，建议带伞并注意护鞋`);
    }
  }

  if (envTags.includes('温差大') && outer) {
    parts.push(`早晚温差${weather.temp_diff}°C，外套方便随时穿脱`);
  }

  if (breakdown.style === 15) {
    parts.push(`整体${STYLE_LABELS[top.style]}风格统一`);
  } else if (breakdown.style === 4) {
    parts.push('通勤与运动混搭，按需微调');
  }

  if (breakdown.color === 10 && parts.length < 3) {
    parts.push('配色百搭耐看');
  }

  if (accessory) {
    parts.push(`可搭${accessory.name}加分`);
  }

  return `${parts.join('；')}。`;
}

function prefilterGarments(
  items: GarmentRecord[],
  preferredWarmth: number,
  preferWindproof: boolean,
  preferWaterproof: boolean,
): GarmentRecord[] {
  if (items.length <= MAX_CANDIDATES_PER_CATEGORY) return items;
  return items
    .slice()
    .sort((a, b) => {
      const scoreItem = (g: GarmentRecord) => {
        let s = -Math.abs(g.warmth_level - preferredWarmth) * 3;
        if (preferWindproof && g.is_windproof) s += 2;
        if (preferWaterproof && g.is_waterproof) s += 2;
        return s;
      };
      return scoreItem(b) - scoreItem(a);
    })
    .slice(0, MAX_CANDIDATES_PER_CATEGORY);
}

export interface EvaluatedOutfitsResult {
  effective_temp: number;
  temp_offset: number;
  target_warmth: TargetWarmthSpec;
  env_tags: EnvTag[];
  is_blocked: boolean;
  wardrobe_empty: boolean;
  missing_items: MissingItemNotice[];
  wardrobe_hint: string | null;
  rain_reminder: string | null;
  candidates: CandidateOutfit[];
}

/** 纯规则引擎评估函数（不依赖数据库写操作，方便直接验证与复用） */
export function evaluateOutfits(
  weather: TomorrowWeatherResponse,
  settings: Pick<UserSettings, 'temp_offset'>,
  garments: GarmentRecord[],
): EvaluatedOutfitsResult {
  const activeGarments = garments.filter((g) => g.is_active);
  const tempOffset = round1(settings.temp_offset ?? 0);
  const baseCommuteTemp = Math.min(weather.morning_apparent_temp, weather.evening_apparent_temp);
  const effectiveTemp = round1(baseCommuteTemp + tempOffset);
  const target = resolveTargetWarmth(effectiveTemp);
  const envTags = resolveEnvTags(weather, effectiveTemp);

  const byCategory: Record<GarmentCategory, GarmentRecord[]> = {
    outer: [],
    top: [],
    bottom: [],
    shoes: [],
    accessory: [],
  };
  for (const g of activeGarments) {
    byCategory[g.category].push(g);
  }

  const wardrobeEmpty = activeGarments.length === 0;
  const requiredCategories: GarmentCategory[] = target.needs_outer
    ? ['outer', 'top', 'bottom', 'shoes']
    : ['top', 'bottom', 'shoes'];

  // 第二步：缺品检测（必需品类为空）
  const missingItems: MissingItemNotice[] = [];
  for (const cat of requiredCategories) {
    if (byCategory[cat].length === 0) {
      missingItems.push(buildMissingCategoryNotice(cat, target, envTags));
    }
  }

  if (missingItems.length > 0) {
    return {
      effective_temp: effectiveTemp,
      temp_offset: tempOffset,
      target_warmth: target,
      env_tags: envTags,
      is_blocked: true,
      wardrobe_empty: wardrobeEmpty,
      missing_items: missingItems,
      wardrobe_hint: null,
      rain_reminder: null,
      candidates: [],
    };
  }

  // 第二步：缺品检测（最暖组合仍比目标低超过 2.5 分，不硬凑）
  const maxOuterWarmth = target.needs_outer
    ? Math.max(...byCategory.outer.map((g) => g.warmth_level))
    : 0;
  const maxTopWarmth = Math.max(...byCategory.top.map((g) => g.warmth_level));
  const maxUpperWarmth = maxOuterWarmth + maxTopWarmth;

  if (target.upper_center - maxUpperWarmth > WARMTH_SHORTAGE_THRESHOLD) {
    return {
      effective_temp: effectiveTemp,
      temp_offset: tempOffset,
      target_warmth: target,
      env_tags: envTags,
      is_blocked: true,
      wardrobe_empty: false,
      missing_items: buildWarmthDeficitNotices(byCategory.outer, byCategory.top, target, envTags),
      wardrobe_hint: null,
      rain_reminder: null,
      candidates: [],
    };
  }

  // 第三步：100 分制加权打分
  const isWindyCold = envTags.includes('风大且冷');
  const isRainy = envTags.includes('易下雨');
  const isBigDiff = envTags.includes('温差大');

  const outersPool: Array<GarmentRecord | null> = target.needs_outer
    ? prefilterGarments(
        byCategory.outer,
        Math.min(5, Math.max(1, Math.round(target.upper_center * 0.55))),
        isWindyCold,
        isRainy,
      )
    : [null];
  const topsPool = prefilterGarments(
    byCategory.top,
    Math.min(5, Math.max(1, Math.round(target.upper_center * 0.45))),
    false,
    false,
  );
  const bottomsPool = prefilterGarments(
    byCategory.bottom,
    Math.round((target.bottom_min + target.bottom_max) / 2),
    false,
    false,
  );
  const shoesPool = prefilterGarments(byCategory.shoes, 2, false, isRainy);

  const scored: CandidateOutfit[] = [];

  for (const outer of outersPool) {
    for (const top of topsPool) {
      for (const bottom of bottomsPool) {
        for (const shoes of shoesPool) {
          const coreItems = outer ? [outer, top, bottom, shoes] : [top, bottom, shoes];
          const warmthRes = scoreWarmth(outer, top, bottom, target, effectiveTemp, isBigDiff);
          const windPts = scoreWind(outer, weather, isWindyCold);
          const rainRes = scoreRain(outer, shoes, isRainy);
          const stylePts = scoreStyle(coreItems);
          const colorPts = scoreColor(coreItems);

          const totalScore = Math.round(
            warmthRes.score + windPts + rainRes.score + stylePts + colorPts,
          );
          const breakdown: ScoreBreakdown = {
            warmth: warmthRes.score,
            wind: windPts,
            rain: rainRes.score,
            style: stylePts,
            color: colorPts,
          };

          const accessory = pickBestAccessory(
            byCategory.accessory,
            coreItems,
            effectiveTemp,
            isWindyCold,
          );

          const reason = buildRecommendationReason({
            weather,
            effectiveTemp,
            tempOffset,
            target,
            envTags,
            outer,
            top,
            bottom,
            shoes,
            accessory,
            upperWarmth: warmthRes.upperWarmth,
            breakdown,
          });

          scored.push({
            outer,
            top,
            bottom,
            shoes,
            accessory,
            upperWarmth: warmthRes.upperWarmth,
            score: totalScore,
            breakdown,
            reason,
            rainTip: rainRes.rainTip,
          });
        }
      }
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.breakdown.warmth !== a.breakdown.warmth) return b.breakdown.warmth - a.breakdown.warmth;
    if (b.breakdown.wind + b.breakdown.rain !== a.breakdown.wind + a.breakdown.rain) {
      return b.breakdown.wind + b.breakdown.rain - (a.breakdown.wind + a.breakdown.rain);
    }
    if (b.breakdown.style !== a.breakdown.style) return b.breakdown.style - a.breakdown.style;
    const keyA = `${a.outer?.id ?? ''}|${a.top.id}|${a.bottom.id}|${a.shoes.id}`;
    const keyB = `${b.outer?.id ?? ''}|${b.top.id}|${b.bottom.id}|${b.shoes.id}`;
    return keyA.localeCompare(keyB);
  });

  // 多样化去重：第 2、3 套强制更换核心单品（外套或内搭不同；夏季无外套时内搭不同）
  const picked: CandidateOutfit[] = [];
  for (const cand of scored) {
    if (picked.length >= MAX_RECOMMENDATIONS) break;
    const isDistinctCore = picked.every((existing) => {
      if (target.needs_outer) {
        return existing.outer?.id !== cand.outer?.id || existing.top.id !== cand.top.id;
      }
      return existing.top.id !== cand.top.id;
    });
    if (isDistinctCore) {
      picked.push(cand);
    }
  }

  // 衣柜较少提示（只有 1 套组合时给出友好说明）
  let wardrobeHint: string | null = null;
  if (picked.length === 1) {
    if (target.needs_outer) {
      wardrobeHint = `当前衣柜共有 ${byCategory.outer.length} 件${CATEGORY_LABELS.outer}、${byCategory.top.length} 件${CATEGORY_LABELS.top}，只能配出 1 套核心不重复的方案；多录 1-2 件外套或内搭即可获得 2-3 套多样推荐。`;
    } else {
      wardrobeHint = `当前衣柜只有 ${byCategory.top.length} 件${CATEGORY_LABELS.top}，只能配出 1 套方案；多录 1-2 件内搭即可获得 2-3 套多样推荐。`;
    }
  }

  // 保暖够但缺防雨单品：正常推荐并额外提示带伞/注意护鞋
  let rainReminder: string | null = null;
  if (isRainy) {
    const hasWaterproofOuter = target.needs_outer
      ? byCategory.outer.some((g) => g.is_waterproof)
      : false;
    const hasRainFriendlyShoes = byCategory.shoes.some(
      (g) => g.is_waterproof || DARK_STAIN_RESISTANT_SHOES.has(g.color),
    );
    if (!hasWaterproofOuter && !hasRainFriendlyShoes) {
      rainReminder = `明天降雨概率 ${weather.max_precip_prob}%，衣柜暂无防水外套和耐雨鞋，出门记得带伞并注意护鞋。`;
    } else if (!hasWaterproofOuter) {
      rainReminder = `明天降雨概率 ${weather.max_precip_prob}%，衣柜暂无防水外套，出门记得带伞。`;
    } else if (!hasRainFriendlyShoes) {
      rainReminder = `明天降雨概率 ${weather.max_precip_prob}%，衣柜暂无防水或深色耐脏鞋，出门注意护鞋。`;
    }
  }

  return {
    effective_temp: effectiveTemp,
    temp_offset: tempOffset,
    target_warmth: target,
    env_tags: envTags,
    is_blocked: false,
    wardrobe_empty: false,
    missing_items: [],
    wardrobe_hint: wardrobeHint,
    rain_reminder: rainReminder,
    candidates: picked,
  };
}

function comboKey(
  outerId: string | null,
  topId: string,
  bottomId: string,
  shoesId: string,
): string {
  return `${outerId ?? ''}|${topId}|${bottomId}|${shoesId}`;
}

function buildWeatherSummary(
  weather: TomorrowWeatherResponse,
  settings: UserSettings,
): WeatherSummaryForOutfit {
  return {
    city_name: weather.city_name,
    target_date: weather.target_date,
    weekday_label: weather.weekday_label,
    weather_text: weather.weather_text,
    temp_max: weather.temp_max,
    temp_min: weather.temp_min,
    temp_diff: weather.temp_diff,
    morning_hour: settings.commute_morning_hour,
    evening_hour: settings.commute_evening_hour,
    morning_apparent_temp: weather.morning_apparent_temp,
    evening_apparent_temp: weather.evening_apparent_temp,
    max_wind_speed: weather.max_wind_speed,
    max_wind_level_label: weather.max_wind_level_label,
    max_precip_prob: weather.max_precip_prob,
    fetched_at: weather.fetched_at,
  };
}

/** 获取明日穿搭推荐并落库 outfit_records（按 日期+衣柜版本+设置版本+天气快照 内存缓存，变更自动失效） */
export async function getTomorrowOutfits(forceRefresh = false): Promise<TomorrowOutfitsResponse> {
  const settings = getUserSettings();
  const weather = await getTomorrowWeather(forceRefresh);

  // 每天顺带清理一次 30 天前的历史推荐/反馈记录（不删最近记录）
  if (lastCleanupDate !== weather.target_date) {
    lastCleanupDate = weather.target_date;
    try {
      cleanupOldOutfitData(30);
    } catch {
      // 清理失败不影响主流程
    }
  }

  const versions = getCacheVersions();
  const cacheKey = `${weather.target_date}|city:${weather.city_name}|wf:${weather.fetched_at}|w:${versions.wardrobeVersion}|s:${versions.settingsVersion}|sel:${versions.outfitSelectionVersion}`;

  if (!forceRefresh) {
    const cached = outfitResultCache.get(cacheKey);
    if (cached) {
      return cached;
    }
  }

  const garments = listGarments();

  const evaluated = evaluateOutfits(weather, settings, garments);
  const weatherSummary = buildWeatherSummary(weather, settings);
  const weatherSnapshotJson = JSON.stringify({
    ...weatherSummary,
    effective_temp: evaluated.effective_temp,
    temp_offset: evaluated.temp_offset,
    env_tags: evaluated.env_tags,
  });

  const db = getDb();
  const existingRows = db
    .prepare(
      `SELECT id, target_date, weather_snapshot_json, outer_id, top_id, bottom_id,
              shoes_id, accessory_id, score, reason, is_selected, created_at
       FROM outfit_records
       WHERE target_date = ?
       ORDER BY is_selected DESC, created_at ASC`,
    )
    .all(weather.target_date) as unknown as OutfitRecordRow[];

  const existingFeedbacks = db
    .prepare(
      `SELECT id, outfit_record_id, target_date, feedback_type,
              apparent_temp_ref, warmth_sum_ref, note, created_at
       FROM outfit_feedbacks
       WHERE target_date = ?
       ORDER BY created_at DESC`,
    )
    .all(weather.target_date) as unknown as OutfitFeedbackRow[];

  const feedbackByRecordId = new Map<string, OutfitFeedbackSummary>();
  for (const fb of existingFeedbacks) {
    if (!feedbackByRecordId.has(fb.outfit_record_id)) {
      feedbackByRecordId.set(fb.outfit_record_id, {
        id: fb.id,
        feedback_type: fb.feedback_type,
        note: fb.note ?? null,
        created_at: fb.created_at,
      });
    }
  }

  // 若缺品阻断：清理同日未采纳且无反馈的旧记录，直接返回缺品提示
  if (evaluated.is_blocked) {
    for (const row of existingRows) {
      if (row.is_selected === 0 && !feedbackByRecordId.has(row.id)) {
        db.prepare(`DELETE FROM outfit_records WHERE id = ?`).run(row.id);
      }
    }
    const blockedResponse: TomorrowOutfitsResponse = {
      target_date: weather.target_date,
      effective_temp: evaluated.effective_temp,
      temp_offset: evaluated.temp_offset,
      target_warmth: evaluated.target_warmth,
      env_tags: evaluated.env_tags,
      weather_summary: weatherSummary,
      is_blocked: true,
      wardrobe_empty: evaluated.wardrobe_empty,
      missing_items: evaluated.missing_items,
      wardrobe_hint: null,
      rain_reminder: null,
      outfits: [],
    };
    setOutfitCache(cacheKey, blockedResponse);
    return blockedResponse;
  }

  // 已有记录按单品组合索引，优先复用已采纳或有反馈的记录
  const existingByCombo = new Map<string, OutfitRecordRow>();
  for (const row of existingRows) {
    const key = comboKey(row.outer_id, row.top_id, row.bottom_id, row.shoes_id);
    if (!existingByCombo.has(key)) {
      existingByCombo.set(key, row);
    }
  }

  const keptIds = new Set<string>();
  const now = new Date().toISOString();
  const outfits: OutfitRecommendationItem[] = [];

  for (const cand of evaluated.candidates) {
    const key = comboKey(cand.outer?.id ?? null, cand.top.id, cand.bottom.id, cand.shoes.id);
    const matched = existingByCombo.get(key);

    if (matched) {
      db.prepare(
        `UPDATE outfit_records
         SET weather_snapshot_json = ?, accessory_id = ?, score = ?, reason = ?
         WHERE id = ?`,
      ).run(
        weatherSnapshotJson,
        cand.accessory?.id ?? null,
        cand.score,
        cand.reason,
        matched.id,
      );
      keptIds.add(matched.id);
      outfits.push({
        id: matched.id,
        target_date: weather.target_date,
        score: cand.score,
        score_breakdown: cand.breakdown,
        upper_warmth: cand.upperWarmth,
        reason: cand.reason,
        rain_tip: cand.rainTip,
        is_selected: matched.is_selected === 1,
        feedback: feedbackByRecordId.get(matched.id) ?? null,
        items: {
          outer: cand.outer,
          top: cand.top,
          bottom: cand.bottom,
          shoes: cand.shoes,
          accessory: cand.accessory,
        },
      });
    } else {
      const id = crypto.randomUUID();
      db.prepare(
        `INSERT INTO outfit_records (
          id, target_date, weather_snapshot_json,
          outer_id, top_id, bottom_id, shoes_id, accessory_id,
          score, reason, is_selected, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
      ).run(
        id,
        weather.target_date,
        weatherSnapshotJson,
        cand.outer?.id ?? null,
        cand.top.id,
        cand.bottom.id,
        cand.shoes.id,
        cand.accessory?.id ?? null,
        cand.score,
        cand.reason,
        now,
      );
      keptIds.add(id);
      outfits.push({
        id,
        target_date: weather.target_date,
        score: cand.score,
        score_breakdown: cand.breakdown,
        upper_warmth: cand.upperWarmth,
        reason: cand.reason,
        rain_tip: cand.rainTip,
        is_selected: false,
        feedback: null,
        items: {
          outer: cand.outer,
          top: cand.top,
          bottom: cand.bottom,
          shoes: cand.shoes,
          accessory: cand.accessory,
        },
      });
    }
  }

  // 清理同日不再在推荐列表中的「未采纳且无反馈」旧记录，防止重复请求无限堆表
  for (const row of existingRows) {
    if (!keptIds.has(row.id) && row.is_selected === 0 && !feedbackByRecordId.has(row.id)) {
      db.prepare(`DELETE FROM outfit_records WHERE id = ?`).run(row.id);
    }
  }

  const response: TomorrowOutfitsResponse = {
    target_date: weather.target_date,
    effective_temp: evaluated.effective_temp,
    temp_offset: evaluated.temp_offset,
    target_warmth: evaluated.target_warmth,
    env_tags: evaluated.env_tags,
    weather_summary: weatherSummary,
    is_blocked: false,
    wardrobe_empty: false,
    missing_items: [],
    wardrobe_hint: evaluated.wardrobe_hint,
    rain_reminder: evaluated.rain_reminder,
    outfits,
  };
  setOutfitCache(cacheKey, response);
  return response;
}

/** 采纳某套穿搭推荐（is_selected=1，同日其他套置 0） */
export function selectOutfitRecord(id: string): SelectOutfitResult {
  const db = getDb();
  const record = db
    .prepare(`SELECT id, target_date FROM outfit_records WHERE id = ?`)
    .get(id) as unknown as { id: string; target_date: string } | undefined;

  if (!record) {
    throw new OutfitServiceError('穿搭推荐记录不存在', 404);
  }

  db.exec('BEGIN');
  try {
    db.prepare(`UPDATE outfit_records SET is_selected = 0 WHERE target_date = ?`).run(
      record.target_date,
    );
    db.prepare(`UPDATE outfit_records SET is_selected = 1 WHERE id = ?`).run(record.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  bumpOutfitSelectionVersion();
  clearOutfitCache();

  return {
    id: record.id,
    target_date: record.target_date,
    is_selected: true,
  };
}

function offsetDeltaForFeedback(feedbackType: OutfitFeedbackType): number {
  if (feedbackType === 'too_cold') return -0.5;
  if (feedbackType === 'too_hot') return 0.5;
  return 0;
}

/** 提交穿搭反馈并校准 user_settings.temp_offset（同一套重复提交同类反馈不重复校准；改选反馈类型时按差值净校准） */
export function submitOutfitFeedback(
  outfitRecordId: string,
  feedbackType: OutfitFeedbackType,
  note?: string,
): SubmitFeedbackResult {
  const db = getDb();
  const record = db
    .prepare(
      `SELECT id, target_date, weather_snapshot_json, outer_id, top_id
       FROM outfit_records
       WHERE id = ?`,
    )
    .get(outfitRecordId) as unknown as
    | {
        id: string;
        target_date: string;
        weather_snapshot_json: string;
        outer_id: string | null;
        top_id: string;
      }
    | undefined;

  if (!record) {
    throw new OutfitServiceError('穿搭推荐记录不存在', 404);
  }

  // 解析天气快照参考体感温度
  let apparentTempRef = 0;
  try {
    const snap = JSON.parse(record.weather_snapshot_json) as {
      effective_temp?: number;
      morning_apparent_temp?: number;
      evening_apparent_temp?: number;
    };
    if (typeof snap.effective_temp === 'number' && Number.isFinite(snap.effective_temp)) {
      apparentTempRef = snap.effective_temp;
    } else if (
      typeof snap.morning_apparent_temp === 'number' &&
      typeof snap.evening_apparent_temp === 'number'
    ) {
      apparentTempRef = Math.min(snap.morning_apparent_temp, snap.evening_apparent_temp);
    }
  } catch {
    apparentTempRef = 0;
  }

  // 计算该套上装总保暖参考值
  const garmentWarmthRow = (garmentId: string | null): number => {
    if (!garmentId) return 0;
    const row = db
      .prepare(`SELECT warmth_level FROM garments WHERE id = ?`)
      .get(garmentId) as unknown as { warmth_level: number } | undefined;
    return row?.warmth_level ?? 0;
  };
  const warmthSumRef = garmentWarmthRow(record.outer_id) + garmentWarmthRow(record.top_id);

  const trimmedNote = note?.trim() ? note.trim().slice(0, 200) : null;
  const now = new Date().toISOString();

  const existing = db
    .prepare(
      `SELECT id, feedback_type, note, created_at
       FROM outfit_feedbacks
       WHERE outfit_record_id = ?
       ORDER BY created_at DESC
       LIMIT 1`,
    )
    .get(outfitRecordId) as unknown as
    | { id: string; feedback_type: OutfitFeedbackType; note: string | null; created_at: string }
    | undefined;

  const currentSettings = getUserSettings();
  const previousOffset = round1(currentSettings.temp_offset);

  // 同 outfit_record_id 已有同类反馈：只更新备注（若有），绝不重复加减 temp_offset
  if (existing && existing.feedback_type === feedbackType) {
    if (trimmedNote !== null && trimmedNote !== existing.note) {
      db.prepare(`UPDATE outfit_feedbacks SET note = ? WHERE id = ?`).run(trimmedNote, existing.id);
      bumpOutfitSelectionVersion();
      clearOutfitCache();
    }
    return {
      id: existing.id,
      outfit_record_id: record.id,
      target_date: record.target_date,
      feedback_type: feedbackType,
      temp_offset: previousOffset,
      previous_temp_offset: previousOffset,
      delta: 0,
      already_recorded: true,
      created_at: existing.created_at,
    };
  }

  const prevDelta = existing ? offsetDeltaForFeedback(existing.feedback_type) : 0;
  const nextDelta = offsetDeltaForFeedback(feedbackType);
  const netAdjustment = nextDelta - prevDelta;
  const nextOffset = clampTempOffset(previousOffset + netAdjustment);
  const actualDelta = round1(nextOffset - previousOffset);

  let feedbackId = existing?.id ?? crypto.randomUUID();

  db.exec('BEGIN');
  try {
    if (existing) {
      db.prepare(
        `UPDATE outfit_feedbacks
         SET feedback_type = ?, apparent_temp_ref = ?, warmth_sum_ref = ?, note = ?, created_at = ?
         WHERE id = ?`,
      ).run(feedbackType, apparentTempRef, warmthSumRef, trimmedNote, now, existing.id);
    } else {
      db.prepare(
        `INSERT INTO outfit_feedbacks (
          id, outfit_record_id, target_date, feedback_type,
          apparent_temp_ref, warmth_sum_ref, note, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        feedbackId,
        record.id,
        record.target_date,
        feedbackType,
        apparentTempRef,
        warmthSumRef,
        trimmedNote,
        now,
      );
    }

    if (nextOffset !== previousOffset) {
      db.prepare(`UPDATE user_settings SET temp_offset = ?, updated_at = ? WHERE id = 1`).run(
        nextOffset,
        now,
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  bumpOutfitSelectionVersion();
  if (nextOffset !== previousOffset) {
    bumpSettingsVersion();
  }
  clearOutfitCache();

  return {
    id: feedbackId,
    outfit_record_id: record.id,
    target_date: record.target_date,
    feedback_type: feedbackType,
    temp_offset: nextOffset,
    previous_temp_offset: previousOffset,
    delta: actualDelta,
    already_recorded: false,
    created_at: now,
  };
}
