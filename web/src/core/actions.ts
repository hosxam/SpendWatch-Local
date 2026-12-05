// Every change to the data. Each action validates its input, then records
// plain operations on a Batch. The store commits a batch atomically through
// whichever storage backend is active (phone database or browser store).

import { Snapshot, applyOps } from './ops';
import {
  canLearnCategory,
  cycleId,
  cycleStartFor,
  daysInMonth,
  effectiveAmount,
  findDuplicate,
  getCycleStartDay,
  getEffectiveBudgetStart,
  getLearnedCategory,
  getSetting,
  getSettingNumber,
  isSpecificMerchant,
  isSpendingType,
  normalizeKey,
  salaryMonthKey,
  sortedBudgets,
  spentForCategoryBetween,
} from './logic';
import { Budget, NO_REMINDER, Op, Row, TableName, Tables, Transaction } from './types';

export class UserError extends Error {}

const MAX_AMOUNT = 1_000_000_000_000;

export class Batch {
  readonly draft: Snapshot;
  readonly ops: Op[] = [];

  constructor(snapshot: Snapshot) {
    this.draft = structuredClone(snapshot);
  }

  get tables(): Tables {
    return this.draft.tables;
  }

  private push(op: Op): number {
    this.ops.push(op);
    return applyOps(this.draft, [op])[0];
  }

  insert(table: TableName, values: Row): number {
    return this.push({ op: 'insert', table, values });
  }
  upsert(table: TableName, values: Row): void {
    this.push({ op: 'upsert', table, values });
  }
  update(table: TableName, where: Row, values: Row): void {
    this.push({ op: 'update', table, where, values });
  }
  delete(table: TableName, where: Row): void {
    this.push({ op: 'delete', table, where });
  }
  clear(table: TableName): void {
    this.push({ op: 'clear', table });
  }
  setSetting(key: string, value: string): void {
    this.upsert('settings', { key, value });
  }
}

function positiveAmount(value: number, message: string): number {
  if (!Number.isFinite(value) || value <= 0 || value > MAX_AMOUNT) throw new UserError(message);
  return value;
}

// ---------- transactions ----------

export interface NewTransaction {
  amount: number;
  currency?: string;
  merchant: string;
  timestamp: number;
  bank_source: string;
  raw_message: string;
  category: string;
  transaction_type: string;
  is_ignored?: number;
}

/**
 * Inserts a transaction. Returns the new id, or -1 when the same bank, amount,
 * merchant and time (within ten minutes) is already recorded.
 */
export function insertTransaction(b: Batch, t: NewTransaction, allowDuplicate = false): number {
  positiveAmount(t.amount, 'Enter a valid amount.');
  const row = {
    amount: t.amount,
    currency: t.currency && t.currency !== '' ? t.currency : 'AED',
    merchant: t.merchant && t.merchant.trim() !== '' ? t.merchant.trim() : 'Unknown Merchant',
    timestamp: t.timestamp,
    bank_source: t.bank_source && t.bank_source !== '' ? t.bank_source : 'UAE Bank Alert',
    raw_message: t.raw_message ?? '',
    category: t.category && t.category !== '' ? t.category : 'General',
    transaction_type: t.transaction_type && t.transaction_type !== '' ? t.transaction_type : 'card_purchase',
    is_ignored: t.is_ignored ? 1 : 0,
  };
  if (!allowDuplicate && findDuplicate(b.tables, row)) return -1;
  // A category the user taught for this merchant beats the built-in guess,
  // but never rewrites income, transfers or refunds.
  if (isSpendingType(row.transaction_type)) {
    const learned = getLearnedCategory(b.tables, row.bank_source, row.merchant);
    if (learned) row.category = learned;
  }
  return b.insert('transactions', row);
}

export function updateTransactionAndLearn(
  b: Batch,
  id: number,
  changes: { category: string; transaction_type: string; is_ignored: boolean; remember: boolean },
): void {
  const existing = b.tables.transactions.find((t) => t.id === id);
  if (!existing) throw new UserError('That transaction no longer exists.');
  b.update(
    'transactions',
    { id },
    { category: changes.category, transaction_type: changes.transaction_type, is_ignored: changes.is_ignored ? 1 : 0 },
  );
  if (changes.remember && !changes.is_ignored && isSpendingType(changes.transaction_type)) {
    rememberMerchant(b, existing.bank_source, existing.merchant, changes.category);
  }
}

