import {
  BellRing,
  BrainCircuit,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  ClipboardPaste,
  Download,
  FileSpreadsheet,
  FlaskConical,
  History,
  Landmark,
  MessageSquareText,
  Palette,
  PiggyBank,
  Plus,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
  Wallet,
  WalletCards,
} from 'lucide-react';
import { useState } from 'react';
import * as A from '../core/actions';
import { formatDate, formatHistoryKey, money, plural } from '../core/format';
import * as L from '../core/logic';
import { parseNotification } from '../core/parser';
import { store, useStore } from '../store';
import { BackupError, backupFileName, buildBackup, parseBackup } from '../storage/backup';
import { LocalAdapter } from '../storage/local';
import { downloadFile, pickTextFile } from './files';
import { Empty, Money, NavRow, SectionHead, Stat } from './kit';
import { go } from './router';
import { useUi } from './sheets';
import { SKINS, applySkin, readSkin } from './skins';

export const APP_VERSION = '5.0';

// ---------- Settings ----------

export function SettingsPage() {
  const s = useStore();
  const ui = useUi();
  const { tables } = s;
  const income = L.getMonthlyIncome(tables);
  const info = s.nativeInfo;
  const learned = tables.merchant_category_rules.length;

  const exportExcel = async () => {
    if (s.bridge) return s.bridge.exportExcel();
    try {
      const { buildWorkbook } = await import('../storage/xlsx');
      const bytes = await buildWorkbook(store.tables, Date.now());
      downloadFile('SpendWatch-full-history.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', bytes);
      store.toast('Excel file saved to your downloads.', 'pos');
    } catch {
      store.toast('The Excel file could not be created. Try again.', 'neg');
    }
  };

  const exportBackup = () => {
    if (s.bridge) return s.bridge.exportBackup();
    const now = Date.now();
    downloadFile(backupFileName(now), 'application/json', buildBackup(store.tables, now));
    store.toast('Backup saved to your downloads. Keep it private: it is not encrypted.', 'pos');
  };

  const restoreBackup = () => {
    ui.open({
      kind: 'confirm',
      title: 'Restore a backup?',
      message: 'Everything currently in SpendWatch on this device is replaced by the backup: transactions, envelopes, goals, bills and learned merchants. Export a backup of the current data first if you might want it back.',
      confirmLabel: 'Choose backup file',
      onConfirm: () => {
        if (s.bridge) return s.bridge.importBackup();
        void (async () => {
          const text = await pickTextFile('.json,application/json');
          if (text === null) return;
          try {
            const restored = parseBackup(text);
            if (store.adapter instanceof LocalAdapter) await store.adapter.saveSafetyCopy(store.snapshot);
            store.run((b) => A.replaceAll(b, restored));
            store.toast(`Backup restored: ${plural(restored.transactions.length, 'transaction')}.`, 'pos');
          } catch (e) {
            store.toast(e instanceof BackupError || e instanceof A.UserError ? e.message : 'That file could not be restored. Nothing was changed.', 'neg');
          }
        })();
      },
    });
  };

  const runSample = () => {
    const parsed = parseNotification('Ruya', 'Your Ruya card ending 4091 was used for AED 142.50 at CARREFOUR DEIRA.', 'ae.ruya.digital');
    if (!parsed) return;
    const id = store.run((b, now) => A.insertTransaction(b, { ...parsed, timestamp: now }));
    store.toast(id > 0 ? 'Sample Ruya purchase added: AED 142.50 at Carrefour Deira.' : 'The sample was already added in the last ten minutes.', id > 0 ? 'pos' : 'neutral');
  };

  return (
    <>
      <div className="notice pos">
        <ShieldCheck size={20} aria-hidden="true" />
        <div>
          <strong>Your data stays on this device.</strong> {s.isNative ? 'It lives in the app’s private database on this phone.' : 'It lives in this browser’s on-device storage.'} There is no account, no server and no analytics, and the app is locked so it cannot contact any outside server.
        </div>
      </div>

      <section className="section">
        <SectionHead title="Appearance" />
        <div className="card list">
          <NavRow icon={Palette} tone="accent" title="Skin" sub={SKINS.find((k) => k.id === readSkin())?.name ?? 'Auto'} onClick={() => go('appearance')} />
        </div>
      </section>

      <section className="section">
        <SectionHead title="Money" />
        <div className="card list">
          <NavRow icon={Wallet} title="Monthly income" sub={income > 0 ? money(income) : 'Not set'} onClick={() => ui.open({ kind: 'income' })} />
          <NavRow icon={Landmark} title="Account balance and salary dates" sub="Correct the tracked balance, plan each month's payday" onClick={() => go('balance')} />
          <NavRow icon={WalletCards} title="Envelopes" sub="Amounts, rollover and sinking funds" onClick={() => go('budgets')} />
          <NavRow icon={ReceiptText} title="Recurring bills" sub={`${plural(tables.recurring_bills.length, 'bill')} set up`} onClick={() => go('bills')} />
          <NavRow icon={CalendarClock} title="Planned payments" sub="One-off costs with a date and reminder" onClick={() => go('planned')} />
          <NavRow icon={History} title="Spending history" sub="Month by month and day by day" onClick={() => go('history')} />
        </div>
      </section>

      <section className="section">
        <SectionHead title="Budget cycle" />
        <div className="card list">
          <NavRow icon={CalendarRange} title="Cycle starts" sub={`Day ${L.getCycleStartDay(tables)} of each month`} onClick={() => ui.open({ kind: 'cycle-day' })} />
          <NavRow
            icon={RotateCcw}
            title="Reset envelopes now"
            sub="Archive this cycle and start fresh. Transactions stay."
            onClick={() =>
              ui.open({
                kind: 'confirm',
                title: 'Archive and reset envelopes?',
                message: 'This cycle’s spending and remaining balances are saved to history, carried-over amounts are cleared, and a fresh cycle starts now. Transactions and savings goals are not touched.',
                confirmLabel: 'Archive and reset',
                onConfirm: () => {
                  store.run((b, now) => A.softResetEnvelopes(b, now));
                  store.toast('Envelopes archived. A fresh cycle starts now.', 'pos');
                },
              })
            }
          />
          <NavRow
            icon={PiggyBank}
            title="Reset savings goals"
            sub="Archive progress and set saved amounts back to zero"
            onClick={() =>
              ui.open({
                kind: 'confirm',
                title: 'Archive and reset savings goals?',
                message: 'Your goals and targets stay, current progress is saved to history, and every saved amount goes back to zero. Envelopes and transactions are not touched.',
                confirmLabel: 'Archive and reset',
                onConfirm: () => {
                  store.run((b, now) => A.softResetGoals(b, now));
                  store.toast('Savings progress archived and reset.', 'pos');
                },
              })
            }
          />
        </div>
      </section>

      <section className="section">
        <SectionHead title="Capture" />
        <div className="card list">
          {s.isNative && info && (
            <>
              <NavRow
                icon={MessageSquareText}
                tone={info.smsEnabled ? 'pos' : 'neg'}
                title="Bank SMS access"
                sub={info.smsEnabled ? 'On. Only text messages are read, never chat apps.' : 'Off. Allow it to record bank messages automatically.'}
                onClick={() => (info.smsEnabled ? store.toast('Bank SMS access is on.') : s.bridge?.requestSmsPermission())}
              />
              <NavRow
                icon={BellRing}
                tone={info.notificationsEnabled ? 'pos' : 'warn'}
                title="Notifications"
                sub={info.notificationsEnabled ? 'On. Confirmations and reminders are shown.' : 'Off. Allow them to get confirmations and reminders.'}
                onClick={() => (info.notificationsEnabled ? store.toast('Notifications are on.') : s.bridge?.requestNotificationPermission())}
              />
            </>
          )}
          <NavRow icon={ClipboardPaste} title="Paste a bank message" sub="Have a copied SMS read into a transaction" onClick={() => ui.open({ kind: 'paste' })} />
          <NavRow icon={Plus} title="Add a transaction by hand" sub="Expense, income, transfer or refund" onClick={() => ui.open({ kind: 'tx-new' })} />
          <NavRow icon={FlaskConical} title="Test the Ruya reader" sub="Adds one sample purchase you can delete" onClick={runSample} />
        </div>
      </section>

      <section className="section">
        <SectionHead title="Learning" />
        <div className="card list">
          <NavRow
            icon={BrainCircuit}
            title="Remembered merchants"
            sub={learned === 0 ? 'None yet. Recategorise a transaction to teach one.' : `${plural(learned, 'merchant')} with a category you chose`}
            onClick={() =>
              learned === 0
                ? store.toast('Nothing to forget yet.')
                : ui.open({
                    kind: 'confirm',
                    title: 'Forget remembered merchants?',
                    message: `This clears ${plural(learned, 'category rule')} you taught. Existing transactions keep their categories; new ones go back to the built-in guesses.`,
                    confirmLabel: 'Forget all',
                    danger: true,
                    onConfirm: () => {
                      store.run((b) => A.forgetLearnedMerchants(b));
                      store.toast('Remembered merchants cleared.');
                    },
                  })
            }
          />
        </div>
      </section>

      <section className="section">
        <SectionHead title="Your data" />
        <div className="card list">
          <NavRow icon={FileSpreadsheet} title="Export to Excel" sub="All records, monthly history, envelopes, goals and archives" onClick={() => void exportExcel()} />
          {s.isNative && info && (
            <NavRow
              icon={RefreshCw}
              tone={info.liveExcel === 'error' ? 'neg' : info.liveExcel === 'on' ? 'pos' : undefined}
              title="Live Excel file"
              sub={info.liveExcel === 'on' ? 'On. The workbook updates with each new payment.' : info.liveExcel === 'error' ? 'The last update failed. Choose another file.' : 'Keep one workbook updated automatically'}
              onClick={() =>
                info.liveExcel === 'off'
                  ? s.bridge?.chooseLiveExcel()
                  : ui.open({
                      kind: 'confirm',
                      title: 'Live Excel file',
                      message: 'Your chosen workbook is rewritten whenever SpendWatch records a payment. Stop to keep the file as it is now. You can pick a new file afterwards.',
                      confirmLabel: 'Stop updating',
                      onConfirm: () => {
                        s.bridge?.stopLiveExcel();
                        store.refreshNativeInfo();
                      },
                    })
              }
            />
          )}
          <NavRow icon={Download} title="Export full backup" sub={s.isNative ? 'Save everything to a ZIP file you choose' : 'Save everything to a file in your downloads'} onClick={exportBackup} />
          <NavRow icon={Upload} title="Restore a backup" sub="Replace the data on this device from a backup file" onClick={restoreBackup} />
          <NavRow
            icon={Trash2}
            tone="neg"
            title="Clear transaction history"
            sub="Envelopes, bills, goals and settings stay"
            onClick={() =>
              tables.transactions.length === 0
                ? store.toast('There are no transactions to clear.')
                : ui.open({
                    kind: 'confirm',
                    title: 'Clear all transactions?',
                    message: `${plural(tables.transactions.length, 'transaction')} will be permanently removed from this device. Envelopes, bills, goals and settings stay. Export a backup first if you might need them.`,
                    confirmLabel: 'Clear transactions',
                    danger: true,
                    onConfirm: () => {
                      store.run((b) => A.clearTransactions(b));
                      store.toast('Transaction history cleared.');
                    },
                  })
            }
          />
        </div>
      </section>

      <p className="footnote">
        SpendWatch {APP_VERSION}
        {info?.versionName ? ` · app ${info.versionName}` : ''} · UAE-first · {s.isNative ? 'automatic SMS capture' : 'browser edition'} · works offline
      </p>
    </>
  );
}

