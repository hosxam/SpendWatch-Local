// Offline Excel export. Builds a real .xlsx with the same nine sheets as the
// Android app. Text is written as inline strings, so a merchant name can never
// run as a spreadsheet formula.

import JSZip from 'jszip';
import {
  effectiveAmount,
  isSpendingType,
  sortedBudgets,
  sortedCommitments,
  spentForCategoryThisCycle,
} from '../core/logic';
import { NO_REMINDER, Tables } from '../core/types';

type Cell = string | number;

function escapeXml(value: string): string {
  let out = '';
  for (const ch of value) {
    const code = ch.codePointAt(0)!;
    if (ch === '&') out += '&amp;';
    else if (ch === '<') out += '&lt;';
    else if (ch === '>') out += '&gt;';
    else if (ch === '"') out += '&quot;';
    else if (ch === "'") out += '&apos;';
    else if (code >= 0x20 || ch === '\n' || ch === '\r' || ch === '\t') out += ch;
  }
  return out;
}

function columnRef(index: number): string {
  let n = index;
  let ref = '';
  do {
    ref = String.fromCharCode(65 + (n % 26)) + ref;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return ref;
}

function sheetXml(headers: string[], rows: Cell[][]): string {
  const parts: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '<sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="18"/><sheetData>',
  ];
  const writeRow = (values: Cell[], rowNumber: number, heading: boolean) => {
    parts.push(`<row r="${rowNumber}">`);
    values.forEach((value, i) => {
      const ref = `${columnRef(i)}${rowNumber}`;
      if (typeof value === 'number' && Number.isFinite(value)) parts.push(`<c r="${ref}"><v>${value}</v></c>`);
      else
        parts.push(
          `<c r="${ref}" t="inlineStr"${heading ? ' s="1"' : ''}><is><t xml:space="preserve">${escapeXml(String(value ?? ''))}</t></is></c>`,
        );
    });
    parts.push('</row>');
  };
  writeRow(headers, 1, true);
  rows.forEach((r, i) => writeRow(r, i + 2, false));
  parts.push('</sheetData></worksheet>');
  return parts.join('');
}

