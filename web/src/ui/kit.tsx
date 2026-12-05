import {
  ArrowDownLeft,
  ArrowLeftRight,
  Banknote,
  Car,
  ChevronRight,
  Clapperboard,
  Dumbbell,
  HeartPulse,
  Landmark,
  LucideIcon,
  PiggyBank,
  ReceiptText,
  RotateCcw,
  ShoppingBag,
  ShoppingBasket,
  Tag,
  Utensils,
  Wifi,
  X,
} from 'lucide-react';
import { ReactNode, useEffect, useId, useRef, useState } from 'react';
import { amount as formatAmount } from '../core/format';

// ---------- Sheets (bottom dialogs) with Back-button support ----------

const sheetStack: (() => void)[] = [];

function overlayState(): boolean {
  return !!(window.history.state && (window.history.state as { overlay?: boolean }).overlay);
}

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    if (overlayState() || sheetStack.length === 0) return;
    const top = sheetStack.pop()!;
    top();
    if (sheetStack.length > 0) window.history.pushState({ overlay: true }, '');
  });
}

function registerSheet(close: () => void): void {
  sheetStack.push(close);
  if (!overlayState()) window.history.pushState({ overlay: true }, '');
}

function unregisterSheet(close: () => void): void {
  const index = sheetStack.indexOf(close);
  if (index < 0) return;
  sheetStack.splice(index, 1);
  if (sheetStack.length === 0) {
    window.setTimeout(() => {
      if (sheetStack.length === 0 && overlayState()) window.history.back();
    }, 0);
  }
}

export function Sheet(props: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  /** Wraps body and footer in a form; Enter submits. */
  onSubmit?: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef(props.onClose);
  closeRef.current = props.onClose;
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    const close = () => closeRef.current();
    registerSheet(close);
    return () => {
      unregisterSheet(close);
      if (dialog.open) dialog.close();
    };
  }, []);

  const body = (
    <>
      <div className="sheet-body">{props.children}</div>
      {props.footer && <div className="sheet-foot">{props.footer}</div>}
    </>
  );

  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        props.onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) props.onClose();
      }}
    >
      <div className="sheet-head">
        <h2 className="sheet-title" id={titleId}>
          {props.title}
        </h2>
        <button type="button" className="icon-btn" aria-label="Close" onClick={props.onClose}>
          <X size={22} />
        </button>
      </div>
      {props.onSubmit ? (
        <form
          noValidate
          style={{ display: 'contents' }}
          onSubmit={(e) => {
            e.preventDefault();
            props.onSubmit!();
          }}
        >
          {body}
        </form>
      ) : (
        body
      )}
    </dialog>
  );
}

export function Confirm(props: {
  title: string;
  message: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet
      title={props.title}
      onClose={props.onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={props.onClose}>
            Cancel
          </button>
          <button type="button" className={`btn ${props.danger ? 'btn-danger' : 'btn-primary'}`} style={{ flex: 1 }} onClick={props.onConfirm}>
            {props.confirmLabel}
          </button>
        </>
      }
    >
      <p className="sheet-lead">{props.message}</p>
    </Sheet>
  );
}

// ---------- Form controls ----------

export function Field(props: { label: string; hint?: ReactNode; error?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {props.label}
      </label>
      {props.children(id)}
      {props.error ? (
        <span className="field-error" role="alert">
          {props.error}
        </span>
      ) : (
        props.hint && <span className="field-hint">{props.hint}</span>
      )}
    </div>
  );
}

