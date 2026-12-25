import { useId } from 'react';
import type { HourlyWeatherPoint } from '../api/client';

interface HourlyTempChartProps {
  hourly: HourlyWeatherPoint[];
  morningHour: number;
  eveningHour: number;
}

interface ChartPoint {
  x: number;
  y: number;
  point: HourlyWeatherPoint;
}

function buildSmoothLinePath(points: ChartPoint[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;

  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

export function HourlyTempChart({
  hourly,
  morningHour,
  eveningHour,
}: HourlyTempChartProps) {
  const gradientId = useId();
  if (hourly.length === 0) return null;

  const width = 340;
  const height = 128;
  const padX = 16;
  const padTop = 28;
  const padBottom = 24;
  const chartW = width - padX * 2;
  const chartH = height - padTop - padBottom;

  const temps = hourly.map((p) => p.apparent_temperature);
  let maxVal = temps[0];
  let minVal = temps[0];
  let maxIdx = 0;
  let minIdx = 0;

  temps.forEach((t, i) => {
    if (t > maxVal) {
      maxVal = t;
      maxIdx = i;
    }
    if (t < minVal) {
      minVal = t;
      minIdx = i;
    }
  });

  const span = Math.max(2, maxVal - minVal);
  const points: ChartPoint[] = hourly.map((point, idx) => {
    const ratioX = hourly.length > 1 ? idx / (hourly.length - 1) : 0.5;
    const ratioY = (point.apparent_temperature - minVal) / span;
    return {
      x: padX + ratioX * chartW,
      y: padTop + (1 - ratioY) * chartH,
      point,
    };
  });

  const linePath = buildSmoothLinePath(points);
  const baselineY = height - padBottom + 6;
  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${baselineY} L ${points[0].x.toFixed(1)} ${baselineY} Z`;

  const maxPoint = points[maxIdx];
  const minPoint = points[minIdx];
  const commutePoints = points.filter(
    (p) => p.point.hour === morningHour || p.point.hour === eveningHour,
  );

  const clampLabelX = (x: number) => Math.max(28, Math.min(width - 28, x));

  return (
    <section className="rounded-3xl border border-cream-200/80 bg-white p-4 shadow-card dark:border-night-border dark:bg-night-surface dark:shadow-card-dark">
      <div className="mb-2 flex items-center justify-between">
        <div>
          <h2 className="text-sm font-bold text-ink-900 dark:text-ink-50">
            明天逐小时体感曲线
          </h2>
          <p className="text-[11px] text-ink-400 dark:text-ink-400">
            虚线标记早晚通勤时段
          </p>
        </div>
        <div className="flex items-center gap-2 text-[11px] font-medium tabular-nums">
          <span className="inline-flex items-center gap-1 text-warm-600 dark:text-warm-300">
            <span className="h-2 w-2 rounded-full bg-warm-400" />
            高 {maxVal}°
          </span>
          <span className="inline-flex items-center gap-1 text-mint-700 dark:text-mint-300">
            <span className="h-2 w-2 rounded-full bg-mint-500" />
            低 {minVal}°
          </span>
        </div>
      </div>

      {/* SVG 平滑曲线 */}
      <div className="w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-32 w-full select-none"
          role="img"
          aria-label={`明天逐小时体感温度曲线，最高 ${maxVal} 度，最低 ${minVal} 度`}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#1F9E84" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#1F9E84" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* 通勤时段辅助竖线 */}
          {commutePoints.map((cp) => (
            <g key={cp.point.hour}>
              <line
                x1={cp.x}
                y1={padTop - 6}
                x2={cp.x}
                y2={baselineY}
                stroke="currentColor"
                strokeDasharray="3 3"
                className="text-mint-400/50 dark:text-mint-500/40"
                strokeWidth="1.2"
              />
              <circle
                cx={cp.x}
                cy={cp.y}
                r="4"
                className="fill-mint-500 stroke-white dark:stroke-night-surface"
                strokeWidth="2"
              />
            </g>
          ))}

          {/* 填充面积与平滑曲线 */}
          <path d={areaPath} fill={`url(#${gradientId})`} />
          <path
            d={linePath}
            fill="none"
            stroke="#1F9E84"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* 最高温标注 */}
          <g>
            <circle
              cx={maxPoint.x}
              cy={maxPoint.y}
              r="4.2"
              className="fill-warm-400 stroke-white dark:stroke-night-surface"
              strokeWidth="2"
            />
            <text
              x={clampLabelX(maxPoint.x)}
              y={Math.max(14, maxPoint.y - 10)}
              textAnchor="middle"
              className="fill-warm-600 text-[10px] font-bold dark:fill-warm-300"
            >
              最高 {maxVal}°
            </text>
          </g>

          {/* 最低温标注 */}
          {minIdx !== maxIdx && (
            <g>
              <circle
                cx={minPoint.x}
                cy={minPoint.y}
                r="4.2"
                className="fill-mint-600 stroke-white dark:stroke-night-surface"
                strokeWidth="2"
              />
              <text
                x={clampLabelX(minPoint.x)}
                y={Math.min(height - 14, minPoint.y + 16)}
                textAnchor="middle"
                className="fill-mint-700 text-[10px] font-bold dark:fill-mint-300"
              >
                最低 {minVal}°
              </text>
            </g>
          )}

          {/* 底部时间刻度（每 6 小时） */}
          {[0, 6, 12, 18, 23].map((h) => {
            const target = points.find((p) => p.point.hour === h);
            if (!target) return null;
            return (
              <text
                key={h}
                x={target.x}
                y={height - 3}
                textAnchor="middle"
                className="fill-ink-400 text-[9.5px] dark:fill-ink-400"
              >
                {String(h).padStart(2, '0')}:00
              </text>
            );
          })}
        </svg>
      </div>

      {/* 横向逐小时明细 */}
      <div className="no-scrollbar -mx-1 mt-2 flex gap-2 overflow-x-auto px-1 pb-0.5">
        {hourly.map((point) => {
          const isCommute =
            point.hour === morningHour || point.hour === eveningHour;
          return (
            <div
              key={point.time}
              className={`flex w-16 shrink-0 flex-col items-center rounded-2xl px-2 py-2 text-center transition-colors ${
                isCommute
                  ? 'border border-mint-300 bg-mint-50 text-mint-900 dark:border-mint-500/40 dark:bg-mint-900/30 dark:text-mint-100'
                  : 'border border-cream-200/70 bg-cream-50/80 text-ink-700 dark:border-night-border dark:bg-night-elevated/60 dark:text-ink-200'
              }`}
            >
              <span className="text-[10px] font-medium tabular-nums">
                {String(point.hour).padStart(2, '0')}:00
              </span>
              <span className="mt-1 text-sm font-extrabold tabular-nums">
                {point.apparent_temperature}°
              </span>
              <span className="mt-0.5 max-w-full truncate text-[10px] text-ink-500 dark:text-ink-300">
                {point.weather_text}
              </span>
              <span className="mt-0.5 text-[10px] font-medium text-mint-600 tabular-nums dark:text-mint-300">
                {point.precipitation_probability}%雨
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
