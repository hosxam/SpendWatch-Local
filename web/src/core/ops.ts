import { Op, PRIMARY_KEYS, Row, TableName, Tables, TABLE_NAMES, emptyTables, DEFAULT_BUDGET_NAMES } from './types';

/** Auto-increment counters, kept so a deleted id is never handed out again. */
export type Sequences = Partial<Record<TableName, number>>;

export interface Snapshot {
  tables: Tables;
  seq: Sequences;
}

const AUTO_ID: TableName[] = TABLE_NAMES.filter((t) => PRIMARY_KEYS[t].length === 1 && PRIMARY_KEYS[t][0] === 'id');

function matches(row: Row, where: Row): boolean {
  for (const key of Object.keys(where)) {
    if (row[key] !== where[key]) return false;
  }
  return true;
}

function nextId(snapshot: Snapshot, table: TableName): number {
  const rows = snapshot.tables[table] as unknown as Row[];
  let max = snapshot.seq[table] ?? 0;
  for (const r of rows) if (typeof r.id === 'number' && r.id > max) max = r.id;
  const id = max + 1;
  snapshot.seq[table] = id;
  return id;
}

/**
 * Applies operations to an in-memory snapshot, mutating it.
 * Returns the id assigned by each insert (0 for other operations).
 */
export function applyOps(snapshot: Snapshot, ops: Op[]): number[] {
  const ids: number[] = [];
  for (const op of ops) {
    const rows = snapshot.tables[op.table] as unknown as Row[];
    switch (op.op) {
      case 'insert': {
        const row: Row = { ...op.values };
        if (AUTO_ID.includes(op.table)) {
          if (typeof row.id !== 'number' || row.id <= 0) row.id = nextId(snapshot, op.table);
          else snapshot.seq[op.table] = Math.max(snapshot.seq[op.table] ?? 0, row.id);
          ids.push(row.id as number);
        } else ids.push(0);
        rows.push(row);
        break;
      }
      case 'upsert': {
        const keys = PRIMARY_KEYS[op.table];
        const index = rows.findIndex((r) => keys.every((k) => r[k] === op.values[k]));
        if (index >= 0) rows[index] = { ...op.values };
        else rows.push({ ...op.values });
        ids.push(0);
        break;
      }
      case 'update': {
        for (const r of rows) if (matches(r, op.where)) Object.assign(r, op.values);
        ids.push(0);
        break;
      }
      case 'delete': {
        if (Object.keys(op.where).length === 0) throw new Error('delete requires a condition');
        for (let i = rows.length - 1; i >= 0; i--) if (matches(rows[i], op.where)) rows.splice(i, 1);
        ids.push(0);
        break;
      }
      case 'clear': {
        rows.length = 0;
        ids.push(0);
        break;
      }
    }
  }
  return ids;
}

/** A new, empty store with the same default envelopes the Android app seeds. */
export function seededSnapshot(): Snapshot {
  const snapshot: Snapshot = { tables: emptyTables(), seq: {} };
  applyOps(
    snapshot,
    DEFAULT_BUDGET_NAMES.map((name) => ({
      op: 'insert' as const,
      table: 'budgets' as const,
      values: {
        name,
        monthly_amount: 0,
        rollover_enabled: 0,
        carry_amount: 0,
        is_sinking: 0,
        progress_mode: 0,
        sort_order: 9999,
      },
    })),
  );
  return snapshot;
}

/** Fills in missing tables/columns so older or partial data loads safely. */
export function normalizeTables(input: Partial<Tables> | null | undefined): Tables {
  const tables = emptyTables();
  if (!input) return tables;
  for (const name of TABLE_NAMES) {
    const rows = (input as Record<string, unknown>)[name];
    if (Array.isArray(rows)) (tables as unknown as Record<string, unknown[]>)[name] = rows.map((r) => ({ ...(r as object) }));
  }
  for (const t of tables.transactions) {
    t.amount = Number(t.amount) || 0;
    t.timestamp = Number(t.timestamp) || 0;
    t.is_ignored = Number(t.is_ignored) ? 1 : 0;
    t.currency = t.currency || 'AED';
    t.merchant = t.merchant || 'Unknown Merchant';
    t.bank_source = t.bank_source || 'UAE Bank Alert';
    t.raw_message = t.raw_message ?? '';
    t.category = t.category || 'General';
    t.transaction_type = t.transaction_type || 'card_purchase';
  }
  for (const b of tables.budgets) {
    b.monthly_amount = Number(b.monthly_amount) || 0;
    b.carry_amount = Number(b.carry_amount) || 0;
    b.rollover_enabled = Number(b.rollover_enabled) ? 1 : 0;
    b.is_sinking = Number(b.is_sinking) ? 1 : 0;
    b.progress_mode = Number(b.progress_mode) ? 1 : 0;
    b.sort_order = b.sort_order == null ? 9999 : Number(b.sort_order);
  }
  for (const s of tables.settings) s.value = s.value == null ? '' : String(s.value);
  return tables;
}
