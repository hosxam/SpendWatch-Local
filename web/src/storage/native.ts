import { Snapshot, normalizeTables } from '../core/ops';
import { Op } from '../core/types';
import { Adapter, NativeInfo } from './adapter';

/** Methods the Android shell injects as `window.SpendWatchNative`. */
export interface NativeBridge {
  getState(): string;
  apply(opsJson: string): string;
  info(): string;
  requestSmsPermission(): void;
  requestNotificationPermission(): void;
  exportBackup(): void;
  importBackup(): void;
  exportExcel(): void;
  chooseLiveExcel(): void;
  stopLiveExcel(): void;
  setChrome(backgroundHex: string, lightBackground: boolean): void;
}

declare global {
  interface Window {
    SpendWatchNative?: NativeBridge;
    __spendwatchNative?: (event: { type: string; message?: string }) => void;
  }
}

export function getBridge(): NativeBridge | null {
  return typeof window !== 'undefined' && window.SpendWatchNative ? window.SpendWatchNative : null;
}

export function readNativeInfo(bridge: NativeBridge): NativeInfo {
  try {
    const raw = JSON.parse(bridge.info());
    return {
      versionName: String(raw.versionName ?? ''),
      smsEnabled: !!raw.smsEnabled,
      notificationsEnabled: !!raw.notificationsEnabled,
      liveExcel: raw.liveExcel === 'on' || raw.liveExcel === 'error' ? raw.liveExcel : 'off',
    };
  } catch {
    return { versionName: '', smsEnabled: false, notificationsEnabled: false, liveExcel: 'off' };
  }
}

export class NativeAdapter implements Adapter {
  readonly kind = 'native' as const;
  readonly persistent = true;
  private listeners: (() => void)[] = [];
  private toastListeners: ((message: string) => void)[] = [];

  constructor(private bridge: NativeBridge) {
    window.__spendwatchNative = (event) => {
      if (event.type === 'changed' || event.type === 'info') this.listeners.forEach((l) => l());
      if (event.type === 'toast' && event.message) this.toastListeners.forEach((l) => l(event.message!));
    };
  }

  private read(): Snapshot {
    const raw = JSON.parse(this.bridge.getState());
    if (!raw || raw.ok === false) throw new Error(raw?.error ?? 'The phone database could not be read.');
    return { tables: normalizeTables(raw.tables), seq: {} };
  }

  async load(): Promise<Snapshot> {
    return this.read();
  }

  async reload(): Promise<Snapshot> {
    return this.read();
  }

  commit(ops: Op[]): Snapshot {
    const result = JSON.parse(this.bridge.apply(JSON.stringify(ops)));
    if (!result || result.ok !== true) throw new Error(result?.error ?? 'The change could not be saved.');
    return this.read();
  }

  onExternalChange(listener: () => void): void {
    this.listeners.push(listener);
  }

  onToast(listener: (message: string) => void): void {
    this.toastListeners.push(listener);
  }
}
