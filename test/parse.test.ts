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

describe('ordering never invents balance-chain breaks', () => {
  it('orders same-minute SMS by balance continuity, whatever the paste order', async () => {
    const { balanceChain } = await import('../src/lib/verify');
    const a = 'SKA0000001 Confirmed.You have received Ksh1,000.00 from JOHN DOE 0712345678 on 3/11/26 at 9:05 AM  New M-PESA balance is Ksh2,000.00.';
    const b = 'SKA0000002 Confirmed. Ksh300.00 paid to SHOP ONE. on 3/11/26 at 9:05 AM.New M-PESA balance is Ksh1,700.00. Transaction cost, Ksh0.00.';
    const c = 'SKA0000003 Confirmed. Ksh200.00 paid to SHOP TWO. on 3/11/26 at 9:05 AM.New M-PESA balance is Ksh1,500.00. Transaction cost, Ksh0.00.';
    for (const order of [[a, b, c], [c, b, a], [b, c, a], [c, a, b]]) {
      const t = parseAll(order.join('\n'));
      expect(t.map((x) => x.code)).toEqual(['SKA0000001', 'SKA0000002', 'SKA0000003']);
      expect(balanceChain(t).breaks).toHaveLength(0);
    }
  });

  it('keeps statement seconds and reads newest-first statements in chronological order', async () => {
    const { balanceChain } = await import('../src/lib/verify');
    const rows = [
      'SKB0000003 2026-11-03 09:05:40 Merchant Payment to 512233 - SHOP TWO Completed -200.00 1,500.00',
      'SKB0000002 2026-11-03 09:05:10 Merchant Payment to 512233 - SHOP ONE Completed -300.00 1,700.00',
      'SKB0000001 2026-11-03 09:05:02 Funds received from - 0712******78 JOHN DOE Completed 1,000.00 2,000.00',
    ];
    const t = parseStatement(rows.join('\n'));
    expect(t.map((x) => x.code)).toEqual(['SKB0000001', 'SKB0000002', 'SKB0000003']);
    expect(t[1].sec).toBe(10);
    expect(balanceChain(t).breaks).toHaveLength(0);
  });

  it('still catches an edited amount after reordering', async () => {
    const { balanceChain } = await import('../src/lib/verify');
    const t = parseAll(SAMPLE.replace(/You have received Ksh42,500\.00/, 'You have received Ksh82,500.00'));
    expect(balanceChain(t).breaks.length).toBeGreaterThan(0);
  });
});
