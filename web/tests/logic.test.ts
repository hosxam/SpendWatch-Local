import { beforeEach, describe, expect, it } from 'vitest';
import * as A from '../src/core/actions';
import * as L from '../src/core/logic';
import { Snapshot, applyOps, seededSnapshot } from '../src/core/ops';

let snap: Snapshot;

function run<T>(fn: (b: A.Batch) => T): T {
  const b = new A.Batch(snap);
  const out = fn(b);
  applyOps(snap, b.ops);
  // The draft the action saw must equal the committed result.
  expect(snap.tables).toEqual(b.draft.tables);
  return out;
}

function at(y: number, m: number, d: number, h = 12, min = 0): number {
  return new Date(y, m - 1, d, h, min, 0, 0).getTime();
}

function add(
  bank: string,
  type: string,
  amount: number,
  merchant: string,
  timestamp: number,
  extra: Partial<A.NewTransaction> = {},
): number {
  return run((b) =>
    A.insertTransaction(b, {
      amount,
      merchant,
      timestamp,
      bank_source: bank,
      raw_message: 'test ' + merchant,
      category: 'General',
      transaction_type: type,
      ...extra,
    }),
  );
}

beforeEach(() => {
  snap = seededSnapshot();
});

describe('seed', () => {
  it('starts with the eleven default envelopes', () => {
    expect(snap.tables.budgets.map((b) => b.name)).toContain('Groceries');
    expect(snap.tables.budgets).toHaveLength(11);
  });
});

