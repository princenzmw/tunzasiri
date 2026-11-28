import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, Schema, type GenerativeModel } from 'firebase/ai';
import { firebaseApp, cloudReady, cloudWhy, type Flags } from './firebase';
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
/** The very first on-device call also loads Gemini Nano into memory, which can take well over 8 s on a laptop. */
export const COLD_BUDGET_MS = 25000;
export const COLD_COVER_MS = 40000;
export const STREAM_STALL_MS = 5000;
/** Build never waits longer than this for the cloud to finish its background check; it uses rules this time instead. */
export const CLOUD_WAIT_BUILD_MS = 2000;
const cloudError = () => new Error(cloudWhy() === 'rejected' ? 'App Check rejected this browser (403)' : cloudWhy() === 'connecting' ? 'cloud still connecting' : 'cloud unreachable');

/** Last AI failure, so the UI can explain a fallback calmly instead of failing silently. */
export let lastAIError = '';
/** Calm, human reason for a failed AI call (never shown as an error: the app silently uses rules instead). */
export function describeAIError(e: unknown): string {
  const m = String((e as any)?.message ?? e) + ' ' + String((e as any)?.customErrorData?.status ?? '');
  return /wording check failed/i.test(m) ? 'its wording did not pass the quality check'
    : /own figures/i.test(m) ? 'it wrote its own numbers'
    : /placeholder missing/i.test(m) ? 'it dropped a placeholder'
    : /timeout|stalled/i.test(m) ? 'the AI took too long'
    : /still connecting/i.test(m) ? 'the cloud was still connecting'
    : /unreachable/i.test(m) ? 'the cloud is not reachable'
    : /\b429\b|quota|exhaust|too many requests|rate/i.test(m) ? 'the free AI quota is busy'
    : /app ?check|attestation|\b401\b|\b403\b/i.test(m) ? 'the cloud could not verify this browser'
    : /LanguageModel|on-device|API_NOT_ENABLED|not available/i.test(m) ? 'on-device AI is not available here'
    : 'the AI call failed';
}
const why = (e: unknown) => { console.warn('[TunzaSiri AI]', e); lastAIError = describeAIError(e); };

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

// ---- Gemini Nano warm-up ---------------------------------------------------------------------------------------
export type Warm = 'cold' | 'warming' | 'warm' | 'failed';
let warmState: Warm = 'cold';
let warmP: Promise<Warm> | undefined;
let warmSession: { destroy?: () => void } | undefined;
const warmListeners = new Set<(w: Warm) => void>();
const setWarm = (w: Warm) => { warmState = w; warmListeners.forEach((f) => f(w)); };
export const nanoWarmState = () => warmState;
export const onWarmChange = (f: (w: Warm) => void) => { warmListeners.add(f); };
const onDeviceRoute = () => routedMode === InferenceMode.PREFER_ON_DEVICE || routedMode === InferenceMode.ONLY_ON_DEVICE;
/** Seconds-long budget for the first on-device call, normal budget once the model is in memory. */
export const firstBudget = (warm: Warm = warmState, onDevice = onDeviceRoute()) => (onDevice && warm !== 'warm' ? COLD_BUDGET_MS : AI_TIMEOUT_MS);

/**
 * Load Gemini Nano into memory in the background (page load, only when Chrome already has the model: no download is
 * ever triggered). A tiny first prompt runs so the first real request is already warm. Uses the browser's own API,
 * so it makes no network request and needs no Firebase.
 */
export function warmNano(): Promise<Warm> {
  const LM = (self as any).LanguageModel;
  if (!LM || simulateNoNano) return Promise.resolve('failed');
  if (warmP) return warmP;
  setWarm('warming');
  warmP = (async (): Promise<Warm> => {
    try {
      if ((await LM.availability()) !== 'available') throw new Error('not available');
      const opts = { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] };
      const session = await LM.create(opts).catch(() => LM.create());
      warmSession = session;
      await withTimeout(session.prompt('Reply with the single word: ok'), 90000);
      setWarm('warm'); return 'warm';
    } catch (e) { console.warn('[TunzaSiri] Nano warm-up skipped', e); warmP = undefined; setWarm('failed'); return 'failed'; }
  })();
  return warmP;
}
void warmSession;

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
  if (routedMode === undefined) return routedMode; // rules: never even initialise Firebase
  const app = firebaseApp();
  if (!app) return routedMode;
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

export interface PickInput {
  requester: string; request: string; facts: ClaimValue[]; typical: ClaimId[];
  /** Only the "Someone else" requester sends free text; presets send none (the request is still used locally). */
  sendRequest: boolean;
}

