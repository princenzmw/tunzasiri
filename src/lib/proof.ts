// Claims: the ONLY facts a proof can contain. Every value is computed deterministically
// from parsed transactions, so the AI can choose and phrase claims but never invent numbers.
import type { Txn } from './parse';

export type ClaimId =
  | 'period' | 'avg_income' | 'min_income' | 'income_months' | 'regular_payer'
  | 'rent_paid' | 'rent_ratio' | 'avg_end_balance' | 'lowest_balance'
  | 'loan_repayments' | 'savings' | 'net_flow';

export type RequesterId = 'landlord' | 'lender' | 'employer' | 'custom';

export interface Ctx { txns: Txn[]; rentKES?: number; loanKES?: number }
export interface ClaimValue {
  id: ClaimId;
  label: string;
  value: number;          // the headline number
  unit: 'KES' | 'months' | '%' | 'count';
  also: number[];         // other numbers a sentence may legitimately mention
  display: string;        // deterministic wording, safe to share
  displaySw: string;      // the same fact in natural Kiswahili (deterministic, never model-written)
  rows: string[];         // transaction codes the value was computed from (never shared)
  rounding: number;       // values in proofs are rounded to this (KES)
}

export interface ClaimDef { id: ClaimId; label: string; describe: string; needs?: 'rentKES' }
export const CLAIMS: ClaimDef[] = [
  { id: 'period', label: 'Statement period', describe: 'which months the evidence covers' },
  { id: 'avg_income', label: 'Average monthly income', describe: 'average money received per month' },
  { id: 'min_income', label: 'Lowest monthly income', describe: 'income in the weakest month' },
  { id: 'income_months', label: 'Steady income months', describe: 'months where income was at least half the average' },
  { id: 'regular_payer', label: 'Regular income source', describe: 'one payer (name withheld) who paid in most months, e.g. a salary' },
  { id: 'rent_paid', label: 'Rent paid', describe: 'months with a rent payment found', },
  { id: 'rent_ratio', label: 'Rent-to-income', describe: 'the proposed rent as a share of average income', needs: 'rentKES' },
  { id: 'avg_end_balance', label: 'Average month-end balance', describe: 'balance left at the end of each month, averaged' },
  { id: 'lowest_balance', label: 'Lowest balance', describe: 'the lowest balance in the period' },
  { id: 'loan_repayments', label: 'Loan repayments', describe: 'months with a loan repayment found, and the total repaid' },
  { id: 'savings', label: 'Regular savings', describe: 'average saved per month into SACCO or savings accounts' },
  { id: 'net_flow', label: 'Average monthly surplus', describe: 'income minus spending and fees, per month' },
];

export interface Preset { id: RequesterId; label: string; labelSw: string; asks: string; claims: ClaimId[] }
export const PRESETS: Preset[] = [
  { id: 'landlord', label: 'Landlord / agent', labelSw: 'Mwenye nyumba', asks: 'Wants 3–6 months of statements to check you can pay rent.', claims: ['period', 'avg_income', 'income_months', 'rent_paid', 'rent_ratio'] },
  { id: 'lender', label: 'Lender / SACCO', labelSw: 'Mkopeshaji / SACCO', asks: 'Wants statements to judge repayment ability before a loan.', claims: ['period', 'avg_income', 'min_income', 'net_flow', 'avg_end_balance', 'loan_repayments', 'savings'] },
  { id: 'employer', label: 'Employer / HR', labelSw: 'Mwajiri', asks: 'Wants proof of your current pay before an offer.', claims: ['period', 'regular_payer', 'income_months'] },
  { id: 'custom', label: 'Someone else', labelSw: 'Mwingine', asks: 'Describe what they asked for.', claims: ['period', 'avg_income'] },
];

