import 'fake-indexeddb/auto';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import * as A from '../src/core/actions';
import { amount, fromDateInput, money, parseAmountInput, toDateInput } from '../src/core/format';
import { applyOps, seededSnapshot } from '../src/core/ops';
import { BackupError, buildBackup, parseBackup } from '../src/storage/backup';
import { LocalAdapter } from '../src/storage/local';
import { buildWorkbook } from '../src/storage/xlsx';

function populated() {
  const snap = seededSnapshot();
  const b = new A.Batch(snap);
  const now = new Date(2026, 11, 5, 12).getTime();
  A.insertTransaction(b, { amount: 66, merchant: '=HYPERLINK("x")', timestamp: new Date(2026, 3, 3).getTime(), bank_source: 'Ruya', raw_message: 'old <b>&', category: 'General', transaction_type: 'card_purchase' });
  A.insertTransaction(b, { amount: 12, merchant: 'CARREFOUR', timestamp: now - 1000, bank_source: 'Ruya', raw_message: 'new', category: 'Groceries', transaction_type: 'card_purchase' });
  A.saveSavingsGoal(b, 0, 'Trip', 500, 125);
  A.setTrackedBalance(b, 741.15, 'Ruya', now);
  A.saveSalaryPlan(b, new Date(2027, 6, 19, 9).getTime(), 4250, null, now);
  A.saveCommitment(b, 0, 'Insurance', 900, new Date(2027, 1, 1, 9).getTime(), -1, now);
  A.softResetEnvelopes(b, now);
  applyOps(snap, b.ops);
  return { snap, now };
}

describe('browser storage', () => {
  it('saves to the device and reads the same data back', async () => {
    const first = new LocalAdapter();
    const initial = await first.load();
    expect(first.persistent).toBe(true);
    expect(initial.tables.budgets).toHaveLength(11);
    const b = new A.Batch(initial);
    A.insertTransaction(b, { amount: 42.5, merchant: 'Test', timestamp: 1_800_000_000_000, bank_source: 'Manual', raw_message: 'Manual transaction', category: 'General', transaction_type: 'card_purchase' });
    A.setMonthlyIncome(b, 5000);
    first.commit(b.ops, b.draft);
    await first.settled();

    const second = new LocalAdapter();
    const reloaded = await second.load();
    expect(reloaded.tables.transactions).toHaveLength(1);
    expect(reloaded.tables.transactions[0].amount).toBe(42.5);
    expect(reloaded.tables.settings.find((s) => s.key === 'monthly_income')!.value).toBe('5000.00');
    // The id counter survives a reload, so ids are never reused.
    const b2 = new A.Batch(reloaded);
    A.deleteTransaction(b2, 1);
    expect(A.insertTransaction(b2, { amount: 1, merchant: 'Next', timestamp: 1_800_000_100_000, bank_source: 'Manual', raw_message: '', category: 'General', transaction_type: 'card_purchase' })).toBe(2);
  });
});

describe('backup', () => {
  it('round-trips every table', () => {
    const { snap, now } = populated();
    const restored = parseBackup(buildBackup(snap.tables, now));
    expect(restored).toEqual(snap.tables);
  });

  it('restores into a different store through replaceAll', () => {
    const { snap, now } = populated();
    const target = seededSnapshot();
    const b = new A.Batch(target);
    A.replaceAll(b, parseBackup(buildBackup(snap.tables, now)));
    applyOps(target, b.ops);
    expect(target.tables).toEqual(snap.tables);
    // New rows after a restore continue past the restored ids.
    const b2 = new A.Batch(target);
    const id = A.insertTransaction(b2, { amount: 5, merchant: 'After', timestamp: now + 5000, bank_source: 'Manual', raw_message: '', category: 'General', transaction_type: 'card_purchase' });
    expect(id).toBe(3);
  });

  it('rejects files that are not backups, without touching anything', () => {
    expect(() => parseBackup('not json')).toThrow(BackupError);
    expect(() => parseBackup('{"app":"Other","tables":{}}')).toThrow(BackupError);
    expect(() => parseBackup('{"app":"SpendWatch","format":99,"tables":{"transactions":[]}}')).toThrow(/newer version/);
    expect(() => parseBackup('{"app":"SpendWatch","format":1,"tables":{"transactions":[{"id":1,"amount":"x","timestamp":5}]}}')).not.toThrow();
    expect(() => parseBackup('{"app":"SpendWatch","format":1,"tables":{"transactions":[{"id":1,"amount":3,"timestamp":0}]}}')).toThrow(BackupError);
  });
});

describe('excel export', () => {
  it('writes nine sheets with history, archives, salary and balance, formula-safe', async () => {
    const { snap, now } = populated();
    const bytes = await buildWorkbook(snap.tables, now);
    expect(bytes.length).toBeGreaterThan(1500);
    const zip = await JSZip.loadAsync(bytes);
    const names = Object.keys(zip.files).filter((n) => /^xl\/worksheets\/sheet[1-9]\.xml$/.test(n));
    expect(names).toHaveLength(9);
    const sheet1 = await zip.file('xl/worksheets/sheet1.xml')!.async('string');
    expect(sheet1).toContain('<v>66</v>');
    expect(sheet1).toContain('<v>12</v>');
    expect(sheet1).toContain('=HYPERLINK(&quot;x&quot;)');
    expect(sheet1).not.toContain('<f>');
    expect(sheet1).toContain('old &lt;b&gt;&amp;');
    expect(await zip.file('xl/worksheets/sheet5.xml')!.async('string')).toContain('General');
    expect(await zip.file('xl/worksheets/sheet8.xml')!.async('string')).toContain('<v>4250</v>');
    expect(await zip.file('xl/worksheets/sheet9.xml')!.async('string')).toContain('<v>741.15</v>');
    expect(await zip.file('xl/workbook.xml')!.async('string')).toContain('Salary Calendar');
  });
});

describe('formatting', () => {
  it('formats money with separators and a real minus sign', () => {
    expect(money(1234.5)).toBe('AED 1,234.50');
    expect(amount(-20)).toBe('−20.00');
    expect(amount(-0.001)).toBe('0.00');
    expect(amount(Number.NaN)).toBe('0.00');
  });

  it('reads typed amounts and rejects junk', () => {
    expect(parseAmountInput('1,250.50')).toBe(1250.5);
    expect(parseAmountInput(' 42 ')).toBe(42);
    expect(parseAmountInput('.5')).toBe(0.5);
    expect(parseAmountInput('١٢٥٠')).toBe(1250);
    expect(parseAmountInput('')).toBeNaN();
    expect(parseAmountInput('12abc')).toBeNaN();
    expect(parseAmountInput('1e5')).toBeNaN();
  });

  it('round-trips date inputs in local time', () => {
    const ms = fromDateInput('2027-02-28');
    expect(toDateInput(ms)).toBe('2027-02-28');
    expect(new Date(ms).getHours()).toBe(9);
    expect(fromDateInput('2027-02-31')).toBeNaN();
    expect(fromDateInput('')).toBeNaN();
  });
});
