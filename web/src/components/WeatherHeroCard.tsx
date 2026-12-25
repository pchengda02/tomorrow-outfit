import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Sun,
  Sunrise,
  Sunset,
  Thermometer,
  Umbrella,
  Wind,
} from 'lucide-react';
import type { TomorrowWeather } from '../api/client';

interface WeatherHeroCardProps {
  weather: TomorrowWeather;
}

interface WeatherVisualTheme {
  gradientClass: string;
  orbTopClass: string;
  orbBottomClass: string;
  accentTextClass: string;
}

function getWeatherTheme(weather: TomorrowWeather): WeatherVisualTheme {
  const text = weather.weather_text;
  const maxTemp = weather.temp_max;
  const precip = weather.max_precip_prob;

  if (/雷|暴雨|大雨|中雨|小雨|阵雨|雨/.test(text) || precip >= 60) {
    return {
      gradientClass: 'from-[#234866] via-[#2F6185] to-[#467D9E]',
      orbTopClass: 'bg-sky-300/25',
      orbBottomClass: 'bg-indigo-400/20',
      accentTextClass: 'text-sky-100',
    };
  }

  if (/雪|冻|冰|霜/.test(text) || maxTemp <= 6) {
    return {
      gradientClass: 'from-[#3B6C9C] via-[#5387BB] to-[#74ABD6]',
      orbTopClass: 'bg-cyan-200/30',
      orbBottomClass: 'bg-blue-200/20',
      accentTextClass: 'text-cyan-50',
    };
  }

  if (/晴/.test(text) && maxTemp >= 18) {
    return {
      gradientClass: 'from-[#D9722E] via-[#EA8E41] to-[#F3B159]',
      orbTopClass: 'bg-amber-200/35',
      orbBottomClass: 'bg-orange-200/25',
      accentTextClass: 'text-amber-50',
    };
  }

  if (/晴|少云/.test(text)) {
    return {
      gradientClass: 'from-[#147F6B] via-[#1F9E84] to-[#49BDA2]',
      orbTopClass: 'bg-amber-200/30',
      orbBottomClass: 'bg-emerald-200/25',
      accentTextClass: 'text-mint-50',
    };
  }

  // 阴 / 多云 / 雾 / 霾
  return {
    gradientClass: 'from-[#425B69] via-[#547180] to-[#6D8C9C]',
    orbTopClass: 'bg-slate-200/25',
    orbBottomClass: 'bg-teal-200/20',
    accentTextClass: 'text-slate-100',
  };
}

function WeatherGlyph({ text }: { text: string }) {
  const iconClass = 'h-12 w-12 text-white drop-shadow-sm';
  if (/雷/.test(text)) return <CloudLightning className={iconClass} strokeWidth={1.7} />;
  if (/雪|冰|冻/.test(text)) return <CloudSnow className={iconClass} strokeWidth={1.7} />;
  if (/小雨|毛毛雨/.test(text)) return <CloudDrizzle className={iconClass} strokeWidth={1.7} />;
  if (/雨/.test(text)) return <CloudRain className={iconClass} strokeWidth={1.7} />;
  if (/雾|霾/.test(text)) return <CloudFog className={iconClass} strokeWidth={1.7} />;
  if (/多云|少云/.test(text)) return <CloudSun className={iconClass} strokeWidth={1.7} />;
  if (/晴/.test(text)) return <Sun className={iconClass} strokeWidth={1.7} />;
  return <Cloud className={iconClass} strokeWidth={1.7} />;
}