function rememberMerchant(b: Batch, bank: string, merchant: string, category: string): void {
  if (!isSpecificMerchant(merchant) || !canLearnCategory(category)) return;
  const bankKey = normalizeKey(bank);
  if (bankKey === '') return;
  b.upsert('merchant_category_rules', { bank_key: bankKey, merchant_key: normalizeKey(merchant), category });
}

export function deleteTransaction(b: Batch, id: number): void {
  b.delete('transactions', { id });
}

export function clearTransactions(b: Batch): void {
  b.clear('transactions');
}

export function forgetLearnedMerchants(b: Batch): void {
  b.clear('merchant_category_rules');
}

// ---------- budgets ----------

export interface BudgetInput {
  id: number;
  name: string;
  monthly_amount: number;
  rollover: boolean;
  sinking: boolean;
  showSpent: boolean;
}

export function saveBudget(b: Batch, input: BudgetInput): number {
  const name = input.name.trim();
  if (name === '') throw new UserError('Give the envelope a name.');
  const amount = Number.isFinite(input.monthly_amount) ? Math.max(0, input.monthly_amount) : 0;
  if (amount > MAX_AMOUNT) throw new UserError('That amount is too large.');
  const clash = b.tables.budgets.find((x) => x.name.toLowerCase() === name.toLowerCase() && x.id !== input.id);
  if (clash) throw new UserError(`An envelope called "${clash.name}" already exists.`);
  const values = {
    name,
    monthly_amount: amount,
    rollover_enabled: input.rollover || input.sinking ? 1 : 0,
    is_sinking: input.sinking ? 1 : 0,
    progress_mode: input.showSpent ? 1 : 0,
  };
  if (input.id > 0) {
    const existing = b.tables.budgets.find((x) => x.id === input.id);
    if (!existing) throw new UserError('That envelope no longer exists.');
    const oldName = existing.name;
    b.update('budgets', { id: input.id }, values);
    if (oldName !== name) {
      // Keep history attached to the envelope when it is renamed.
      b.update('transactions', { category: oldName }, { category: name });
      b.update('recurring_bills', { category: oldName }, { category: name });
      b.update('merchant_category_rules', { category: oldName }, { category: name });
    }
    return input.id;
  }
  return b.insert('budgets', { ...values, carry_amount: 0, sort_order: 9999 });
}

export function deleteBudget(b: Batch, id: number): void {
  b.delete('budgets', { id });
}

export function moveBudget(b: Batch, id: number, offset: number): boolean {
  const ordered = sortedBudgets(b.tables);
  const from = ordered.findIndex((x) => x.id === id);
  if (from < 0 || from + offset < 0 || from + offset >= ordered.length) return false;
  [ordered[from], ordered[from + offset]] = [ordered[from + offset], ordered[from]];
  ordered.forEach((x, i) => {
    if (x.sort_order !== i) b.update('budgets', { id: x.id }, { sort_order: i });
  });
  return true;
}

function archive(
  b: Batch,
  created: number,
  kind: string,
  name: string,
  start: number,
  end: number,
  allocated: number,
  spentOrSaved: number,
  remaining: number,
  details: string,
): void {
  b.insert('cycle_archive', {
    created_at: created,
    kind,
    name,
    period_start: start,
    period_end: end,
    allocated,
    spent_or_saved: spentOrSaved,
    remaining,
    details,
  });
}

export function setCycleStartDay(b: Batch, day: number, now: number): void {
  if (!Number.isInteger(day) || day < 1 || day > 31) throw new UserError('Pick a day from 1 to 31.');
  if (day === getCycleStartDay(b.tables)) return;
  b.setSetting('cycle_start_day', String(day));
  // Stops old rollovers from being replayed under the new cycle definition.
  b.setSetting('last_rollover_cycle', cycleId(cycleStartFor(now, day)));
}

/** Archives this cycle's envelope balances and starts a fresh cycle now. */
export function softResetEnvelopes(b: Batch, now: number): void {
  const start = getEffectiveBudgetStart(b.tables, now);
  for (const budget of sortedBudgets(b.tables)) {
    const spent = spentForCategoryBetween(b.tables, budget.name, start, now);
    const allocated = effectiveAmount(budget);
    archive(b, now, 'envelope', budget.name, start, now, allocated, spent, allocated - spent, budget.is_sinking ? 'sinking' : 'budget');
    b.update('budgets', { id: budget.id }, { carry_amount: 0 });
  }
  b.setSetting('budget_reset_at', String(now));
}

/** Archives goal progress and sets tracked savings back to zero. */
export function softResetGoals(b: Batch, now: number): void {
  for (const goal of [...b.tables.savings_goals]) {
    archive(b, now, 'goal', goal.name, 0, now, goal.target_amount, goal.saved_amount, Math.max(0, goal.target_amount - goal.saved_amount), 'soft reset');
    b.update('savings_goals', { id: goal.id }, { saved_amount: 0 });
  }
}

