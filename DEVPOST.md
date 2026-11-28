# Devpost submission: TunzaSiri

> Prince: review the three ✏️ lines below before pasting on Devpost.

**Project name:** TunzaSiri
**Tagline:** Share a verified M-Pesa proof, not your whole statement. On every device, with zero figures sent to the cloud
**Platform:** Web (any modern browser; Gemini Nano on desktop Chrome; installable PWA)
**Built with:** `firebase-ai-logic`, `gemini-nano`, `gemini-3.5-flash-lite`, `firebase-app-check`, `recaptcha-enterprise`, `firebase-remote-config`, `firebase-authentication`, `cloud-firestore`, `firebase-hosting`, `typescript`, `vite`, `vitest`, `pdf.js`, `pwa`

## Inspiration
In Kenya, almost every routine financial application starts with the same demand: *"Send me your last six months of M-Pesa statements."* Landlords ask for it before signing a lease. Digital lenders and SACCOs ask before approving credit. Employers sometimes ask before extending an offer.

That statement is one of the most revealing personal records a person carries. It exposes the names and phone numbers of everyone you send money to, your clinic and pharmacy visits, religious giving, betting activity, and family support. A landlord only needs to know three things: whether your income covers rent, whether it is steady, and whether you already pay rent on time. Instead of three facts, the tenant hands over six months of private life.

✏️ *Living in Kenya, people routinely run into requests for full six-month M-Pesa PDFs just to prove basic affordability. TunzaSiri was built so an ordinary applicant can hand over only the verified proof instead of the whole statement.*

Kenya's Data Protection Act (2019) states that personal data collection should stay limited to what is necessary. TunzaSiri ("keep the secret" in Swahili) turns minimal disclosure into a 30-second workflow on a laptop or phone, and the recipient checks it with one scan.

## What it does
1. **Who is asking:** Landlord / agent, Lender / SACCO, Employer / HR, or someone else (with what they asked for), plus the proposed rent or loan amount.
2. **Evidence stays in the browser:** drop the statement PDF (password-protected PDFs open locally), paste statement text or SMS, or, on Android with the app installed, share the PDF straight from Files or WhatsApp.
3. **AI picks the minimum; code computes every number:** 12 facts are computed deterministically (income, steady months, rent paid, rent-to-income, balances, repayments, savings, surplus). AI chooses which ones this requester needs and why. Sentences are deterministic wording, verified against the transactions.
4. **You stay in control:** a draft card with tick boxes; every tick recomputes the Proof ID live. Facts a requester doesn't usually need come with a gentle warning.
5. **Seal and share in one scan:** sealing registers only the hash. A QR code and link carry a compact, lossless copy of the proof in the URL fragment (`#v=…`, never sent to any server). Share by WhatsApp, the native share sheet, copy link, PDF, or proof file.
6. **Recipient check:** scanning opens a full-screen card that recomputes the SHA-256 offline: **Unchanged since issued**, or **Not valid** if any figure was edited, plus the registry date and an honest line on what this does and doesn't prove.
7. **Cover note (English / Kiswahili):** AI writes the words with `{PLACEHOLDERS}`; the device fills in the verified figures.
8. **Privacy ledger:** every AI call with where it ran (on-device, cloud, rules), latency, bytes sent and the exact payload, and a live "0 figures sent to cloud" check.

## How it uses Firebase AI Logic hybrid inference
The question we designed around: *what about the people whose machines can't run Gemini Nano, and everyone on a phone?* Nano in the browser needs desktop Chrome with lots of disk and memory. So TunzaSiri has three paths and one privacy rule: **the cloud never receives a figure.**

```ts
const ai = getAI(app, { backend: new GoogleAIBackend() });
// Auto: Nano if it's already on the device, otherwise cloud assist right away (no surprise multi-GB download).
const mode = nano === 'available' ? InferenceMode.PREFER_ON_DEVICE : InferenceMode.ONLY_IN_CLOUD;
const picker = getGenerativeModel(ai, {
  mode,
  onDeviceParams: { promptOptions: { responseConstraint: pickSchema } },
  inCloudParams: { model: remoteConfig.cloud_model, generationConfig: { responseMimeType: 'application/json', responseSchema } },
});
// The prompt carries fact NAMES only: { id: 'avg_income', name: 'Average monthly income', meaning: '…' }
const res = await withTimeout(picker.generateContent(pickPrompt(pickPayload(input))), 8000);
ledger.push({ source: res.response.inferenceSource, ms, bytes, payload });
// Explicit, user-started Nano download with progress (never blocks the proof):
await downloadModel.initializeDeviceModel((p) => progressBar(p));
```
- **Identical prompts for Nano and the cloud**, both figure-free, so a `PREFER_ON_DEVICE` fallback can never leak data.
- **Cover note with placeholders:** the model writes `{AVG_INCOME}`, the device substitutes `KES 49,000 received per month…` after the reply, and rejects any note with invented figures.
- **Honest source reporting:** the ledger shows `inferenceSource`; if the SDK doesn't report it, we label the call as cloud rather than over-claim on-device privacy.
- **Fails safe:** 8 s AI timeout, 5 s registry timeout, offline detection, and a rules engine that produces the same verified proof with no AI at all.