export function TextField(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  hint?: ReactNode;
  error?: string;
  autoFocus?: boolean;
  maxLength?: number;
}) {
  return (
    <Field label={props.label} hint={props.hint} error={props.error}>
      {(id) => (
        <input
          id={id}
          className="input"
          type="text"
          value={props.value}
          placeholder={props.placeholder}
          maxLength={props.maxLength ?? 80}
          autoFocus={props.autoFocus}
          autoComplete="off"
          aria-invalid={props.error ? true : undefined}
          onChange={(e) => props.onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

export function AmountField(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: ReactNode;
  error?: string;
  autoFocus?: boolean;
  allowNegative?: boolean;
}) {
  return (
    <Field label={props.label} hint={props.hint} error={props.error}>
      {(id) => (
        <div className="input-affix">
          <span className="affix" aria-hidden="true">
            AED
          </span>
          <input
            id={id}
            className="input"
            type="text"
            inputMode={props.allowNegative ? 'text' : 'decimal'}
            placeholder="0.00"
            value={props.value}
            autoFocus={props.autoFocus}
            autoComplete="off"
            maxLength={18}
            aria-invalid={props.error ? true : undefined}
            onChange={(e) => props.onChange(e.target.value)}
          />
        </div>
      )}
    </Field>
  );
}

export function SelectField(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  hint?: ReactNode;
}) {
  return (
    <Field label={props.label} hint={props.hint}>
      {(id) => (
        <select id={id} className="select" value={props.value} onChange={(e) => props.onChange(e.target.value)}>
          {props.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

export function DateField(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  withTime?: boolean;
  hint?: ReactNode;
  error?: string;
}) {
  return (
    <Field label={props.label} hint={props.hint} error={props.error}>
      {(id) => (
        <input
          id={id}
          className="input"
          type={props.withTime ? 'datetime-local' : 'date'}
          value={props.value}
          aria-invalid={props.error ? true : undefined}
          onChange={(e) => props.onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

export function Switch(props: { label: string; description?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="check">
      <input type="checkbox" role="switch" checked={props.checked} onChange={(e) => props.onChange(e.target.checked)} />
      <span className="check-text">
        {props.label}
        {props.description && <small>{props.description}</small>}
      </span>
    </label>
  );
}

export function Segmented<T extends string>(props: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
}) {
  return (
    <div className="field">
      <span className="field-label">{props.label}</span>
      <div className="segmented" role="group" aria-label={props.label}>
        {props.options.map((o) => (
          <button key={o.value} type="button" aria-pressed={props.value === o.value} onClick={() => props.onChange(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function FormError(props: { text: string }) {
  if (!props.text) return null;
  return (
    <p className="field-error" role="alert">
      {props.text}
    </p>
  );
}

// ---------- Display ----------

export function Money(props: { value: number; currency?: string }) {
  return (
    <>
      <span className="unit">{props.currency ?? 'AED'}</span> {formatAmount(props.value)}
    </>
  );
}

export type Tone = 'pos' | 'warn' | 'neg' | 'info' | 'accent';

const TONE_VAR: Record<Tone, string> = {
  pos: 'var(--pos)',
  warn: 'var(--warn)',
  neg: 'var(--neg)',
  info: 'var(--info)',
  accent: 'var(--accent)',
};

/** Circular progress. `fraction` is clamped to 0–1 for drawing; the label shows the true percent. */
export function Ring(props: { fraction: number; percent: number; label: string; tone: Tone; size?: number; description: string }) {
  const size = props.size ?? 92;
  const stroke = size >= 80 ? 9 : 7;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(1, Number.isFinite(props.fraction) ? props.fraction : 0));
  // Start empty, then sweep to the value: the app's one authored motion.
  const [drawn, setDrawn] = useState(0);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setDrawn(clamped));
    return () => cancelAnimationFrame(frame);
  }, [clamped]);
  return (
    <div className="ring" style={{ width: size, height: size }} role="img" aria-label={props.description}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle className="ring-track" cx={size / 2} cy={size / 2} r={radius} fill="none" strokeWidth={stroke} />
        <circle
          className="ring-value"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={stroke}
          stroke={TONE_VAR[props.tone]}
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - drawn)}
        />
      </svg>
      <div className="ring-center" aria-hidden="true">
        <span className="ring-percent" style={{ fontSize: size >= 80 ? '1.25rem' : '0.9375rem' }}>
          {props.percent}%
        </span>
        <span className="ring-label">{props.label}</span>
      </div>
    </div>
  );
}

export function Stat(props: { label: string; value: ReactNode; caption?: string; tone?: Tone }) {
  return (
    <div className="card">
      <div className="stat-label">{props.label}</div>
      <div className={`stat-value${props.tone ? ` t-${props.tone}` : ''}`}>{props.value}</div>
      {props.caption && <div className="stat-caption">{props.caption}</div>}
    </div>
  );
}

export function SectionHead(props: { title: string; action?: string; onAction?: () => void }) {
  return (
    <div className="section-head">
      <h2 className="section-title">{props.title}</h2>
      {props.action && (
        <button type="button" className="link-btn" onClick={props.onAction}>
          {props.action}
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export function Empty(props: { icon: LucideIcon; title: string; text: string; action?: string; onAction?: () => void }) {
  const Icon = props.icon;
  return (
    <div className="card empty">
      <div className="tile accent">
        <Icon size={24} aria-hidden="true" />
      </div>
      <p className="empty-title">{props.title}</p>
      <p className="empty-text">{props.text}</p>
      {props.action && (
        <button type="button" className="btn btn-secondary" onClick={props.onAction}>
          {props.action}
        </button>
      )}
    </div>
  );
}

export function NavRow(props: { icon: LucideIcon; tone?: Tone; title: string; sub?: string; end?: ReactNode; onClick: () => void }) {
  const Icon = props.icon;
  return (
    <button type="button" className="row tap" onClick={props.onClick}>
      <span className={`tile ${props.tone ?? ''}`}>
        <Icon size={20} aria-hidden="true" />
      </span>
      <span className="grow">
        <span className="row-title" style={{ display: 'block' }}>
          {props.title}
        </span>
        {props.sub && (
          <span className="row-sub" style={{ display: 'block' }}>
            {props.sub}
          </span>
        )}
      </span>
      {props.end}
      <ChevronRight size={18} className="row-chevron" aria-hidden="true" />
    </button>
  );
}

// ---------- Category icons ----------

export function categoryIcon(category: string | null | undefined): LucideIcon {
  const c = (category ?? '').toLowerCase();
  if (c.includes('grocer')) return ShoppingBasket;
  if (c.includes('food') || c.includes('dining')) return Utensils;
  if (c.includes('transport') || c.includes('fuel')) return Car;
  if (c.includes('shopping')) return ShoppingBag;
  if (c.includes('entertain')) return Clapperboard;
  if (c.includes('health') || c.includes('pharmacy')) return HeartPulse;
  if (c.includes('utilit') || c.includes('telecom')) return Wifi;
  if (c.includes('fitness')) return Dumbbell;
  if (c.includes('cash') || c.includes('atm')) return Banknote;
  if (c.includes('fee')) return Landmark;
  if (c.includes('income')) return ArrowDownLeft;
  if (c.includes('refund')) return RotateCcw;
  if (c.includes('transfer')) return ArrowLeftRight;
  if (c.includes('saving') || c.includes('fund')) return PiggyBank;
  if (c.includes('bill')) return ReceiptText;
  return Tag;
}
