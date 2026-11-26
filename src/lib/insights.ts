import type { Txn } from './parse';

export const CATEGORIES = ['Food & groceries', 'Transport', 'Bills & utilities', 'Family & friends', 'Savings', 'Betting', 'Cash withdrawal', 'Airtime & data', 'Eating out', 'Income', 'Other'] as const;
export type Category = (typeof CATEGORIES)[number];

// Fast keyword baseline so the app is useful even before the on-device model is ready.
const RULES: [RegExp, Category][] = [
  [/naivas|quickmart|carrefour|chandarana|tuskys|magunas|mama mboga|grocer/i, 'Food & groceries'],
  [/java|kfc|pizza|chicken inn|artcaffe|restaurant|cafe|hotel/i, 'Eating out'],
  [/bolt|uber|little cab|sacco|metro|matatu|shell|total|rubis|fuel/i, 'Transport'],
  [/kplc|zuku|safaricom home|nairobi water|faiba|dstv|gotv|rent/i, 'Bills & utilities'],
  [/mshwari|kcb m-pesa|sacco savings|lock savings|ziidi|mmf/i, 'Savings'],
  [/sportpesa|betika|odibets|mozzart|betway|1xbet|shabiki/i, 'Betting'],
];

export function ruleCategory(t: Txn): Category {
  if (t.direction === 'in') return 'Income';
  if (t.kind === 'withdraw') return 'Cash withdrawal';
  if (t.kind === 'airtime') return 'Airtime & data';
  for (const [re, c] of RULES) if (re.test(t.party)) return c;
  if (t.kind === 'sent') return 'Family & friends';
  return 'Other';
}

export interface Summary {
  from?: string; to?: string;
  income: number; spend: number; fees: number;
  byCategory: Record<string, number>;
  count: number;
  lateNightSpend: number;     // 22:00-04:59
  topParties: { party: string; total: number; n: number }[];
}

export function summarize(txns: Txn[], cat: (t: Txn) => string): Summary {
  const byCategory: Record<string, number> = {};
  const parties = new Map<string, { total: number; n: number }>();
  let income = 0, spend = 0, fees = 0, lateNightSpend = 0;
  for (const t of txns) {
    fees += t.fee;
    if (t.direction === 'in') { income += t.amount; continue; }
    spend += t.amount;
    const c = cat(t);
    byCategory[c] = (byCategory[c] ?? 0) + t.amount;
    const h = Number(t.time?.slice(0, 2) ?? 12);
    if (h >= 22 || h < 5) lateNightSpend += t.amount;
    if (t.party) {
      const p = parties.get(t.party) ?? { total: 0, n: 0 };
      p.total += t.amount; p.n += 1; parties.set(t.party, p);
    }
  }
  const topParties = [...parties].map(([party, v]) => ({ party, ...v })).sort((a, b) => b.total - a.total).slice(0, 5);
  return { from: txns[0]?.date, to: txns.at(-1)?.date, income, spend, fees, byCategory, count: txns.length, lateNightSpend, topParties };
}

/**
 * Privacy router: the ONLY data that may leave the device. Names, phone numbers,
 * account numbers, transaction codes and exact timestamps are dropped; amounts are
 * rounded to the nearest 100 KES. Personal transfers are never named.
 */
export function redactForCloud(s: Summary) {
  const r = (n: number) => Math.round(n / 100) * 100;
  const days = s.from && s.to ? Math.max(1, (Date.parse(s.to) - Date.parse(s.from)) / 864e5 + 1) : undefined;
  return {
    periodDays: days,
    incomeKES: r(s.income), spendKES: r(s.spend), feesKES: r(s.fees), lateNightSpendKES: r(s.lateNightSpend),
    byCategoryKES: Object.fromEntries(Object.entries(s.byCategory).map(([k, v]) => [k, r(v)])),
    transactionCount: s.count,
  };
}

export const ksh = (n: number) => 'KES ' + n.toLocaleString('en-KE', { maximumFractionDigits: 0 });
