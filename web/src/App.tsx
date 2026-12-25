import { Suspense, lazy, useCallback, useState } from 'react';
import { BottomNav, type TabKey } from './components/BottomNav';
import {
  HomeWeatherSkeleton,
  SettingsSkeleton,
  WardrobeGridSkeleton,
} from './components/Skeletons';
import { ToastProvider } from './components/Toast';
import { ThemeProvider } from './utils/theme';

const HomePage = lazy(() =>
  import('./pages/HomePage').then((m) => ({ default: m.HomePage })),
);
const WardrobePage = lazy(() =>
  import('./pages/WardrobePage').then((m) => ({ default: m.WardrobePage })),
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);

function AppShell() {
  const [tab, setTab] = useState<TabKey>('home');
  // 懒加载 + 保活：首次访问才拉取对应页面 chunk 并挂载，之后保留在 DOM 中切 tab 秒开
  const [mountedTabs, setMountedTabs] = useState<Record<TabKey, boolean>>({
    home: true,
    wardrobe: false,
    settings: false,
  });
  const [weatherSignal, setWeatherSignal] = useState(0);
  const [outfitsSignal, setOutfitsSignal] = useState(0);

  const handleTabChange = useCallback((next: TabKey) => {
    setTab(next);
    setMountedTabs((prev) => (prev[next] ? prev : { ...prev, [next]: true }));
  }, []);

  const handleSettingsUpdated = useCallback(() => {
    setWeatherSignal((n) => n + 1);
  }, []);

  const handleWardrobeChanged = useCallback(() => {
    setOutfitsSignal((n) => n + 1);
  }, []);

  return (
    <div className="min-h-screen bg-cream-50 text-ink-900 transition-colors duration-300 dark:bg-night-bg dark:text-ink-50">
      <main className="mx-auto max-w-md px-4 pb-28 pt-4 safe-top">
        {mountedTabs.home && (
          <div className={tab === 'home' ? 'block animate-tab-enter' : 'hidden'}>
            <Suspense fallback={<HomeWeatherSkeleton />}>
              <HomePage
                weatherSignal={weatherSignal}
                outfitsSignal={outfitsSignal}
                onGoSettings={() => handleTabChange('settings')}
                onGoWardrobe={() => handleTabChange('wardrobe')}
              />
            </Suspense>
          </div>
        )}

        {mountedTabs.wardrobe && (
          <div className={tab === 'wardrobe' ? 'block animate-tab-enter' : 'hidden'}>
            <Suspense fallback={<WardrobeGridSkeleton />}>
              <WardrobePage onWardrobeChanged={handleWardrobeChanged} />
            </Suspense>
          </div>
        )}

        {mountedTabs.settings && (
          <div className={tab === 'settings' ? 'block animate-tab-enter' : 'hidden'}>
            <Suspense fallback={<SettingsSkeleton />}>
              <SettingsPage onSettingsUpdated={handleSettingsUpdated} />
            </Suspense>
          </div>
        )}
      </main>
      <BottomNav active={tab} onChange={handleTabChange} />
    </div>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AppShell />
      </ToastProvider>
    </ThemeProvider>
  );
}