describe('budget cycle', () => {
  it('starts on the custom day and clamps short months', () => {
    expect(L.cycleStartFor(at(2026, 12, 20), 15).getDate()).toBe(15);
    expect(L.cycleStartFor(at(2026, 12, 10), 15).getMonth()).toBe(10); // November
    const feb = L.cycleStartFor(at(2027, 2, 28, 23), 31);
    expect([feb.getMonth(), feb.getDate()]).toEqual([1, 28]);
    const mar = L.cycleStartFor(at(2027, 3, 30), 31);
    expect([mar.getMonth(), mar.getDate()]).toEqual([1, 28]);
    const jan = L.cycleStartFor(at(2027, 1, 3), 25);
    expect([jan.getFullYear(), jan.getMonth(), jan.getDate()]).toEqual([2026, 11, 25]);
  });

  it('counts spending from the cycle start and keeps older transactions', () => {
    const now = at(2026, 12, 20);
    run((b) => A.setCycleStartDay(b, 15, now));
    expect(new Date(L.getCycleStartTimestamp(snap.tables, now)).getDate()).toBe(15);
    expect(add('Ruya', 'card_purchase', 43, 'A', now - 1000)).toBeGreaterThan(0);
    expect(add('Ruya', 'card_purchase', 99, 'OLD', at(2026, 12, 10))).toBeGreaterThan(0);
    expect(L.totalSpentThisCycle(snap.tables, now)).toBeCloseTo(43, 3);
    expect(L.spentForCategoryThisCycle(snap.tables, 'General', now)).toBeCloseTo(43, 3);
    expect(snap.tables.transactions).toHaveLength(2);
  });

  it('excludes ignored, foreign-currency and non-spending entries from spending', () => {
    const now = at(2026, 12, 20);
    add('Ruya', 'card_purchase', 10, 'A', now - 5000);
    add('Ruya', 'card_purchase', 20, 'B', now - 4000, { is_ignored: 1 });
    add('Ruya', 'card_purchase', 30, 'C', now - 3000, { currency: 'USD' });
    add('Ruya', 'income', 40, 'D', now - 2000);
    add('Ruya', 'transfer_sent', 50, 'E', now - 1000);
    expect(L.totalSpentThisCycle(snap.tables, now)).toBeCloseTo(10, 3);
  });

  it('persists envelope order when moved', () => {
    const [first, second] = L.sortedBudgets(snap.tables);
    expect(run((b) => A.moveBudget(b, second.id, -1))).toBe(true);
    expect(L.sortedBudgets(snap.tables)[0].id).toBe(second.id);
    expect(L.sortedBudgets(snap.tables)[1].id).toBe(first.id);
    expect(run((b) => A.moveBudget(b, second.id, -1))).toBe(false);
  });

  it('soft reset archives envelopes without deleting transactions', () => {
    const now = at(2026, 12, 20);
    add('Ruya', 'card_purchase', 71, 'A', now - 1000);
    const before = snap.tables.transactions.length;
    run((b) => A.softResetEnvelopes(b, now));
    expect(snap.tables.transactions).toHaveLength(before);
    expect(L.spentForCategoryThisCycle(snap.tables, 'General', now + 1)).toBeCloseTo(0, 3);
    const archived = snap.tables.cycle_archive.filter((r) => r.kind === 'envelope' && r.name === 'General');
    expect(archived).toHaveLength(1);
    expect(archived[0].spent_or_saved).toBeCloseTo(71, 3);
  });

  it('rolls unused money forward once per completed cycle', () => {
    const general = snap.tables.budgets.find((b) => b.name === 'General')!;
    const groceries = snap.tables.budgets.find((b) => b.name === 'Groceries')!;
    run((b) => A.saveBudget(b, { id: general.id, name: 'General', monthly_amount: 500, rollover: true, sinking: false, showSpent: false }));
    run((b) => A.saveBudget(b, { id: groceries.id, name: 'Groceries', monthly_amount: 300, rollover: false, sinking: false, showSpent: false }));
    const october = at(2026, 10, 12);
    run((b) => A.ensureMonthlyRollover(b, october)); // establishes the marker
    add('Ruya', 'card_purchase', 120, 'OCT', october, { category: 'General' });
    add('Ruya', 'card_purchase', 100, 'OCT G', october, { category: 'Groceries' });

    const november = at(2026, 11, 5);
    expect(run((b) => A.ensureMonthlyRollover(b, november))).toBe(true);
    const g1 = snap.tables.budgets.find((b) => b.name === 'General')!;
    expect(g1.carry_amount).toBeCloseTo(380, 3);
    expect(snap.tables.budgets.find((b) => b.name === 'Groceries')!.carry_amount).toBe(0);
    expect(L.effectiveAmount(g1)).toBeCloseTo(880, 3);
    expect(L.getSetting(snap.tables, 'last_rollover_cycle')).toBe('2026-11');

    // Running again in the same cycle changes nothing.
    const archiveCount = snap.tables.cycle_archive.length;
    expect(run((b) => A.ensureMonthlyRollover(b, at(2026, 11, 20)))).toBe(false);
    expect(snap.tables.cycle_archive).toHaveLength(archiveCount);

    // Skipping two months replays each closed cycle exactly once.
    run((b) => A.ensureMonthlyRollover(b, at(2027, 1, 3)));
    expect(L.getSetting(snap.tables, 'last_rollover_cycle')).toBe('2027-01');
    const cycles = snap.tables.cycle_archive.filter((r) => r.name === 'General' && r.kind === 'envelope_cycle');
    expect(cycles).toHaveLength(3);
    expect(snap.tables.budgets.find((b) => b.name === 'General')!.carry_amount).toBeCloseTo(1380, 3);
  });

  it('changing the cycle day does not replay old rollovers', () => {
    const now = at(2026, 12, 20);
    run((b) => A.ensureMonthlyRollover(b, now));
    run((b) => A.setCycleStartDay(b, 25, now));
    expect(L.getSetting(snap.tables, 'last_rollover_cycle')).toBe('2026-11');
    expect(run((b) => A.ensureMonthlyRollover(b, now))).toBe(false);
  });
});

