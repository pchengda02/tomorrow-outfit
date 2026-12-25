import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { IMAGES_DIR, getDb } from '../db/database.js';
import { bumpWardrobeVersion } from './cacheVersions.js';

export const GARMENT_CATEGORIES = ['outer', 'top', 'bottom', 'shoes', 'accessory'] as const;
export type GarmentCategory = (typeof GARMENT_CATEGORIES)[number];

export const GARMENT_COLORS = [
  '黑',
  '白',
  '灰',
  '藏青',
  '卡其',
  '棕',
  '军绿',
  '蓝',
  '红',
  '其他',
] as const;
export type GarmentColor = (typeof GARMENT_COLORS)[number];

export const GARMENT_THICKNESS = ['thin', 'medium', 'thick'] as const;
export type GarmentThickness = (typeof GARMENT_THICKNESS)[number];

export const GARMENT_STYLES = ['commute', 'casual', 'sport'] as const;
export type GarmentStyle = (typeof GARMENT_STYLES)[number];

export const CATEGORY_LABELS: Record<GarmentCategory, string> = {
  outer: '外套',
  top: '内搭',
  bottom: '下装',
  shoes: '鞋',
  accessory: '配饰',
};

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10MB
export const MAX_THUMB_BYTES = 2 * 1024 * 1024; // 2MB

const SAFE_IMAGE_FILENAME_RE = /^[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp|gif)$/i;

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

interface GarmentRow {
  id: string;
  name: string;
  image_path: string;
  thumb_path: string | null;
  category: GarmentCategory;
  sub_category: string | null;
  color: GarmentColor;
  thickness: GarmentThickness;
  warmth_level: number;
  style: GarmentStyle;
  is_windproof: number;
  is_waterproof: number;
  is_active: number;
  ai_raw_json: string | null;
  created_at: string;
  updated_at: string;
}

export interface GarmentRecord {
  id: string;
  name: string;
  image_path: string;
  image_url: string;
  thumb_path: string | null;
  thumb_url: string;
  category: GarmentCategory;
  sub_category: string | null;
  color: GarmentColor;
  thickness: GarmentThickness;
  warmth_level: number;
  style: GarmentStyle;
  is_windproof: boolean;
  is_waterproof: boolean;
  is_active: boolean;
  ai_raw_json: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateGarmentInput {
  name?: string;
  category: GarmentCategory;
  sub_category?: string | null;
  color: GarmentColor;
  thickness: GarmentThickness;
  warmth_level: number;
  style: GarmentStyle;
  is_windproof: boolean;
  is_waterproof: boolean;
  ai_raw_json?: string | null;
  imageBuffer: Buffer;
  imageExt: string;
  thumbBuffer?: Buffer;
  thumbExt?: string;
}

export interface UpdateGarmentInput {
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

export function isValidCategory(value: string): value is GarmentCategory {
  return (GARMENT_CATEGORIES as readonly string[]).includes(value);
}

export function isValidColor(value: string): value is GarmentColor {
  return (GARMENT_COLORS as readonly string[]).includes(value);
}

export function isValidThickness(value: string): value is GarmentThickness {
  return (GARMENT_THICKNESS as readonly string[]).includes(value);
}

export function isValidStyle(value: string): value is GarmentStyle {
  return (GARMENT_STYLES as readonly string[]).includes(value);
}

export function parseWarmthLevel(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const num = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isInteger(num) || num < 1 || num > 5) return null;
  return num;
}

export function parseBooleanFlag(raw: unknown): boolean | null {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') {
    if (raw === 1) return true;
    if (raw === 0) return false;
    return null;
  }
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase();
    if (normalized === '1' || normalized === 'true') return true;
    if (normalized === '0' || normalized === 'false') return false;
  }
  return null;
}

export function buildDefaultGarmentName(color: GarmentColor, category: GarmentCategory): string {
  return `${color}${CATEGORY_LABELS[category]}`;
}

/** 通过文件头魔数校验真实图片格式，防止伪造扩展名或非图片上传 */
export function detectImageFormat(buffer: Buffer): { ext: string; mime: string } | null {
  if (buffer.length < 12) return null;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: '.jpg', mime: 'image/jpeg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { ext: '.png', mime: 'image/png' };
  }
  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: '.webp', mime: 'image/webp' };
  }
  // GIF: GIF87a / GIF89a
  const gifHeader = buffer.subarray(0, 6).toString('ascii');
  if (gifHeader === 'GIF87a' || gifHeader === 'GIF89a') {
    return { ext: '.gif', mime: 'image/gif' };
  }
  return null;
}

