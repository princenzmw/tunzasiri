# Devpost submission: Hesabu

**Project name:** Hesabu
**Tagline:** A private M-Pesa money coach. Gemini Nano reads your money on your device, and the cloud only sees rounded totals.
**Platform:** Web (Chrome)
**Built with:** Firebase AI Logic (hybrid inference, Gemini Nano + Gemini Developer API), Firebase App Check, Remote Config, Authentication (anonymous), Cloud Firestore, Firebase Hosting, TypeScript, Vite, Vitest, Chrome Prompt API

## Inspiration
In Kenya, money moves by M-Pesa: tens of millions of people pay rent, fares, school fees and family support from their phones, and every transaction arrives as a confirmation SMS. Those messages are the most complete record of a person's finances, yet most people never see them summarised. I'm a data science student in Nairobi, and I watched friends lose track of small, frequent leaks: KES 14 send fees, late-night Bolt rides, KES 500 bets that add up.

Budgeting apps want you to upload those messages to their server. That means handing over your family's names and phone numbers, your paybill accounts and your betting history. Hesabu ("the reckoning" in Swahili) asks: what if the AI came to the data instead?

## What it does
- **Paste your M-Pesa SMS** (or load the synthetic demo). A deterministic parser turns received, sent, paybill, till, withdrawal, airtime and reversal messages into transactions, in the browser tab.
- **Where the money went:** money in and out, M-Pesa fees, late-night spending and a category breakdown.
- **On-device categorisation:** merchants the keyword rules don't know are categorised by **Gemini Nano on-device**, with a JSON response constraint so the output is always one of Hesabu's categories.
- **Ask about your money:** "What are my 3 biggest leaks?" is answered by Gemini Nano on-device, streaming, grounded only in your own transactions.
- **4-week plan:** a concrete savings plan with KES targets for your goal. It runs on-device by default; if the device can't run Gemini Nano, the user can opt in to a cloud fallback that receives **only rounded category totals**.
- **Privacy ledger:** every answer is labelled with its real `inferenceSource` (on-device vs cloud), the app counts cloud calls and bytes sent, and it shows the exact JSON that may leave the device.
- **Goals sync:** a savings goal (just a category and a number) syncs under an anonymous account via Firestore. Transactions are never stored anywhere.

## How we built it
- **TypeScript + Vite** single-page web app, no framework, fast on low-end Android phones.
- `parse.ts`: a tested M-Pesa SMS parser (dedupes by transaction code, handles fees, balances, 12-hour times and day/month/year dates).
- `insights.ts`: categorisation rules, summaries and the **privacy router** `redactForCloud()`, which drops names, phone numbers, account numbers, transaction codes and timestamps and rounds every amount to KES 100. A unit test asserts that no party name, phone number or transaction code can appear in its output.
- `ai.ts`: three Firebase AI Logic models.
- `firebase.ts`: App Check, Remote Config, anonymous Auth and Firestore. All Firebase config lives in a single `firebase.config.ts`.

## Firebase AI Logic hybrid inference: the details
```ts
const ai = getAI(app, { backend: new GoogleAIBackend() });

// 1. Private work on raw transactions: never leaves the device
const privateModel = getGenerativeModel(ai, { mode: InferenceMode.ONLY_ON_DEVICE,
  onDeviceParams: { createOptions: { temperature: 0.2, topK: 3 } } });

// 2. Structured on-device categorisation
const classifyModel = getGenerativeModel(ai, { mode: InferenceMode.ONLY_ON_DEVICE,
  onDeviceParams: { promptOptions: { responseConstraint: categoryJsonSchema } } });

// 3. The plan: on-device first, cloud only if the user opts in (Remote Config sets the default and cloud model)
const coachModel = getGenerativeModel(ai, {
  mode: cloudAllowed ? InferenceMode.PREFER_ON_DEVICE : InferenceMode.ONLY_ON_DEVICE,
  inCloudParams: { model: flags.cloud_model } });
```
- **The privacy boundary decides the inference mode.** Anything that touches raw SMS uses `ONLY_ON_DEVICE`, so the SDK can never silently fall back to the cloud. Only the redacted summary goes to a `PREFER_ON_DEVICE` model.
- **Honest labelling:** every response's `inferenceSource` is shown to the user and counted in the privacy ledger.
- **Model download on a user gesture:** the first **Analyse** click checks `LanguageModel.availability()` and triggers the Gemini Nano download if needed, as the SDK requires.
- **Three-level fallback:** Gemini Nano → (opt-in) cloud Gemini on redacted totals → deterministic rules. The app is useful on any browser, offline, and is clearly labelled at each level.
- **App Check** protects the AI Logic endpoint (reCAPTCHA v3, Enterprise, or a debug token for judging).
- **Remote Config** controls the cloud model name, the privacy default (cloud off) and the prompt version without a new release.

## Challenges we ran into
- **M-Pesa SMS formats vary** (spacing, missing full stops, "on 5/11/26 at 1:12 PMWithdraw…"). We wrote the parser test-first against realistic synthetic messages.
- **Small model, big context:** Gemini Nano has a limited context window, so we send it a compact fact sheet (totals, top payees, the latest 60 transactions) instead of raw SMS.
- **Making "private" verifiable:** it's not enough to say data stays local, so the UI shows the exact payload and a live ledger, and a test enforces the redaction.
- **Device availability:** not every laptop can run Gemini Nano, so every feature has a labelled fallback rather than a broken button.

## Accomplishments that we're proud of
- Raw financial messages never touch a server, enforced by `ONLY_ON_DEVICE` and by tests.
- It's useful even with no AI at all, and better with each tier.
- It's built for a real, huge, underserved audience: M-Pesa users in Kenya.

## What we learned
Hybrid inference is most powerful when it's a **privacy decision**, not just a cost or latency optimisation. Choosing the `InferenceMode` per data sensitivity gives users a guarantee that's easy to explain.

## What's next for Hesabu
- An Android build with Gemini Nano through Firebase AI Logic that reads M-Pesa SMS directly (with permission), so there's no copy-paste.
- Swahili and Sheng answers.
- Fuliza (overdraft) and loan-cost detection, plus bill-due reminders.
- Chama (group savings) insights, shared only as anonymised totals.
- Statement PDF import, parsed on-device.

## Links
- Code: https://github.com/princenzmw/hesabu (Apache-2.0)
- Live: https://<project-id>.web.app
- Demo video: <YouTube link>
