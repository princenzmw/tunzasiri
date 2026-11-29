// Safaricom full-statement layout: synthetic multi-page PDFs that copy the public layout (no real statement is used).
// Built by scripts/make-statement-fixture.py: page headers, a page-1 SUMMARY table, wrapped Details, charge rows with
// their own balance, Fuliza draws sharing a receipt, auto repayments, M-Shwari, Pochi, reversals and a Failed row.
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { toItems, pagesToText, lastLayout } from '../src/lib/pdf';
import { parseStatement, parseAny, lastParse, statementPeriod, classify, type Txn } from '../src/lib/parse';
import { balanceChain, breakKind, checkSentence } from '../src/lib/verify';
import { compute, computeAll, CLAIMS, typicalFor, recurringRecipients, fullMonths, isIncome, reconciles } from '../src/lib/proof';

type Persona = 'student' | 'renter' | 'saver';
const ALL: Persona[] = ['student', 'renter', 'saver'];
const text: Record<Persona, string> = { student: '', renter: '', saver: '' };
const truth = (p: Persona) => JSON.parse(readFileSync(`test/fixtures/stmt-${p}.json`, 'utf8'));
const layout: Record<string, any> = {};

beforeAll(async () => {
  const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.mjs');
  for (const p of ALL) {
    const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(`test/fixtures/stmt-${p}.pdf`)), useSystemFonts: true }).promise;
    const pages = [];
    for (let i = 1; i <= doc.numPages; i++) pages.push(toItems(await (await doc.getPage(i)).getTextContent()));
    text[p] = pagesToText(pages);
    layout[p] = { ...lastLayout };
  }
}, 60_000);

describe('PDF layout reader (x/y positions → columns)', () => {
  for (const p of ALL) {
    it(`${p}: every row recovered, headers, summary and footers dropped`, () => {
      const t = truth(p);
      expect(layout[p].mode).toBe('layout');
      expect(layout[p].anchors).toBe(t.rows);
      expect(layout[p].pages).toBeGreaterThan(4);
      expect(layout[p].columnHeaderPages).toBe(layout[p].pages);
      expect(layout[p].summaryLines).toBeGreaterThan(0);
      expect(layout[p].footerLines).toBeGreaterThanOrEqual(layout[p].pages);
      expect(statementPeriod(text[p])).toEqual({ from: t.period[0], to: t.period[1] });
      expect(text[p]).not.toMatch(/SUMMARY|Disclaimer|Verification Code|Page \d+ of/i);
      expect(text[p]).toMatch(/Original conversation ID|Customer Transfer of Funds Charge/); // wrapped Details joined
    });
  }
});

describe('statement parser', () => {
  for (const p of ALL) {
    it(`${p}: 0 balance-chain breaks, failed row skipped, charges and shared receipts kept`, () => {
      const t = truth(p);
      const tx = parseStatement(text[p]);
      const ch = balanceChain(tx);
      expect(ch.breaks).toEqual([]);
      expect(lastParse).toMatchObject({ rows: t.rows, completed: t.completed, skippedStatus: t.failed, chargesFolded: t.charges, chargesAlone: 0, sharedReceipts: t.fuliza_draws, noBalance: 0, source: 'columns' });
      expect(tx.filter((x) => x.kind === 'loan_in').length).toBe(t.fuliza_draws);
      expect(tx[tx.length - 1].balance).toBeCloseTo(t.last_balance, 2);
      expect(reconciles(tx)).toBe(true);
      const b2c = tx.filter((x) => x.kind === 'business_in').reduce((s, x) => s + x.amount, 0);
      expect(b2c).toBe(t.income_b2c);
    });
  }
  it('rows come out oldest first even though the statement is newest first', () => {
    const tx = parseStatement(text.student);
    for (let i = 1; i < tx.length; i++) expect(`${tx[i].date}${tx[i].time ?? ''}` >= `${tx[i - 1].date}${tx[i - 1].time ?? ''}`).toBe(true);
  });
});

