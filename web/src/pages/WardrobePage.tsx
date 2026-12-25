import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CloudRain,
  Flame,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Shirt,
  Sparkles,
  Wind,
} from 'lucide-react';
import {
  createGarment,
  deleteGarment,
  fetchGarments,
  updateGarment,
  uploadGarmentThumbnail,
  type GarmentCategory,
  type GarmentItem,
} from '../api/client';
import {
  GarmentFormModal,
  type GarmentFormValues,
} from '../components/GarmentFormModal';
import { WardrobeGridSkeleton } from '../components/Skeletons';
import { useToast } from '../components/Toast';
import { CACHE_KEYS, readCache, writeCache } from '../utils/cache';
import {
  CATEGORY_LABEL_MAP,
  CATEGORY_OPTIONS,
  COLOR_SWATCH_MAP,
  STYLE_LABEL_MAP,
  THICKNESS_LABEL_MAP,
} from '../utils/garmentMeta';
import {
  generateThumbnailFromUrl,
  processGarmentImage,
  type ProcessedGarmentImage,
} from '../utils/imageProcess';

type FilterTab = 'all' | GarmentCategory;

const FILTER_TABS: Array<{ value: FilterTab; label: string }> = [
  { value: 'all', label: '全部' },
  ...CATEGORY_OPTIONS,
];

interface WardrobePageProps {
  onWardrobeChanged: () => void;
}

function WarmthDots({ level }: { level: number }) {
  const activeColor =
    level >= 4
      ? 'bg-warm-400'
      : level === 3
        ? 'bg-amber-300'
        : 'bg-mint-300';

  return (
    <span
      className="inline-flex items-center gap-1 rounded-full bg-ink-950/65 px-2 py-1 text-[10px] font-bold text-white backdrop-blur-md"
      aria-label={`保暖 ${level} 级`}
    >
      <Flame
        className={`h-3 w-3 ${
          level >= 4
            ? 'text-warm-300'
            : level === 3
              ? 'text-amber-300'
              : 'text-mint-300'
        }`}
      />
      <span className="flex items-center gap-0.5">
        {[1, 2, 3, 4, 5].map((n) => (
          <span
            key={n}
            className={`h-1.5 w-1.5 rounded-full ${
              n <= level ? activeColor : 'bg-white/25'
            }`}
          />
        ))}
      </span>
    </span>
  );
}

