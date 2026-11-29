// The Firebase SDK in one lazily loaded chunk: the first screen never waits for it, and Offline Rules never loads it.
export { initializeApp } from 'firebase/app';
export { initializeAppCheck, getToken, ReCaptchaEnterpriseProvider, ReCaptchaV3Provider } from 'firebase/app-check';
export { getRemoteConfig, fetchAndActivate, getValue } from 'firebase/remote-config';
export { getAuth, signInAnonymously } from 'firebase/auth';
export { getFirestore, doc, setDoc, getDoc, serverTimestamp } from 'firebase/firestore';
export { getAI, getGenerativeModel, GoogleAIBackend, Schema } from 'firebase/ai';
