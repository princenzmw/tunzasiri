import type { GenerativeModel } from 'firebase/ai';
import { firebaseApp, firebaseAppAsync, sdk, cloudReady, cloudWhy, type Flags } from './firebase';
import { InferenceMode } from './modes';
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

/** Cloud: time allowed for the first words. */
export const AI_TIMEOUT_MS = 8000;
/**
 * On-device: time allowed for the first words once Gemini Nano is in memory. Real integrated-GPU laptops need well
 * over 8 s to clone a session and read the prompt (Prince's Radeon 780M: an 8 s limit always fell back to rules).
 */
export const DEVICE_FIRST_MS = 30000;
/** The very first on-device call may also have to load the model into memory. */
export const COLD_BUDGET_MS = 45000;
/** While words are arriving, a gap longer than this means the stream has stalled. Every chunk resets it. */
export const STREAM_STALL_MS = 5000;
/** Absolute ceilings, only ever reached while words keep flowing (no fixed total limit cuts a working stream short). */
export const DEVICE_CAP_MS = 90000;
export const CLOUD_CAP_MS = 20000;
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

export function withTimeout<T>(p: Promise<T>, ms: number, msg = `timeout after ${ms} ms`): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(msg)), ms);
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
const pickCloudSchema = (Schema: NonNullable<ReturnType<typeof sdk>>['Schema']) => Schema.object({
  properties: {
    claims: Schema.array({ items: Schema.object({ properties: { id: Schema.enumString({ enum: CLAIM_IDS }), reason: Schema.string() } }) }),
    withheld: Schema.array({ items: Schema.string() }),
  },
});

// ---- Diagnostics (?diag) ----------------------------------------------------------------------------------------
export interface DiagCall {
  id: number; kind: 'pick' | 'cover'; route: string; startedAt: number;
  /** Time to get an on-device session (clone of the warm one, or a brand-new one). */
  sessionMs?: number; session?: 'clone' | 'new';
  firstMs?: number; totalMs?: number; chunks: number; chars: number; outcome: string; source?: Source;
  /** A rejected AI note, kept in memory for ?diag only (never stored, never sent anywhere). */
  rejected?: string;
}
export const diag = {
  lm: false, availability: '', warmCreateMs: 0, warmPromptMs: 0, warmError: '', creates: 0, clones: 0,
  calls: [] as DiagCall[],
};
const diagSubs = new Set<() => void>();
export const onDiag = (f: () => void) => { diagSubs.add(f); };
const diagChanged = () => diagSubs.forEach((f) => { try { f(); } catch { /* diagnostics never break the app */ } });
let callSeq = 0;
let liveCall: DiagCall | undefined;
let liveSignal: AbortSignal | undefined;
function beginCall(kind: DiagCall['kind']): DiagCall {
  const c: DiagCall = { id: ++callSeq, kind, route: String(routedMode ?? 'rules'), startedAt: performance.now(), chunks: 0, chars: 0, outcome: 'running' };
  diag.calls.unshift(c); diag.calls.length = Math.min(diag.calls.length, 20);
  liveCall = c; diagChanged();
  return c;
}
function endCall(c: DiagCall, outcome?: string) {
  if (outcome !== undefined) c.outcome = outcome;
  c.totalMs ??= Math.round(performance.now() - c.startedAt);
  lastAttemptMs = c.totalMs;
  if (liveCall === c) liveCall = undefined;
  diagChanged();
}
/** How long the last AI attempt ran, success or not (the ledger shows it even when rules were used). */
export let lastAttemptMs = 0;

// ---- Gemini Nano: one warm session, cloned per call --------------------------------------------------------------
export type Warm = 'cold' | 'warming' | 'warm' | 'failed';
let warmState: Warm = 'cold';
let warmP: Promise<Warm> | undefined;
/** The warm base session. Never prompted directly and never destroyed: it keeps Nano in memory, calls use clones. */
let baseSession: any;
const BASE_OPTS: { expectedInputs: { type: 'text'; languages: string[] }[]; expectedOutputs: { type: 'text'; languages: string[] }[] } = { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] };
const warmListeners = new Set<(w: Warm) => void>();
const setWarm = (w: Warm) => { warmState = w; warmListeners.forEach((f) => f(w)); diagChanged(); };
export const nanoWarmState = () => warmState;
export const onWarmChange = (f: (w: Warm) => void) => { warmListeners.add(f); };
const onDeviceRoute = () => routedMode === InferenceMode.PREFER_ON_DEVICE || routedMode === InferenceMode.ONLY_ON_DEVICE;
/** Time allowed for the first words: long while Nano loads, still generous once warm (integrated GPUs), 8 s for the cloud. */
export const firstBudget = (warm: Warm = warmState, onDevice = onDeviceRoute()) => (!onDevice ? AI_TIMEOUT_MS : warm === 'warm' ? DEVICE_FIRST_MS : COLD_BUDGET_MS);

