import { Hono } from 'hono';
import {
  OUTFIT_FEEDBACK_TYPES,
  OutfitServiceError,
  getTomorrowOutfits,
  isValidFeedbackType,
  selectOutfitRecord,
  submitOutfitFeedback,
} from '../services/outfits.js';
import { apiError } from '../utils/http.js';

export const outfitsRoute = new Hono();

// GET /api/outfits/tomorrow?refresh=1
outfitsRoute.get('/outfits/tomorrow', async (c) => {
  const forceRefresh = c.req.query('refresh') === '1' || c.req.query('refresh') === 'true';
  try {
    const data = await getTomorrowOutfits(forceRefresh);
    return c.json({ ok: true, data });
  } catch (err) {
    const message = err instanceof Error ? err.message : '生成明日穿搭推荐失败';
    return apiError(c, 502, 'UPSTREAM_ERROR', message);
  }
});

// POST /api/outfits/:id/select
outfitsRoute.post('/outfits/:id/select', (c) => {
  const id = c.req.param('id').trim();
  if (!id) {
    return apiError(c, 400, 'VALIDATION_ERROR', '推荐记录 ID 不能为空');
  }
  try {
    const data = selectOutfitRecord(id);
    return c.json({ ok: true, data });
  } catch (err) {
    if (err instanceof OutfitServiceError) {
      const code = err.status === 404 ? 'NOT_FOUND' : 'BAD_REQUEST';
      return apiError(c, err.status, code, err.message);
    }
    const message = err instanceof Error ? err.message : '采纳穿搭失败';
    return apiError(c, 500, 'INTERNAL_ERROR', message);
  }
});

// POST /api/outfits/:id/feedback
outfitsRoute.post('/outfits/:id/feedback', async (c) => {
  const id = c.req.param('id').trim();
  if (!id) {
    return apiError(c, 400, 'VALIDATION_ERROR', '推荐记录 ID 不能为空');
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

  const rawType = typeof body.feedback_type === 'string' ? body.feedback_type.trim() : '';
  if (!isValidFeedbackType(rawType)) {
    return apiError(
      c,
      400,
      'VALIDATION_ERROR',
      `反馈类型无效，允许值：${OUTFIT_FEEDBACK_TYPES.join(' / ')}`,
    );
  }

  let note: string | undefined;
  if (body.note !== undefined && body.note !== null) {
    if (typeof body.note !== 'string') {
      return apiError(c, 400, 'VALIDATION_ERROR', '备注必须为字符串');
    }
    note = body.note;
  }

  try {
    const data = submitOutfitFeedback(id, rawType, note);
    return c.json({ ok: true, data });
  } catch (err) {
    if (err instanceof OutfitServiceError) {
      const code = err.status === 404 ? 'NOT_FOUND' : 'BAD_REQUEST';
      return apiError(c, err.status, code, err.message);
    }
    const message = err instanceof Error ? err.message : '提交反馈失败';
    return apiError(c, 500, 'INTERNAL_ERROR', message);
  }
});