// ---------- Appearance ----------

export function AppearancePage() {
  const [skin, setSkin] = useState(readSkin());
  return (
    <>
      <p className="screen-intro" style={{ marginTop: 0 }}>
        Pick a skin. Auto follows your phone's light or dark setting.
      </p>
      <div className="skins" role="group" aria-label="Skin">
        {SKINS.map((k) => (
          <button
            key={k.id}
            type="button"
            className="skin"
            aria-pressed={skin === k.id}
            onClick={() => {
              applySkin(k.id);
              setSkin(k.id);
            }}
          >
            <span
              className="skin-swatch"
              style={{
                background: k.id === 'auto' ? `linear-gradient(115deg, ${k.swatch[0]} 0 50%, ${k.swatch[1]} 50% 100%)` : `linear-gradient(150deg, ${k.swatch[0]}, ${k.swatch[1]})`,
                ['--sw-accent' as string]: k.swatch[2],
                ['--sw-glass' as string]: k.swatch[3],
                ['--sw-edge' as string]: k.swatch[4],
              }}
            >
              <i />
            </span>
            {k.name}
          </button>
        ))}
      </div>

      <section className="section">
        <SectionHead title="Preview" />
        <div className="card hero">
          <span className="hero-label">Safe to spend this month</span>
          <p className="hero-value">
            <Money value={1842.5} />
          </p>
          <div className="split" aria-hidden="true">
            <span className="bg-neg" style={{ flex: 0.38 }} />
            <span className="bg-warn" style={{ flex: 0.2 }} />
            <span className="bg-info" style={{ flex: 0.08 }} />
            <span className="bg-pos" style={{ flex: 0.34 }} />
          </div>
          <div className="cluster" style={{ marginTop: 'var(--s-4)' }}>
            <span className="btn btn-primary btn-sm">Primary</span>
            <span className="btn btn-secondary btn-sm">Secondary</span>
            <span className="badge pos">On track</span>
            <span className="badge warn">Low</span>
            <span className="badge neg">Over</span>
          </div>
        </div>
      </section>
    </>
  );
}

