import {
  Check,
  CheckCircle2,
  CloudRain,
  Flame,
  Snowflake,
  Umbrella,
  Wind,
} from 'lucide-react';
import type {
  GarmentCategory,
  GarmentItem,
  OutfitFeedbackType,
  OutfitRecommendationItem,
} from '../api/client';

interface OutfitCardProps {
  outfit: OutfitRecommendationItem;
  index: number;
  tempOffset: number;
  selecting: boolean;
  submittingFeedback: boolean;
  notice?: string;
  onSelect: (id: string) => void;
  onFeedback: (id: string, type: OutfitFeedbackType) => void;
}

const CATEGORY_SHORT_LABELS: Record<GarmentCategory, string> = {
  outer: '外套',
  top: '内搭',
  bottom: '下装',
  shoes: '鞋',
  accessory: '配饰',
};

const FEEDBACK_OPTIONS: Array<{
  type: OutfitFeedbackType;
  label: string;
  activeClass: string;
}> = [
  {
    type: 'worn',
    label: '穿了正好',
    activeClass:
      'border-mint-500 bg-mint-500 text-white shadow-glow-mint dark:border-mint-400 dark:bg-mint-500',
  },
  {
    type: 'too_cold',
    label: '太冷',
    activeClass:
      'border-sky-500 bg-sky-500 text-white shadow-sm dark:border-sky-400 dark:bg-sky-500',
  },
  {
    type: 'too_hot',
    label: '太热',
    activeClass:
      'border-warm-500 bg-warm-500 text-white shadow-glow-warm dark:border-warm-400 dark:bg-warm-500',
  },
];

function feedbackLabel(type: OutfitFeedbackType): string {
  if (type === 'worn') return '穿了正好';
  if (type === 'too_cold') return '太冷';
  return '太热';
}

function formatTempOffsetPlain(offset: number): string {
  if (offset < 0) return `你比一般人怕冷 ${Math.abs(offset)}°C`;
  if (offset > 0) return `你比一般人耐寒 ${offset}°C`;
  return '当前为标准体感（未偏移）';
}

function buildOutfitGarmentList(outfit: OutfitRecommendationItem): Array<{
  slotLabel: string;
  garment: GarmentItem;
}> {
  const list: Array<{ slotLabel: string; garment: GarmentItem }> = [];
  if (outfit.items.outer) {
    list.push({ slotLabel: CATEGORY_SHORT_LABELS.outer, garment: outfit.items.outer });
  }
  list.push({ slotLabel: CATEGORY_SHORT_LABELS.top, garment: outfit.items.top });
  list.push({ slotLabel: CATEGORY_SHORT_LABELS.bottom, garment: outfit.items.bottom });
  list.push({ slotLabel: CATEGORY_SHORT_LABELS.shoes, garment: outfit.items.shoes });
  if (outfit.items.accessory) {
    list.push({
      slotLabel: CATEGORY_SHORT_LABELS.accessory,
      garment: outfit.items.accessory,
    });
  }
  return list;
}

function ScoreRing({ score }: { score: number }) {
  const clamped = Math.max(0, Math.min(100, score));
  const size = 48;
  const stroke = 4.2;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - clamped / 100);

  const ringColor =
    clamped >= 85
      ? '#1F9E84'
      : clamped >= 70
        ? '#3B82F6'
        : '#EA7624';

  const textClass =
    clamped >= 85
      ? 'text-mint-700 dark:text-mint-300'
      : clamped >= 70
        ? 'text-blue-600 dark:text-sky-300'
        : 'text-warm-600 dark:text-warm-300';

  return (
    <div
      className="relative flex h-12 w-12 shrink-0 items-center justify-center"
      aria-label={`推荐得分 ${score} 分`}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={stroke}
          className="stroke-cream-200 dark:stroke-night-border"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={ringColor}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="transition-[stroke-dashoffset] duration-500 ease-spring"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className={`text-sm font-extrabold tabular-nums ${textClass}`}>
          {score}
        </span>
        <span className="mt-0.5 text-[9px] font-medium text-ink-400">分</span>
      </div>
    </div>
  );
}