describe('safe to spend and forecasts', () => {
  it('subtracts spending, upcoming bills and sinking funds from income', () => {
    const now = at(2026, 12, 10);
    run((b) => A.setMonthlyIncome(b, 5000));
    add('Ruya', 'card_purchase', 1000, 'A', now - 1000);
    run((b) => A.saveRecurringBill(b, { id: 0, name: 'Rent', amount: 2000, due_day: 25, category: 'General', active: true }));
    run((b) => A.saveRecurringBill(b, { id: 0, name: 'Past', amount: 300, due_day: 2, category: 'General', active: true }));
    run((b) => A.saveRecurringBill(b, { id: 0, name: 'Paused', amount: 300, due_day: 28, category: 'General', active: false }));
    run((b) => A.saveBudget(b, { id: 0, name: 'Car fund', monthly_amount: 400, rollover: false, sinking: true, showSpent: false }));
    expect(L.upcomingRecurringThisMonth(snap.tables, now)).toBeCloseTo(2000, 3);
    expect(L.totalSinkingMonthly(snap.tables)).toBeCloseTo(400, 3);
    expect(L.safeToSpend(snap.tables, now)).toBeCloseTo(1600, 3);
    // 1000 spent in 10 days of a 31-day month, plus the 2000 bill.
    expect(L.projectedMonthEndSpend(snap.tables, now)).toBeCloseTo(1000 + 100 * 21 + 2000, 3);
  });

  it('is zero without income and never negative', () => {
    const now = at(2026, 12, 10);
    expect(L.safeToSpend(snap.tables, now)).toBe(0);
    run((b) => A.setMonthlyIncome(b, 100));
    add('Ruya', 'card_purchase', 1000, 'A', now - 1000);
    expect(L.safeToSpend(snap.tables, now)).toBe(0);
  });

  it('flags the envelope furthest ahead of pace', () => {
    const now = at(2026, 12, 10);
    const groceries = snap.tables.budgets.find((b) => b.name === 'Groceries')!;
    run((b) => A.saveBudget(b, { id: groceries.id, name: 'Groceries', monthly_amount: 100, rollover: false, sinking: false, showSpent: false }));
    expect(L.topBudgetPaceInsight(snap.tables, now).onPace).toBe(true);
    add('Ruya', 'card_purchase', 80, 'A', now - 1000, { category: 'Groceries' });
    const insight = L.topBudgetPaceInsight(snap.tables, now);
    expect(insight.onPace).toBe(false);
    expect(insight.text).toBe('Groceries is running ahead of pace at 80% of its monthly envelope.');
  });

  it('envelope balance is allocation minus spending across all envelopes', () => {
    const now = at(2026, 12, 10);
    const groceries = snap.tables.budgets.find((b) => b.name === 'Groceries')!;
    run((b) => A.saveBudget(b, { id: groceries.id, name: 'Groceries', monthly_amount: 300, rollover: false, sinking: false, showSpent: false }));
    add('Ruya', 'card_purchase', 80, 'A', now - 1000, { category: 'Groceries' });
    add('Ruya', 'card_purchase', 20, 'B', now - 500, { category: 'General' });
    expect(L.totalEnvelopeAvailable(snap.tables, now)).toBeCloseTo(200, 3);
  });
});

