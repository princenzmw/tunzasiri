// Deterministic M-Pesa SMS parser. Runs 100% in the browser; no AI, no network.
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
    return { ...base, kind: 'withdraw', amount: money(m[7]), direction: 'out', party: clean(m[8]) };
  }
  if ((m = text.match(new RegExp(String.raw`${DATE}\s*Give\s+${AMT}\s+cash to\s+(.+?)\s+New`, 'i')))) {
    return { ...base, kind: 'deposit', amount: money(m[7]), direction: 'in', party: clean(m[8]) };
  }
  if ((m = text.match(new RegExp(String.raw`You bought\s+${AMT}\s+of airtime`, 'i')))) {
    return { ...base, kind: 'airtime', amount: money(m[1]), direction: 'out', party: 'Safaricom airtime' };
  }
  m = text.match(new RegExp(AMT, 'i'));
  return { ...base, kind: 'other', amount: money(m?.[1]), direction: 'out', party: '' };
}

export function parseAll(blob: string): Txn[] {
  const seen = new Set<string>();
  const out: Txn[] = [];
  for (const msg of splitMessages(blob)) {
    const t = parseMessage(msg);
    if (t && !seen.has(t.code)) { seen.add(t.code); out.push(t); }
  }
  return out.sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`));
}
