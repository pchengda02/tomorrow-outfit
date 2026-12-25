import type {
  GarmentCategory,
  GarmentColor,
  GarmentStyle,
  GarmentThickness,
} from '../api/client';

export const CATEGORY_OPTIONS: Array<{
  value: GarmentCategory;
  label: string;
}> = [
  { value: 'outer', label: '外套' },
  { value: 'top', label: '内搭' },
  { value: 'bottom', label: '下装' },
  { value: 'shoes', label: '鞋' },
  { value: 'accessory', label: '配饰' },
];

export const CATEGORY_LABEL_MAP: Record<GarmentCategory, string> = {
  outer: '外套',
  top: '内搭',
  bottom: '下装',
  shoes: '鞋',
  accessory: '配饰',
};

export const COLOR_OPTIONS: Array<{
  value: GarmentColor;
  swatch: string;
  border?: boolean;
}> = [
  { value: '黑', swatch: '#1e293b' },
  { value: '白', swatch: '#ffffff', border: true },
  { value: '灰', swatch: '#94a3b8' },
  { value: '藏青', swatch: '#1e3a5f' },
  { value: '卡其', swatch: '#d6c29f' },
  { value: '棕', swatch: '#7c4a2d' },
  { value: '军绿', swatch: '#556b45' },
  { value: '蓝', swatch: '#3b82f6' },
  { value: '红', swatch: '#dc2626' },
  { value: '其他', swatch: 'conic-gradient(#f59e0b, #ec4899, #8b5cf6, #10b981, #f59e0b)' },
];

export const COLOR_SWATCH_MAP: Record<GarmentColor, string> = {
  黑: '#1e293b',
  白: '#ffffff',
  灰: '#94a3b8',
  藏青: '#1e3a5f',
  卡其: '#d6c29f',
  棕: '#7c4a2d',
  军绿: '#556b45',
  蓝: '#3b82f6',
  红: '#dc2626',
  其他: '#a855f7',
};

export const THICKNESS_OPTIONS: Array<{
  value: GarmentThickness;
  label: string;
  suggestedWarmth: number;
}> = [
  { value: 'thin', label: '薄', suggestedWarmth: 2 },
  { value: 'medium', label: '中', suggestedWarmth: 3 },
  { value: 'thick', label: '厚', suggestedWarmth: 4 },
];

export const THICKNESS_LABEL_MAP: Record<GarmentThickness, string> = {
  thin: '薄款',
  medium: '适中',
  thick: '厚款',
};

export const WARMTH_OPTIONS: Array<{
  value: number;
  shortLabel: string;
}> = [
  { value: 1, shortLabel: '夏薄' },
  { value: 2, shortLabel: '春秋' },
  { value: 3, shortLabel: '常规' },
  { value: 4, shortLabel: '偏厚' },
  { value: 5, shortLabel: '深冬' },
];

export const STYLE_OPTIONS: Array<{
  value: GarmentStyle;
  label: string;
}> = [
  { value: 'commute', label: '通勤' },
  { value: 'casual', label: '休闲' },
  { value: 'sport', label: '运动' },
];

export const STYLE_LABEL_MAP: Record<GarmentStyle, string> = {
  commute: '通勤',
  casual: '休闲',
  sport: '运动',
};

export function buildAutoGarmentName(
  color: GarmentColor,
  category: GarmentCategory,
): string {
  return `${color}${CATEGORY_LABEL_MAP[category]}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
