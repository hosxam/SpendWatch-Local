export interface Skin {
  id: string;
  name: string;
  /** Preview colours for the picker: [background start, background end, accent, glass, edge]. */
  swatch: [string, string, string, string, string];
}

export const SKINS: Skin[] = [
  { id: 'auto', name: 'Auto', swatch: ['#f1f5fb', '#0b1322', '#62e3f1', 'rgba(255,255,255,0.35)', 'rgba(255,255,255,0.5)'] },
  { id: 'light', name: 'Light', swatch: ['#f1f5fb', '#dbe6f6', '#0a62c9', 'rgba(255,255,255,0.8)', 'rgba(20,40,80,0.18)'] },
  { id: 'dark', name: 'Dark', swatch: ['#060a13', '#0f1a2e', '#62e3f1', 'rgba(255,255,255,0.1)', 'rgba(255,255,255,0.2)'] },
  { id: 'ocean', name: 'Ocean', swatch: ['#041431', '#0b3478', '#86c8ff', 'rgba(150,190,255,0.18)', 'rgba(170,205,255,0.32)'] },
  { id: 'aurora', name: 'Aurora', swatch: ['#100822', '#2a1458', '#caaeff', 'rgba(200,170,255,0.16)', 'rgba(215,190,255,0.3)'] },
  { id: 'emerald', name: 'Emerald', swatch: ['#03130d', '#0b3524', '#5fe6ab', 'rgba(160,240,205,0.14)', 'rgba(170,240,210,0.28)'] },
];

const KEY = 'spendwatch-skin';

export function readSkin(): string {
  try {
    const stored = window.localStorage.getItem(KEY);
    if (stored && SKINS.some((s) => s.id === stored)) return stored;
  } catch {
    /* storage may be blocked; fall through */
  }
  return 'auto';
}

/** Applies a skin to the page, remembers it, and tints the browser/phone chrome to match. */
export function applySkin(id: string, remember = true): void {
  const skin = SKINS.some((s) => s.id === id) ? id : 'auto';
  document.documentElement.dataset.skin = skin;
  if (remember) {
    try {
      window.localStorage.setItem(KEY, skin);
    } catch {
      /* not fatal */
    }
  }
  syncChrome();
}

export function syncChrome(): void {
  const style = getComputedStyle(document.documentElement);
  const color = style.getPropertyValue('--theme-color').trim() || '#060a13';
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.appendChild(meta);
  }
  meta.content = color;
  const light = style.colorScheme.trim() === 'light' || style.getPropertyValue('color-scheme').trim() === 'light';
  try {
    window.SpendWatchNative?.setChrome(color, light);
  } catch {
    /* older shell */
  }
}
