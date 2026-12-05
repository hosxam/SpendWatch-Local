import {
  ArrowUpDown,
  CalendarClock,
  ClipboardPaste,
  Gauge,
  MessageSquareWarning,
  PiggyBank,
  Plus,
  ReceiptText,
  Search,
  ShieldAlert,
  Target,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useState } from 'react';
import * as A from '../core/actions';
import { formatDate, formatDayHeading, formatHistoryKey, money, plural } from '../core/format';
import * as L from '../core/logic';
import { Transaction } from '../core/types';
import { store, useStore } from '../store';
import { Empty, Money, NavRow, SectionHead, Stat, categoryIcon } from './kit';
import { go } from './router';
import { EnvelopeCard, GoalCard, TransactionRow } from './shared';
import { useUi } from './sheets';

// ---------- Home ----------

export function HomeScreen() {
  const s = useStore();
  const ui = useUi();
  const { tables, now } = s;
  const income = L.getMonthlyIncome(tables);
  const spent = L.totalSpentThisCycle(tables, now);
  const bills = L.upcomingRecurringThisMonth(tables, now);
  const sinking = L.totalSinkingMonthly(tables);
  const safe = L.safeToSpend(tables, now);
  const projected = L.projectedMonthEndSpend(tables, now);
  const forecastBalance = income > 0 ? income - projected - sinking : 0;
  const tracked = L.getTrackedBalance(tables);
  const insight = L.topBudgetPaceInsight(tables, now);
  const spend = L.cycleSpendByCategory(tables, now);
  const funded = L.sortedBudgets(tables).filter((b) => L.effectiveAmount(b) > 0 || (spend.get(b.name) ?? 0) > 0);
  const goals = [...tables.savings_goals].sort((a, b) => b.id - a.id);
  const recent = L.transactionsNewestFirst(tables).slice(0, 5);
  const committed = spent + bills + sinking;
  const over = income > 0 && committed > income;
  const base = Math.max(income, committed, 1);

  return (
    <>
      {s.isNative && s.nativeInfo && !s.nativeInfo.smsEnabled && (
        <div className="notice warn" role="status">
          <MessageSquareWarning size={20} aria-hidden="true" />
          <div className="grow">
            <strong>Automatic capture is off.</strong> Allow SMS access so bank messages are recorded for you.
            <div style={{ marginTop: 8 }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => s.bridge?.requestSmsPermission()}>
                Allow SMS access
              </button>
            </div>
          </div>
        </div>
      )}
      {!s.adapter.persistent && (
        <div className="notice neg" role="alert">
          <ShieldAlert size={20} aria-hidden="true" />
          <div>
            <strong>Nothing is being saved.</strong> This browser is blocking on-device storage (private browsing does this). Open SpendWatch in a normal tab to keep your data.
          </div>
        </div>
      )}

      <section className="card hero" aria-labelledby="safe-label">
        <div className="spread">
          <span className="hero-label" id="safe-label">
            Safe to spend this month
          </span>
          {over && <span className="badge neg">Over income</span>}
        </div>
        {income > 0 ? (
          <>
            <p className="hero-value">
              <Money value={safe} />
            </p>
            <div className="split" role="img" aria-label={`Of ${money(income)} income: ${money(spent)} spent, ${money(bills)} in bills still due, ${money(sinking)} set aside, ${money(safe)} safe to spend.`}>
              {spent > 0 && <span className="bg-neg" style={{ flex: spent / base }} />}
              {bills > 0 && <span className="bg-warn" style={{ flex: bills / base }} />}
              {sinking > 0 && <span className="bg-info" style={{ flex: sinking / base }} />}
              {safe > 0 && <span className="bg-pos" style={{ flex: safe / base }} />}
            </div>
            <div className="legend">
              <LegendItem tone="neg" label="Spent" value={spent} />
              <LegendItem tone="warn" label="Bills due" value={bills} />
              <LegendItem tone="info" label="Set aside" value={sinking} />
              <LegendItem tone="pos" label="Safe" value={safe} />
            </div>
          </>
        ) : (
          <>
            <p className="hero-value" style={{ fontSize: 'var(--t-screen)' }}>
              Set your income
            </p>
            <p className="hero-note">Add your monthly take-home pay to see how much is safe to spend after bills and set-asides.</p>
          </>
        )}
        <div className="cluster" style={{ marginTop: 'var(--s-4)' }}>
          <button type="button" className="btn btn-primary" onClick={() => ui.open({ kind: 'tx-new' })}>
            <Plus size={18} aria-hidden="true" />
            Add transaction
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => ui.open({ kind: 'income' })}>
            {income > 0 ? 'Edit income' : 'Set income'}
          </button>
        </div>
      </section>

      <section className="grid-2" aria-label="This cycle">
        <Stat label="Spent this cycle" value={money(spent)} caption={`Since ${formatDate(L.getEffectiveBudgetStart(tables, now))}`} />
        <Stat label="Envelope balance" value={money(L.totalEnvelopeAvailable(tables, now))} caption="Allocated minus spent" tone={L.totalEnvelopeAvailable(tables, now) < 0 ? 'neg' : undefined} />
        <Stat label="Monthly income" value={income > 0 ? money(income) : 'Not set'} caption="Take-home pay" />
        <Stat label="Month-end forecast" value={income > 0 ? money(forecastBalance) : '—'} caption="Projected balance left" tone={income > 0 && forecastBalance < 0 ? 'neg' : undefined} />
      </section>

      <div className="card list">
        <NavRow
          icon={Wallet}
          tone="accent"
          title="Account balance"
          sub={tracked ? `${money(tracked.currentAmount)} · ${tracked.bankSource === '' ? 'All AED accounts' : tracked.bankSource}` : 'Not set. Enter your bank balance to track it.'}
          onClick={() => go('balance')}
        />
      </div>

      <button type="button" className={`notice ${insight.onPace ? 'pos' : 'warn'}`} style={{ textAlign: 'start', width: '100%', cursor: 'pointer' }} onClick={() => go('insights')}>
        <Gauge size={20} aria-hidden="true" />
        <span className="grow">
          <strong>{insight.onPace ? 'On pace.' : 'Ahead of pace.'}</strong> {insight.text}
        </span>
      </button>

      <section className="section">
        <SectionHead title="Envelopes" action="See all" onAction={() => go('budgets')} />
        {funded.length === 0 ? (
          <Empty icon={Wallet} title="Fund your first envelope" text="Give categories like groceries and transport a monthly amount to see what is left in each." action="Set up envelopes" onAction={() => go('budgets')} />
        ) : (
          <div className="stack">
            {funded.slice(0, 4).map((b) => (
              <EnvelopeCard key={b.id} budget={b} spent={spend.get(b.name) ?? 0} onClick={() => ui.open({ kind: 'budget', id: b.id })} />
            ))}
          </div>
        )}
      </section>

      <section className="section">
        <SectionHead title="Savings goals" action="See all" onAction={() => go('goals')} />
        {goals.length === 0 ? (
          <Empty icon={Target} title="Save for something" text="Goals are separate from spending budgets. Set a target and track progress towards it." action="Create a goal" onAction={() => ui.open({ kind: 'goal', id: 0 })} />
        ) : (
          <div className="stack">
            {goals.slice(0, 2).map((g) => (
              <GoalCard key={g.id} goal={g} compact />
            ))}
          </div>
        )}
      </section>

      <section className="section">
        <SectionHead title="Recent activity" action="See all" onAction={() => go('activity')} />
        {recent.length === 0 ? (
          <Empty
            icon={ReceiptText}
            title="No activity yet"
            text={s.isNative ? 'Ruya and other supported UAE bank messages appear here automatically.' : 'Add a transaction, or paste a bank message to have it read for you.'}
            action={s.isNative ? undefined : 'Paste a bank message'}
            onAction={() => ui.open({ kind: 'paste' })}
          />
        ) : (
          <div className="card list">
            {recent.map((t) => (
              <TransactionRow key={t.id} t={t} />
            ))}
          </div>
        )}
      </section>
    </>
  );
}

