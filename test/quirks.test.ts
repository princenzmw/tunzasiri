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
  it('salary paid through a bank bulk-pay service is income; Offnet B2C is bank money; Pochi payments in are sales', () => {
    const t = parseStatement(stmt([
      ['2025-03-03 09:00:00', SAL, 30000],
      ['2025-03-05 10:00:00', 'Offnet B2C Transfer by EXAMPLE WALLET', 900],
      ['2025-03-06 11:00:00', 'Small Business Payment to 0700***111 JANE TESTER', 700],
      ['2025-03-07 12:00:00', 'Promotion Payment from 300200 - EXAMPLE PROMO', 400],
    ]));
    const k = (s: string) => t.find((x) => x.amount === { sal: 30000, off: 900, pochi: 700, promo: 400 }[s])!.kind;
    expect(k('sal')).toBe('business_in');
    expect(k('off')).toBe('bank_in');
    expect(k('pochi')).toBe('business_in'); // Pochi sales: income only if they recur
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

describe('income definition: core income by default, money from people opt-in and net (synthetic)', () => {
  // Three full months: sponsor stipend 20,000 on the 3rd; a friend sends 30,000 and 28,000 goes straight back out.
  const rows: R[] = [];
  for (const m of ['03', '04', '05']) {
    rows.push([`2025-${m}-03 09:00:00`, 'Business Payment from 300300 - EXAMPLE SCHOLARS FUND via API', 20000]);
    rows.push([`2025-${m}-10 09:00:00`, 'Funds received from - 0700***444 PAT TESTER', 30000]);
    rows.push([`2025-${m}-10 18:00:00`, 'Customer Transfer to - 0700***444 PAT TESTER', -28000]);
    rows.push([`2025-${m}-15 12:00:00`, 'Merchant Payment to 400100 - EXAMPLE SHOP', -15000]);
  }
  const txns = parseStatement(stmt(rows, 2000));
  const ctx = { txns, from: '2025-03-01', to: '2025-05-31', rentKES: 10000 };

  it('average income defaults to core (sponsor) income; pass-through money from people does not count', () => {
    expect(compute('avg_income', ctx)!.value).toBe(20000);
    expect(compute('rent_ratio', ctx)!.value).toBe(50);
    expect(compute('regular_payer', ctx)!.value).toBe(20000);
  });
  it('opted in, money from people counts only net of money sent to people, floored at 0', () => {
    expect(compute('avg_income', { ...ctx, countPeople: true })!.value).toBe(22000); // 20,000 + (30,000 − 28,000)
    const out = parseStatement(stmt([
      ['2025-03-03 09:00:00', 'Business Payment from 300300 - EXAMPLE SCHOLARS FUND via API', 20000],
      ['2025-03-10 09:00:00', 'Funds received from - 0700***444 PAT TESTER', 1000],
      ['2025-03-11 09:00:00', 'Customer Transfer to - 0700***555 SAM TESTER', -9000],
    ], 2000));
    expect(compute('avg_income', { txns: out, countPeople: true })!.value).toBe(20000); // sent more than received: adds 0, never subtracts
  });
  it('surplus uses all real money in and out, labelled as such', () => {
    const s = compute('net_flow', ctx)!; // in 50,000 − out (28,000 + fees + 15,000) per month
    expect(s.value).toBeGreaterThan(6000); expect(s.value).toBeLessThan(7100);
    expect(s.display).toMatch(/^All money in exceeded all money out by about KES/);
  });
  it('the M-Pesa recipient list counts full months only, like the rent fact', async () => {
    const { recurringRecipients } = await import('../src/lib/proof');
    const r = recurringRecipients(txns, 10000, ['2025-03', '2025-04']).find((x) => x.kind === 'till')!;
    expect(r.months).toBe(2);
  });
  it('SMS: a transfer from a phone number is a person; a named organisation is core income', async () => {
    const { parseMessage: parseSms } = await import('../src/lib/parse');
    const p = parseSms('QZX0000001 Confirmed.You have received Ksh1,000.00 from PAT TESTER 0700000444 on 3/3/25 at 9:00 AM  New M-PESA balance is Ksh3,000.00.');
    const b = parseSms('QZX0000002 Confirmed.You have received Ksh20,000.00 from EXAMPLE SCHOLARS FUND on 3/3/25 at 9:00 AM  New M-PESA balance is Ksh23,000.00.');
    expect(p?.kind).toBe('received');
    expect(b?.kind).toBe('business_in');
  });
});