function stamp(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

interface Bucket {
  spend: number;
  count: number;
  income: number;
  refunds: number;
  transfers: number;
}

function bucketed(tables: Tables, keyLength: number): [string, Bucket][] {
  const map = new Map<string, Bucket>();
  for (const t of tables.transactions) {
    const key = stamp(t.timestamp).slice(0, keyLength);
    const b = map.get(key) ?? { spend: 0, count: 0, income: 0, refunds: 0, transfers: 0 };
    b.count += 1;
    if (!t.is_ignored && t.currency === 'AED') {
      if (isSpendingType(t.transaction_type)) b.spend += t.amount;
      else if (t.transaction_type === 'income') b.income += t.amount;
      else if (t.transaction_type === 'refund') b.refunds += t.amount;
      else if (t.transaction_type === 'transfer_sent') b.transfers += t.amount;
    }
    map.set(key, b);
  }
  return [...map.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

export const SHEET_NAMES = [
  'Transactions',
  'Monthly Summary',
  'Envelopes',
  'Savings Goals',
  'Archive',
  'Daily Summary',
  'Planned Payments',
  'Salary Calendar',
  'Balance Corrections',
];

export function buildSheets(tables: Tables, now: number): { headers: string[]; rows: Cell[][] }[] {
  const transactions = [...tables.transactions].sort((a, b) => a.timestamp - b.timestamp || a.id - b.id);
  return [
    {
      headers: ['ID', 'Date & Time', 'Merchant', 'Amount', 'Currency', 'Category', 'Transaction Type', 'Bank', 'Ignored', 'Original Notification'],
      rows: transactions.map((t) => [t.id, stamp(t.timestamp), t.merchant, t.amount, t.currency, t.category, t.transaction_type, t.bank_source, t.is_ignored, t.raw_message]),
    },
    {
      headers: ['Month (calendar)', 'Total AED Spending', 'Transactions', 'Income AED', 'Refunds AED', 'Transfers AED'],
      rows: bucketed(tables, 7).map(([k, b]) => [k, b.spend, b.count, b.income, b.refunds, b.transfers]),
    },
    {
      headers: ['Envelope', 'Monthly AED', 'Carried AED', 'Available AED', 'Spent this cycle AED', 'Remaining AED', 'Rollover', 'Sinking Fund'],
      rows: sortedBudgets(tables).map((b) => {
        const spent = spentForCategoryThisCycle(tables, b.name, now);
        return [b.name, b.monthly_amount, b.carry_amount, effectiveAmount(b), spent, effectiveAmount(b) - spent, b.rollover_enabled ? 'Yes' : 'No', b.is_sinking ? 'Yes' : 'No'];
      }),
    },
    {
      headers: ['Savings Goal', 'Target AED', 'Saved AED', 'Remaining AED', 'Progress %'],
      rows: [...tables.savings_goals]
        .sort((a, b) => b.id - a.id)
        .map((g) => [g.name, g.target_amount, g.saved_amount, Math.max(0, g.target_amount - g.saved_amount), g.target_amount > 0 ? (100 * g.saved_amount) / g.target_amount : 0]),
    },
    {
      headers: ['ID', 'Saved At', 'Type', 'Name', 'Period Start', 'Period End', 'Allocated/Target AED', 'Spent/Saved AED', 'Remaining AED', 'Notes'],
      rows: [...tables.cycle_archive]
        .sort((a, b) => a.created_at - b.created_at || a.id - b.id)
        .map((r) => [r.id, stamp(r.created_at), r.kind, r.name, r.period_start === 0 ? '' : stamp(r.period_start), stamp(r.period_end), r.allocated, r.spent_or_saved, r.remaining, r.details ?? '']),
    },
    {
      headers: ['Calendar Date', 'Total AED Spending', 'Transactions', 'Income AED', 'Refunds AED'],
      rows: bucketed(tables, 10).map(([k, b]) => [k, b.spend, b.count, b.income, b.refunds]),
    },
    {
      headers: ['ID', 'Title', 'Expected AED', 'Due Date', 'Reminder', 'Status'],
      rows: sortedCommitments(tables).map((c) => [
        c.id,
        c.title,
        c.amount,
        stamp(c.due_at),
        c.remind_days === NO_REMINDER ? 'None' : c.remind_days < 0 ? `${-c.remind_days} month(s) before` : `${c.remind_days} day(s) before`,
        c.status,
      ]),
    },
    {
      headers: ['Month', 'Expected Salary Date', 'Expected AED', 'Status', 'Last Updated'],
      rows: [...tables.salary_plans]
        .sort((a, b) => (a.month_key < b.month_key ? -1 : 1))
        .map((p) => [p.month_key, stamp(p.expected_date), p.amount, p.status, stamp(p.updated_at)]),
    },
    {
      headers: ['Correction ID', 'Bank or Scope', 'Actual AED at Correction', 'Recorded At', 'Transaction ID Anchor'],
      rows: [...tables.balance_snapshots]
        .sort((a, b) => a.id - b.id)
        .map((s) => [s.id, s.bank_source === '' ? 'All AED accounts' : s.bank_source, s.amount, stamp(s.recorded_at), s.anchor_transaction_id]),
    },
  ];
}

export async function buildWorkbook(tables: Tables, now: number): Promise<Uint8Array> {
  const sheets = buildSheets(tables, now);
  const zip = new JSZip();
  const overrides = sheets
    .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
    .join('');
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      overrides +
      '</Types>',
  );
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
  );
  zip.file(
    'xl/workbook.xml',
    '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
      SHEET_NAMES.map((name, i) => `<sheet name="${name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
      '</sheets></workbook>',
  );
  zip.file(
    'xl/_rels/workbook.xml.rels',
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
      `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
  );
  zip.file(
    'xl/styles.xml',
    '<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts>' +
      '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FF253B65"/><bgColor indexed="64"/></patternFill></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFill="1" applyFont="1"/></cellXfs></styleSheet>',
  );
  sheets.forEach((s, i) => zip.file(`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s.headers, s.rows)));
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