describe('tracked balance (ported from BalanceSalaryInstrumentedTest)', () => {
  it('starts at the manual amount without subtracting older spending', () => {
    let now = at(2026, 12, 1, 9);
    expect(L.getTrackedBalance(snap.tables)).toBeNull();
    add('Ruya', 'card_purchase', 120, 'OLD PURCHASE', now);
    now += 60_000;
    run((b) => A.setTrackedBalance(b, 575.25, 'Ruya', now));
    expect(L.getTrackedBalance(snap.tables)!.currentAmount).toBeCloseTo(575.25, 3);
    now += 60_000;
    add('Ruya', 'card_purchase', 30, 'NEW PURCHASE', now);
    add('Ruya', 'income', 300, 'SALARY SMS', now);
    add('Ruya', 'refund', 10, 'REFUND', now);
    add('Ruya', 'transfer_sent', 20, 'TRANSFER', now);
    expect(L.getTrackedBalance(snap.tables)!.currentAmount).toBeCloseTo(835.25, 3);
    add('ENBD', 'card_purchase', 800, 'OTHER BANK', now);
    add('Ruya', 'card_purchase', 100, 'IGNORED TX', now, { is_ignored: 1 });
    // A late-delivered alert dated before the reconciliation is not deducted.
    add('Ruya', 'card_purchase', 25, 'OLD DELAYED SMS', L.getTrackedBalance(snap.tables)!.recordedAt - 60_000);
    expect(L.getTrackedBalance(snap.tables)!.currentAmount).toBeCloseTo(835.25, 3);
  });

  it('re-anchors on correction without rewriting transactions', () => {
    let now = at(2026, 12, 1, 9);
    run((b) => A.setTrackedBalance(b, 100, 'Ruya', now));
    add('Ruya', 'card_purchase', 20, 'FIRST', (now += 1000));
    expect(L.getTrackedBalance(snap.tables)!.currentAmount).toBeCloseTo(80, 2);
    run((b) => A.setTrackedBalance(b, 91.45, 'Ruya', (now += 1000)));
    expect(L.getTrackedBalance(snap.tables)!.currentAmount).toBeCloseTo(91.45, 2);
    expect(snap.tables.balance_snapshots).toHaveLength(2);
    add('Ruya', 'card_purchase', 11.45, 'SECOND', (now += 1000));
    expect(L.getTrackedBalance(snap.tables)!.currentAmount).toBeCloseTo(80, 2);
    expect(snap.tables.transactions).toHaveLength(2);
  });

  it('a combined balance follows every bank and manual income', () => {
    let now = at(2026, 12, 1, 9);
    run((b) => A.setTrackedBalance(b, 1000, '', now));
    add('Ruya', 'card_purchase', 80, 'RUYA', (now += 1000));
    add('ENBD', 'card_purchase', 20, 'ENBD', (now += 1000));
    add('Manual', 'income', 150, 'MANUAL SALARY', (now += 1000));
    expect(L.getTrackedBalance(snap.tables)!.currentAmount).toBeCloseTo(1050, 2);
  });

  it('never reuses a deleted transaction id, so the anchor stays correct', () => {
    let now = at(2026, 12, 1, 9);
    const id = add('Ruya', 'card_purchase', 50, 'TO DELETE', now);
    run((b) => A.setTrackedBalance(b, 500, 'Ruya', (now += 1000)));
    run((b) => A.deleteTransaction(b, id));
    const next = add('Ruya', 'card_purchase', 40, 'AFTER', (now += 1000));
    expect(next).toBeGreaterThan(id);
    expect(L.getTrackedBalance(snap.tables)!.currentAmount).toBeCloseTo(460, 2);
  });

  it('rejects invalid balances', () => {
    expect(() => run((b) => A.setTrackedBalance(b, Number.NaN, 'Ruya', 1))).toThrow(A.UserError);
  });
});

describe('salary calendar', () => {
  it('keeps one plan per month and never credits the balance', () => {
    const now = at(2026, 12, 1, 9);
    run((b) => A.setTrackedBalance(b, 500, 'Ruya', now));
    run((b) => A.saveSalaryPlan(b, at(2027, 3, 18, 9), 3200, null, now));
    run((b) => A.saveSalaryPlan(b, at(2027, 4, 27, 9), 3200, null, now));
    expect(snap.tables.salary_plans).toHaveLength(2);
    expect(L.salaryMonthKey(at(2027, 3, 18))).toBe('2027-03');
    // Editing a month's date does not add a second entry for that month.
    run((b) => A.saveSalaryPlan(b, at(2027, 3, 22, 9), 3350, '2027-03', now));
    const plans = L.sortedSalaryPlans(snap.tables);
    expect(plans).toHaveLength(2);
    expect(plans[1].amount).toBeCloseTo(3350, 2);
    expect(plans[1].expected_date).toBe(at(2027, 3, 22, 9));
    // A second plan for an occupied month is refused.
    expect(() => run((b) => A.saveSalaryPlan(b, at(2027, 4, 2, 9), 100, null, now))).toThrow(A.UserError);
    // Moving a plan to another month removes the old month.
    run((b) => A.saveSalaryPlan(b, at(2027, 5, 2, 9), 3350, '2027-03', now));
    expect(L.sortedSalaryPlans(snap.tables).map((p) => p.month_key)).toEqual(['2027-05', '2027-04']);

    run((b) => A.markSalaryReceived(b, '2027-04', now));
    expect(snap.tables.salary_plans.find((p) => p.month_key === '2027-04')!.status).toBe('received');
    expect(snap.tables.transactions).toHaveLength(0);
    expect(L.getTrackedBalance(snap.tables)!.currentAmount).toBeCloseTo(500, 2);
    add('Ruya', 'income', 3350, 'BANK CREDIT', now + 1000);
    expect(L.getTrackedBalance(snap.tables)!.currentAmount).toBeCloseTo(3850, 2);
  });

  it('rejects zero and infinite salaries', () => {
    expect(() => run((b) => A.saveSalaryPlan(b, at(2027, 2, 15), 0, null, 1))).toThrow(A.UserError);
    expect(() => run((b) => A.saveSalaryPlan(b, at(2027, 2, 15), Infinity, null, 1))).toThrow(A.UserError);
  });
});

