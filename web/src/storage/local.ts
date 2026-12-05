import { Snapshot, normalizeTables, seededSnapshot } from '../core/ops';
import { Op } from '../core/types';
import { Adapter } from './adapter';

const DB_NAME = 'spendwatch';
const STORE = 'kv';
const KEY = 'snapshot';
const SAFETY_KEY = 'snapshot-before-restore';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB unavailable'));
    request.onblocked = () => reject(new Error('IndexedDB blocked'));
  });
}

function idbGet<T>(db: IDBDatabase, key: string): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
    request.onsuccess = () => resolve(request.result as T | undefined);
    request.onerror = () => reject(request.error);
  });
}

function idbPut(db: IDBDatabase, key: string, value: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

interface Stored {
  tables: unknown;
  seq: Snapshot['seq'];
  savedAt: number;
}

export class LocalAdapter implements Adapter {
  readonly kind = 'local' as const;
  persistent = true;
  private db: IDBDatabase | null = null;
  private pending: Snapshot | null = null;
  private writing = false;
  private channel: BroadcastChannel | null = null;
  private listeners: (() => void)[] = [];
  /** Called when a save fails, so the UI can warn instead of losing data silently. */
  onSaveError: (error: unknown) => void = () => {};

  async load(): Promise<Snapshot> {
    try {
      this.db = await openDb();
    } catch {
      this.persistent = false;
      return seededSnapshot();
    }
    try {
      if (navigator.storage && navigator.storage.persist) void navigator.storage.persist();
    } catch {
      /* optional */
    }
    try {
      this.channel = new BroadcastChannel('spendwatch');
      this.channel.onmessage = () => this.listeners.forEach((l) => l());
    } catch {
      this.channel = null;
    }
    return this.read();
  }

  private async read(): Promise<Snapshot> {
    if (!this.db) return seededSnapshot();
    const stored = await idbGet<Stored>(this.db, KEY);
    if (!stored) {
      const fresh = seededSnapshot();
      await idbPut(this.db, KEY, { tables: fresh.tables, seq: fresh.seq, savedAt: Date.now() });
      return fresh;
    }
    return { tables: normalizeTables(stored.tables as never), seq: stored.seq ?? {} };
  }

  reload(): Promise<Snapshot> {
    return this.read();
  }

  commit(_ops: Op[], draft: Snapshot): Snapshot {
    this.pending = draft;
    void this.flush();
    return draft;
  }

  /** Writes the latest state; coalesces bursts so only the newest is saved. */
  private async flush(): Promise<void> {
    if (this.writing || !this.db) return;
    this.writing = true;
    try {
      while (this.pending) {
        const next = this.pending;
        this.pending = null;
        await idbPut(this.db, KEY, { tables: next.tables, seq: next.seq, savedAt: Date.now() });
        this.channel?.postMessage('changed');
      }
    } catch (error) {
      this.onSaveError(error);
    } finally {
      this.writing = false;
    }
  }

  /** Resolves once every queued write has reached disk. */
  async settled(): Promise<void> {
    while (this.writing || this.pending) await new Promise((r) => setTimeout(r, 10));
  }

  /** Keeps a copy of the current data before a restore replaces it. */
  async saveSafetyCopy(snapshot: Snapshot): Promise<void> {
    if (!this.db) return;
    await idbPut(this.db, SAFETY_KEY, { tables: snapshot.tables, seq: snapshot.seq, savedAt: Date.now() });
  }

  onExternalChange(listener: () => void): void {
    this.listeners.push(listener);
  }
}
