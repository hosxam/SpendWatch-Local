const moneyFormat = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const wholeFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

/** "1,234.50" with a true minus sign for negatives. */
export function amount(value: number): string {
  const v = Number.isFinite(value) ? value : 0;
  const rounded = Math.abs(v) < 0.005 ? 0 : v;
  return (rounded < 0 ? '−' : '') + moneyFormat.format(Math.abs(rounded));
}

export function money(value: number, currency = 'AED'): string {
  return `${currency || 'AED'} ${amount(value)}`;
}

export function wholeMoney(value: number): string {
  const v = Number.isFinite(value) ? value : 0;
  return `AED ${(v < 0 ? '−' : '') + wholeFormat.format(Math.abs(v))}`;
}

const dateTime = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
const dateOnly = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
const monthYear = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' });
const dayLong = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const dayHeading = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

export function formatDateTime(ms: number): string {
  return dateTime.format(new Date(ms));
}

export function formatDate(ms: number): string {
  return dateOnly.format(new Date(ms));
}

export function formatDayHeading(ms: number, now: number): string {
  const day = new Date(ms).setHours(0, 0, 0, 0);
  const today = new Date(now).setHours(0, 0, 0, 0);
  const diff = Math.round((today - day) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  const text = dayHeading.format(new Date(ms));
  return new Date(ms).getFullYear() === new Date(now).getFullYear() ? text : `${text} ${new Date(ms).getFullYear()}`;
}

/** "2026-12" → "December 2026"; "2026-12-05" → "Sat, 5 Dec 2026". */
export function formatHistoryKey(key: string): string {
  const parts = key.split('-').map((p) => Number.parseInt(p, 10));
  if (parts.length === 2) return monthYear.format(new Date(parts[0], parts[1] - 1, 1));
  return dayLong.format(new Date(parts[0], parts[1] - 1, parts[2]));
}

/** Value for <input type="date"> in local time. */
export function toDateInput(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Value for <input type="datetime-local"> in local time. */
export function toDateTimeInput(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${toDateInput(ms)}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Parses <input type="date"> as 09:00 local on that day; NaN when empty or invalid. */
export function fromDateInput(value: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return Number.NaN;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 9, 0, 0, 0);
  return d.getDate() === Number(m[3]) ? d.getTime() : Number.NaN;
}

export function fromDateTimeInput(value: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!m) return Number.NaN;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), 0, 0).getTime();
}

/** Reads a typed amount ("1,250.50", "١٢٥٠") as a number; NaN when it is not one. */
export function parseAmountInput(raw: string): number {
  const western = raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, '.')
    .replace(/[٬,\s]/g, '')
    .replace(/−/g, '-');
  if (!/^-?\d*\.?\d+$/.test(western) && !/^-?\d+\.$/.test(western)) return Number.NaN;
  return Number(western);
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}