/**
 * Load Gemini Nano into memory in the background (page load, only when Chrome already has the model: no download is
 * ever triggered). Creates ONE base session and runs a tiny prompt on a clone of it, so the real calls (which clone the
 * same base) skip session start-up. Uses the browser's own API: no network request, no Firebase.
 */
export function warmNano(): Promise<Warm> {
  const LM = (self as any).LanguageModel;
  if (!LM || simulateNoNano) return Promise.resolve('failed');
  if (warmP) return warmP;
  setWarm('warming');
  warmP = (async (): Promise<Warm> => {
    try {
      diag.lm = true;
      diag.availability = await LM.availability(BASE_OPTS).catch(() => LM.availability());
      if (diag.availability !== 'available') throw new Error('availability: ' + diag.availability);
      let t = performance.now();
      if (!baseSession) { baseSession = await LM.create(BASE_OPTS).catch(() => LM.create()); diag.creates++; }
      diag.warmCreateMs = Math.round(performance.now() - t); diagChanged();
      t = performance.now();
      const probe = typeof baseSession.clone === 'function' ? await baseSession.clone() : baseSession;
      if (probe !== baseSession) diag.clones++;
      await withTimeout(probe.prompt('Reply with the single word: ok'), 120000, 'timeout: warm-up prompt over 120 s');
      if (probe !== baseSession) probe.destroy?.();
      diag.warmPromptMs = Math.round(performance.now() - t);
      setWarm('warm'); return 'warm';
    } catch (e) { console.warn('[TunzaSiri] Nano warm-up skipped', e); diag.warmError = String((e as any)?.message ?? e).slice(0, 160); warmP = undefined; setWarm('failed'); return 'failed'; }
  })();
  return warmP;
}

/** Wraps a Chrome session so every prompt carries the current call's abort signal (a timed-out call really stops). */
function wrapSession(s: any): any {
  return {
    prompt: (input: unknown, opts?: object) => s.prompt(input, { ...opts, signal: liveSignal }),
    promptStreaming: (input: unknown, opts?: object) => s.promptStreaming(input, { ...opts, signal: liveSignal }),
    destroy: () => { try { s.destroy?.(); } catch { /* already gone */ } },
    measureInputUsage: (...a: unknown[]) => s.measureInputUsage?.(...a),
    get inputUsage() { return s.inputUsage; }, get inputQuota() { return s.inputQuota; },
  };
}
/**
 * Session source handed to Firebase AI Logic's on-device adapter. The SDK asks for a fresh session per call (and
 * destroys the previous one); we hand it a clone of the warm base session instead of paying LanguageModel.create()
 * again, and time it for the diagnostics panel. Falls back to create() if cloning is not possible.
 */
const sessionProvider = {
  availability: (o?: unknown) => (self as any).LanguageModel.availability(o ?? BASE_OPTS),
  params: () => (self as any).LanguageModel.params?.(),
  async create(o?: unknown) {
    const LM = (self as any).LanguageModel;
    const c = liveCall; const t = performance.now();
    let s: any; let how: 'clone' | 'new' = 'clone';
    if (baseSession && typeof baseSession.clone === 'function') { try { s = await baseSession.clone({ signal: liveSignal }); diag.clones++; } catch { s = undefined; } }
    if (!s) { how = 'new'; s = await LM.create(o ?? BASE_OPTS).catch(() => LM.create()); diag.creates++; }
    if (c) { c.sessionMs = Math.round(performance.now() - t); c.session = how; diagChanged(); }
    return wrapSession(s);
  },
};
/** Point a model's on-device adapter at the shared warm session (no-op if the SDK has no on-device adapter). */
function useWarmSessions(m: GenerativeModel) {
  const a = (m as any).chromeAdapter;
  if (a && typeof a === 'object' && 'languageModelProvider' in a) a.languageModelProvider = sessionProvider;
}

