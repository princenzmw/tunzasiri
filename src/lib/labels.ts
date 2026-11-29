import { CLAIMS, type ClaimId, type ClaimValue } from './proof';

const LABEL = new Map(CLAIMS.map((c) => [c.id, c.label]));
const norm = (s: string) => s.toLowerCase().replace(/[\s\-]+/g, '_').replace(/[^a-z0-9_]/g, '').replace(/^_+|_+$/g, '');
const words = (s: string) => s.toLowerCase().replace(/[_\-]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Resolve a model-written item to a fact id when it names one: the raw key, its words, or the fact's label. */
export function claimIdOf(item: string): ClaimId | undefined {
  const k = norm(item);
  if (!k) return undefined;
  if (LABEL.has(k as ClaimId)) return k as ClaimId;
  const w = words(item);
  for (const c of CLAIMS) if (words(c.id) === w || c.label.toLowerCase() === w) return c.id;
  return undefined;
}

export const DEFAULT_WITHHELD = ['who you send money to and receive it from', 'individual transactions and dates', 'health, faith and personal spending'];

/**
 * The "Deliberately not shared" line, always in plain English: any item that names a fact (even as a raw internal key
 * like `net_flow`) becomes that fact's label; facts now in the proof are dropped; anything still key-like is dropped.
 * When nothing usable is left, it lists facts left out of the proof, then the standard privacy items.
 */
export function withheldLabels(raw: string[], selected: Set<ClaimId>, available: ClaimId[] = []): string[] {
  const out: string[] = [];
  const add = (s: string) => { if (s && !out.some((x) => x.toLowerCase() === s.toLowerCase())) out.push(s); };
  for (const item of raw ?? []) {
    const s = String(item ?? '').trim();
    if (!s) continue;
    const id = claimIdOf(s);
    if (id) { if (!selected.has(id) && id !== 'account_holder' && id !== 'period') add(LABEL.get(id)!.toLowerCase()); continue; }
    if (/[_{}<>[\]=]|^[a-z]+[A-Z]\w*$/.test(s)) continue; // snake_case, camelCase or markup: never show internal keys
    add(s);
  }
  if (!out.length) {
    for (const id of available) if (!selected.has(id) && id !== 'account_holder' && id !== 'period' && out.length < 3) add(LABEL.get(id)!.toLowerCase());
  }
  return out.length ? out.slice(0, 6) : [...DEFAULT_WITHHELD];
}

/** Verification-log cells: a readable "Computed" value and row count, also for facts that are not a single number. */
export function logCells(c: ClaimValue): { computed: string; rows: string } {
  const rows = c.rows.length ? String(c.rows.length) : '—';
  if (c.id === 'account_holder') {
    if (/as printed/.test(c.display)) return { computed: 'masked', rows: 'header' };
    return { computed: /SMS/i.test(c.display) ? 'not in SMS' : 'not found', rows: '—' };
  }
  if (c.id === 'rent_declared' || c.id === 'income_source') return { computed: 'declared', rows };
  const num = `${c.unit === 'KES' ? 'KES ' : ''}${c.value.toLocaleString('en-US')}${c.unit === '%' ? '%' : c.unit === 'months' ? ' mo' : ''}`;
  return { computed: c.declared ? `${num} (declared)` : num, rows };
}

/** Model-written short text (a reason): replace any raw fact key such as `min_end_balance` with its plain label. */
export function humanize(text: string): string {
  return String(text ?? '').replace(/`?\b[a-z]+(?:_[a-z]+)+\b`?/g, (m) => {
    const k = m.replace(/`/g, '');
    return LABEL.get(k as ClaimId)?.toLowerCase() ?? words(k);
  });
}

const reasonKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
/** Near-identical: the same words after case and punctuation, or at least 80% shared words. */
export function sameReason(a: string, b: string): boolean {
  const x = new Set(reasonKey(a)), y = new Set(reasonKey(b));
  if (!x.size || !y.size) return false;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / (x.size + y.size - both) >= 0.8;
}

/**
 * AI reasons for the facts on the card. When the AI gives (nearly) the same reason for several facts, say it once
 * ("Why these: …") and leave it off those facts; distinct reasons stay with their own fact.
 */
export function groupReasons<K extends string>(reasons: Map<K, string>, shown: K[]): { shared?: string; per: Map<K, string> } {
  const items = shown.map((id) => [id, (reasons.get(id) ?? '').trim()] as const).filter(([, r]) => r);
  let best: { text: string; ids: K[] } | undefined;
  for (const [, r] of items) {
    const ids = items.filter(([, o]) => sameReason(r, o)).map(([id]) => id);
    if (ids.length >= 2 && (!best || ids.length > best.ids.length)) best = { text: r, ids };
  }
  const per = new Map<K, string>();
  for (const [id, r] of items) if (!best?.ids.includes(id)) per.set(id, r);
  return { shared: best?.text, per };
}
