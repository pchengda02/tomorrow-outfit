import { CloudSun, Settings, Shirt } from 'lucide-react';

export type TabKey = 'home' | 'wardrobe' | 'settings';

interface BottomNavProps {
  active: TabKey;
  onChange: (tab: TabKey) => void;
}

const ITEMS: Array<{ key: TabKey; label: string; Icon: typeof CloudSun }> = [
  { key: 'home', label: '明日穿搭', Icon: CloudSun },
  { key: 'wardrobe', label: '衣柜', Icon: Shirt },
  { key: 'settings', label: '设置', Icon: Settings },
];

export function BottomNav({ active, onChange }: BottomNavProps) {
  const activeIndex = Math.max(
    0,
    ITEMS.findIndex((item) => item.key === active),
  );

  return (
    <nav
      aria-label="主导航"
      className="pointer-events-none fixed bottom-0 left-0 right-0 z-30 px-4 safe-bottom"
    >
      <div className="pointer-events-auto mx-auto max-w-[348px] rounded-full border border-cream-200/90 bg-white/88 p-1.5 shadow-float backdrop-blur-xl dark:border-night-border dark:bg-night-surface/90 dark:shadow-float-dark">
        <div className="relative grid grid-cols-3">
          {/* 滑动选中指示器 */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-1/3 rounded-full bg-mint-500/14 transition-transform duration-300 ease-spring dark:bg-mint-400/20"
            style={{ transform: `translateX(${activeIndex * 100}%)` }}
          />

          {ITEMS.map(({ key, label, Icon }) => {
            const isActive = active === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => onChange(key)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative z-10 flex flex-col items-center justify-center gap-0.5 rounded-full py-2 text-[11px] font-semibold transition-all duration-200 ease-spring active:scale-95 ${
                  isActive
                    ? 'text-mint-700 dark:text-mint-300'
                    : 'text-ink-400 hover:text-ink-700 dark:text-ink-400 dark:hover:text-ink-200'
                }`}
              >
                <Icon
                  className={`h-5 w-5 transition-transform duration-200 ease-spring ${
                    isActive ? 'scale-105' : ''
                  }`}
                  strokeWidth={isActive ? 2.3 : 1.8}
                />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </nav>
  );
}