## How we built it
- **No-framework TypeScript + Vite**, installable PWA with an offline app shell and self-hosted fonts, so it is fast on mobile data and works with no connection.
- `parse.ts`: SMS and statement parsers; keeps statement seconds, normalises newest-first statements and orders same-minute rows by balance continuity.
- `proof.ts`: 12 deterministic claims with transaction lineage and kept-private counters.
- `verify.ts`: figure and leak checks, balance chain, canonical SHA-256 Proof ID, and a lossless compact codec (deflate + base64url, ≈400 chars) for QR codes and links.
- `ai.ts`: hybrid routing, zero-figure payloads, placeholder cover notes, timeouts, minimisation guard.
- **Firebase:** AI Logic, App Check (reCAPTCHA Enterprise), Remote Config (`cloud_model`, `prompt_version`, `mode_default`), Anonymous Auth + Firestore hash-only registry, Hosting.
- **50 unit tests** plus a scripted browser hand-test (real clicks, typing and PDF upload on desktop and a 390×844 phone viewport) covering all three modes, network-level zero-figure checks, QR decoding, tamper detection, timeouts and offline use.

## How it is different
- **Spending trackers** answer *"where did my money go?"* for the account owner. TunzaSiri solves **outbound data minimization**: answering *"what is the minimum I must prove to an outside party, and how can they verify it independently?"*
- **Manual PDF black-out editors** require users to redact line by line and cannot condense 54 transactions into verified multi-month statements, detect an edited SMS balance chain, or give the recipient a QR code that proves the summary was not altered.

## Challenges we ran into
- **Phones and low-end laptops can't run Nano in the browser.** Rather than make them wait for a model they can't use, or send their data to the cloud, we redesigned the prompts so the cloud only ever sees fact names. The figures are filled in on the device.
- **A first on-device request silently starts a multi-GB download.** Auto mode therefore uses Nano only when it is already available, and the download is an explicit button with progress.
- **Small on-device models over-select.** A deterministic `minimizeSelection` guard keeps the selection to what the requester needs.
- **False integrity warnings.** Statement rows sharing the same minute, or listed newest-first, could break the balance chain on honest statements; ordering now uses seconds and balance continuity.
- **Saying only what is true.** The recipient card says "Unchanged since issued", not "Authentic", and states that it doesn't prove the original statement was genuine.

## Accomplishments we are proud of
- One privacy rule that holds on every device: zero figures leave the phone or laptop, verified in tests and in the browser's network log.
- A landlord can verify a proof by scanning a QR code: no account, no app, works offline.
- ✏️ Prince: confirm on your Nano-enabled Chrome that the On-device path runs before keeping this line: "Verified live on Chrome with on-device Gemini Nano and App Check-protected cloud assist."

## What we learned
Hybrid AI isn't only about where the model runs; it's about what the model needs to see. Once the cloud only needs names, the privacy promise stays the same whichever path a device can take.

## What is next
- Confirmed row formats for Fuliza, Pochi la Biashara, M-Shwari and KCB M-Pesa (plumbing and tests are in place, awaiting real row labels).
- Android companion app using Gemini Nano via ML Kit GenAI and the Firebase AI Logic Android SDK.
- Direct importers for Kenyan commercial bank and SACCO PDF statements.
- Optional WebAuthn passkey signatures alongside the Firestore timestamp registry.

## Built during the submission period, and disclosure
- **Built during the Submission Period (Nov 26 to Nov 30, 2026):** First commit is dated Nov 26, 2026.
- ✏️ **AI assistance:** TunzaSiri was developed with assistance from AI coding tools. Product direction, privacy boundaries, scope decisions, live Nano verification, and final review were performed by the author. All demo statements and SMS fixtures are synthetic.
- **Open-source dependencies:** Firebase JS SDK, pdf.js (Apache-2.0), fflate, qrcode-generator, Inter and Fraunces fonts (OFL), Vite and Vitest (MIT).

## Testing instructions
1. Open `https://tunzasiri.web.app` (desktop or phone; no sign-in). Continue with **Auto** on the first-run card.
2. Choose **Landlord / agent**, type `18000` as the proposed rent, click **Demo statement**, then **Build my proof privately**.
   - With Gemini Nano ready (desktop Chrome), the ledger shows **On-device**. Without it, the ledger shows **Cloud · 0 figures**: open **Exact payload sent** to see fact names only. Choose **Offline** to see the rules path.
   - To force the no-Nano path on any machine, open `https://tunzasiri.web.app/?nonano`.
3. Tick or untick a fact under "more facts you could add" and watch the Draft ID change. Click **Seal & share**.
4. Scan the QR code with a phone (or click **Copy link** and open it): the recipient card reads **Unchanged since issued**. Edit any character in the middle of the link: **Not valid**.
5. Click **Try to fake it**, then build again: the balance-chain check stamps an **Integrity warning**.
6. Click **Draft note** (English or Kiswahili) after sealing.

## Try it
- Live app: https://tunzasiri.web.app (instant synthetic demo: https://tunzasiri.web.app/?demo)
- Public repository: https://github.com/princenzmw/tunzasiri (Apache-2.0)

*M-PESA is a trademark of Safaricom PLC. TunzaSiri is an independent open-source project and is not affiliated with, endorsed by, or sponsored by Safaricom PLC. All demo data is synthetic.*
