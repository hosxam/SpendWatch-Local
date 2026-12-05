import { ArrowDown, ArrowUp, ChevronRight } from 'lucide-react';
import { amount, formatDateTime, money } from '../core/format';
import * as L from '../core/logic';
import { Budget, SavingsGoal, Transaction } from '../core/types';
import { Ring, Tone, categoryIcon } from './kit';
import { useUi } from './sheets';

export function percentOf(part: number, total: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.round(Math.max(0, Math.min(1, part / total)) * 100);
}

export function LogoMark(props: { className?: string; title?: string }) {
  return (
    <svg className={props.className} viewBox="0 0 64 64" role={props.title ? 'img' : undefined} aria-hidden={props.title ? undefined : true} aria-label={props.title}>
      <defs>
        <linearGradient id="sw-mark" x1="8" y1="4" x2="56" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#3ED3EE" />
          <stop offset="1" stopColor="#6C5CF0" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#sw-mark)" />
      <circle cx="32" cy="32" r="16" fill="none" stroke="#fff" strokeOpacity="0.3" strokeWidth="6" />
      <path d="M32 16a16 16 0 1 1-16 16" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" />
      <circle cx="32" cy="32" r="4.5" fill="#fff" />
    </svg>
  );
}

export function envelopeTone(remaining: number, total: number): Tone {
  if (remaining < 0) return 'neg';
  if (total > 0 && remaining / total <= 0.2) return 'warn';
  return 'pos';
}

export function EnvelopeCard(props: {
  budget: Budget;
  spent: number;
  onClick: () => void;
  reorder?: { up: (() => void) | null; down: (() => void) | null };
}) {
  const b = props.budget;
  const total = L.effectiveAmount(b);
  const remaining = total - props.spent;
  const tone = envelopeTone(remaining, total);
  const usedMode = !!b.progress_mode;
  const Icon = categoryIcon(b.name);
  const usedPercent = percentOf(props.spent, total);
  const ringPercent = usedMode ? usedPercent : percentOf(Math.max(0, remaining), total);
  const funded = total > 0;

  const body = (
    <div className="envelope">
      {funded ? (
        <Ring
          fraction={ringPercent / 100}
          percent={ringPercent}
          label={usedMode ? 'used' : 'left'}
          tone={tone}
          description={`${b.name}: ${ringPercent} percent ${usedMode ? 'spent' : 'remaining'}`}
        />
      ) : (
        <span className="tile" style={{ width: 92, height: 92, borderRadius: '50%' }}>
          <Icon size={28} aria-hidden="true" />
        </span>
      )}
      <div className="grow">
        <div className="envelope-name">
          {funded && <Icon size={18} className="faint" aria-hidden="true" />}
          <span className="truncate">{b.name}</span>
        </div>
        {funded ? (
          <>
            <div className="envelope-line">
              {amount(props.spent)} of {money(total)}
            </div>
            <div className={`envelope-state t-${tone}`}>{remaining < 0 ? `${money(-remaining)} over` : `${money(remaining)} left`}</div>
          </>
        ) : (
          <div className="envelope-line">{props.spent > 0 ? `${money(props.spent)} spent, no monthly amount set` : 'No monthly amount set'}</div>
        )}
        {(!!b.is_sinking || !!b.rollover_enabled) && (
          <div className="cluster" style={{ marginTop: 6 }}>
            {b.is_sinking ? <span className="badge info">Sinking fund</span> : <span className="badge accent">Rolls over</span>}
            {b.carry_amount > 0 && <span className="badge">{money(b.carry_amount)} carried</span>}
          </div>
        )}
      </div>
      {!props.reorder && <ChevronRight size={18} className="row-chevron" aria-hidden="true" />}
    </div>
  );

  if (props.reorder) {
    return (
      <div className="card">
        <div className="spread">
          <div className="envelope-name grow">
            <Icon size={18} className="faint" aria-hidden="true" />
            <span className="truncate">{b.name}</span>
          </div>
          <div className="cluster">
            <button type="button" className="btn btn-secondary btn-sm" disabled={!props.reorder.up} onClick={props.reorder.up ?? undefined} aria-label={`Move ${b.name} up`}>
              <ArrowUp size={16} aria-hidden="true" />
            </button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={!props.reorder.down} onClick={props.reorder.down ?? undefined} aria-label={`Move ${b.name} down`}>
              <ArrowDown size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <button type="button" className="card" onClick={props.onClick} aria-label={`${b.name}, edit envelope`}>
      {body}
    </button>
  );
}

export function GoalCard(props: { goal: SavingsGoal; compact?: boolean }) {
  const ui = useUi();
  const g = props.goal;
  const reached = g.saved_amount >= g.target_amount;
  const remaining = Math.max(0, g.target_amount - g.saved_amount);
  const percent = percentOf(g.saved_amount, g.target_amount);
  return (
    <div className="card">
      <div className="envelope">
        <Ring fraction={percent / 100} percent={percent} label="saved" tone={reached ? 'pos' : 'info'} description={`${g.name}: ${percent} percent of savings goal reached`} />
        <div className="grow">
          <div className="envelope-name">
            <span className="truncate">{g.name}</span>
          </div>
          <div className="envelope-line">
            {amount(g.saved_amount)} of {money(g.target_amount)}
          </div>
          <div className={`envelope-state ${reached ? 't-pos' : 'muted'}`}>{reached ? 'Goal reached' : `${money(remaining)} to go`}</div>
        </div>
      </div>
      <div className="card-actions">
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => ui.open({ kind: 'goal-move', id: g.id, withdraw: false })}>
          Add savings
        </button>
        <button type="button" className="btn btn-secondary btn-sm" disabled={g.saved_amount <= 0} onClick={() => ui.open({ kind: 'goal-move', id: g.id, withdraw: true })}>
          Take out
        </button>
        {!props.compact && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => ui.open({ kind: 'goal', id: g.id })}>
            Edit
          </button>
        )}
      </div>
    </div>
  );
}

export function TransactionRow(props: { t: Transaction; showDate?: boolean }) {
  const ui = useUi();
  const t = props.t;
  const spend = L.isSpendingType(t.transaction_type);
  const positive = L.isPositiveType(t.transaction_type);
  const Icon = categoryIcon(t.category);
  const sign = spend ? '−' : positive ? '+' : '';
  const time = props.showDate === false ? new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(t.timestamp)) : formatDateTime(t.timestamp);
  return (
    <button
      type="button"
      className={`row tap${t.is_ignored ? ' is-ignored' : ''}`}
      onClick={() => ui.open({ kind: 'tx-edit', id: t.id })}
      aria-label={`${t.merchant}, ${sign}${money(t.amount, t.currency)}, ${t.category}, edit`}
    >
      <span className={`tile${positive ? ' pos' : ''}`}>
        <Icon size={20} aria-hidden="true" />
      </span>
      <span className="grow">
        <span className="row-title truncate" style={{ display: 'block' }}>
          {t.merchant}
        </span>
        <span className="row-sub truncate" style={{ display: 'block' }}>
          {t.category} · {time}
          {t.is_ignored ? ' · left out' : ''}
        </span>
      </span>
      <span className={`row-end${positive && !t.is_ignored ? ' t-pos' : ''}`}>
        {sign}
        {amount(t.amount)}
        {t.currency !== 'AED' && <span className="micro faint"> {t.currency}</span>}
      </span>
    </button>
  );
}