// ---------- Recurring bills ----------

export function BillsPage() {
  const s = useStore();
  const ui = useUi();
  const { tables, now } = s;
  const bills = [...tables.recurring_bills].sort((a, b) => a.due_day - b.due_day || a.name.localeCompare(b.name));
  const active = bills.filter((b) => b.active).length;
  const today = new Date(now).getDate();

  return (
    <>
      <p className="screen-intro" style={{ marginTop: 0 }}>
        Rent, subscriptions and phone plans. Bills still due this month are held back from safe-to-spend.
      </p>
      <section className="grid-2" aria-label="Bill totals">
        <Stat label="Still due this month" value={money(L.upcomingRecurringThisMonth(tables, now))} />
        <Stat label="Active bills" value={String(active)} />
      </section>
      <button type="button" className="btn btn-primary" style={{ alignSelf: 'flex-start' }} onClick={() => ui.open({ kind: 'bill', id: 0 })}>
        <Plus size={18} aria-hidden="true" />
        Add recurring bill
      </button>
      {bills.length === 0 ? (
        <Empty icon={ReceiptText} title="Nothing scheduled yet" text="Add your regular commitments so their money is not counted as free to spend." />
      ) : (
        <div className="card list">
          {bills.map((b) => {
            const days = b.due_day - today;
            const dueText = !b.active ? 'Paused' : days === 0 ? 'Due today' : days > 0 ? `Due in ${plural(days, 'day')}` : `Next month, day ${b.due_day}`;
            const soon = b.active && days >= 0 && days <= 3;
            return (
              <button key={b.id} type="button" className="row tap" style={b.active ? undefined : { opacity: 0.6 }} onClick={() => ui.open({ kind: 'bill', id: b.id })} aria-label={`${b.name}, ${money(b.amount, b.currency)}, ${dueText}, edit`}>
                <span className={`tile${soon ? ' warn' : ''}`}>
                  <ReceiptText size={20} aria-hidden="true" />
                </span>
                <span className="grow">
                  <span className="row-title truncate" style={{ display: 'block' }}>
                    {b.name}
                  </span>
                  <span className={`row-sub${soon ? ' t-warn' : ''}`} style={{ display: 'block' }}>
                    {dueText} · {b.category}
                  </span>
                </span>
                <span className="row-end">{money(b.amount, b.currency)}</span>
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}

// ---------- Planned payments ----------

export function PlannedPage() {
  const s = useStore();
  const ui = useUi();
  const { tables, now } = s;
  const all = L.sortedCommitments(tables);
  const pending = all.filter((c) => c.status === 'pending');
  const setStatus = (id: number, status: 'paid' | 'pending') => store.run((b) => A.setCommitmentStatus(b, id, status));

  return (
    <>
      <p className="screen-intro" style={{ marginTop: 0 }}>
        One-off costs with a date and an optional reminder. They are not counted as paid until you mark them.
      </p>
      <section className="grid-2" aria-label="Planned totals">
        <Stat label="Still to pay" value={money(L.upcomingCommitmentsTotal(tables))} />
        <Stat label="Unpaid" value={String(pending.length)} />
      </section>
      <button type="button" className="btn btn-primary" style={{ alignSelf: 'flex-start' }} onClick={() => ui.open({ kind: 'commitment', id: 0 })}>
        <Plus size={18} aria-hidden="true" />
        Add planned payment
      </button>
      {all.length === 0 ? (
        <Empty icon={CalendarClock} title="No planned payments" text="Add costs you can see coming, like car insurance or a repair." />
      ) : (
        <div className="stack">
          {all.map((c) => {
            const isPending = c.status === 'pending';
            const overdue = isPending && c.due_at < now;
            return (
              <div key={c.id} className="card">
                <div className="spread" style={{ alignItems: 'flex-start' }}>
                  <div className="grow">
                    <div className="row-title">{c.title}</div>
                    <div className={`row-sub${overdue ? ' t-neg' : ''}`}>
                      {overdue ? 'Overdue since' : 'Due'} {formatDate(c.due_at)}
                    </div>
                    <div className="row-sub">Reminder: {L.reminderLabel(c.remind_days).toLowerCase()}</div>
                  </div>
                  <div style={{ textAlign: 'end' }}>
                    <div className="num" style={{ fontWeight: 600, fontSize: 'var(--t-lead)' }}>
                      {money(c.amount)}
                    </div>
                    <span className={`badge ${isPending ? (overdue ? 'neg' : 'warn') : 'pos'}`} style={{ marginTop: 4 }}>
                      {isPending ? (overdue ? 'Overdue' : 'Unpaid') : c.status === 'paid' ? 'Paid' : 'Cancelled'}
                    </span>
                  </div>
                </div>
                <div className="card-actions">
                  {isPending ? (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setStatus(c.id, 'paid')}>
                      Mark paid
                    </button>
                  ) : (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setStatus(c.id, 'pending')}>
                      Reopen
                    </button>
                  )}
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => ui.open({ kind: 'commitment', id: c.id })}>
                    Edit
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

// ---------- Balance and salary ----------

export function BalancePage() {
  const s = useStore();
  const ui = useUi();
  const { tables } = s;
  const balance = L.getTrackedBalance(tables);
  const plans = L.sortedSalaryPlans(tables);

  return (
    <>
      <section className="card hero" aria-label="Tracked bank balance">
        <span className="hero-label">Tracked bank balance</span>
        <p className="hero-value">{balance ? <Money value={balance.currentAmount} /> : 'Not set'}</p>
        <p className="hero-note">
          {balance
            ? `${balance.bankSource === '' ? 'All AED accounts combined' : balance.bankSource} · last corrected ${formatDate(balance.recordedAt)} · ${plural(tables.balance_snapshots.length, 'correction')} saved`
            : 'Enter what your account holds now. New transactions will move it from there.'}
        </p>
        <div className="cluster" style={{ marginTop: 'var(--s-4)' }}>
          <button type="button" className="btn btn-primary" onClick={() => ui.open({ kind: 'balance' })}>
            {balance ? 'Correct balance' : 'Set current balance'}
          </button>
        </div>
      </section>
      <p className="small muted">A correction anchors the balance at that moment. Only AED transactions recorded afterwards for the chosen account change it. This is an estimate, not a live bank connection.</p>

      <section className="section">
        <div className="section-head">
          <h2 className="section-title">Salary calendar</h2>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => ui.open({ kind: 'salary', monthKey: null })}>
            <Plus size={16} aria-hidden="true" />
            Plan a month
          </button>
        </div>
        {plans.length === 0 ? (
          <Empty icon={CalendarDays} title="No salary dates yet" text="Payday can move each month. Add the expected date and amount for each one." />
        ) : (
          <div className="stack">
            {plans.map((p) => {
              const received = p.status === 'received';
              return (
                <div key={p.month_key} className="card">
                  <div className="spread" style={{ alignItems: 'flex-start' }}>
                    <div className="grow">
                      <div className="row-title">{formatHistoryKey(p.month_key)}</div>
                      <div className="row-sub">Expected {formatDate(p.expected_date)}</div>
                    </div>
                    <div style={{ textAlign: 'end' }}>
                      <div className="num" style={{ fontWeight: 600, fontSize: 'var(--t-lead)' }}>
                        {money(p.amount)}
                      </div>
                      <span className={`badge ${received ? 'pos' : 'warn'}`} style={{ marginTop: 4 }}>
                        {received ? 'Received' : 'Expected'}
                      </span>
                    </div>
                  </div>
                  <div className="card-actions">
                    {!received && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          ui.open({
                            kind: 'confirm',
                            title: 'Salary received?',
                            message: 'This marks the calendar entry as received. It does not add money. If the bank message was captured, your balance has already moved; otherwise add one income transaction by hand.',
                            confirmLabel: 'Mark received',
                            onConfirm: () => store.run((b, now) => A.markSalaryReceived(b, p.month_key, now)),
                          })
                        }
                      >
                        Mark received
                      </button>
                    )}
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => ui.open({ kind: 'salary', monthKey: p.month_key })}>
                      Edit
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
      <p className="small muted">An expected salary never adds money by itself. Only a recorded income transaction increases the tracked balance, so do not record the same deposit twice.</p>
    </>
  );
}

// ---------- History ----------

export function HistoryPage() {
  const s = useStore();
  const { tables } = s;
  const [maxMonths, setMaxMonths] = useState(18);
  const [maxDays, setMaxDays] = useState(45);
  const months = L.historicalTotals(tables, false, maxMonths);
  const days = L.historicalTotals(tables, true, maxDays);
  const monthCount = L.historyRowCount(tables, false);
  const dayCount = L.historyRowCount(tables, true);

  const list = (rows: L.HistoryRow[]) => (
    <div className="card list">
      {rows.map((r) => (
        <div key={r.key} className="row">
          <span className="grow">
            <span className="row-title" style={{ display: 'block' }}>
              {formatHistoryKey(r.key)}
            </span>
            <span className="row-sub" style={{ display: 'block' }}>
              {plural(r.count, 'payment')}
            </span>
          </span>
          <span className="row-end">{money(r.total)}</span>
        </div>
      ))}
    </div>
  );

  return (
    <>
      <p className="screen-intro" style={{ marginTop: 0 }}>
        AED spending by calendar month and day. Every transaction also stays in Activity and in the Excel export.
      </p>
      <section className="section">
        <SectionHead title="Month by month" />
        {months.length === 0 ? <p className="small muted">No recorded payments.</p> : list(months)}
        {monthCount > months.length && (
          <button type="button" className="btn btn-secondary btn-block" onClick={() => setMaxMonths(maxMonths + 18)}>
            Show older months
          </button>
        )}
      </section>
      <section className="section">
        <SectionHead title="Day by day" />
        {days.length === 0 ? <p className="small muted">No recorded payments.</p> : list(days)}
        {dayCount > days.length && (
          <button type="button" className="btn btn-secondary btn-block" onClick={() => setMaxDays(maxDays + 45)}>
            Show older days
          </button>
        )}
      </section>
    </>
  );
}
