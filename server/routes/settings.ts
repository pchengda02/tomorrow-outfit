import { Hono } from 'hono';
import { getUserSettings, updateUserSettings } from '../services/settings.js';
import { apiError } from '../utils/http.js';

export const settingsRoute = new Hono();

settingsRoute.get('/settings', (c) => {
  const settings = getUserSettings();
  return c.json({ ok: true, data: settings });
});

settingsRoute.put('/settings', async (c) => {
  try {
    const body = (await c.req.json()) as {
      city_name?: string;
      latitude?: number;
      longitude?: number;
      commute_morning_hour?: number;
      commute_evening_hour?: number;
    };

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return apiError(c, 400, 'INVALID_REQUEST', '请求体必须为 JSON 对象');
    }
    if (body.city_name !== undefined && !String(body.city_name).trim()) {
      return apiError(c, 400, 'VALIDATION_ERROR', '城市名称不能为空');
    }
    if (
      body.latitude !== undefined &&
      (typeof body.latitude !== 'number' || Number.isNaN(body.latitude))
    ) {
      return apiError(c, 400, 'VALIDATION_ERROR', '纬度格式无效');
    }
    if (
      body.longitude !== undefined &&
      (typeof body.longitude !== 'number' || Number.isNaN(body.longitude))
    ) {
      return apiError(c, 400, 'VALIDATION_ERROR', '经度格式无效');
    }

    const updated = updateUserSettings(body);
    return c.json({ ok: true, data: updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : '更新设置失败';
    return apiError(c, 400, 'BAD_REQUEST', message);
  }
});
