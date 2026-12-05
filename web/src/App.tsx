import { ArrowLeft, ChartNoAxesColumn, CircleAlert, CircleCheck, House, ListOrdered, Settings, Target, WalletCards } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { store, useStore } from './store';
import { AppearancePage, BalancePage, BillsPage, HistoryPage, PlannedPage, SettingsPage } from './ui/pages';
import { Route, go, goBack, isTab, useRoute } from './ui/router';
import { ActivityScreen, BudgetsScreen, GoalsScreen, HomeScreen, InsightsScreen } from './ui/screens';
import { LogoMark } from './ui/shared';
import { SheetHost, SheetSpec, UiContext } from './ui/sheets';

const TAB_ITEMS: { route: Route; label: string; icon: typeof House }[] = [
  { route: 'home', label: 'Home', icon: House },
  { route: 'budgets', label: 'Envelopes', icon: WalletCards },
  { route: 'goals', label: 'Goals', icon: Target },
  { route: 'activity', label: 'Activity', icon: ListOrdered },
  { route: 'insights', label: 'Insights', icon: ChartNoAxesColumn },
];

const PAGE_TITLES: Partial<Record<Route, string>> = {
  settings: 'Settings',
  appearance: 'Appearance',
  bills: 'Recurring bills',
  planned: 'Planned payments',
  balance: 'Balance and salary',
  history: 'Spending history',
};

function Screen(props: { route: Route }) {
  switch (props.route) {
    case 'budgets':
      return <BudgetsScreen />;
    case 'goals':
      return <GoalsScreen />;
    case 'activity':
      return <ActivityScreen />;
    case 'insights':
      return <InsightsScreen />;
    case 'settings':
      return <SettingsPage />;
    case 'appearance':
      return <AppearancePage />;
    case 'bills':
      return <BillsPage />;
    case 'planned':
      return <PlannedPage />;
    case 'balance':
      return <BalancePage />;
    case 'history':
      return <HistoryPage />;
    default:
      return <HomeScreen />;
  }
}

export function App() {
  const s = useStore();
  const route = useRoute();
  const [sheet, setSheet] = useState<{ spec: SheetSpec; key: number } | null>(null);

  const open = useCallback((spec: SheetSpec) => setSheet((prev) => ({ spec, key: (prev?.key ?? 0) + 1 })), []);
  const close = useCallback(() => setSheet(null), []);
  const ui = useMemo(() => ({ open, close }), [open, close]);

  // Keep the clock fresh so "today", cycles and due dates stay correct.
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === 'visible') store.tick();
    };
    const timer = window.setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('focus', tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('focus', tick);
    };
  }, []);

  useEffect(() => {
    document.title = isTab(route) ? 'SpendWatch' : `${PAGE_TITLES[route]} · SpendWatch`;
  }, [route]);

  if (s.status === 'loading') {
    return (
      <div className="boot loading" role="status" aria-label="Loading SpendWatch">
        <LogoMark className="boot-mark" />
      </div>
    );
  }

  if (s.status === 'error') {
    return (
      <div className="boot" role="alert">
        <div>
          <LogoMark className="boot-mark" />
          <h1 className="screen-title">SpendWatch could not open your data</h1>
          <p className="screen-intro" style={{ marginInline: 'auto' }}>
            {s.error || 'Storage is unavailable.'} Your data has not been changed. Close the app and open it again.
          </p>
          <button type="button" className="btn btn-primary" style={{ marginTop: 16 }} onClick={() => window.location.reload()}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  const tab = isTab(route);

  return (
    <UiContext.Provider value={ui}>
      <div className={`shell${tab ? '' : ' no-tabbar'}`}>
        <header className="header">
          <div className="column header-inner">
            {tab ? (
              <div className="brand">
                <LogoMark className="brand-mark" />
                <span className="header-title">SpendWatch</span>
              </div>
            ) : (
              <>
                <button type="button" className="icon-btn" style={{ marginInlineStart: -10 }} aria-label="Back" onClick={goBack}>
                  <ArrowLeft size={22} />
                </button>
                <h1 className="header-title">{PAGE_TITLES[route]}</h1>
              </>
            )}
            {tab && (
              <div className="header-actions">
                <button type="button" className="icon-btn" aria-label="Settings" onClick={() => go('settings')}>
                  <Settings size={22} />
                </button>
              </div>
            )}
          </div>
        </header>

        <main className="column main" key={route}>
          <Screen route={route} />
        </main>

        {tab && (
          <nav className="tabbar" aria-label="Main">
            <div className="column tabbar-inner">
              {TAB_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <button key={item.route} type="button" className="tab" aria-current={route === item.route ? 'page' : undefined} onClick={() => go(item.route)}>
                    <span className="tab-icon">
                      <Icon size={20} aria-hidden="true" />
                    </span>
                    {item.label}
                  </button>
                );
              })}
            </div>
          </nav>
        )}
      </div>

      {sheet && <SheetHost key={sheet.key} spec={sheet.spec} onClose={close} />}

      <div className="toasts" aria-live="polite" style={tab ? undefined : { bottom: 'calc(env(safe-area-inset-bottom, 0px) + 16px)' }}>
        {s.updateReady && (
          <div className="toast">
            <span className="grow">A new version is ready.</span>
            <button type="button" className="link-btn" onClick={() => window.location.reload()}>
              Reload
            </button>
          </div>
        )}
        {s.toasts.map((t) => (
          <div key={t.id} className={`toast ${t.tone}`} role={t.tone === 'neg' ? 'alert' : 'status'}>
            {t.tone === 'pos' && <CircleCheck size={18} aria-hidden="true" />}
            {t.tone === 'neg' && <CircleAlert size={18} aria-hidden="true" />}
            <span className="grow">{t.text}</span>
            {t.action && (
              <button type="button" className="link-btn" onClick={t.action.run}>
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </UiContext.Provider>
  );
}
