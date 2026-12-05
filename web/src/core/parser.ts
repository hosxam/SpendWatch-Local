// Bank alert parser. A line-for-line port of BankTransactionParser.java so a
// message is understood identically whether the phone captured it or the user
// pasted it. Runs entirely on the device.

export const RUYA_SENDER_ALIASES = [
  'ruya',
  'ruyabank',
  'ruya-bank',
  'ruya dubai',
  'ruya bank',
  'ae.ruya',
  'ae.ruyabank',
  'ruya digital',
];

const HARD_REJECT = [
  'otp',
  'one-time password',
  'one time password',
  'verification code',
  'security code',
  'passcode',
  'declined',
  'failed',
  'unsuccessful',
  'not authorized',
  'not authorised',
  'insufficient funds',
  'statement ready',
  'balance enquiry',
  'balance inquiry',
  'login',
  'signed in',
  'device registered',
];

const OUTGOING_KEYWORDS = [
  'spent',
  'purchase',
  'purchased',
  'pos',
  'debit',
  'debited',
  'charged',
  'paid',
  'payment',
  'payment of',
  'withdrawn',
  'withdrawal',
  'outward transfer',
  'transfer sent',
  'transferred to',
  'sent to',
  'direct debit',
  'card used',
  'was used',
  'used for',
  'used at',
  'card ending',
  'card ending in',
  'transaction of',
  'transaction for',
  'transaction amount',
  'successful transaction',
  'successfully processed',
  'fee debited',
  'service fee',
  'apple pay',
  'google pay',
  'tap to pay',
  'contactless',
];

const CURRENCIES = 'AED|DHS|DH|DIRHAMS?|USD|EUR|GBP|SAR|QAR|KWD|OMR|BHD|INR|CAD|AUD';
const NUMBER = '[0-9]{1,3}(?:,[0-9]{3})+(?:\\.[0-9]{1,2})?|[0-9]+(?:\\.[0-9]{1,2})?';

const PATTERN_CURRENCY_FIRST = new RegExp(`\\b(${CURRENCIES})\\s*:?\\s*(${NUMBER})`, 'i');
const PATTERN_AMOUNT_FIRST = new RegExp(`\\b(${NUMBER})\\s*(${CURRENCIES})\\b`, 'i');