/** Exactly what the fact picker sends (to Nano or the cloud): fact names and descriptions only, never values. */
export function pickPayload(i: PickInput) {
  const available = new Set(i.facts.map((f) => f.id));
  return {
    requester: i.requester,
    request: i.sendRequest ? scrubRequest(i.request) : '',
    typical: i.typical.filter((id) => available.has(id)),
    availableFacts: CLAIMS.filter((c) => available.has(c.id)).map((c) => ({ id: c.id, label: c.label, describe: c.describe })),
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
Typical facts for this requester: ${p.typical.join(', ') || 'period, avg_income'}
Available facts (id: name, meaning):
${p.availableFacts.map((f) => `- ${f.id}: ${f.label}, ${f.describe}`).join('\n')}

Rules:
1. Data minimisation is the core rule. Start from the typical list. Add a fact ONLY if "What they asked for" clearly needs it. Never pick everything.
2. Always include "period".
3. For each picked fact, give a very short reason (max 8 words, no numbers) why this requester needs it.
4. In "withheld", list exactly 3 things you deliberately left out, 1 to 3 words each (e.g. "loan repayments", "who you pay").
Return compact JSON only.`;
}

/** Choose the facts this requester needs. Sentences are NOT written by the model: the device uses deterministic wording. */
export async function pickClaims(i: PickInput): Promise<AIResult<Pick> | undefined> {
  lastAIError = '';
  if (!pickerModel || !i.facts.length) return undefined;
  const payload = pickPayload(i);
  const prompt = pickPrompt(payload);
  const t0 = performance.now();
  try {
    if (routedMode === InferenceMode.ONLY_IN_CLOUD && !(await cloudReady(CLOUD_WAIT_BUILD_MS))) throw cloudError();
    // First on-device call: the model may still be loading (warm-up). Wait for it inside the cold budget, then run the call.
    const budget = firstBudget();
    if (onDeviceRoute() && warmState === 'warming' && warmP) await withTimeout(warmP, budget).catch(() => undefined);
    const left = Math.max(3000, budget - (performance.now() - t0));
    const res = await withTimeout(pickerModel.generateContent(prompt), left);
    const parsed = JSON.parse(res.response.text()) as { claims?: { id: ClaimId; reason?: string }[]; withheld?: string[] };
    const raw = (parsed.claims ?? []).map((c) => ({ id: c.id, sentence: '', reason: cleanText(c.reason ?? '') }));
    const minimized = minimizeSelection(raw, i.typical, i.request, i.facts, (parsed.withheld ?? []).map(cleanText).filter(Boolean));
    if (!minimized.claims.length) return undefined;
    const source = sourceOf(res.response.inferenceSource);
    if (source === 'on_device') setWarm('warm');
    return { value: minimized, source, ms: Math.round(performance.now() - t0), bytes: new TextEncoder().encode(prompt).length, payload: JSON.stringify(payload, null, 2) };
  } catch (e) { why(e); return undefined; }
}

// ---------------------------------------------------------------------------------------------
// Cover note with placeholders: the model writes words, the device fills in numbers.
// ---------------------------------------------------------------------------------------------
export type Lang = 'en' | 'sw';
export interface CoverClaim { id: string; label: string; text: string; textSw: string }
export interface CoverInput { requester: string; lang: Lang; claims: CoverClaim[]; period: string; hash: string }

export const PERIOD_TOKEN = '{PERIOD}';
export const BULLETS_TOKEN = '{CLAIMS_BULLETS}';
export const PROOF_TOKEN = '{PROOF_ID}';
const TOKENS = [PERIOD_TOKEN, BULLETS_TOKEN, PROOF_TOKEN];


/** Exactly what the cover-note prompt contains: requester type, language and three placeholder tokens. Nothing else. */
export function coverPayload(i: CoverInput) {
  return { requester: i.requester, language: i.lang === 'sw' ? 'Kiswahili' : 'English', placeholders: [...TOKENS] };
}

export function coverPrompt(p: ReturnType<typeof coverPayload>): string {
  return `Write a short, warm, polite message in ${p.language} (60 to 90 words), written by an applicant to their ${p.requester}. Write as the applicant ("I"); do not mention any country or say where you are writing from.
They were asked for a full mobile-money statement. Instead they share a verified summary covering ${PERIOD_TOKEN}.
Use exactly this layout:
Line 1: a greeting.
Then one or two sentences saying the summary has what is needed to decide.
Then a sentence ending with a colon, followed by ${BULLETS_TOKEN} alone on the next line (the app replaces it with the verified facts).
Then one sentence saying it can be checked with proof ID ${PROOF_TOKEN}, and an offer to answer any question.
Do NOT write any digits or amounts yourself. No names, no [brackets], no markdown, no sign-off name. Keep every {TOKEN} exactly as written. Plain, natural ${p.language}.`;
}

/** Bullet block: always our own lines, never model-written. */
const BULLET = '\u2022 ';
export const coverBullets = (i: CoverInput) => i.claims.map((c) => BULLET + (i.lang === 'sw' ? c.textSw : c.text)).join('\n');

/**
 * Put the bullet block on its own lines with a proper lead-in, wherever the model placed the token.
 * "Overall, {CLAIMS_BULLETS}" becomes "Overall:" + blank line + bullets; trailing text starts a new paragraph.
 */
export function placeBullets(raw: string, bullets: string): string {
  const [head, ...rest] = raw.split(BULLETS_TOKEN);
  let before = head.replace(/[ \t]+$/g, '').replace(/\n+$/g, '');
  let after = rest.join('').replace(/^[\s,;.\-\u2013\u2014]+/, '');
  if (before) {
    if (/[,;\-\u2013\u2014]$/.test(before)) before = before.replace(/[,;\-\u2013\u2014\s]+$/, '') + ':';
    else if (!/[.:!?]$/.test(before)) before += ':';
  }
  if (after) after = after.charAt(0).toUpperCase() + after.slice(1);
  return (before ? before + '\n\n' : '') + bullets + (after ? '\n\n' + after : '');
}

/** Replace placeholders with verified text on the device. Returns undefined if one is missing (then the template is used). */
export function fillCover(raw: string, i: CoverInput, partial = false): string | undefined {
  if (!partial && !TOKENS.every((t) => raw.includes(t))) return undefined;
  let t = raw.includes(BULLETS_TOKEN) ? placeBullets(raw, coverBullets(i)) : raw;
  t = t.split(PERIOD_TOKEN).join(i.period).split(PROOF_TOKEN).join(i.hash);
  return t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Model text must contain no figures of its own (tokens removed first). */
export function coverHasOwnFigures(raw: string): boolean {
  return extractNumbers(raw.replace(/\{[A-Z_]+\}/g, '')).some((x) => x.n >= 10 || x.pct);
}

const STOP = new Set(('the a an and or but to of in on for with at by from as is are was were be been it this that these those i me my we our you your ' +
  'so if not no can will would could should may might do does did have has had than then there here also very more most about into over under up out ' +
  'which who whom what when where how all any each some such only just thank thanks please kindly hope').split(' '));
const POLITE = /\b(thank|thanks|please|kindly|appreciate|happy|glad|pleased|hope|grateful)\b/i;
const BOILERPLATE = /(as an ai|language model|here is|here's|here are|sure[,!]|certainly[,!]|of course[,!]|\[|\]|\*\*|^#|```)/i;

/**
 * Wording gate for AI-written English notes. Returns the reason the text is not good enough, or undefined if it passes.
 * (Kiswahili never goes through AI: see coverUsesAI.) Checks the model's own words only; tokens are removed first.
 */
export function coverWordingProblem(raw: string): string | undefined {
  const t = raw.replace(/\{[A-Z_]+\}/g, ' ').trim();
  if (/[^\x20-\x7E\n\u2018\u2019\u201C\u201D\u2013\u2014\u2022]/.test(t)) return 'unexpected characters';
  if (BOILERPLATE.test(t)) return 'chat boilerplate';
  const words = t.toLowerCase().match(/[a-z']+/g) ?? [];
  if (words.length < 15 || words.length > 130) return 'length';
  if (words.some((w) => w.length > 18)) return 'garbled word';
  if (words.filter((w) => STOP.has(w)).length / words.length < 0.28) return 'not fluent English';
  for (let k = 0; k < words.length - 1; k++) if (words[k] === words[k + 1] && words[k].length > 2) return 'repetition';
  const grams = new Map<string, number>();
  for (let k = 0; k + 3 < words.length; k++) { const g = words.slice(k, k + 4).join(' '); grams.set(g, (grams.get(g) ?? 0) + 1); if ((grams.get(g) ?? 0) > 1) return 'repetition'; }
  if (!POLITE.test(t)) return 'tone';
  if (!/\b(i|i'm|my|me)\b/i.test(t)) return 'not written as the applicant';
  return undefined;
}

/** Kiswahili cover notes are hand-written and vetted (on-device AI Kiswahili is not reliable enough); English may use AI. */
export const coverUsesAI = (lang: Lang) => lang === 'en';

export async function coverNote(i: CoverInput, onText: (filled: string) => void): Promise<AIResult<string> | undefined> {
  lastAIError = '';
  if (!coverUsesAI(i.lang)) { lastAIError = 'Kiswahili notes use vetted wording'; return undefined; }
  if (!coverModel) return undefined;
  const payload = coverPayload(i);
  const prompt = coverPrompt(payload);
  const t0 = performance.now();
  let raw = '';
  try {
    if (routedMode === InferenceMode.ONLY_IN_CLOUD && !(await cloudReady())) throw cloudError();
    const cold = firstBudget() > AI_TIMEOUT_MS;
    if (onDeviceRoute() && warmState === 'warming' && warmP) await withTimeout(warmP, COLD_BUDGET_MS).catch(() => undefined);
    await withTimeout((async () => {
      const res = await withTimeout(coverModel!.generateContentStream(prompt), cold ? COLD_BUDGET_MS : AI_TIMEOUT_MS);
      const it = res.stream[Symbol.asyncIterator]();
      let first = true;
      for (;;) {
        // The first chunk may need the cold budget; after that, a stream silent for 5 s is stalled.
        const wait = first && cold ? COLD_BUDGET_MS : first ? AI_TIMEOUT_MS : STREAM_STALL_MS;
        const n = await withTimeout(it.next(), wait).catch((e) => { throw /^timeout/.test(String(e?.message)) ? new Error(first ? 'timeout: no first words' : 'stalled: no data for 5 s') : e; });
        if (n.done) break;
        first = false;
        raw += n.value.text(); onText(fillCover(raw, i, true) ?? raw);
      }
      const r = await res.response;
      (coverNote as any)._src = String(r.inferenceSource ?? '').toLowerCase();
    })(), cold ? COLD_COVER_MS : COVER_TIMEOUT_MS);
    if (coverHasOwnFigures(raw)) throw new Error('model wrote its own figures');
    const bad = coverWordingProblem(raw);
    if (bad) throw new Error('wording check failed: ' + bad);
    const filled = fillCover(raw, i);
    if (!filled) throw new Error('placeholder missing');
    const source = sourceOf((coverNote as any)._src);
    if (source === 'on_device') setWarm('warm');
    return { value: filled, source, ms: Math.round(performance.now() - t0), bytes: new TextEncoder().encode(prompt).length, payload: JSON.stringify(payload, null, 2) };
  } catch (e) { why(e); return undefined; }
}

/** Rules fallback and the default for Kiswahili: hand-written, vetted wording; only verified facts are inserted. */
export const COVER_CLOSING: Record<string, { en: string; sw: string }> = {
  'landlord / agent': { en: "I hope this shows that I can pay the rent reliably.", sw: 'Ninatumaini muhtasari huu unatosha kukuonyesha uwezo wangu wa kulipa kodi.' },
  'lender / sacco': { en: 'I hope this is enough to assess my ability to repay a loan.', sw: 'Ninatumaini muhtasari huu unatosha kutathmini uwezo wangu wa kulipa mkopo.' },
  'employer / hr': { en: 'I hope this is enough to confirm my current income.', sw: 'Ninatumaini muhtasari huu unatosha kuthibitisha kipato changu cha sasa.' },
};
const closingFor = (i: CoverInput) => COVER_CLOSING[i.requester.toLowerCase()] ?? { en: 'I hope this is enough to answer your request.', sw: 'Ninatumaini muhtasari huu unatosha kujibu ombi lako.' };

export function coverTemplate(i: CoverInput): string {
  const bullets = coverBullets(i);
  const c = closingFor(i);
  return i.lang === 'sw'
    ? `Habari,\n\nAsante kwa ombi lako la taarifa yangu ya M-Pesa. Ili kulinda faragha ya watu ninaofanya nao miamala, nimeandaa muhtasari uliothibitishwa wa kipindi cha ${i.period}, wenye taarifa unazohitaji tu:\n\n${bullets}\n\n${c.sw} Unaweza kuthibitisha muhtasari huu mwenyewe kupitia kiungo au msimbo wa QR wa TunzaSiri (Proof ID: ${i.hash}); uthibitisho hufanyika kwenye kifaa chako. Ukihitaji ufafanuzi wowote, niko tayari kukujibu.\n\nAsante kwa muda wako.`
    : `Hello,\n\nThank you for asking for my M-Pesa statement. To protect the privacy of the people I transact with, I'm sharing a verified summary covering ${i.period}, with only the facts you need:\n\n${bullets}\n\n${c.en} You can check this summary yourself with the TunzaSiri link or QR code (Proof ID: ${i.hash}); the check runs on your own device. If you need anything specific, I'm happy to answer.\n\nThank you for your time.`;
}
