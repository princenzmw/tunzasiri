import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, type GenerativeModel } from 'firebase/ai';
import { firebaseApp, type Flags } from './firebase';
import { CATEGORIES } from './insights';

export type Source = 'on_device' | 'in_cloud' | 'rules';
export interface AIResult<T> { value: T; source: Source }

let privateModel: GenerativeModel | undefined;   // ONLY_ON_DEVICE: sees raw transactions, never leaves the phone/laptop
let classifyModel: GenerativeModel | undefined; // ONLY_ON_DEVICE with a JSON response constraint
let coachModel: GenerativeModel | undefined;     // PREFER_ON_DEVICE: sees only the redacted summary


const categoryJsonSchema = {
  type: 'object', required: ['items'],
  properties: { items: { type: 'array', items: { type: 'object', required: ['party', 'category'],
    properties: { party: { type: 'string' }, category: { type: 'string', enum: [...CATEGORIES] } } } } },
};

export function initModels(flags: Flags) {
  const app = firebaseApp();
  if (!app) return false;
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  privateModel = getGenerativeModel(ai, {
    mode: InferenceMode.ONLY_ON_DEVICE,
    onDeviceParams: { createOptions: { temperature: 0.2, topK: 3 } as any },
  });
  classifyModel = getGenerativeModel(ai, {
    mode: InferenceMode.ONLY_ON_DEVICE,
    onDeviceParams: { createOptions: { temperature: 0.1, topK: 1 } as any, promptOptions: { responseConstraint: categoryJsonSchema } },
  });
  coachModel = getGenerativeModel(ai, {
    mode: flags.allow_cloud_coach_default ? InferenceMode.PREFER_ON_DEVICE : InferenceMode.ONLY_ON_DEVICE,
    inCloudParams: { model: flags.cloud_model, generationConfig: { temperature: 0.4 } },
  });
  return true;
}

export function setCloudAllowed(flags: Flags, allowed: boolean) {
  initModels({ ...flags, allow_cloud_coach_default: allowed });
}

/** Must be called from a user gesture: may download Gemini Nano on first use. */
export async function warmUp(): Promise<string> {
  const LM = (self as any).LanguageModel;
  if (!LM) return 'unsupported';
  try {
    const a = await LM.availability();
    if (a === 'downloadable' || a === 'downloading') await LM.create();
    return await LM.availability();
  } catch { return 'unavailable'; }
}

export async function onDeviceStatus(): Promise<string> {
  const LM = (self as any).LanguageModel;
  if (!LM) return 'unsupported';
  try { return await LM.availability(); } catch { return 'unavailable'; }
}

/** Classify merchant names the keyword rules didn't recognise. Raw names stay on-device. */
export async function classifyParties(parties: string[]): Promise<AIResult<Record<string, string>> | undefined> {
  if (!classifyModel || parties.length === 0) return undefined;
  const prompt = `You categorise Kenyan M-Pesa merchants and paybills. Allowed categories: ${CATEGORIES.join(', ')}.
Return JSON {"items":[{"party","category"}]} with one item per name, same spelling. Names:\n${parties.map((p) => '- ' + p).join('\n')}`;
  try {
    const res = await classifyModel.generateContent(prompt);
    const parsed = JSON.parse(res.response.text()) as { items: { party: string; category: string }[] };
    const map: Record<string, string> = {};
    for (const it of parsed.items ?? []) if ((CATEGORIES as readonly string[]).includes(it.category)) map[it.party] = it.category;
    return { value: map, source: (res.response.inferenceSource as Source) ?? 'on_device' };
  } catch { return undefined; }
}

/** Answer a question about the user's own transactions, fully on-device. */
export async function askPrivately(question: string, context: string, onChunk: (t: string) => void): Promise<Source | undefined> {
  if (!privateModel) return undefined;
  const prompt = `You are Hesabu, a friendly money coach for a Kenyan M-Pesa user. Use ONLY these facts (amounts in KES). Be brief, concrete, and kind. If the facts don't answer it, say so.\nFACTS:\n${context}\n\nQUESTION: ${question}`;
  try {
    const res = await privateModel.generateContentStream(prompt);
    for await (const c of res.stream) onChunk(c.text());
    return ((await res.response).inferenceSource as Source) ?? 'on_device';
  } catch { return undefined; }
}

/** Cloud-safe Q&A: used only when Gemini Nano is unavailable AND the user opted in. Sees redacted totals only. */
export async function askRedacted(question: string, redacted: object, onChunk: (t: string) => void): Promise<Source | undefined> {
  if (!coachModel) return undefined;
  const prompt = `You are Hesabu, a friendly money coach for a Kenyan M-Pesa user. You only have this anonymised summary (KES, rounded to 100). Answer briefly; if it needs names or exact transactions, say that answer is only available on-device.\nSUMMARY: ${JSON.stringify(redacted)}\n\nQUESTION: ${question}`;
  try {
    const res = await coachModel.generateContentStream(prompt);
    for await (const c of res.stream) onChunk(c.text());
    return ((await res.response).inferenceSource as Source) ?? 'in_cloud';
  } catch { return undefined; }
}

/** Build a monthly plan from the redacted summary. May use the cloud only if the user allowed it. */
export async function coachPlan(redacted: object, goal: string, onChunk: (t: string) => void): Promise<Source | undefined> {
  if (!coachModel) return undefined;
  const prompt = `You are Hesabu, a practical money coach in Kenya. From this anonymised monthly summary (KES, rounded), write a 4-week plan with 3-5 specific actions, each with a KES target. Mention M-Pesa fees and late-night spending if relevant. Suggest a savings option available in Kenya (e.g. M-Shwari lock, a money market fund) without naming a specific provider as best. User goal: ${goal || 'spend less and save something every week'}.\nSUMMARY: ${JSON.stringify(redacted)}`;
  try {
    const res = await coachModel.generateContentStream(prompt);
    for await (const c of res.stream) onChunk(c.text());
    return ((await res.response).inferenceSource as Source) ?? 'on_device';
  } catch { return undefined; }
}
