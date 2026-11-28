import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, Schema, type GenerativeModel } from 'firebase/ai';
import { firebaseApp, type Flags } from './firebase';
import { CLAIMS, rulesPick, type ClaimId, type ClaimValue } from './proof';
import { extractNumbers } from './verify';

/**
 * TunzaSiri AI layer.
 *
 * PRIVACY RULE (zero figures): every prompt in this file is built ONLY from fact names, the requester type and a
 * scrubbed request. No amount, balance, count or date range from the statement ever enters a prompt, on-device or
 * in the cloud. Because the prompt is identical for both, Firebase AI Logic's PREFER_ON_DEVICE fallback can never
 * leak figures: if Gemini Nano is unavailable, the cloud receives the same figure-free text.
 * The device re-inserts real numbers locally (deterministic wording from proof.ts).
 */

export type Source = 'on_device' | 'in_cloud' | 'rules';
export type Mode = 'auto' | 'device' | 'rules';
export interface AIResult<T> { value: T; source: Source; ms: number; bytes: number; payload: string }

export const AI_TIMEOUT_MS = 8000;
export const COVER_TIMEOUT_MS = 12000;

/** Last AI failure, so the UI can explain a fallback calmly instead of failing silently. */
export let lastAIError = '';
const why = (e: unknown) => {
  console.warn('[TunzaSiri AI]', e);
  const m = String((e as any)?.message ?? e);
  lastAIError = /timeout/i.test(m) ? 'the AI took too long'
    : /429|quota|exhaust/i.test(m) ? 'the free AI quota is busy'
    : /app ?check|attestation|401|403/i.test(m) ? 'the cloud could not verify this browser'
    : /LanguageModel|on-device|API_NOT_ENABLED|not available/i.test(m) ? 'on-device AI is not available here'
    : 'the AI call failed';
};

