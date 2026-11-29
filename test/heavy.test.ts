// A synthetic user of every M-Pesa service (scripts/make-services-fixture.py, invented values): the PDF layout path
// must recover each row and put it in the right category, and the facts must ignore loans, betting and own moves.
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { toItems, pagesToText } from '../src/lib/pdf';
import { parseStatement, statementPeriod, type Txn } from '../src/lib/parse';
import { balanceChain } from '../src/lib/verify';
import { compute, keptPrivate, catOf } from '../src/lib/proof';

const truth = JSON.parse(readFileSync('test/fixtures/stmt-heavy.json', 'utf8'));
let txns: Txn[] = [];
let text = '';
beforeAll(async () => {
  const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync('test/fixtures/stmt-heavy.pdf')), useSystemFonts: true }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) pages.push(toItems(await (await doc.getPage(i)).getTextContent()));
  text = pagesToText(pages);
  txns = parseStatement(text);
}, 60_000);

describe('heavy-services statement (every service, invented values)', () => {
  it('recovers every row with an intact balance chain', () => {
    expect(txns.length).toBe(truth.rows);
    expect(balanceChain(txns).breaks.length).toBe(0);
  });
  it('puts every row in the category of its service', () => {
    const by = new Map(txns.map((t) => [t.code, t]));
    const wrong = truth.truth.filter((r: any) => { const t = by.get(r.receipt); return !t || t.svc !== r.svc || catOf(t) !== r.cat; }).map((r: any) => r.svc);
    expect(wrong).toEqual([]);
    expect(new Set(truth.truth.map((r: any) => r.svc)).size).toBe(truth.services);
  });
  it('regular income = salary + a remittance that arrives every month; Fuliza, Hustler, betting wins and savings never count', () => {
    const p = statementPeriod(text);
    const ctx = { txns, from: p?.from, to: p?.to };
    expect(compute('avg_income', ctx)!.value).toBe(truth.salary + 2500); // the same Global sender sends 2,500 each month: steady support
    expect(compute('regular_payer', ctx)!.value).toBe(truth.salary);
  });
  it('lender preset sees the repayment history across Fuliza, M-Shwari, KCB M-Pesa and Hustler Fund', () => {
    const p = statementPeriod(text);
    const l = compute('loan_repayments', { txns, from: p?.from, to: p?.to })!;
    expect(l.value).toBeGreaterThan(0);
    const repaid = new Set(txns.filter((t) => catOf(t) === 'loan_repay').map((t) => t.svc));
    for (const s of ['fuliza_repay', 'mshwari_repay', 'kcb_repay', 'pb_hustler']) expect(repaid.has(s), s).toBe(true);
  });
  it('kept-private counts include loans, savings and betting', () => {
    const k = keptPrivate(txns);
    expect(k.loans).toBeGreaterThan(12);
    expect(k.savings).toBeGreaterThan(4);
    expect(k.betting).toBeGreaterThanOrEqual(12);
  });
});
