import fs from 'node:fs';
import path from 'node:path';
import { PROJECT_ROOT } from '../db/database.js';
import {
  buildDefaultGarmentName,
  isValidCategory,
  isValidColor,
  isValidStyle,
  isValidThickness,
  type GarmentCategory,
  type GarmentColor,
  type GarmentStyle,
  type GarmentThickness,
} from './garments.js';

export const DEFAULT_AI_BASE_URL = 'https://open.bigmodel.cn/api/paas/v4';
export const DEFAULT_AI_MODEL = 'glm-4.6v-flash';
const AI_REQUEST_TIMEOUT_MS = 30_000;

export interface AiConfig {
  configured: boolean;
  baseUrl: string;
  model: string;
  apiKey: string;
}

export interface AiStatusResponse {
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

export type AiErrorCode =
  | 'AI_NOT_CONFIGURED'
  | 'AI_TIMEOUT'
  | 'AI_UPSTREAM_ERROR'
  | 'AI_PARSE_ERROR';

export class AiServiceError extends Error {
  readonly code: AiErrorCode;
  readonly status: 400 | 502 | 503 | 504;

  constructor(code: AiErrorCode, message: string, status: 400 | 502 | 503 | 504) {
    super(message);
    this.name = 'AiServiceError';
    this.code = code;
    this.status = status;
  }
}

const RECOGNITION_PROMPT = `你是衣物识别助手。请仔细观察图片中的主要衣物，只返回一个合法的 JSON 对象，不要输出任何额外文字、解释或 Markdown 代码块。

字段与枚举要求（必须严格遵守）：
- name：字符串，简短中文名称（如「藏青厚羽绒外套」「白色纯棉短袖T恤」「深蓝直筒牛仔裤」，不超过15字）
- category：字符串，只能取以下 5 个英文值之一：
  "outer"（外套：羽绒服/大衣/夹克/风衣/冲锋衣/西装外套/开衫等）
  "top"（内搭/上衣：T恤/衬衫/卫衣/毛衣/针织衫/打底衫等）
  "bottom"（下装：牛仔裤/休闲裤/西裤/运动裤/短裤/裙子等）
  "shoes"（鞋：运动鞋/皮鞋/靴子/帆布鞋等）
  "accessory"（配饰：围巾/帽子/手套/包/腰带等）
- sub_category：字符串，细分品类（如「羽绒服」「冲锋衣」「卫衣」「针织衫」「牛仔裤」「运动鞋」等，不超过15字）
- color：字符串，主色，只能取以下 10 个中文值之一："黑"、"白"、"灰"、"藏青"、"卡其"、"棕"、"军绿"、"蓝"、"红"、"其他"
- thickness：字符串，厚薄，只能取以下 3 个英文值之一："thin"（薄）、"medium"（中）、"thick"（厚）
- warmth_level：1 到 5 的整数，严格按以下锚点判断：
  1 = 夏薄T恤/薄衬衫/短裤/夏薄单鞋
  2 = 薄长袖/薄外套/薄针织/单层春秋裤
  3 = 卫衣/针织衫/毛衣/牛仔裤/常规运动鞋
  4 = 厚外套/轻羽绒/夹棉外套/加绒卫衣/加绒裤
  5 = 厚羽绒/厚大衣/厚棉服/雪地靴
- style：字符串，风格，只能取以下 3 个英文值之一："commute"（通勤）、"casual"（休闲）、"sport"（运动）
- is_windproof：布尔值（true 或 false），是否防风
- is_waterproof：布尔值（true 或 false），是否防水或耐雨

只返回 JSON 对象本身，示例：
{"name":"藏青厚羽绒外套","category":"outer","sub_category":"羽绒服","color":"藏青","thickness":"thick","warmth_level":5,"style":"commute","is_windproof":true,"is_waterproof":false}`;

/** 解析项目根目录 .env 文件（不依赖 dotenv，每次调用实时读取磁盘） */
export function parseEnvContent(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  const normalized = content.replace(/^\uFEFF/, '');
  const lines = normalized.split(/\r?\n/);

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const line = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;

    const key = line.slice(0, eqIdx).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    } else {
      // 行尾非引号内注释（如 KEY=value # comment）
      const commentIdx = value.indexOf(' #');
      if (commentIdx >= 0) {
        value = value.slice(0, commentIdx).trim();
      }
    }

    result[key] = value.trim();
  }

  return result;
}

