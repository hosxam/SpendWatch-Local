import { describe, expect, it } from 'vitest';
import { parseNotification, parsePastedMessage } from '../src/core/parser';

const REAL =
  'Dear Customer, Debit Card Purchase of AED 39.95 from account ending with 1234 ' +
  'was done by Card ending with 5678 from TIM HORTONS on 08/10/2026, ' +
  'your available balance is AED 326.77';

describe('bank alert parser (ported from BankTransactionParserTest)', () => {
  it('parses a standard Ruya card purchase', () => {
    const t = parseNotification('Ruya', 'Your Ruya card ending 4091 was used for AED 142.50 at CARREFOUR DEIRA.', 'ae.ruya.digital');
    expect(t).not.toBeNull();
    expect(t!.bank_source).toBe('Ruya');
    expect(t!.amount).toBeCloseTo(142.5, 3);
    expect(t!.currency).toBe('AED');
    expect(t!.transaction_type).toBe('card_purchase');
    expect(t!.category).toBe('Groceries');
    expect(t!.merchant.toLowerCase()).toContain('carrefour');
  });

  it('parses the Ruya payment variant', () => {
    const t = parseNotification('Ruya Bank', 'Payment of AED 32.00 successful at TALABAT.', 'com.messaging.app');
    expect(t!.amount).toBeCloseTo(32, 3);
    expect(t!.category).toBe('Food & Dining');
  });

  it('parses amount before currency', () => {
    const t = parseNotification('RUYA', 'Card transaction for 49.75 AED at STARBUCKS completed successfully.', 'com.messaging.app');
    expect(t!.amount).toBeCloseTo(49.75, 3);
    expect(t!.currency).toBe('AED');
    expect(t!.category).toBe('Food & Dining');
  });

  it('parses the real Ruya debit card purchase with a balance suffix', () => {
    const t = parseNotification('Ruya', REAL, 'com.android.messaging');
    expect(t!.bank_source).toBe('Ruya');
    expect(t!.amount).toBeCloseTo(39.95, 3);
    expect(t!.transaction_type).toBe('card_purchase');
    expect(t!.merchant).toBe('TIM HORTONS');
    expect(t!.category).toBe('Food & Dining');
  });

  it('never records a balance-only message as a purchase', () => {
    expect(parseNotification('Ruya', 'Dear Customer, your available balance is AED 326.77', 'com.android.messaging')).toBeNull();
  });

  it('uses the purchase amount, not the available balance', () => {
    const t = parseNotification('Ruya', REAL, 'SMS');
    expect(t!.amount).toBeCloseTo(39.95, 3);
    expect(t!.amount).not.toBeCloseTo(326.77, 2);
  });

  it('treats a hospital canteen as dining, not healthcare', () => {
    const t = parseNotification(
      'Ruya',
      'Dear Customer, Debit Card Purchase of AED 21.50 from account ending with 1234 was done by Card ending with 5678 from NMC HOSPITAL CANTEEN on 18/10/2026, your available balance is AED 250.20',
      'com.android.messaging',
    );
    expect(t!.merchant).toBe('NMC HOSPITAL CANTEEN');
    expect(t!.amount).toBeCloseTo(21.5, 3);
    expect(t!.category).toBe('Food & Dining');
  });

  it('recognises the exact Ruya SMS from a numeric sender', () => {
    const t = parseNotification('12345', REAL, 'SMS');
    expect(t!.amount).toBeCloseTo(39.95, 3);
    expect(t!.merchant).toBe('TIM HORTONS');
    expect(t!.bank_source).toBe('Ruya');
  });

  it('ignores WhatsApp promotions', () => {
    expect(parseNotification('WhatsApp', 'Amazon promotional sale: Ruya purchase AED 60.00 today!', 'com.whatsapp')).toBeNull();
  });

  it('rejects declined transactions', () => {
    expect(parseNotification('Ruya', 'Card purchase of AED 200.00 at TEST MERCHANT was declined.', 'ae.ruya.digital')).toBeNull();
  });

  it('rejects OTP messages', () => {
    expect(parseNotification('Ruya', 'Your OTP for AED 100.00 transaction is 123456.', 'ae.ruya.digital')).toBeNull();
  });

  it('classifies incoming money', () => {
    const t = parseNotification('Ruya', 'AED 1500.00 has been credited to your account.', 'ae.ruya.digital');
    expect(t!.transaction_type).toBe('income');
    expect(t!.category).toBe('Income');
  });

  it('classifies outgoing transfers', () => {
    const t = parseNotification('Ruya', 'Outward transfer AED 325.00 sent to AHMED.', 'ae.ruya.digital');
    expect(t!.transaction_type).toBe('transfer_sent');
    expect(t!.category).toBe('Transfers');
  });

  it('classifies refunds', () => {
    const t = parseNotification('Ruya', 'Refund AED 75.25 from CARREFOUR has been credited.', 'ae.ruya.digital');
    expect(t!.transaction_type).toBe('refund');
    expect(t!.category).toBe('Refunds');
  });

  it('ignores unknown non-bank notifications', () => {
    expect(parseNotification('Shopping app', 'Payment AED 25.00 completed.', 'com.example.shopping')).toBeNull();
  });

  it('parses thousands separators', () => {
    const t = parseNotification('Ruya', 'Payment of AED 1,250.75 successful at IKEA.', 'SMS');
    expect(t!.amount).toBeCloseTo(1250.75, 3);
    expect(t!.category).toBe('Shopping');
  });
});

describe('pasted messages', () => {
  it('parses a pasted real Ruya SMS with no sender', () => {
    const t = parsePastedMessage(REAL);
    expect(t!.bank_source).toBe('Ruya');
    expect(t!.merchant).toBe('TIM HORTONS');
  });

  it('falls back to Ruya for a short pasted alert and keeps the text unchanged', () => {
    const text = 'Payment of AED 32.00 successful at TALABAT.';
    const t = parsePastedMessage(text);
    expect(t!.bank_source).toBe('Ruya');
    expect(t!.raw_message).toBe(text);
  });

  it('still rejects OTPs and nonsense when pasted', () => {
    expect(parsePastedMessage('Your OTP for AED 100.00 transaction is 123456.')).toBeNull();
    expect(parsePastedMessage('hello there')).toBeNull();
    expect(parsePastedMessage('')).toBeNull();
  });
});