describe('merchant learning (ported from MerchantLearningInstrumentedTest)', () => {
  const now = at(2026, 12, 1, 9);
  let tick = 0;
  const tx = (merchant: string, bank: string, category: string, type: string, amount: number) =>
    add(bank, type, amount, merchant, now + ++tick * 1000, { category });
  const cat = (id: number) => snap.tables.transactions.find((t) => t.id === id)!.category;
  const learn = (id: number, category: string, type: string, ignored: boolean, remember: boolean) =>
    run((b) => A.updateTransactionAndLearn(b, id, { category, transaction_type: type, is_ignored: ignored, remember }));

  it('uses a correction on the next purchase at the same bank and merchant only', () => {
    const first = tx('NMC HOSPITAL CANTEEN', 'Ruya', 'General', 'card_purchase', 15);
    learn(first, 'Food & Dining', 'card_purchase', false, true);
    expect(snap.tables.merchant_category_rules).toHaveLength(1);
    expect(L.getLearnedCategory(snap.tables, 'Ruya', 'NMC HOSPITAL CANTEEN')).toBe('Food & Dining');
    expect(cat(tx('nmc hospital-canteen', 'Ruya', 'Health & Pharmacy', 'card_purchase', 23))).toBe('Food & Dining');
    expect(cat(tx('NMC Hospital Pharmacy', 'Ruya', 'Health & Pharmacy', 'card_purchase', 19))).toBe('Health & Pharmacy');
    expect(cat(tx('NMC HOSPITAL CANTEEN', 'ADCB', 'General', 'card_purchase', 10))).toBe('General');
  });

  it('a newer correction replaces the older one', () => {
    const first = tx('TIM HORTONS', 'Ruya', 'Food & Dining', 'pos', 13);
    learn(first, 'Shopping', 'pos', false, true);
    const next = tx('TIM HORTONS', 'Ruya', 'Food & Dining', 'pos', 22);
    expect(cat(next)).toBe('Shopping');
    learn(next, 'Food & Dining', 'pos', false, true);
    expect(cat(tx('TIM HORTONS', 'Ruya', 'Shopping', 'pos', 38))).toBe('Food & Dining');
    expect(snap.tables.merchant_category_rules).toHaveLength(1);
  });

  it('never learns generic merchants, non-spending or ignored entries', () => {
    learn(tx('Unknown Merchant', 'Ruya', 'General', 'card_purchase', 51), 'Food & Dining', 'card_purchase', false, true);
    learn(tx('NMC HOSPITAL CANTEEN', 'Ruya', 'Transfers', 'transfer_sent', 24), 'Food & Dining', 'transfer_sent', false, true);
    learn(tx('HOSPITAL CANTEEN', 'Ruya', 'General', 'card_purchase', 8), 'Food & Dining', 'card_purchase', true, true);
    expect(snap.tables.merchant_category_rules).toHaveLength(0);
  });

  it('does not learn when "remember" is off, and can forget without losing history', () => {
    learn(tx('STAFF CANTEEN', 'Ruya', 'General', 'card_purchase', 17), 'Food & Dining', 'card_purchase', false, false);
    expect(snap.tables.merchant_category_rules).toHaveLength(0);
    const again = tx('Staff Canteen', 'Ruya', 'General', 'card_purchase', 27);
    expect(cat(again)).toBe('General');
    learn(again, 'Food & Dining', 'card_purchase', false, true);
    run((b) => A.forgetLearnedMerchants(b));
    expect(L.getLearnedCategory(snap.tables, 'Ruya', 'STAFF CANTEEN')).toBeNull();
    expect(snap.tables.transactions).toHaveLength(2);
    expect(cat(again)).toBe('Food & Dining');
  });
});

