import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, Schema, type GenerativeModel } from 'firebase/ai';
import { firebaseApp, type Flags } from './firebase';
import { CLAIMS, type ClaimId, type ClaimValue } from './proof';

export type Source = 'on_device' | 'in_cloud' | 'rules';
export interface AIResult<T> { value: T; source: Source }

/** Last AI failure, so the UI can say why it fell back instead of failing silently. */
export let lastAIError = '';
const why = (e: unknown) => { const m = String((e as any)?.message ?? e); lastAIError = /app ?check|attestation|401|403/i.test(m) ? 'the cloud could not verify this browser (App Check)' : /LanguageModel|on-device|API_NOT_ENABLED/i.test(m) ? 'Gemini Nano is not available' : 'the AI call failed'; };

// pickerModel: chooses which computed facts THIS requester needs. It only ever sees code-computed aggregates
// (never transactions, names or numbers of people). ONLY_ON_DEVICE by default; PREFER_ON_DEVICE (cloud
// fallback) only when the user opts in, e.g. on a phone that can't run Gemini Nano.
let pickerModel: GenerativeModel | undefined;
// coverModel: PREFER_ON_DEVICE when the user opts in to the cloud, otherwise ONLY_ON_DEVICE.
// It only ever receives the redacted proof (claim labels + rounded figures).
let coverModel: GenerativeModel | undefined;

const CLAIM_IDS = CLAIMS.map((c) => c.id);
const pickSchema = {
  type: 'object', required: ['claims', 'withheld'],
  properties: {
    claims: { type: 'array', items: { type: 'object', required: ['id', 'sentence'], properties: { id: { type: 'string', enum: CLAIM_IDS }, sentence: { type: 'string' } } } },
    withheld: { type: 'array', items: { type: 'string' } },
  },
};

// Same shape for the cloud, as a Firebase AI Logic response schema.
const pickCloudSchema = Schema.object({
  properties: {
    claims: Schema.array({ items: Schema.object({ properties: { id: Schema.enumString({ enum: CLAIM_IDS }), sentence: Schema.string() } }) }),
    withheld: Schema.array({ items: Schema.string() }),
  },
});

let simulateNoNano = false;
/** Demo aid (?nonano): behave like a device without Gemini Nano, so the opt-in cloud path can be shown on any laptop. */
export function setSimulateNoNano(v: boolean) { simulateNoNano = v; }

export function initModels(flags: Flags, cloudAllowed = flags.allow_cloud_default) {
  const mode = cloudAllowed ? (simulateNoNano ? InferenceMode.ONLY_IN_CLOUD : InferenceMode.PREFER_ON_DEVICE) : InferenceMode.ONLY_ON_DEVICE;
  const app = firebaseApp();
  if (!app) return false;
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  // No sampling params in createOptions: on the open web Chrome only accepts them in extensions, and
  // unsupported options can make LanguageModel.availability() report "unavailable".
  pickerModel = getGenerativeModel(ai, {
    mode,
    onDeviceParams: { promptOptions: { responseConstraint: pickSchema } },
    inCloudParams: { model: flags.cloud_model, generationConfig: { temperature: 0.1, responseMimeType: 'application/json', responseSchema: pickCloudSchema } },
  });
  coverModel = getGenerativeModel(ai, {
    mode,
    inCloudParams: { model: flags.cloud_model, generationConfig: { temperature: 0.4 } },
  });
  return true;
}

/**
 * Must be called from a user gesture: Chrome may download Gemini Nano on first use.
 * Uses the Firebase AI Logic SDK's initializeDeviceModel() with a progress callback (0..1).
 */
export async function warmUp(onProgress?: (p: number) => void): Promise<string> {
  const LM = (self as any).LanguageModel;
  if (!LM) return 'unsupported';
  try {
    const a = await LM.availability();
    if ((a === 'downloadable' || a === 'downloading') && pickerModel) await pickerModel.initializeDeviceModel(onProgress);
    return await LM.availability();
  } catch { return 'unavailable'; }
}

/** What the picker may send to the cloud (only with opt-in, only when Nano is unavailable): computed facts + the request. */
export function pickPayload(requester: string, request: string, facts: ClaimValue[]) {
  return { requester, request: request.replace(/(?:\+?254|0)\s?7\d{2}\s?\d{3}\s?\d{3}/g, '███'), facts: facts.map((f) => `${f.id}: ${f.display}`) };
}