/** 实时读取项目根目录 .env 获取 AI 配置（改 .env 后无需重启服务） */
export function loadAiConfig(): AiConfig {
  const envPath = path.join(PROJECT_ROOT, '.env');
  let fileEnv: Record<string, string> = {};

  if (fs.existsSync(envPath)) {
    try {
      const content = fs.readFileSync(envPath, 'utf8');
      fileEnv = parseEnvContent(content);
    } catch {
      fileEnv = {};
    }
  }

  const pick = (key: string): string => {
    if (Object.prototype.hasOwnProperty.call(fileEnv, key)) {
      return fileEnv[key] ?? '';
    }
    return (process.env[key] ?? '').trim();
  };

  const rawBaseUrl = pick('AI_BASE_URL') || DEFAULT_AI_BASE_URL;
  const baseUrl = rawBaseUrl.replace(/\/+$/, '');
  const model = pick('AI_MODEL') || DEFAULT_AI_MODEL;
  const apiKey = pick('AI_API_KEY');

  return {
    configured: apiKey.length > 0,
    baseUrl,
    model,
    apiKey,
  };
}

export function getAiStatus(): AiStatusResponse {
  const config = loadAiConfig();
  return {
    configured: config.configured,
    model: config.model,
  };
}

const CATEGORY_ALIASES: Record<string, GarmentCategory> = {
  外套: 'outer',
  上衣: 'top',
  内搭: 'top',
  下装: 'bottom',
  裤子: 'bottom',
  裤装: 'bottom',
  裙子: 'bottom',
  鞋: 'shoes',
  鞋子: 'shoes',
  鞋履: 'shoes',
  配饰: 'accessory',
  饰品: 'accessory',
};

const COLOR_ALIASES: Record<string, GarmentColor> = {
  黑色: '黑',
  纯黑: '黑',
  白色: '白',
  米白: '白',
  纯白: '白',
  灰色: '灰',
  浅灰: '灰',
  深灰: '灰',
  藏青色: '藏青',
  藏蓝: '藏青',
  深蓝: '藏青',
  海军蓝: '藏青',
  卡其色: '卡其',
  米色: '卡其',
  杏色: '卡其',
  驼色: '卡其',
  棕色: '棕',
  咖啡色: '棕',
  咖色: '棕',
  褐色: '棕',
  军绿色: '军绿',
  墨绿: '军绿',
  橄榄绿: '军绿',
  绿色: '军绿',
  蓝色: '蓝',
  浅蓝: '蓝',
  牛仔蓝: '蓝',
  天蓝: '蓝',
  红色: '红',
  酒红: '红',
  深红: '红',
  砖红: '红',
};

const THICKNESS_ALIASES: Record<string, GarmentThickness> = {
  薄: 'thin',
  薄款: 'thin',
  偏薄: 'thin',
  中: 'medium',
  中等: 'medium',
  适中: 'medium',
  常规: 'medium',
  厚: 'thick',
  厚款: 'thick',
  偏厚: 'thick',
  加厚: 'thick',
};

const STYLE_ALIASES: Record<string, GarmentStyle> = {
  通勤: 'commute',
  商务: 'commute',
  正式: 'commute',
  休闲: 'casual',
  日常: 'casual',
  街头: 'casual',
  运动: 'sport',
  户外: 'sport',
  机能: 'sport',
};

function normalizeCategory(raw: unknown): GarmentCategory {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    const lower = trimmed.toLowerCase();
    if (isValidCategory(lower)) return lower;
    if (CATEGORY_ALIASES[trimmed]) return CATEGORY_ALIASES[trimmed];
  }
  return 'top';
}

function normalizeColor(raw: unknown): GarmentColor {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (isValidColor(trimmed)) return trimmed;
    if (COLOR_ALIASES[trimmed]) return COLOR_ALIASES[trimmed];
    for (const key of ['藏青', '卡其', '军绿', '黑', '白', '灰', '棕', '蓝', '红'] as const) {
      if (trimmed.includes(key)) return key;
    }
  }
  return '其他';
}

function normalizeThickness(raw: unknown): GarmentThickness {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    const lower = trimmed.toLowerCase();
    if (isValidThickness(lower)) return lower;
    if (THICKNESS_ALIASES[trimmed]) return THICKNESS_ALIASES[trimmed];
  }
  return 'medium';
}

function normalizeWarmthLevel(raw: unknown, thickness: GarmentThickness): number {
  const num =
    typeof raw === 'number'
      ? raw
      : typeof raw === 'string' && raw.trim() !== ''
        ? Number(raw.trim())
        : Number.NaN;
  if (Number.isFinite(num)) {
    const rounded = Math.round(num);
    return Math.min(5, Math.max(1, rounded));
  }
  if (thickness === 'thin') return 2;
  if (thickness === 'thick') return 4;
  return 3;
}

function normalizeStyle(raw: unknown): GarmentStyle {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    const lower = trimmed.toLowerCase();
    if (isValidStyle(lower)) return lower;
    if (STYLE_ALIASES[trimmed]) return STYLE_ALIASES[trimmed];
  }
  return 'casual';
}

