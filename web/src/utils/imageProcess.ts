import type { GarmentColor } from '../api/client';

export interface ProcessedGarmentImage {
  blob: Blob;
  thumbBlob: Blob;
  previewUrl: string;
  width: number;
  height: number;
  originalSize: number;
  compressedSize: number;
  thumbSize: number;
  detectedColor: GarmentColor;
}

const MAX_EDGE = 1280;
const JPEG_QUALITY = 0.82;
const THUMB_MAX_EDGE = 400;
const THUMB_JPEG_QUALITY = 0.76;
const SAMPLE_SIZE = 64;

function loadImageFromSrc(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('无法读取该图片，请重新拍照或选择其他图片'));
    img.src = src;
  });
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  const objectUrl = URL.createObjectURL(file);
  return loadImageFromSrc(objectUrl).finally(() => {
    URL.revokeObjectURL(objectUrl);
  });
}

function renderResizedJpeg(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  maxEdge: number,
  quality: number,
): Promise<{ canvas: HTMLCanvasElement; blob: Blob; width: number; height: number }> {
  const scale = Math.min(1, maxEdge / Math.max(srcW, srcH));
  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return Promise.reject(new Error('浏览器不支持 Canvas 图片处理'));
  }

  // 填充白底，避免透明 PNG 转 JPEG 时背景变黑
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(source, 0, 0, targetW, targetH);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (result) => {
        if (!result) {
          reject(new Error('图片压缩失败，请重试'));
          return;
        }
        resolve({ canvas, blob: result, width: targetW, height: targetH });
      },
      'image/jpeg',
      quality,
    );
  });
}

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;

  let h = 0;
  if (delta > 0) {
    if (max === rn) {
      h = 60 * (((gn - bn) / delta) % 6);
    } else if (max === gn) {
      h = 60 * ((bn - rn) / delta + 2);
    } else {
      h = 60 * ((rn - gn) / delta + 4);
    }
    if (h < 0) h += 360;
  }

  const s = max === 0 ? 0 : delta / max;
  const v = max;
  return [h, s, v];
}

/** 将单像素 RGB 映射到衣柜 10 种颜色枚举 */
function classifyPixelColor(r: number, g: number, b: number): GarmentColor {
  const [h, s, v] = rgbToHsv(r, g, b);

  // 极暗 -> 黑（深蓝相保留给藏青）
  if (v < 0.22) {
    if (h >= 195 && h <= 255 && s >= 0.35 && v >= 0.14) {
      return '藏青';
    }
    return '黑';
  }

  // 低饱和度的消色系：白 / 灰 / 偏深黑
  if (s < 0.14) {
    if (v >= 0.78) return '白';
    if (v <= 0.3) return '黑';
    return '灰';
  }

  // 略带暖色偏白（如自然光下米白/纯白）
  if (s < 0.18 && v >= 0.86) {
    return '白';
  }

  // 蓝色系：深蓝 -> 藏青，中亮蓝 -> 蓝
  if (h >= 190 && h <= 258) {
    if (v < 0.48) return '藏青';
    return '蓝';
  }

  // 绿色系：偏暗/橄榄/军绿
  if (h >= 65 && h <= 165) {
    if (v < 0.66 || s < 0.58) return '军绿';
    return '其他';
  }

  // 红/酒红/砖红
  if (h <= 15 || h >= 338) {
    if (v < 0.28 && s < 0.4) return '棕';
    return '红';
  }

  // 棕 / 卡其（暖黄橙褐区间）
  if (h > 15 && h < 65) {
    if (v < 0.52) return '棕';
    if (s <= 0.55 && h >= 24 && h <= 58) return '卡其';
    if (h <= 32 && v < 0.68) return '棕';
    if (s <= 0.62 && v >= 0.52) return '卡其';
    return '其他';
  }

  // 蓝绿偏青
  if (h > 165 && h < 190) {
    return v < 0.48 ? '藏青' : '蓝';
  }

  return '其他';
}

/**
 * 在小尺寸 Canvas 上采样画面中心 56% 区域（避开四周背景），
 * 按中心距离加权投票选出主色枚举，避免多色平均成灰色。
 */
function extractDominantColor(source: CanvasImageSource, srcW: number, srcH: number): GarmentColor {
  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = SAMPLE_SIZE;
  sampleCanvas.height = SAMPLE_SIZE;
  const ctx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return '黑';

  ctx.drawImage(source, 0, 0, srcW, srcH, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
  const { data } = ctx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE);

  const start = Math.floor(SAMPLE_SIZE * 0.22);
  const end = Math.ceil(SAMPLE_SIZE * 0.78);
  const center = (SAMPLE_SIZE - 1) / 2;
  const maxDist = Math.hypot(end - center, end - center) || 1;

  const scores: Record<GarmentColor, number> = {
    黑: 0,
    白: 0,
    灰: 0,
    藏青: 0,
    卡其: 0,
    棕: 0,
    军绿: 0,
    蓝: 0,
    红: 0,
    其他: 0,
  };

  for (let y = start; y < end; y++) {
    for (let x = start; x < end; x++) {
      const idx = (y * SAMPLE_SIZE + x) * 4;
      const alpha = data[idx + 3];
      if (alpha < 128) continue;

      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const color = classifyPixelColor(r, g, b);

      const dist = Math.hypot(x - center, y - center) / maxDist;
      const weight = 1 - 0.55 * dist;
      scores[color] += weight;
    }
  }

  let bestColor: GarmentColor = '黑';
  let bestScore = -1;
  (Object.keys(scores) as GarmentColor[]).forEach((c) => {
    if (scores[c] > bestScore) {
      bestScore = scores[c];
      bestColor = c;
    }
  });

  return bestColor;
}

/**
 * 浏览器端 Canvas 压缩（原图长边 ≤ 1280，缩略图长边 ≤ 400）+ 主色提取
 */
export async function processGarmentImage(
  file: File,
): Promise<ProcessedGarmentImage> {
  const img = await loadImageElement(file);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) {
    throw new Error('图片尺寸异常，请重新拍照或选图');
  }

  const main = await renderResizedJpeg(img, srcW, srcH, MAX_EDGE, JPEG_QUALITY);
  const detectedColor = extractDominantColor(main.canvas, main.width, main.height);
  const thumb = await renderResizedJpeg(
    main.canvas,
    main.width,
    main.height,
    THUMB_MAX_EDGE,
    THUMB_JPEG_QUALITY,
  );

  const previewUrl = URL.createObjectURL(main.blob);

  return {
    blob: main.blob,
    thumbBlob: thumb.blob,
    previewUrl,
    width: main.width,
    height: main.height,
    originalSize: file.size,
    compressedSize: main.blob.size,
    thumbSize: thumb.blob.size,
    detectedColor,
  };
}

/** 根据已上传原图 URL 在浏览器端生成 ≤400px 缩略图（用于存量衣物自动静默回填） */
export async function generateThumbnailFromUrl(imageUrl: string): Promise<Blob> {
  const img = await loadImageFromSrc(imageUrl);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) {
    throw new Error('无法读取原图尺寸');
  }
  const thumb = await renderResizedJpeg(
    img,
    srcW,
    srcH,
    THUMB_MAX_EDGE,
    THUMB_JPEG_QUALITY,
  );
  return thumb.blob;
}
