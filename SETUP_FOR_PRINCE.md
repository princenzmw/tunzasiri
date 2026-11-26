# Hesabu: the only steps that need Prince (about 20 minutes)

Deadline: **#BuildHybridAI closes Mon Dec 1, 2026 at 01:00 EAT** (Nov 30, 2:00 PM Pacific). Everything else (code, docs, screenshots, demo script) is done by the bot.

## 1. Create the Firebase project (5 min, free Spark plan, no card)
1. Open https://console.firebase.google.com and sign in with your Google account.
2. **Create a project** → name it `hesabu` → Google Analytics: off → Create.
3. Left menu **AI Logic** (under *Build* / *AI*) → **Get started** → choose **Gemini Developer API** (free, no billing) → Enable.
4. **Project settings** (gear) → *Your apps* → **Web** (`</>`) → nickname `hesabu-web` → tick **Also set up Firebase Hosting** → Register app.
5. Copy the `firebaseConfig` block it shows (apiKey, authDomain, projectId, storageBucket, messagingSenderId, appId).

## 2. App Check (3 min)
1. Left menu **App Check** → *Apps* → `hesabu-web` → **reCAPTCHA v3**.
2. If you don't have a key: https://www.google.com/recaptcha/admin/create → type *Score based (v3)* → domains: `localhost`, `hesabu-XXXX.web.app`, `hesabu-XXXX.firebaseapp.com` (your project id) → copy **site key** and **secret key**. Paste the secret key into Firebase App Check and Save.
3. Also in App Check → `hesabu-web` → ⋮ → **Manage debug tokens** → Add → name `judging` → copy the token. (Judges/Devpost accept debug tokens.)

## 3. Also enable (1 min each)
- **Authentication** → Get started → Sign-in method → **Anonymous** → Enable.
- **Firestore Database** → Create database → production mode → region `europe-west1` (or any).
- **Remote Config** → Create configuration → you can leave it empty (the app has safe defaults) or import `remoteconfig.template.json`.

## 4. Send the bot these values (paste them in chat)
```
apiKey: ...
authDomain: ...
projectId: ...
storageBucket: ...
messagingSenderId: ...
appId: ...
recaptchaV3SiteKey: ...
debugToken: ...
```
They are public identifiers (not passwords). The bot puts them in `src/firebase.config.ts`, the only file that changes. (Never send the reCAPTCHA **secret** key.)

## 5. Record the on-device part on YOUR laptop (the box has no GPU, so Gemini Nano can't run there)
Chrome must be able to run Gemini Nano: Chrome 138+ on Windows 10/11, macOS 13+, Linux or a Chromebook Plus; 22 GB free disk; a GPU with >4 GB VRAM, or 16 GB RAM and 4+ CPU cores. Check `chrome://on-device-internals` → "Device performance class". If yours can't, the bot records the cloud-fallback demo instead and the video says so honestly.

## 6. Approvals and posting (bot can't do these for you)
- OK the bot to **push a public GitHub repo** `princenzmw/hesabu` (Apache-2.0 shown in the About section) and to **deploy to Firebase Hosting** (`npx firebase-tools login` needs your Google sign-in once).
- **Upload the demo video to YouTube** with visibility set to **Public**, ≤ 3 minutes, English.
- **Register on Devpost** (https://firebasehybridaihackathon.devpost.com/) and **submit**: paste from `DEVPOST.md`, add the repo URL, hosted URL, YouTube link, and pick platform **Web (Chrome)**.
