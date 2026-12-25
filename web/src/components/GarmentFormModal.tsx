import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  CloudRain,
  Flame,
  Image as ImageIcon,
  Loader2,
  Sparkles,
  Trash2,
  Wind,
  X,
} from 'lucide-react';
import {
  ApiError,
  recognizeGarment,
  type GarmentCategory,
  type GarmentColor,
  type GarmentItem,
  type GarmentStyle,
  type GarmentThickness,
} from '../api/client';
import {
  CATEGORY_OPTIONS,
  COLOR_OPTIONS,
  STYLE_OPTIONS,
  THICKNESS_OPTIONS,
  WARMTH_OPTIONS,
  buildAutoGarmentName,
  formatFileSize,
} from '../utils/garmentMeta';
import type { ProcessedGarmentImage } from '../utils/imageProcess';

export interface GarmentFormValues {
  name: string;
  sub_category: string;
  category: GarmentCategory;
  color: GarmentColor;
  thickness: GarmentThickness;
  warmth_level: number;
  style: GarmentStyle;
  is_windproof: boolean;
  is_waterproof: boolean;
  ai_raw_json?: string | null;
}

type AiRecognizeState = 'idle' | 'loading' | 'success' | 'unconfigured' | 'failed';

interface GarmentFormModalProps {
  mode: 'create' | 'edit';
  initialCategory?: GarmentCategory;
  processedImage?: ProcessedGarmentImage | null;
  garment?: GarmentItem | null;
  submitting: boolean;
  error: string | null;
  onClose: () => void;
  onRetakeCamera?: () => void;
  onPickAlbum?: () => void;
  onSubmit: (values: GarmentFormValues) => void;
  onDelete?: (id: string) => void;
}

