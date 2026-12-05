import { Snapshot } from '../core/ops';
import { Op } from '../core/types';

export interface NativeInfo {
  versionName: string;
  smsEnabled: boolean;
  notificationsEnabled: boolean;
  liveExcel: 'off' | 'on' | 'error';
}

/**
 * Where the data lives. On the Android app it is the phone's SQLite database
 * (reached through the app shell); in a browser it is on-device IndexedDB.
 * Neither backend talks to a server.
 */
export interface Adapter {
  readonly kind: 'native' | 'local';
  /** False when the browser refuses storage and data lives in memory only. */
  readonly persistent: boolean;
  load(): Promise<Snapshot>;
  /** Applies operations and returns the resulting data. `draft` is the already-computed result. */
  commit(ops: Op[], draft: Snapshot): Snapshot;
  /** Re-reads from storage (after another tab or the phone changed it). */
  reload(): Promise<Snapshot>;
  onExternalChange(listener: () => void): void;
}
