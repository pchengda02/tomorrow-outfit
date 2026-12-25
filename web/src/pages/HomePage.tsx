import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  Camera,
  ChevronRight,
  MapPin,
  RefreshCw,
  Shirt,
  Sparkles,
  Umbrella,
} from 'lucide-react';
import {
  fetchTomorrowOutfits,
  fetchTomorrowWeather,
  selectOutfit,
  submitOutfitFeedback,
  type EnvTag,
  type OutfitFeedbackType,
  type TomorrowOutfitsData,
  type TomorrowWeather,
  type UserSettings,
} from '../api/client';
import { HourlyTempChart } from '../components/HourlyTempChart';
import { OutfitCard } from '../components/OutfitCard';
import { HomeWeatherSkeleton, OutfitsSkeleton } from '../components/Skeletons';
import { useToast } from '../components/Toast';
import { WeatherHeroCard } from '../components/WeatherHeroCard';
import { CACHE_KEYS, readCache, writeCache } from '../utils/cache';

interface HomePageProps {
  weatherSignal: number;
  outfitsSignal: number;
  onGoSettings: () => void;
  onGoWardrobe: () => void;
}

function formatTempOffsetPlain(offset: number): string {
  if (offset < 0) return `你比一般人怕冷 ${Math.abs(offset)}°C`;
  if (offset > 0) return `你比一般人耐寒 ${offset}°C`;
  return '当前为标准体感（未偏移）';
}

function envTagStyle(tag: EnvTag): string {
  if (tag === '风大且冷') {
    return 'border-sky-200/80 bg-sky-50 text-sky-700 dark:border-sky-500/30 dark:bg-sky-500/15 dark:text-sky-200';
  }
  if (tag === '易下雨') {
    return 'border-blue-200/80 bg-blue-50 text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-200';
  }
  return 'border-warm-200/80 bg-warm-50 text-warm-600 dark:border-warm-500/30 dark:bg-warm-500/15 dark:text-warm-200';
}

function feedbackLabel(type: OutfitFeedbackType): string {
  if (type === 'worn') return '穿了正好';
  if (type === 'too_cold') return '太冷';
  return '太热';
}

