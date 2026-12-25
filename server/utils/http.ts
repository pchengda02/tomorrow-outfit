import type fs from 'node:fs';
import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

export type ApiErrorCode =
  | 'BAD_REQUEST'
  | 'VALIDATION_ERROR'
  | 'INVALID_REQUEST'
  | 'INVALID_IMAGE'
  | 'IMAGE_TOO_LARGE'
  | 'PAYLOAD_TOO_LARGE'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'INTERNAL_ERROR'
  | 'UPSTREAM_ERROR'
  | 'WEATHER_UNAVAILABLE'
  | 'SERVICE_UNAVAILABLE'
  | 'AI_NOT_CONFIGURED'
  | 'AI_TIMEOUT'
  | 'AI_UPSTREAM_ERROR'
  | 'AI_PARSE_ERROR';

/** 统一 API 错误响应：包含标准 { code, message }，同时保留 ok: false 与 error 字段兼容旧调用方 */
export function apiError(
  c: Context,
  status: ContentfulStatusCode,
  code: ApiErrorCode,
  message: string,
) {
  return c.json(
    {
      ok: false,
      code,
      message,
      error: message,
    },
    status,
  );
}

/** 基于文件元信息生成强 ETag（零内容哈希开销，适合带 UUID/hash 的静态资源与图片） */
export function buildFileEtag(stat: fs.Stats): string {
  const sizeHex = stat.size.toString(16);
  const mtimeHex = Math.floor(stat.mtimeMs).toString(16);
  return `"${sizeHex}-${mtimeHex}"`;
}

function normalizeEtag(tag: string): string {
  return tag.trim().replace(/^W\//i, '');
}

/** 检查 If-None-Match 与 If-Modified-Since，判断是否可返回 304 Not Modified */
export function isNotModified(
  reqHeaders: { get(name: string): string | null | undefined },
  etag: string,
  mtimeMs: number,
): boolean {
  const ifNoneMatch = reqHeaders.get('if-none-match');
  if (ifNoneMatch) {
    const trimmed = ifNoneMatch.trim();
    if (trimmed === '*') return true;
    const normalizedCurrent = normalizeEtag(etag);
    const candidates = trimmed.split(',').map(normalizeEtag);
    return candidates.includes(normalizedCurrent);
  }

  const ifModifiedSince = reqHeaders.get('if-modified-since');
  if (ifModifiedSince) {
    const imsTime = Date.parse(ifModifiedSince);
    if (!Number.isNaN(imsTime)) {
      return Math.floor(mtimeMs / 1000) <= Math.floor(imsTime / 1000);
    }
  }

  return false;
}
