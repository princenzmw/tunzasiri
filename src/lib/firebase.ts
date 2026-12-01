import type { FirebaseApp } from 'firebase/app';
import type { AppCheck } from 'firebase/app-check';

import { FIREBASE_CONFIG, APP_CHECK } from '../firebase.config';

const env = import.meta.env;
const pick = (v: string | undefined, d: string) => (v && v.trim()) || d;
export const firebaseConfig = {
  apiKey: pick(env.VITE_FIREBASE_API_KEY, FIREBASE_CONFIG.apiKey),
  authDomain: pick(env.VITE_FIREBASE_AUTH_DOMAIN, FIREBASE_CONFIG.authDomain),
  projectId: pick(env.VITE_FIREBASE_PROJECT_ID, FIREBASE_CONFIG.projectId),
  storageBucket: pick(env.VITE_FIREBASE_STORAGE_BUCKET, FIREBASE_CONFIG.storageBucket),
  messagingSenderId: pick(env.VITE_FIREBASE_MESSAGING_SENDER_ID, FIREBASE_CONFIG.messagingSenderId),
  appId: pick(env.VITE_FIREBASE_APP_ID, FIREBASE_CONFIG.appId),
};
const recaptchaKey = pick(env.VITE_RECAPTCHA_ENTERPRISE_KEY, APP_CHECK.recaptchaEnterpriseSiteKey);
const recaptchaV3 = pick(env.VITE_RECAPTCHA_V3_KEY, APP_CHECK.recaptchaV3SiteKey);
// Debug token: dev server or the explicit `--mode debugtoken` build only. Production builds never contain it.
const debugToken = env.DEV || env.MODE === 'debugtoken' ? pick(env.VITE_APPCHECK_DEBUG_TOKEN, '') : '';
export const appCheckOn = () => Boolean(recaptchaKey || recaptchaV3 || debugToken);
export const configured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId);

type Sdk = typeof import('./sdk');
let SDK: Sdk | undefined;
let sdkP: Promise<Sdk> | undefined;
/** Loads the Firebase SDK chunk once. Nothing on the first screen waits for it. */
export function loadSdk(): Promise<Sdk> {
  return (sdkP ??= import('./sdk').then((m) => (SDK = m)));
}
/** The SDK if it has loaded (for synchronous callers that already awaited loadSdk). */
export const sdk = () => SDK;

let app: FirebaseApp | undefined;
let appCheck: AppCheck | undefined;
/** Synchronous: undefined until loadSdk() has resolved. Async callers use firebaseAppAsync(). */
export function firebaseApp(): FirebaseApp | undefined {
  if (!configured || !SDK) return undefined;
  if (app) return app;
  const { initializeApp, initializeAppCheck, ReCaptchaEnterpriseProvider, ReCaptchaV3Provider } = SDK;
  app = initializeApp(firebaseConfig);
  // App Check is required by Firebase AI Logic. In local/dev builds a debug token is used.
  if (debugToken) (self as any).FIREBASE_APPCHECK_DEBUG_TOKEN = debugToken;
  if (recaptchaKey || recaptchaV3 || debugToken) {
    appCheck = initializeAppCheck(app, {
      provider: recaptchaV3 && !recaptchaKey ? new ReCaptchaV3Provider(recaptchaV3) : new ReCaptchaEnterpriseProvider(recaptchaKey || 'debug-token-mode'),
      isTokenAutoRefreshEnabled: true,
    });
  }
  return app;
}
export async function firebaseAppAsync(): Promise<FirebaseApp | undefined> {
  if (!configured) return undefined;
  await loadSdk().catch(() => undefined);
  return firebaseApp();
}

let gate: { ok: boolean; at: number } | undefined;
let gateP: Promise<boolean> | undefined;
let gateWhy: 'rejected' | 'unreachable' | 'connecting' = 'unreachable';
/** Why the cloud gate failed: App Check turned this browser away, or the cloud could not be reached at all. */
export const cloudWhy = () => gateWhy;
export const CLOUD_GATE_MS = 5000;
/**
 * Can the cloud be reached AND will it accept this browser? A blocked reCAPTCHA/Firebase host would otherwise leave the
 * first AI call hanging until the 8 s AI timeout. The check starts at page load, so by the time someone presses Build we
 * already know; we give up after 5 s (retrying after 30 s), and a late success still flips it to ready. When it fails the
 * app goes straight to the built-in rules. Not applicable (true) when App Check isn't configured.
 */
export function cloudReady(maxWaitMs?: number): Promise<boolean> {
  const full = cloudGate();
  if (!maxWaitMs) return full;
  // Callers that must stay snappy (Build) stop waiting after maxWaitMs and use rules this time; the check keeps running.
  return new Promise<boolean>((res) => { const t = setTimeout(() => { gateWhy = 'connecting'; res(false); }, maxWaitMs); full.then((v) => { clearTimeout(t); res(v); }, () => { clearTimeout(t); res(false); }); });
}
function cloudGate(): Promise<boolean> {
  if (!configured) return Promise.resolve(true);
  if (!SDK) return loadSdk().then(() => cloudGate(), () => { gateWhy = 'unreachable'; return false; });
  if (!firebaseApp() || !appCheck) return Promise.resolve(true);
  const { getToken } = SDK;
  if (gate && (gate.ok || Date.now() - gate.at < 30_000)) return Promise.resolve(gate.ok);
  if (gateP) return gateP;
  const tokenP = getToken(appCheck, false).then((r) => { const bad = !!(r as { error?: unknown }).error; if (bad) gateWhy = 'rejected'; return !bad; }).catch(() => { gateWhy = 'rejected'; return false; });
  tokenP.then((ok) => { if (ok) gate = { ok: true, at: Date.now() }; });
  return (gateP = timeout(tokenP, CLOUD_GATE_MS).catch(() => { gateWhy = 'unreachable'; return false; }).then((ok) => { gate = { ok, at: Date.now() }; gateP = undefined; return ok; }));
}