// Strong rent words count on any outgoing payment. Weak words ("agency", "housing") are common in shop names,
// so they count only for Pay Bill payments to the same party in 2+ months (a recurring bill), never agent tills.
export const RENT = /\brent\b|rental|homes|properties|apartments|estate|landlord|nyumba|kodi|caretaker/i;
export const RENT_WEAK = /agency|agencies|housing/i;
const LOAN = /loan|credit|lend|fuliza|mkopo/i;
const SAVE = /sacco|savings|mshwari|lock|mmf|money market|ziidi/i;
const TRANSPORT = /metro|matatu|shuttle|bus|travel|express|coach/i; // matatu SACCOs are fares, not savings
const roundTo = (n: number, r: number) => Math.round(n / r) * r;
export const kes = (n: number) => 'KES ' + Math.round(n).toLocaleString('en-US');
const monthOf = (t: Txn) => t.date?.slice(0, 7) ?? '';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthName = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const MONTHS_SW = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ago', 'Sep', 'Okt', 'Nov', 'Des'];
const monthNameSw = (ym: string) => `${MONTHS_SW[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const isIncome = (t: Txn) => t.direction === 'in' && t.kind === 'received';

export function months(txns: Txn[]): string[] {
  return [...new Set(txns.map(monthOf).filter(Boolean))].sort();
}

function perMonth(txns: Txn[], ms: string[], pick: (t: Txn) => boolean, val: (t: Txn) => number = (t) => t.amount) {
  const m = new Map(ms.map((k) => [k, 0]));
  const rows: string[] = [];
  for (const t of txns) if (pick(t)) { m.set(monthOf(t), (m.get(monthOf(t)) ?? 0) + val(t)); rows.push(t.code); }
  return { totals: ms.map((k) => m.get(k) ?? 0), rows };
}
const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

/** Pay Bill parties whose name has a weak rent word and who were paid in 2+ different months. */
export function recurringWeakRentParties(txns: Txn[]): Set<string> {
  const months = new Map<string, Set<string>>();
  for (const t of txns) if (t.direction === 'out' && t.kind === 'paybill' && RENT_WEAK.test(t.party)) {
    if (!months.has(t.party)) months.set(t.party, new Set());
    months.get(t.party)!.add(monthOf(t));
  }
  return new Set([...months].filter(([, m]) => m.size >= 2).map(([p]) => p));
}

/** Unit of each claim's headline value (lets compact proofs drop it and rebuild it exactly). */
export const UNIT: Record<ClaimId, ClaimValue['unit']> = {
  period: 'months', avg_income: 'KES', min_income: 'KES', income_months: 'months', regular_payer: 'KES',
  rent_paid: 'months', rent_ratio: '%', avg_end_balance: 'KES', lowest_balance: 'KES', loan_repayments: 'months',
  savings: 'KES', net_flow: 'KES',
};

/** Compute one claim. Returns undefined when the data can't support it (never guesses). */
export function compute(id: ClaimId, ctx: Ctx): ClaimValue | undefined {
  const { txns } = ctx;
  const ms = months(txns);
  const n = ms.length;
  if (!n) return undefined;
  const label = CLAIMS.find((c) => c.id === id)!.label;
  const base = { id, label, rounding: 100 } as const;
  const inc = perMonth(txns, ms, isIncome);
  const avgInc = roundTo(avg(inc.totals), 100);
  switch (id) {
    case 'period':
      return { ...base, value: n, unit: 'months', also: [txns.length], rounding: 1, rows: txns.map((t) => t.code),
        display: `${monthName(ms[0])} – ${monthName(ms[n - 1])} (${n} month${n > 1 ? 's' : ''}, ${txns.length} transactions checked)`,
        displaySw: `${monthNameSw(ms[0])} – ${monthNameSw(ms[n - 1])} (miezi ${n}, miamala ${txns.length} imekaguliwa)` };
    case 'avg_income':
      return inc.rows.length ? { ...base, value: avgInc, unit: 'KES', also: [n], rows: inc.rows, display: `${kes(avgInc)} received per month on average over ${n} months`, displaySw: `Wastani wa ${kes(avgInc)} kwa mwezi kwa miezi ${n}` } : undefined;
    case 'min_income': {
      const v = roundTo(Math.min(...inc.totals), 100);
      return inc.rows.length ? { ...base, value: v, unit: 'KES', also: [n], rows: inc.rows, display: `At least ${kes(v)} received in every month`, displaySw: `Angalau ${kes(v)} kila mwezi` } : undefined;
    }
    case 'income_months': {
      const a = avg(inc.totals);
      const k = inc.totals.filter((x) => x > 0 && x >= a / 2).length;
      return inc.rows.length ? { ...base, value: k, unit: 'months', also: [n], rounding: 1, rows: inc.rows, display: `Steady income in ${k} of ${n} months`, displaySw: `Kipato thabiti katika miezi ${k} kati ya ${n}` } : undefined;
    }
    case 'regular_payer': {
      const by = new Map<string, Txn[]>();
      for (const t of txns) if (isIncome(t) && t.party) by.set(t.party, [...(by.get(t.party) ?? []), t]);
      const best = [...by.values()].map((ts) => ({ ts, m: new Set(ts.map(monthOf)).size, total: ts.reduce((s, t) => s + t.amount, 0) }))
        .filter((x) => x.m >= Math.min(2, n)).sort((a, b) => b.m - a.m || b.total - a.total)[0];
      if (!best) return undefined;
      const v = roundTo(best.total / best.m, 100);
      return { ...base, value: v, unit: 'KES', also: [best.m, n], rows: best.ts.map((t) => t.code), display: `One regular payer (name withheld) paid about ${kes(v)} a month, in ${best.m} of ${n} months`, displaySw: `Mlipaji mmoja wa kawaida (jina limefichwa) analipa takriban ${kes(v)} kwa mwezi, katika miezi ${best.m} kati ya ${n}` };
    }
    case 'rent_paid': {
      const weakRecurring = recurringWeakRentParties(txns);
      const isRent = (t: Txn) => t.direction === 'out' && t.kind !== 'withdraw' && t.kind !== 'deposit' && (RENT.test(t.party) || RENT.test(t.account ?? '') ||
        (t.kind === 'paybill' && weakRecurring.has(t.party)) ||
        (!!ctx.rentKES && t.kind === 'paybill' && Math.abs(t.amount - ctx.rentKES) <= ctx.rentKES * 0.05));
      const r = perMonth(txns, ms, isRent);
      const k = r.totals.filter((x) => x > 0).length;
      if (!k) return undefined;
      const v = roundTo(avg(r.totals.filter((x) => x > 0)), 100);
      return { ...base, value: k, unit: 'months', also: [n, v], rounding: 1, rows: r.rows, display: `Rent of about ${kes(v)} paid in ${k} of ${n} months`, displaySw: `Kodi ya takriban ${kes(v)} imelipwa katika miezi ${k} kati ya ${n}` };
    }
    case 'rent_ratio': {
      if (!ctx.rentKES || !avgInc) return undefined;
      const v = Math.round((ctx.rentKES / avgInc) * 100);
      return { ...base, value: v, unit: '%', also: [ctx.rentKES, avgInc], rounding: 1, rows: inc.rows, display: `The proposed rent of ${kes(ctx.rentKES)} is ${v}% of average monthly income`, displaySw: `Kodi inayopendekezwa ya ${kes(ctx.rentKES)} ni ${v}% ya wastani wa kipato cha kila mwezi` };
    }
    case 'avg_end_balance': {
      const ends = ms.map((m) => [...txns].reverse().find((t) => monthOf(t) === m && t.balance != null)?.balance).filter((b): b is number => b != null);
      if (!ends.length) return undefined;
      const v = roundTo(avg(ends), 100);
      return { ...base, value: v, unit: 'KES', also: [n], rows: txns.filter((t) => t.balance != null).map((t) => t.code), display: `${kes(v)} left at month-end on average`, displaySw: `Wastani wa ${kes(v)} unabaki mwishoni mwa mwezi` };
    }
    case 'lowest_balance': {
      const bs = txns.filter((t) => t.balance != null);
      if (!bs.length) return undefined;
      const v = roundTo(Math.min(...bs.map((t) => t.balance!)), 100);
      return { ...base, value: v, unit: 'KES', also: [], rows: bs.map((t) => t.code), display: `Balance never fell below about ${kes(v)}`, displaySw: `Salio halikushuka chini ya takriban ${kes(v)}` };
    }
    case 'loan_repayments': {
      const r = perMonth(txns, ms, (t) => t.direction === 'out' && (t.tag === 'loan_repayment' || LOAN.test(t.party) || LOAN.test(t.account ?? '')));
      const k = r.totals.filter((x) => x > 0).length;
      if (!k) return undefined;
      const total = roundTo(r.totals.reduce((a, b) => a + b, 0), 100);
      return { ...base, value: k, unit: 'months', also: [n, total], rounding: 1, rows: r.rows, display: `Loan repayments made in ${k} of ${n} months (${kes(total)} in total)`, displaySw: `Malipo ya mkopo yalifanywa katika miezi ${k} kati ya ${n} (jumla ${kes(total)})` };
    }
    case 'savings': {
      const r = perMonth(txns, ms, (t) => t.direction === 'out' && (t.tag === 'savings' || (!LOAN.test(t.party) && !TRANSPORT.test(t.party) && (SAVE.test(t.party) || SAVE.test(t.account ?? '')))));
      if (!r.rows.length) return undefined;
      const v = roundTo(avg(r.totals), 100);
      return { ...base, value: v, unit: 'KES', also: [n, r.totals.filter((x) => x > 0).length], rows: r.rows, display: `About ${kes(v)} saved per month (SACCO / savings)`, displaySw: `Takriban ${kes(v)} huwekwa akiba kwa mwezi (SACCO / akiba)` };
    }
    case 'net_flow': {
      const inn = perMonth(txns, ms, (t) => t.direction === 'in');
      const out = perMonth(txns, ms, (t) => t.direction === 'out', (t) => t.amount + t.fee);
      const v = roundTo(avg(inn.totals.map((x, i) => x - out.totals[i])), 100);
      return { ...base, value: v, unit: 'KES', also: [n, Math.abs(v)], rows: [...inn.rows, ...out.rows], display: v >= 0 ? `Income exceeded spending by about ${kes(v)} per month` : `Spending exceeded income by about ${kes(-v)} per month`,
        displaySw: v >= 0 ? `Kipato kilizidi matumizi kwa takriban ${kes(v)} kwa mwezi` : `Matumizi yalizidi kipato kwa takriban ${kes(-v)} kwa mwezi` };
    }
  }
}

export function computeAll(ids: ClaimId[], ctx: Ctx): ClaimValue[] {
  return [...new Set(ids)].map((id) => compute(id, ctx)).filter((c): c is ClaimValue => !!c);
}

/** What stays private: counted (never named) so the user sees what minimisation saved them. */
export function keptPrivate(txns: Txn[]) {
  const c = (re: RegExp) => txns.filter((t) => t.direction === 'out' && (re.test(t.party) || re.test(t.account ?? ''))).length;
  return {
    counterparties: new Set(txns.map((t) => t.party).filter(Boolean)).size,
    personalTransfers: txns.filter((t) => t.kind === 'sent').length + txns.filter((t) => t.kind === 'received' && /\s\d|\*/.test(t.raw) && !/ltd|limited|company|plc/i.test(t.party)).length,
    health: c(/clinic|hospital|pharm|chemist|medical|dental/i),
    religion: c(/church|mosque|tithe|offering|parish|temple/i),
    betting: c(/sportpesa|betika|odibets|mozzart|betway|1xbet|shabiki|bet\b/i),
    loans: c(LOAN),
    transactions: txns.length,
  };
}

/** Rules fallback for "Someone else": keyword → claims. Used only when Gemini Nano is unavailable. */
export function rulesPick(request: string, rentKES?: number): ClaimId[] {
  const r = request.toLowerCase();
  const ids: ClaimId[] = ['period'];
  if (/income|salary|earn|pay|mshahara|kipato/.test(r)) ids.push('avg_income', 'income_months');
  if (/salary|employ|job|kazi|mshahara/.test(r)) ids.push('regular_payer');
  if (/rent|kodi|nyumba|house|caretaker|housing/.test(r)) ids.push('rent_paid', ...(rentKES ? (['rent_ratio'] as ClaimId[]) : []));
  if (/loan|credit|mkopo|repay|sacco/.test(r)) ids.push('loan_repayments', 'net_flow', 'min_income');
  if (/balance|savings|akiba|save/.test(r)) ids.push('avg_end_balance', 'savings');
  if (ids.length === 1) ids.push('avg_income');
  return ids;
}
