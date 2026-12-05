import { useSyncExternalStore } from 'react';

export const TABS = ['home', 'budgets', 'goals', 'activity', 'insights'] as const;
export const PAGES = ['settings', 'bills', 'planned', 'balance', 'history', 'appearance'] as const;
export type Route = (typeof TABS)[number] | (typeof PAGES)[number];

function parse(hash: string): Route {
  const name = hash.replace(/^#\/?/, '').split(/[/?]/)[0];
  if ((TABS as readonly string[]).includes(name) || (PAGES as readonly string[]).includes(name)) return name as Route;
  return 'home';
}

function subscribe(listener: () => void): () => void {
  window.addEventListener('hashchange', listener);
  window.addEventListener('popstate', listener);
  return () => {
    window.removeEventListener('hashchange', listener);
    window.removeEventListener('popstate', listener);
  };
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  return parse(hash);
}

export function isTab(route: Route): boolean {
  return (TABS as readonly string[]).includes(route);
}

/** Tabs replace the current entry (Back leaves the app); pages push (Back returns). */
export function go(route: Route): void {
  const target = `#/${route}`;
  if (window.location.hash === target) return;
  if (isTab(route) && isTab(parse(window.location.hash))) {
    window.history.replaceState(null, '', target);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    window.location.hash = target;
  }
  window.scrollTo(0, 0);
}

export function goBack(): void {
  if (window.history.length > 1) window.history.back();
  else go('home');
}