export function OutfitCard({
  outfit,
  index,
  tempOffset,
  selecting,
  submittingFeedback,
  notice,
  onSelect,
  onFeedback,
}: OutfitCardProps) {
  const garmentSlots = buildOutfitGarmentList(outfit);

  return (
    <article
      className={`rounded-3xl border p-4 transition-all duration-300 ease-spring ${
        outfit.is_selected
          ? 'border-mint-500 bg-gradient-to-b from-mint-50/65 to-white shadow-card ring-2 ring-mint-500/25 dark:border-mint-400/80 dark:from-mint-950/60 dark:to-night-surface dark:shadow-card-dark dark:ring-mint-400/20'
          : 'border-cream-200/90 bg-white shadow-card dark:border-night-border dark:bg-night-surface dark:shadow-card-dark'
      }`}
    >
      {/* 头部：方案序号 + 已选对勾徽章 + SVG 分数圆环 */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold ${
              index === 0
                ? 'bg-warm-100 text-warm-600 dark:bg-warm-500/20 dark:text-warm-300'
                : 'bg-cream-100 text-ink-700 dark:bg-night-elevated dark:text-ink-200'
            }`}
          >
            {index === 0 ? '方案 1 · 推荐首选' : `方案 ${index + 1}`}
          </span>
          {outfit.is_selected && (
            <span className="inline-flex animate-pop-in items-center gap-1 rounded-full bg-mint-500 px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm">
              <Check className="h-3 w-3" strokeWidth={2.6} />
              就穿这套
            </span>
          )}
        </div>
        <ScoreRing score={outfit.score} />
      </div>

      {/* 单品照片横排大图 */}
      <div className="no-scrollbar -mx-1 mt-3.5 flex gap-2.5 overflow-x-auto px-1 pb-1">
        {garmentSlots.map(({ slotLabel, garment }) => (
          <div
            key={garment.id}
            className="w-[106px] shrink-0 overflow-hidden rounded-2xl border border-cream-200/80 bg-cream-50 dark:border-night-border dark:bg-night-elevated"
          >
            <div className="relative aspect-[4/5] w-full overflow-hidden bg-cream-100 dark:bg-night-elevated">
              <img
                src={garment.thumb_url || garment.image_url}
                alt={garment.name}
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover"
              />
              {/* 品类标签 */}
              <span className="absolute left-1.5 top-1.5 rounded-full bg-ink-950/65 px-2 py-0.5 text-[10px] font-medium text-white backdrop-blur-sm">
                {slotLabel}
              </span>
              {/* 防护微标 */}
              {(garment.is_windproof || garment.is_waterproof) && (
                <div className="absolute right-1.5 top-1.5 flex gap-1">
                  {garment.is_windproof && (
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white/85 text-mint-700 shadow-sm">
                      <Wind className="h-2.5 w-2.5" />
                    </span>
                  )}
                  {garment.is_waterproof && (
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white/85 text-sky-600 shadow-sm">
                      <CloudRain className="h-2.5 w-2.5" />
                    </span>
                  )}
                </div>
              )}
              {/* 底部渐变遮罩叠名称 + 保暖等级 */}
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink-950/85 via-ink-950/45 to-transparent px-2 pb-1.5 pt-6">
                <p className="truncate text-[11px] font-semibold text-white">
                  {garment.name}
                </p>
                <div className="mt-0.5 flex items-center gap-1 text-[10px] text-white/85 tabular-nums">
                  <Flame className="h-2.5 w-2.5 text-warm-300" />
                  <span>保暖 {garment.warmth_level} 级</span>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* 推荐理由引言样式 */}
      <blockquote className="mt-3.5 rounded-2xl border-l-[3px] border-mint-500 bg-cream-50/90 px-3.5 py-2.5 text-xs leading-relaxed text-ink-700 dark:border-mint-400 dark:bg-night-elevated/75 dark:text-ink-200">
        <p>{outfit.reason}</p>
        {outfit.rain_tip && (
          <p className="mt-1.5 flex items-start gap-1.5 text-[11px] font-medium text-sky-700 dark:text-sky-300">
            <Umbrella className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{outfit.rain_tip}</span>
          </p>
        )}
      </blockquote>

      {/* 主操作：就穿这套 / 选中态反馈区 */}
      <div className="mt-3.5">
        {!outfit.is_selected ? (
          <button
            type="button"
            disabled={selecting}
            onClick={() => onSelect(outfit.id)}
            className="flex w-full items-center justify-center gap-1.5 rounded-2xl bg-gradient-to-r from-mint-500 to-mint-600 px-4 py-3 text-sm font-semibold text-white shadow-glow-mint transition-all duration-200 ease-spring active:scale-[0.98] disabled:opacity-60"
          >
            <Check className="h-4 w-4" strokeWidth={2.5} />
            <span>{selecting ? '正在记录...' : '就穿这套'}</span>
          </button>
        ) : (
          <div className="space-y-2.5 rounded-2xl border border-mint-200/80 bg-mint-50/75 p-3 dark:border-mint-500/30 dark:bg-mint-950/45">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-mint-900 dark:text-mint-100">
                已定这套 · 明天穿完回来告诉我冷不冷
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {FEEDBACK_OPTIONS.map((opt) => {
                const isActive = outfit.feedback?.feedback_type === opt.type;
                return (
                  <button
                    key={opt.type}
                    type="button"
                    disabled={submittingFeedback}
                    onClick={() => onFeedback(outfit.id, opt.type)}
                    className={`inline-flex items-center justify-center gap-1 rounded-xl border px-2 py-2.5 text-xs font-semibold transition-all duration-200 ease-spring active:scale-95 disabled:opacity-60 ${
                      isActive
                        ? `${opt.activeClass} animate-pop-in`
                        : 'border-cream-200 bg-white text-ink-700 hover:border-mint-300 dark:border-night-border dark:bg-night-elevated dark:text-ink-200'
                    }`}
                  >
                    {opt.type === 'worn' && <CheckCircle2 className="h-3.5 w-3.5" />}
                    {opt.type === 'too_cold' && <Snowflake className="h-3.5 w-3.5" />}
                    {opt.type === 'too_hot' && <Flame className="h-3.5 w-3.5" />}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {(notice || outfit.feedback) && (
              <p className="text-[11px] leading-relaxed text-mint-800 dark:text-mint-200">
                {notice ??
                  `已记录「${feedbackLabel(outfit.feedback!.feedback_type)}」${
                    tempOffset !== 0
                      ? ` · 已校准：${formatTempOffsetPlain(tempOffset)}`
                      : ''
                  }`}
              </p>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
