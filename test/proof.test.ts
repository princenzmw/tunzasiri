import { describe, it, expect } from 'vitest';
import { parseAll } from '../src/lib/parse';
import { SAMPLE } from '../src/lib/sample';
import { compute, computeAll, keptPrivate, rulesPick, PRESETS, CLAIMS } from '../src/lib/proof';

const txns = parseAll(SAMPLE);
const ctx = { txns, rentKES: 18000 };

describe('claims are computed from transactions only', () => {
  it('period and income', () => {
    expect(compute('period', ctx)).toMatchObject({ value: 3, unit: 'months' });
    expect(compute('avg_income', ctx)!.value).toBe(49000); // (48,500 + 49,000 + 49,500) / 3
    expect(compute('min_income', ctx)!.value).toBe(48500);
    expect(compute('income_months', ctx)!.value).toBe(3);
  });
  it('regular payer is reported without its name', () => {
    const c = compute('regular_payer', ctx)!;
    expect(c.value).toBe(42500);
    expect(c.display).not.toMatch(/KIBO/);
  });
  it('cash withdrawals and deposits at an agent are never counted as rent, even with rent words in the name', () => {
    const base = txns.filter((t) => t.direction === 'out')[0];
    const mk = (kind: 'withdraw' | 'deposit', date: string, n: number) => ({ ...base, kind, code: 'ZZ' + n, party: 'KODI HOUSING AGENCY AGENT', date, amount: 15000, direction: 'out' as const });
    const noisy = [...txns, mk('withdraw', '2026-09-03', 1), mk('withdraw', '2026-10-03', 2), mk('deposit', '2026-11-03', 3)];
    const c = compute('rent_paid', { txns: noisy, rentKES: 18000 })!;
    expect(c).toMatchObject({ value: 3 });
    expect(c.rows.some((r) => r.startsWith('ZZ'))).toBe(false); // none of the agent rows is used as evidence
  });
  it('rent, ratio, loans, savings, balances', () => {
    expect(compute('rent_paid', ctx)).toMatchObject({ value: 3, also: [3, 15000] });
    expect(compute('rent_ratio', ctx)!.value).toBe(37);
    expect(compute('rent_ratio', { txns })).toBeUndefined();
    expect(compute('loan_repayments', ctx)).toMatchObject({ value: 3, also: [3, 10500] });
    expect(compute('savings', ctx)!.value).toBe(4000);
    expect(compute('lowest_balance', ctx)!.value).toBeGreaterThan(0);
  });
  it('no claim display ever contains a name, phone or code', () => {
    const all = computeAll(CLAIMS.map((c) => c.id), ctx);
    const text = all.map((c) => c.display).join(' ');
    for (const t of txns) { if (t.party && t.party !== 'Airtime') expect(text).not.toContain(t.party); expect(text).not.toContain(t.code); }
    expect(text).not.toMatch(/07\d{8}/);
  });
  it('presets ask for less than everything', () => {
    for (const p of PRESETS) expect(p.claims.length).toBeLessThan(CLAIMS.length);
  });
  it('counts what stays private', () => {
    const k = keptPrivate(txns);
    expect(k).toMatchObject({ health: 3, religion: 3, betting: 3, transactions: 54 });
  });
  it('rules fallback maps a free-text request to claims', () => {
    expect(rulesPick('salary slip or proof of pay')).toEqual(expect.arrayContaining(['period', 'avg_income', 'regular_payer']));
    expect(rulesPick('loan repayment history')).toContain('loan_repayments');
  });
});