function LegendItem(props: { tone: 'neg' | 'warn' | 'info' | 'pos'; label: string; value: number }) {
  return (
    <div className="legend-item">
      <span className={`dot bg-${props.tone}`} aria-hidden="true" />
      <span className="muted">{props.label}</span>
      <span className="value">{money(props.value).replace('AED ', '')}</span>
    </div>
  );
}

// ---------- Budgets ----------

export function BudgetsScreen() {
  const s = useStore();
  const ui = useUi();
  const { tables, now } = s;
  const [reordering, setReordering] = useState(false);
  const budgets = L.sortedBudgets(tables);
  const spend = L.cycleSpendByCategory(tables, now);
  let allocated = 0;
  let spent = 0;
  let remaining = 0;
  for (const b of budgets) {
    const total = L.effectiveAmount(b);
    if (total <= 0) continue;
    const used = spend.get(b.name) ?? 0;
    allocated += total;
    spent += used;
    remaining += total - used;
  }
  const move = (id: number, offset: number) => store.run((b) => A.moveBudget(b, id, offset));

  return (
    <>
      <header>
        <h1 className="screen-title">Envelopes</h1>
        <p className="screen-intro">Give every dirham a job. Each envelope shows what is left for this cycle.</p>
      </header>

      <section className="grid-2" aria-label="Envelope totals">
        <Stat label="Allocated" value={money(allocated)} caption="This cycle" />
        <Stat label="Left" value={money(remaining)} caption="Across funded envelopes" tone={remaining < 0 ? 'neg' : undefined} />
        <Stat label="Spent" value={money(spent)} caption="From funded envelopes" />
        <Stat label="Set aside" value={money(L.totalSinkingMonthly(tables))} caption="Sinking funds per month" />
      </section>

      <section className="section">
        <div className="section-head">
          <h2 className="section-title">Your envelopes</h2>
          <div className="cluster">
            {budgets.length > 1 && (
              <button type="button" className="btn btn-secondary btn-sm" aria-pressed={reordering} onClick={() => setReordering(!reordering)}>
                <ArrowUpDown size={16} aria-hidden="true" />
                {reordering ? 'Done' : 'Reorder'}
              </button>
            )}
            {!reordering && (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => ui.open({ kind: 'budget', id: 0 })}>
                <Plus size={16} aria-hidden="true" />
                New
              </button>
            )}
          </div>
        </div>
        {budgets.length === 0 ? (
          <Empty icon={Wallet} title="No envelopes yet" text="Start with groceries, eating out and transport, then add sinking funds for bigger future costs." action="New envelope" onAction={() => ui.open({ kind: 'budget', id: 0 })} />
        ) : (
          <div className="stack">
            {budgets.map((b, i) => (
              <EnvelopeCard
                key={b.id}
                budget={b}
                spent={spend.get(b.name) ?? 0}
                onClick={() => ui.open({ kind: 'budget', id: b.id })}
                reorder={reordering ? { up: i > 0 ? () => move(b.id, -1) : null, down: i < budgets.length - 1 ? () => move(b.id, 1) : null } : undefined}
              />
            ))}
          </div>
        )}
      </section>
    </>
  );
}

