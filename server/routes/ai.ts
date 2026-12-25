import { Hono } from 'hono';
import { getAiStatus } from '../services/ai.js';

export const aiRoute = new Hono();

// GET /api/ai/status -> { ok: true, data: { configured, model } }（绝不返回 API Key）
aiRoute.get('/ai/status', (c) => {
  return c.json({ ok: true, data: getAiStatus() });
});
