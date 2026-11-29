// Claims: the ONLY facts a proof can contain. Every value is computed deterministically
// from parsed transactions, so the AI can choose and phrase claims but never invent numbers.
import type { Txn } from './parse';
import { categoryOf, type Category } from './services';
import { holderText, type Holder } from './holder';

export type ClaimId =
  | 'period' | 'account_holder' | 'avg_income' | 'min_income' | 'income_months' | 'regular_payer' | 'income_source'
  | 'rent_paid' | 'rent_declared' | 'rent_ratio' | 'min_end_balance' | 'avg_end_balance' | 'lowest_balance'
  | 'loan_repayments' | 'savings' | 'net_flow' | 'other_income' | 'income_declared';

export type RequesterId = 'landlord' | 'lender' | 'employer' | 'custom';
export type RentMode = 'mpesa' | 'third_party' | 'first_time';
export type IncomeLabel = 'salary' | 'sponsor' | 'business' | 'family' | 'other';
/** Older builds used 'stipend' for the sponsor option: map it so saved choices and old inputs still work. */
export const normIncomeLabel = (v?: string): IncomeLabel | undefined => (v === 'stipend' ? 'sponsor' : (v as IncomeLabel) || undefined);
export const INCOME_LABELS: Record<IncomeLabel, { en: string; sw: string }> = {
  salary: { en: 'Salary', sw: 'Mshahara' }, sponsor: { en: 'Sponsor / scholarship', sw: 'Mfadhili / ufadhili wa masomo' },
  business: { en: 'Business', sw: 'Biashara' }, family: { en: 'Family support', sw: 'Msaada wa familia' }, other: { en: 'Other', sw: 'Nyingine' },
};

export interface Ctx {
  txns: Txn[]; rentKES?: number; loanKES?: number;
  /** Statement period from the PDF header; partial first/last months are left out of monthly figures. */
  from?: string; to?: string;
  /** Rent is user-confirmed, never guessed: how the user pays it, and which recurring recipient(s) they ticked. */
  rentMode?: RentMode; rentParties?: string[];
  /** Declared by the user (not computed): what their main income is. */
  incomeLabel?: IncomeLabel;
  /** Optional: count cash deposits at agents / transfers from banks / money from people as income (off by default). */
  countDeposits?: boolean; countBank?: boolean; countPeople?: boolean;
  /** Optional: add one-off payments (non-recurring business payments, promotions) to income (off by default). */
  countOneOff?: boolean;
  /** Declared by the user: their own monthly income figure. Shown beside the computed figure, never instead of it. */
  declaredIncome?: number;
  /** Masked account holder from the statement header (never the raw name or number). */
  holder?: Holder;
}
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
  /** Stated by the user, not computed from the statement: shown as "Declared by me", never as verified. */
  declared?: boolean;
}

export interface ClaimDef { id: ClaimId; label: string; describe: string; needs?: 'rentKES' | 'rentChoice' | 'declared'; userConfirmed?: boolean }
export const CLAIMS: ClaimDef[] = [
  { id: 'period', label: 'Statement period', describe: 'which months the evidence covers' },
  { id: 'account_holder', label: 'Account holder', describe: 'the masked name and phone printed on the statement header' },
  { id: 'avg_income', label: 'Average monthly income', describe: 'average regular income per full month: salary, stipend, sponsor or business payers who paid in at least 6 of 10 months' },
  { id: 'min_income', label: 'Lowest monthly income', describe: 'income in the weakest full month' },
  { id: 'income_months', label: 'Steady income months', describe: 'full months with income of at least 60% of the usual month' },
  { id: 'regular_payer', label: 'Regular income source', describe: 'one sender (name withheld) who paid in most months, e.g. a salary or stipend' },
  { id: 'income_source', label: 'Income source', describe: 'what the main income is, declared by the user', needs: 'declared', userConfirmed: true },
  { id: 'rent_paid', label: 'Rent paid', describe: 'rent to a recipient the user confirmed, months paid', needs: 'rentChoice', userConfirmed: true },
  { id: 'rent_declared', label: 'Rent paid by someone else', describe: 'rent paid by a sponsor, parent or employer, declared by the user', needs: 'declared', userConfirmed: true },
  { id: 'rent_ratio', label: 'Rent-to-income', describe: 'the proposed rent as a share of average income', needs: 'rentKES' },
  { id: 'min_end_balance', label: 'Lowest month-end balance', describe: 'the smallest balance left at the end of a full month (cushion)' },
  { id: 'avg_end_balance', label: 'Average month-end balance', describe: 'balance left at the end of each full month, averaged' },
  { id: 'lowest_balance', label: 'Lowest balance', describe: 'the lowest balance at any moment in the period' },
  { id: 'loan_repayments', label: 'Loan repayments', describe: 'Fuliza, M-Shwari, KCB M-Pesa or other loan repayments, or none found' },
  { id: 'savings', label: 'Regular savings', describe: 'average moved per month into savings (M-Shwari, SACCO, Lock Savings)' },
  { id: 'net_flow', label: 'Average monthly surplus', describe: 'all money in minus all money out per full month (loans, own savings moves and reversals left out)' },
  { id: 'other_income', label: 'Other money in', describe: 'one-off payments and net money from people, not counted as regular income' },
  { id: 'income_declared', label: 'Declared monthly income', describe: 'the monthly income the user states, checked against the regular income computed from the statement', needs: 'declared', userConfirmed: true },
];
export const USER_CONFIRMED = new Set(CLAIMS.filter((c) => c.userConfirmed).map((c) => c.id));

