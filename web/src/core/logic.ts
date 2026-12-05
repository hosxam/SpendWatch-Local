// Read-only calculations. A faithful port of SpendDatabase.java so numbers
// match the Android app exactly. Every function takes the data and "now"
// explicitly, which keeps them testable.

import { Budget, Commitment, KNOWN_BANKS, NO_REMINDER, SPENDING_TYPES, SalaryPlan, Tables, Transaction } from './types';

export function isSpendingType(type: string): boolean {
  return (SPENDING_TYPES as readonly string[]).includes(type);
}

export function isPositiveType(type: string): boolean {
  return type === 'income' || type === 'refund';
}

export function getSetting(tables: Tables, key: string, fallback = ''): string {
  const row = tables.settings.find((s) => s.key === key);
  return row && row.value != null ? row.value : fallback;
}

export function getSettingNumber(tables: Tables, key: string, fallback: number): number {
  const raw = getSetting(tables, key, '');
  if (raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export function effectiveAmount(b: Budget): number {
  return b.monthly_amount + b.carry_amount;
}

export function sortedBudgets(tables: Tables): Budget[] {
  return [...tables.budgets].sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
}

// ---------- dates ----------

export function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

export function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function getCycleStartDay(tables: Tables): number {
  const day = Math.trunc(getSettingNumber(tables, 'cycle_start_day', 1));
  return Math.max(1, Math.min(31, day));
}

/** Start of the budget cycle containing `now`; short months clamp to their last day. */
export function cycleStartFor(now: number, day: number): Date {
  const n = new Date(now);
  let year = n.getFullYear();
  let month = n.getMonth();
  let start = new Date(year, month, Math.min(day, daysInMonth(year, month)), 0, 0, 0, 0);
  if (start.getTime() > now) {
    month -= 1;
    if (month < 0) {
      month = 11;
      year -= 1;
    }
    start = new Date(year, month, Math.min(day, daysInMonth(year, month)), 0, 0, 0, 0);
  }
  return start;
}

export function cycleId(date: Date): string {
  return `${String(date.getFullYear()).padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function getCycleStartTimestamp(tables: Tables, now: number): number {
  return cycleStartFor(now, getCycleStartDay(tables)).getTime();
}

export function getEffectiveBudgetStart(tables: Tables, now: number): number {
  return Math.max(getCycleStartTimestamp(tables, now), Math.trunc(getSettingNumber(tables, 'budget_reset_at', 0)));
}

/** First moment of the next budget cycle. */
export function getNextCycleStart(tables: Tables, now: number): number {
  const day = getCycleStartDay(tables);
  const start = cycleStartFor(now, day);
  let year = start.getFullYear();
  let month = start.getMonth() + 1;
  if (month > 11) {
    month = 0;
    year += 1;
  }
  return new Date(year, month, Math.min(day, daysInMonth(year, month)), 0, 0, 0, 0).getTime();
}

export function salaryMonthKey(ms: number): string {
  return cycleId(new Date(ms));
}

// ---------- spending ----------

function countsAsSpend(t: Transaction): boolean {
  return t.currency === 'AED' && !t.is_ignored && isSpendingType(t.transaction_type);
}

export function totalSpentBetween(tables: Tables, start: number, end: number): number {
  let sum = 0;
  for (const t of tables.transactions) {
    if (countsAsSpend(t) && t.timestamp >= start && t.timestamp <= end) sum += t.amount;
  }
  return sum;
}

export function spentForCategoryBetween(tables: Tables, category: string, start: number, end: number): number {
  let sum = 0;
  for (const t of tables.transactions) {
    if (countsAsSpend(t) && t.category === category && t.timestamp >= start && t.timestamp <= end) sum += t.amount;
  }
  return sum;
}

export function totalSpentThisCycle(tables: Tables, now: number): number {
  return totalSpentBetween(tables, getEffectiveBudgetStart(tables, now), now);
}

export function totalSpentToday(tables: Tables, now: number): number {
  return totalSpentBetween(tables, startOfDay(now), now);
}

export function spentForCategoryThisCycle(tables: Tables, category: string, now: number): number {
  return spentForCategoryBetween(tables, category, getEffectiveBudgetStart(tables, now), now);
}

/** Per-category spend for the current cycle in one pass. */
export function cycleSpendByCategory(tables: Tables, now: number): Map<string, number> {
  const start = getEffectiveBudgetStart(tables, now);
  const map = new Map<string, number>();
  for (const t of tables.transactions) {
    if (countsAsSpend(t) && t.timestamp >= start && t.timestamp <= now) {
      map.set(t.category, (map.get(t.category) ?? 0) + t.amount);
    }
  }
  return map;
}

export function totalEnvelopeAvailable(tables: Tables, now: number): number {
  const spend = cycleSpendByCategory(tables, now);
  let amount = 0;
  for (const b of tables.budgets) amount += effectiveAmount(b) - (spend.get(b.name) ?? 0);
  return amount;
}

export function totalSinkingMonthly(tables: Tables): number {
  let sum = 0;
  for (const b of tables.budgets) if (b.is_sinking) sum += b.monthly_amount;
  return sum;
}

export function upcomingRecurringThisMonth(tables: Tables, now: number): number {
  const today = new Date(now).getDate();
  let sum = 0;
  for (const bill of tables.recurring_bills) {
    if (bill.active && bill.currency === 'AED' && bill.due_day >= today) sum += bill.amount;
  }
  return sum;
}

export function upcomingCommitmentsTotal(tables: Tables): number {
  let sum = 0;
  for (const c of tables.one_time_commitments) if (c.status === 'pending') sum += c.amount;
  return sum;
}

export function getMonthlyIncome(tables: Tables): number {
  return getSettingNumber(tables, 'monthly_income', 0);
}

export function safeToSpend(tables: Tables, now: number): number {
  const income = getMonthlyIncome(tables);
  if (income <= 0) return 0;
  return Math.max(
    0,
    income - totalSpentThisCycle(tables, now) - upcomingRecurringThisMonth(tables, now) - totalSinkingMonthly(tables),
  );
}

export function projectedMonthEndSpend(tables: Tables, now: number): number {
  const d = new Date(now);
  const day = Math.max(1, d.getDate());
  const dim = daysInMonth(d.getFullYear(), d.getMonth());
  const spent = totalSpentThisCycle(tables, now);
  const remainingDays = Math.max(0, dim - day);
  return spent + (spent / day) * remainingDays + upcomingRecurringThisMonth(tables, now);
}

export interface PaceInsight {
  onPace: boolean;
  name?: string;
  percent?: number;
  text: string;
}

export function topBudgetPaceInsight(tables: Tables, now: number): PaceInsight {
  const d = new Date(now);
  const monthProgress = d.getDate() / daysInMonth(d.getFullYear(), d.getMonth());
  const spend = cycleSpendByCategory(tables, now);
  let worst: Budget | null = null;
  let worstGap = 0;
  let worstRatio = 0;
  for (const b of sortedBudgets(tables)) {
    const effective = effectiveAmount(b);
    if (effective <= 0) continue;
    const ratio = (spend.get(b.name) ?? 0) / effective;
    const gap = ratio - monthProgress;
    if (gap > worstGap) {
      worstGap = gap;
      worst = b;
      worstRatio = ratio;
    }
  }
  if (worst && worstGap >= 0.15) {
    const percent = Math.round(worstRatio * 100);
    return {
      onPace: false,
      name: worst.name,
      percent,
      text: `${worst.name} is running ahead of pace at ${percent}% of its monthly envelope.`,
    };
  }
  return { onPace: true, text: 'Your funded envelopes are broadly on pace this month.' };
}

// ---------- tracked balance ----------

export interface TrackedBalance {
  bankSource: string;
  openingAmount: number;
  currentAmount: number;
  recordedAt: number;
  anchorTransactionId: number;
}

export function getTrackedBalance(tables: Tables): TrackedBalance | null {
  if (tables.balance_snapshots.length === 0) return null;
  const last = tables.balance_snapshots.reduce((a, b) => (b.id > a.id ? b : a));
  const bank = last.bank_source ?? '';
  const bankLower = bank.toLowerCase();
  let delta = 0;
  for (const t of tables.transactions) {
    if (t.id <= last.anchor_transaction_id || t.timestamp < last.recorded_at) continue;
    if (t.currency !== 'AED' || t.is_ignored) continue;
    if (bank !== '' && (t.bank_source ?? '').toLowerCase() !== bankLower) continue;
    if (isPositiveType(t.transaction_type)) delta += t.amount;
    else if (isSpendingType(t.transaction_type) || t.transaction_type === 'transfer_sent') delta -= t.amount;
  }
  return {
    bankSource: bank,
    openingAmount: last.amount,
    currentAmount: last.amount + delta,
    recordedAt: last.recorded_at,
    anchorTransactionId: last.anchor_transaction_id,
  };
}

export function bankSourceChoices(tables: Tables): string[] {
  const names = [...KNOWN_BANKS];
  const extra = new Set<string>();
  for (const t of tables.transactions) if (t.bank_source) extra.add(t.bank_source);
  for (const name of [...extra].sort()) {
    if (!names.some((known) => known.toLowerCase() === name.toLowerCase())) names.push(name);
  }
  return names;
}

// ---------- history ----------

export interface HistoryRow {
  key: string;
  count: number;
  total: number;
}

function localKey(ms: number, daily: boolean): string {
  const d = new Date(ms);
  const base = cycleId(d);
  return daily ? `${base}-${String(d.getDate()).padStart(2, '0')}` : base;
}

export function historicalTotals(tables: Tables, daily: boolean, limit: number): HistoryRow[] {
  const map = new Map<string, HistoryRow>();
  for (const t of tables.transactions) {
    if (!countsAsSpend(t)) continue;
    const key = localKey(t.timestamp, daily);
    const row = map.get(key) ?? { key, count: 0, total: 0 };
    row.count += 1;
    row.total += t.amount;
    map.set(key, row);
  }
  const capped = Math.max(1, Math.min(3660, limit));
  return [...map.values()].sort((a, b) => (a.key < b.key ? 1 : -1)).slice(0, capped);
}

export function historyRowCount(tables: Tables, daily: boolean): number {
  const keys = new Set<string>();
  for (const t of tables.transactions) if (countsAsSpend(t)) keys.add(localKey(t.timestamp, daily));
  return keys.size;
}

// ---------- merchant learning ----------

export function normalizeKey(value: string | null | undefined): string {
  if (value == null) return '';
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

const GENERIC_MERCHANTS = new Set([
  'unknown merchant',
  'manual entry',
  'transfer',
  'incoming funds',
  'refund',
  'atm cash withdrawal',
  'merchant',
]);

export function isSpecificMerchant(merchant: string): boolean {
  const key = normalizeKey(merchant);
  return key.length >= 3 && !GENERIC_MERCHANTS.has(key);
}

export function canLearnCategory(category: string | null | undefined): boolean {
  if (!category || category.trim() === '') return false;
  const c = category.toLowerCase();
  return c !== 'income' && c !== 'refunds' && c !== 'transfers';
}

export function getLearnedCategory(tables: Tables, bank: string, merchant: string): string | null {
  if (!isSpecificMerchant(merchant)) return null;
  const bankKey = normalizeKey(bank);
  if (bankKey === '') return null;
  const merchantKey = normalizeKey(merchant);
  const rule = tables.merchant_category_rules.find((r) => r.bank_key === bankKey && r.merchant_key === merchantKey);
  return rule ? rule.category : null;
}

export function findDuplicate(
  tables: Tables,
  t: Pick<Transaction, 'bank_source' | 'amount' | 'currency' | 'merchant' | 'timestamp'>,
): Transaction | null {
  const windowMs = 10 * 60 * 1000;
  const bank = (t.bank_source ?? '').toLowerCase();
  const merchant = (t.merchant ?? '').toLowerCase();
  for (const existing of tables.transactions) {
    if (
      (existing.bank_source ?? '').toLowerCase() === bank &&
      existing.amount === t.amount &&
      existing.currency === t.currency &&
      (existing.merchant ?? '').toLowerCase() === merchant &&
      existing.timestamp >= t.timestamp - windowMs &&
      existing.timestamp <= t.timestamp + windowMs
    ) {
      return existing;
    }
  }
  return null;
}

// ---------- lists ----------

export function transactionsNewestFirst(tables: Tables): Transaction[] {
  return [...tables.transactions].sort((a, b) => b.timestamp - a.timestamp || b.id - a.id);
}

export function sortedCommitments(tables: Tables): Commitment[] {
  return [...tables.one_time_commitments].sort((a, b) => {
    const pa = a.status === 'pending' ? 0 : 1;
    const pb = b.status === 'pending' ? 0 : 1;
    return pa - pb || a.due_at - b.due_at || a.id - b.id;
  });
}

export function sortedSalaryPlans(tables: Tables): SalaryPlan[] {
  return [...tables.salary_plans].sort((a, b) => (a.month_key < b.month_key ? 1 : -1));
}

export function categoryNames(tables: Tables): string[] {
  const names = sortedBudgets(tables).map((b) => b.name);
  for (const extra of ['Income', 'Refunds', 'Transfers']) if (!names.includes(extra)) names.push(extra);
  return names;
}

export const REMINDER_OPTIONS: { value: number; label: string }[] = [
  { value: NO_REMINDER, label: 'No reminder' },
  { value: 0, label: 'On the due date' },
  { value: 7, label: '7 days before' },
  { value: 14, label: '14 days before' },
  { value: -1, label: '1 month before' },
  { value: -2, label: '2 months before' },
  { value: -3, label: '3 months before' },
];

export function reminderLabel(value: number): string {
  return REMINDER_OPTIONS.find((o) => o.value === value)?.label ?? 'No reminder';
}

/** 09:00 on the reminder day, matching the Android alarm schedule. */
export function reminderTimestamp(c: Pick<Commitment, 'due_at' | 'remind_days'>): number {
  const d = new Date(c.due_at);
  d.setHours(9, 0, 0, 0);
  if (c.remind_days < 0) {
    const day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + c.remind_days);
    d.setDate(Math.min(day, daysInMonth(d.getFullYear(), d.getMonth())));
  } else {
    d.setDate(d.getDate() - c.remind_days);
  }
  return d.getTime();
}
