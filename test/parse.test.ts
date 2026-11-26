import { describe, it, expect } from 'vitest';
import { parseAll, parseMessage, parseStatement, parseAny } from '../src/lib/parse';
import { SAMPLE, SAMPLE_STATEMENT } from '../src/lib/sample';

describe('SMS parser', () => {
  it('parses a till payment', () => {
    const t = parseMessage('SKA1B2C3D4 Confirmed. Ksh450.00 paid to NAIVAS WESTLANDS. on 3/11/26 at 6:42 PM.New M-PESA balance is Ksh8,210.50. Transaction cost, Ksh0.00. Amount you can transact within the day is 499,550.00.');
    expect(t).toMatchObject({ kind: 'till', amount: 450, party: 'NAIVAS WESTLANDS', date: '2026-11-03', time: '18:42', balance: 8210.5, fee: 0 });
  });
  it('parses received, sent, paybill, till, withdraw, airtime', () => {
    const all = parseAll(SAMPLE);
    const kinds = new Set(all.map((t) => t.kind));
    for (const k of ['received', 'sent', 'paybill', 'till', 'withdraw', 'airtime']) expect(kinds.has(k as never)).toBe(true);
    expect(all.every((t) => t.amount > 0)).toBe(true);
    expect(all.find((t) => t.kind === 'paybill')?.account).toBeTruthy();
  });
  it('dedupes by code', () => {
    const one = parseAll(SAMPLE).length;
    expect(parseAll(SAMPLE + '\n' + SAMPLE).length).toBe(one);
  });
});

describe('statement parser', () => {
  it('parses statement rows and folds charge rows into fees', () => {
    const rows = parseStatement(SAMPLE_STATEMENT);
    expect(rows.length).toBe(54);
    const sent = rows.find((t) => t.kind === 'sent' && t.amount === 3000)!;
    expect(sent).toMatchObject({ direction: 'out', fee: 53, party: 'MAMA ROSE NJERI' });
  });
  it('agrees with the SMS parser on every amount, direction, fee and balance', () => {
    const a = parseAll(SAMPLE), b = parseStatement(SAMPLE_STATEMENT);
    expect(b.map((t) => [t.code, t.kind, t.direction, t.amount, t.fee, t.balance])).toEqual(a.map((t) => [t.code, t.kind, t.direction, t.amount, t.fee, t.balance]));
  });
  it('mixes SMS and statement text without double counting', () => {
    expect(parseAny(SAMPLE + '\n' + SAMPLE_STATEMENT).length).toBe(54);
  });
  it('handles comma amounts and real-world spacing', () => {
    const r = parseStatement('RKT1ABCD23 2023-11-30 18:42:11 Merchant Payment to 123456 - NAIVAS LTD Completed -1,450.00 18,210.50\nRKT1ABCD24 2023-12-01 09:00:00 Funds received from - 0712***678 JOHN DOE Completed 2,000.00 20,210.50');
    expect(r.map((t) => [t.kind, t.direction, t.amount, t.balance, t.party])).toEqual([['till', 'out', 1450, 18210.5, 'NAIVAS LTD'], ['received', 'in', 2000, 20210.5, 'JOHN DOE']]);
  });
});