export function WardrobePage({ onWardrobeChanged }: WardrobePageProps) {
  const { showToast } = useToast();

  // SWR：缓存全量衣物，分类切换瞬时响应零白屏
  const [allGarments, setAllGarments] = useState<GarmentItem[]>(
    () => readCache<GarmentItem[]>(CACHE_KEYS.garments) ?? [],
  );
  const [loading, setLoading] = useState<boolean>(
    () => readCache<GarmentItem[]>(CACHE_KEYS.garments) === null,
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<FilterTab>('all');

  // 拍照 / 选图处理状态
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [processedImage, setProcessedImage] =
    useState<ProcessedGarmentImage | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  // 编辑状态
  const [editingGarment, setEditingGarment] = useState<GarmentItem | null>(null);

  // 提交状态
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const albumInputRef = useRef<HTMLInputElement | null>(null);
  const allGarmentsRef = useRef(allGarments);
  allGarmentsRef.current = allGarments;
  const backfilledIdsRef = useRef<Set<string>>(new Set());

  // 存量无缩略图衣物自动静默回填：后台逐张生成 ≤400px 缩略图并补传，无需达哥手动操作
  const backfillMissingThumbnails = useCallback(
    async (list: GarmentItem[]) => {
      const pending = list.filter(
        (item) => !item.thumb_path && !backfilledIdsRef.current.has(item.id),
      );
      if (pending.length === 0) return;

      let updatedCount = 0;
      for (const item of pending) {
        backfilledIdsRef.current.add(item.id);
        try {
          const thumbBlob = await generateThumbnailFromUrl(item.image_url);
          const updated = await uploadGarmentThumbnail(item.id, thumbBlob);
          updatedCount += 1;
          setAllGarments((prev) => {
            const next = prev.map((g) => (g.id === updated.id ? updated : g));
            writeCache(CACHE_KEYS.garments, next);
            return next;
          });
        } catch {
          // 静默跳过单张异常，不影响衣柜正常展示（原图兜底）
        }
      }
      if (updatedCount > 0) {
        onWardrobeChanged();
      }
    },
    [onWardrobeChanged],
  );

  // 释放压缩预览 ObjectURL，防止内存泄漏
  useEffect(() => {
    return () => {
      if (processedImage?.previewUrl) {
        URL.revokeObjectURL(processedImage.previewUrl);
      }
    };
  }, [processedImage]);

  const loadList = useCallback(async (silent = false) => {
    if (allGarmentsRef.current.length === 0 && !silent) {
      setLoading(true);
    }
    setLoadError(null);
    try {
      const list = await fetchGarments('all');
      setAllGarments(list);
      writeCache(CACHE_KEYS.garments, list);
      void backfillMissingThumbnails(list);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '加载衣柜失败';
      if (allGarmentsRef.current.length === 0) {
        setLoadError(msg);
      }
    } finally {
      setLoading(false);
    }
  }, [backfillMissingThumbnails]);

  useEffect(() => {
    void loadList(false);
  }, [loadList]);

  const categoryCounts = useMemo(() => {
    const counts: Record<FilterTab, number> = {
      all: allGarments.length,
      outer: 0,
      top: 0,
      bottom: 0,
      shoes: 0,
      accessory: 0,
    };
    for (const item of allGarments) {
      counts[item.category] = (counts[item.category] ?? 0) + 1;
    }
    return counts;
  }, [allGarments]);

  const visibleGarments = useMemo(() => {
    if (activeFilter === 'all') return allGarments;
    return allGarments.filter((g) => g.category === activeFilter);
  }, [allGarments, activeFilter]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setProcessingPhoto(true);
    setModalError(null);
    try {
      const processed = await processGarmentImage(file);
      setProcessedImage(processed);
      setCreateOpen(true);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : '图片处理失败，请重试',
        'error',
      );
    } finally {
      setProcessingPhoto(false);
    }
  };

  const triggerCamera = () => cameraInputRef.current?.click();
  const triggerAlbum = () => albumInputRef.current?.click();

  const closeCreateModal = () => {
    if (submitting) return;
    setCreateOpen(false);
    setProcessedImage(null);
    setModalError(null);
  };

  const closeEditModal = () => {
    if (submitting) return;
    setEditingGarment(null);
    setModalError(null);
  };

  const handleCreateSubmit = async (values: GarmentFormValues) => {
    if (!processedImage) return;
    setSubmitting(true);
    setModalError(null);
    try {
      const created = await createGarment({
        image: processedImage.blob,
        thumbnail: processedImage.thumbBlob,
        filename: 'garment.jpg',
        name: values.name || undefined,
        sub_category: values.sub_category || undefined,
        category: values.category,
        color: values.color,
        thickness: values.thickness,
        warmth_level: values.warmth_level,
        style: values.style,
        is_windproof: values.is_windproof,
        is_waterproof: values.is_waterproof,
        ai_raw_json: values.ai_raw_json || undefined,
      });
      const next = [created, ...allGarmentsRef.current];
      setAllGarments(next);
      writeCache(CACHE_KEYS.garments, next);
      setCreateOpen(false);
      setProcessedImage(null);
      if (activeFilter !== 'all' && activeFilter !== values.category) {
        setActiveFilter(values.category);
      }
      showToast(`已收录「${created.name}」`, 'success');
      onWardrobeChanged();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : '保存失败，请重试');
    } finally {
      setSubmitting(false);
    }
  };

  // 编辑：乐观更新，失败回滚 + toast
  const handleEditSubmit = async (values: GarmentFormValues) => {
    if (!editingGarment) return;
    const targetId = editingGarment.id;
    const previous = allGarmentsRef.current;

    const optimisticItem: GarmentItem = {
      ...editingGarment,
      name: values.name || editingGarment.name,
      sub_category: values.sub_category || null,
      category: values.category,
      color: values.color,
      thickness: values.thickness,
      warmth_level: values.warmth_level,
      style: values.style,
      is_windproof: values.is_windproof,
      is_waterproof: values.is_waterproof,
    };

    const optimisticList = previous.map((g) =>
      g.id === targetId ? optimisticItem : g,
    );
    setAllGarments(optimisticList);
    writeCache(CACHE_KEYS.garments, optimisticList);
    setEditingGarment(null);
    setModalError(null);

    try {
      const saved = await updateGarment(targetId, {
        name: values.name,
        sub_category: values.sub_category || null,
        category: values.category,
        color: values.color,
        thickness: values.thickness,
        warmth_level: values.warmth_level,
        style: values.style,
        is_windproof: values.is_windproof,
        is_waterproof: values.is_waterproof,
      });
      const committed = allGarmentsRef.current.map((g) =>
        g.id === targetId ? saved : g,
      );
      setAllGarments(committed);
      writeCache(CACHE_KEYS.garments, committed);
      showToast('已更新衣物标签', 'success');
      onWardrobeChanged();
    } catch (err) {
      setAllGarments(previous);
      writeCache(CACHE_KEYS.garments, previous);
      showToast(
        err instanceof Error ? err.message : '更新失败，已恢复原标签',
        'error',
      );
    }
  };

  // 删除：先乐观移出列表并关闭弹窗，失败回滚 + toast
  const handleDelete = async (id: string) => {
    const previous = allGarmentsRef.current;
    const removed = previous.find((g) => g.id === id);
    const optimisticList = previous.filter((g) => g.id !== id);

    setEditingGarment(null);
    setModalError(null);
    setAllGarments(optimisticList);
    writeCache(CACHE_KEYS.garments, optimisticList);

    try {
      await deleteGarment(id);
      showToast(
        removed ? `已删除「${removed.name}」` : '已删除衣物',
        'success',
      );
      onWardrobeChanged();
    } catch (err) {
      setAllGarments(previous);
      writeCache(CACHE_KEYS.garments, previous);
      showToast(
        err instanceof Error ? err.message : '删除失败，已恢复该衣物',
        'error',
      );
    }
  };

  const defaultCreateCategory: GarmentCategory =
    activeFilter === 'all' ? 'top' : activeFilter;

  return (
    <div className="space-y-4">
      {/* 隐藏文件选择器 */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileChange}
        className="hidden"
      />
      <input
        ref={albumInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* 顶部标题 */}
      <header className="flex items-end justify-between gap-2 px-0.5">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-ink-900 dark:text-ink-50">
            我的衣柜
          </h1>
          <p className="mt-0.5 text-xs text-ink-500 dark:text-ink-400">
            本地存图 · 拍完自动压缩并 AI 识图
          </p>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-cream-200 bg-white px-3 py-1 text-xs font-bold text-ink-700 shadow-sm tabular-nums dark:border-night-border dark:bg-night-surface dark:text-ink-200">
          共 {allGarments.length} 件
        </span>
      </header>

      {/* 醒目双入口大卡：拍照录入 + 相册选图 */}
      <div className="grid grid-cols-[1.35fr_1fr] gap-3">
        <button
          type="button"
          onClick={triggerCamera}
          disabled={processingPhoto}
          className="relative flex items-center gap-3 overflow-hidden rounded-3xl bg-gradient-to-br from-mint-500 to-mint-600 p-4 text-left text-white shadow-glow-mint transition-transform duration-200 ease-spring active:scale-[0.97] disabled:opacity-60"
        >
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/20 backdrop-blur-sm">
            {processingPhoto ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <Camera className="h-5 w-5" />
            )}
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold leading-tight">
              {processingPhoto ? '正在处理...' : '拍照录入'}
            </div>
            <div className="mt-1 inline-flex items-center gap-1 text-[11px] text-mint-50/90">
              <Sparkles className="h-3 w-3 shrink-0" />
              <span className="truncate">AI 自动填标签</span>
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={triggerAlbum}
          disabled={processingPhoto}
          className="flex items-center gap-2.5 rounded-3xl border border-cream-200/90 bg-white p-4 text-left shadow-card transition-transform duration-200 ease-spring active:scale-[0.97] disabled:opacity-60 dark:border-night-border dark:bg-night-surface dark:shadow-card-dark"
        >
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-warm-50 text-warm-500 dark:bg-warm-500/15 dark:text-warm-300">
            <ImageIcon className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold leading-tight text-ink-900 dark:text-ink-50">
              从相册选
            </div>
            <div className="mt-1 truncate text-[11px] text-ink-400 dark:text-ink-400">
              本地旧照导入
            </div>
          </div>
        </button>
      </div>

      {/* 分类筛选 chips 横滑带选中动画 */}
      <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 py-0.5">
        {FILTER_TABS.map((tab) => {
          const active = activeFilter === tab.value;
          const count = categoryCounts[tab.value];
          return (
            <button
              key={tab.value}
              type="button"
              onClick={() => setActiveFilter(tab.value)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold transition-all duration-200 ease-spring active:scale-95 ${
                active
                  ? 'bg-ink-900 text-cream-50 shadow-sm dark:bg-mint-500 dark:text-white'
                  : 'border border-cream-200/90 bg-white text-ink-600 hover:border-mint-300 dark:border-night-border dark:bg-night-surface dark:text-ink-300'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums ${
                  active
                    ? 'bg-white/20 text-white'
                    : 'bg-cream-100 text-ink-500 dark:bg-night-elevated dark:text-ink-400'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* 首次加载骨架 */}
      {loading && allGarments.length === 0 && <WardrobeGridSkeleton />}

      {/* 加载失败 */}
      {!loading && loadError && allGarments.length === 0 && (
        <div className="rounded-3xl border border-red-200/80 bg-white p-6 text-center shadow-card dark:border-red-500/30 dark:bg-night-surface dark:shadow-card-dark">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-500 dark:bg-red-500/15 dark:text-red-300">
            <AlertCircle className="h-6 w-6" />
          </div>
          <p className="mt-3 text-sm font-bold text-ink-900 dark:text-ink-50">
            衣柜加载失败
          </p>
          <p className="mt-1 text-xs text-ink-500 dark:text-ink-300">{loadError}</p>
          <button
            type="button"
            onClick={() => void loadList(false)}
            className="mt-4 inline-flex items-center gap-1.5 rounded-2xl bg-mint-500 px-4 py-2.5 text-xs font-semibold text-white transition-transform active:scale-95"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            重新加载
          </button>
        </div>
      )}

      {/* 空状态 */}
      {!loading && !loadError && visibleGarments.length === 0 && (
        <div className="rounded-3xl border border-dashed border-cream-300 bg-white px-5 py-9 text-center shadow-card dark:border-night-border dark:bg-night-surface dark:shadow-card-dark">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-3xl bg-mint-50 text-mint-600 dark:bg-mint-900/40 dark:text-mint-300">
            <Shirt className="h-7 w-7" />
          </div>
          {activeFilter === 'all' ? (
            <>
              <h2 className="mt-3.5 text-base font-extrabold text-ink-900 dark:text-ink-50">
                衣柜还是空的
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-500 dark:text-ink-300">
                拍几件常穿的外套、内搭、下装和鞋放进来，AI 会自动帮你填好标签，
                明天就能按通勤天气直接推荐穿搭。
              </p>
              <div className="mt-5 flex justify-center gap-2.5">
                <button
                  type="button"
                  onClick={triggerCamera}
                  className="inline-flex items-center gap-1.5 rounded-2xl bg-mint-500 px-4 py-2.5 text-xs font-semibold text-white shadow-glow-mint transition-transform active:scale-95"
                >
                  <Camera className="h-4 w-4" />
                  拍第一件衣服
                </button>
                <button
                  type="button"
                  onClick={triggerAlbum}
                  className="inline-flex items-center gap-1.5 rounded-2xl border border-cream-200 bg-cream-50 px-4 py-2.5 text-xs font-semibold text-ink-700 transition-transform active:scale-95 dark:border-night-border dark:bg-night-elevated dark:text-ink-200"
                >
                  <ImageIcon className="h-4 w-4" />
                  从相册选
                </button>
              </div>
            </>
          ) : (
            <>
              <h2 className="mt-3.5 text-base font-extrabold text-ink-900 dark:text-ink-50">
                还没有「{CATEGORY_LABEL_MAP[activeFilter]}」
              </h2>
              <p className="mt-1.5 text-xs text-ink-500 dark:text-ink-300">
                拍一张或从相册选一张，会自动归类到「{CATEGORY_LABEL_MAP[activeFilter]}」。
              </p>
              <button
                type="button"
                onClick={triggerCamera}
                className="mt-4 inline-flex items-center gap-1.5 rounded-2xl bg-mint-500 px-4 py-2.5 text-xs font-semibold text-white shadow-glow-mint transition-transform active:scale-95"
              >
                <Camera className="h-4 w-4" />
                录入{CATEGORY_LABEL_MAP[activeFilter]}
              </button>
            </>
          )}
        </div>
      )}

      {/* 衣物网格卡片（照片占满 + 底部渐变遮罩 + 保暖点阵） */}
      {visibleGarments.length > 0 && (
        <div className="grid grid-cols-2 gap-3.5">
          {visibleGarments.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setModalError(null);
                setEditingGarment(item);
              }}
              className="group relative overflow-hidden rounded-3xl border border-cream-200/80 bg-cream-100 text-left shadow-card transition-transform duration-200 ease-spring active:scale-[0.97] dark:border-night-border dark:bg-night-surface dark:shadow-card-dark"
            >
              <div className="relative aspect-[4/5] w-full overflow-hidden bg-cream-100 dark:bg-night-elevated">
                <img
                  src={item.thumb_url || item.image_url}
                  alt={item.name}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover transition-transform duration-300 ease-spring group-hover:scale-[1.03]"
                />

                {/* 左上角：防护小标 */}
                {(item.is_windproof || item.is_waterproof) && (
                  <div className="absolute left-2.5 top-2.5 flex gap-1">
                    {item.is_windproof && (
                      <span
                        title="防风"
                        className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-white/85 text-mint-700 shadow-sm backdrop-blur-sm"
                      >
                        <Wind className="h-3.5 w-3.5" />
                      </span>
                    )}
                    {item.is_waterproof && (
                      <span
                        title="防水/耐雨"
                        className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-white/85 text-sky-600 shadow-sm backdrop-blur-sm"
                      >
                        <CloudRain className="h-3.5 w-3.5" />
                      </span>
                    )}
                  </div>
                )}

                {/* 右上角：保暖等级点阵 */}
                <div className="absolute right-2.5 top-2.5">
                  <WarmthDots level={item.warmth_level} />
                </div>

                {/* 底部渐变遮罩叠加名称与核心属性 */}
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink-950/90 via-ink-950/50 to-transparent px-3 pb-3 pt-10">
                  <div className="truncate text-sm font-bold leading-snug text-white">
                    {item.name}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-white/85">
                    <span className="rounded-full bg-white/18 px-2 py-0.5 font-medium backdrop-blur-sm">
                      {item.sub_category
                        ? `${CATEGORY_LABEL_MAP[item.category]}·${item.sub_category}`
                        : CATEGORY_LABEL_MAP[item.category]}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          item.color === '白' ? 'border border-white/60' : ''
                        }`}
                        style={{ backgroundColor: COLOR_SWATCH_MAP[item.color] }}
                      />
                      {item.color}
                    </span>
                    <span className="text-white/50">·</span>
                    <span>{THICKNESS_LABEL_MAP[item.thickness]}</span>
                    <span className="text-white/50">·</span>
                    <span>{STYLE_LABEL_MAP[item.style]}</span>
                  </div>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* 新增录入弹窗 */}
      {createOpen && processedImage && (
        <GarmentFormModal
          mode="create"
          initialCategory={defaultCreateCategory}
          processedImage={processedImage}
          submitting={submitting}
          error={modalError}
          onClose={closeCreateModal}
          onRetakeCamera={triggerCamera}
          onPickAlbum={triggerAlbum}
          onSubmit={(vals) => void handleCreateSubmit(vals)}
        />
      )}

      {/* 编辑/删除弹窗 */}
      {editingGarment && (
        <GarmentFormModal
          mode="edit"
          garment={editingGarment}
          submitting={submitting}
          error={modalError}
          onClose={closeEditModal}
          onSubmit={(vals) => void handleEditSubmit(vals)}
          onDelete={(id) => void handleDelete(id)}
        />
      )}
    </div>
  );
}