/**
 * Closes every completed budget cycle exactly once: archives it and carries
 * unused money forward for rollover envelopes and sinking funds.
 * Returns true when anything changed.
 */
export function ensureMonthlyRollover(b: Batch, now: number): boolean {
  const day = getCycleStartDay(b.tables);
  const current = cycleStartFor(now, day);
  const currentId = cycleId(current);
  let previousId = getSetting(b.tables, 'last_rollover_cycle', '');
  if (previousId === '') {
    const legacy = getSetting(b.tables, 'last_rollover_month', '');
    previousId = /^[0-9]{6}$/.test(legacy) ? `${legacy.slice(0, 4)}-${legacy.slice(4)}` : currentId;
    b.setSetting('last_rollover_cycle', previousId);
    if (previousId === currentId) return true;
  }
  if (previousId === currentId) return false;

  const parts = previousId.split('-');
  const py = Number.parseInt(parts[0], 10);
  const pm = Number.parseInt(parts[1], 10) - 1;
  if (!Number.isInteger(py) || !Number.isInteger(pm) || pm < 0 || pm > 11) {
    b.setSetting('last_rollover_cycle', currentId);
    return true;
  }
  let prev = new Date(py, pm, Math.min(day, daysInMonth(py, pm)), 0, 0, 0, 0);
  let guard = 0;
  while (prev.getTime() < current.getTime() && guard++ < 120) {
    let ny = prev.getFullYear();
    let nm = prev.getMonth() + 1;
    if (nm > 11) {
      nm = 0;
      ny += 1;
    }
    const next = new Date(ny, nm, Math.min(day, daysInMonth(ny, nm)), 0, 0, 0, 0);
    const start = Math.max(prev.getTime(), Math.trunc(getSettingNumber(b.tables, 'budget_reset_at', 0)));
    const end = next.getTime() - 1;
    for (const budget of sortedBudgets(b.tables)) {
      const spent = spentForCategoryBetween(b.tables, budget.name, start, end);
      const allocated = effectiveAmount(budget);
      archive(b, now, 'envelope_cycle', budget.name, start, end, allocated, spent, allocated - spent, 'automatic cycle close');
      const carry = budget.rollover_enabled || budget.is_sinking ? Math.max(0, allocated - spent) : 0;
      b.update('budgets', { id: budget.id }, { carry_amount: carry });
    }
    b.setSetting('last_rollover_cycle', cycleId(next));
    prev = next;
  }
  return true;
}

// ---------- savings goals ----------

export function saveSavingsGoal(b: Batch, id: number, name: string, target: number, initialSaved = 0): number {
  const clean = name.trim();
  if (clean === '') throw new UserError('Give the goal a name.');
  positiveAmount(target, 'Enter a target amount above zero.');
  if (!Number.isFinite(initialSaved) || initialSaved < 0 || initialSaved > MAX_AMOUNT) {
    throw new UserError('Enter a valid amount already saved, or leave it empty.');
  }
  if (id > 0) {
    if (!b.tables.savings_goals.some((g) => g.id === id)) throw new UserError('That goal no longer exists.');
    b.update('savings_goals', { id }, { name: clean, target_amount: target });
    return id;
  }
  return b.insert('savings_goals', { name: clean, target_amount: target, saved_amount: initialSaved });
}

export function changeSavingsGoalBalance(b: Batch, id: number, difference: number): void {
  if (!Number.isFinite(difference) || difference === 0) throw new UserError('Enter an amount above zero.');
  const goal = b.tables.savings_goals.find((g) => g.id === id);
  if (!goal) throw new UserError('That goal no longer exists.');
  const next = goal.saved_amount + difference;
  if (!Number.isFinite(next) || next < -0.00001) {
    throw new UserError('That is more than this goal has saved.');
  }
  b.update('savings_goals', { id }, { saved_amount: Math.max(0, next) });
}

export function deleteSavingsGoal(b: Batch, id: number): void {
  b.delete('savings_goals', { id });
}

// ---------- recurring bills ----------

export interface BillInput {
  id: number;
  name: string;
  amount: number;
  due_day: number;
  category: string;
  active: boolean;
}

