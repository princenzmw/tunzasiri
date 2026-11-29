import { tagExtra, type Role } from './kinds';
// Deterministic parsers for M-Pesa confirmation SMS and M-Pesa statement text.
// Runs 100% in the browser; no AI, no network. The verifier trusts ONLY these rows.
export type Kind = 'received' | 'business_in' | 'bank_in' | 'sent' | 'paybill' | 'till' | 'withdraw' | 'deposit' | 'airtime' | 'reversal'
  | 'loan_in' | 'loan_repay' | 'savings_in' | 'savings_out' | 'charge' | 'other';

export interface Txn {
  code: string;          // M-Pesa transaction code, e.g. SKL4ABCD12
  kind: Kind;
  amount: number;        // KES, always positive
  direction: 'in' | 'out';
  party: string;         // counterparty name / business, '' if unknown
  account?: string;      // paybill account number
  date?: string;         // ISO yyyy-mm-dd
  time?: string;         // HH:MM (24h)
  balance?: number;
  fee: number;
  raw: string;
  source?: 'sms' | 'statement';
  sec?: number;          // seconds, when the source has them (statement rows)
  idx?: number;          // position in chronological input order, used as a stable tie-break
  tag?: Role;            // role from a confirmed extra product row (see kinds.ts)
}

const money = (s: string | undefined): number =>
  s ? Number(s.replace(/ksh\.?\s*/i, '').replace(/,/g, '').trim()) : 0;

const AMT = String.raw`Ksh\s?([\d,]+(?:\.\d{1,2})?)`;
const DATE = String.raw`on\s+(\d{1,2})\/(\d{1,2})\/(\d{2,4})\s+at\s+(\d{1,2}):(\d{2})\s*([AP]M)`;

function when(m: RegExpMatchArray | null): { date?: string; time?: string } {
  if (!m) return {};
  const [, d, mo, y, h, mi, ap] = m;
  const year = y.length === 2 ? 2000 + Number(y) : Number(y);
  let hour = Number(h) % 12;
  if (ap.toUpperCase() === 'PM') hour += 12;
  const p = (n: number) => String(n).padStart(2, '0');
  return { date: `${year}-${p(Number(mo))}-${p(Number(d))}`, time: `${p(hour)}:${mi}` };
}

const clean = (s: string) => s.replace(/\s+/g, ' ').replace(/[.\s]+$/, '').trim();

/** Split a pasted blob into individual messages (each starts with a transaction code). */
export function splitMessages(blob: string): string[] {
  return blob
    .split(/(?=\b[A-Z0-9]{10}\s+Confirmed)/)
    .map((s) => s.trim())
    .filter((s) => /^[A-Z0-9]{10}\s+Confirmed/.test(s));
}