export function GarmentFormModal({
  mode,
  initialCategory = 'top',
  processedImage,
  garment,
  submitting,
  error,
  onClose,
  onRetakeCamera,
  onPickAlbum,
  onSubmit,
  onDelete,
}: GarmentFormModalProps) {
  const [category, setCategory] = useState<GarmentCategory>(
    mode === 'edit' && garment ? garment.category : initialCategory,
  );
  const [color, setColor] = useState<GarmentColor>(
    mode === 'edit' && garment
      ? garment.color
      : (processedImage?.detectedColor ?? '黑'),
  );
  const [thickness, setThickness] = useState<GarmentThickness>(
    mode === 'edit' && garment ? garment.thickness : 'medium',
  );
  const [warmthLevel, setWarmthLevel] = useState<number>(
    mode === 'edit' && garment ? garment.warmth_level : 3,
  );
  const [warmthTouched, setWarmthTouched] = useState(mode === 'edit');
  const [style, setStyle] = useState<GarmentStyle>(
    mode === 'edit' && garment ? garment.style : 'commute',
  );
  const [isWindproof, setIsWindproof] = useState<boolean>(
    mode === 'edit' && garment ? garment.is_windproof : false,
  );
  const [isWaterproof, setIsWaterproof] = useState<boolean>(
    mode === 'edit' && garment ? garment.is_waterproof : false,
  );
  const [name, setName] = useState<string>(
    mode === 'edit' && garment ? garment.name : '',
  );
  const [subCategory, setSubCategory] = useState<string>(
    mode === 'edit' && garment ? (garment.sub_category ?? '') : '',
  );
  const [aiRawJson, setAiRawJson] = useState<string | null>(null);
  const [aiState, setAiState] = useState<AiRecognizeState>('idle');
  const [aiHint, setAiHint] = useState<string | null>(null);
  const [aiFilledFields, setAiFilledFields] = useState<Set<string>>(new Set());
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  // 记录用户在 AI 识别返回前手动改过的字段，避免覆盖手动选择
  const touchedFieldsRef = useRef<Set<string>>(new Set());
  const flashTimerRef = useRef<number | null>(null);

  const markTouched = (field: string) => {
    touchedFieldsRef.current.add(field);
  };

  useEffect(() => {
    return () => {
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
      }
    };
  }, []);

  // 新增模式下每次选图/重拍，重置本地主色预选并自动触发后台 AI 识图
  useEffect(() => {
    if (mode !== 'create' || !processedImage) return;

    touchedFieldsRef.current.clear();
    setColor(processedImage.detectedColor);
    setAiRawJson(null);
    setAiFilledFields(new Set());
    setAiState('loading');
    setAiHint('AI 正在扫描衣物款式、颜色与保暖等级…（可直接手动点选）');

    const controller = new AbortController();
    let cancelled = false;

    void (async () => {
      try {
        const result = await recognizeGarment(
          processedImage.blob,
          'garment.jpg',
          controller.signal,
        );
        if (cancelled) return;

        const touched = touchedFieldsRef.current;
        const filled = new Set<string>();

        if (!touched.has('category')) {
          setCategory(result.category);
          filled.add('category');
        }
        if (!touched.has('sub_category')) {
          setSubCategory(result.sub_category);
          if (result.sub_category) filled.add('name_group');
        }
        if (!touched.has('color')) {
          setColor(result.color);
          filled.add('color');
        }
        if (!touched.has('thickness')) {
          setThickness(result.thickness);
          filled.add('thickness');
        }
        if (!touched.has('warmth_level')) {
          setWarmthLevel(result.warmth_level);
          setWarmthTouched(true);
          filled.add('warmth_level');
        }
        if (!touched.has('style')) {
          setStyle(result.style);
          filled.add('style');
        }
        if (!touched.has('is_windproof')) {
          setIsWindproof(result.is_windproof);
          if (result.is_windproof) filled.add('protection');
        }
        if (!touched.has('is_waterproof')) {
          setIsWaterproof(result.is_waterproof);
          if (result.is_waterproof) filled.add('protection');
        }
        if (!touched.has('name')) {
          setName(result.name);
          if (result.name) filled.add('name_group');
        }

        setAiRawJson(result.ai_raw_json);
        setAiState('success');
        setAiFilledFields(filled);
        setAiHint(`AI 已自动填好 ${filled.size} 项标签，高亮区域可按需微调`);

        if (flashTimerRef.current !== null) {
          window.clearTimeout(flashTimerRef.current);
        }
        flashTimerRef.current = window.setTimeout(() => {
          setAiFilledFields(new Set());
        }, 2000);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;

        if (err instanceof ApiError && err.code === 'AI_NOT_CONFIGURED') {
          setAiState('unconfigured');
          setAiHint('未配置 AI 识图，已用本地主色预选，点选几下就能保存');
        } else {
          setAiState('failed');
          setAiHint('AI 暂未识别成功，已回退本地主色与手动点选');
        }
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [mode, processedImage]);

  const autoName = buildAutoGarmentName(color, category);
  const previewSrc =
    mode === 'create' ? processedImage?.previewUrl : garment?.image_url;

  const handleSelectThickness = (next: GarmentThickness) => {
    markTouched('thickness');
    setThickness(next);
    if (!warmthTouched) {
      const opt = THICKNESS_OPTIONS.find((item) => item.value === next);
      if (opt) setWarmthLevel(opt.suggestedWarmth);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit({
      name: name.trim(),
      sub_category: subCategory.trim(),
      category,
      color,
      thickness,
      warmth_level: warmthLevel,
      style,
      is_windproof: isWindproof,
      is_waterproof: isWaterproof,
      ai_raw_json: mode === 'create' ? aiRawJson : undefined,
    });
  };

  const sectionHighlightClass = (key: string) =>
    aiFilledFields.has(key)
      ? 'rounded-2xl p-2 -mx-2 animate-ai-flash'
      : 'rounded-2xl transition-colors';

  const chipSelectedClass =
    'border-mint-500 bg-mint-500 text-white shadow-sm dark:border-mint-400 dark:bg-mint-500';
  const chipIdleClass =
    'border-cream-200 bg-white text-ink-700 hover:border-mint-300 dark:border-night-border dark:bg-night-elevated dark:text-ink-200';

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-ink-950/55 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex max-h-[93vh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-cream-200/80 bg-cream-50 shadow-float dark:border-night-border dark:bg-night-surface dark:shadow-float-dark sm:rounded-3xl">
        {/* 顶部栏 */}
        <div className="flex items-center justify-between border-b border-cream-200/80 bg-white/80 px-5 py-3.5 backdrop-blur-md dark:border-night-border dark:bg-night-surface/90">
          <div>
            <h2 className="text-base font-extrabold text-ink-900 dark:text-ink-50">
              {mode === 'create' ? '录入新衣物' : '编辑衣物标签'}
            </h2>
            <p className="text-[11px] text-ink-500 dark:text-ink-400">
              {mode === 'create'
                ? '不打字也能保存，点选标签即可入柜'
                : '修改后立即生效，保留原图'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-cream-100 text-ink-600 transition-transform active:scale-90 disabled:opacity-50 dark:bg-night-elevated dark:text-ink-300"
            aria-label="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 表单滚动主体 */}
        <form
          id="garment-form"
          onSubmit={handleSubmit}
          className="flex-1 space-y-4 overflow-y-auto px-5 py-4"
        >
          {/* 照片预览大图 + AI 扫描动画 */}
          {previewSrc && (
            <div className="relative overflow-hidden rounded-3xl border border-cream-200 bg-ink-950/5 dark:border-night-border dark:bg-night-elevated">
              <div className="relative aspect-[16/10] w-full overflow-hidden bg-cream-100 dark:bg-night-elevated">
                <img
                  src={previewSrc}
                  alt="衣物预览"
                  className="h-full w-full object-contain bg-cream-100/80 dark:bg-night-bg"
                />

                {/* AI 识别中扫描光束动画 */}
                {mode === 'create' && aiState === 'loading' && (
                  <div className="pointer-events-none absolute inset-0 overflow-hidden bg-mint-950/15">
                    <div className="h-14 w-full animate-scan-line bg-gradient-to-b from-transparent via-mint-400/50 to-transparent" />
                    <div className="absolute inset-x-3 top-3 flex items-center justify-center">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-ink-950/75 px-3 py-1 text-[11px] font-semibold text-mint-200 backdrop-blur-md">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-mint-300" />
                        AI 正在识别衣物标签…
                      </span>
                    </div>
                  </div>
                )}

                {/* 左下角：压缩体积或编辑态信息 */}
                <div className="absolute bottom-2.5 left-2.5 flex flex-wrap items-center gap-1.5">
                  {mode === 'create' && processedImage ? (
                    <span className="rounded-full bg-ink-950/65 px-2.5 py-1 text-[10px] font-medium text-white backdrop-blur-md tabular-nums">
                      {formatFileSize(processedImage.originalSize)} →{' '}
                      {formatFileSize(processedImage.compressedSize)}
                    </span>
                  ) : (
                    garment && (
                      <span className="rounded-full bg-ink-950/65 px-2.5 py-1 text-[10px] font-medium text-white backdrop-blur-md">
                        {garment.name}
                      </span>
                    )
                  )}
                </div>

                {/* 右下角：重拍 / 换图悬浮按钮 */}
                {mode === 'create' && (onRetakeCamera || onPickAlbum) && (
                  <div className="absolute bottom-2.5 right-2.5 flex gap-1.5">
                    {onRetakeCamera && (
                      <button
                        type="button"
                        onClick={onRetakeCamera}
                        disabled={submitting}
                        className="inline-flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-ink-800 shadow-sm backdrop-blur-md transition-transform active:scale-95"
                      >
                        <Camera className="h-3 w-3" />
                        重拍
                      </button>
                    )}
                    {onPickAlbum && (
                      <button
                        type="button"
                        onClick={onPickAlbum}
                        disabled={submitting}
                        className="inline-flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-ink-800 shadow-sm backdrop-blur-md transition-transform active:scale-95"
                      >
                        <ImageIcon className="h-3 w-3" />
                        换图
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* AI 状态提示条 */}
          {mode === 'create' && aiHint && (
            <div
              className={`flex items-center gap-2 rounded-2xl border px-3.5 py-2.5 text-xs font-medium ${
                aiState === 'loading'
                  ? 'border-mint-200 bg-mint-50 text-mint-800 dark:border-mint-500/30 dark:bg-mint-900/35 dark:text-mint-200'
                  : aiState === 'success'
                    ? 'border-mint-300 bg-mint-50 text-mint-800 dark:border-mint-500/40 dark:bg-mint-900/40 dark:text-mint-200'
                    : 'border-cream-200 bg-white text-ink-600 dark:border-night-border dark:bg-night-elevated dark:text-ink-300'
              }`}
            >
              {aiState === 'loading' && (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-mint-600 dark:text-mint-300" />
              )}
              {aiState === 'success' && (
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-mint-600 dark:text-mint-300" />
              )}
              <span className="leading-snug">{aiHint}</span>
            </div>
          )}

          {error && (
            <div className="rounded-2xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-200">
              {error}
            </div>
          )}

          {/* 1. 品类 */}
          <section className={sectionHighlightClass('category')}>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold text-ink-800 dark:text-ink-100">
                品类
              </span>
              {aiFilledFields.has('category') && (
                <span className="text-[10px] font-semibold text-mint-600 dark:text-mint-300">
                  AI 已填
                </span>
              )}
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {CATEGORY_OPTIONS.map((opt) => {
                const selected = category === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      markTouched('category');
                      setCategory(opt.value);
                    }}
                    className={`rounded-2xl border py-2.5 text-xs font-semibold transition-all duration-150 active:scale-95 ${
                      selected ? chipSelectedClass : chipIdleClass
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </section>

          {/* 2. 主色 */}
          <section className={sectionHighlightClass('color')}>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold text-ink-800 dark:text-ink-100">
                主色
              </span>
              {aiFilledFields.has('color') ? (
                <span className="text-[10px] font-semibold text-mint-600 dark:text-mint-300">
                  AI 已填
                </span>
              ) : (
                mode === 'create' &&
                processedImage && (
                  <span className="text-[11px] text-mint-700 dark:text-mint-300">
                    预选「{processedImage.detectedColor}」
                  </span>
                )
              )}
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {COLOR_OPTIONS.map((opt) => {
                const selected = color === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      markTouched('color');
                      setColor(opt.value);
                    }}
                    className={`flex items-center justify-center gap-1 rounded-2xl border py-2 text-xs font-semibold transition-all duration-150 active:scale-95 ${
                      selected
                        ? 'border-mint-500 bg-mint-50 text-mint-800 ring-1 ring-mint-500 dark:border-mint-400 dark:bg-mint-900/45 dark:text-mint-100'
                        : chipIdleClass
                    }`}
                  >
                    <span
                      className={`h-3 w-3 shrink-0 rounded-full ${
                        opt.border ? 'border border-ink-300' : ''
                      }`}
                      style={{ background: opt.swatch }}
                    />
                    <span>{opt.value}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 3. 厚薄 */}
          <section className={sectionHighlightClass('thickness')}>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold text-ink-800 dark:text-ink-100">
                厚薄
              </span>
              {aiFilledFields.has('thickness') && (
                <span className="text-[10px] font-semibold text-mint-600 dark:text-mint-300">
                  AI 已填
                </span>
              )}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {THICKNESS_OPTIONS.map((opt) => {
                const selected = thickness === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => handleSelectThickness(opt.value)}
                    className={`rounded-2xl border py-2.5 text-xs font-semibold transition-all duration-150 active:scale-95 ${
                      selected ? chipSelectedClass : chipIdleClass
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </section>

          {/* 4. 保暖等级 */}
          <section className={sectionHighlightClass('warmth_level')}>
            <div className="mb-2 flex items-center justify-between">
              <span className="inline-flex items-center gap-1 text-xs font-bold text-ink-800 dark:text-ink-100">
                <Flame className="h-3.5 w-3.5 text-warm-500" />
                保暖等级（1 最薄 ～ 5 最暖）
              </span>
              <span className="text-xs font-extrabold text-mint-700 tabular-nums dark:text-mint-300">
                {warmthLevel} 级
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {WARMTH_OPTIONS.map((opt) => {
                const selected = warmthLevel === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      markTouched('warmth_level');
                      setWarmthTouched(true);
                      setWarmthLevel(opt.value);
                    }}
                    className={`flex flex-col items-center rounded-2xl border py-2.5 transition-all duration-150 active:scale-95 ${
                      selected ? chipSelectedClass : chipIdleClass
                    }`}
                  >
                    <span className="text-sm font-extrabold leading-none tabular-nums">
                      {opt.value}
                    </span>
                    <span
                      className={`mt-1 text-[10px] leading-none ${
                        selected ? 'text-mint-50' : 'text-ink-400'
                      }`}
                    >
                      {opt.shortLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 5. 风格 */}
          <section className={sectionHighlightClass('style')}>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold text-ink-800 dark:text-ink-100">
                风格
              </span>
              {aiFilledFields.has('style') && (
                <span className="text-[10px] font-semibold text-mint-600 dark:text-mint-300">
                  AI 已填
                </span>
              )}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {STYLE_OPTIONS.map((opt) => {
                const selected = style === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      markTouched('style');
                      setStyle(opt.value);
                    }}
                    className={`rounded-2xl border py-2.5 text-xs font-semibold transition-all duration-150 active:scale-95 ${
                      selected ? chipSelectedClass : chipIdleClass
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </section>

          {/* 6. 防风 / 防水 */}
          <section className={sectionHighlightClass('protection')}>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold text-ink-800 dark:text-ink-100">
                防护特性（可多选）
              </span>
              {aiFilledFields.has('protection') && (
                <span className="text-[10px] font-semibold text-mint-600 dark:text-mint-300">
                  AI 已填
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  markTouched('is_windproof');
                  setIsWindproof((v) => !v);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-2xl border py-2.5 text-xs font-semibold transition-all duration-150 active:scale-95 ${
                  isWindproof
                    ? 'border-mint-500 bg-mint-50 text-mint-800 dark:border-mint-400 dark:bg-mint-900/45 dark:text-mint-100'
                    : chipIdleClass
                }`}
              >
                <Wind className="h-4 w-4" />
                <span>防风</span>
                {isWindproof && <Check className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  markTouched('is_waterproof');
                  setIsWaterproof((v) => !v);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-2xl border py-2.5 text-xs font-semibold transition-all duration-150 active:scale-95 ${
                  isWaterproof
                    ? 'border-sky-500 bg-sky-50 text-sky-800 dark:border-sky-400 dark:bg-sky-500/20 dark:text-sky-100'
                    : chipIdleClass
                }`}
              >
                <CloudRain className="h-4 w-4" />
                <span>防水 / 耐雨</span>
                {isWaterproof && <Check className="h-3.5 w-3.5" />}
              </button>
            </div>
          </section>

          {/* 7. 名称与细分品类（可选） */}
          <section className={sectionHighlightClass('name_group')}>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="garment-name-input"
                  className="mb-1.5 block text-xs font-bold text-ink-800 dark:text-ink-100"
                >
                  名称（选填）
                </label>
                <input
                  id="garment-name-input"
                  type="text"
                  maxLength={40}
                  value={name}
                  onChange={(e) => {
                    markTouched('name');
                    setName(e.target.value);
                  }}
                  placeholder={`不填自动：${autoName}`}
                  className="w-full rounded-2xl border border-cream-200 bg-white px-3.5 py-2.5 text-sm text-ink-900 placeholder:text-ink-400 focus:border-mint-500 focus:outline-none dark:border-night-border dark:bg-night-elevated dark:text-ink-50 dark:placeholder:text-ink-400"
                />
              </div>

              <div>
                <label
                  htmlFor="garment-subcategory-input"
                  className="mb-1.5 block text-xs font-bold text-ink-800 dark:text-ink-100"
                >
                  细分品类（选填）
                </label>
                <input
                  id="garment-subcategory-input"
                  type="text"
                  maxLength={30}
                  value={subCategory}
                  onChange={(e) => {
                    markTouched('sub_category');
                    setSubCategory(e.target.value);
                  }}
                  placeholder="羽绒服 / 卫衣 / 牛仔裤"
                  className="w-full rounded-2xl border border-cream-200 bg-white px-3.5 py-2.5 text-sm text-ink-900 placeholder:text-ink-400 focus:border-mint-500 focus:outline-none dark:border-night-border dark:bg-night-elevated dark:text-ink-50 dark:placeholder:text-ink-400"
                />
              </div>
            </div>
          </section>

          {/* 编辑模式：删除确认区 */}
          {mode === 'edit' && garment && onDelete && (
            <section className="pt-1">
              {!confirmingDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmingDelete(true)}
                  disabled={submitting}
                  className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-red-200/80 bg-red-50/70 py-2.5 text-xs font-semibold text-red-600 transition-transform active:scale-[0.98] disabled:opacity-50 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>删除这件衣物</span>
                </button>
              ) : (
                <div className="rounded-2xl border border-red-200 bg-red-50 p-3.5 dark:border-red-500/35 dark:bg-red-500/15">
                  <p className="text-xs font-semibold text-red-700 dark:text-red-200">
                    确定删除「{garment.name}」吗？对应照片也会一起删掉，无法恢复。
                  </p>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmingDelete(false)}
                      disabled={submitting}
                      className="flex-1 rounded-xl border border-cream-200 bg-white py-2 text-xs font-semibold text-ink-600 transition-transform active:scale-95 dark:border-night-border dark:bg-night-elevated dark:text-ink-200"
                    >
                      先不删
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(garment.id)}
                      disabled={submitting}
                      className="flex-1 rounded-xl bg-red-600 py-2 text-xs font-semibold text-white transition-transform active:scale-95 disabled:opacity-60"
                    >
                      确认删除
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}
        </form>

        {/* 吸底保存按钮栏 */}
        <div className="border-t border-cream-200/80 bg-white/90 px-5 pt-3 backdrop-blur-md safe-bottom dark:border-night-border dark:bg-night-surface/95">
          <button
            type="submit"
            form="garment-form"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-mint-500 to-mint-600 py-3.5 text-sm font-bold text-white shadow-glow-mint transition-transform duration-200 ease-spring active:scale-[0.98] disabled:opacity-60"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>
              {submitting
                ? '正在保存...'
                : mode === 'create'
                  ? `保存到衣柜（${name.trim() || autoName}）`
                  : '保存修改'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