// ---------- Goals ----------

export function GoalsScreen() {
  const s = useStore();
  const ui = useUi();
  const goals = [...s.tables.savings_goals].sort((a, b) => b.id - a.id);
  const saved = goals.reduce((sum, g) => sum + g.saved_amount, 0);
  const target = goals.reduce((sum, g) => sum + g.target_amount, 0);

  return (
    <>
      <header>
        <h1 className="screen-title">Savings goals</h1>
        <p className="screen-intro">Targets you save towards, kept separate from the envelopes you spend from.</p>
      </header>

      <section className="card hero" aria-label="Total savings tracked">
        <span className="hero-label">Total saved</span>
        <p className="hero-value">
          <Money value={saved} />
        </p>
        <p className="hero-note">
          {goals.length === 0 ? 'No goals yet.' : `Across ${plural(goals.length, 'goal')}, towards ${money(target)}.`}
        </p>
        <div className="cluster" style={{ marginTop: 'var(--s-4)' }}>
          <button type="button" className="btn btn-primary" onClick={() => ui.open({ kind: 'goal', id: 0 })}>
            <Plus size={18} aria-hidden="true" />
            New goal
          </button>
        </div>
      </section>

      {goals.length === 0 ? (
        <Empty icon={PiggyBank} title="No goals yet" text="Start with an emergency fund, a holiday, or a purchase you are planning." />
      ) : (
        <div className="stack">
          {goals.map((g) => (
            <GoalCard key={g.id} goal={g} />
          ))}
        </div>
      )}

      <p className="footnote">Goal amounts are tracked by hand. Adding savings does not move money or change your bank balance.</p>
    </>
  );
}

// ---------- Activity ----------

type Filter = 'all' | 'spend' | 'in' | 'transfer';

function filterOf(t: Transaction): Filter {
  if (L.isSpendingType(t.transaction_type)) return 'spend';
  if (L.isPositiveType(t.transaction_type)) return 'in';
  if (t.transaction_type === 'transfer_sent') return 'transfer';
  return 'all';
}

const PAGE = 60;

