// Deterministic verification: recompute, compare, detect leaks, check the balance chain, hash the proof.
import type { Txn } from './parse';
import { CLAIMS, PRESETS, UNIT, type ClaimId, type ClaimValue, type RequesterId } from './proof';

export type Badge = 'verified' | 'mismatch' | 'leak' | 'no_figures' | 'unconfirmed' | 'declared';
export interface Checked { claim: ClaimValue; sentence: string; badge: Badge; found: number[]; bad: number[]; leaks: string[]; final: string }

/** Pull every figure out of free text: "KES 42,500", "Ksh 42.5k", "42,500", "36%", "3 of 3 months". */
export function extractNumbers(text: string): { n: number; pct: boolean }[] {
  const out: { n: number; pct: boolean }[] = [];
  const re = /(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(k\b|K\b|%|percent|asilimia)?/g;
  for (const m of text.matchAll(re)) {
    let n = Number(m[1].replace(/,/g, ''));
    const suf = (m[2] ?? '').toLowerCase();
    if (suf === 'k') n *= 1000;
    const prev = text.slice(Math.max(0, (m.index ?? 0) - 8), m.index);
    const isYear = !m[1].includes(',') && n >= 2000 && n <= 2100 && !/(kes|ksh|sh)\s*$/i.test(prev);
    if (isYear) continue;
    out.push({ n, pct: suf === '%' || suf === 'percent' || suf === 'asilimia' });
  }
  return out;
}

const close = (a: number, b: number, rounding: number) => Math.abs(a - b) <= Math.max(Math.abs(b) * 0.01, rounding / 2, 0.5);

/** Anything identifying from the raw data that must never appear in a shared proof. */
export function identifiers(txns: Txn[]): string[] {
  const s = new Set<string>();
  for (const t of txns) {
    s.add(t.code);
    if (t.account && t.account.length >= 4) s.add(t.account);
    for (const w of (t.party ?? '').split(/\s+-\s+/)) if (w.trim().length >= 4 && !/^airtime$/i.test(w.trim())) s.add(w.trim());
    for (const p of t.raw.match(/\b(?:\+?254|0)[17]\d{8}\b|\b0?[17]\d\d\*+\d\d\b/g) ?? []) s.add(p);
  }
  return [...s];
}

const PHONE = /(?:\+?254|0)\s?[17]\d{2}\s?\d{3}\s?\d{3}\b/g;
const EMAIL = /\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g;
const CODE = /\b[A-Z]{2,3}[A-Z0-9]{7,8}\b/g;

export function findLeaks(text: string, ids: string[]): string[] {
  const low = text.toLowerCase();
  const hits = ids.filter((i) => low.includes(i.toLowerCase()));
  for (const m of text.match(PHONE) ?? []) hits.push(m);
  for (const m of text.match(EMAIL) ?? []) hits.push(m);
  for (const m of text.match(CODE) ?? []) if (/\d/.test(m)) hits.push(m);
  return [...new Set(hits)];
}

export function redact(text: string, leaks: string[]): string {
  let t = text;
  for (const l of leaks.sort((a, b) => b.length - a.length)) t = t.split(new RegExp(l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')).join('███');
  return t.replace(PHONE, '███').replace(EMAIL, '███');
}

/** Check a drafted cover note for leaked identifiers and figures missing from the proof card. */
export function checkCoverNote(text: string, checked: Checked[], ids: string[]): { leaks: string[]; stray: number[] } {
  const leaks = findLeaks(text, ids);
  const allowed = checked.flatMap((c) => [c.claim.value, ...c.claim.also]);
  const stray = extractNumbers(text.replace(/TS-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}/g, ''))
    .map((x) => x.n)
    .filter((n) => !allowed.some((a) => Math.abs(n - a) <= Math.max(Math.abs(a) * 0.01, a >= 1000 ? 50 : 0.5)));
  return { leaks, stray };
}

/** Check one AI-written sentence against the recomputed claim. The deterministic display always wins. */
export function checkSentence(claim: ClaimValue, sentence: string, ids: string[]): Checked {
  const s = (sentence ?? '').trim();
  const leaks = findLeaks(s, ids);
  const found = extractNumbers(s);
  const allowed = [claim.value, ...claim.also];
  const bad = found.filter(({ n, pct }) => {
    if (pct && claim.unit !== '%') return true;
    return !allowed.some((a) => close(n, a, claim.unit === 'KES' || a >= 1000 ? claim.rounding : 1));
  }).map((x) => x.n);
  if (claim.declared) return { claim, sentence: s, badge: leaks.length ? 'leak' : 'declared', found: found.map((x) => x.n), bad, leaks, final: claim.display };
  const badge: Badge = leaks.length ? 'leak' : bad.length ? 'mismatch' : found.length ? 'verified' : 'no_figures';
  const final = badge === 'verified' || badge === 'no_figures' ? s || claim.display : claim.display;
  return { claim, sentence: s, badge, found: found.map((x) => x.n), bad, leaks, final };
}

/** Balance chain: each balance must equal the previous one ± amount − fee. Breaks mean missing or edited messages. */
export interface ChainBreak { code: string; expected: number; got: number; index: number; delta: number; actual: number }
export function balanceChain(txns: Txn[]): { checked: number; breaks: ChainBreak[] } {
  const withBal = txns.filter((t) => t.balance != null);
  const breaks: ChainBreak[] = [];
  for (let i = 1; i < withBal.length; i++) {
    const p = withBal[i - 1], t = withBal[i];
    const delta = Math.round((t.direction === 'in' ? t.amount : -(t.amount + t.fee)) * 100) / 100;
    const expected = Math.round((p.balance! + delta) * 100) / 100;
    if (Math.abs(expected - t.balance!) > 0.5) breaks.push({ code: t.code, expected, got: t.balance!, index: i, delta, actual: Math.round((t.balance! - p.balance!) * 100) / 100 });
  }
  return { checked: Math.max(0, withBal.length - 1), breaks };
}

/**
 * Why a balance chain broke. An edit (a changed amount or balance) leaves one or two breaks; many breaks spread
 * through a real statement mean the reader could not lay out some rows, which is our limit, not tampering.
 * Count-based so the recipient's view (which sees only counts) reaches the same wording as the owner's.
 */
export function breakKind(breaks: number, checked: number): 'none' | 'edited' | 'unread' {
  if (!breaks) return 'none';
  return breaks >= 3 || (checked > 0 && breaks / checked > 0.05) ? 'unread' : 'edited';
}

/** A figure computed from rows where the balance chain breaks can't be trusted: downgrade it. */
export function markUnconfirmed(list: Checked[], breaks: { code: string }[]): Checked[] {
  const bad = new Set(breaks.map((b) => b.code));
  return list.map((c) => (c.claim.rows.some((r) => bad.has(r)) && c.badge !== 'leak' && c.badge !== 'declared' ? { ...c, badge: 'unconfirmed', final: c.claim.display } : c));
}

// ---- Proof object + hashing ----------------------------------------------------------
export interface Proof {
  v: 1;
  app: 'TunzaSiri';
  requester: { type: RequesterId; label: string };
  issued: string;                 // yyyy-mm-dd
  claims: { id: string; label: string; value: number; unit: string; text: string; badge: Badge }[];
  integrity: { transactions: number; chainChecked: number; chainBreaks: number };
  sourceCommitment: string;       // salted SHA-256 of the raw rows; salt stays with the owner
}

/** Stable JSON: sorted keys, so the same proof always hashes the same. */
export function canonical(x: unknown): string {
  if (Array.isArray(x)) return '[' + x.map(canonical).join(',') + ']';
  if (x && typeof x === 'object') return '{' + Object.keys(x).filter((k) => (x as any)[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + canonical((x as any)[k])).join(',') + '}';
  return JSON.stringify(x);
}

export async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const sourceString = (txns: Txn[]) => txns.map((t) => `${t.code}:${t.date}:${t.direction}:${t.amount.toFixed(2)}`).join('|');
export const commit = (txns: Txn[], salt: string) => sha256(salt + '|' + sourceString(txns));
export const proofHash = (p: Proof) => sha256(canonical(p));
export const shortHash = (h: string) => 'TS-' + h.slice(0, 4).toUpperCase() + '-' + h.slice(4, 8).toUpperCase() + '-' + h.slice(8, 12).toUpperCase();

export interface VerifyResult { ok: boolean; hash?: string; reason?: string; proof?: Proof }

const VALID_BADGES = new Set<Badge>(['verified', 'mismatch', 'leak', 'no_figures', 'unconfirmed', 'declared']);
const VALID_REQUESTERS = new Set<RequesterId>(['landlord', 'lender', 'employer', 'custom']);
function isValidProof(p: unknown): p is Proof {
  if (!p || typeof p !== 'object') return false;
  const x = p as Record<string, unknown>;
  if (x.v !== 1 || x.app !== 'TunzaSiri') return false;
  if (typeof x.issued !== 'string' || !/^20\d{2}-\d{2}-\d{2}$/.test(x.issued)) return false;
  if (typeof x.sourceCommitment !== 'string' || x.sourceCommitment.length > 128) return false;
  const req = x.requester as Record<string, unknown> | undefined;
  if (!req || typeof req !== 'object' || !VALID_REQUESTERS.has(req.type as RequesterId) || typeof req.label !== 'string') return false;
  if (!Array.isArray(x.claims) || x.claims.length > 25) return false;
  for (const c of x.claims) {
    if (!c || typeof c !== 'object') return false;
    const item = c as Record<string, unknown>;
    if (typeof item.id !== 'string' || typeof item.label !== 'string' || typeof item.text !== 'string' || typeof item.unit !== 'string') return false;
    if (typeof item.value !== 'number' || !Number.isFinite(item.value) || !VALID_BADGES.has(item.badge as Badge)) return false;
  }
  const integ = x.integrity as Record<string, unknown> | undefined;
  if (!integ || typeof integ !== 'object') return false;
  return Number.isInteger(integ.transactions) && (integ.transactions as number) >= 0
    && Number.isInteger(integ.chainChecked) && (integ.chainChecked as number) >= 0
    && Number.isInteger(integ.chainBreaks) && (integ.chainBreaks as number) >= 0;
}

/** Recipient side: does a proof object match its stated hash? */
export async function verifyProof(proof: Proof | undefined, hash: string | undefined): Promise<VerifyResult> {
  if (!isValidProof(proof) || !hash || !/^[0-9a-f]{64}$/.test(hash)) return { ok: false, reason: 'Not a TunzaSiri proof.' };
  const h = await proofHash(proof);
  return h === hash ? { ok: true, hash, proof } : { ok: false, hash: h, reason: 'The proof was changed after it was issued (it no longer matches its Proof ID).', proof };
}

/** Recipient side: a pasted proof file (JSON), a TunzaSiri link, or a bare compact code. */
export async function verifyExport(input: string): Promise<VerifyResult> {
  const text = input.trim();
  if (!text) return { ok: false, reason: 'Paste a proof link or file first.' };
  const m = text.match(/[#&?]v=([A-Za-z0-9_-]+)/);
  if (m || /^[A-Za-z0-9_-]{40,}$/.test(text)) {
    const d = await decodeCompact(m ? m[1] : text);
    return d ? verifyProof(d.proof, d.hash) : { ok: false, reason: 'This link is damaged or was edited, so it cannot be read.' };
  }
  try {
    const { proof, hash } = JSON.parse(text) as { proof: Proof; hash: string };
    return verifyProof(proof, hash);
  } catch { return { ok: false, reason: 'Could not read that as a TunzaSiri proof file or link.' }; }
}

// ---- Compact, lossless proof codec for QR codes and links ------------------------------------------------
// Drops fields the decoder can rebuild exactly (app name, requester label, claim label, claim unit), then
// raw-deflates and base64url-encodes. sha256(canonical(decoded)) equals the original hash, so the recipient can
// verify fully offline. The link puts it in the URL fragment (#v=...), which browsers never send to a server.
export const MAX_COMPACT = 4096;
const b64u = (u: Uint8Array) => { let bin = ''; for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64u = (s: string) => { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)); return Uint8Array.from(b, (c) => c.charCodeAt(0)); };
export const MAX_INFLATED = 16384; // a 4 KB code can never legitimately inflate beyond this (guards against zip bombs)

/** Native browser/Node streams: no compression library is shipped. Raw deflate = 'deflate-raw'. */
async function pipe(data: Uint8Array, t: CompressionStream | DecompressionStream, limit = Infinity): Promise<Uint8Array> {
  const reader = new Blob([data as BlobPart]).stream().pipeThrough(t as unknown as ReadableWritablePair<Uint8Array, Uint8Array>).getReader();
  const parts: Uint8Array[] = []; let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > limit) { await reader.cancel(); throw new Error('too large'); }
    parts.push(value);
  }
  const out = new Uint8Array(n); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
const BADGES: Badge[] = ['verified', 'mismatch', 'leak', 'no_figures', 'unconfirmed', 'declared']; // append only: index is in old links

export async function encodeCompact(proof: Proof, hash: string): Promise<string> {
  const c = {
    v: proof.v, r: proof.requester.type, i: proof.issued,
    c: proof.claims.map((x) => [x.id, x.value, x.text, BADGES.indexOf(x.badge)]),
    n: [proof.integrity.transactions, proof.integrity.chainChecked, proof.integrity.chainBreaks],
    s: proof.sourceCommitment, h: hash,
  };
  return b64u(await pipe(new TextEncoder().encode(JSON.stringify(c)), new CompressionStream('deflate-raw')));
}

export async function decodeCompact(code: string): Promise<{ proof: Proof; hash: string } | undefined> {
  try {
    if (!code || code.length > MAX_COMPACT || !/^[A-Za-z0-9_-]+$/.test(code)) return undefined;
    const c = JSON.parse(new TextDecoder().decode(await pipe(unb64u(code), new DecompressionStream('deflate-raw'), MAX_INFLATED)));
    const preset = PRESETS.find((p) => p.id === c.r);
    if (c.v !== 1 || !preset || !Array.isArray(c.c) || !Array.isArray(c.n) || typeof c.h !== 'string') return undefined;
    const claims = c.c.map(([id, value, text, b]: [ClaimId, number, string, number]) => {
      const def = CLAIMS.find((d) => d.id === id);
      if (!def || typeof value !== 'number' || typeof text !== 'string' || !BADGES[b]) throw new Error('bad claim');
      return { id, label: def.label, value, unit: UNIT[id], text, badge: BADGES[b] };
    });
    const proof: Proof = {
      v: 1, app: 'TunzaSiri', requester: { type: preset.id, label: preset.label }, issued: String(c.i), claims,
      integrity: { transactions: Number(c.n[0]), chainChecked: Number(c.n[1]), chainBreaks: Number(c.n[2]) },
      sourceCommitment: String(c.s),
    };
    return { proof, hash: c.h };
  } catch { return undefined; }
}

export const proofLink = async (origin: string, proof: Proof, hash: string) => `${origin.replace(/\/$/, '')}/#v=${await encodeCompact(proof, hash)}`;

/**
 * What a file picked in "Load proof file" is. Text (JSON or a link) is returned as text; PDFs and images are never
 * dumped into the box. A PDF that carries the share link as plain text (e.g. a link annotation) yields that link.
 */
export function sniffProofFile(b: Uint8Array): { kind: 'text'; text: string; link?: undefined } | { kind: 'pdf' | 'image' | 'binary'; link?: string } {
  const head = String.fromCharCode(...b.slice(0, 8));
  const latin = () => { let s = ''; for (let k = 0; k < b.length; k += 65536) s += String.fromCharCode(...b.subarray(k, k + 65536)); return s; };
  const linkIn = (s: string) => s.match(/https?:\/\/[\w.-]+(?::\d+)?\/?#v=[A-Za-z0-9_-]{20,}/)?.[0];
  if (head.startsWith('%PDF')) return { kind: 'pdf', link: linkIn(latin()) };
  if (head.startsWith('\x89PNG') || head.startsWith('\xFF\xD8\xFF') || head.startsWith('GIF8') || (head.startsWith('RIFF') && String.fromCharCode(...b.slice(8, 12)) === 'WEBP')) return { kind: 'image' };
  const sample = b.slice(0, 4096);
  let bad = 0; for (const c of sample) if (c === 0 || (c < 9) || (c > 13 && c < 32)) bad++;
  if (sample.length && bad / sample.length > 0.02) return { kind: 'binary' };
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return { kind: 'binary' }; }
  return { kind: 'text', text };
}