describe('classifying Details (direction always from the Paid In / Withdrawn column)', () => {
  const c = (d: string, dir: 'in' | 'out') => classify(d, dir).kind;
  it('inflows that read like outflows are still inflows', () => {
    expect(c('OverDraft of Credit Party', 'in')).toBe('loan_in');
    expect(c('M-Shwari Withdraw', 'in')).toBe('savings_in');
    expect(c('Business Payment from 303030 - MASTERCARD FOUNDATION SCHOLARS PROGRAM via API. Original conversation ID is AG_2026', 'in')).toBe('business_in');
    expect(c('Salary Payment from 509876 - ACME LTD via API', 'in')).toBe('business_in');
    expect(c('Funds received from - 0712****89 JANE WANJIKU', 'in')).toBe('received');
    expect(c('Deposit of Funds at Agent Till 123456 - MAMA PIMA', 'in')).toBe('deposit');
    expect(c('Reversal', 'in')).toBe('reversal');
  });
  it('outflows', () => {
    expect(c('OD Loan Repayment to 232323 - M-PESA Overdraw', 'out')).toBe('loan_repay');
    expect(c('M-Shwari Deposit', 'out')).toBe('savings_out');
    expect(c('Customer Payment to Small Business to - 0722****11 ANNE', 'out')).toBe('till');
    expect(c('Merchant Payment Online to 5432100 - NAIVAS', 'out')).toBe('till');
    expect(c('Pay Bill Online to 888880 - KPLC PREPAID Acc. 1234', 'out')).toBe('paybill');
    expect(c('Customer Withdrawal At Agent Till 123456 - MAMA PIMA', 'out')).toBe('withdraw');
    expect(c('Customer Transfer to - 0711****22 SAMUEL NDUNG U', 'out')).toBe('sent');
    expect(c('Airtime Purchase', 'out')).toBe('airtime');
    expect(c('Customer Transfer of Funds Charge', 'out')).toBe('charge');
  });
  it('party names drop phone prefixes, "via API" tails and move "Acc." into the account', () => {
    const r = classify('Pay Bill Online to 888880 - KPLC PREPAID Acc. 1234', 'out');
    expect(r).toMatchObject({ party: 'KPLC PREPAID', account: '1234' });
    expect(classify('Business Payment from 1 - USIU-A MEAL ALLOWANCE via API. Original conversation ID is X', 'in').party).toBe('USIU-A MEAL ALLOWANCE');
  });
  it('flat pasted text: an unsigned single amount still gets its direction from the sign', () => {
    const flat = ['Statement Period: 01 Oct 2026 - 31 Oct 2026',
      'SKB1C2D3E4 2026-10-02 08:00:00 OverDraft of Credit Party Completed 500.00 520.00',
      'SKB1C2D3E5 2026-10-02 08:00:00 Pay Bill Online to 888880 - KPLC Acc. 9 Completed -500.00 20.00',
      'SKB1C2D3E6 2026-10-03 09:00:00 Customer Transfer to - 0711****22 ANNE Failed -10.00 20.00'].reverse().join('\n');
    const tx = parseStatement(flat);
    expect(tx.map((x) => [x.kind, x.direction])).toEqual([['loan_in', 'in'], ['paybill', 'out']]);
    expect(balanceChain(tx).breaks).toEqual([]);
  });
});

describe('income and surplus count genuine money only', () => {
  const ctxOf = (p: Persona) => { const tx = parseAny(text[p]); const per = statementPeriod(text[p])!; return { txns: tx, from: per.from, to: per.to }; };
  it('student: B2C meal allowance + stipend and family sends; Fuliza, M-Shwari, reversals and deposits are not income', () => {
    const ctx = ctxOf('student');
    const inc = ctx.txns.filter((t) => isIncome(t));
    expect(new Set(inc.map((t) => t.kind))).toEqual(new Set(['business_in'])); // money from people is opt-in
    const fm = fullMonths(ctx.txns, ctx.from, ctx.to);
    expect(fm.partial).toEqual(['2026-01']); // 28–31 Jan is an edge month, not a KES 0 month
    expect(fm.full.length).toBe(10);
    const avg = compute('avg_income', ctx)!.value, min = compute('min_income', ctx)!.value;
    expect(avg).toBeGreaterThanOrEqual(35000); expect(avg).toBeLessThan(45000);
    expect(min).toBeGreaterThanOrEqual(35000);
    expect(compute('income_months', ctx)).toMatchObject({ value: 10, also: [10] });
    const reg = compute('regular_payer', ctx)!;
    expect(reg.value).toBe(20000); expect(reg.also).toEqual([10, 10]);
    const surplus = compute('net_flow', ctx)!.value;
    expect(Math.abs(surplus)).toBeLessThan(avg); // never the absurd -84k of a misread statement
    expect(compute('rent_paid', ctx)).toBeUndefined(); // a student who never pays rent gets no rent fact
    expect(compute('min_end_balance', ctx)!.value).toBeGreaterThanOrEqual(0);
  });
  it('cash deposits count only when the user opts in', () => {
    const ctx = ctxOf('student');
    expect(compute('avg_income', { ...ctx, countDeposits: true })!.value).toBeGreaterThan(compute('avg_income', ctx)!.value);
  });
  it('lender: borrowing Fuliza with repayments reports repayments; no loans says so plainly', () => {
    const ctx = ctxOf('renter');
    expect(compute('loan_repayments', ctx)!.value).toBeGreaterThan(0);
    const clean = ctx.txns.filter((t) => !['loan_in', 'loan_repay'].includes(t.kind));
    const none = compute('loan_repayments', { ...ctx, txns: clean })!;
    expect(none).toMatchObject({ value: 0 });
    expect(none.display).toMatch(/^No loans or loan repayments found/);
  });
  it('lender, real layout with no loans at all: "No loans or loan repayments found in 3 months"', () => {
    const ctx = ctxOf('saver');
    expect(ctx.txns.some((t) => t.kind === 'loan_in' || t.kind === 'loan_repay')).toBe(false);
    expect(compute('loan_repayments', ctx)!.display).toBe('No loans or loan repayments found in 3 months (Fuliza, M-Shwari, KCB M-Pesa, Hustler Fund, app and device lenders)');
    const lender = typicalFor('lender', {});
    const have = new Set(computeAll(lender, ctx).map((c) => c.id));
    expect(lender.filter((id) => !have.has(id))).toEqual(['savings']); // the saver uses no savings product
  });
});