export function ActivityScreen() {
  const s = useStore();
  const ui = useUi();
  const { tables, now } = s;
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const all = L.transactionsNewestFirst(tables);
  const counts = { all: all.length, spend: 0, in: 0, transfer: 0 };
  for (const t of all) {
    const f = filterOf(t);
    if (f !== 'all') counts[f] += 1;
  }
  const q = query.trim().toLowerCase();
  const visible = all.filter((t) => (filter === 'all' || filterOf(t) === filter) && (q === '' || t.merchant.toLowerCase().includes(q) || t.category.toLowerCase().includes(q)));
  const shown = visible.slice(0, limit);

  const groups: { day: number; items: Transaction[]; total: number }[] = [];
  for (const t of shown) {
    const day = L.startOfDay(t.timestamp);
    let group = groups[groups.length - 1];
    if (!group || group.day !== day) {
      group = { day, items: [], total: 0 };
      groups.push(group);
    }
    group.items.push(t);
    if (L.isSpendingType(t.transaction_type) && !t.is_ignored && t.currency === 'AED') group.total += t.amount;
  }

  const chips: { id: Filter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'spend', label: 'Spending' },
    { id: 'in', label: 'Income and refunds' },
    { id: 'transfer', label: 'Transfers' },
  ];

  return (
    <>
      <header>
        <h1 className="screen-title">Activity</h1>
        <p className="screen-intro">Every expense, transfer, income and refund in one timeline. Tap one to recategorise it.</p>
      </header>

      <div className="cluster">
        <button type="button" className="btn btn-primary" onClick={() => ui.open({ kind: 'tx-new' })}>
          <Plus size={18} aria-hidden="true" />
          Add
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => ui.open({ kind: 'paste' })}>
          <ClipboardPaste size={18} aria-hidden="true" />
          Paste bank message
        </button>
      </div>

      {all.length > 0 && (
        <div className="stack">
          <div className="input-affix">
            <span className="affix" aria-hidden="true" style={{ display: 'grid' }}>
              <Search size={18} />
            </span>
            <input
              className="input"
              style={{ paddingInlineStart: 42 }}
              type="search"
              placeholder="Search merchant or category"
              aria-label="Search activity"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setLimit(PAGE);
              }}
            />
          </div>
          <div className="filters" role="group" aria-label="Filter activity">
            {chips.map((c) => (
              <button
                key={c.id}
                type="button"
                className="chip"
                aria-pressed={filter === c.id}
                onClick={() => {
                  setFilter(c.id);
                  setLimit(PAGE);
                }}
              >
                {c.label}
                <span className="count">{counts[c.id]}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {all.length === 0 ? (
        <Empty
          icon={ReceiptText}
          title="Nothing here yet"
          text={s.isNative ? 'Bank messages are recorded automatically once SMS access is allowed. You can also add one by hand.' : 'Add a transaction by hand, or paste a bank message to have it read for you.'}
        />
      ) : visible.length === 0 ? (
        <Empty icon={Search} title="No matches" text="Nothing fits this filter and search. Try a different word or filter." />
      ) : (
        <>
          <div className="card list">
            {groups.map((g) => (
              <div key={g.day} role="group" aria-label={formatDayHeading(g.day, now)}>
                <div className="group-head">
                  <span>{formatDayHeading(g.day, now)}</span>
                  {g.total > 0 && <span className="num">{money(g.total)}</span>}
                </div>
                {g.items.map((t) => (
                  <TransactionRow key={t.id} t={t} showDate={false} />
                ))}
              </div>
            ))}
          </div>
          {visible.length > shown.length && (
            <button type="button" className="btn btn-secondary btn-block" onClick={() => setLimit(limit + PAGE)}>
              Show {Math.min(PAGE, visible.length - shown.length)} more
            </button>
          )}
        </>
      )}
    </>
  );
}

// ---------- Insights ----------

export function InsightsScreen() {
  const s = useStore();
  const { tables, now } = s;
  const income = L.getMonthlyIncome(tables);
  const spent = L.totalSpentThisCycle(tables, now);
  const forecast = L.projectedMonthEndSpend(tables, now);
  const dailyAverage = spent / Math.max(1, new Date(now).getDate());
  const insight = L.topBudgetPaceInsight(tables, now);
  const spend = L.cycleSpendByCategory(tables, now);
  const categories = [...spend.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const max = categories.length > 0 ? categories[0][1] : 0;
  const pending = L.sortedCommitments(tables).filter((c) => c.status === 'pending');
  const bills = [...tables.recurring_bills].filter((b) => b.active).sort((a, b) => a.due_day - b.due_day || a.name.localeCompare(b.name));
  const months = L.historicalTotals(tables, false, 5);

  return (
    <>
      <header>
        <h1 className="screen-title">Insights</h1>
        <p className="screen-intro">Signals worked out on this device from your own activity.</p>
      </header>

      <div className={`notice ${insight.onPace ? 'pos' : 'warn'}`}>
        <Gauge size={20} aria-hidden="true" />
        <div>
          <strong>{insight.text}</strong>
          <div style={{ marginTop: 4 }}>
            {income > 0 ? `At this pace, total outflow by month end is about ${money(forecast)}.` : 'Set your monthly income to unlock the month-end forecast.'}
          </div>
        </div>
      </div>

      <section className="grid-2" aria-label="Pace">
        <Stat label="Daily average" value={money(dailyAverage)} caption="Spent per day this month" />
        <Stat label="Projected outflow" value={money(forecast)} caption="Spending plus bills due" />
        <Stat label="Spent today" value={money(L.totalSpentToday(tables, now))} caption="Since midnight" />
        <Stat label="Spent this cycle" value={money(spent)} caption={`Since ${formatDate(L.getEffectiveBudgetStart(tables, now))}`} />
      </section>

      <section className="section">
        <SectionHead title="Where it went" action="Envelopes" onAction={() => go('budgets')} />
        {categories.length === 0 ? (
          <Empty icon={TrendingUp} title="Not enough spending yet" text="Your top categories appear here as transactions come in." />
        ) : (
          <div className="card stack" style={{ gap: 'var(--s-4)' }}>
            {categories.map(([name, value], i) => {
              const Icon = categoryIcon(name);
              return (
                <div key={name}>
                  <div className="spread" style={{ marginBottom: 6 }}>
                    <span className="envelope-name small">
                      <Icon size={16} className="faint" aria-hidden="true" />
                      {name}
                    </span>
                    <span className="num small" style={{ fontWeight: 600 }}>
                      {money(value)}
                    </span>
                  </div>
                  <div className={`bar${i === 0 ? ' neg' : ''}`} role="img" aria-label={`${name}: ${money(value)}`}>
                    <span style={{ width: `${max > 0 ? Math.max(2, (value / max) * 100) : 0}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="section">
        <SectionHead title="Planned payments" action="Manage" onAction={() => go('planned')} />
        {pending.length === 0 ? (
          <p className="small muted">No planned payments. Add one-off costs like insurance or a repair, with an optional reminder.</p>
        ) : (
          <div className="card list">
            {pending.slice(0, 4).map((c) => {
              const overdue = c.due_at < now;
              return (
                <button key={c.id} type="button" className="row tap" onClick={() => go('planned')}>
                  <span className={`tile ${overdue ? 'neg' : 'warn'}`}>
                    <CalendarClock size={20} aria-hidden="true" />
                  </span>
                  <span className="grow">
                    <span className="row-title truncate" style={{ display: 'block' }}>
                      {c.title}
                    </span>
                    <span className={`row-sub${overdue ? ' t-neg' : ''}`} style={{ display: 'block' }}>
                      {overdue ? 'Overdue since' : 'Due'} {formatDate(c.due_at)}
                    </span>
                  </span>
                  <span className="row-end">{money(c.amount)}</span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      <section className="section">
        <SectionHead title="Recurring bills" action="Manage" onAction={() => go('bills')} />
        {bills.length === 0 ? (
          <p className="small muted">No recurring bills. Add rent, subscriptions and phone plans so their money is held back from safe-to-spend.</p>
        ) : (
          <div className="card list">
            {bills.slice(0, 5).map((b) => (
              <button key={b.id} type="button" className="row tap" onClick={() => go('bills')}>
                <span className="tile">
                  <ReceiptText size={20} aria-hidden="true" />
                </span>
                <span className="grow">
                  <span className="row-title truncate" style={{ display: 'block' }}>
                    {b.name}
                  </span>
                  <span className="row-sub" style={{ display: 'block' }}>
                    Day {b.due_day} · {b.category}
                  </span>
                </span>
                <span className="row-end">{money(b.amount, b.currency)}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="section">
        <SectionHead title="Past months" action="Full history" onAction={() => go('history')} />
        {months.length === 0 ? (
          <p className="small muted">No spending recorded yet.</p>
        ) : (
          <div className="card list">
            {months.map((m) => (
              <div key={m.key} className="row">
                <span className="grow">
                  <span className="row-title" style={{ display: 'block' }}>
                    {formatHistoryKey(m.key)}
                  </span>
                  <span className="row-sub" style={{ display: 'block' }}>
                    {plural(m.count, 'payment')}
                  </span>
                </span>
                <span className="row-end">{money(m.total)}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
