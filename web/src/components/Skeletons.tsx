export function HomeWeatherSkeleton() {
  return (
    <div className="space-y-4">
      {/* 顶部栏占位 */}
      <div className="flex items-center justify-between">
        <div className="h-9 w-28 rounded-full skeleton-shimmer" />
        <div className="h-9 w-24 rounded-full skeleton-shimmer" />
      </div>

      {/* 天气 Hero 卡骨架 */}
      <div className="rounded-3xl border border-cream-200/80 bg-white p-5 shadow-card dark:border-night-border dark:bg-night-surface dark:shadow-card-dark">
        <div className="flex items-start justify-between">
          <div className="space-y-2.5">
            <div className="h-3.5 w-32 rounded-full skeleton-shimmer" />
            <div className="h-12 w-36 rounded-2xl skeleton-shimmer" />
            <div className="h-4 w-24 rounded-full skeleton-shimmer" />
          </div>
          <div className="h-16 w-16 rounded-3xl skeleton-shimmer" />
        </div>
        <div className="mt-5 grid grid-cols-2 gap-3">
          <div className="h-24 rounded-2xl skeleton-shimmer" />
          <div className="h-24 rounded-2xl skeleton-shimmer" />
        </div>
        <div className="mt-4 grid grid-cols-3 gap-2">
          <div className="h-12 rounded-2xl skeleton-shimmer" />
          <div className="h-12 rounded-2xl skeleton-shimmer" />
          <div className="h-12 rounded-2xl skeleton-shimmer" />
        </div>
      </div>

      {/* 逐小时曲线骨架 */}
      <div className="rounded-3xl border border-cream-200/80 bg-white p-4 shadow-card dark:border-night-border dark:bg-night-surface dark:shadow-card-dark">
        <div className="mb-3 flex justify-between">
          <div className="h-4 w-28 rounded-full skeleton-shimmer" />
          <div className="h-3.5 w-20 rounded-full skeleton-shimmer" />
        </div>
        <div className="h-28 w-full rounded-2xl skeleton-shimmer" />
      </div>
    </div>
  );
}

export function OutfitsSkeleton() {
  return (
    <div className="space-y-3.5">
      {[1, 2].map((n) => (
        <div
          key={n}
          className="rounded-3xl border border-cream-200/80 bg-white p-4 shadow-card dark:border-night-border dark:bg-night-surface dark:shadow-card-dark"
        >
          <div className="flex items-center justify-between">
            <div className="h-5 w-32 rounded-full skeleton-shimmer" />
            <div className="h-11 w-11 rounded-full skeleton-shimmer" />
          </div>
          <div className="mt-3.5 flex gap-2.5 overflow-hidden">
            {[1, 2, 3].map((k) => (
              <div
                key={k}
                className="aspect-[4/5] w-28 shrink-0 rounded-2xl skeleton-shimmer"
              />
            ))}
          </div>
          <div className="mt-3.5 h-14 rounded-2xl skeleton-shimmer" />
          <div className="mt-3.5 h-11 rounded-2xl skeleton-shimmer" />
        </div>
      ))}
    </div>
  );
}

export function WardrobeGridSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-3.5">
      {[1, 2, 3, 4].map((n) => (
        <div
          key={n}
          className="overflow-hidden rounded-3xl border border-cream-200/80 bg-white shadow-card dark:border-night-border dark:bg-night-surface dark:shadow-card-dark"
        >
          <div className="aspect-[4/5] w-full skeleton-shimmer" />
        </div>
      ))}
    </div>
  );
}

export function SettingsSkeleton() {
  return (
    <div className="space-y-4">
      {[1, 2, 3].map((n) => (
        <div
          key={n}
          className="rounded-3xl border border-cream-200/80 bg-white p-4 shadow-card dark:border-night-border dark:bg-night-surface dark:shadow-card-dark"
        >
          <div className="h-4 w-24 rounded-full skeleton-shimmer" />
          <div className="mt-3.5 h-11 rounded-2xl skeleton-shimmer" />
          <div className="mt-2.5 h-11 rounded-2xl skeleton-shimmer" />
        </div>
      ))}
    </div>
  );
}