describe('duplicates', () => {
  it('drops the same alert captured twice within ten minutes', () => {
    const now = at(2026, 12, 1, 9);
    expect(add('Ruya', 'card_purchase', 39.95, 'TIM HORTONS', now)).toBeGreaterThan(0);
    expect(add('ruya', 'card_purchase', 39.95, 'tim hortons', now + 9 * 60_000)).toBe(-1);
    expect(add('Ruya', 'card_purchase', 39.95, 'TIM HORTONS', now + 11 * 60_000)).toBeGreaterThan(0);
    expect(add('Ruya', 'card_purchase', 40, 'TIM HORTONS', now)).toBeGreaterThan(0);
  });

  it('lets the user knowingly add a real repeat purchase', () => {
    const now = at(2026, 12, 1, 9);
    add('Manual', 'card_purchase', 12, 'Coffee', now);
    const again = run((b) =>
      A.insertTransaction(
        b,
        { amount: 12, merchant: 'Coffee', timestamp: now + 1000, bank_source: 'Manual', raw_message: 'Manual transaction', category: 'General', transaction_type: 'card_purchase' },
        true,
      ),
    );
    expect(again).toBeGreaterThan(0);
  });
});

describe('savings goals (ported from SavingsGoalsInstrumentedTest)', () => {
  it('creates, contributes and withdraws without going negative', () => {
    const id = run((b) => A.saveSavingsGoal(b, 0, 'Emergency savings', 300));
    run((b) => A.changeSavingsGoalBalance(b, id, 100));
    const g = snap.tables.savings_goals[0];
    expect([g.name, g.target_amount, g.saved_amount]).toEqual(['Emergency savings', 300, 100]);
    expect(() => run((b) => A.changeSavingsGoalBalance(b, id, -101))).toThrow(A.UserError);
    run((b) => A.changeSavingsGoalBalance(b, id, -30));
    expect(snap.tables.savings_goals[0].saved_amount).toBeCloseTo(70, 3);
  });

  it('edits without changing savings, and stays out of spending math', () => {
    const now = at(2026, 12, 1, 9);
    const id = run((b) => A.saveSavingsGoal(b, 0, 'Old goal', 1000, 300));
    run((b) => A.saveSavingsGoal(b, id, 'Renamed goal', 1200));
    const g = snap.tables.savings_goals[0];
    expect([g.name, g.target_amount, g.saved_amount]).toEqual(['Renamed goal', 1200, 300]);
    expect(L.totalSpentThisCycle(snap.tables, now)).toBe(0);
    run((b) => A.deleteSavingsGoal(b, id));
    expect(snap.tables.savings_goals).toHaveLength(0);
  });

  it('rejects invalid values', () => {
    expect(() => run((b) => A.saveSavingsGoal(b, 0, 'Bad', -200))).toThrow(A.UserError);
    expect(() => run((b) => A.saveSavingsGoal(b, 0, '', 500))).toThrow(A.UserError);
    expect(() => run((b) => A.saveSavingsGoal(b, 0, 'Bad', NaN))).toThrow(A.UserError);
    const id = run((b) => A.saveSavingsGoal(b, 0, 'Savings', 300));
    expect(() => run((b) => A.changeSavingsGoalBalance(b, id, Infinity))).toThrow(A.UserError);
    expect(() => run((b) => A.changeSavingsGoalBalance(b, id, 0))).toThrow(A.UserError);
    expect(snap.tables.savings_goals[0].saved_amount).toBe(0);
  });

  it('soft reset archives saved amounts and leaves spending alone', () => {
    const now = at(2026, 12, 1, 9);
    const id = run((b) => A.saveSavingsGoal(b, 0, 'TEST RESET GOAL', 500));
    run((b) => A.changeSavingsGoalBalance(b, id, 125));
    add('Ruya', 'card_purchase', 17, 'A', now);
    run((b) => A.softResetGoals(b, now + 1000));
    expect(snap.tables.savings_goals[0].saved_amount).toBe(0);
    expect(L.totalSpentThisCycle(snap.tables, now + 2000)).toBeCloseTo(17, 3);
    const row = snap.tables.cycle_archive.find((r) => r.kind === 'goal')!;
    expect(row.spent_or_saved).toBeCloseTo(125, 3);
  });
});