function normalizeBoolean(raw: unknown): boolean {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return raw === 1;
  if (typeof raw === 'string') {
    const v = raw.trim().toLowerCase();
    return v === 'true' || v === '1' || v === 'yes' || v === '是';
  }
  return false;
}

function extractMessageText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (
          part &&
          typeof part === 'object' &&
          'text' in part &&
          typeof (part as { text?: unknown }).text === 'string'
        ) {
          return (part as { text: string }).text;
        }
        return '';
      })
      .join('\n');
  }
  return '';
}

function parseModelJsonObject(rawText: string): Record<string, unknown> {
  // 去掉推理模型可能附带的 <think>...</think> 块
  const withoutThink = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  // 去掉 Markdown 代码块围栏
  const withoutFence = withoutThink
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const candidates = [withoutFence];
  const firstBrace = withoutFence.indexOf('{');
  const lastBrace = withoutFence.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(withoutFence.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // 尝试下一个候选串
    }
  }

  throw new AiServiceError(
    'AI_PARSE_ERROR',
    'AI 返回结果不是合法的 JSON，请改为手动点选',
    502,
  );
}

export function normalizeRecognitionPayload(
  rawObj: Record<string, unknown>,
  model: string,
): GarmentRecognitionResult {
  const category = normalizeCategory(rawObj.category);
  const color = normalizeColor(rawObj.color);
  const thickness = normalizeThickness(rawObj.thickness);
  const warmthLevel = normalizeWarmthLevel(rawObj.warmth_level, thickness);
  const style = normalizeStyle(rawObj.style);
  const isWindproof = normalizeBoolean(rawObj.is_windproof);
  const isWaterproof = normalizeBoolean(rawObj.is_waterproof);

  const subCategory =
    typeof rawObj.sub_category === 'string'
      ? rawObj.sub_category.trim().slice(0, 30)
      : '';

  const rawName = typeof rawObj.name === 'string' ? rawObj.name.trim() : '';
  const fallbackName = subCategory
    ? `${color}${subCategory}`
    : buildDefaultGarmentName(color, category);
  const name = (rawName || fallbackName).slice(0, 40);

  return {
    name,
    category,
    sub_category: subCategory,
    color,
    thickness,
    warmth_level: warmthLevel,
    style,
    is_windproof: isWindproof,
    is_waterproof: isWaterproof,
    model,
    ai_raw_json: JSON.stringify(rawObj),
  };
}

export async function recognizeGarmentImage(
  imageBuffer: Buffer,
  mime: string,
): Promise<GarmentRecognitionResult> {
  const config = loadAiConfig();
  if (!config.configured) {
    throw new AiServiceError(
      'AI_NOT_CONFIGURED',
      'AI未配置：请在项目根目录 .env 中填写 AI_API_KEY',
      503,
    );
  }

  const dataUrl = `data:${mime};base64,${imageBuffer.toString('base64')}`;
  const endpoint = `${config.baseUrl}/chat/completions`;

  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      signal: AbortSignal.timeout(AI_REQUEST_TIMEOUT_MS),
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        temperature: 0.1,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image_url', image_url: { url: dataUrl } },
              { type: 'text', text: RECOGNITION_PROMPT },
            ],
          },
        ],
      }),
    });
  } catch (err) {
    if (
      err instanceof Error &&
      (err.name === 'TimeoutError' || err.name === 'AbortError')
    ) {
      throw new AiServiceError(
        'AI_TIMEOUT',
        'AI 识别超时（超过 30 秒），已自动回退手动模式',
        504,
      );
    }
    throw new AiServiceError(
      'AI_UPSTREAM_ERROR',
      '无法连接 AI 识图服务，请检查网络或 .env 配置',
      502,
    );
  }

  if (!res.ok) {
    throw new AiServiceError(
      'AI_UPSTREAM_ERROR',
      `AI 识图服务返回异常 (HTTP ${res.status})`,
      502,
    );
  }

  let payload: unknown;
  try {
    payload = await res.json();
  } catch {
    throw new AiServiceError(
      'AI_PARSE_ERROR',
      'AI 响应体不是合法的 JSON',
      502,
    );
  }

  const choices =
    payload &&
    typeof payload === 'object' &&
    'choices' in payload &&
    Array.isArray((payload as { choices?: unknown }).choices)
      ? (payload as { choices: Array<{ message?: { content?: unknown } }> }).choices
      : [];

  const contentText = extractMessageText(choices[0]?.message?.content);
  if (!contentText.trim()) {
    throw new AiServiceError(
      'AI_PARSE_ERROR',
      'AI 未返回有效的识别内容，请改为手动点选',
      502,
    );
  }

  const rawObj = parseModelJsonObject(contentText);
  return normalizeRecognitionPayload(rawObj, config.model);
}
