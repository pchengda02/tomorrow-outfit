import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { COMPRESSIBLE_CONTENT_TYPE_REGEX, compress } from 'hono/compress';
import { HTTPException } from 'hono/http-exception';
import { PROJECT_ROOT, initDatabase } from './db/database.js';
import { aiRoute } from './routes/ai.js';
import { garmentsRoute } from './routes/garments.js';
import { healthRoute } from './routes/health.js';
import { outfitsRoute } from './routes/outfits.js';
import { settingsRoute } from './routes/settings.js';
import { weatherRoute } from './routes/weather.js';
import { apiError, buildFileEtag, isNotModified } from './utils/http.js';

// 进程级兜底：记录未捕获异常与未处理 Promise 拒绝，避免局域网服务意外退出
process.on('unhandledRejection', (reason) => {
  console.error('[Process] Unhandled Rejection:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[Process] Uncaught Exception:', err);
});

// 初始化本地 SQLite 数据库、兼容迁移、索引、30天历史清理和 data/images 目录
initDatabase();

const app = new Hono();

// 精简一行请求日志（方法 / 路径 / 状态 / 耗时）
app.use('*', async (c, next) => {
  const start = performance.now();
  await next();
  const durationMs = Math.round((performance.now() - start) * 10) / 10;
  console.log(`[HTTP] ${c.req.method} ${c.req.path} ${c.res.status} ${durationMs}ms`);
});

// 响应压缩（gzip）：仅压缩文本/HTML/JS/CSS/JSON/Manifest/SVG，跳过 JPEG/PNG/WebP/GIF 等已压缩图片
app.use(
  '*',
  compress({
    encoding: 'gzip',
    threshold: 1024,
    contentTypeFilter: (type: string) => {
      const normalized = type.toLowerCase();
      if (
        normalized.startsWith('image/') &&
        !normalized.startsWith('image/svg+xml')
      ) {
        return false;
      }
      return COMPRESSIBLE_CONTENT_TYPE_REGEX.test(type);
    },
  }),
);

// 合理请求体大小限制：图片上传接口 12MB（含 10MB 原图 + 缩略图 + multipart 开销），其余 JSON API 256KB
const UPLOAD_BODY_LIMIT_BYTES = 12 * 1024 * 1024;
const JSON_BODY_LIMIT_BYTES = 256 * 1024;

const uploadLimitMiddleware = bodyLimit({
  maxSize: UPLOAD_BODY_LIMIT_BYTES,
  onError: (c) => apiError(c, 413, 'PAYLOAD_TOO_LARGE', '上传内容过大，单张图片不能超过 10MB'),
});

const jsonLimitMiddleware = bodyLimit({
  maxSize: JSON_BODY_LIMIT_BYTES,
  onError: (c) => apiError(c, 413, 'PAYLOAD_TOO_LARGE', '请求体过大，请精简提交内容'),
});

app.use('/api/*', async (c, next) => {
  const method = c.req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return next();
  }
  const reqPath = c.req.path;
  const isUploadEndpoint =
    method === 'POST' &&
    (reqPath === '/api/garments' ||
      reqPath === '/api/garments/recognize' ||
      /^\/api\/garments\/[^/]+\/thumbnail$/.test(reqPath));
  if (isUploadEndpoint) {
    return uploadLimitMiddleware(c, next);
  }
  return jsonLimitMiddleware(c, next);
});

// 全局错误处理：统一 { code, message } 结构，绝不崩进程、不泄漏堆栈
app.onError((err, c) => {
  if (err instanceof HTTPException) {
    const status = err.status;
    const code =
      status === 413
        ? 'PAYLOAD_TOO_LARGE'
        : status === 404
          ? 'NOT_FOUND'
          : status === 403
            ? 'FORBIDDEN'
            : status >= 500
              ? 'INTERNAL_ERROR'
              : 'BAD_REQUEST';
    const message = err.message || '请求处理失败';
    return apiError(c, status, code, message);
  }
  console.error(`[Error] ${c.req.method} ${c.req.path}:`, err);
  if (c.req.path.startsWith('/api/')) {
    return apiError(c, 500, 'INTERNAL_ERROR', '服务内部异常，请稍后重试');
  }
  return c.text('服务内部异常，请稍后重试', 500);
});

// 挂载后端 API
app.route('/api', healthRoute);
app.route('/api', weatherRoute);
app.route('/api', settingsRoute);
app.route('/api', garmentsRoute);
app.route('/api', outfitsRoute);
app.route('/api', aiRoute);

