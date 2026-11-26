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
const debugToken = pick(env.VITE_APPCHECK_DEBUG_TOKEN, APP_CHECK.debugToken);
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

// Remote Config: lets us tune prompts, the cloud model and the privacy default without shipping a new build.
export const DEFAULTS = {
  cloud_model: 'gemini-2.5-flash-lite',
  coach_prompt_version: 'v1',
  allow_cloud_coach_default: false,
  late_night_hour: 22,
};
export type Flags = typeof DEFAULTS;

export async function loadFlags(): Promise<Flags> {
  const a = firebaseApp();
  if (!a) return { ...DEFAULTS };
  try {
    const rc = getRemoteConfig(a);
    rc.settings.minimumFetchIntervalMillis = 60 * 60 * 1000;
    rc.defaultConfig = DEFAULTS as any;
    await fetchAndActivate(rc);
    return {
      cloud_model: getValue(rc, 'cloud_model').asString(),
      coach_prompt_version: getValue(rc, 'coach_prompt_version').asString(),
      allow_cloud_coach_default: getValue(rc, 'allow_cloud_coach_default').asBoolean(),
      late_night_hour: getValue(rc, 'late_night_hour').asNumber(),
    };
  } catch {
    return { ...DEFAULTS };
  }
}

// Firestore: only the user's goal (a number and a category) is ever stored, under an anonymous uid.
export interface Goal { category: string; monthlyLimitKES: number }
async function uid(): Promise<string | undefined> {
  const a = firebaseApp();
  if (!a) return undefined;
  const auth = getAuth(a);
  if (!auth.currentUser) await signInAnonymously(auth);
  return auth.currentUser?.uid;
}
export async function saveGoal(g: Goal): Promise<boolean> {
  const id = await uid().catch(() => undefined);
  if (!id) { localStorage.setItem('hesabu.goal', JSON.stringify(g)); return false; }
  await setDoc(doc(getFirestore(firebaseApp()!), 'goals', id), { ...g, updatedAt: serverTimestamp() });
  localStorage.setItem('hesabu.goal', JSON.stringify(g));
  return true;
}
export async function loadGoal(): Promise<Goal | undefined> {
  const local = localStorage.getItem('hesabu.goal');
  const id = await uid().catch(() => undefined);
  if (id) {
    const snap = await getDoc(doc(getFirestore(firebaseApp()!), 'goals', id)).catch(() => undefined);
    if (snap?.exists()) return snap.data() as Goal;
  }
  return local ? JSON.parse(local) : undefined;
}