describe('rent is user-confirmed, never guessed', () => {
  const ctxOf = (p: Persona) => { const tx = parseAny(text[p]); const per = statementPeriod(text[p])!; return { txns: tx, from: per.from, to: per.to, rentKES: 15000 }; };
  it('(a) M-Pesa: the ranked list puts the monthly recipient first; the proof names no one', () => {
    const ctx = ctxOf('renter');
    const list = recurringRecipients(ctx.txns, 15000);
    expect(list[0]).toMatchObject({ party: 'SAMUEL NDUNG U', months: 6, typical: 15000 });
    const r = compute('rent_paid', { ...ctx, rentMode: 'mpesa', rentParties: [list[0].key] })!;
    expect(r.display).toBe('Rent of about KES 15,000 to the same recipient (chosen by me) in 6 of 6 months');
    expect(r.declared).toBeUndefined();
  });
  it('(b) paid by a sponsor: a declared fact, badged "declared", never "verified"', () => {
    const ctx = ctxOf('student');
    const d = compute('rent_declared', { ...ctx, rentMode: 'third_party' })!;
    expect(d.declared).toBe(true);
    expect(d.display).toMatch(/third party .* not via my M-Pesa \(declared by me\)/);
    expect(checkSentence(d, '', []).badge).toBe('declared');
    expect(typicalFor('landlord', { rentMode: 'third_party' })).toContain('rent_declared');
  });
  it('(c) first-time renter: no rent fact; the preset shifts to affordability', () => {
    const t = typicalFor('landlord', { rentMode: 'first_time' });
    expect(t).not.toContain('rent_paid');
    expect(t).toContain('net_flow');
    expect(t).toContain('min_end_balance');
  });
  it('income source is declared, with the regular-sender count computed', () => {
    const ctx = ctxOf('student');
    const s = compute('income_source', { ...ctx, incomeLabel: 'sponsor' })!;
    expect(s.display).toBe('Main income: Sponsor / scholarship (declared by me); from 1 regular sender in 10 of 10 months');
    expect(s.displaySw).toMatch(/Mfadhili \/ ufadhili wa masomo/);
    expect(compute('income_source', { ...ctx, incomeLabel: 'stipend' as any })!.display).toBe(s.display); // old value still maps
    expect(s.declared).toBe(true);
  });
  it('every preset still has facts for someone with no rent or loan history', () => {
    const ctx = { ...ctxOf('student') };
    const have = new Set(computeAll(CLAIMS.map((c) => c.id), ctx).map((c) => c.id));
    for (const id of ['landlord', 'lender', 'employer'] as const) expect(typicalFor(id, {}).filter((x) => have.has(x)).length).toBeGreaterThanOrEqual(3);
  });
});

describe('chain breaks: reader limit versus an edit', () => {
  it('one or two breaks read as a possible edit; many read as rows we could not fully read', () => {
    expect(breakKind(0, 900)).toBe('none');
    expect(breakKind(1, 900)).toBe('edited');
    expect(breakKind(2, 900)).toBe('edited');
    expect(breakKind(65, 900)).toBe('unread');
    expect(breakKind(3, 900)).toBe('unread');
  });
  it('a changed amount in the real layout is caught', () => {
    const lines = text.renter.split('\n');
    const i = lines.findIndex((l) => /Salary Payment/.test(l));
    lines[i] = lines[i].replace(/52,000\.00/, '92,000.00');
    const ch = balanceChain(parseStatement(lines.join('\n')));
    expect(ch.breaks.length).toBeGreaterThan(0);
    expect(breakKind(ch.breaks.length, ch.checked)).toBe('edited');
  });
});

void (0 as unknown as Txn);