/**
 * Run one streamed request with honest timing: a first-words budget, a stall timer reset by every chunk, and an
 * absolute ceiling that is only reached while words keep flowing. On timeout the request is aborted and its stream
 * cancelled, so no late text can ever reach the screen after a fallback.
 */
export interface Budget { first: number; stall: number; cap: number }
export const budgetFor = (onDevice = onDeviceRoute(), warm: Warm = warmState): Budget =>
  onDevice ? { first: firstBudget(warm, true), stall: STREAM_STALL_MS, cap: DEVICE_CAP_MS } : { first: AI_TIMEOUT_MS, stall: STREAM_STALL_MS, cap: CLOUD_CAP_MS };

interface StreamResult { stream: AsyncIterable<{ text(): string }>; response: Promise<{ inferenceSource?: unknown }> }
export async function drainStream(start: () => Promise<StreamResult>, c: DiagCall, b: Budget, onText?: (raw: string) => void): Promise<{ text: string; reported: unknown }> {
  const ac = new AbortController(); liveSignal = ac.signal;
  const t0 = c.startedAt;
  let it: AsyncIterator<{ text(): string }> | undefined;
  let text = '';
  const s = (ms: number) => Math.round(ms / 1000);
  try {
    const res = await withTimeout(start(), Math.max(50, b.first - (performance.now() - t0)), `timeout: no words within ${s(b.first)} s`);
    it = res.stream[Symbol.asyncIterator]();
    for (;;) {
      const el = performance.now() - t0;
      if (el >= b.cap) throw new Error(`timeout: still writing after ${s(b.cap)} s`);
      const first = c.chunks === 0;
      const wait = first ? Math.max(50, b.first - el) : Math.min(b.stall, Math.max(50, b.cap - el));
      const step = await withTimeout(it.next(), wait, first ? `timeout: no words within ${s(b.first)} s` : `stalled: no new words for ${s(wait)} s`);
      if (step.done) break;
      const piece = step.value?.text?.() ?? '';
      if (first) c.firstMs = Math.round(performance.now() - t0);
      c.chunks++; c.chars += piece.length; text += piece;
      onText?.(text); diagChanged();
    }
    const r = await withTimeout(res.response, Math.max(b.stall, 2000), 'stalled: response did not close');
    c.outcome = 'ok';
    return { text, reported: r?.inferenceSource };
  } catch (e) {
    c.outcome = String((e as any)?.message ?? e).slice(0, 160);
    try { ac.abort(); } catch { /* ignore */ }
    try { void it?.return?.(); } catch { /* ignore */ }
    throw e;
  } finally {
    if (liveSignal === ac.signal) liveSignal = undefined;
    c.totalMs = Math.round(performance.now() - t0);
  }
}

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
  const S = sdk();
  if (!app || !S) return routedMode; // the SDK loads in the background; callers await loadSdk() before routing
  const { getAI, getGenerativeModel, GoogleAIBackend } = S;
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  pickerModel = getGenerativeModel(ai, {
    mode: routedMode as any,
    onDeviceParams: { createOptions: BASE_OPTS, promptOptions: { responseConstraint: pickSchema } },
    inCloudParams: { model: flags.cloud_model, generationConfig: { temperature: 0.1, responseMimeType: 'application/json', responseSchema: pickCloudSchema(S.Schema) } },
  });
  coverModel = getGenerativeModel(ai, { mode: routedMode as any, onDeviceParams: { createOptions: BASE_OPTS }, inCloudParams: { model: flags.cloud_model, generationConfig: { temperature: 0.4 } } });
  useWarmSessions(pickerModel); useWarmSessions(coverModel);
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
  try { return await LM.availability(BASE_OPTS).catch(() => LM.availability()); } catch { return 'unavailable'; }
}

/**
 * Explicit, user-initiated Gemini Nano download (must be called from a click).
 * Never awaited by build(): the proof is built immediately with the cloud or rules while this runs.
 */