// API 兜底 404，避免误返回 HTML
app.all('/api/*', (c) => apiError(c, 404, 'NOT_FOUND', '接口不存在'));

// 托管前端打包产物（dist/web）
const WEB_DIST_DIR = path.join(PROJECT_ROOT, 'dist', 'web');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function serveStaticFile(
  filePath: string,
  reqHeaders: Headers,
): Response | null {
  if (!fs.existsSync(filePath)) {
    return null;
  }
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) {
    return null;
  }

  const ext = path.extname(filePath).toLowerCase();
  const fileName = path.basename(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
  const isNoCache = ext === '.html' || ext === '.webmanifest' || fileName === 'sw.js';
  const isHashedAsset = filePath.startsWith(path.join(WEB_DIST_DIR, 'assets') + path.sep);
  const cacheControl = isNoCache
    ? 'no-cache'
    : isHashedAsset
      ? 'public, max-age=31536000, immutable'
      : 'public, max-age=86400';

  const etag = buildFileEtag(stat);
  const lastModified = stat.mtime.toUTCString();

  if (isNotModified(reqHeaders, etag, stat.mtimeMs)) {
    return new Response(null, {
      status: 304,
      headers: {
        'Cache-Control': cacheControl,
        ETag: etag,
        'Last-Modified': lastModified,
      },
    });
  }

  const buffer = fs.readFileSync(filePath);
  return new Response(buffer, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Length': String(buffer.byteLength),
      'Cache-Control': cacheControl,
      ETag: etag,
      'Last-Modified': lastModified,
    },
  });
}

app.get('*', (c) => {
  if (!fs.existsSync(WEB_DIST_DIR)) {
    return c.text('前端尚未构建，请先在根目录运行 pnpm build', 503);
  }

  let reqPath = '/';
  try {
    reqPath = decodeURIComponent(c.req.path);
  } catch {
    return c.text('无效路径', 400);
  }

  const relativePath = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
  const resolved = path.resolve(WEB_DIST_DIR, relativePath);

  // 防止路径穿越
  if (resolved !== WEB_DIST_DIR && !resolved.startsWith(WEB_DIST_DIR + path.sep)) {
    return c.text('Forbidden', 403);
  }

  const hit = serveStaticFile(resolved, c.req.raw.headers);
  if (hit) return hit;

  // SPA 路由回退到 index.html
  const indexRes = serveStaticFile(path.join(WEB_DIST_DIR, 'index.html'), c.req.raw.headers);
  if (indexRes) return indexRes;

  return c.text('前端入口文件不存在，请运行 pnpm build', 503);
});

interface LanAddress {
  name: string;
  address: string;
  priority: number;
}

function getLanAddresses(): LanAddress[] {
  const nets = os.networkInterfaces();
  const list: LanAddress[] = [];
  for (const [name, items] of Object.entries(nets)) {
    if (!items) continue;
    const isVirtual =
      /vethernet|docker|wsl|vmware|virtualbox|loopback|tailscale|clash|mihomo|sing-box|tun|tap|zerotier|meta|wireguard/i.test(
        name,
      );
    for (const net of items) {
      if (net.family !== 'IPv4' || net.internal || net.address.startsWith('169.254.')) {
        continue;
      }
      // 跳过明显非私有局域网段或 CGNAT/TUN 常见网段
      const isPrivateLan =
        net.address.startsWith('192.168.') ||
        net.address.startsWith('10.') ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(net.address);
      if (!isPrivateLan || isVirtual) continue;

      const isWifi = /wlan|wi-fi|wifi|无线/i.test(name);
      const priority = isWifi && net.address.startsWith('192.168.') ? 1 : net.address.startsWith('192.168.') ? 2 : 3;
      list.push({ name, address: net.address, priority });
    }
  }
  return list.sort((a, b) => a.priority - b.priority);
}

const port = Number(process.env.PORT) || 3000;
const hostname = '0.0.0.0';

serve({ fetch: app.fetch, port, hostname }, () => {
  const lanList = getLanAddresses();
  console.log('');
  console.log('==========================================');
  console.log('  明日穿搭助手 已启动（阶段 4）');
  console.log(`  电脑访问: http://localhost:${port}`);
  if (lanList.length > 0) {
    for (const item of lanList) {
      console.log(`  手机访问 (${item.name}): http://${item.address}:${port}`);
    }
  } else {
    console.log(`  手机访问: http://<本机局域网IP>:${port}`);
  }
  console.log('==========================================');
  console.log('');
});
