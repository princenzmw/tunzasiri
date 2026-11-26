# Hesabu: a private M-Pesa money coach (hybrid on-device + cloud AI)

**Hesabu** (Swahili for *accounts / the reckoning*) turns the M-Pesa confirmation SMS that 30+ million Kenyans receive every day into a clear picture of where their money went, then coaches them to spend less and save more.

Financial messages are some of the most private data people have: names of family members, phone numbers, paybill accounts, betting habits. So Hesabu is built **on-device first** with **Firebase AI Logic hybrid inference**:

| Step | Where it runs | What it sees |
|---|---|---|
| Parse SMS into transactions | Browser (deterministic code) | Raw SMS |
| Categorise unknown merchants | **Gemini Nano on-device** (`InferenceMode.ONLY_ON_DEVICE`, JSON `responseConstraint`) | Merchant names |
| "Ask about your money" Q&A | **Gemini Nano on-device** (`ONLY_ON_DEVICE`, streaming) | Your transactions |
| 4-week savings plan | On-device by default; **cloud Gemini fallback only if the user opts in** (`PREFER_ON_DEVICE`) | Only rounded category totals: no names, phones, codes or timestamps |

Every answer is labelled with its real `inferenceSource` (on-device vs cloud), and the app shows the exact JSON that may leave the device.

![dashboard](docs/2-dashboard.png)

| Privacy ledger | Mobile |
|---|---|
| ![privacy](docs/3-privacy.png) | ![mobile](docs/4-mobile.png) |

## Why hybrid matters here
- **Privacy:** raw M-Pesa data never leaves the device. The privacy router (`src/lib/insights.ts → redactForCloud`) is unit-tested to leak no names, phone numbers or transaction codes.
- **Connectivity and cost:** on-device inference works on patchy mobile data and costs the user nothing per query.
- **Graceful degradation:** with no on-device model and cloud off, Hesabu still works with deterministic rules, clearly labelled.

## Firebase products used
- **Firebase AI Logic** (`firebase/ai`): `getAI` + `GoogleAIBackend`, three `getGenerativeModel` configurations using `HybridParams` (`ONLY_ON_DEVICE` for private work, `PREFER_ON_DEVICE` + `inCloudParams` for the opt-in plan), `onDeviceParams.promptOptions.responseConstraint` for structured on-device JSON, `generateContentStream`, `response.inferenceSource`. See `src/lib/ai.ts`.
- **App Check** (required by AI Logic): reCAPTCHA Enterprise, or a debug token for judging builds. `src/lib/firebase.ts`
- **Remote Config**: cloud model name, privacy default and prompt version, tunable without a release. Template in `remoteconfig.template.json`.
- **Authentication** (anonymous) + **Firestore**: syncs only the user's savings goal (a category and a number). Locked down in `firestore.rules`.

## Run it
```bash
npm install
# paste your Firebase web config + App Check key/debug token into src/firebase.config.ts (or use .env, see .env.example)
npm run dev            # open in Chrome with built-in AI (Gemini Nano) enabled
npm test
```
Without a `.env` the app runs as an offline demo in rules mode. Click **Load demo messages** (synthetic data) to try it.

**Gemini Nano in Chrome (desktop):** needs Chrome 138+ (Windows 10/11, macOS 13+, Linux, Chromebook Plus), 22 GB free disk, and a GPU with >4 GB VRAM or 16 GB RAM with 4+ cores. On older builds, enable `chrome://flags/#prompt-api-for-gemini-nano` and `#optimization-guide-on-device-model`. The first **Analyse** click downloads the model. On devices that can't run it, Hesabu says so and uses its labelled fallbacks.

Deploy: `npm run build && npx firebase-tools deploy --only hosting,firestore`

## Project layout
- `src/lib/parse.ts`: M-Pesa SMS parser (received, sent, paybill, till, withdraw, airtime, reversal)
- `src/lib/insights.ts`: categories, summaries, privacy router
- `src/lib/ai.ts`: Firebase AI Logic hybrid models
- `src/firebase.config.ts`: **the single file to edit** with your Firebase config
- `src/lib/firebase.ts`: App Check (reCAPTCHA v3 / Enterprise / debug token), Remote Config, Auth, Firestore
- `test/`: Vitest unit tests (parser, totals, no-leak redaction)

All demo data is synthetic. Licensed under Apache-2.0.