export function parseMessage(raw: string): Txn | null {
  const text = raw.replace(/\s+/g, ' ').trim();
  const code = text.match(/^([A-Z0-9]{10})\s+Confirmed/)?.[1];
  if (!code) return null;
  const t = when(text.match(new RegExp(DATE, 'i')));
  const balance = money(text.match(new RegExp(String.raw`balance is\s+${AMT}`, 'i'))?.[1]) || undefined;
  const fee = money(text.match(new RegExp(String.raw`(?:Transaction cost|cost),?\s+${AMT}`, 'i'))?.[1]);
  const base = { code, raw, balance, fee, ...t };

  let m: RegExpMatchArray | null;
  if (/reversal|reversed/i.test(text)) {
    m = text.match(new RegExp(AMT, 'i'));
    return { ...base, kind: 'reversal', amount: money(m?.[1]), direction: 'in', party: '' };
  }
  if ((m = text.match(new RegExp(String.raw`You have received\s+${AMT}\s+from\s+(.+?)\s+${DATE}`, 'i')))) {
    // A person's transfer SMS ends with their phone number; salary, stipend and other B2C payments come from a named organisation.
    const person = /(?:\s|^)(?:\+?254|0)?[17]\d{2}[\d*]{3,6}\d{2,3}$/.test(m[2].trim());
    const party = clean(m[2].replace(/\s+\d{9,12}$|\s+0\d{9}$/, ''));
    return { ...base, kind: person ? 'received' : BANK.test(party) ? 'bank_in' : 'business_in', amount: money(m[1]), direction: 'in', party };
  }
  if ((m = text.match(new RegExp(String.raw`${AMT}\s+sent to\s+(.+?)\s+for account\s+(.+?)\s+${DATE}`, 'i')))) {
    return { ...base, kind: 'paybill', amount: money(m[1]), direction: 'out', party: clean(m[2]), account: clean(m[3]) };
  }
  if ((m = text.match(new RegExp(String.raw`${AMT}\s+paid to\s+(.+?)\s*\.?\s+${DATE}`, 'i')))) {
    return { ...base, kind: 'till', amount: money(m[1]), direction: 'out', party: clean(m[2]) };
  }
  if ((m = text.match(new RegExp(String.raw`${AMT}\s+sent to\s+(.+?)\s+${DATE}`, 'i')))) {
    return { ...base, kind: 'sent', amount: money(m[1]), direction: 'out', party: clean(m[2].replace(/\s+\d{9,12}$|\s+0\d{9}$/, '')) };
  }
  if ((m = text.match(new RegExp(String.raw`${DATE}\s*Withdraw\s+${AMT}\s+from\s+(.+?)\s+New`, 'i')))) {
    return { ...base, kind: 'withdraw', amount: money(m[7]), direction: 'out', party: clean(m[8].replace(/^\d{5,7}\s*-\s*/, '')) };
  }
  if ((m = text.match(new RegExp(String.raw`${DATE}\s*Give\s+${AMT}\s+cash to\s+(.+?)\s+New`, 'i')))) {
    return { ...base, kind: 'deposit', amount: money(m[7]), direction: 'in', party: clean(m[8]) };
  }
  if ((m = text.match(new RegExp(String.raw`You bought\s+${AMT}\s+of airtime`, 'i')))) {
    return { ...base, kind: 'airtime', amount: money(m[1]), direction: 'out', party: 'Airtime' };
  }
  m = text.match(new RegExp(AMT, 'i'));
  return { ...base, kind: 'other', amount: money(m?.[1]), direction: 'out', party: '' };
}

export function parseAll(blob: string): Txn[] {
  const seen = new Set<string>();
  const out: Txn[] = [];
  for (const msg of splitMessages(blob)) {
    const t = parseMessage(msg);
    if (t && !seen.has(t.code)) { seen.add(t.code); out.push({ ...t, source: 'sms' }); }
  }
  return sortTxns(out);
}

const stamp = (t: Txn) => `${t.date ?? ''}${t.time ?? ''}:${String(t.sec ?? 0).padStart(2, '0')}`;

/**
 * Chronological order that never invents balance-chain breaks:
 * 1. sort by date, time and seconds; equal stamps keep their input order (idx), never an arbitrary one;
 * 2. inside a group of identical stamps (common in SMS, which have no seconds), greedily pick the next row whose
 *    balance follows from the previous balance. Order only changes when it makes the chain consistent.
 */
export function sortTxns(a: Txn[]): Txn[] {
  for (const t of a) if (!t.tag) t.tag = tagExtra(t.raw, t.source)?.role;
  a.forEach((t, i) => { if (t.idx == null) t.idx = i; });
  a.sort((x, y) => stamp(x).localeCompare(stamp(y)) || (x.idx! - y.idx!));
  const out: Txn[] = [];
  for (let i = 0; i < a.length;) {
    let j = i; while (j < a.length && stamp(a[j]) === stamp(a[i])) j++;
    const group = a.slice(i, j);
    if (group.length > 1) {
      let prev = [...out].reverse().find((t) => t.balance != null)?.balance;
      while (group.length) {
        const delta = (t: Txn) => (t.direction === 'in' ? t.amount : -(t.amount + t.fee));
        // Prefer the row that follows from the previous balance; otherwise a row no other row in the group leads to.
        let k = prev == null ? -1 : group.findIndex((t) => t.balance != null && Math.abs(prev! + delta(t) - t.balance) <= 0.5);
        if (k < 0) k = group.findIndex((t) => t.balance == null || !group.some((u) => u !== t && u.balance != null && Math.abs(u.balance + delta(t) - t.balance!) <= 0.5));
        if (k < 0) k = 0;
        const [t] = group.splice(k, 1); out.push(t);
        if (t.balance != null) prev = t.balance;
      }
    } else out.push(group[0]);
    i = j;
  }
  return out;
}

