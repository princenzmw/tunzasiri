# TunzaSiri: the only steps that need Prince

Deadline: **#BuildHybridAI closes Mon Dec 1, 2026 at 01:00 EAT** (Nov 30, 2:00 PM Pacific). The bot has done the code, tests, docs, screenshots and demo script. It has pushed nothing and deployed nothing.

## 0. Easiest path (about 5 minutes of your time)
Sign in to your Google account once in the bot's browser on the box. The bot then creates the free Firebase project (Spark plan, no card), enables AI Logic (Gemini Developer API), App Check, Anonymous Auth, Firestore and Remote Config, fills `src/firebase.config.ts`, and deploys to Firebase Hosting. Everything it does is reversible, and nothing is published under your name except the hosting URL.

If you'd rather do it yourself, steps 1–4 take about 15 minutes.

## 1. Create the Firebase project (free Spark plan, no card)
1. Open https://console.firebase.google.com and sign in.
2. **Create a project**, name it `tunzasiri`, turn Google Analytics off, then click Create.
3. In the left menu, open **AI Logic** → **Get started**, choose **Gemini Developer API** (free, no billing) and Enable.
4. Open **Project settings** (gear) → *Your apps* → **Web** (`</>`). Use the nickname `tunzasiri-web`, tick **Also set up Firebase Hosting**, and click Register app.
5. Copy the `firebaseConfig` block it shows.

## 2. App Check
1. Go to **App Check** → *Apps* → `tunzasiri-web` → **reCAPTCHA v3**.
2. Get a key at https://www.google.com/recaptcha/admin/create, choosing *Score based (v3)*.
   - Domains: `localhost`, `tunzasiri-XXXX.web.app`, `tunzasiri-XXXX.firebaseapp.com`.
   - Paste the **secret** key into Firebase App Check and Save. Keep the **site** key for step 4.
3. In App Check → `tunzasiri-web` → ⋮ → **Manage debug tokens**, add one named `judging` and copy it.

## 3. Also enable (about 1 minute each)
- **Authentication** → Sign-in method → **Anonymous** → Enable.
- **Firestore Database** → Create database → production mode → any region. The bot deploys `firestore.rules` (a hash-only proof registry).
- **Remote Config**: optional. The app has safe defaults (`remoteconfig.template.json`).

## 4. Send the bot these values (public identifiers, not passwords)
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
Never send the reCAPTCHA **secret** key.

## 5. Gemini Nano on your laptop (for the demo recording)
The bot's computer can't run Gemini Nano: it has no GPU, and its Chrome reports "the enterprise policy disables the feature". So the on-device part must be recorded on your EliteBook.
1. Open `chrome://on-device-internals` → **Model Status** (or **Tools**) and check that the foundational model says **Ready** / available.
2. If it says *not ready / downloadable*:
   - Open the app and click **Build my proof privately** once; that triggers the download.
   - You need about 22 GB free disk, plus 16 GB RAM and 4+ cores, or a GPU with more than 4 GB VRAM.
3. If it mentions a **policy**, your Chrome is managed (common on work EliteBooks). Check `chrome://policy` for `GenAILocalFoundationalModelSettings`. If it's set to block, use a personal Chrome profile or another machine. Otherwise the demo uses the labelled cloud fallback, and the video says so honestly.

## 6. Things only you can do (the bot will ask for an OK before each)
- **Publish the repo:** OK the bot to push a public repo `princenzmw/tunzasiri`, Apache-2.0, from the local branch `tunzasiri`.
- **Deploy:** OK the bot to deploy to Firebase Hosting (one Google sign-in for `firebase-tools`).
- **Record and upload the demo** from `DEMO_SCRIPT.md` to YouTube as **Public**, 3 minutes or less, in English.
- **Register on Devpost** at https://firebasehybridaihackathon.devpost.com/ and **submit**:
  - Paste the text from `DEVPOST.md` (check the ✏️ personal line first).
  - Add the repo URL, the hosted URL and the YouTube link.
  - Choose platform **Web (Chrome)**.
- **Trademark hygiene (already done in code):** no M-PESA in the name, logo or colours, and the "not affiliated with Safaricom PLC" disclaimer is in the README, the app footer and on every proof card. Keep it that way in the video thumbnail and the Devpost gallery images.
