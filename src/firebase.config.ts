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
  apiKey: '',
  authDomain: '',
  projectId: '',
  storageBucket: '',
  messagingSenderId: '',
  appId: '',
};

export const APP_CHECK = {
  recaptchaV3SiteKey: '',          // simplest: free reCAPTCHA v3 key (google.com/recaptcha/admin)
  recaptchaEnterpriseSiteKey: '',  // or reCAPTCHA Enterprise
  debugToken: '',
};