const PATTERN_MERCHANT =
  /(?:at|@|merchant|payee|to)\s*:?\s*([A-Za-z0-9&'._\-\s/]{2,45}?)(?=\s+(?:on|with|using|via|ending|ref|reference|avail|bal|available|card|account|approx|from|date|time|AED|USD|EUR|GBP|SAR)\b|[,.]|$)/i;

// Real Ruya debit-card alerts read "... by Card ending ... from TIM HORTONS on 08/10/2026 ...".
// The negative look-ahead skips the earlier "from account ending ..." segment.
const PATTERN_RUYA_FROM_MERCHANT =
  /\bfrom\s+(?!account\b)([A-Za-z0-9&'._\-\s/]{2,45}?)(?=\s+on\s+\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b|\s*,?\s*your\s+(?:available|current)\s+balance\b|[,.;]|$)/i;

const RUYA_SMS_GRAMMAR =
  /^.*debit card purchase of\s+AED\s+[0-9,.]+.*from account ending with.*was done by card ending with.*from [A-Za-z0-9 &.'_-]+ on \d{1,2}\/\d{1,2}\/\d{4}, your available balance is AED\s+[0-9,.]+.*$/is;

export interface ParsedTransaction {
  amount: number;
  currency: string;
  merchant: string;
  bank_source: string;
  raw_message: string;
  category: string;
  transaction_type: string;
}

function clean(value: string | null | undefined): string {
  return value == null ? '' : value.replace(/\s+/g, ' ').trim();
}

function containsAny(text: string, ...values: string[]): boolean {
  return values.some((v) => text.includes(v));
}

function parseAmount(str: string): number {
  const n = Number(str.replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : 0;
}

function normalizeCurrency(raw: string): string {
  const u = raw.trim().toUpperCase();
  if (u === 'DHS' || u === 'DH' || u.startsWith('DIRHAM')) return 'AED';
  return u;
}

function extractAmount(combined: string): { currency: string; amount: number } | null {
  const mCurr = PATTERN_CURRENCY_FIRST.exec(combined);
  if (mCurr) {
    const amount = parseAmount(mCurr[2]);
    return amount > 0 ? { currency: normalizeCurrency(mCurr[1]), amount } : null;
  }
  const mAmt = PATTERN_AMOUNT_FIRST.exec(combined);
  if (mAmt) {
    const amount = parseAmount(mAmt[1]);
    return amount > 0 ? { currency: normalizeCurrency(mAmt[2]), amount } : null;
  }
  return null;
}

function detectUaeBank(title: string | null, pkg: string | null, text: string): string | null {
  const combined = clean(`${title ?? ''} ${pkg ?? ''} ${text ?? ''}`).toLowerCase();
  for (const alias of RUYA_SENDER_ALIASES) if (combined.includes(alias)) return 'Ruya';
  if (combined.includes('emirates nbd') || combined.includes('enbd')) return 'Emirates NBD';
  if (combined.includes('adcb')) return 'ADCB';
  if (combined.includes('first abu dhabi') || combined.includes('fab')) return 'FAB';
  if (combined.includes('mashreq')) return 'Mashreq';
  if (combined.includes('rakbank')) return 'RAKBANK';
  if (combined.includes('commercial bank of dubai') || combined.includes('cbd')) return 'CBD';
  if (combined.includes('adib')) return 'ADIB';
  if (combined.includes('dubai islamic') || combined.includes(' dib ') || combined.startsWith('dib ')) return 'Dubai Islamic Bank';
  if (combined.includes('hsbc')) return 'HSBC UAE';
  if (combined.includes('stanchart') || combined.includes('standard chartered')) return 'Standard Chartered UAE';
  return null;
}

function detectExpenseType(lower: string): string {
  if (lower.includes('atm') || lower.includes('cash withdrawal') || lower.includes('withdrawn')) return 'atm';
  if (lower.includes('online') || lower.includes('e-commerce') || lower.includes('ecommerce')) return 'online';
  if (lower.includes('pos') || lower.includes('contactless') || lower.includes('tap to pay')) return 'pos';
  if (lower.includes('direct debit')) return 'direct_debit';
  if (lower.includes('fee')) return 'fee';
  return 'card_purchase';
}

function looksLikeRuyaCardSpend(lower: string): boolean {
  const cardSignal = containsAny(lower, 'card', 'visa', 'mastercard', 'merchant', 'transaction');
  const successSignal = containsAny(lower, 'approved', 'successful', 'successfully', 'completed', 'processed', 'used');
  const spendSignal = containsAny(lower, ' at ', 'merchant', 'purchase', 'payment');
  return cardSignal && (successSignal || spendSignal);
}

function stripTrailing(value: string): string {
  return value.trim().replace(/[,.;:]+$/, '');
}

function extractMerchant(combined: string, type: string): string {
  const ruyaFrom = PATTERN_RUYA_FROM_MERCHANT.exec(combined);
  if (ruyaFrom) {
    const value = stripTrailing(ruyaFrom[1]);
    if (value !== '') return value;
  }
  const m = PATTERN_MERCHANT.exec(combined);
  if (m) {
    const value = stripTrailing(m[1]);
    if (value !== '') return value;
  }
  if (type === 'atm') return 'ATM Cash Withdrawal';
  if (type === 'income') return 'Incoming Funds';
  if (type === 'refund') return 'Refund';
  if (type === 'transfer_sent') return 'Transfer';
  return 'Unknown Merchant';
}

export function categorizeMerchant(merchant: string, message: string): string {
  const c = `${merchant} ${message}`.toLowerCase();
  if (containsAny(c, 'carrefour', 'spinneys', 'lulu', 'choithrams', 'waitrose', 'union coop')) return 'Groceries';
  if (containsAny(c, 'starbucks', 'tim hortons', 'talabat', 'deliveroo', 'cafe', 'canteen', 'cafeteria', 'coffee', 'restaurant', 'subway', 'mcdonald')) return 'Food & Dining';
  if (containsAny(c, 'enoc', 'adnoc', 'emarat', 'fuel', 'petrol', 'salik', 'careem', 'uber', 'rta')) return 'Transport & Fuel';
  if (containsAny(c, 'dewa', 'sewa', 'etisalat', 'e&', 'du telecom')) return 'Utilities & Telecom';
  if (containsAny(c, 'amazon', 'noon', 'virgin', 'ikea', 'zara', 'centrepoint')) return 'Shopping';
  if (containsAny(c, 'vox', 'cinema', 'reel', 'netflix', 'spotify')) return 'Entertainment';
  if (containsAny(c, 'aster', 'boots', 'pharmacy', 'hospital', 'clinic')) return 'Health & Pharmacy';
  if (containsAny(c, 'gym', 'fitness', 'wellfit')) return 'Fitness';
  if (containsAny(c, 'atm', 'withdrawal')) return 'Cash / ATM';
  if (c.includes('fee')) return 'Bank Fees & Charges';
  return 'General';
}

/**
 * Turns a bank alert into a transaction, or returns null when the text is not
 * a recognised money movement (OTPs, declines, marketing, unknown senders).
 * `packageName` is "SMS" for text messages.
 */
export function parseNotification(title: string | null, body: string | null, packageName: string | null): ParsedTransaction | null {
  if (packageName != null) {
    const p = packageName.toLowerCase();
    if (p === 'com.whatsapp' || p === 'com.whatsapp.w4b' || p === 'org.telegram.messenger') return null;
  }
  const combined = clean(`${title ?? ''} ${body ?? ''}`);
  if (combined === '') return null;

  let bank = detectUaeBank(title, packageName, combined);
  // Some bank texts come from short numeric codes; recognise the observed
  // Ruya purchase wording without relying on the sender.
  if (bank == null && packageName === 'SMS' && RUYA_SMS_GRAMMAR.test(combined)) bank = 'Ruya';
  if (bank == null) return null;

  const lower = combined.toLowerCase();
  for (const bad of HARD_REJECT) if (lower.includes(bad)) return null;

  const amountResult = extractAmount(combined);
  if (!amountResult || amountResult.amount <= 0) return null;

  let type: string;
  let category: string | null;

  if (containsAny(lower, 'refund', 'refunded', 'reversal', 'reversed', 'cashback')) {
    type = 'refund';
    category = 'Refunds';
  } else if (containsAny(lower, 'salary', 'payroll', 'salary transfer')) {
    type = 'income';
    category = 'Income';
  } else if (containsAny(lower, 'inward transfer', 'transfer received', 'received from', 'credited to your', 'has been credited', 'deposited', 'cash deposit')) {
    type = 'income';
    category = 'Income';
  } else if (containsAny(lower, 'outward transfer', 'transfer sent', 'transferred to', 'sent to')) {
    type = 'transfer_sent';
    category = 'Transfers';
  } else {
    let outgoing = OUTGOING_KEYWORDS.some((kw) => lower.includes(kw));
    if (!outgoing && bank === 'Ruya') outgoing = looksLikeRuyaCardSpend(lower);
    if (!outgoing) return null;
    type = detectExpenseType(lower);
    category = null;
  }

  const merchant = extractMerchant(combined, type);
  if (category == null) category = categorizeMerchant(merchant, combined);

  return {
    amount: amountResult.amount,
    currency: amountResult.currency,
    merchant,
    bank_source: bank,
    raw_message: combined,
    category,
    transaction_type: type,
  };
}

/**
 * Parses a message the user pasted or shared. The sender is unknown, so the
 * text is first tried as an SMS, then as a Ruya alert (the app's primary bank).
 */
export function parsePastedMessage(text: string): ParsedTransaction | null {
  const direct = parseNotification('', text, 'SMS');
  if (direct) return direct;
  const asRuya = parseNotification('Ruya', text, 'SMS');
  return asRuya ? { ...asRuya, raw_message: clean(text) } : null;
}