export function HomePage({
  weatherSignal,
  outfitsSignal,
  onGoSettings,
  onGoWardrobe,
}: HomePageProps) {
  const { showToast } = useToast();

  // SWR：首次渲染直接读取本地缓存，秒显无白屏
  const [weather, setWeather] = useState<TomorrowWeather | null>(() =>
    readCache<TomorrowWeather>(CACHE_KEYS.weather),
  );
  const [weatherLoading, setWeatherLoading] = useState<boolean>(
    () => readCache<TomorrowWeather>(CACHE_KEYS.weather) === null,
  );
  const [refreshing, setRefreshing] = useState(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);

  const [outfitsData, setOutfitsData] = useState<TomorrowOutfitsData | null>(() =>
    readCache<TomorrowOutfitsData>(CACHE_KEYS.outfits),
  );
  const [outfitsLoading, setOutfitsLoading] = useState<boolean>(
    () => readCache<TomorrowOutfitsData>(CACHE_KEYS.outfits) === null,
  );
  const [outfitsError, setOutfitsError] = useState<string | null>(null);

  const [selectingId, setSelectingId] = useState<string | null>(null);
  const [submittingFeedbackId, setSubmittingFeedbackId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<Record<string, string>>({});

  // 下拉刷新状态
  const [pullDistance, setPullDistance] = useState(0);
  const pullStartYRef = useRef<number | null>(null);
  const pullTriggeredRef = useRef(false);

  const weatherRef = useRef(weather);
  weatherRef.current = weather;
  const outfitsRef = useRef(outfitsData);
  outfitsRef.current = outfitsData;

  const loadOutfits = useCallback(
    async (forceRefresh = false, silent = false) => {
      if (!outfitsRef.current && !silent) {
        setOutfitsLoading(true);
      }
      setOutfitsError(null);
      try {
        const data = await fetchTomorrowOutfits(forceRefresh);
        setOutfitsData(data);
        writeCache(CACHE_KEYS.outfits, data);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '加载明日穿搭推荐失败';
        if (!outfitsRef.current) {
          setOutfitsError(msg);
        } else if (forceRefresh) {
          showToast(msg, 'error');
        }
      } finally {
        setOutfitsLoading(false);
      }
    },
    [showToast],
  );

  const loadAll = useCallback(
    async (forceRefresh = false, silent = false) => {
      if (forceRefresh) {
        setRefreshing(true);
      } else if (!weatherRef.current && !silent) {
        setWeatherLoading(true);
      }
      setWeatherError(null);

      try {
        const data = await fetchTomorrowWeather(forceRefresh);
        setWeather(data);
        writeCache(CACHE_KEYS.weather, data);
        if (forceRefresh) {
          showToast('天气与穿搭推荐已更新', 'success');
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '加载明天天气失败';
        if (!weatherRef.current) {
          setWeatherError(msg);
        } else if (forceRefresh) {
          showToast(msg, 'error');
        }
      } finally {
        setWeatherLoading(false);
        setRefreshing(false);
      }

      // 紧接着刷新推荐复用最新天气缓存
      await loadOutfits(forceRefresh, silent);
    },
    [loadOutfits, showToast],
  );

  // 首次挂载 & 设置变更时 SWR 刷新
  useEffect(() => {
    const isInitial = weatherSignal === 0;
    void loadAll(false, !isInitial);
  }, [weatherSignal, loadAll]);

  // 衣柜增删改后，静默刷新穿搭推荐
  useEffect(() => {
    if (outfitsSignal === 0) return;
    void loadOutfits(true, true);
  }, [outfitsSignal, loadOutfits]);

  // 轻量下拉刷新手势
  const handleTouchStart = (e: React.TouchEvent) => {
    if (refreshing) return;
    if (window.scrollY <= 2) {
      pullStartYRef.current = e.touches[0].clientY;
      pullTriggeredRef.current = false;
    } else {
      pullStartYRef.current = null;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (pullStartYRef.current === null || refreshing) return;
    const dy = e.touches[0].clientY - pullStartYRef.current;
    if (dy > 8 && window.scrollY <= 2) {
      const damped = Math.min(76, Math.round((dy - 8) * 0.45));
      setPullDistance(damped);
      pullTriggeredRef.current = damped >= 52;
    } else if (dy <= 0) {
      setPullDistance(0);
      pullTriggeredRef.current = false;
    }
  };

  const handleTouchEnd = () => {
    if (pullStartYRef.current === null) return;
    pullStartYRef.current = null;
    const shouldRefresh = pullTriggeredRef.current;
    pullTriggeredRef.current = false;
    setPullDistance(0);
    if (shouldRefresh && !refreshing) {
      void loadAll(true);
    }
  };

  // 乐观更新：选套装
  const handleSelectOutfit = async (outfitId: string) => {
    const previous = outfitsRef.current;
    if (!previous) return;

    setSelectingId(outfitId);
    const optimistic: TomorrowOutfitsData = {
      ...previous,
      outfits: previous.outfits.map((item) => ({
        ...item,
        is_selected: item.id === outfitId,
      })),
    };
    setOutfitsData(optimistic);
    writeCache(CACHE_KEYS.outfits, optimistic);

    try {
      await selectOutfit(outfitId);
      showToast('已选定明天穿搭方案', 'success');
    } catch (err) {
      setOutfitsData(previous);
      writeCache(CACHE_KEYS.outfits, previous);
      showToast(
        err instanceof Error ? err.message : '保存方案失败，已恢复原状态',
        'error',
      );
    } finally {
      setSelectingId(null);
    }
  };

  // 乐观更新：穿后反馈
  const handleFeedback = async (
    outfitId: string,
    feedbackType: OutfitFeedbackType,
  ) => {
    const previous = outfitsRef.current;
    if (!previous) return;

    setSubmittingFeedbackId(outfitId);
    const optimistic: TomorrowOutfitsData = {
      ...previous,
      outfits: previous.outfits.map((item) =>
        item.id === outfitId
          ? {
              ...item,
              feedback: {
                id: item.feedback?.id ?? 'optimistic',
                feedback_type: feedbackType,
                note: null,
                created_at: new Date().toISOString(),
              },
            }
          : item,
      ),
    };
    setOutfitsData(optimistic);

    try {
      const res = await submitOutfitFeedback(outfitId, feedbackType);
      const committed: TomorrowOutfitsData = {
        ...optimistic,
        temp_offset: res.temp_offset,
        outfits: optimistic.outfits.map((item) =>
          item.id === outfitId
            ? {
                ...item,
                feedback: {
                  id: res.id,
                  feedback_type: res.feedback_type,
                  note: null,
                  created_at: res.created_at,
                },
              }
            : item,
        ),
      };
      setOutfitsData(committed);
      writeCache(CACHE_KEYS.outfits, committed);

      // 同步更新 settings 缓存里的 temp_offset
      const cachedSettings = readCache<UserSettings>(CACHE_KEYS.settings);
      if (cachedSettings) {
        writeCache(CACHE_KEYS.settings, {
          ...cachedSettings,
          temp_offset: res.temp_offset,
        });
      }

      const calibrationHint =
        res.temp_offset !== 0
          ? `已校准：${formatTempOffsetPlain(res.temp_offset)}`
          : '';
      const message = res.already_recorded
        ? `已记录「${feedbackLabel(feedbackType)}」（未重复校准${calibrationHint ? `，${calibrationHint}` : ''}）`
        : calibrationHint
          ? `已记录「${feedbackLabel(feedbackType)}」· ${calibrationHint}`
          : `已记录「${feedbackLabel(feedbackType)}」`;

      setActionNotice((prev) => ({ ...prev, [outfitId]: message }));
      showToast(`反馈已保存：${feedbackLabel(feedbackType)}`, 'success');
    } catch (err) {
      setOutfitsData(previous);
      writeCache(CACHE_KEYS.outfits, previous);
      showToast(
        err instanceof Error ? err.message : '提交反馈失败，已恢复原状态',
        'error',
      );
    } finally {
      setSubmittingFeedbackId(null);
    }
  };

  if (weatherLoading && !weather) {
    return (
      <div className="space-y-4">
        <HomeWeatherSkeleton />
        <OutfitsSkeleton />
      </div>
    );
  }

  if (weatherError && !weather) {
    return (
      <div className="rounded-3xl border border-red-200/80 bg-white p-6 shadow-card dark:border-red-500/30 dark:bg-night-surface dark:shadow-card-dark">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-500 dark:bg-red-500/15 dark:text-red-300">
            <AlertCircle className="h-6 w-6" />
          </div>
          <h2 className="mt-3 text-base font-bold text-ink-900 dark:text-ink-50">
            明天天气暂时没拿到
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-ink-500 dark:text-ink-300">
            {weatherError}
          </p>
          <button
            type="button"
            onClick={() => void loadAll(true)}
            className="mt-4 inline-flex items-center gap-1.5 rounded-2xl bg-mint-500 px-5 py-2.5 text-xs font-semibold text-white shadow-glow-mint transition-transform active:scale-95"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            重新加载
          </button>
        </div>
      </div>
    );
  }

  if (!weather) return null;

  return (
    <div
      className="space-y-4"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      {/* 下拉刷新提示条 */}
      {(pullDistance > 0 || refreshing) && (
        <div
          className="flex items-center justify-center overflow-hidden transition-all duration-200 ease-spring"
          style={{ height: refreshing ? 36 : pullDistance }}
        >
          <div className="inline-flex items-center gap-1.5 rounded-full bg-mint-50 px-3 py-1 text-[11px] font-medium text-mint-700 dark:bg-mint-900/40 dark:text-mint-200">
            {refreshing ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ArrowDown
                className={`h-3.5 w-3.5 transition-transform duration-200 ${
                  pullDistance >= 52 ? 'rotate-180' : ''
                }`}
              />
            )}
            <span>
              {refreshing
                ? '正在刷新明天天气...'
                : pullDistance >= 52
                  ? '松开刷新'
                  : '下拉刷新天气'}
            </span>
          </div>
        </div>
      )}

      {/* 顶部栏：城市切换 + 刷新 */}
      <header className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onGoSettings}
          className="inline-flex items-center gap-1.5 rounded-full border border-cream-200/90 bg-white px-3.5 py-2 text-sm font-bold text-ink-900 shadow-card transition-transform duration-200 ease-spring active:scale-95 dark:border-night-border dark:bg-night-surface dark:text-ink-50 dark:shadow-card-dark"
        >
          <MapPin className="h-4 w-4 text-mint-500" />
          <span>{weather.city_name}</span>
          <ChevronRight className="h-3.5 w-3.5 text-ink-400" />
        </button>

        <button
          type="button"
          disabled={refreshing}
          onClick={() => void loadAll(true)}
          className="inline-flex items-center gap-1.5 rounded-full border border-cream-200/90 bg-white px-3.5 py-2 text-xs font-semibold text-ink-600 shadow-card transition-transform duration-200 ease-spring active:scale-95 disabled:opacity-60 dark:border-night-border dark:bg-night-surface dark:text-ink-200 dark:shadow-card-dark"
        >
          <RefreshCw className={`h-3.5 w-3.5 text-mint-600 dark:text-mint-400 ${refreshing ? 'animate-spin' : ''}`} />
          <span>{refreshing ? '刷新中' : '刷新'}</span>
        </button>
      </header>

      {weather.stale && (
        <div className="rounded-2xl border border-warm-200 bg-warm-50 px-3.5 py-2.5 text-xs text-warm-600 dark:border-warm-500/30 dark:bg-warm-500/15 dark:text-warm-200">
          {weather.stale_reason || '数据可能不是最新（暂展示上次缓存）'}
        </div>
      )}

      {/* 天气 Hero 卡 */}
      <WeatherHeroCard weather={weather} />

      {/* 明日穿搭推荐区 */}
      <section className="space-y-3">
        <div className="flex items-end justify-between gap-2 px-0.5">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-mint-100 text-mint-700 dark:bg-mint-900/50 dark:text-mint-300">
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-base font-extrabold tracking-tight text-ink-900 dark:text-ink-50">
                明日穿搭推荐
              </h2>
            </div>
          </div>
          {outfitsData && (
            <span className="text-[11px] font-medium text-ink-500 tabular-nums dark:text-ink-300">
              体感 {outfitsData.effective_temp}°C ·{' '}
              {outfitsData.target_warmth.needs_outer
                ? `目标保暖 ${outfitsData.target_warmth.upper_min}-${outfitsData.target_warmth.upper_max} 级`
                : '无需外套'}
            </span>
          )}
        </div>

        {/* 环境标签 + 个人体感校准状态 */}
        {outfitsData &&
          (outfitsData.env_tags.length > 0 || outfitsData.temp_offset !== 0) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {outfitsData.env_tags.map((tag) => (
                <span
                  key={tag}
                  className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-semibold ${envTagStyle(tag)}`}
                >
                  {tag}
                </span>
              ))}
              {outfitsData.temp_offset !== 0 && (
                <span className="inline-flex items-center rounded-full border border-mint-200 bg-mint-50 px-2.5 py-1 text-[11px] font-semibold text-mint-700 dark:border-mint-500/30 dark:bg-mint-900/35 dark:text-mint-200">
                  已校准：{formatTempOffsetPlain(outfitsData.temp_offset)}
                </span>
              )}
            </div>
          )}

        {/* 首次加载推荐骨架 */}
        {outfitsLoading && !outfitsData && <OutfitsSkeleton />}

        {/* 推荐加载失败 */}
        {!outfitsLoading && outfitsError && !outfitsData && (
          <div className="rounded-3xl border border-red-200/80 bg-white p-5 shadow-card dark:border-red-500/30 dark:bg-night-surface dark:shadow-card-dark">
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-500" />
              <div className="space-y-2">
                <p className="text-sm font-bold text-ink-900 dark:text-ink-50">
                  明日穿搭推荐暂时没生成
                </p>
                <p className="text-xs text-ink-500 dark:text-ink-300">
                  {outfitsError}
                </p>
                <button
                  type="button"
                  onClick={() => void loadOutfits(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-mint-500 px-3.5 py-2 text-xs font-semibold text-white transition-transform active:scale-95"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  重新生成
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 空衣柜或关键缺品提示（不硬凑，大白话+直达衣柜按钮） */}
        {outfitsData && outfitsData.is_blocked && (
          <div className="rounded-3xl border border-warm-200/90 bg-gradient-to-br from-warm-50 to-white p-5 shadow-card dark:border-warm-500/30 dark:from-warm-500/10 dark:to-night-surface dark:shadow-card-dark">
            <div className="flex items-start gap-3.5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-warm-100 text-warm-600 dark:bg-warm-500/20 dark:text-warm-300">
                {outfitsData.wardrobe_empty ? (
                  <Shirt className="h-6 w-6" />
                ) : (
                  <AlertTriangle className="h-6 w-6" />
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-2.5">
                <div>
                  <h3 className="text-base font-extrabold text-ink-900 dark:text-ink-50">
                    {outfitsData.wardrobe_empty
                      ? '衣柜里还没放衣服呢'
                      : '缺了几件关键衣服，先不硬凑'}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-ink-600 dark:text-ink-300">
                    {outfitsData.wardrobe_empty
                      ? '先拍几件常穿的外套、内搭、下装和鞋放进衣柜，AI 会帮你填好标签，明天就能直接挑方案。'
                      : '按明天通勤温度看，衣柜里还差下面这些，补录进去马上就能配出合适穿搭：'}
                  </p>
                </div>

                {!outfitsData.wardrobe_empty && (
                  <ul className="space-y-2">
                    {outfitsData.missing_items.map((item, idx) => (
                      <li
                        key={`${item.category}-${idx}`}
                        className="rounded-2xl border border-warm-200/70 bg-white/90 px-3.5 py-2.5 dark:border-warm-500/25 dark:bg-night-elevated/80"
                      >
                        <p className="text-xs font-bold text-ink-900 dark:text-ink-50">
                          {item.title}
                        </p>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-ink-500 dark:text-ink-300">
                          {item.detail}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}

                <button
                  type="button"
                  onClick={onGoWardrobe}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-warm-400 to-warm-500 px-4 py-3 text-sm font-semibold text-white shadow-glow-warm transition-transform duration-200 ease-spring active:scale-[0.98]"
                >
                  <Camera className="h-4 w-4" />
                  <span>去衣柜拍几件衣服</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 防雨温馨提醒 */}
        {outfitsData && !outfitsData.is_blocked && outfitsData.rain_reminder && (
          <div className="flex items-start gap-2.5 rounded-2xl border border-sky-200/80 bg-sky-50/90 px-3.5 py-3 text-xs text-sky-800 dark:border-sky-500/30 dark:bg-sky-500/15 dark:text-sky-200">
            <Umbrella className="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-300" />
            <span className="leading-relaxed">{outfitsData.rain_reminder}</span>
          </div>
        )}

        {/* 推荐卡片列表 */}
        {outfitsData &&
          !outfitsData.is_blocked &&
          outfitsData.outfits.length > 0 && (
            <div className="space-y-3.5">
              {outfitsData.outfits.map((outfit, index) => (
                <OutfitCard
                  key={outfit.id}
                  outfit={outfit}
                  index={index}
                  tempOffset={outfitsData.temp_offset}
                  selecting={selectingId === outfit.id}
                  submittingFeedback={submittingFeedbackId === outfit.id}
                  notice={actionNotice[outfit.id]}
                  onSelect={(id) => void handleSelectOutfit(id)}
                  onFeedback={(id, type) => void handleFeedback(id, type)}
                />
              ))}

              {/* 衣物较少提示 */}
              {outfitsData.wardrobe_hint && (
                <div className="flex items-center justify-between gap-3 rounded-3xl border border-dashed border-cream-300 bg-white/80 px-4 py-3.5 dark:border-night-border dark:bg-night-surface/80">
                  <p className="text-xs leading-relaxed text-ink-600 dark:text-ink-300">
                    {outfitsData.wardrobe_hint}
                  </p>
                  <button
                    type="button"
                    onClick={onGoWardrobe}
                    className="shrink-0 rounded-xl bg-mint-500 px-3.5 py-2 text-xs font-semibold text-white transition-transform active:scale-95"
                  >
                    去添衣
                  </button>
                </div>
              )}
            </div>
          )}
      </section>

      {/* 逐小时温度 SVG 平滑曲线 + 横滑详情 */}
      <HourlyTempChart
        hourly={weather.hourly}
        morningHour={weather.morning_commute.hour}
        eveningHour={weather.evening_commute.hour}
      />
    </div>
  );
}