export async function downloadNano(flags: Flags, onProgress: (p: number) => void): Promise<string> {
  const LM = (self as any).LanguageModel;
  if (!LM) return 'unsupported';
  const app = await firebaseAppAsync();
  const S = sdk();
  if (!app || !S) return 'unavailable';
  try {
    if (!downloadModel) {
      const { getAI, getGenerativeModel, GoogleAIBackend } = S;
      const ai = getAI(app, { backend: new GoogleAIBackend() });
      downloadModel = getGenerativeModel(ai, { mode: InferenceMode.PREFER_ON_DEVICE as any, inCloudParams: { model: flags.cloud_model } });
    }
    await downloadModel.initializeDeviceModel(onProgress);
    return await LM.availability(BASE_OPTS).catch(() => LM.availability());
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

/**
 * Core facts per requester: the AI refines the recommended preset, it never thins it out. If a pick leaves out any
 * available core fact, the core is merged back in (the user can still untick facts themselves before sealing).
 * "Someone else" has no fixed needs, so only the statement period is core there.
 */
export function coreFacts(requesterId: string, presetClaims: ClaimId[]): ClaimId[] {
  return requesterId === 'custom' ? ['period'] : presetClaims;
}
export function withCore(picked: ClaimId[], core: ClaimId[], available: Iterable<ClaimId>): { ids: ClaimId[]; added: ClaimId[] } {
  const have = new Set(available);
  const added = core.filter((id) => have.has(id) && !picked.includes(id));
  // core first in preset order, then any extra facts the AI added
  const ids = [...core.filter((id) => have.has(id)), ...picked.filter((id) => !core.includes(id))];
  return { ids, added };
}

/** Strip any figure or identifier-like token from model-written text (reasons, withheld items). */
const cleanText = (s: string) => (extractNumbers(s).length ? '' : String(s).replace(/[<>]/g, '').trim().slice(0, 140));

export function pickPrompt(p: ReturnType<typeof pickPayload>): string {
  // Kept short on purpose: Gemini Nano reads every token on the device, and a short prompt plus a short JSON answer
  // is what keeps fact picking fast on integrated-GPU laptops.
  return `Pick the facts this requester needs instead of a full mobile-money statement: all Typical facts, plus only what Request adds. You see fact names only, never amounts. Write no numbers.
Requester: ${p.requester}
Request: ${p.request || '(none)'}
Typical: ${p.typical.join(', ') || 'period, avg_income'}
Facts:
${p.availableFacts.map((f) => `${f.id}: ${f.label} (${f.describe})`).join('\n')}
Rules: ALWAYS include every Typical fact (that is what this requester needs to decide). Add an extra fact only if Request clearly needs it. Never pick everything.
Each reason: max 6 words. withheld: exactly 3 items left out, 1-3 words each.
JSON only.`;
}

/** Choose the facts this requester needs. Sentences are NOT written by the model: the device uses deterministic wording. */
export async function pickClaims(i: PickInput, onProgress?: (chars: number) => void): Promise<AIResult<Pick> | undefined> {
  lastAIError = ''; lastAttemptMs = 0;
  if (!pickerModel || !i.facts.length) return undefined;
  const payload = pickPayload(i);
  const prompt = pickPrompt(payload);
  const c = beginCall('pick');
  try {
    if (routedMode === InferenceMode.ONLY_IN_CLOUD && !(await cloudReady(CLOUD_WAIT_BUILD_MS))) throw cloudError();
    const b = budgetFor();
    // First on-device call: the model may still be loading (warm-up). That wait counts inside the same first-words budget.
    if (onDeviceRoute() && warmState === 'warming' && warmP) await withTimeout(warmP, b.first).catch(() => undefined);
    const model = pickerModel;
    const { text, reported } = await drainStream(() => model.generateContentStream(prompt) as unknown as Promise<StreamResult>, c, budgetFor(), (t) => onProgress?.(t.length));
    const parsed = JSON.parse(text) as { claims?: { id: ClaimId; reason?: string }[]; withheld?: string[] };
    const raw = (parsed.claims ?? []).map((x) => ({ id: x.id, sentence: '', reason: cleanText(x.reason ?? '') }));
    const minimized = minimizeSelection(raw, i.typical, i.request, i.facts, (parsed.withheld ?? []).map(cleanText).filter(Boolean));
    if (!minimized.claims.length) throw new Error('model picked no known fact');
    const source = sourceOf(reported);
    c.source = source;
    if (source === 'on_device') setWarm('warm');
    endCall(c, 'ok');
    return { value: minimized, source, ms: c.totalMs ?? 0, bytes: new TextEncoder().encode(prompt).length, payload: JSON.stringify(payload, null, 2) };
  } catch (e) {
    endCall(c, e instanceof SyntaxError ? 'unreadable JSON from the model' : String((e as any)?.message ?? e).slice(0, 160)); why(e); return undefined;
  }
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
  return `You are an applicant writing to your ${p.requester}. They asked YOU for your full mobile-money statement. Instead, you are sending them a verified summary covering ${PERIOD_TOKEN}.
Write a short, warm, polite message in ${p.language} (60 to 90 words) in the first person ("I"). You are the one sharing; they are the one deciding. Do not mention any country.
Use exactly this layout:
Line 1: exactly "Hello," (no names).
Then one or two sentences saying the summary has what is needed to decide.
Then a sentence ending with a colon, followed by ${BULLETS_TOKEN} alone on the next line (the app replaces it with the verified facts).
Then one sentence saying it can be checked with proof ID ${PROOF_TOKEN}, and an offer to answer any question.
Do NOT write any digits or amounts yourself. No names, no [brackets], no markdown, no sign-off or name at the end. Keep every {TOKEN} exactly as written, with curly braces. Plain, natural ${p.language}.
Two examples, written as the applicant (vary the wording; do not copy them):
Example 1:
Hello,
Thank you for considering my application. Instead of my full statement, I am sharing a verified summary covering ${PERIOD_TOKEN}, which shows what you need to decide. It confirms:
${BULLETS_TOKEN}
You can check it yourself with proof ID ${PROOF_TOKEN}. I am happy to answer any questions.
Example 2:
Hello,
I hope you are well. To keep the details of the people I transact with private, I am sending a verified summary of my M-Pesa activity for ${PERIOD_TOKEN} rather than the full statement. The key facts are:
${BULLETS_TOKEN}
Please verify it with proof ID ${PROOF_TOKEN}. Thank you for your time, and do let me know if you need anything else.`;
}

/**
 * The bullets for a cover note: EVERY sealed claim, in sealed order, including the always-included statement period
 * (labelled, since its value alone reads oddly). A period-only proof therefore still gets one natural bullet.
 */
export interface SealedForCover { id: string; label: string; final: string; displaySw: string; unconfirmed?: boolean }
export function coverClaims(sealed: SealedForCover[]): CoverClaim[] {
  return sealed.map((c) => c.id === 'period'
    ? { id: c.id, label: c.label, text: `Statement period: ${c.final}`, textSw: `Kipindi cha taarifa: ${c.displaySw}` }
    : c.id === 'account_holder'
    ? { id: c.id, label: c.label, text: `Account holder: ${c.final}`, textSw: `Mwenye akaunti: ${c.displaySw}` }
    : { id: c.id, label: c.label, text: c.final, textSw: c.unconfirmed ? `${c.displaySw} (haijathibitishwa)` : c.displaySw });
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
  // Orphan colons around the slot ("decision. :", a lone ":" line) collapse into one clean lead-in colon.
  let before = head.replace(/\s+$/g, '').replace(/([^\s:])[.!?,;]?\s*:+$/, '$1:');
  let after = rest.join('').replace(/^[\s,;:.\-\u2013\u2014]+/, '');
  if (before) {
    if (/[,;\-\u2013\u2014]$/.test(before)) before = before.replace(/[,;\-\u2013\u2014\s]+$/, '') + ':';
    else if (!/[.:!?]$/.test(before)) before += ':';
  }
  if (after) after = after.charAt(0).toUpperCase() + after.slice(1);
  return (before ? before + '\n\n' : '') + bullets + (after ? '\n\n' + after : '');
}

/**
 * Small models often write the placeholders in their own style: [PROOF_ID], <PERIOD>, {{CLAIMS BULLETS}}, [Proof ID].
 * Map every recognisable variant to the exact token so the device can fill it.
 */
const TOKEN_ALIASES: [RegExp, string][] = [
  [/[[{<]{1,2}\s*(?:statement[\s_-]*)?period\s*[\]}>]{1,2}/gi, PERIOD_TOKEN],
  [/[[{<]{1,2}\s*(?:verified[\s_-]*)?(?:claims?|facts?)[\s_-]*(?:bullets?|list)\s*[\]}>]{1,2}/gi, BULLETS_TOKEN],
  [/[[{<]{1,2}\s*proof[\s_-]*id\s*[\]}>]{1,2}/gi, PROOF_TOKEN],
];
export function normalizeTokens(raw: string): string {
  return TOKEN_ALIASES.reduce((t, [re, tok]) => t.replace(re, tok), raw);
}
/** Any bracketed placeholder that is not one of our three tokens, e.g. [Landlord/Agent Name], {NAME}, <your name>. */
const STRAY_PLACEHOLDER = /\[[^\]\n]{1,60}\]|\{(?!PERIOD\}|CLAIMS_BULLETS\}|PROOF_ID\})[^}\n]{1,60}\}|<[^>\n]{1,60}>/;
const SIGN_OFF = /^(sincerely|yours (sincerely|faithfully|truly)|(best|kind|warm|warmest)( regards)?|regards|best wishes|respectfully|thank you|thanks)[,.!]?$/i;