export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout after ${ms} ms`)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

// ---------------------------------------------------------------------------------------------
// Model routing
// ---------------------------------------------------------------------------------------------
let pickerModel: GenerativeModel | undefined;
let coverModel: GenerativeModel | undefined;
let downloadModel: GenerativeModel | undefined;
let routedMode: InferenceMode | undefined;

const CLAIM_IDS = CLAIMS.map((c) => c.id);
const pickSchema = {
  type: 'object', required: ['claims', 'withheld'],
  properties: {
    claims: { type: 'array', items: { type: 'object', required: ['id', 'reason'], properties: { id: { type: 'string', enum: CLAIM_IDS }, reason: { type: 'string' } } } },
    withheld: { type: 'array', items: { type: 'string' } },
  },
};
const pickCloudSchema = Schema.object({
  properties: {
    claims: Schema.array({ items: Schema.object({ properties: { id: Schema.enumString({ enum: CLAIM_IDS }), reason: Schema.string() } }) }),
    withheld: Schema.array({ items: Schema.string() }),
  },
});

let simulateNoNano = false;
/** Demo aid (?nonano): behave like a device without Gemini Nano. */
export function setSimulateNoNano(v: boolean) { simulateNoNano = v; }

/** Which Firebase AI Logic inference mode a given app mode + Nano state maps to (pure, unit-tested). */
export function routeFor(mode: Mode, nano: string, noNano = false): InferenceMode | undefined {
  const ready = nano === 'available' && !noNano;
  if (mode === 'rules') return undefined;
  if (mode === 'device') return ready ? InferenceMode.ONLY_ON_DEVICE : undefined;
  // auto: Nano when it is already on the device (SDK falls back to the cloud with the SAME figure-free prompt);
  // otherwise go straight to the cloud, so a first request never silently starts a multi-GB download.
  return ready ? InferenceMode.PREFER_ON_DEVICE : InferenceMode.ONLY_IN_CLOUD;
}

export function initModels(flags: Flags, mode: Mode, nano: string): InferenceMode | undefined {
  pickerModel = coverModel = undefined;
  routedMode = routeFor(mode, nano, simulateNoNano);
  const app = firebaseApp();
  if (!app || routedMode === undefined) return routedMode;
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  pickerModel = getGenerativeModel(ai, {
    mode: routedMode,
    onDeviceParams: { promptOptions: { responseConstraint: pickSchema } },
    inCloudParams: { model: flags.cloud_model, generationConfig: { temperature: 0.1, responseMimeType: 'application/json', responseSchema: pickCloudSchema } },
  });
  coverModel = getGenerativeModel(ai, { mode: routedMode, inCloudParams: { model: flags.cloud_model, generationConfig: { temperature: 0.4 } } });
  return routedMode;
}
export const currentRoute = () => routedMode;

/** Where a call actually ran. If the SDK doesn't say, assume the cloud (never over-claim on-device privacy). */
export function sourceOf(reported: unknown, mode: InferenceMode | undefined = routedMode): Source {
  if (mode === InferenceMode.ONLY_IN_CLOUD) return 'in_cloud';
  if (mode === InferenceMode.ONLY_ON_DEVICE) return 'on_device';
  return String(reported ?? '').toLowerCase() === 'on_device' ? 'on_device' : 'in_cloud';
}

export async function onDeviceStatus(): Promise<string> {
  const LM = (self as any).LanguageModel;
  if (!LM) return 'unsupported';
  try { return await LM.availability(); } catch { return 'unavailable'; }
}

/**
 * Explicit, user-initiated Gemini Nano download (must be called from a click).
 * Never awaited by build(): the proof is built immediately with the cloud or rules while this runs.
 */
export async function downloadNano(flags: Flags, onProgress: (p: number) => void): Promise<string> {
  const LM = (self as any).LanguageModel;
  if (!LM) return 'unsupported';
  const app = firebaseApp();
  if (!app) return 'unavailable';
  try {
    if (!downloadModel) {
      const ai = getAI(app, { backend: new GoogleAIBackend() });
      downloadModel = getGenerativeModel(ai, { mode: InferenceMode.PREFER_ON_DEVICE, inCloudParams: { model: flags.cloud_model } });
    }
    await downloadModel.initializeDeviceModel(onProgress);
    return await LM.availability();
  } catch (e) { why(e); return 'unavailable'; }
}

// ---------------------------------------------------------------------------------------------
// Zero-figure payloads
// ---------------------------------------------------------------------------------------------
/** Remove phone numbers, emails, ID numbers and ANY figure of 3+ digits from free text before it reaches a model. */
export function scrubRequest(request: string): string {
  return request
    .replace(/(?:\+?254|0)\s?[17]\d{2}\s?\d{3}\s?\d{3}/g, '███')
    .replace(/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g, '███')
    .replace(/(?:ksh|kes|sh)\.?\s*[\d,.]+k?/gi, '███')
    .replace(/\d[\d,.]{2,}k?/gi, '███')
    .replace(/\b\d+(?:\.\d+)?\s*k\b/gi, '███')
    .slice(0, 300);
}

export interface PickInput { requester: string; request: string; facts: ClaimValue[]; hasRent: boolean; hasLoan: boolean; typical: ClaimId[] }

/** Exactly what the fact picker sends (to Nano or the cloud): fact NAMES and descriptions only, never values. */
export function pickPayload(i: PickInput) {
  const available = new Set(i.facts.map((f) => f.id));
  return {
    task: 'choose-minimum-facts',
    requester: i.requester,
    request: scrubRequest(i.request),
    context: { proposedRentGiven: i.hasRent, loanAmountGiven: i.hasLoan },
    typical: i.typical.filter((id) => available.has(id)),
    facts: CLAIMS.filter((c) => available.has(c.id)).map((c) => ({ id: c.id, name: c.label, meaning: c.describe })),
  };
}

/** True when a payload contains no figure that appears in any computed fact (used by tests and the ledger). */
export function payloadHasNoFigures(payload: unknown, facts: ClaimValue[]): boolean {
  const s = JSON.stringify(payload);
  if (/\d{3,}|\d,\d{3}/.test(s)) return false;
  for (const f of facts) {
    if (s.includes(f.display)) return false;
    for (const v of [f.value, ...f.also]) if (Math.abs(v) >= 10 && new RegExp(`\\b${Math.abs(v)}\\b`).test(s)) return false;
  }
  return true;
}

export interface Pick { claims: { id: ClaimId; sentence: string; reason?: string }[]; withheld: string[] }

/**
 * Guard against over-selection (a small model returning all facts): trim to the requester's typical set plus any
 * facts explicitly named in the request, and always keep "period".
 */
export function minimizeSelection(
  rawClaims: { id: ClaimId; sentence: string; reason?: string }[],
  typical: ClaimId[],
  request: string,
  facts: ClaimValue[],
  rawWithheld: string[] = [],
): Pick {
  const known = new Set(facts.map((f) => f.id));
  const seen = new Set<ClaimId>();
  let claims = (rawClaims ?? []).filter((c) => known.has(c.id) && !seen.has(c.id) && seen.add(c.id));
  const withheld = (rawWithheld ?? []).map((s) => String(s).trim()).filter(Boolean);
  const availableTypical = typical.filter((id) => known.has(id));
  if (availableTypical.length > 0 && claims.length > availableTypical.length + 1) {
    const requestedIds = request.trim() ? rulesPick(request) : [];
    const allowed = new Set<ClaimId>(['period', ...availableTypical, ...requestedIds]);
    const kept = claims.filter((c) => allowed.has(c.id));
    const dropped = claims.filter((c) => !allowed.has(c.id));
    if (kept.length >= 2) {
      claims = kept;
      for (const d of dropped) {
        const label = facts.find((f) => f.id === d.id)?.label?.toLowerCase();
        if (label && !withheld.some((w) => w.toLowerCase() === label)) withheld.push(label);
      }
    }
  }
  if (known.has('period') && !claims.some((c) => c.id === 'period')) claims.unshift({ id: 'period', sentence: '' });
  return { claims, withheld: withheld.slice(0, 6) };
}

/** Strip any figure or identifier-like token from model-written text (reasons, withheld items). */
const cleanText = (s: string) => (extractNumbers(s).length ? '' : String(s).replace(/[<>]/g, '').trim().slice(0, 140));

export function pickPrompt(p: ReturnType<typeof pickPayload>): string {
  return `You help a person in Kenya share the MINIMUM financial facts a requester legitimately needs, instead of a full mobile-money statement.