function mapRow(row: GarmentRow): GarmentRecord {
  const filename = path.basename(row.image_path);
  const imageUrl = `/api/images/${encodeURIComponent(filename)}`;
  const thumbPath = row.thumb_path ?? null;
  const thumbFilename = thumbPath ? path.basename(thumbPath) : null;
  // 兼容旧数据：thumb_path 为空时自动回退原图 URL
  const thumbUrl = thumbFilename
    ? `/api/images/${encodeURIComponent(thumbFilename)}`
    : imageUrl;

  return {
    id: row.id,
    name: row.name,
    image_path: row.image_path,
    image_url: imageUrl,
    thumb_path: thumbPath,
    thumb_url: thumbUrl,
    category: row.category,
    sub_category: row.sub_category ?? null,
    color: row.color,
    thickness: row.thickness,
    warmth_level: row.warmth_level,
    style: row.style,
    is_windproof: row.is_windproof === 1,
    is_waterproof: row.is_waterproof === 1,
    is_active: row.is_active === 1,
    ai_raw_json: row.ai_raw_json ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function safeUnlinkImage(relativeImagePath: string | null | undefined): void {
  if (!relativeImagePath) return;
  const filename = path.basename(relativeImagePath);
  if (!SAFE_IMAGE_FILENAME_RE.test(filename)) return;
  const imagesRoot = path.resolve(IMAGES_DIR);
  const resolved = path.resolve(imagesRoot, filename);
  if (path.dirname(resolved) !== imagesRoot || !resolved.startsWith(imagesRoot + path.sep)) {
    return;
  }
  try {
    if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
      fs.unlinkSync(resolved);
    }
  } catch {
    // 文件删除异常不影响主流程
  }
}

export function listGarments(category?: GarmentCategory): GarmentRecord[] {
  const db = getDb();
  if (category) {
    const stmt = db.prepare(`
      SELECT * FROM garments
      WHERE is_active = 1 AND category = ?
      ORDER BY created_at DESC
    `);
    const rows = stmt.all(category) as unknown as GarmentRow[];
    return rows.map(mapRow);
  }
  const stmt = db.prepare(`
    SELECT * FROM garments
    WHERE is_active = 1
    ORDER BY created_at DESC
  `);
  const rows = stmt.all() as unknown as GarmentRow[];
  return rows.map(mapRow);
}

export function getGarmentById(id: string): GarmentRecord | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM garments WHERE id = ? AND is_active = 1')
    .get(id) as unknown as GarmentRow | undefined;
  return row ? mapRow(row) : null;
}

export function createGarment(input: CreateGarmentInput): GarmentRecord {
  const db = getDb();
  const id = crypto.randomUUID();
  const baseName = crypto.randomUUID();
  const filename = `${baseName}${input.imageExt}`;
  const relativeImagePath = `images/${filename}`;
  const fullImagePath = path.join(IMAGES_DIR, filename);

  let relativeThumbPath: string | null = null;
  let fullThumbPath: string | null = null;
  if (input.thumbBuffer && input.thumbBuffer.length > 0 && input.thumbExt) {
    const thumbFilename = `${baseName}_thumb${input.thumbExt}`;
    relativeThumbPath = `images/${thumbFilename}`;
    fullThumbPath = path.join(IMAGES_DIR, thumbFilename);
  }

  fs.mkdirSync(IMAGES_DIR, { recursive: true });
  fs.writeFileSync(fullImagePath, input.imageBuffer);
  if (fullThumbPath && input.thumbBuffer) {
    try {
      fs.writeFileSync(fullThumbPath, input.thumbBuffer);
    } catch (err) {
      try {
        fs.unlinkSync(fullImagePath);
      } catch {
        // ignore
      }
      throw err;
    }
  }

  const now = new Date().toISOString();
  const trimmedName = (input.name ?? '').trim();
  const finalName = trimmedName || buildDefaultGarmentName(input.color, input.category);
  const subCategory = input.sub_category?.trim() ? input.sub_category.trim() : null;
  const aiRawJson = input.ai_raw_json?.trim() ? input.ai_raw_json.trim() : null;

  try {
    db.prepare(`
      INSERT INTO garments (
        id, name, image_path, thumb_path, category, sub_category,
        color, thickness, warmth_level, style,
        is_windproof, is_waterproof, is_active, ai_raw_json,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
    `).run(
      id,
      finalName,
      relativeImagePath,
      relativeThumbPath,
      input.category,
      subCategory,
      input.color,
      input.thickness,
      input.warmth_level,
      input.style,
      input.is_windproof ? 1 : 0,
      input.is_waterproof ? 1 : 0,
      aiRawJson,
      now,
      now,
    );
  } catch (err) {
    // 数据库写入失败时清理刚落盘的图片与缩略图，避免遗留孤儿文件
    try {
      fs.unlinkSync(fullImagePath);
    } catch {
      // ignore cleanup error
    }
    if (fullThumbPath) {
      try {
        fs.unlinkSync(fullThumbPath);
      } catch {
        // ignore cleanup error
      }
    }
    throw err;
  }

  bumpWardrobeVersion();
  return getGarmentById(id)!;
}

