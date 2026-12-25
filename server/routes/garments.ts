import fs from 'node:fs';
import { Hono } from 'hono';
import {
  AiServiceError,
  loadAiConfig,
  recognizeGarmentImage,
} from '../services/ai.js';
import {
  GARMENT_CATEGORIES,
  GARMENT_COLORS,
  GARMENT_STYLES,
  GARMENT_THICKNESS,
  MAX_IMAGE_BYTES,
  MAX_THUMB_BYTES,
  createGarment,
  deleteGarment,
  detectImageFormat,
  isValidCategory,
  isValidColor,
  isValidStyle,
  isValidThickness,
  listGarments,
  parseBooleanFlag,
  parseWarmthLevel,
  resolveSafeImageFile,
  saveGarmentThumbnail,
  updateGarment,
  type UpdateGarmentInput,
} from '../services/garments.js';
import { apiError, buildFileEtag, isNotModified } from '../utils/http.js';

export const garmentsRoute = new Hono();

function readFormText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isUploadedBlob(value: unknown): value is Blob {
  return (
    typeof value === 'object' &&
    value !== null &&
    'arrayBuffer' in value &&
    typeof (value as Blob).arrayBuffer === 'function' &&
    'size' in value &&
    typeof (value as Blob).size === 'number'
  );
}

// GET /api/garments?category=outer
garmentsRoute.get('/garments', (c) => {
  const categoryParam = (c.req.query('category') ?? '').trim();
  if (categoryParam && categoryParam !== 'all') {
    if (!isValidCategory(categoryParam)) {
      return apiError(
        c,
        400,
        'VALIDATION_ERROR',
        `品类参数无效，允许值：${GARMENT_CATEGORIES.join(' / ')}`,
      );
    }
    return c.json({ ok: true, data: listGarments(categoryParam) });
  }
  return c.json({ ok: true, data: listGarments() });
});

// POST /api/garments/recognize (multipart/form-data)
garmentsRoute.post('/garments/recognize', async (c) => {
  const aiConfig = loadAiConfig();
  if (!aiConfig.configured) {
    return apiError(
      c,
      503,
      'AI_NOT_CONFIGURED',
      'AI未配置：请在项目根目录 .env 中填写 AI_API_KEY',
    );
  }

  let body: Record<string, string | File | (string | File)[]>;
  try {
    body = await c.req.parseBody();
  } catch {
    return apiError(
      c,
      400,
      'INVALID_REQUEST',
      '请使用 multipart/form-data 上传衣物照片',
    );
  }

  const imageField = body['image'];
  if (!isUploadedBlob(imageField) || imageField.size <= 0) {
    return apiError(c, 400, 'INVALID_IMAGE', '请上传衣物照片（字段名 image）');
  }

  if (imageField.size > MAX_IMAGE_BYTES) {
    return apiError(c, 400, 'IMAGE_TOO_LARGE', '图片大小不能超过 10MB');
  }

  const imageBuffer = Buffer.from(await imageField.arrayBuffer());
  if (imageBuffer.length > MAX_IMAGE_BYTES) {
    return apiError(c, 400, 'IMAGE_TOO_LARGE', '图片大小不能超过 10MB');
  }

  const format = detectImageFormat(imageBuffer);
  if (!format) {
    return apiError(c, 400, 'INVALID_IMAGE', '仅支持 JPG、PNG、WebP、GIF 格式的图片');
  }

  try {
    const result = await recognizeGarmentImage(imageBuffer, format.mime);
    return c.json({ ok: true, data: result });
  } catch (err) {
    if (err instanceof AiServiceError) {
      return apiError(c, err.status, err.code, err.message);
    }
    return apiError(c, 502, 'AI_UPSTREAM_ERROR', 'AI 识图失败，请改为手动点选');
  }
});

