import { tagExtra, type Role } from './kinds';
// Deterministic parsers for M-Pesa confirmation SMS and M-Pesa statement text.
// Runs 100% in the browser; no AI, no network. The verifier trusts ONLY these rows.
export type Kind = 'received' | 'sent' | 'paybill' | 'till' | 'withdraw' | 'deposit' | 'airtime' | 'reversal' | 'other';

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
    return { ...base, kind: 'received', amount: money(m[1]), direction: 'in', party: clean(m[2].replace(/\s+\d{9,12}$|\s+0\d{9}$/, '')) };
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
  if (dated.length >= 2 && stamp(dated[0]) > stamp(dated[dated.length - 1])) rows = [...rows].reverse();
  rows.forEach((t, i) => (t.idx = i));
  return rows;
}

/*
 * M-Pesa full statement (PDF exported to text). Rows look like:
 *   SKA0A1B2C3 2026-11-01 09:05:12 Funds received from - 0712******78 JANE WANJIKU Completed 15,000.00 15,320.00
 *   SKA1B2C3D4 2026-11-03 18:42:10 Merchant Payment to 512233 - NAIVAS WESTLANDS Completed -450.00 8,210.50
 * Columns: Receipt No. | Completion Time | Details | Status | Paid In | Withdrawn | Balance.
 * PDF text extraction loses column positions, so direction comes from the sign, then the wording.
 */
const ROW = /\b([A-Z0-9]{10})\s+(\d{4}-\d{2}-\d{2})\s+(\d{2}):(\d{2})(?::(\d{2}))?\s+(.+?)\s+(Completed|Failed|Cancelled)\s+(-?[\d,]+\.\d{2})(?:\s+(-?[\d,]+\.\d{2}))?\s+(-?[\d,]+\.\d{2})(?=\s|$)/g;
const num = (s: string) => Number(s.replace(/,/g, ''));

function stmtKind(details: string): { kind: Kind; direction: 'in' | 'out'; party: string; account?: string; charge?: boolean } {
  const d = details.replace(/\s+/g, ' ').trim();
  const after = (re: RegExp) => clean((d.split(re)[1] ?? '').replace(/^\s*-?\s*/, '').replace(/^\d{5,7}\s*-\s*/, '').replace(/^[\d*]{6,13}\s+/, '').replace(/\s+[\d*]{9,13}$/, ''));
  if (/charge/i.test(d)) return { kind: 'other', direction: 'out', party: '', charge: true };
  if (/reversal/i.test(d)) return { kind: 'reversal', direction: 'in', party: '' };
  if (/funds received from|business payment from|received from/i.test(d)) return { kind: 'received', direction: 'in', party: after(/\bfrom\b/i) };
  if (/deposit of funds/i.test(d)) return { kind: 'deposit', direction: 'in', party: after(/\bagent till\b/i) };
  if (/withdrawal/i.test(d)) return { kind: 'withdraw', direction: 'out', party: after(/\bagent till\b/i) };
  if (/airtime/i.test(d)) return { kind: 'airtime', direction: 'out', party: 'Airtime' };
  if (/pay bill/i.test(d)) {
    const m = d.match(/to\s+\d{5,7}\s*-\s*(.+?)\s+acc(?:ount|\.)\s*(.+)$/i);
    return m ? { kind: 'paybill', direction: 'out', party: clean(m[1]), account: clean(m[2]) } : { kind: 'paybill', direction: 'out', party: after(/\bto\b/i) };
  }
  if (/merchant payment|buy goods/i.test(d)) return { kind: 'till', direction: 'out', party: after(/\bto\b/i) };
  if (/customer transfer to|send money|transfer to/i.test(d)) return { kind: 'sent', direction: 'out', party: after(/\bto\b/i) };
  return { kind: 'other', direction: 'out', party: '' };
}

/** Parse statement text. Charge rows are folded into the fee of the transaction they follow. */
export function parseStatement(text: string): Txn[] {
  const flat = text.replace(/\s+/g, ' ');
  const out: Txn[] = [];
  const byCode = new Map<string, Txn>();
  const charges: { code: string; amount: number; bal: number }[] = [];
  for (const m of flat.matchAll(ROW)) {
    const [raw, code, date, hh, mm, ss, details, status, a1, a2, bal] = m;
    if (status !== 'Completed') continue;
    const amounts = [a1, a2].filter(Boolean).map(num).filter((n) => n !== 0);
    const signed = amounts[0] ?? 0;
    const k = stmtKind(details);
    let direction = k.direction;
    if (signed < 0) direction = 'out';
    else if (k.kind === 'other' && !k.charge && /received|deposit|reversal/i.test(details)) direction = 'in';
    const amount = Math.abs(signed);
    if (k.charge) {
      // Charge rows carry the same receipt number as their transaction; fold them in after all rows are read,
      // so the order of the statement (oldest or newest first) does not matter.
      charges.push({ code, amount, bal: num(bal) });
      continue;
    }
    if (byCode.has(code)) continue;
    const t: Txn = { code, kind: k.kind, amount, direction, party: k.party, account: k.account, date, time: `${hh}:${mm}`, sec: ss ? Number(ss) : undefined, balance: num(bal), fee: 0, raw, source: 'statement' };
    byCode.set(code, t);
    out.push(t);
  }
  for (const c of charges) {
    const parent = byCode.get(c.code);
    if (parent) { parent.fee += c.amount; parent.balance = c.bal; }
  }
  return sortTxns(chronological(out));
}

/** Accept SMS, statement text, or both mixed; dedupe by transaction code (SMS wins: it carries the fee). */
export function parseAny(blob: string): Txn[] {
  const sms = parseAll(blob);
  const seen = new Set(sms.map((t) => t.code));
  return sortTxns([...sms, ...parseStatement(blob).filter((t) => !seen.has(t.code))]);
}