function formatTimeHm(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function WeatherHeroCard({ weather }: WeatherHeroCardProps) {
  const theme = getWeatherTheme(weather);
  const isBigDiff = weather.temp_diff >= 8;
  const isRainy = weather.max_precip_prob >= 40;
  const windShort = weather.max_wind_level_label.split(' ')[0];

  return (
    <section
      className={`relative overflow-hidden rounded-3xl bg-gradient-to-br ${theme.gradientClass} p-5 text-white shadow-card dark:shadow-card-dark`}
    >
      {/* 柔和背景光斑 */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full blur-2xl ${theme.orbTopClass}`}
      />
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute -bottom-12 -left-10 h-36 w-36 rounded-full blur-2xl ${theme.orbBottomClass}`}
      />

      <div className="relative">
        {/* 日期与天气状态 */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className={`text-xs font-medium ${theme.accentTextClass}/90`}>
              明天 · {weather.target_date}（{weather.weekday_label}）
            </p>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-[2.75rem] font-extrabold leading-none tracking-tight tabular-nums">
                {Math.round(weather.temp_max)}°
              </span>
              <span className="text-xl font-bold text-white/75 tabular-nums">
                / {Math.round(weather.temp_min)}°
              </span>
            </div>
            <p className="mt-1.5 text-sm font-semibold text-white/95">
              {weather.weather_text}
              <span className="ml-2 text-xs font-normal text-white/80 tabular-nums">
                全天 {weather.temp_min}° ~ {weather.temp_max}°C
              </span>
            </p>
          </div>

          <div className="flex h-[4.5rem] w-[4.5rem] shrink-0 items-center justify-center rounded-3xl bg-white/15 backdrop-blur-md ring-1 ring-white/25">
            <WeatherGlyph text={weather.weather_text} />
          </div>
        </div>

        {/* 早/晚通勤玻璃拟态双卡 */}
        <div className="mt-4 grid grid-cols-2 gap-2.5">
          {[
            { slot: weather.morning_commute, Icon: Sunrise },
            { slot: weather.evening_commute, Icon: Sunset },
          ].map(({ slot, Icon }) => (
            <div
              key={slot.hour}
              className="rounded-2xl border border-white/20 bg-white/15 p-3 backdrop-blur-md"
            >
              <div className="flex items-center justify-between text-[11px] text-white/85">
                <span className="inline-flex items-center gap-1 font-medium">
                  <Icon className="h-3.5 w-3.5 text-white/90" />
                  {slot.label}
                </span>
                <span className="truncate">{slot.weather_text}</span>
              </div>
              <div className="mt-1.5 flex items-baseline gap-1">
                <span className="text-[11px] text-white/80">体感</span>
                <span className="text-2xl font-extrabold tracking-tight tabular-nums">
                  {slot.apparent_temp}°
                </span>
                <span className="text-xs text-white/80">C</span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-white/80 tabular-nums">
                <span>气温 {slot.temperature}°</span>
                <span>{slot.wind_level_label.split(' ')[0]}</span>
                <span>雨 {slot.precip_prob}%</span>
              </div>
            </div>
          ))}
        </div>

        {/* 温差 / 风 / 雨概率 横排指标 */}
        <div className="mt-3 grid grid-cols-3 gap-2">
          <div className="rounded-2xl bg-black/15 px-2.5 py-2 backdrop-blur-sm">
            <div className="flex items-center gap-1 text-[11px] text-white/75">
              <Thermometer className="h-3.5 w-3.5 text-amber-200" />
              <span>温差</span>
            </div>
            <p className="mt-0.5 text-sm font-bold tabular-nums">
              {weather.temp_diff}°C
            </p>
            <p className="text-[10px] text-white/70">
              {isBigDiff ? '宜叠穿' : '温差适中'}
            </p>
          </div>

          <div className="rounded-2xl bg-black/15 px-2.5 py-2 backdrop-blur-sm">
            <div className="flex items-center gap-1 text-[11px] text-white/75">
              <Wind className="h-3.5 w-3.5 text-cyan-200" />
              <span>最大风力</span>
            </div>
            <p className="mt-0.5 text-sm font-bold tabular-nums">{windShort}</p>
            <p className="text-[10px] text-white/70 tabular-nums">
              {weather.max_wind_speed} km/h
            </p>
          </div>

          <div className="rounded-2xl bg-black/15 px-2.5 py-2 backdrop-blur-sm">
            <div className="flex items-center gap-1 text-[11px] text-white/75">
              <Umbrella className="h-3.5 w-3.5 text-sky-200" />
              <span>降雨概率</span>
            </div>
            <p className="mt-0.5 text-sm font-bold tabular-nums">
              {weather.max_precip_prob}%
            </p>
            <p className="text-[10px] text-white/70">
              {isRainy ? '建议备伞' : '降水概率低'}
            </p>
          </div>
        </div>

        {/* 弱化的数据来源与更新时间 */}
        <div className="mt-3 flex items-center justify-between border-t border-white/15 pt-2.5 text-[10px] text-white/65">
          <span>Open-Meteo 多模型平均（ECMWF·GFS·ICON·CMA）</span>
          <span className="shrink-0 tabular-nums">
            {weather.stale
              ? '数据可能不是最新 · 缓存'
              : weather.from_cache
                ? '缓存'
                : '已更新'}{' '}
            {formatTimeHm(weather.fetched_at)}
          </span>
        </div>
      </div>
    </section>
  );
}