// POST /api/garments (multipart/form-data，支持同时附带可选 thumbnail 缩略图)
garmentsRoute.post('/garments', async (c) => {
  try {
    const body = await c.req.parseBody();

    const imageField = body['image'];
    if (!isUploadedBlob(imageField) || imageField.size <= 0) {
      return apiError(c, 400, 'INVALID_IMAGE', '请上传衣物照片（字段名 image）');
    }

    if (imageField.size > MAX_IMAGE_BYTES) {
      return apiError(c, 400, 'IMAGE_TOO_LARGE', '图片大小不能超过 10MB');
    }

    const imageBuffer = Buffer.from(await imageField.arrayBuffer());
    if (imageBuffer.length > MAX_IMAGE_BYTES) {
      return apiError(c, 400, 'IMAGE_TOO_LARGE', '图片大小不能超过 10MB');
    }

    const format = detectImageFormat(imageBuffer);
    if (!format) {
      return apiError(c, 400, 'INVALID_IMAGE', '仅支持 JPG、PNG、WebP、GIF 格式的图片');
    }

    // 可选缩略图字段（前端 Canvas 同步生成的 ≤400px 缩略图）
    let thumbBuffer: Buffer | undefined;
    let thumbExt: string | undefined;
    const thumbField = body['thumbnail'];
    if (isUploadedBlob(thumbField) && thumbField.size > 0) {
      if (thumbField.size > MAX_THUMB_BYTES) {
        return apiError(c, 400, 'IMAGE_TOO_LARGE', '缩略图大小不能超过 2MB');
      }
      const buf = Buffer.from(await thumbField.arrayBuffer());
      if (buf.length > MAX_THUMB_BYTES) {
        return apiError(c, 400, 'IMAGE_TOO_LARGE', '缩略图大小不能超过 2MB');
      }
      const thumbFmt = detectImageFormat(buf);
      if (!thumbFmt) {
        return apiError(c, 400, 'INVALID_IMAGE', '缩略图仅支持 JPG、PNG、WebP、GIF 格式');
      }
      thumbBuffer = buf;
      thumbExt = thumbFmt.ext;
    }

    const category = readFormText(body['category']);
    if (!isValidCategory(category)) {
      return apiError(
        c,
        400,
        'VALIDATION_ERROR',
        `品类无效，允许值：${GARMENT_CATEGORIES.join(' / ')}`,
      );
    }

    const color = readFormText(body['color']);
    if (!isValidColor(color)) {
      return apiError(
        c,
        400,
        'VALIDATION_ERROR',
        `颜色无效，允许值：${GARMENT_COLORS.join(' / ')}`,
      );
    }

    const thickness = readFormText(body['thickness']);
    if (!isValidThickness(thickness)) {
      return apiError(
        c,
        400,
        'VALIDATION_ERROR',
        `厚薄无效，允许值：${GARMENT_THICKNESS.join(' / ')}`,
      );
    }

    const warmthLevel = parseWarmthLevel(body['warmth_level']);
    if (warmthLevel === null) {
      return apiError(c, 400, 'VALIDATION_ERROR', '保暖等级必须为 1 到 5 的整数');
    }

    const style = readFormText(body['style']);
    if (!isValidStyle(style)) {
      return apiError(
        c,
        400,
        'VALIDATION_ERROR',
        `风格无效，允许值：${GARMENT_STYLES.join(' / ')}`,
      );
    }

    const rawWindproof = body['is_windproof'];
    const isWindproof =
      rawWindproof === undefined || rawWindproof === ''
        ? false
        : parseBooleanFlag(rawWindproof);
    if (isWindproof === null) {
      return apiError(c, 400, 'VALIDATION_ERROR', '防风参数无效，请传 true/false 或 1/0');
    }

    const rawWaterproof = body['is_waterproof'];
    const isWaterproof =
      rawWaterproof === undefined || rawWaterproof === ''
        ? false
        : parseBooleanFlag(rawWaterproof);
    if (isWaterproof === null) {
      return apiError(c, 400, 'VALIDATION_ERROR', '防水参数无效，请传 true/false 或 1/0');
    }

    const name = readFormText(body['name']);
    if (name.length > 40) {
      return apiError(c, 400, 'VALIDATION_ERROR', '名称不能超过 40 个字');
    }

    const subCategory = readFormText(body['sub_category']);
    if (subCategory.length > 30) {
      return apiError(c, 400, 'VALIDATION_ERROR', '细分品类不能超过 30 个字');
    }

    const rawAiJson = readFormText(body['ai_raw_json']);
    if (rawAiJson.length > 20_000) {
      return apiError(c, 400, 'VALIDATION_ERROR', 'AI 识别原始数据过长');
    }
    if (rawAiJson) {
      try {
        JSON.parse(rawAiJson);
      } catch {
        return apiError(c, 400, 'VALIDATION_ERROR', 'ai_raw_json 必须为合法 JSON 字符串');
      }
    }

    const created = createGarment({
      name,
      category,
      sub_category: subCategory || null,
      color,
      thickness,
      warmth_level: warmthLevel,
      style,
      is_windproof: isWindproof,
      is_waterproof: isWaterproof,
      ai_raw_json: rawAiJson || null,
      imageBuffer,
      imageExt: format.ext,
      thumbBuffer,
      thumbExt,
    });

    return c.json({ ok: true, data: created }, 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : '创建衣物失败';
    return apiError(c, 400, 'BAD_REQUEST', message);
  }
});

// POST /api/garments/:id/thumbnail (multipart/form-data，用于存量衣物自动静默回填缩略图)
garmentsRoute.post('/garments/:id/thumbnail', async (c) => {
  const id = c.req.param('id').trim();
  if (!id) {
    return apiError(c, 400, 'VALIDATION_ERROR', '衣物 ID 不能为空');
  }

  let body: Record<string, string | File | (string | File)[]>;
  try {
    body = await c.req.parseBody();
  } catch {
    return apiError(c, 400, 'INVALID_REQUEST', '请使用 multipart/form-data 上传缩略图');
  }

  const thumbField = body['thumbnail'];
  if (!isUploadedBlob(thumbField) || thumbField.size <= 0) {
    return apiError(c, 400, 'INVALID_IMAGE', '请上传缩略图文件（字段名 thumbnail）');
  }
  if (thumbField.size > MAX_THUMB_BYTES) {
    return apiError(c, 400, 'IMAGE_TOO_LARGE', '缩略图大小不能超过 2MB');
  }

  const thumbBuffer = Buffer.from(await thumbField.arrayBuffer());
  if (thumbBuffer.length > MAX_THUMB_BYTES) {
    return apiError(c, 400, 'IMAGE_TOO_LARGE', '缩略图大小不能超过 2MB');
  }

  const format = detectImageFormat(thumbBuffer);
  if (!format) {
    return apiError(c, 400, 'INVALID_IMAGE', '缩略图仅支持 JPG、PNG、WebP、GIF 格式');
  }

  try {
    const updated = saveGarmentThumbnail(id, thumbBuffer, format.ext);
    if (!updated) {
      return apiError(c, 404, 'NOT_FOUND', '衣物不存在');
    }
    return c.json({ ok: true, data: updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : '保存缩略图失败';
    return apiError(c, 500, 'INTERNAL_ERROR', message);
  }
});

// PUT /api/garments/:id (JSON, 不换图)
garmentsRoute.put('/garments/:id', async (c) => {
  const id = c.req.param('id').trim();
  if (!id) {
    return apiError(c, 400, 'VALIDATION_ERROR', '衣物 ID 不能为空');
  }

  let body: Record<string, unknown>;
  try {
    body = (await c.req.json()) as Record<string, unknown>;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return apiError(c, 400, 'INVALID_REQUEST', '请求体必须为 JSON 对象');
    }
  } catch {
    return apiError(c, 400, 'INVALID_REQUEST', '请求体 JSON 格式无效');
  }

  const update: UpdateGarmentInput = {};

  if (body.name !== undefined) {
    if (typeof body.name !== 'string') {
      return apiError(c, 400, 'VALIDATION_ERROR', '名称必须为字符串');
    }
    const trimmed = body.name.trim();
    if (trimmed.length > 40) {
      return apiError(c, 400, 'VALIDATION_ERROR', '名称不能超过 40 个字');
    }
    update.name = trimmed;
  }

  if (body.category !== undefined) {
    const val = typeof body.category === 'string' ? body.category.trim() : '';
    if (!isValidCategory(val)) {
      return apiError(
        c,
        400,
        'VALIDATION_ERROR',
        `品类无效，允许值：${GARMENT_CATEGORIES.join(' / ')}`,
      );
    }
    update.category = val;
  }

  if (body.sub_category !== undefined) {
    if (body.sub_category !== null && typeof body.sub_category !== 'string') {
      return apiError(c, 400, 'VALIDATION_ERROR', '细分品类必须为字符串或 null');
    }
    const trimmed = typeof body.sub_category === 'string' ? body.sub_category.trim() : '';
    if (trimmed.length > 30) {
      return apiError(c, 400, 'VALIDATION_ERROR', '细分品类不能超过 30 个字');
    }
    update.sub_category = trimmed || null;
  }

  if (body.color !== undefined) {
    const val = typeof body.color === 'string' ? body.color.trim() : '';
    if (!isValidColor(val)) {
      return apiError(
        c,
        400,
        'VALIDATION_ERROR',
        `颜色无效，允许值：${GARMENT_COLORS.join(' / ')}`,
      );
    }
    update.color = val;
  }

  if (body.thickness !== undefined) {
    const val = typeof body.thickness === 'string' ? body.thickness.trim() : '';
    if (!isValidThickness(val)) {
      return apiError(
        c,
        400,
        'VALIDATION_ERROR',
        `厚薄无效，允许值：${GARMENT_THICKNESS.join(' / ')}`,
      );
    }
    update.thickness = val;
  }

  if (body.warmth_level !== undefined) {
    const val = parseWarmthLevel(body.warmth_level);
    if (val === null) {
      return apiError(c, 400, 'VALIDATION_ERROR', '保暖等级必须为 1 到 5 的整数');
    }
    update.warmth_level = val;
  }

  if (body.style !== undefined) {
    const val = typeof body.style === 'string' ? body.style.trim() : '';
    if (!isValidStyle(val)) {
      return apiError(
        c,
        400,
        'VALIDATION_ERROR',
        `风格无效，允许值：${GARMENT_STYLES.join(' / ')}`,
      );
    }
    update.style = val;
  }

  if (body.is_windproof !== undefined) {
    const val = parseBooleanFlag(body.is_windproof);
    if (val === null) {
      return apiError(c, 400, 'VALIDATION_ERROR', '防风参数无效，请传 true/false 或 1/0');
    }
    update.is_windproof = val;
  }

  if (body.is_waterproof !== undefined) {
    const val = parseBooleanFlag(body.is_waterproof);
    if (val === null) {
      return apiError(c, 400, 'VALIDATION_ERROR', '防水参数无效，请传 true/false 或 1/0');
    }
    update.is_waterproof = val;
  }

  const updated = updateGarment(id, update);
  if (!updated) {
    return apiError(c, 404, 'NOT_FOUND', '衣物不存在');
  }
  return c.json({ ok: true, data: updated });
});

// DELETE /api/garments/:id
garmentsRoute.delete('/garments/:id', (c) => {
  const id = c.req.param('id').trim();
  if (!id) {
    return apiError(c, 400, 'VALIDATION_ERROR', '衣物 ID 不能为空');
  }
  const deleted = deleteGarment(id);
  if (!deleted) {
    return apiError(c, 404, 'NOT_FOUND', '衣物不存在');
  }
  return c.json({ ok: true, data: { id, deleted: true } });
});

// GET /api/images/:filename (静态访问 data/images/，长缓存 + ETag/Last-Modified 304 + 路径穿越防护)
garmentsRoute.get('/images/:filename', (c) => {
  const filename = c.req.param('filename');
  const lookup = resolveSafeImageFile(filename);
  if (lookup.status === 'forbidden') {
    return apiError(c, 403, 'FORBIDDEN', '非法图片路径');
  }
  if (lookup.status === 'not_found') {
    return apiError(c, 404, 'NOT_FOUND', '图片不存在');
  }

  const etag = buildFileEtag(lookup.stat);
  const lastModified = lookup.stat.mtime.toUTCString();
  const cacheControl = 'public, max-age=31536000, immutable';

  if (isNotModified(c.req.raw.headers, etag, lookup.stat.mtimeMs)) {
    return new Response(null, {
      status: 304,
      headers: {
        'Cache-Control': cacheControl,
        ETag: etag,
        'Last-Modified': lastModified,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  if (c.req.method === 'HEAD') {
    return new Response(null, {
      status: 200,
      headers: {
        'Content-Type': lookup.contentType,
        'Content-Length': String(lookup.stat.size),
        'Cache-Control': cacheControl,
        ETag: etag,
        'Last-Modified': lastModified,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  const buffer = fs.readFileSync(lookup.filePath);
  return new Response(buffer, {
    status: 200,
    headers: {
      'Content-Type': lookup.contentType,
      'Content-Length': String(buffer.byteLength),
      'Cache-Control': cacheControl,
      ETag: etag,
      'Last-Modified': lastModified,
      'X-Content-Type-Options': 'nosniff',
    },
  });
});

// 拦截多级路径如 /api/images/a/b 或穿越尝试
garmentsRoute.get('/images/*', (c) => {
  return apiError(c, 403, 'FORBIDDEN', '非法图片路径');
});