/** 为存量无缩略图衣物补传缩略图（只新增 _thumb 文件并回填 thumb_path，幂等不覆盖已有有效缩略图） */
export function saveGarmentThumbnail(
  id: string,
  thumbBuffer: Buffer,
  thumbExt: string,
): GarmentRecord | null {
  const existing = getGarmentById(id);
  if (!existing) return null;

  // 已有缩略图且磁盘文件存在时幂等直接返回
  if (existing.thumb_path) {
    const existingThumbName = path.basename(existing.thumb_path);
    const lookup = resolveSafeImageFile(existingThumbName);
    if (lookup.status === 'ok') {
      return existing;
    }
  }

  const origFilename = path.basename(existing.image_path);
  const origStem = path.parse(origFilename).name;
  const safeStem = /^[a-zA-Z0-9_-]+$/.test(origStem) ? origStem : crypto.randomUUID();
  const thumbFilename = `${safeStem}_thumb${thumbExt}`;
  if (!SAFE_IMAGE_FILENAME_RE.test(thumbFilename)) {
    throw new Error('缩略图文件名无效');
  }

  const imagesRoot = path.resolve(IMAGES_DIR);
  const fullThumbPath = path.resolve(imagesRoot, thumbFilename);
  if (
    path.dirname(fullThumbPath) !== imagesRoot ||
    !fullThumbPath.startsWith(imagesRoot + path.sep)
  ) {
    throw new Error('缩略图路径非法');
  }

  fs.mkdirSync(imagesRoot, { recursive: true });
  fs.writeFileSync(fullThumbPath, thumbBuffer);

  const relativeThumbPath = `images/${thumbFilename}`;
  const db = getDb();
  try {
    db.prepare(`UPDATE garments SET thumb_path = ? WHERE id = ?`).run(relativeThumbPath, id);
  } catch (err) {
    try {
      fs.unlinkSync(fullThumbPath);
    } catch {
      // ignore
    }
    throw err;
  }

  bumpWardrobeVersion();
  return getGarmentById(id);
}

export function updateGarment(id: string, input: UpdateGarmentInput): GarmentRecord | null {
  const existing = getGarmentById(id);
  if (!existing) return null;

  const nextCategory = input.category ?? existing.category;
  const nextColor = input.color ?? existing.color;
  const nextThickness = input.thickness ?? existing.thickness;
  const nextWarmth = input.warmth_level ?? existing.warmth_level;
  const nextStyle = input.style ?? existing.style;
  const nextWindproof = input.is_windproof ?? existing.is_windproof;
  const nextWaterproof = input.is_waterproof ?? existing.is_waterproof;

  let nextName = existing.name;
  if (input.name !== undefined) {
    const trimmed = input.name.trim();
    nextName = trimmed || buildDefaultGarmentName(nextColor, nextCategory);
  }

  let nextSubCategory = existing.sub_category;
  if (input.sub_category !== undefined) {
    nextSubCategory = input.sub_category?.trim() ? input.sub_category.trim() : null;
  }

  const now = new Date().toISOString();
  const db = getDb();
  db.prepare(`
    UPDATE garments
    SET name = ?,
        category = ?,
        sub_category = ?,
        color = ?,
        thickness = ?,
        warmth_level = ?,
        style = ?,
        is_windproof = ?,
        is_waterproof = ?,
        updated_at = ?
    WHERE id = ?
  `).run(
    nextName,
    nextCategory,
    nextSubCategory,
    nextColor,
    nextThickness,
    nextWarmth,
    nextStyle,
    nextWindproof ? 1 : 0,
    nextWaterproof ? 1 : 0,
    now,
    id,
  );

  bumpWardrobeVersion();
  return getGarmentById(id);
}

export function deleteGarment(id: string): boolean {
  const existing = getGarmentById(id);
  if (!existing) return false;

  const db = getDb();
  db.prepare('DELETE FROM garments WHERE id = ?').run(id);

  // 安全删除本地原图与缩略图（确保仅删除 IMAGES_DIR 目录内文件）
  safeUnlinkImage(existing.image_path);
  safeUnlinkImage(existing.thumb_path);

  bumpWardrobeVersion();
  return true;
}

export type ImageLookupResult =
  | { status: 'ok'; filePath: string; contentType: string; stat: fs.Stats }
  | { status: 'forbidden' }
  | { status: 'not_found' };

export function resolveSafeImageFile(rawFilename: string): ImageLookupResult {
  if (!rawFilename || !SAFE_IMAGE_FILENAME_RE.test(rawFilename)) {
    return { status: 'forbidden' };
  }

  const imagesRoot = path.resolve(IMAGES_DIR);
  const resolved = path.resolve(imagesRoot, rawFilename);
  if (path.dirname(resolved) !== imagesRoot || !resolved.startsWith(imagesRoot + path.sep)) {
    return { status: 'forbidden' };
  }

  if (!fs.existsSync(resolved)) {
    return { status: 'not_found' };
  }

  const stat = fs.statSync(resolved);
  if (!stat.isFile()) {
    return { status: 'not_found' };
  }

  const ext = path.extname(resolved).toLowerCase();
  const contentType = IMAGE_MIME_BY_EXT[ext] ?? 'application/octet-stream';
  return { status: 'ok', filePath: resolved, contentType, stat };
}