You only see the NAMES of facts. You never see amounts. Do not write any numbers.
Requester: ${p.requester}
What they asked for: ${p.request || '(not specified)'}
Proposed rent given: ${p.context.proposedRentGiven ? 'yes' : 'no'}. Loan amount given: ${p.context.loanAmountGiven ? 'yes' : 'no'}.
Typical facts for this requester: ${p.typical.join(', ') || 'period, avg_income'}
Available facts (id: name, meaning):
${p.facts.map((f) => `- ${f.id}: ${f.name}, ${f.meaning}`).join('\n')}

Rules:
1. Data minimisation is the core rule. Start from the typical list. Add a fact ONLY if "What they asked for" clearly needs it. Never pick everything.
2. Always include "period".
3. For each picked fact, give a short reason (max 12 words, no numbers) why this requester needs it.
4. In "withheld", list 3 to 5 short things you deliberately left out (e.g. "loan repayments", "who you send money to").
Return JSON.`;
}

/** Choose the facts this requester needs. Sentences are NOT written by the model: the device uses deterministic wording. */
export async function pickClaims(i: PickInput): Promise<AIResult<Pick> | undefined> {
  lastAIError = '';
  if (!pickerModel || !i.facts.length) return undefined;
  const payload = pickPayload(i);
  const prompt = pickPrompt(payload);
  const t0 = performance.now();
  try {
    const res = await withTimeout(pickerModel.generateContent(prompt), AI_TIMEOUT_MS);
    const parsed = JSON.parse(res.response.text()) as { claims?: { id: ClaimId; reason?: string }[]; withheld?: string[] };
    const raw = (parsed.claims ?? []).map((c) => ({ id: c.id, sentence: '', reason: cleanText(c.reason ?? '') }));
    const minimized = minimizeSelection(raw, i.typical, i.request, i.facts, (parsed.withheld ?? []).map(cleanText).filter(Boolean));
    if (!minimized.claims.length) return undefined;
    const source = sourceOf(res.response.inferenceSource);
    return { value: minimized, source, ms: Math.round(performance.now() - t0), bytes: new TextEncoder().encode(prompt).length, payload: JSON.stringify(payload, null, 2) };
  } catch (e) { why(e); return undefined; }
}

// ---------------------------------------------------------------------------------------------
// Cover note with placeholders: the model writes words, the device fills in numbers.
// ---------------------------------------------------------------------------------------------
export type Lang = 'en' | 'sw';
export interface CoverInput { requester: string; lang: Lang; claims: { id: string; label: string; text: string }[]; period: string; hash: string }

export const token = (id: string) => `{${id.toUpperCase()}}`;
export const PERIOD_TOKEN = '{PERIOD}';
export const PROOF_TOKEN = '{PROOF_ID}';

/** Exactly what the cover-note prompt contains: requester type, language, fact names and placeholder tokens. */
export function coverPayload(i: CoverInput) {
  return {
    task: 'cover-note', requester: i.requester, language: i.lang === 'sw' ? 'Kiswahili' : 'English',
    placeholders: [PERIOD_TOKEN, PROOF_TOKEN, ...i.claims.map((c) => token(c.id))],
    facts: i.claims.map((c) => ({ placeholder: token(c.id), name: c.label })),
  };
}

export function coverPrompt(p: ReturnType<typeof coverPayload>): string {
  return `Write a short, warm, polite message (about one hundred words at most) in ${p.language}, written by an applicant to their ${p.requester}. Write as the applicant; do not mention any country or say where you are writing from.