export function saveRecurringBill(b: Batch, input: BillInput): number {
  const name = input.name.trim();
  if (name === '') throw new UserError('Give the bill a name.');
  positiveAmount(input.amount, 'Enter the bill amount.');
  if (!Number.isInteger(input.due_day) || input.due_day < 1 || input.due_day > 31) {
    throw new UserError('The due day must be between 1 and 31.');
  }
  const values = {
    name,
    amount: input.amount,
    currency: 'AED',
    due_day: input.due_day,
    category: input.category || 'General',
    active: input.active ? 1 : 0,
  };
  if (input.id > 0) {
    b.update('recurring_bills', { id: input.id }, values);
    return input.id;
  }
  return b.insert('recurring_bills', values);
}

export function deleteRecurringBill(b: Batch, id: number): void {
  b.delete('recurring_bills', { id });
}

// ---------- one-time planned payments ----------

export function saveCommitment(
  b: Batch,
  id: number,
  title: string,
  amount: number,
  dueAt: number,
  remindDays: number,
  now: number,
): number {
  const clean = title.trim();
  if (clean === '') throw new UserError('Give the payment a name.');
  positiveAmount(amount, 'Enter the payment amount.');
  if (!Number.isFinite(dueAt) || dueAt <= 0) throw new UserError('Pick a due date.');
  if ((remindDays < -3 || remindDays > 365) && remindDays !== NO_REMINDER) throw new UserError('Pick a reminder option.');
  const values = { title: clean, amount, due_at: dueAt, remind_days: remindDays };
  if (id > 0) {
    if (!b.tables.one_time_commitments.some((c) => c.id === id)) throw new UserError('That payment no longer exists.');
    b.update('one_time_commitments', { id }, values);
    return id;
  }
  return b.insert('one_time_commitments', { ...values, status: 'pending', created_at: now });
}

export function setCommitmentStatus(b: Batch, id: number, status: 'paid' | 'pending' | 'cancelled'): void {
  b.update('one_time_commitments', { id }, { status });
}

export function deleteCommitment(b: Batch, id: number): void {
  b.delete('one_time_commitments', { id });
}

// ---------- income, balance, salary ----------

export function setMonthlyIncome(b: Batch, amount: number): void {
  if (!Number.isFinite(amount) || amount < 0 || amount > MAX_AMOUNT) throw new UserError('Enter a valid amount.');
  b.setSetting('monthly_income', amount.toFixed(2));
}

/** Records the real balance now. Earlier transactions are never deducted twice. */
export function setTrackedBalance(b: Batch, amount: number, bankSource: string, now: number): void {
  if (!Number.isFinite(amount) || Math.abs(amount) > MAX_AMOUNT) throw new UserError('Enter a valid account balance.');
  if (bankSource.length > 80) throw new UserError('That account name is too long.');
  let lastId = 0;
  for (const t of b.tables.transactions) if (t.id > lastId) lastId = t.id;
  b.insert('balance_snapshots', {
    bank_source: bankSource.trim(),
    amount,
    anchor_transaction_id: lastId,
    recorded_at: now,
  });
}

export function saveSalaryPlan(b: Batch, expectedDate: number, amount: number, previousMonthKey: string | null, now: number): void {
  positiveAmount(amount, 'Enter a valid salary amount.');
  if (!Number.isFinite(expectedDate) || expectedDate <= 0) throw new UserError('Pick the expected date.');
  const monthKey = salaryMonthKey(expectedDate);
  if (previousMonthKey !== monthKey && b.tables.salary_plans.some((p) => p.month_key === monthKey)) {
    throw new UserError('A salary date already exists for that month.');
  }
  b.upsert('salary_plans', { month_key: monthKey, expected_date: expectedDate, amount, status: 'expected', updated_at: now });
  if (previousMonthKey && previousMonthKey !== monthKey) b.delete('salary_plans', { month_key: previousMonthKey });
}

export function markSalaryReceived(b: Batch, monthKey: string, now: number): void {
  const plan = b.tables.salary_plans.find((p) => p.month_key === monthKey);
  if (!plan || plan.status !== 'expected') return;
  b.update('salary_plans', { month_key: monthKey }, { status: 'received', updated_at: now });
}

export function deleteSalaryPlan(b: Batch, monthKey: string): void {
  b.delete('salary_plans', { month_key: monthKey });
}

// ---------- whole-store replace (restore) ----------

export function replaceAll(b: Batch, tables: Tables): void {
  const names = Object.keys(b.tables) as TableName[];
  for (const name of names) b.clear(name);
  for (const name of names) {
    for (const row of tables[name] as unknown as Row[]) {
      if ('id' in row) b.insert(name, { ...row });
      else b.upsert(name, { ...row });
    }
  }
}

export type { Budget, Transaction };
