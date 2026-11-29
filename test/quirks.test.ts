import { describe, it, expect } from 'vitest';
import { parseStatement, lastParse } from '../src/lib/parse';
import { balanceChain } from '../src/lib/verify';
import { compute } from '../src/lib/proof';

// Invented rows that copy layout quirks seen on genuine statements (no real names, numbers or amounts).
type R = [string, string, number, number?]; // [stamp, details, signed amount, printed balance override]
function stmt(rows: R[], open = 500) {
  let bal = open, i = 0;
  const lines = rows.map(([ts, det, amt, over]) => {
    bal = Math.round((bal + amt) * 100) / 100;
    const code = `QZX${String(++i).padStart(7, '0')}`;
    const f = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return `${code} ${ts} ${det} Completed ${f(amt)} ${f(over ?? bal)}`;
  });
  return lines.reverse().join('\n'); // newest first, like Safaricom
}
const SAL = 'Salary Payment from 300100 - EXAMPLE BANK LIMITED via API';

describe('genuine-statement quirks (synthetic)', () => {
  it('salary paid through a bank bulk-pay service is income; Offnet B2C is bank money; Pochi payments in are received', () => {
    const t = parseStatement(stmt([
      ['2025-03-03 09:00:00', SAL, 30000],
      ['2025-03-05 10:00:00', 'Offnet B2C Transfer by EXAMPLE WALLET', 900],
      ['2025-03-06 11:00:00', 'Small Business Payment to 0700***111 JANE TESTER', 700],
      ['2025-03-07 12:00:00', 'Promotion Payment from 300200 - EXAMPLE PROMO', 400],
    ]));
    const k = (s: string) => t.find((x) => x.amount === { sal: 30000, off: 900, pochi: 700, promo: 400 }[s])!.kind;
    expect(k('sal')).toBe('business_in');
    expect(k('off')).toBe('bank_in');
    expect(k('pochi')).toBe('received');
    expect(k('promo')).toBe('other');
  });

  it('a reversal printed off the running balance is repaired only when its neighbours prove it', () => {
    const rows: R[] = [
      ['2025-03-03 09:00:00', SAL, 30000],
      ['2025-03-04 09:00:00', 'Pay Utility Reversal by EXAMPLE UTILITY', 250, 9999.5],
      ['2025-03-04 10:00:00', 'Customer Transfer to 0700***222 JOHN TESTER', -1000],
    ];
    const t = parseStatement(stmt(rows));
    expect(lastParse.balancesRepaired).toBe(1);
    expect(balanceChain(t).breaks.length).toBe(0);
    // The same off-chain balance on an ordinary row stays a break.
    const bad: R[] = [rows[0], ['2025-03-04 09:00:00', 'Funds received from 0700***333 MARY TESTER', 250, 9999.5], rows[2]];
    const t2 = parseStatement(stmt(bad));
    expect(lastParse.balancesRepaired).toBe(0);
    expect(balanceChain(t2).breaks.length).toBeGreaterThan(0);
    // And a reversal whose next row does not carry on from the running balance is left alone.
    const t3 = parseStatement(stmt([rows[0], rows[1], ['2025-03-04 10:00:00', 'Customer Transfer to 0700***222 JOHN TESTER', -1000, 77.25]]));
    expect(lastParse.balancesRepaired).toBe(0);
    expect(balanceChain(t3).breaks.length).toBeGreaterThan(0);
  });

  it('month-end salary counts for the month it covers, and "at least" figures round down', () => {
    const rows: R[] = [];
    for (const [m, d] of [['02', '27'], ['03', '28'], ['04', '26'], ['05', '29']]) {
      rows.push([`2025-${m}-${d} 08:00:00`, SAL, 30050]);
      rows.push([`2025-${m}-${d} 12:00:00`, 'Customer Transfer to 0700***222 JOHN TESTER', -29000]);
    }
    rows.push(['2025-06-20 08:00:00', 'Customer Bundle Purchase', -50]);
    const txns = parseStatement(stmt(rows));
    const ctx = { txns, from: '2025-02-27', to: '2025-06-30' };
    expect(compute('income_months', ctx)!.value).toBe(4); // calendar months would read June as zero
    expect(compute('regular_payer', ctx)!.also).toEqual([4, 4]);
    expect(compute('min_income', ctx)!.value).toBe(30000); // 30,050 floors to 30,000, never up to 30,100
  });
});