/**
 * Repair what a small model commonly gets wrong, before any check runs:
 * placeholder style, a bracketed name in the greeting ("Dear [Landlord Name]," becomes "Dear Sir/Madam,"),
 * and a bracketed sign-off name at the end (removed with its dangling "Sincerely,").
 */
export function tidyCover(raw: string): string {
  const lines = normalizeTokens(raw).replace(/\r/g, '').split('\n');
  const g = lines.findIndex((l) => l.trim());
  if (g >= 0 && STRAY_PLACEHOLDER.test(lines[g]) && /^\s*(dear|hello|hi|good (morning|afternoon|day)|greetings)\b/i.test(lines[g]) && lines[g].length < 80) {
    lines[g] = /^\s*dear\b/i.test(lines[g]) ? 'Dear Sir/Madam,' : 'Hello,';
  }
  while (lines.length && (!lines[lines.length - 1].trim() || new RegExp(`^\\s*(?:${STRAY_PLACEHOLDER.source})\\s*$`).test(lines[lines.length - 1]))) lines.pop();
  while (lines.length && SIGN_OFF.test(lines[lines.length - 1].trim()) && lines.length > 3) lines.pop();
  return lines.join('\n').trim();
}

/** Replace placeholders with verified text on the device. Returns undefined if one is missing (then the template is used). */
export function fillCover(raw: string, i: CoverInput, partial = false): string | undefined {
  raw = normalizeTokens(raw);
  if (!partial && !TOKENS.every((t) => raw.includes(t))) return undefined;
  let t = raw.includes(BULLETS_TOKEN) ? placeBullets(raw, coverBullets(i)) : raw;
  t = t.split(PERIOD_TOKEN).join(i.period).split(PROOF_TOKEN).join(i.hash);
  return t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Deterministic final layout for AI-written notes (no extra AI call): greeting on its own line followed by a blank
 * line, exactly one blank line between paragraphs, bullet lines kept together, "Proof ID" capitalised, and a short
 * sign-off in the note's language when the model ended without one.
 */
const SIGN_OFF_TEXT: Record<Lang, string> = { en: 'Thank you for your time.', sw: 'Asante kwa muda wako.' };
const HAS_SIGN_OFF = /\b(thank you|thanks|kind regards|best regards|warm regards|regards|sincerely|yours faithfully|asante)\b/i;
export function polishCover(text: string, lang: Lang): string {
  // Orphan colons anywhere ("decision. :", a line holding only ":") become one clean colon or disappear.
  const lines = text.replace(/\r/g, '').split('\n').map((l) => l.trim().replace(/([^\s:.!?])[.!?]?\s+:+$/, '$1:').replace(/\.:$/, ':')).filter((l) => l && !/^[:;.,\s]+$/.test(l));
  if (!lines.length) return text.trim();
  const isBullet = (l: string) => /^\s*\u2022 /.test(l);
  let out = '';
  lines.forEach((l, k) => { out += k === 0 ? l : (isBullet(l) && isBullet(lines[k - 1]) ? '\n' : '\n\n') + l; });
  out = out.replace(/\bproof[ -]?id\b/gi, 'Proof ID');
  const paras = out.split('\n\n');
  const last = paras[paras.length - 1];
  if (!(HAS_SIGN_OFF.test(last) && !isBullet(last))) out += '\n\n' + SIGN_OFF_TEXT[lang];
  return out;
}

/** Model text must contain no figures of its own (tokens removed first). */
export function coverHasOwnFigures(raw: string): boolean {
  return extractNumbers(normalizeTokens(raw).replace(/\{[A-Z_]+\}/g, '')).some((x) => x.n >= 10 || x.pct);
}

/** What the screen shows while a note streams in: tokens filled, unfinished or unknown placeholders never shown. */
export function previewCover(raw: string, i: CoverInput): string {
  const t = fillCover(tidyCover(raw), i, true) ?? '';
  return t.replace(new RegExp(STRAY_PLACEHOLDER.source, 'g'), '\u2026').replace(/[[{<][^\]}>\n]*$/, '').trimEnd();
}

/** Lines a cover note must never contain: the applicant is the one sharing, the requester is the one deciding. */
const WRONG_SIDE = new RegExp([
  // the requester's voice: the applicant is the one who sends, the requester the one who receives and decides
  String.raw`the (summary|statement|documents?|information|details|proof) (that )?you (have |had )?(sent|provided|shared|submitted|forwarded)`,
  String.raw`you (have |had )?(sent|provided|shared|submitted|forwarded) (me|us)\b`,
  String.raw`thank you for (sending|sharing|providing|submitting|forwarding) (me |us )?(your|the|this) (summary|statement|documents?|information|details|proof)`,
  String.raw`we (need|will need|have) to (make a decision|decide|review|assess|verify)`,
  String.raw`(make|made|reach) (a|our) decision (on|about) your`,
  String.raw`(i|we) appreciate your promptness`,
  String.raw`your (rental |loan |job )?application (has been|is being|was|looks|will be)`,
  String.raw`(i|we) (can|will|shall) (certainly |gladly |happily |now )?(verify|review|assess|process) (the|your) (details|summary|statement|application|documents?)`,
  String.raw`we look forward to`,
].map((x) => `\\b${x}`).join('|'), 'i');

const STOP = new Set(('the a an and or but to of in on for with at by from as is are was were be been it this that these those i me my we our you your ' +
  'so if not no can will would could should may might do does did have has had than then there here also very more most about into over under up out ' +
  'which who whom what when where how all any each some such only just thank thanks please kindly hope').split(' '));
const POLITE = /\b(thank|thanks|please|kindly|appreciate|happy|glad|pleased|hope|grateful)\b/i;
// Chat boilerplate aimed at the model's user ("Here is a polite note", "Sure, here is"), not the tenant's own words
// ("Here are the key facts you asked for:", "here is my summary" stay allowed).
const BOILERPLATE = new RegExp([
  String.raw`as an ai`, String.raw`language model`,
  String.raw`\b(sure|certainly|of course|absolutely|okay|ok)\b[,!.]?\s*(here|i can|i'd|i would|below)`,
  String.raw`^(sure|certainly|of course|absolutely)[,!.]`,
  String.raw`\bhere(?: is|'s|\u2019s| are)\s+(?:a|an|the|your|some|one|two|my suggested)?\s*(?:(?:short|brief|polite|professional|friendly|formal|concise|sample|possible|suggested|draft|revised|simple|quick)\s+)*(?:cover\s+)?(?:note|message|letter|draft|email|e-mail|version|response|reply|template|example|options?)\b`,
  String.raw`\bhere(?: is|'s|\u2019s) (?:what|how) you (?:could|can|might)`,
  String.raw`\*\*`, String.raw`^#`, '```',
].join('|'), 'im');

/**
 * Wording gate for AI-written English notes. Returns the reason the text is not good enough, or undefined if it passes.
 * (Kiswahili never goes through AI: see coverUsesAI.) Checks the model's own words only; tokens are removed first.
 */
export function coverWordingProblem(raw: string): string | undefined {
  const t = normalizeTokens(raw).replace(/\{(PERIOD|CLAIMS_BULLETS|PROOF_ID)\}/g, ' ').trim();
  if (/[[\]{}<>]/.test(t)) return 'unfilled placeholder';
  if (WRONG_SIDE.test(t)) return 'wrong perspective';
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
  lastAIError = ''; lastAttemptMs = 0;
  if (!coverUsesAI(i.lang)) { lastAIError = 'Kiswahili notes use vetted wording'; return undefined; }
  if (!coverModel) return undefined;
  const payload = coverPayload(i);
  const prompt = coverPrompt(payload);
  const c = beginCall('cover');
  try {
    if (routedMode === InferenceMode.ONLY_IN_CLOUD && !(await cloudReady())) throw cloudError();
    const b = budgetFor();
    if (onDeviceRoute() && warmState === 'warming' && warmP) await withTimeout(warmP, b.first).catch(() => undefined);
    const model = coverModel;
    // onText only runs inside the stream loop: once a call fails or times out, nothing it produced reaches the screen.
    const { text, reported } = await drainStream(() => model.generateContentStream(prompt) as unknown as Promise<StreamResult>, c, budgetFor(), (t) => onText(previewCover(t, i)));
    const source = sourceOf(reported);
    c.source = source;
    const raw = tidyCover(text);
    const reject = (why: string) => { c.rejected = text.slice(0, 1200); return new Error(why); };
    if (coverHasOwnFigures(raw)) throw reject('model wrote its own figures');
    const bad = coverWordingProblem(raw);
    if (bad) throw reject('wording check failed: ' + bad);
    const filled = fillCover(raw, i);
    if (!filled) throw reject('placeholder missing');
    if (STRAY_PLACEHOLDER.test(filled)) throw reject('wording check failed: unfilled placeholder');
    const final = polishCover(filled, i.lang);
    if (source === 'on_device') setWarm('warm');
    endCall(c, 'ok');
    return { value: final, source, ms: c.totalMs ?? 0, bytes: new TextEncoder().encode(prompt).length, payload: JSON.stringify(payload, null, 2) };
  } catch (e) { endCall(c, String((e as any)?.message ?? e).slice(0, 160)); why(e); return undefined; }
}

/** Rules fallback and the default for Kiswahili: hand-written, vetted wording; only verified facts are inserted. */
export const COVER_CLOSING: Record<string, { en: string; sw: string; open: string }> = {
  'landlord / agent': { open: 'Thank you for considering my rental application.', en: 'I hope this shows that I can pay the rent reliably.', sw: 'Ninatumaini muhtasari huu unatosha kukuonyesha uwezo wangu wa kulipa kodi.' },
  'lender / sacco': { open: 'Thank you for considering my loan application.', en: 'I hope this is enough to assess my ability to repay the loan.', sw: 'Ninatumaini muhtasari huu unatosha kutathmini uwezo wangu wa kulipa mkopo.' },
  'employer / hr': { open: 'Thank you for considering my application.', en: 'I hope this is enough to confirm my current income.', sw: 'Ninatumaini muhtasari huu unatosha kuthibitisha kipato changu cha sasa.' },
};
const closingFor = (i: CoverInput) => COVER_CLOSING[i.requester.toLowerCase()] ?? { open: 'Thank you for getting in touch.', en: 'I hope this answers your request.', sw: 'Ninatumaini muhtasari huu unatosha kujibu ombi lako.' };

export function coverTemplate(i: CoverInput): string {
  const t = coverTemplateRaw(i);
  return i.claims.length ? t : t.replace(/:\n\n\s*\n\n/, '.\n\n'); // defensive: never a colon over an empty gap
}
function coverTemplateRaw(i: CoverInput): string {
  const bullets = coverBullets(i);
  const c = closingFor(i);
  return i.lang === 'sw'
    ? `Habari,\n\nAsante kwa ombi lako la taarifa yangu ya M-Pesa. Ili kulinda faragha ya watu ninaofanya nao miamala, nimeandaa muhtasari uliothibitishwa wa kipindi cha ${i.period}, wenye taarifa unazohitaji tu:\n\n${bullets}\n\n${c.sw} Unaweza kuthibitisha muhtasari huu mwenyewe kupitia kiungo au msimbo wa QR wa TunzaSiri (Proof ID: ${i.hash}); uthibitisho hufanyika kwenye kifaa chako. Ukihitaji ufafanuzi wowote, niko tayari kukujibu.\n\nAsante kwa muda wako.`
    : `Hello,\n\n${c.open} Rather than my full M-Pesa statement, I am sharing a verified summary covering ${i.period}. It includes only the facts you need, and keeps the details of the people I transact with private:\n\n${bullets}\n\n${c.en} You can check the summary yourself with the TunzaSiri link or QR code (Proof ID: ${i.hash}). The check runs on your own device and confirms that nothing was changed after it was issued. If you need anything else, I am happy to help.\n\nThank you for your time.`;
}
