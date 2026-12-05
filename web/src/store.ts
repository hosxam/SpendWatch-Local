import { useSyncExternalStore } from 'react';
import { Batch, UserError, ensureMonthlyRollover } from './core/actions';
import { Snapshot, seededSnapshot } from './core/ops';
import { Tables } from './core/types';
import { Adapter, NativeInfo } from './storage/adapter';
import { LocalAdapter } from './storage/local';
import { NativeAdapter, NativeBridge, getBridge, readNativeInfo } from './storage/native';

export type Status = 'loading' | 'ready' | 'error';

export interface Toast {
  id: number;
  text: string;
  tone: 'neutral' | 'pos' | 'neg';
  action?: { label: string; run: () => void };
}

class Store {
  status: Status = 'loading';
  error = '';
  snapshot: Snapshot = seededSnapshot();
  now = Date.now();
  adapter!: Adapter;
  bridge: NativeBridge | null = null;
  nativeInfo: NativeInfo | null = null;
  toasts: Toast[] = [];
  updateReady = false;
  private version = 0;
  private listeners = new Set<() => void>();
  private toastId = 0;

  get tables(): Tables {
    return this.snapshot.tables;
  }

  get isNative(): boolean {
    return this.bridge != null;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getVersion = (): number => this.version;

  private emit(): void {
    this.version += 1;
    this.listeners.forEach((l) => l());
  }

  async init(): Promise<void> {
    try {
      this.bridge = getBridge();
      if (this.bridge) {
        const native = new NativeAdapter(this.bridge);
        native.onToast((message) => this.toast(message));
        this.adapter = native;
        this.nativeInfo = readNativeInfo(this.bridge);
      } else {
        const local = new LocalAdapter();
        local.onSaveError = () =>
          this.toast('Could not save to this device. Free up storage, then try again.', 'neg');
        this.adapter = local;
      }
      this.snapshot = await this.adapter.load();
      this.adapter.onExternalChange(() => void this.refresh());
      this.now = Date.now();
      this.status = 'ready';
      this.rollover();
      this.emit();
    } catch (e) {
      this.status = 'error';
      this.error = e instanceof Error ? e.message : String(e);
      this.emit();
    }
  }

  /** Re-reads data another tab or the phone changed. */
  async refresh(): Promise<void> {
    try {
      this.snapshot = await this.adapter.reload();
      if (this.bridge) this.nativeInfo = readNativeInfo(this.bridge);
      this.now = Date.now();
      this.rollover();
      this.emit();
    } catch (e) {
      this.toast(e instanceof Error ? e.message : 'Could not refresh.', 'neg');
    }
  }

  /** Advances the clock; closes any budget cycle that has ended. */
  tick(): void {
    this.now = Date.now();
    if (this.status === 'ready') this.rollover();
    this.emit();
  }

  private rollover(): void {
    const batch = new Batch(this.snapshot);
    if (ensureMonthlyRollover(batch, this.now) && batch.ops.length > 0) {
      this.snapshot = this.adapter.commit(batch.ops, batch.draft);
    }
  }

  /**
   * Runs an action and saves its changes. Throws UserError for invalid input
   * (the caller shows it next to the form) and for storage failures.
   */
  run<T>(action: (batch: Batch, now: number) => T): T {
    this.now = Date.now();
    const batch = new Batch(this.snapshot);
    const result = action(batch, this.now);
    if (batch.ops.length > 0) {
      try {
        this.snapshot = this.adapter.commit(batch.ops, batch.draft);
      } catch (e) {
        throw new UserError(e instanceof Error ? e.message : 'The change could not be saved.');
      }
      this.emit();
    }
    return result;
  }

  toast(text: string, tone: Toast['tone'] = 'neutral', action?: Toast['action']): void {
    const id = ++this.toastId;
    this.toasts = [...this.toasts.slice(-2), { id, text, tone, action }];
    this.emit();
    window.setTimeout(() => this.dismissToast(id), action ? 9000 : 4200);
  }

  dismissToast(id: number): void {
    if (!this.toasts.some((t) => t.id === id)) return;
    this.toasts = this.toasts.filter((t) => t.id !== id);
    this.emit();
  }

  setUpdateReady(): void {
    this.updateReady = true;
    this.emit();
  }

  refreshNativeInfo(): void {
    if (!this.bridge) return;
    this.nativeInfo = readNativeInfo(this.bridge);
    this.emit();
  }
}

export const store = new Store();

/** Subscribes a component to every store change. */
export function useStore(): Store {
  useSyncExternalStore(store.subscribe, store.getVersion);
  return store;
}
