import { normalizeTables } from '../core/ops';
import { TABLE_NAMES, Tables } from '../core/types';

export const BACKUP_APP = 'SpendWatch';
export const BACKUP_FORMAT = 1;

export function buildBackup(tables: Tables, now: number): string {
  return JSON.stringify({ app: BACKUP_APP, format: BACKUP_FORMAT, exportedAt: new Date(now).toISOString(), tables });
}

export class BackupError extends Error {}

/** Validates a backup file's text and returns clean tables, or throws with a plain reason. */
export function parseBackup(text: string): Tables {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new BackupError('That file is not a SpendWatch backup.');
  }
  const obj = data as { app?: unknown; format?: unknown; tables?: unknown };
  if (!obj || obj.app !== BACKUP_APP || typeof obj.tables !== 'object' || obj.tables === null) {
    throw new BackupError('That file is not a SpendWatch backup.');
  }
  if (typeof obj.format !== 'number' || obj.format > BACKUP_FORMAT) {
    throw new BackupError('This backup was made by a newer version of SpendWatch. Update the app, then try again.');
  }
  const raw = obj.tables as Record<string, unknown>;
  if (!Array.isArray(raw.transactions)) throw new BackupError('The backup has no transaction list.');
  for (const name of TABLE_NAMES) {
    if (raw[name] != null && !Array.isArray(raw[name])) throw new BackupError(`The backup section "${name}" is damaged.`);
  }
  const tables = normalizeTables(raw as never);
  for (const t of tables.transactions) {
    if (typeof t.id !== 'number' || !Number.isFinite(t.amount) || !Number.isFinite(t.timestamp) || t.timestamp <= 0) {
      throw new BackupError('The backup contains a damaged transaction.');
    }
  }
  return tables;
}

export function backupFileName(now: number): string {
  const d = new Date(now);
  const p = (n: number) => String(n).padStart(2, '0');
  return `SpendWatch-backup-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`;
}