export async function onDeviceStatus(): Promise<string> {
  const LM = (self as any).LanguageModel;
  if (!LM) return 'unsupported';
  try { return await LM.availability(); } catch { return 'unavailable'; }
}

export interface Pick { claims: { id: ClaimId; sentence: string }[]; withheld: string[] }

/** On-device only: choose the minimum set of facts this requester needs and phrase each one. */
export async function pickClaims(requester: string, request: string, facts: ClaimValue[], typical: string[] = []): Promise<AIResult<Pick> | undefined> {
  lastAIError = '';
  if (!pickerModel || !facts.length) return undefined;
  request = pickPayload(requester, request, facts).request;
  const prompt = `You help a Kenyan share the MINIMUM financial proof a requester legitimately needs, instead of a full mobile-money statement.
Requester: ${requester}
What they asked for: ${request || '(not specified)'}
What this kind of requester usually needs (a guide, not a rule): ${typical.join(', ') || 'n/a'}
Available verified facts (id: wording):
${facts.map((f) => `- ${f.id}: ${f.display}`).join('\n')}

Rules:
1. Pick ONLY the facts this requester needs to make their decision. Fewer is better. Always include "period".
2. For each picked fact, write one short, polite sentence in English that uses EXACTLY the figures in its wording. Do not compute new numbers.
3. Never mention names, phone numbers, transaction codes, or specific purchases.
4. In "withheld", list in a few words what you deliberately left out and that this requester does not need (e.g. "who you send money to").
Return JSON.`;
  try {
    const res = await pickerModel.generateContent(prompt);
    const parsed = JSON.parse(res.response.text()) as Pick;
    const known = new Set(facts.map((f) => f.id));
    const claims = (parsed.claims ?? []).filter((c) => known.has(c.id));
    if (!claims.length) return undefined;
    return { value: { claims, withheld: (parsed.withheld ?? []).slice(0, 6).map(String) }, source: (res.response.inferenceSource as Source) ?? 'on_device' };
  } catch (e) { why(e); return undefined; }
}

export type Lang = 'en' | 'sw';
export interface CoverInput { requester: string; lang: Lang; claims: { label: string; text: string }[]; period: string; hash: string }

/** The ONLY payload that may reach the cloud (and only if the user opted in). */
export function coverPayload(i: CoverInput) {
  return { requester: i.requester, language: i.lang === 'sw' ? 'Kiswahili' : 'English', period: i.period, facts: i.claims.map((c) => c.text), proofId: i.hash };
}

export async function coverNote(i: CoverInput, onChunk: (t: string) => void): Promise<Source | undefined> {
  lastAIError = '';
  if (!coverModel) return undefined;
  const p = coverPayload(i);
  const prompt = `Write a short, polite message (max 120 words) in ${p.language} from a person in Kenya to their ${p.requester}.
They were asked for a full mobile-money statement. Instead they are sharing a verified summary that covers ${p.period}.
Explain kindly that the summary is enough to make the decision, list the facts as bullet points (translate them into ${p.language} if needed, but keep every number exactly as given), mention the proof ID ${p.proofId} so it can be checked, and offer to answer any specific question. No names, no placeholders like [Name], no sign-off name.
FACTS:\n${p.facts.map((f) => '- ' + f).join('\n')}`;
  try {
    const res = await coverModel.generateContentStream(prompt);
    for await (const c of res.stream) onChunk(c.text());
    return ((await res.response).inferenceSource as Source) ?? 'on_device';
  } catch (e) { why(e); return undefined; }
}

/** Rules fallback: a template, so the app still works with no AI at all. */
export function coverTemplate(i: CoverInput): string {
  const bullets = i.claims.map((c) => '• ' + c.text).join('\n');
  return i.lang === 'sw'
    ? `Habari,\n\nAsante kwa ombi lako la taarifa ya M-Pesa. Badala ya taarifa kamili, ninatuma muhtasari uliothibitishwa (${i.period}) unaoonyesha kile unachohitaji:\n\n${bullets}\n\nKitambulisho cha uthibitisho: ${i.hash}. Kama una swali mahususi, niko tayari kujibu.\n\nAsante.`
    : `Hello,\n\nThank you for asking for my M-Pesa statement. Instead of the full statement, I'm sharing a verified summary (${i.period}) that covers what you need:\n\n${bullets}\n\nProof ID: ${i.hash}. If you need anything specific, I'm happy to answer.\n\nThank you.`;
}