/** Statements may list newest first. Reverse to chronological order before assigning input positions. */
function chronological(rows: Txn[]): Txn[] {
  const dated = rows.filter((t) => t.date);
  const first = dated.length ? stamp(dated[0]) : '', last = dated.length ? stamp(dated[dated.length - 1]) : '';
  if (dated.length >= 2 && first > last) rows = [...rows].reverse();
  else if (dated.length >= 2 && first === last) {
    // Every row in the same second: let the balances decide which way the rows run.
    const links = (r: Txn[]) => r.slice(1).filter((t, i) => r[i].balance != null && t.balance != null && Math.abs(r[i].balance! + (t.direction === 'in' ? t.amount : -(t.amount + t.fee)) - t.balance!) <= 0.5).length;
    const rev = [...rows].reverse();
    if (links(rev) >= links(rows)) rows = rev;
  }
  rows.forEach((t, i) => (t.idx = i));
  return rows;
}

/*
 * M-Pesa full statement. Columns: Receipt No. | Completion Time | Details | Transaction Status | Paid In | Withdrawn | Balance.
 * Two inputs:
 *  1. canonical tab-separated rows from the PDF layout reader (statement.ts): the column tells the direction exactly;
 *  2. pasted statement text (columns lost): Withdrawn amounts are printed negative ("-1,000.00"), so the sign tells it.
 * The money's direction never comes from the wording; the wording only says what kind of movement it was.
 */
const ROW = /\b([A-Z0-9]{10})\s+(\d{4}-\d{2}-\d{2})\s+(\d{2}):(\d{2})(?::(\d{2}))?\s+(.+?)\s+(Completed|Failed|Cancelled|Canceled|Reversed|Pending|Declined|Expired)\s+(-?[\d,]+\.\d{2})(?:\s+(-?[\d,]+\.\d{2}))?\s+(-?[\d,]+\.\d{2})(?=\s|$)/gi;
const TSV = /^([A-Z0-9]{10})\t(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2})(?::(\d{2}))?\t([^\t]*)\t([^\t]*)\t([^\t]*)\t([^\t]*)\t([^\t]*)$/;
const num = (s: string) => { const neg = /^-|^\(.*\)$/.test(s.trim()); const n = Number(s.replace(/[(),\s-]/g, '')); return neg ? -n : n; };

const BANK = /\bbank\b|equity|\bkcb\b|co-?op(erative)?\b|ncba|absa|stanbic|\bdtb\b|diamond trust|i&m|family bank|standard chartered|sidian|kingdom bank|prime bank|gulf african|credit bank|faulu|kwft/i;
const SAVINGS_PRODUCT = /m-?shwari|kcb m-?pesa|lock savings|ziidi|money market|\bmmf\b/i;

/** What kind of movement a Details string describes, given the direction its column says. */
export function classify(details: string, direction: 'in' | 'out'): { kind: Kind; party: string; account?: string } {
  const d = details.replace(/\s+/g, ' ').trim();
  const side = d.includes(' - ') ? d.slice(d.indexOf(' - ') + 3) : d.replace(/^.*?\b(?:to|from)\b\s*/i, '');
  let party = side.replace(/\s+via API.*$/i, '').replace(/\.?\s*Original conversation ID.*$/i, '').replace(/^[\d*]{6,13}\s+/, '').replace(/^\d{4,7}\s*-\s*/, '');
  let account: string | undefined;
  const acc = party.match(/\s+Acc(?:ount)?\.?\s*(.+)$/i);
  if (acc) { account = clean(acc[1]); party = party.slice(0, acc.index); }
  party = clean(party.replace(/\s+[\d*]{9,13}$/, ''));
  const k = (kind: Kind, p = party) => ({ kind, party: p, account });
  if (/\bcharge\b/i.test(d)) return k('charge', '');
  if (/\breversal\b|\breversed\b/i.test(d)) return k('reversal', '');
  if (/overdraft of credit party|fuliza/i.test(d) && direction === 'in') return k('loan_in', 'Fuliza');
  if (/od loan repayment|overdraft repayment|overdraw|loan repayment|repay/i.test(d) && direction === 'out') return k('loan_repay', /overdraw|\bod\b|fuliza/i.test(d) ? 'Fuliza' : party);
  if (/loan/i.test(d) && direction === 'in' && SAVINGS_PRODUCT.test(d)) return k('loan_in', party);
  if (SAVINGS_PRODUCT.test(d)) return k(direction === 'in' ? 'savings_in' : 'savings_out', d.match(SAVINGS_PRODUCT)![0]);
  if (/deposit of funds at agent|agent deposit|cash deposit/i.test(d) && direction === 'in') return k('deposit');
  if (/withdrawal|withdraw/i.test(d) && direction === 'out') return k('withdraw');
  if (/airtime|bundle/i.test(d) && direction === 'out') return k('airtime', 'Airtime');
  // Salary is income even when an employer or sponsor pays it through a bank's bulk-pay service ("Salary Payment from 123 - X BANK").
  if (direction === 'in' && /salary payment/i.test(d)) return k('business_in');
  if (direction === 'in' && /business payment from|b2c payment|promotion payment/i.test(d)) return k(BANK.test(party) ? 'bank_in' : /promotion payment/i.test(d) ? 'other' : 'business_in');
  // Money in from another bank or network wallet (Offnet B2C) is a transfer in, often the user's own: opt-in like bank money.
  if (direction === 'in' && /offnet b2c/i.test(d)) return k('bank_in');
  // A customer paying the user's Pochi la Biashara / small-business number.
  if (direction === 'in' && /small business payment|pochi/i.test(d)) return k('received');
  if (direction === 'in' && /funds received from|received from|transfer from/i.test(d)) return k(BANK.test(party) && !/\*{2,}|\d{6,}/.test(side) ? 'bank_in' : 'received');
  if (direction === 'out' && /pay ?bill/i.test(d)) return k('paybill');
  if (direction === 'out' && /merchant payment|buy goods|till|small business|pochi|micro sme/i.test(d)) return k('till');
  if (direction === 'out' && /customer transfer|send money|transfer to|sent to/i.test(d)) return k('sent');
  return k('other');
}