They were asked for a full mobile-money statement. Instead they share a verified summary covering ${PERIOD_TOKEN}.
Explain kindly that the summary is enough to decide, then list each fact as its own bullet line using ONLY its placeholder token, exactly as written (the app replaces tokens with verified figures):
${p.facts.map((f) => `- ${f.placeholder}  (${f.name})`).join('\n')}
Mention that it can be checked with proof ID ${PROOF_TOKEN}, and offer to answer any specific question.
Do NOT write any digits or amounts yourself. No names, no [brackets], no sign-off name. Keep every {TOKEN} exactly as written.`;
}

/** Replace tokens with verified text. Returns undefined if a required token is missing (then the template is used). */
export function fillCover(raw: string, i: CoverInput, partial = false): string | undefined {
  let out = raw;
  const need = [PERIOD_TOKEN, PROOF_TOKEN, ...i.claims.map((c) => token(c.id))];
  if (!partial && !need.every((t) => out.includes(t))) return undefined;
  out = out.split(PERIOD_TOKEN).join(i.period).split(PROOF_TOKEN).join(i.hash);
  for (const c of i.claims) out = out.split(token(c.id)).join(c.text);
  return out;
}

/** Model text must contain no figures of its own (tokens removed first). */
export function coverHasOwnFigures(raw: string): boolean {
  return extractNumbers(raw.replace(/\{[A-Z_]+\}/g, '')).some((x) => x.n >= 10 || x.pct);
}

export async function coverNote(i: CoverInput, onText: (filled: string) => void): Promise<AIResult<string> | undefined> {
  lastAIError = '';
  if (!coverModel) return undefined;
  const payload = coverPayload(i);
  const prompt = coverPrompt(payload);
  const t0 = performance.now();
  let raw = '';
  try {
    await withTimeout((async () => {
      const res = await coverModel!.generateContentStream(prompt);
      for await (const c of res.stream) { raw += c.text(); onText(fillCover(raw, i, true) ?? raw); }
      const r = await res.response;
      (coverNote as any)._src = String(r.inferenceSource ?? '').toLowerCase();
    })(), COVER_TIMEOUT_MS);
    if (coverHasOwnFigures(raw)) throw new Error('model wrote its own figures');
    const filled = fillCover(raw, i);
    if (!filled) throw new Error('placeholder missing');
    const source = sourceOf((coverNote as any)._src);
    return { value: filled, source, ms: Math.round(performance.now() - t0), bytes: new TextEncoder().encode(prompt).length, payload: JSON.stringify(payload, null, 2) };
  } catch (e) { why(e); return undefined; }
}

/** Rules fallback: a template, so the app still works with no AI at all. */
export function coverTemplate(i: CoverInput): string {
  const bullets = i.claims.map((c) => '• ' + c.text).join('\n');
  return i.lang === 'sw'
    ? `Habari,\n\nAsante kwa ombi lako la taarifa ya M-Pesa. Badala ya taarifa kamili, ninatuma muhtasari uliothibitishwa (${i.period}) unaoonyesha kile unachohitaji:\n\n${bullets}\n\nKitambulisho cha uthibitisho: ${i.hash}. Kama una swali mahususi, niko tayari kujibu.\n\nAsante.`
    : `Hello,\n\nThank you for asking for my M-Pesa statement. Instead of the full statement, I'm sharing a verified summary (${i.period}) that covers what you need:\n\n${bullets}\n\nProof ID: ${i.hash}. If you need anything specific, I'm happy to answer.\n\nThank you.`;
}