/** Registry and config calls must never hang the UI (ad-blockers, firewalls, flaky data): 5 s cap. */
export const REGISTRY_TIMEOUT_MS = 5000;
export const LOOKUP_TIMEOUT_MS = 10000;
function timeout<T>(p: Promise<T>, ms = REGISTRY_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((res, rej) => { const t = setTimeout(() => rej(new Error('timeout')), ms); p.then((v) => { clearTimeout(t); res(v); }, (e) => { clearTimeout(t); rej(e); }); });
}

// Remote Config: tune the cloud model, prompt version and privacy default without shipping a new build.
export const DEFAULTS = {
  cloud_model: 'gemini-3.5-flash-lite',
  prompt_version: 'v2-zero-figures',
  mode_default: 'auto',
};
export type Flags = typeof DEFAULTS;

/**
 * Default AI mode from Remote Config. `mode_default` wins when it has been set remotely; otherwise the legacy
 * `allow_cloud_default` flag still works (true -> auto, false -> device only); otherwise 'auto'.
 */
export function resolveMode(modeValue: string, modeSource: string, allowValue: boolean, allowSource: string): string {
  if (modeSource === 'remote' && ['auto', 'device', 'rules'].includes(modeValue)) return modeValue;
  if (allowSource === 'remote') return allowValue ? 'auto' : 'device';
  return DEFAULTS.mode_default;
}

export async function loadFlags(): Promise<Flags> {
  const a = await firebaseAppAsync();
  if (!a || !SDK) return { ...DEFAULTS };
  const { getRemoteConfig, fetchAndActivate, getValue } = SDK;
  try {
    const rc = getRemoteConfig(a);
    rc.settings.minimumFetchIntervalMillis = 60 * 60 * 1000;
    rc.defaultConfig = DEFAULTS as any;
    await timeout(fetchAndActivate(rc), 3000);
    const m = getValue(rc, 'mode_default'), l = getValue(rc, 'allow_cloud_default');
    return {
      cloud_model: getValue(rc, 'cloud_model').asString() || DEFAULTS.cloud_model,
      prompt_version: getValue(rc, 'prompt_version').asString() || DEFAULTS.prompt_version,
      mode_default: resolveMode(m.asString(), m.getSource(), l.asBoolean(), l.getSource()),
    };
  } catch {
    return { ...DEFAULTS };
  }
}

// Firestore proof registry: ONLY the proof hash, requester type, claim count and issue date are stored,
// so a recipient can confirm a proof ID was really issued (and when). No figures, no transactions, no names.
export interface Registered { requester: string; claims: number; issued: string }
async function uid(): Promise<string | undefined> {
  const a = await firebaseAppAsync();
  if (!a || !SDK) return undefined;
  const { getAuth, signInAnonymously } = SDK;
  const auth = getAuth(a);
  if (!auth.currentUser) await signInAnonymously(auth);
  return auth.currentUser?.uid;
}
export interface RegisterResult { status: 'created' | 'exists' | 'failed'; issued?: string }

export async function registerProof(hash: string, r: Registered): Promise<RegisterResult> {
  return timeout(registerInner(hash, r)).catch(() => ({ status: 'failed' as const }));
}
async function registerInner(hash: string, r: Registered): Promise<RegisterResult> {
  const existing = await lookupProof(hash).catch(() => undefined);
  if (existing) return { status: 'exists', issued: existing.issued };
  const id = await uid().catch(() => undefined);
  if (!id) return { status: 'failed' };
  try {
    const { setDoc, doc, getFirestore, serverTimestamp } = SDK!;
    await setDoc(doc(getFirestore(firebaseApp()!), 'proofs', hash), { ...r, owner: id, createdAt: serverTimestamp() });
    return { status: 'created', issued: r.issued };
  } catch (e) {
    console.warn('[TunzaSiri Firestore]', e);
    const recheck = await lookupProof(hash).catch(() => undefined);
    if (recheck) return { status: 'exists', issued: recheck.issued };
    return { status: 'failed' };
  }
}
export async function lookupProof(hash: string): Promise<(Registered & { createdAt?: { toDate(): Date } }) | null | undefined> {
  // The recipient's verdict is already on screen (offline hash check); the registry line fills in when it arrives,
  // so a cold connection on mobile data gets a little longer before we say it's unreachable.
  return timeout(lookupInner(hash), LOOKUP_TIMEOUT_MS).catch(() => undefined);
}
async function lookupInner(hash: string): Promise<(Registered & { createdAt?: { toDate(): Date } }) | null | undefined> {
  const a = await firebaseAppAsync();
  if (!a || !SDK) return undefined;
  const { getDoc, doc, getFirestore } = SDK;
  const snap = await getDoc(doc(getFirestore(a), 'proofs', hash)).catch((e) => { console.warn('[TunzaSiri registry lookup]', e?.code ?? e); return undefined; });
  if (!snap) return undefined;
  return snap.exists() ? (snap.data() as any) : null;
}
