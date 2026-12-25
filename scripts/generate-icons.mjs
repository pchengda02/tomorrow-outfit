/**
 * 纯 Node.js（零依赖）生成 PWA 图标 PNG 文件。
 * 运行方式：node scripts/generate-icons.mjs
 *
 * 输出：
 * - web/public/icons/icon-192.png (192x192)
 * - web/public/icons/icon-512.png (512x512)
 * - web/public/icons/apple-touch-icon.png (180x180)
 *
 * 设计：
 * - 全铺不透明蓝色渐变底（无透明像素，适配 iOS 主屏圆角与 Android maskable 裁切）
 * - 主体元素（白色 T 恤 + 右上角金色太阳）全部放在中心安全区内，四周留足边距
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '..', 'web', 'public', 'icons');

const ICONS = [
  { name: 'icon-192.png', size: 192 },
  { name: 'icon-512.png', size: 512 },
  { name: 'apple-touch-icon.png', size: 180 },
];

// ---- PNG 编码（纯 Node + zlib，24-bit RGB 不透明）----

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePngRgb(width, height, rgbData) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth: 8
  ihdr[9] = 2; // color type: 2 (Truecolor RGB, no alpha)
  ihdr[10] = 0; // compression: deflate
  ihdr[11] = 0; // filter: adaptive
  ihdr[12] = 0; // interlace: none

  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type 0 (None)
    rgbData.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---- SDF 几何与着色 ----

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

function blendColor(dst, src, alpha) {
  const a = clamp(alpha, 0, 1);
  return [
    mix(dst[0], src[0], a),
    mix(dst[1], src[1], a),
    mix(dst[2], src[2], a),
  ];
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const denom = bax * bax + bay * bay;
  const h = denom > 0 ? clamp((pax * bax + pay * bay) / denom, 0, 1) : 0;
  const dx = pax - bax * h;
  const dy = pay - bay * h;
  return Math.hypot(dx, dy);
}

function sdPolygon(px, py, pts) {
  let d = Infinity;
  let inside = false;
  const n = pts.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    const seg = sdSegment(px, py, xj, yj, xi, yi);
    if (seg < d) d = seg;
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside ? -d : d;
}

// T 恤主体轮廓（全部位于 maskable 80% 安全圆内）
const SHIRT_CX = 0.465;
const SHIRT_POLY = [
  [SHIRT_CX + 0.072, 0.355], // 右领口
  [SHIRT_CX + 0.145, 0.365], // 右肩
  [SHIRT_CX + 0.242, 0.455], // 右袖外上
  [SHIRT_CX + 0.196, 0.548], // 右袖口下
  [SHIRT_CX + 0.145, 0.516], // 右腋下
  [SHIRT_CX + 0.145, 0.762], // 右下摆
  [SHIRT_CX - 0.145, 0.762], // 左下摆
  [SHIRT_CX - 0.145, 0.516], // 左腋下
  [SHIRT_CX - 0.196, 0.548], // 左袖口下
  [SHIRT_CX - 0.242, 0.455], // 左袖外上
  [SHIRT_CX - 0.145, 0.365], // 左肩
  [SHIRT_CX - 0.072, 0.355], // 左领口
];

const SUN_CX = 0.645;
const SUN_CY = 0.345;
const SUN_R = 0.088;
const SUN_RAYS = Array.from({ length: 8 }, (_, idx) => {
  const angle = (idx * Math.PI) / 4;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return {
    ax: SUN_CX + cos * 0.120,
    ay: SUN_CY + sin * 0.120,
    bx: SUN_CX + cos * 0.150,
    by: SUN_CY + sin * 0.150,
  };
});

function sdShirt(u, v) {
  // 轻微圆角化多边形边缘
  const body = sdPolygon(u, v, SHIRT_POLY) - 0.016;
  // 圆领挖空
  const nx = (u - SHIRT_CX) / 0.078;
  const ny = (v - 0.342) / 0.068;
  const neck = (Math.hypot(nx, ny) - 1.0) * 0.068;
  return Math.max(body, -neck);
}

function samplePixel(u, v, aaWidth) {
  // 1. 背景：从晴空蓝到深海蓝的顺滑对角渐变
  const gradT = clamp(0.42 * u + 0.58 * v, 0, 1);
  let color = [
    mix(59, 29, gradT),   // #3b82f6 -> #1d4ed8
    mix(130, 78, gradT),
    mix(246, 216, gradT),
  ];

  // 右上角太阳柔和光晕
  const sunDist = Math.hypot(u - SUN_CX, v - SUN_CY);
  const skyGlow = Math.exp(-(sunDist * sunDist) / 0.085) * 0.24;
  color = blendColor(color, [147, 197, 253], skyGlow);

  // 2. 太阳光芒（8 道圆头光线）
  let rayDist = Infinity;
  for (const ray of SUN_RAYS) {
    const d = sdSegment(u, v, ray.ax, ray.ay, ray.bx, ray.by) - 0.0135;
    if (d < rayDist) rayDist = d;
  }
  const rayAlpha = 1 - smoothstep(-aaWidth, aaWidth, rayDist);
  if (rayAlpha > 0) {
    color = blendColor(color, [253, 224, 71], rayAlpha); // #fde047
  }

  // 3. 太阳圆盘（暖黄到金橙渐变）
  const sunBodyDist = sunDist - SUN_R;
  const sunAlpha = 1 - smoothstep(-aaWidth, aaWidth, sunBodyDist);
  if (sunAlpha > 0) {
    const sunGrad = clamp((u - (SUN_CX - SUN_R) + (v - (SUN_CY - SUN_R))) / (SUN_R * 4), 0, 1);
    const sunColor = [
      mix(254, 245, sunGrad), // #fef08a -> #f59e0b
      mix(240, 158, sunGrad),
      mix(138, 11, sunGrad),
    ];
    color = blendColor(color, sunColor, sunAlpha);
  }

  // 4. T 恤柔和投影（增加层次感，避免白色贴边发平）
  const shadowDist = sdShirt(u - 0.004, v - 0.022);
  const shadowAlpha = (1 - smoothstep(-0.008, 0.036, shadowDist)) * 0.28;
  if (shadowAlpha > 0) {
    color = blendColor(color, [15, 23, 66], shadowAlpha);
  }

  // 5. 白色 T 恤主体
  const shirtDist = sdShirt(u, v);
  const shirtAlpha = 1 - smoothstep(-aaWidth, aaWidth, shirtDist);
  if (shirtAlpha > 0) {
    const shirtGrad = clamp((v - 0.35) / 0.45, 0, 1);
    let shirtColor = [
      mix(255, 238, shirtGrad),
      mix(255, 242, shirtGrad),
      mix(255, 255, shirtGrad),
    ];

    // 领口内沿一圈细腻罗纹边，让 T 恤特征更清晰
    const nx = (u - SHIRT_CX) / 0.078;
    const ny = (v - 0.342) / 0.068;
    const neckEdgeDist = Math.abs((Math.hypot(nx, ny) - 1.0) * 0.068 - 0.011);
    if (v > 0.342 && v < 0.435) {
      const collarRim = (1 - smoothstep(0.005, 0.012, neckEdgeDist)) * 0.45;
      shirtColor = blendColor(shirtColor, [191, 219, 254], collarRim);
    }

    color = blendColor(color, shirtColor, shirtAlpha);
  }

  return color;
}

function renderIcon(size) {
  const ss = 4; // 4x4 超采样抗锯齿
  const rgb = Buffer.alloc(size * size * 3);
  const aaWidth = 0.75 / size;
  const invSamples = 1 / (ss * ss);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = 0; sy < ss; sy++) {
        const v = (y + (sy + 0.5) / ss) / size;
        for (let sx = 0; sx < ss; sx++) {
          const u = (x + (sx + 0.5) / ss) / size;
          const [sr, sg, sb] = samplePixel(u, v, aaWidth);
          r += sr;
          g += sg;
          b += sb;
        }
      }
      const idx = (y * size + x) * 3;
      rgb[idx] = Math.round(clamp(r * invSamples, 0, 255));
      rgb[idx + 1] = Math.round(clamp(g * invSamples, 0, 255));
      rgb[idx + 2] = Math.round(clamp(b * invSamples, 0, 255));
    }
  }

  return encodePngRgb(size, size, rgb);
}

fs.mkdirSync(OUT_DIR, { recursive: true });

for (const icon of ICONS) {
  const png = renderIcon(icon.size);
  const outPath = path.join(OUT_DIR, icon.name);
  fs.writeFileSync(outPath, png);
  console.log(`已生成 ${path.relative(process.cwd(), outPath)} (${icon.size}x${icon.size}, ${png.length} bytes)`);
}
