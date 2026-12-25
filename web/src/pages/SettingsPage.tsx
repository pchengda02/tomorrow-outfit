import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  ChevronRight,
  Clock,
  Info,
  Loader2,
  MapPin,
  Minus,
  Monitor,
  Moon,
  Palette,
  Plus,
  RefreshCw,
  Search,
  Smartphone,
  Sparkles,
  Sun,
  Sunrise,
  Sunset,
  Thermometer,
  X,
} from 'lucide-react';
import {
  fetchAiStatus,
  fetchSettings,
  saveSettings,
  searchCities,
  type AiStatus,
  type CitySearchItem,
  type UserSettings,
} from '../api/client';
import { SettingsSkeleton } from '../components/Skeletons';
import { useToast } from '../components/Toast';
import { CACHE_KEYS, readCache, writeCache } from '../utils/cache';
import { useTheme, type ThemeMode } from '../utils/theme';

interface SettingsPageProps {
  onSettingsUpdated: () => void;
}

const HOURS = Array.from({ length: 24 }, (_, i) => i);

const THEME_OPTIONS: Array<{
  mode: ThemeMode;
  label: string;
  Icon: typeof Sun;
}> = [
  { mode: 'light', label: '浅色', Icon: Sun },
  { mode: 'dark', label: '深色', Icon: Moon },
  { mode: 'system', label: '跟随系统', Icon: Monitor },
];

function isRunningStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const mediaStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ?? false;
  const iosStandalone =
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return mediaStandalone || iosStandalone;
}

function formatTempOffsetSummary(offset: number): string {
  if (offset < 0) return `偏怕冷 ${Math.abs(offset)}°C`;
  if (offset > 0) return `偏耐寒 +${offset}°C`;
  return '标准体感（0°C）';
}