export interface Preset { id: RequesterId; label: string; labelSw: string; asks: string; claims: ClaimId[] }
export const PRESETS: Preset[] = [
  { id: 'landlord', label: 'Landlord / agent', labelSw: 'Mwenye nyumba', asks: 'Wants 3–6 months of statements to check you can pay rent.', claims: ['period', 'avg_income', 'income_months', 'min_end_balance', 'rent_ratio'] },
  { id: 'lender', label: 'Lender / SACCO', labelSw: 'Mkopeshaji / SACCO', asks: 'Wants statements to judge repayment ability before a loan.', claims: ['period', 'avg_income', 'min_income', 'net_flow', 'min_end_balance', 'loan_repayments', 'savings'] },
  { id: 'employer', label: 'Employer / HR', labelSw: 'Mwajiri', asks: 'Wants proof of your current pay before an offer.', claims: ['period', 'regular_payer', 'income_months'] },
  { id: 'custom', label: 'Someone else', labelSw: 'Mwingine', asks: 'Describe what they asked for.', claims: ['period'] },
];

/**
 * The facts a requester typically needs, adjusted for the user's situation: rent history only when the user
 * confirmed it, a declared third-party rent when rent is paid for them, affordability (surplus) for first-time
 * renters, and the declared income source whenever the user stated one.
 */
export function typicalFor(id: RequesterId, ctx: Pick<Ctx, 'rentMode' | 'rentParties' | 'incomeLabel' | 'declaredIncome'>): ClaimId[] {
  const base = [...PRESETS.find((p) => p.id === id)!.claims];
  if (id === 'landlord') {
    if (ctx.rentMode === 'mpesa' && ctx.rentParties?.length) base.push('rent_paid');
    if (ctx.rentMode === 'third_party') base.push('rent_declared');
    if (ctx.rentMode === 'first_time') base.push('net_flow');
  }
  if (ctx.incomeLabel && id !== 'custom') base.push('income_source');
  if (ctx.declaredIncome && ctx.declaredIncome > 0 && id !== 'custom') base.push('income_declared');
  return base;
}

const LOAN = /loan|credit|lend|fuliza|mkopo|tala|branch|zenka|okash|hustler fund/i;
const SAVE = /sacco|savings|mshwari|m-shwari|lock|mmf|money market|ziidi/i;
const TRANSPORT = /metro|matatu|shuttle|bus|travel|express|coach/i; // matatu SACCOs are fares, not savings
const roundTo = (n: number, r: number) => Math.round(n / r) * r;
/** "At least" / "never below" claims round down, so the rounded figure is never more than the statement shows. */
const floorTo = (n: number, r: number) => Math.floor(n / r + 1e-9) * r;
export const kes = (n: number) => 'KES ' + Math.round(n).toLocaleString('en-US');
const monthOf = (t: Txn) => t.date?.slice(0, 7) ?? '';
/**
 * Pay month for income: money that lands on the 25th or later counts for the next month, when the statement covers it.
 * Salaries and stipends for March often arrive on 26–28 February; calendar months would read Feb as double and March as zero.
 */