describe('envelopes', () => {
  it('renaming keeps spending, bills and learned rules attached', () => {
    const now = at(2026, 12, 10);
    const groceries = snap.tables.budgets.find((b) => b.name === 'Groceries')!;
    add('Ruya', 'card_purchase', 80, 'CARREFOUR', now - 1000, { category: 'Groceries' });
    run((b) => A.saveRecurringBill(b, { id: 0, name: 'Box', amount: 50, due_day: 20, category: 'Groceries', active: true }));
    run((b) => A.saveBudget(b, { id: groceries.id, name: 'Food shop', monthly_amount: 300, rollover: false, sinking: false, showSpent: true }));
    expect(L.spentForCategoryThisCycle(snap.tables, 'Food shop', now)).toBeCloseTo(80, 3);
    expect(snap.tables.recurring_bills[0].category).toBe('Food shop');
  });

  it('refuses duplicate names and empty names', () => {
    expect(() => run((b) => A.saveBudget(b, { id: 0, name: 'groceries', monthly_amount: 1, rollover: false, sinking: false, showSpent: false }))).toThrow(A.UserError);
    expect(() => run((b) => A.saveBudget(b, { id: 0, name: '  ', monthly_amount: 1, rollover: false, sinking: false, showSpent: false }))).toThrow(A.UserError);
  });

  it('a sinking fund always rolls over', () => {
    const id = run((b) => A.saveBudget(b, { id: 0, name: 'Car', monthly_amount: 200, rollover: false, sinking: true, showSpent: false }));
    const row = snap.tables.budgets.find((b) => b.id === id)!;
    expect([row.rollover_enabled, row.is_sinking]).toEqual([1, 1]);
  });
});

describe('planned payments', () => {
  it('validates, tracks status and totals only pending items', () => {
    const now = at(2026, 12, 1, 9);
    expect(() => run((b) => A.saveCommitment(b, 0, '', 10, now, 0, now))).toThrow(A.UserError);
    expect(() => run((b) => A.saveCommitment(b, 0, 'X', 0, now, 0, now))).toThrow(A.UserError);
    const a = run((b) => A.saveCommitment(b, 0, 'Insurance', 1200, at(2027, 2, 1, 9), -1, now));
    const c = run((b) => A.saveCommitment(b, 0, 'Repair', 300, at(2027, 1, 5, 9), 7, now));
    expect(L.upcomingCommitmentsTotal(snap.tables)).toBeCloseTo(1500, 3);
    run((b) => A.setCommitmentStatus(b, c, 'paid'));
    expect(L.upcomingCommitmentsTotal(snap.tables)).toBeCloseTo(1200, 3);
    expect(L.sortedCommitments(snap.tables).map((x) => x.id)).toEqual([a, c]);
  });

  it('computes reminder times at 09:00, by days or calendar months', () => {
    const due = at(2027, 3, 31, 9);
    expect(new Date(L.reminderTimestamp({ due_at: due, remind_days: 7 })).getDate()).toBe(24);
    const monthBefore = new Date(L.reminderTimestamp({ due_at: due, remind_days: -1 }));
    expect([monthBefore.getMonth(), monthBefore.getDate(), monthBefore.getHours()]).toEqual([1, 28, 9]);
  });
});

describe('history', () => {
  it('groups spending by local month and day, newest first', () => {
    add('Ruya', 'card_purchase', 66, 'A', at(2026, 4, 3));
    add('Ruya', 'card_purchase', 12, 'B', at(2026, 12, 1));
    add('Ruya', 'card_purchase', 8, 'C', at(2026, 12, 1, 18));
    add('Ruya', 'income', 999, 'D', at(2026, 12, 1, 19));
    const months = L.historicalTotals(snap.tables, false, 18);
    expect(months.map((m) => [m.key, m.count, m.total])).toEqual([
      ['2026-12', 2, 20],
      ['2026-04', 1, 66],
    ]);
    expect(L.historicalTotals(snap.tables, true, 1)).toEqual([{ key: '2026-12-01', count: 2, total: 20 }]);
  });
});
