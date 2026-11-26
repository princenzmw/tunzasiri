import { describe, it, expect } from 'vitest';
import { parseAll, parseMessage } from '../src/lib/parse';
import { SAMPLE } from '../src/lib/sample';

describe('parser', () => {
  it('parses a till payment', () => {
    const t = parseMessage('SKA1B2C3D4 Confirmed. Ksh450.00 paid to NAIVAS WESTLANDS. on 3/11/26 at 6:42 PM.New M-PESA balance is Ksh8,210.50. Transaction cost, Ksh0.00. Amount you can transact within the day is 499,550.00.');
    expect(t).toMatchObject({ kind: 'till', amount: 450, party: 'NAIVAS WESTLANDS', date: '2026-11-03', time: '18:42', balance: 8210.5, fee: 0 });
  });
  it('parses received, sent, paybill, withdraw, airtime', () => {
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
