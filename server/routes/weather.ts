import { Hono } from 'hono';
import { getTomorrowWeather, searchCities } from '../services/weather.js';
import { apiError } from '../utils/http.js';

export const weatherRoute = new Hono();

weatherRoute.get('/weather/tomorrow', async (c) => {
  const refreshParam = c.req.query('refresh');
  const forceRefresh = refreshParam === '1' || refreshParam === 'true';

  try {
    const weather = await getTomorrowWeather(forceRefresh);
    return c.json({ ok: true, data: weather });
  } catch (err) {
    const message = err instanceof Error ? err.message : '获取天气失败';
    return apiError(c, 502, 'WEATHER_UNAVAILABLE', message);
  }
});

weatherRoute.get('/weather/cities', async (c) => {
  const q = c.req.query('q') ?? '';
  if (!q.trim()) {
    return c.json({ ok: true, data: [] });
  }

  try {
    const list = await searchCities(q);
    return c.json({ ok: true, data: list });
  } catch (err) {
    const message = err instanceof Error ? err.message : '搜索城市失败';
    return apiError(c, 502, 'UPSTREAM_ERROR', message);
  }
});