/** Counts from the last statement parse (no names, numbers or details): shown in the ?diag Statement check. */
export interface ParseStats { rows: number; completed: number; skippedStatus: number; chargesFolded: number; chargesAlone: number; sharedReceipts: number; noBalance: number; balancesRepaired: number; source: 'columns' | 'text' | 'none' }
export let lastParse: ParseStats = { rows: 0, completed: 0, skippedStatus: 0, chargesFolded: 0, chargesAlone: 0, sharedReceipts: 0, noBalance: 0, balancesRepaired: 0, source: 'none' };

interface RawRow { code: string; date: string; hh: string; mm: string; ss?: string; details: string; status: string; amount: number; balance: number; raw: string; pos: number }

function rowsFrom(text: string): { rows: RawRow[]; source: ParseStats['source'] } {
  const rows: RawRow[] = [];
  const tsv = text.split('\n').map((l) => l.replace(/\r$/, '').match(TSV)).filter(Boolean) as RegExpMatchArray[];
  if (tsv.length) {
    tsv.forEach((m, pos) => {
      const [raw, code, date, hh, mm, ss, details, status, paidIn, withdrawn, bal] = m;
      const pin = paidIn.trim() ? Math.abs(num(paidIn)) : 0, wd = withdrawn.trim() ? Math.abs(num(withdrawn)) : 0;
      const amount = pin > 0 ? pin : -wd;
      rows.push({ code, date, hh, mm, ss, details, status, amount, balance: bal.trim() ? num(bal) : NaN, raw, pos });
    });
    return { rows, source: 'columns' };
  }
  let pos = 0;
  for (const m of text.replace(/\s+/g, ' ').matchAll(ROW)) {
    const [raw, code, date, hh, mm, ss, details, status, a1, a2, bal] = m;
    // Two amounts: Paid In then Withdrawn (one is 0.00). One amount: Withdrawn is printed negative.
    const a = a2 != null ? (num(a1) !== 0 ? Math.abs(num(a1)) : -Math.abs(num(a2))) : num(a1);
    rows.push({ code, date, hh, mm, ss, details, status, amount: a, balance: num(bal), raw, pos: pos++ });
  }
  return { rows, source: rows.length ? 'text' : 'none' };
}

