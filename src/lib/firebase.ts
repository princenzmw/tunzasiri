import { initializeApp, type FirebaseApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider, ReCaptchaV3Provider } from 'firebase/app-check';
import { getRemoteConfig, fetchAndActivate, getValue } from 'firebase/remote-config';
import { getAuth, signInAnonymously } from 'firebase/auth';
import { getFirestore, doc, setDoc, getDoc, serverTimestamp } from 'firebase/firestore';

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

let app: FirebaseApp | undefined;
export function firebaseApp(): FirebaseApp | undefined {
  if (!configured) return undefined;
  if (app) return app;
  app = initializeApp(firebaseConfig);
  // App Check is required by Firebase AI Logic. In local/dev builds a debug token is used.
  if (debugToken) (self as any).FIREBASE_APPCHECK_DEBUG_TOKEN = debugToken;
  if (recaptchaKey || recaptchaV3 || debugToken) {
    initializeAppCheck(app, {
      provider: recaptchaV3 && !recaptchaKey ? new ReCaptchaV3Provider(recaptchaV3) : new ReCaptchaEnterpriseProvider(recaptchaKey || 'debug-token-mode'),
      isTokenAutoRefreshEnabled: true,
    });
  }
  return app;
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

export async function loadFlags(): Promise<Flags> {
  const a = firebaseApp();
  if (!a) return { ...DEFAULTS };
  try {
    const rc = getRemoteConfig(a);
    rc.settings.minimumFetchIntervalMillis = 60 * 60 * 1000;
    rc.defaultConfig = DEFAULTS as any;
    await timeout(fetchAndActivate(rc), 3000);
    const mode = getValue(rc, 'mode_default').asString();
    return {
      cloud_model: getValue(rc, 'cloud_model').asString() || DEFAULTS.cloud_model,
      prompt_version: getValue(rc, 'prompt_version').asString() || DEFAULTS.prompt_version,
      mode_default: ['auto', 'device', 'rules'].includes(mode) ? mode : DEFAULTS.mode_default,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

// Firestore proof registry: ONLY the proof hash, requester type, claim count and issue date are stored,
// so a recipient can confirm a proof ID was really issued (and when). No figures, no transactions, no names.
export interface Registered { requester: string; claims: number; issued: string }
async function uid(): Promise<string | undefined> {
  const a = firebaseApp();
  if (!a) return undefined;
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
  const a = firebaseApp();
  if (!a) return undefined;
  const snap = await getDoc(doc(getFirestore(a), 'proofs', hash)).catch((e) => { console.warn('[TunzaSiri registry lookup]', e?.code ?? e); return undefined; });
  if (!snap) return undefined;
  return snap.exists() ? (snap.data() as any) : null;
}
