/**
 * THE ONLY FILE YOU NEED TO EDIT to connect TunzaSiri to your Firebase project.
 *
 * 1. Firebase console → Project settings → General → "Your apps" → Web app → "SDK setup and configuration" → Config.
 *    Paste the values into FIREBASE_CONFIG below (they are public identifiers, safe to commit).
 * 2. App Check: either a reCAPTCHA Enterprise site key (production) or a debug token (judging/demo builds).
 *
 * Any VITE_FIREBASE_* / VITE_APPCHECK_* / VITE_RECAPTCHA_* variable in .env overrides these values.
 */
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyDJgnLYaaAXhr0K5TDoiV5E7aQevwMwDpI',
  authDomain: 'tunzasiri.firebaseapp.com',
  projectId: 'tunzasiri',
  storageBucket: 'tunzasiri.firebasestorage.app',
  messagingSenderId: '121461194777',
  appId: '1:121461194777:web:0f677c0f726eacd405ea88',
};

export const APP_CHECK = {
  // reCAPTCHA Enterprise (Fraud Defense) site key: a public identifier, safe to commit.
  recaptchaEnterpriseSiteKey: '6Lfa9zMuAAAAAEs_0WWzdL8xcHH-y07UgWD0gJwH',
  // Legacy option, only if you register a plain reCAPTCHA v3 provider instead.
  recaptchaV3SiteKey: '',
  // NEVER put the App Check debug token here. Use VITE_APPCHECK_DEBUG_TOKEN in .env.local (git-ignored);
  // it is only read in dev builds and in `vite build --mode debugtoken`, never in the production build.
};