/** Parse statement text. Charge rows fold into the payment with the same receipt (as an SMS shows the fee). */
export function parseStatement(text: string): Txn[] {
  const { rows, source } = rowsFrom(text);
  const st: ParseStats = { rows: rows.length, completed: 0, skippedStatus: 0, chargesFolded: 0, chargesAlone: 0, sharedReceipts: 0, noBalance: 0, balancesRepaired: 0, source };
  const out: Txn[] = [];
  const charges: { r: RawRow; t: Txn }[] = [];
  const byCode = new Map<string, Txn[]>();
  for (const r of rows) {
    if (!/^completed$/i.test(r.status)) { st.skippedStatus++; continue; }
    st.completed++;
    if (Number.isNaN(r.balance)) st.noBalance++;
    const direction: 'in' | 'out' = r.amount > 0 ? 'in' : 'out';
    const c = classify(r.details, direction);
    const t: Txn = { code: r.code, kind: c.kind, amount: Math.abs(r.amount), direction, party: c.party, account: c.account, date: r.date, time: `${r.hh}:${r.mm}`,
      sec: r.ss ? Number(r.ss) : undefined, balance: Number.isNaN(r.balance) ? undefined : r.balance, fee: 0, raw: r.raw, source: 'statement' };
    (t as any).pos = r.pos;
    if (c.kind === 'charge') { charges.push({ r, t }); continue; }
    const list = byCode.get(r.code) ?? [];
    if (list.length) st.sharedReceipts++;
    list.push(t); byCode.set(r.code, list);
    out.push(t);
  }
  for (const { r, t } of charges) {
    // Fold into the outgoing payment with the same receipt; the later of the two balances becomes the payment's.
    const parent = (byCode.get(r.code) ?? []).filter((p) => p.direction === 'out').sort((a, b) => b.amount - a.amount)[0];
    if (parent && parent.balance != null && t.balance != null) {
      const chargeLast = Math.abs(parent.balance - t.amount - t.balance) <= 0.5;
      const chargeFirst = Math.abs(t.balance - parent.amount - parent.balance) <= 0.5;
      if (chargeLast || chargeFirst) {
        parent.fee += t.amount;
        if (chargeLast) parent.balance = t.balance;
        st.chargesFolded++; continue;
      }
    }
    st.chargesAlone++; out.push(t);
  }
  // Statement order is the truth for ties: newest first on Safaricom statements, so reverse to chronological.
  out.sort((a, b) => (a as any).pos - (b as any).pos);
  const sorted = sortTxns(chronological(out));
  st.balancesRepaired = repairReversalBalances(sorted);
  lastParse = st;
  return sorted;
}

/**
 * Safaricom prints some reversals ("Pay Utility Reversal") with a balance that is not the running balance, while
 * the next row carries on from previous balance + reversal amount. Only for reversal rows, and only when the
 * neighbours prove it (previous + amount links to the next row exactly), the reversal's balance is set to the
 * running one. Any other broken link stays broken, so an edited figure elsewhere is still caught.
 */
export function repairReversalBalances(t: Txn[]): number {
  const signed = (x: Txn) => (x.direction === 'in' ? x.amount : -(x.amount + x.fee));
  const near = (a: number, b: number) => Math.abs(a - b) < 0.011;
  let n = 0;
  for (let i = 1; i < t.length; i++) {
    const r = t[i], p = t[i - 1];
    if (r.kind !== 'reversal' || r.balance == null || p.balance == null) continue;
    const run = p.balance + signed(r);
    if (near(run, r.balance)) continue;
    const nx = t[i + 1];
    if (nx && nx.balance != null && near(run + signed(nx), nx.balance)) { r.balance = Math.round(run * 100) / 100; n++; }
  }
  return n;
}

/** "Statement Period: 28 Jan 2026 - 28 Nov 2026" → ISO dates, when the header is present. */
export function statementPeriod(text: string): { from: string; to: string } | undefined {
  const m = text.match(/statement period\s*:?\s*(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})\s*-\s*(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/i);
  if (!m) return undefined;
  const M = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const iso = (d: string, mo: string, y: string) => `${y}-${String(M.indexOf(mo.toLowerCase()) + 1).padStart(2, '0')}-${d.padStart(2, '0')}`;
  if (M.indexOf(m[2].toLowerCase()) < 0 || M.indexOf(m[5].toLowerCase()) < 0) return undefined;
  return { from: iso(m[1], m[2], m[3]), to: iso(m[4], m[5], m[6]) };
}

/** Accept SMS, statement text, or both mixed; dedupe by transaction code (SMS wins: it carries the fee). */
export function parseAny(blob: string): Txn[] {
  const sms = parseAll(blob);
  const seen = new Set(sms.map((t) => t.code));
  return sortTxns([...sms, ...parseStatement(blob).filter((t) => !seen.has(t.code))]);
}