export function SettingsPage({ onSettingsUpdated }: SettingsPageProps) {
  const { showToast } = useToast();
  const { mode: themeMode, resolved: resolvedTheme, setMode: setThemeMode } =
    useTheme();

  const [settings, setSettings] = useState<UserSettings | null>(() =>
    readCache<UserSettings>(CACHE_KEYS.settings),
  );
  const [loading, setLoading] = useState<boolean>(
    () => readCache<UserSettings>(CACHE_KEYS.settings) === null,
  );
  const [loadError, setLoadError] = useState<string | null>(null);

  const [aiStatus, setAiStatus] = useState<AiStatus | null>(() =>
    readCache<AiStatus>(CACHE_KEYS.aiStatus),
  );
  const [refreshingAi, setRefreshingAi] = useState(false);

  // 城市搜索：防抖 + AbortController 取消旧请求
  const [keyword, setKeyword] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<CitySearchItem[]>([]);
  const [searchedOnce, setSearchedOnce] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);

  const [isStandalone, setIsStandalone] = useState<boolean>(isRunningStandalone);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const loadSettingsData = useCallback(async () => {
    if (!settingsRef.current) setLoading(true);
    setLoadError(null);
    try {
      const data = await fetchSettings();
      setSettings(data);
      writeCache(CACHE_KEYS.settings, data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '加载设置失败';
      if (!settingsRef.current) setLoadError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadAiStatus = useCallback(
    async (showSpinner = false) => {
      if (showSpinner) setRefreshingAi(true);
      try {
        const status = await fetchAiStatus();
        setAiStatus(status);
        writeCache(CACHE_KEYS.aiStatus, status);
        if (showSpinner) {
          showToast(
            status.configured ? 'AI 识图状态已刷新（已配置）' : 'AI 识图未配置 Key',
            'info',
          );
        }
      } catch (err) {
        if (showSpinner) {
          showToast(
            err instanceof Error ? err.message : '刷新 AI 状态失败',
            'error',
          );
        }
      } finally {
        if (showSpinner) setRefreshingAi(false);
      }
    },
    [showToast],
  );

  useEffect(() => {
    void loadSettingsData();
    void loadAiStatus(false);

    const mediaQuery = window.matchMedia?.('(display-mode: standalone)');
    if (!mediaQuery) return;
    const handleChange = () => setIsStandalone(isRunningStandalone());
    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleChange);
      return () => mediaQuery.removeEventListener('change', handleChange);
    }
    return undefined;
  }, [loadSettingsData, loadAiStatus]);

  const executeCitySearch = useCallback(async (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      searchAbortRef.current?.abort();
      setResults([]);
      setSearchedOnce(false);
      setSearchError(null);
      setSearching(false);
      return;
    }

    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;

    setSearching(true);
    setSearchError(null);
    try {
      const list = await searchCities(trimmed, controller.signal);
      if (controller.signal.aborted) return;
      setResults(list);
      setSearchedOnce(true);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setSearchError(err instanceof Error ? err.message : '城市搜索失败');
    } finally {
      if (!controller.signal.aborted) {
        setSearching(false);
      }
    }
  }, []);

  // 输入城市名自动 350ms 防抖搜索
  useEffect(() => {
    const trimmed = keyword.trim();
    if (!trimmed) {
      searchAbortRef.current?.abort();
      setResults([]);
      setSearchedOnce(false);
      setSearchError(null);
      setSearching(false);
      return;
    }

    const timer = window.setTimeout(() => {
      void executeCitySearch(trimmed);
    }, 350);

    return () => {
      window.clearTimeout(timer);
    };
  }, [keyword, executeCitySearch]);

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
    };
  }, []);

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    void executeCitySearch(keyword);
  };

  // 乐观更新：切换城市
  const handlePickCity = async (city: CitySearchItem) => {
    const previous = settingsRef.current;
    if (!previous) return;

    const optimistic: UserSettings = {
      ...previous,
      city_name: city.name,
      latitude: city.latitude,
      longitude: city.longitude,
    };
    setSettings(optimistic);
    writeCache(CACHE_KEYS.settings, optimistic);
    setResults([]);
    setKeyword('');
    setSearchedOnce(false);
    setSearchError(null);

    try {
      const updated = await saveSettings({
        city_name: city.name,
        latitude: city.latitude,
        longitude: city.longitude,
      });
      setSettings(updated);
      writeCache(CACHE_KEYS.settings, updated);
      showToast(`已切换城市为「${updated.city_name}」`, 'success');
      onSettingsUpdated();
    } catch (err) {
      setSettings(previous);
      writeCache(CACHE_KEYS.settings, previous);
      showToast(
        err instanceof Error ? err.message : '切换城市失败，已恢复原城市',
        'error',
      );
    }
  };

  // 乐观更新：修改通勤时段
  const handleCommuteChange = async (
    field: 'commute_morning_hour' | 'commute_evening_hour',
    nextHour: number,
  ) => {
    const previous = settingsRef.current;
    if (!previous) return;
    const normalized = ((nextHour % 24) + 24) % 24;
    if (previous[field] === normalized) return;

    const optimistic: UserSettings = {
      ...previous,
      [field]: normalized,
    };
    setSettings(optimistic);
    writeCache(CACHE_KEYS.settings, optimistic);

    try {
      const updated = await saveSettings({ [field]: normalized });
      setSettings(updated);
      writeCache(CACHE_KEYS.settings, updated);
      showToast(
        `${field === 'commute_morning_hour' ? '早通勤' : '晚通勤'}已设为 ${String(normalized).padStart(2, '0')}:00`,
        'success',
      );
      onSettingsUpdated();
    } catch (err) {
      setSettings(previous);
      writeCache(CACHE_KEYS.settings, previous);
      showToast(
        err instanceof Error ? err.message : '保存通勤时间失败，已恢复原设置',
        'error',
      );
    }
  };

  if (loading && !settings) {
    return (
      <div className="space-y-4">
        <header className="px-0.5">
          <h1 className="text-xl font-extrabold tracking-tight text-ink-900 dark:text-ink-50">
            设置
          </h1>
          <p className="mt-0.5 text-xs text-ink-500 dark:text-ink-400">
            城市、通勤、外观与安装引导
          </p>
        </header>
        <SettingsSkeleton />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <header className="px-0.5">
        <h1 className="text-xl font-extrabold tracking-tight text-ink-900 dark:text-ink-50">
          设置
        </h1>
        <p className="mt-0.5 text-xs text-ink-500 dark:text-ink-400">
          个性化偏好与本地配置管理
        </p>
      </header>

      {loadError && !settings && (
        <div className="rounded-3xl border border-red-200 bg-white p-5 text-center shadow-card dark:border-red-500/30 dark:bg-night-surface dark:shadow-card-dark">
          <AlertCircle className="mx-auto h-6 w-6 text-red-500" />
          <p className="mt-2 text-sm font-bold text-ink-900 dark:text-ink-50">
            读取设置失败
          </p>
          <p className="mt-1 text-xs text-ink-500 dark:text-ink-300">{loadError}</p>
          <button
            type="button"
            onClick={() => void loadSettingsData()}
            className="mt-3 inline-flex items-center gap-1.5 rounded-2xl bg-mint-500 px-4 py-2 text-xs font-semibold text-white transition-transform active:scale-95"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            重试
          </button>
        </div>
      )}

      {/* 分组 1：城市与通勤 */}
      {settings && (
        <section className="rounded-3xl border border-cream-200/90 bg-white p-4 shadow-card dark:border-night-border dark:bg-night-surface dark:shadow-card-dark">
          <div className="mb-3 flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-mint-100 text-mint-700 dark:bg-mint-900/50 dark:text-mint-300">
              <MapPin className="h-4 w-4" />
            </span>
            <h2 className="text-sm font-extrabold text-ink-900 dark:text-ink-50">
              城市与通勤
            </h2>
          </div>

          {/* 当前城市行 */}
          <div className="flex items-center justify-between rounded-2xl bg-cream-50 px-3.5 py-2.5 dark:bg-night-elevated/80">
            <span className="text-xs font-medium text-ink-500 dark:text-ink-400">
              当前天气城市
            </span>
            <span className="inline-flex items-center gap-1.5 text-sm font-bold text-mint-700 dark:text-mint-300">
              <MapPin className="h-3.5 w-3.5" />
              {settings.city_name}
            </span>
          </div>

          {/* 城市搜索框（防抖自动搜索 + 下拉候选） */}
          <form onSubmit={handleSearchSubmit} className="relative mt-3">
            <div className="flex items-center gap-2 rounded-2xl border border-cream-200 bg-cream-50/70 px-3 py-2 focus-within:border-mint-500 focus-within:bg-white dark:border-night-border dark:bg-night-elevated/70 dark:focus-within:border-mint-400 dark:focus-within:bg-night-elevated">
              {searching ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-mint-500" />
              ) : (
                <Search className="h-4 w-4 shrink-0 text-ink-400" />
              )}
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="搜中文城市名切换，如 上海、北京、深圳"
                className="min-w-0 flex-1 bg-transparent text-sm text-ink-900 placeholder:text-ink-400 focus:outline-none dark:text-ink-50 dark:placeholder:text-ink-400"
              />
              {keyword && (
                <button
                  type="button"
                  onClick={() => setKeyword('')}
                  className="flex h-6 w-6 items-center justify-center rounded-full bg-cream-200/80 text-ink-600 transition-transform active:scale-90 dark:bg-night-border dark:text-ink-300"
                  aria-label="清空搜索"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* 下拉搜索结果 */}
            {results.length > 0 && (
              <ul className="mt-2 divide-y divide-cream-200/70 overflow-hidden rounded-2xl border border-cream-200 bg-white shadow-card dark:divide-night-border dark:border-night-border dark:bg-night-elevated dark:shadow-card-dark">
                {results.map((item, idx) => (
                  <li key={`${item.name}-${item.latitude}-${idx}`}>
                    <button
                      type="button"
                      onClick={() => void handlePickCity(item)}
                      className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors hover:bg-mint-50/60 active:bg-mint-100/70 dark:hover:bg-mint-900/30"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-ink-900 dark:text-ink-50">
                          {item.name}
                        </p>
                        <p className="truncate text-[11px] text-ink-400">
                          {item.display_name}
                        </p>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold text-mint-600 dark:text-mint-300">
                        切换
                        <ChevronRight className="h-3.5 w-3.5" />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {searchError && (
              <p className="mt-2 text-xs text-red-600 dark:text-red-300">
                {searchError}
              </p>
            )}

            {searchedOnce && results.length === 0 && !searching && !searchError && (
              <p className="mt-2 text-xs text-ink-400">
                没搜到匹配城市，可以试试只输入城市名（如“杭州”“南京”）。
              </p>
            )}
          </form>

          {/* 通勤时间选择器 */}
          <div className="mt-4 border-t border-cream-200/70 pt-3.5 dark:border-night-border">
            <div className="mb-2.5 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-ink-700 dark:text-ink-200">
                <Clock className="h-3.5 w-3.5 text-mint-600 dark:text-mint-400" />
                通勤时段
              </span>
              <span className="text-[11px] text-ink-400">
                用于首页体感重点与推荐计算
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {[
                {
                  field: 'commute_morning_hour' as const,
                  label: '早上出门',
                  value: settings.commute_morning_hour,
                  Icon: Sunrise,
                  iconClass: 'text-warm-500 dark:text-warm-300',
                },
                {
                  field: 'commute_evening_hour' as const,
                  label: '傍晚下班',
                  value: settings.commute_evening_hour,
                  Icon: Sunset,
                  iconClass: 'text-mint-600 dark:text-mint-300',
                },
              ].map(({ field, label, value, Icon, iconClass }) => (
                <div
                  key={field}
                  className="rounded-2xl border border-cream-200/90 bg-cream-50/80 p-3 dark:border-night-border dark:bg-night-elevated/70"
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-ink-600 dark:text-ink-300">
                    <Icon className={`h-3.5 w-3.5 ${iconClass}`} />
                    <span>{label}</span>
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-1">
                    <button
                      type="button"
                      onClick={() => void handleCommuteChange(field, value - 1)}
                      aria-label={`${label}减一小时`}
                      className="flex h-8 w-8 items-center justify-center rounded-xl border border-cream-200 bg-white text-ink-700 transition-transform active:scale-90 dark:border-night-border dark:bg-night-surface dark:text-ink-200"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>

                    <label className="relative flex-1 text-center">
                      <span className="sr-only">{label}</span>
                      <select
                        value={value}
                        onChange={(e) =>
                          void handleCommuteChange(field, Number(e.target.value))
                        }
                        className="w-full cursor-pointer appearance-none bg-transparent text-center text-lg font-extrabold tracking-tight text-ink-900 tabular-nums focus:outline-none dark:text-ink-50"
                      >
                        {HOURS.map((h) => (
                          <option
                            key={h}
                            value={h}
                            className="bg-white text-ink-900 dark:bg-night-surface dark:text-ink-50"
                          >
                            {String(h).padStart(2, '0')}:00
                          </option>
                        ))}
                      </select>
                    </label>

                    <button
                      type="button"
                      onClick={() => void handleCommuteChange(field, value + 1)}
                      aria-label={`${label}加一小时`}
                      className="flex h-8 w-8 items-center justify-center rounded-xl border border-cream-200 bg-white text-ink-700 transition-transform active:scale-90 dark:border-night-border dark:bg-night-surface dark:text-ink-200"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 体感校准信息行 */}
          <div className="mt-3 flex items-center justify-between rounded-2xl bg-cream-50/80 px-3.5 py-2.5 text-xs dark:bg-night-elevated/60">
            <span className="inline-flex items-center gap-1.5 text-ink-500 dark:text-ink-400">
              <Thermometer className="h-3.5 w-3.5 text-warm-500" />
              个人体感校准
            </span>
            <span className="font-bold text-ink-800 tabular-nums dark:text-ink-100">
              {formatTempOffsetSummary(settings.temp_offset)}
            </span>
          </div>
        </section>
      )}

      {/* 分组 2：外观（深色模式切换） */}
      <section className="rounded-3xl border border-cream-200/90 bg-white p-4 shadow-card dark:border-night-border dark:bg-night-surface dark:shadow-card-dark">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-warm-100 text-warm-600 dark:bg-warm-500/20 dark:text-warm-300">
              <Palette className="h-4 w-4" />
            </span>
            <h2 className="text-sm font-extrabold text-ink-900 dark:text-ink-50">
              外观
            </h2>
          </div>
          <span className="text-[11px] font-medium text-ink-400">
            当前：{resolvedTheme === 'dark' ? '深色' : '浅色'}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2 rounded-2xl bg-cream-100/90 p-1.5 dark:bg-night-elevated">
          {THEME_OPTIONS.map(({ mode, label, Icon }) => {
            const active = themeMode === mode;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  setThemeMode(mode);
                  showToast(
                    mode === 'system'
                      ? '外观已切换为跟随系统'
                      : `外观已切换为${label}模式`,
                    'info',
                    1800,
                  );
                }}
                className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold transition-all duration-200 ease-spring active:scale-95 ${
                  active
                    ? 'bg-white text-mint-700 shadow-sm dark:bg-night-surface dark:text-mint-300'
                    : 'text-ink-500 hover:text-ink-800 dark:text-ink-400 dark:hover:text-ink-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 分组 3：AI 识图 */}
      <section className="rounded-3xl border border-cream-200/90 bg-white p-4 shadow-card dark:border-night-border dark:bg-night-surface dark:shadow-card-dark">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-mint-100 text-mint-700 dark:bg-mint-900/50 dark:text-mint-300">
              <Sparkles className="h-4 w-4" />
            </span>
            <h2 className="text-sm font-extrabold text-ink-900 dark:text-ink-50">
              AI 识图
            </h2>
          </div>

          <div className="flex items-center gap-2">
            {aiStatus && (
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  aiStatus.configured
                    ? 'bg-mint-50 text-mint-700 ring-1 ring-mint-200 dark:bg-mint-900/45 dark:text-mint-200 dark:ring-mint-500/35'
                    : 'bg-cream-100 text-ink-500 ring-1 ring-cream-200 dark:bg-night-elevated dark:text-ink-400 dark:ring-night-border'
                }`}
              >
                {aiStatus.configured ? '已配置' : '未配置'}
              </span>
            )}
            <button
              type="button"
              onClick={() => void loadAiStatus(true)}
              disabled={refreshingAi}
              className="inline-flex items-center gap-1 rounded-xl border border-cream-200 bg-cream-50 px-2.5 py-1 text-[11px] font-semibold text-ink-600 transition-transform active:scale-95 disabled:opacity-50 dark:border-night-border dark:bg-night-elevated dark:text-ink-300"
            >
              <RefreshCw
                className={`h-3 w-3 ${refreshingAi ? 'animate-spin' : ''}`}
              />
              <span>刷新</span>
            </button>
          </div>
        </div>

        <div className="mt-3 space-y-2.5 text-xs">
          <div className="flex items-center justify-between rounded-2xl bg-cream-50 px-3.5 py-2.5 dark:bg-night-elevated/80">
            <span className="text-ink-500 dark:text-ink-400">识别模型</span>
            <span className="font-mono font-semibold text-ink-900 dark:text-ink-100">
              {aiStatus ? aiStatus.model : '读取中...'}
            </span>
          </div>

          {aiStatus?.configured ? (
            <p className="leading-relaxed text-ink-500 dark:text-ink-400">
              拍照或从相册选图录入衣物时，会自动识别品类、颜色、厚薄与保暖等级，填好后随时可以微调。
            </p>
          ) : (
            <p className="leading-relaxed text-ink-500 dark:text-ink-400">
              尚未配置 API Key。把智谱 API Key 填到根目录{' '}
              <code className="rounded bg-cream-100 px-1.5 py-0.5 font-mono text-[11px] text-ink-700 dark:bg-night-elevated dark:text-ink-200">
                .env
              </code>{' '}
              的{' '}
              <code className="rounded bg-cream-100 px-1.5 py-0.5 font-mono text-[11px] text-ink-700 dark:bg-night-elevated dark:text-ink-200">
                AI_API_KEY
              </code>{' '}
              保存即可生效（无需重启）。未配置也能正常手动点选录入。
            </p>
          )}
        </div>
      </section>

      {/* 分组 4：安装到主屏幕 */}
      <section className="rounded-3xl border border-cream-200/90 bg-white p-4 shadow-card dark:border-night-border dark:bg-night-surface dark:shadow-card-dark">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-mint-100 text-mint-700 dark:bg-mint-900/50 dark:text-mint-300">
              <Smartphone className="h-4 w-4" />
            </span>
            <h2 className="text-sm font-extrabold text-ink-900 dark:text-ink-50">
              安装到主屏幕
            </h2>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
              isStandalone
                ? 'bg-mint-50 text-mint-700 ring-1 ring-mint-200 dark:bg-mint-900/45 dark:text-mint-200 dark:ring-mint-500/35'
                : 'bg-warm-50 text-warm-600 ring-1 ring-warm-200 dark:bg-warm-500/15 dark:text-warm-300 dark:ring-warm-500/30'
            }`}
          >
            {isStandalone ? '已安装' : '像 App 一样打开'}
          </span>
        </div>

        {isStandalone ? (
          <div className="mt-3 flex items-center gap-3 rounded-2xl border border-mint-200/80 bg-mint-50/75 p-3 dark:border-mint-500/30 dark:bg-mint-950/45">
            <img
              src="/icons/icon-192.png"
              alt="明日穿搭图标"
              className="h-11 w-11 shrink-0 rounded-2xl shadow-sm"
            />
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1 text-xs font-bold text-mint-900 dark:text-mint-100">
                <Check className="h-3.5 w-3.5 text-mint-600 dark:text-mint-300" />
                已在主屏幕全屏运行
              </p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-mint-800/85 dark:text-mint-200/80">
                平时直接点桌面小衣柜图标就能秒开，查看明天通勤天气与穿搭推荐。
              </p>
            </div>
          </div>
        ) : (
          <div className="mt-3 space-y-2.5 text-xs text-ink-600 dark:text-ink-300">
            <div className="flex items-center gap-3 rounded-2xl bg-cream-50 p-3 dark:bg-night-elevated/80">
              <img
                src="/icons/icon-192.png"
                alt="明日穿搭图标"
                className="h-11 w-11 shrink-0 rounded-2xl shadow-sm"
              />
              <p className="leading-relaxed text-ink-600 dark:text-ink-300">
                添加到手机桌面后，点小衣柜图标就能全屏打开，像原生 App 一样顺手。
              </p>
            </div>

            <div className="space-y-1 rounded-2xl bg-cream-50 p-3.5 dark:bg-night-elevated/70">
              <p className="font-bold text-ink-900 dark:text-ink-50">
                iPhone（使用自带 Safari）
              </p>
              <ol className="list-decimal space-y-1 pl-4 leading-relaxed text-ink-600 dark:text-ink-300">
                <li>确认是用系统自带 Safari 打开本页</li>
                <li>点底部中间的「分享」按钮（方框带向上箭头）</li>
                <li>往下滑选「添加到主屏幕」，点右上角「添加」</li>
              </ol>
            </div>

            <div className="space-y-1 rounded-2xl bg-cream-50 p-3.5 dark:bg-night-elevated/70">
              <p className="font-bold text-ink-900 dark:text-ink-50">
                安卓手机（使用 Chrome）
              </p>
              <ol className="list-decimal space-y-1 pl-4 leading-relaxed text-ink-600 dark:text-ink-300">
                <li>点右上角「⋮」菜单按钮</li>
                <li>选「安装应用」或「添加到主屏幕」，确认即可</li>
              </ol>
            </div>

            <p className="text-[11px] leading-relaxed text-ink-400">
              提示：打开时手机需与电脑连在同一 WiFi 下，且电脑保持运行服务。
            </p>
          </div>
        )}
      </section>

      {/* 分组 5：关于 */}
      <section className="rounded-3xl border border-cream-200/90 bg-white p-4 shadow-card dark:border-night-border dark:bg-night-surface dark:shadow-card-dark">
        <div className="mb-3 flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-cream-100 text-ink-600 dark:bg-night-elevated dark:text-ink-300">
            <Info className="h-4 w-4" />
          </span>
          <h2 className="text-sm font-extrabold text-ink-900 dark:text-ink-50">
            关于
          </h2>
        </div>

        <div className="flex items-center gap-3.5">
          <img
            src="/icons/icon-192.png"
            alt="明日穿搭助手"
            className="h-12 w-12 shrink-0 rounded-2xl shadow-sm"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className="text-sm font-extrabold text-ink-900 dark:text-ink-50">
                明日穿搭助手
              </p>
              <span className="rounded-full bg-mint-50 px-2 py-0.5 text-[10px] font-bold text-mint-700 dark:bg-mint-900/45 dark:text-mint-200">
                本地私人版
              </span>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-ink-500 dark:text-ink-400">
              衣物与照片全存在本地 SQLite 与电脑磁盘；天气采用 Open-Meteo 四模型均值，规则打分持续按你的体感反馈校准。
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