const payMonthOf = (t: Txn, all: string[]) => {
  const m = monthOf(t);
  if (!m || Number(t.date!.slice(8, 10)) < 25) return m;
  const y = Number(m.slice(0, 4)), mo = Number(m.slice(5, 7));
  const nx = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
  return all.includes(nx) ? nx : m;
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthName = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const MONTHS_SW = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ago', 'Sep', 'Okt', 'Nov', 'Des'];
const monthNameSw = (ym: string) => `${MONTHS_SW[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;

/** What a row's money is (services.ts), with confirmed extra-product tags taking precedence. */
export function catOf(t: Txn): Category {
  if (t.tag === 'income') return 'income';
  if (t.tag === 'loan') return 'loan_in';
  if (t.tag === 'loan_repayment') return 'loan_repay';
  if (t.tag === 'savings') return t.direction === 'in' ? 'savings_in' : 'savings_out';
  return categoryOf(t);
}
/**
 * Income candidate: salary, stipend, employer, sponsor, business (B2C) payments and Pochi / till sales; cash deposits and
 * bank money only when opted in. Whether it COUNTS by default depends on recurrence (see incomeSources).
 * Never Fuliza or any loan, own savings, reversals, betting winnings or Bonga points.
 */
export function isIncome(t: Txn, ctx?: Pick<Ctx, 'countDeposits' | 'countBank'>): boolean {
  if (t.direction !== 'in') return false;
  const c = catOf(t);
  if (c === 'income') return true;
  if (c === 'self_in') return t.kind === 'deposit' ? !!ctx?.countDeposits : !!ctx?.countBank;
  return false;
}
/** Money from people (Send Money, remittances) and to people: people money only counts net of what went back. */
const isFromPerson = (t: Txn) => t.direction === 'in' && catOf(t) === 'person_in';
const isToPerson = (t: Txn) => t.direction === 'out' && t.kind === 'sent' && catOf(t) === 'spend';
/** Real money in for the surplus: everything except loans, own savings moves, reversals and points. */
export function isInflow(t: Txn): boolean {
  return t.direction === 'in' && !['loan_in', 'savings_in', 'reversal', 'other'].includes(catOf(t));
}
/** Real money out for the surplus: spending, charges and moves to the user's own bank (mirror of bank money in). */
const isOutflow = (t: Txn) => t.direction === 'out' && ['spend', 'charge', 'self_out'].includes(catOf(t));
/** Spending: money that left for good. Own savings and bank moves, loan movements and reversals are not spending. */
export function isSpending(t: Txn): boolean {
  return t.direction === 'out' && ['spend', 'charge'].includes(catOf(t));
}

export function months(txns: Txn[]): string[] {
  return [...new Set(txns.map(monthOf).filter(Boolean))].sort();
}

/** Months the statement covers for at least ~3 weeks. Edge months with a few days (28 Jan → 31 Jan) would read as KES 0. */
export function fullMonths(txns: Txn[], from?: string, to?: string): { all: string[]; full: string[]; partial: string[] } {
  const all = months(txns);
  if (!all.length) return { all, full: all, partial: [] };
  const dates = txns.map((t) => t.date).filter(Boolean).sort() as string[];
  const f = from ?? dates[0], l = to ?? dates[dates.length - 1];
  const days = (ym: string) => new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0).getDate();
  const cover = (ym: string) => {
    const n = days(ym);
    const a = f.slice(0, 7) === ym ? Number(f.slice(8, 10)) : 1;
    const b = l.slice(0, 7) === ym ? Number(l.slice(8, 10)) : n;
    return (b - a + 1) / n;
  };
  const partial = all.filter((m) => cover(m) < 0.75); // under ~3 weeks covered: an edge month that would read as a weak month
  const full = all.filter((m) => !partial.includes(m));
  return full.length >= 2 ? { all, full, partial } : { all, full: all, partial: [] };
}

function perMonth(txns: Txn[], ms: string[], pick: (t: Txn) => boolean, val: (t: Txn) => number = (t) => t.amount, mOf: (t: Txn) => string = monthOf) {
  const m = new Map(ms.map((k) => [k, 0]));
  const rows: string[] = [];
  for (const t of txns) { const k = mOf(t); if (m.has(k) && pick(t)) { m.set(k, (m.get(k) ?? 0) + val(t)); rows.push(t.code); } }
  return { totals: ms.map((k) => m.get(k) ?? 0), rows };
}
const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0; };

/** Who a payment went to, as one key (Pay Bill keeps its account: "rent" and "water" to one agency differ). */
export const partyKey = (t: Txn) => `${t.kind === 'paybill' ? 'paybill' : t.kind === 'till' ? 'till' : 'person'}|${(t.party || '').toUpperCase()}|${t.kind === 'paybill' ? (t.account ?? '').toUpperCase() : ''}`;

const rentLike = (r: { kind: string; count: number; months: number }) => (r.count <= r.months * 1.5 ? 2 : 0) + (r.kind !== 'till' ? 1 : 0);
/** Recurring outgoing recipients (2+ months), most regular first: the candidates the user may confirm as rent. */
export function recurringRecipients(txns: Txn[], rentKES?: number, onlyMonths?: string[]) {
  const by = new Map<string, Txn[]>();
  // onlyMonths: the full months, so "6 of 10 months" in the list matches the rent fact (partial edge months left out).
  for (const t of txns) if (t.direction === 'out' && ['sent', 'paybill', 'till'].includes(t.kind) && t.party && (!onlyMonths || onlyMonths.includes(monthOf(t)))) by.set(partyKey(t), [...(by.get(partyKey(t)) ?? []), t]);
  return [...by].map(([key, ts]) => {
    const perM = new Map<string, number>();
    for (const t of ts) perM.set(monthOf(t), (perM.get(monthOf(t)) ?? 0) + t.amount);
    const typical = median([...perM.values()]);
    return { key, kind: ts[0].kind, party: ts[0].party, account: ts[0].account, months: perM.size, typical, count: ts.length };
  }).filter((r) => r.months >= 2 && r.typical >= 1000)
    // Rent-like first: about one payment a month to a person or Pay Bill, then the most months, then closest to the rent.
    .sort((a, b) => rentLike(b) - rentLike(a) || b.months - a.months || (rentKES ? Math.abs(a.typical - rentKES) - Math.abs(b.typical - rentKES) : b.typical - a.typical))
    .slice(0, 8);
}

/** A payer is RECURRING when they paid in at least 60% of the full months (6 of 10), with steady amounts. */
export const RECUR_SHARE = 0.6;
export interface Source { key: string; person: boolean; per: number[]; rows: string[]; months: number; total: number; recurring: boolean }

/**
 * Every income source, per pay month. Business payers (salary, stipend, sponsor, client) and people are grouped by
 * name; a person's months are NET of money sent back to that same person, so money passed through never counts.
 * Recurring = paid in >= 60% of full months AND those months' amounts sit within 0.5x-2x of the usual (median) month.
 */
export function incomeSources(txns: Txn[], ms: string[], all: string[]): Source[] {
  const pm = (t: Txn) => payMonthOf(t, all);
  const need = Math.max(ms.length <= 2 ? ms.length : 2, Math.ceil(ms.length * RECUR_SHARE));
  const by = new Map<string, { person: boolean; ts: Txn[] }>();
  for (const t of txns) {
    if (!ms.includes(pm(t))) continue;
    const c = catOf(t);
    if (t.direction !== 'in' || (c !== 'income' && c !== 'person_in')) continue;
    const key = (t.party || t.svc || 'unknown').toUpperCase();
    const g = by.get(key) ?? { person: c === 'person_in', ts: [] };
    g.ts.push(t); by.set(key, g);
  }
  return [...by].map(([key, g]) => {
    const per = ms.map(() => 0);
    for (const t of g.ts) per[ms.indexOf(pm(t))] += t.amount;
    const rows = g.ts.map((t) => t.code);
    if (g.person) for (const t of txns) if (isToPerson(t) && (t.party || '').toUpperCase() === key && ms.includes(pm(t))) { per[ms.indexOf(pm(t))] -= t.amount; rows.push(t.code); }
    for (let i = 0; i < per.length; i++) per[i] = Math.max(0, per[i]);
    const pos = per.filter((x) => x > 0);
    const med = median(pos);
    const steady = pos.filter((x) => x >= med * 0.5 && x <= med * 2).length;
    return { key, person: g.person, per, rows, months: pos.length, total: pos.reduce((a, b) => a + b, 0), recurring: pos.length >= need && steady >= need };
  }).sort((a, b) => b.months - a.months || b.total - a.total);
}

/** Income split per pay month: regular (recurring sources), one-off business money, net money from other people, opted-in own money. */
export function incomeBreakdown(txns: Txn[], ms: string[], all: string[], ctx: Ctx) {
  const pm = (t: Txn) => payMonthOf(t, all);
  const src = incomeSources(txns, ms, all);
  let rec = src.filter((x) => x.recurring);
  // No single payer recurs (e.g. a freelancer paid by many clients): all business income together may still recur.
  if (!rec.some((x) => !x.person)) {
    const biz = src.filter((x) => !x.person);
    const per = ms.map((_, i) => biz.reduce((a, x) => a + x.per[i], 0));
    const pos = per.filter((x) => x > 0), med = median(pos);
    const need = Math.max(ms.length <= 2 ? ms.length : 2, Math.ceil(ms.length * RECUR_SHARE));
    if (biz.length > 1 && pos.length >= need && pos.filter((x) => x >= med * 0.5 && x <= med * 2).length >= need)
      rec = [...rec, { key: 'BUSINESS PAYMENTS (COMBINED)', person: false, per, rows: biz.flatMap((x) => x.rows), months: pos.length, total: pos.reduce((a, b) => a + b, 0), recurring: true }];
  }
  const recKeys = new Set(rec.flatMap((x) => (x.key === 'BUSINESS PAYMENTS (COMBINED)' ? src.filter((s) => !s.person).map((s) => s.key) : [x.key])));
  const regular = ms.map((_, i) => rec.reduce((a, x) => a + x.per[i], 0));
  const oneOffSrc = src.filter((x) => !x.person && !recKeys.has(x.key));
  const promo = perMonth(txns, ms, (t) => t.direction === 'in' && catOf(t) === 'one_off_in', undefined, pm);
  const oneOff = ms.map((_, i) => oneOffSrc.reduce((a, x) => a + x.per[i], 0) + promo.totals[i]);
  const recPeople = new Set(rec.filter((x) => x.person).map((x) => x.key));
  const got = perMonth(txns, ms, (t) => isFromPerson(t) && !recPeople.has((t.party || '').toUpperCase()), undefined, pm);
  const gave = perMonth(txns, ms, (t) => isToPerson(t) && !recPeople.has((t.party || '').toUpperCase()), undefined, pm);
  const people = got.totals.map((x, i) => Math.max(0, x - gave.totals[i]));
  const own = perMonth(txns, ms, (t) => t.direction === 'in' && catOf(t) === 'self_in' && isIncome(t, ctx), undefined, pm);
  const totals = ms.map((_, i) => regular[i] + (ctx.countOneOff ? oneOff[i] : 0) + (ctx.countPeople ? people[i] : 0) + own.totals[i]);
  const rows = [...rec.flatMap((x) => x.rows), ...(ctx.countOneOff ? [...oneOffSrc.flatMap((x) => x.rows), ...promo.rows] : []), ...(ctx.countPeople ? [...got.rows, ...gave.rows] : []), ...own.rows];
  return { totals, rows, regular, oneOff, people, rec, src, otherRows: [...oneOffSrc.flatMap((x) => x.rows), ...promo.rows, ...got.rows, ...gave.rows] };
}

/** The main payer: the most regular recurring source, else the payer seen in the most months. */
function topSource(inc: ReturnType<typeof incomeBreakdown>, n: number) {
  return inc.rec.filter((x) => x.key !== 'BUSINESS PAYMENTS (COMBINED)')[0] ?? inc.src.filter((x) => x.months >= Math.min(2, n))[0];
}

/** Money in − money out across the statement must equal the balance change; if not, a surplus can't be trusted. */
export function reconciles(txns: Txn[]): boolean {
  const b = txns.filter((t) => t.balance != null);
  if (b.length < 2) return true;
  const signed = (t: Txn) => (t.direction === 'in' ? t.amount : -(t.amount + t.fee));
  const start = b[0].balance! - signed(b[0]);
  const flow = txns.reduce((s, t) => s + signed(t), 0);
  const turnover = txns.reduce((s, t) => s + t.amount, 0) || 1;
  return Math.abs(start + flow - b[b.length - 1].balance!) <= Math.max(1, turnover * 0.002);
}

/** Unit of each claim's headline value (lets compact proofs drop it and rebuild it exactly). */
export const UNIT: Record<ClaimId, ClaimValue['unit']> = {
  period: 'months', account_holder: 'count', avg_income: 'KES', min_income: 'KES', income_months: 'months', regular_payer: 'KES', income_source: 'months',
  rent_paid: 'months', rent_declared: 'count', rent_ratio: '%', min_end_balance: 'KES', avg_end_balance: 'KES', lowest_balance: 'KES', loan_repayments: 'months',
  savings: 'KES', net_flow: 'KES', other_income: 'KES', income_declared: 'KES',
};

/** Compute one claim. Returns undefined when the data can't support it (never guesses). */
export function compute(id: ClaimId, ctx: Ctx): ClaimValue | undefined {
  const { txns } = ctx;
  const fm = fullMonths(txns, ctx.from, ctx.to);
  const ms = fm.full;
  const n = ms.length;
  if (!n) return undefined;
  const label = CLAIMS.find((c) => c.id === id)!.label;
  const base = { id, label, rounding: 100 } as const;
  const inc = incomeBreakdown(txns, ms, fm.all, ctx);
  const extras = [ctx.countOneOff ? 'one-off payments' : '', ctx.countPeople ? 'net money from people' : '', ctx.countDeposits || ctx.countBank ? 'my own deposits' : ''].filter(Boolean);
  const incWhat = extras.length ? `regular income plus ${extras.join(' and ')}` : 'from regular sources';
  const avgInc = roundTo(avg(inc.totals), 100);
  const over = `${n} ${fm.partial.length ? 'full ' : ''}month${n > 1 ? 's' : ''}`;
  const overSw = `miezi ${n}${fm.partial.length ? ' kamili' : ''}`;
  switch (id) {
    case 'period': {
      const a = fm.all, k = a.length;
      return { ...base, value: k, unit: 'months', also: [txns.length, n], rounding: 1, rows: txns.map((t) => t.code),
        display: `${monthName(a[0])} – ${monthName(a[k - 1])} (${k} month${k > 1 ? 's' : ''}, ${txns.length} transactions checked)`,
        displaySw: `${monthNameSw(a[0])} – ${monthNameSw(a[k - 1])} (miezi ${k}, miamala ${txns.length} imekaguliwa)` };
    }
    case 'account_holder': {
      const h: Holder = ctx.holder ?? { source: txns.length && txns.every((t) => t.source === 'sms') ? 'sms' : 'none' };
      const t = holderText(h);
      return { ...base, value: t.digits[0] ?? 0, unit: 'count', also: t.digits.slice(1), rounding: 1, rows: [], display: t.en, displaySw: t.sw };
    }
    case 'avg_income':
      return inc.rows.length ? { ...base, value: avgInc, unit: 'KES', also: [n], rows: inc.rows, display: `${kes(avgInc)} received per month on average over ${over} (${incWhat})`, displaySw: `Wastani wa ${kes(avgInc)} kwa mwezi kwa ${overSw} (${extras.length ? 'kipato cha kawaida na vingine nilivyochagua' : 'vyanzo vya kawaida'})` } : undefined;
    case 'min_income': {
      const v = floorTo(Math.min(...inc.totals), 100);
      return inc.rows.length ? { ...base, value: v, unit: 'KES', also: [n], rows: inc.rows, display: `At least ${kes(v)} received in every one of ${over}`, displaySw: `Angalau ${kes(v)} kila mwezi kwa ${overSw}` } : undefined;
    }
    case 'income_months': {
      // A month counts when income reaches 60% of the usual (median) month, whoever sent it.
      const med = median(inc.totals);
      const k = inc.totals.filter((x) => x > 0 && x >= med * 0.6).length;
      return inc.rows.length ? { ...base, value: k, unit: 'months', also: [n], rounding: 1, rows: inc.rows, display: `Steady income in ${k} of ${over}`, displaySw: `Kipato thabiti katika miezi ${k} kati ya ${n}` } : undefined;
    }
    case 'regular_payer': {
      const best = topSource(inc, n);
      if (!best) return undefined;
      const v = roundTo(best.total / best.months, 100);
      return { ...base, value: v, unit: 'KES', also: [best.months, n], rows: best.rows, display: `One regular sender (name withheld) paid about ${kes(v)} a month, in ${best.months} of ${n} months`, displaySw: `Mlipaji mmoja wa kawaida (jina limefichwa) analipa takriban ${kes(v)} kwa mwezi, katika miezi ${best.months} kati ya ${n}` };
    }
    case 'income_source': {
      if (!ctx.incomeLabel) return undefined;
      const L = INCOME_LABELS[normIncomeLabel(ctx.incomeLabel)!];
      const best = topSource(inc, n);
      return { ...base, value: best?.months ?? 0, unit: 'months', also: best ? [best.months, n] : [n], rounding: 1, rows: best?.rows ?? [], declared: true,
        display: `Main income: ${L.en} (declared by me)${best ? `; from 1 regular sender in ${best.months} of ${n} months` : ''}`,
        displaySw: `Kipato kikuu: ${L.sw} (nimetangaza mwenyewe)${best ? `; kutoka kwa mtumaji mmoja wa kawaida katika miezi ${best.months} kati ya ${n}` : ''}` };
    }
    case 'rent_paid': {
      if (ctx.rentMode !== 'mpesa' || !ctx.rentParties?.length) return undefined;
      const chosen = new Set(ctx.rentParties);
      const r = perMonth(txns, ms, (t) => t.direction === 'out' && chosen.has(partyKey(t)));
      const k = r.totals.filter((x) => x > 0).length;
      if (!k) return undefined;
      const v = roundTo(median(r.totals.filter((x) => x > 0)), 100);
      const who = chosen.size > 1 ? 'the recipients chosen by me' : 'the same recipient (chosen by me)';
      return { ...base, value: k, unit: 'months', also: [n, v], rounding: 1, rows: r.rows, display: `Rent of about ${kes(v)} to ${who} in ${k} of ${n} months`, displaySw: `Kodi ya takriban ${kes(v)} kwa mpokeaji niliyemchagua katika miezi ${k} kati ya ${n}` };
    }
    case 'rent_declared':
      return ctx.rentMode === 'third_party' ? { ...base, value: 1, unit: 'count', also: [], rounding: 1, rows: [], declared: true,
        display: 'Rent is paid for me by a third party (sponsor, parent or employer), not via my M-Pesa (declared by me)',
        displaySw: 'Kodi yangu hulipwa na mtu mwingine (mfadhili, mzazi au mwajiri), si kupitia M-Pesa yangu (nimetangaza mwenyewe)' } : undefined;
    case 'rent_ratio': {
      if (!ctx.rentKES || !avgInc) return undefined;
      const v = Math.round((ctx.rentKES / avgInc) * 100);
      return { ...base, value: v, unit: '%', also: [ctx.rentKES, avgInc], rounding: 1, rows: inc.rows, display: `The proposed rent of ${kes(ctx.rentKES)} is ${v}% of average monthly income`, displaySw: `Kodi inayopendekezwa ya ${kes(ctx.rentKES)} ni ${v}% ya wastani wa kipato cha kila mwezi` };
    }
    case 'min_end_balance':
    case 'avg_end_balance': {
      const ends = ms.map((m) => [...txns].reverse().find((t) => monthOf(t) === m && t.balance != null)?.balance).filter((b): b is number => b != null);
      if (!ends.length) return undefined;
      const rows = txns.filter((t) => t.balance != null && ms.includes(monthOf(t))).map((t) => t.code);
      if (id === 'min_end_balance') {
        const v = floorTo(Math.min(...ends), 100);
        return { ...base, value: v, unit: 'KES', also: [ends.length], rows, display: `At least ${kes(v)} left at the end of every one of ${ends.length} months`, displaySw: `Angalau ${kes(v)} kilibaki mwishoni mwa kila mwezi kati ya miezi ${ends.length}` };
      }
      const v = roundTo(avg(ends), 100);
      return { ...base, value: v, unit: 'KES', also: [ends.length], rows, display: `${kes(v)} left at month-end on average`, displaySw: `Wastani wa ${kes(v)} unabaki mwishoni mwa mwezi` };
    }
    case 'lowest_balance': {
      const bs = txns.filter((t) => t.balance != null);
      if (!bs.length) return undefined;
      const v = floorTo(Math.min(...bs.map((t) => t.balance!)), 100);
      return { ...base, value: v, unit: 'KES', also: [], rows: bs.map((t) => t.code), display: `Balance never fell below about ${kes(v)}`, displaySw: `Salio halikushuka chini ya takriban ${kes(v)}` };
    }
    case 'loan_repayments': {
      const isRepay = (t: Txn) => t.direction === 'out' && (catOf(t) === 'loan_repay' || (['paybill', 'till'].includes(t.kind) && catOf(t) === 'spend' && (LOAN.test(t.party) || LOAN.test(t.account ?? ''))));
      const r = perMonth(txns, ms, isRepay);
      const k = r.totals.filter((x) => x > 0).length;
      const borrowed = txns.some((t) => catOf(t) === 'loan_in');
      if (!k) {
        if (borrowed) return undefined; // borrowed but no repayment seen: say nothing rather than mislead
        return { ...base, value: 0, unit: 'months', also: [n], rounding: 1, rows: [], display: `No loans or loan repayments found in ${over} (Fuliza, M-Shwari, KCB M-Pesa, Hustler Fund, app and device lenders)`, displaySw: `Hakuna mikopo wala malipo ya mkopo yaliyopatikana kwa ${overSw}` };
      }
      const total = roundTo(r.totals.reduce((a, b) => a + b, 0), 100);
      return { ...base, value: k, unit: 'months', also: [n, total], rounding: 1, rows: r.rows, display: `Loan repayments made in ${k} of ${n} months (${kes(total)} in total)`, displaySw: `Malipo ya mkopo yalifanywa katika miezi ${k} kati ya ${n} (jumla ${kes(total)})` };
    }
    case 'savings': {
      const r = perMonth(txns, ms, (t) => t.direction === 'out' && (catOf(t) === 'savings_out' || (['paybill', 'till'].includes(t.kind) && catOf(t) === 'spend' && !LOAN.test(t.party) && !TRANSPORT.test(t.party) && (SAVE.test(t.party) || SAVE.test(t.account ?? '')))));
      if (!r.rows.length) return undefined;
      const v = roundTo(avg(r.totals), 100);
      return { ...base, value: v, unit: 'KES', also: [n, r.totals.filter((x) => x > 0).length], rows: r.rows, display: `About ${kes(v)} saved per month (M-Shwari / SACCO / savings)`, displaySw: `Takriban ${kes(v)} huwekwa akiba kwa mwezi (M-Shwari / SACCO / akiba)` };
    }
    case 'other_income': {
      const one = avg(inc.oneOff), ppl = avg(inc.people);
      const v = roundTo(one + ppl, 100);
      if (v <= 0) return undefined;
      const counted = ctx.countOneOff || ctx.countPeople;
      return { ...base, value: v, unit: 'KES', also: [roundTo(one, 100), roundTo(ppl, 100), n], rows: inc.otherRows,
        display: `About ${kes(v)} a month of other money in (${kes(roundTo(one, 100))} one-off payments, ${kes(roundTo(ppl, 100))} net from people)${counted ? '' : ', not counted as regular income'}`,
        displaySw: `Takriban ${kes(v)} kwa mwezi za pesa nyingine (${kes(roundTo(one, 100))} malipo ya mara moja, ${kes(roundTo(ppl, 100))} kutoka kwa watu)${counted ? '' : ', hazihesabiwi kama kipato cha kawaida'}` };
    }
    case 'income_declared': {
      const d = ctx.declaredIncome;
      if (!d || d <= 0) return undefined;
      const dv = roundTo(d, 100);
      const comp = roundTo(avg(inc.regular), 100);
      const ok = comp > 0 && Math.abs(dv - comp) <= comp * 0.15;
      return { ...base, value: dv, unit: 'KES', also: [comp, ok ? 1 : 0], rows: inc.rec.flatMap((x) => x.rows), declared: true,
        display: `My monthly income: ${kes(dv)} (declared by me). ${ok ? 'Consistent with statement' : 'Differs from statement'}: regular income computed as ${kes(comp)}`,
        displaySw: `Kipato changu cha mwezi: ${kes(dv)} (nimetangaza mwenyewe). ${ok ? 'Kinalingana na taarifa' : 'Kinatofautiana na taarifa'}: kipato cha kawaida kilichohesabiwa ni ${kes(comp)}` };
    }
    case 'net_flow': {
      // Surplus uses ALL real money in and out (people, deposits and bank money too), so pass-through nets to zero.
      if (!reconciles(txns)) return undefined;
      const inn = perMonth(txns, ms, isInflow);
      if (!inn.rows.length) return undefined;
      const out = perMonth(txns, ms, isOutflow, (t) => t.amount + t.fee);
      const v = roundTo(avg(inn.totals.map((x, i) => x - out.totals[i])), 100);
      // Sanity: a monthly surplus can never be larger than money in, nor a deficit larger than money out.
      if (v > avg(inn.totals) + 1 || -v > avg(out.totals) + 1) return undefined;
      return { ...base, value: v, unit: 'KES', also: [n, Math.abs(v)], rows: [...inn.rows, ...out.rows], display: v >= 0 ? `All money in exceeded all money out by about ${kes(v)} per month` : `All money out exceeded all money in by about ${kes(-v)} per month`,
        displaySw: v >= 0 ? `Pesa zote zilizoingia zilizidi zilizotoka kwa takriban ${kes(v)} kwa mwezi` : `Pesa zote zilizotoka zilizidi zilizoingia kwa takriban ${kes(-v)} kwa mwezi` };
    }
  }
}

export function computeAll(ids: ClaimId[], ctx: Ctx): ClaimValue[] {
  return [...new Set(ids)].map((id) => compute(id, ctx)).filter((c): c is ClaimValue => !!c);
}

/** What stays private: counted (never named) so the user sees what minimisation saved them. */
export function keptPrivate(txns: Txn[]) {
  const sp = (s: string) => txns.filter((t) => t.direction === 'out' && t.spend === s).length;
  const cat = (...cs: Category[]) => txns.filter((t) => cs.includes(catOf(t))).length;
  return {
    counterparties: new Set(txns.map((t) => t.party).filter(Boolean)).size,
    personalTransfers: txns.filter((t) => (t.direction === 'out' && (t.spend === 'send_money' || t.spend === 'pochi')) || (t.direction === 'in' && catOf(t) === 'person_in')).length,
    health: sp('health'),
    religion: sp('religion'),
    betting: sp('betting') + cat('betting_in'),
    loans: cat('loan_in', 'loan_repay'),
    savings: cat('savings_in', 'savings_out'),
    transactions: txns.length,
  };
}

/** Rules fallback for "Someone else": keyword → claims. Used only when Gemini Nano is unavailable. */
export function rulesPick(request: string, rentKES?: number): ClaimId[] {
  const r = request.toLowerCase();
  const ids: ClaimId[] = ['period'];
  if (/income|salary|earn|pay|mshahara|kipato/.test(r)) ids.push('avg_income', 'income_months');
  if (/salary|employ|job|kazi|mshahara/.test(r)) ids.push('regular_payer');
  if (/rent|kodi|nyumba|house|caretaker|housing/.test(r)) ids.push('min_end_balance', ...(rentKES ? (['rent_ratio'] as ClaimId[]) : []));
  if (/loan|credit|mkopo|repay|sacco/.test(r)) ids.push('loan_repayments', 'net_flow', 'min_income', 'min_end_balance');
  if (/balance|savings|akiba|save/.test(r)) ids.push('avg_end_balance', 'savings');
  if (ids.length === 1) ids.push('avg_income');
  return ids;
}
