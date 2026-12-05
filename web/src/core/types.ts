// Row shapes mirror the Android SQLite schema (spendwatch_uae.db, version 9)
// column for column, so the same data moves between the phone database and the
// browser store without translation.

export interface Transaction {
  id: number;
  amount: number;
  currency: string;
  merchant: string;
  timestamp: number;
  bank_source: string;
  raw_message: string;
  category: string;
  transaction_type: string;
  is_ignored: number;
}

export interface Budget {
  id: number;
  name: string;
  monthly_amount: number;
  rollover_enabled: number;
  carry_amount: number;
  is_sinking: number;
  progress_mode: number;
  sort_order: number;
}

export interface RecurringBill {
  id: number;
  name: string;
  amount: number;
  currency: string;
  due_day: number;
  category: string;
  active: number;
}

export interface Setting {
  key: string;
  value: string;
}

export interface SavingsGoal {
  id: number;
  name: string;
  target_amount: number;
  saved_amount: number;
}

export interface CycleArchive {
  id: number;
  created_at: number;
  kind: string;
  name: string;
  period_start: number;
  period_end: number;
  allocated: number;
  spent_or_saved: number;
  remaining: number;
  details: string;
}

export interface Commitment {
  id: number;
  title: string;
  amount: number;
  due_at: number;
  remind_days: number;
  status: string;
  created_at: number;
}

export interface BalanceSnapshot {
  id: number;
  bank_source: string;
  amount: number;
  anchor_transaction_id: number;
  recorded_at: number;
}

export interface SalaryPlan {
  month_key: string;
  expected_date: number;
  amount: number;
  status: string;
  updated_at: number;
}

export interface MerchantRule {
  bank_key: string;
  merchant_key: string;
  category: string;
}

export interface Tables {
  transactions: Transaction[];
  budgets: Budget[];
  recurring_bills: RecurringBill[];
  settings: Setting[];
  savings_goals: SavingsGoal[];
  cycle_archive: CycleArchive[];
  one_time_commitments: Commitment[];
  balance_snapshots: BalanceSnapshot[];
  salary_plans: SalaryPlan[];
  merchant_category_rules: MerchantRule[];
}

export type TableName = keyof Tables;

export const TABLE_NAMES: TableName[] = [
  'transactions',
  'budgets',
  'recurring_bills',
  'settings',
  'savings_goals',
  'cycle_archive',
  'one_time_commitments',
  'balance_snapshots',
  'salary_plans',
  'merchant_category_rules',
];

/** Primary-key columns per table. Tables keyed by `id` auto-increment. */
export const PRIMARY_KEYS: Record<TableName, string[]> = {
  transactions: ['id'],
  budgets: ['id'],
  recurring_bills: ['id'],
  settings: ['key'],
  savings_goals: ['id'],
  cycle_archive: ['id'],
  one_time_commitments: ['id'],
  balance_snapshots: ['id'],
  salary_plans: ['month_key'],
  merchant_category_rules: ['bank_key', 'merchant_key'],
};

export type Row = Record<string, string | number>;

export type Op =
  | { op: 'insert'; table: TableName; values: Row }
  | { op: 'upsert'; table: TableName; values: Row }
  | { op: 'update'; table: TableName; where: Row; values: Row }
  | { op: 'delete'; table: TableName; where: Row }
  | { op: 'clear'; table: TableName };

export const SPENDING_TYPES = [
  'card_purchase',
  'pos',
  'online',
  'atm',
  'direct_debit',
  'fee',
  'other_expense',
] as const;

export const ALL_TYPES = [
  'card_purchase',
  'pos',
  'online',
  'atm',
  'direct_debit',
  'fee',
  'other_expense',
  'transfer_sent',
  'income',
  'refund',
] as const;

export const TYPE_LABELS: Record<string, string> = {
  card_purchase: 'Card purchase',
  pos: 'In-store (POS)',
  online: 'Online purchase',
  atm: 'ATM withdrawal',
  direct_debit: 'Direct debit',
  fee: 'Bank fee',
  other_expense: 'Other expense',
  transfer_sent: 'Transfer sent',
  income: 'Income',
  refund: 'Refund',
};

export const DEFAULT_BUDGET_NAMES = [
  'Groceries',
  'Food & Dining',
  'Transport & Fuel',
  'Shopping',
  'Entertainment',
  'Health & Pharmacy',
  'Utilities & Telecom',
  'Fitness',
  'Cash / ATM',
  'Bank Fees & Charges',
  'General',
];

export const KNOWN_BANKS = [
  'Ruya',
  'Emirates NBD',
  'ADCB',
  'FAB',
  'Mashreq',
  'RAKBANK',
  'CBD',
  'ADIB',
  'Dubai Islamic Bank',
  'HSBC UAE',
  'Standard Chartered UAE',
  'Manual',
];

export const NO_REMINDER = 999;

export function emptyTables(): Tables {
  return {
    transactions: [],
    budgets: [],
    recurring_bills: [],
    settings: [],
    savings_goals: [],
    cycle_archive: [],
    one_time_commitments: [],
    balance_snapshots: [],
    salary_plans: [],
    merchant_category_rules: [],
  };
}
