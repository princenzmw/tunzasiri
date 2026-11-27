# Devpost submission: TunzaSiri

> Prince: check the ✏️ lines (personal story) before pasting. Everything else is ready to paste as-is.

**Project name:** TunzaSiri
**Tagline:** Share the proof, not your whole statement. On-device Gemini Nano picks what your landlord or lender actually needs, and code verifies every number.
**Platform:** Web (Chrome)
**Built with:** Firebase AI Logic (hybrid inference: Gemini Nano on-device + Gemini Developer API), Firebase App Check, Remote Config, Authentication (anonymous), Cloud Firestore, Firebase Hosting, Chrome Prompt API, TypeScript, Vite, Vitest, pdf.js, WebCrypto

## Inspiration
In Kenya, almost every serious money conversation starts with the same request: *"Send me your last six months of M-Pesa statements."* Landlords ask for it before a lease. Digital lenders and SACCOs ask before a loan. Some employers ask before an offer.

That PDF is the most intimate document many of us own. It holds the name and number of everyone we send money to, our clinic and pharmacy visits, our church giving, our betting, and what we send home to family. The landlord needs three facts: do you earn enough, is it steady, and have you paid rent before. They get your whole life.

✏️ *I'm a data-science student in Kenya, and I've had to forward my full statement to rent a room. I wanted to send just the proof instead.*

Kenya's Data Protection Act (2019) already says data collection should be minimal. TunzaSiri ("keep the secret" in Swahili) makes minimal disclosure something one person can do in a minute, on their own phone or laptop.

## What it does
1. **Who is asking?** Pick a preset (Landlord, Lender/SACCO, Employer) or describe the request in your own words. You can add the proposed rent or loan amount.
2. **Your evidence, on your device.** Paste M-Pesa SMS, paste statement text, or open the statement PDF. Password-protected PDFs are read locally with pdf.js and the password is never stored.
3. **Gemini Nano chooses the minimum.** From all the facts the data supports (average and lowest income, steady months, regular payer with the name withheld, rent paid, rent-to-income, month-end balance, loan repayments, savings, monthly surplus), on-device Gemini Nano picks only what *this* requester needs. It writes one sentence per fact and lists what it deliberately left out.
4. **Code verifies everything.** Every figure in the AI's sentences is re-extracted and compared with values recomputed from the raw transactions. Each line is then badged:
   - **✔ Verified** when every figure matches
   - **⚠ Corrected** when a figure doesn't match, and the code's own wording replaces it
   - **⛔ Leak removed** when the sentence named a person, phone number, account or transaction code
   A **balance-chain check** (`previous ± amount − fee = new balance`) catches edited or missing SMS.
5. **Proof card + proof ID.** You get a clean card with a SHA-256 proof ID, which you can save as PDF, download as a proof file, or copy as text. The recipient pastes the file into "Check a TunzaSiri proof" and the hash is recomputed in their browser, so any edit breaks it. A hash-only Firestore registry confirms the issue date.
6. **Cover note in English or Kiswahili.** Gemini Nano drafts it; the cloud is used only if you opt in, and it only ever receives the facts already on your card.
7. **Kept on this device / privacy ledger.** You see what you *didn't* share (for example "18 names of people and businesses, 9 personal transfers, 3 health payments"), every AI call's real `inferenceSource`, the bytes sent to the cloud, and the exact JSON payload.

## How it uses Firebase AI Logic hybrid inference
```ts
const ai = getAI(app, { backend: new GoogleAIBackend() });

// 1) Fact selection: Gemini Nano on-device by default (JSON responseConstraint).
//    Cloud fallback ONLY if the user opts in, and it only ever receives code-computed aggregates.
const picker = getGenerativeModel(ai, {
  mode: cloudAllowed ? InferenceMode.PREFER_ON_DEVICE : InferenceMode.ONLY_ON_DEVICE,
  onDeviceParams: { promptOptions: { responseConstraint: pickSchema } },
  inCloudParams: { model: remoteConfig.cloud_model, generationConfig: { responseMimeType: 'application/json', responseSchema } },
});
await picker.initializeDeviceModel(p => showDownload(p));   // on the Build click (user gesture)

// 2) Cover note: Nano drafts it; the cloud (opt-in) only sees the facts already on the card.
const cover = getGenerativeModel(ai, {
  mode: cloudAllowed ? InferenceMode.PREFER_ON_DEVICE : InferenceMode.ONLY_ON_DEVICE,
  inCloudParams: { model: remoteConfig.cloud_model },
});
```
The design is about **what each layer is allowed to see**:
- **Raw transactions never enter any AI prompt**, not even on-device. Deterministic code parses them and computes every number.
- **Gemini Nano on the device** picks which facts this requester needs, phrases them, and drafts the cover note.
- **The cloud** is an opt-in fallback for people whose phone or browser can't run Nano. It receives only aggregates such as "KES 49,000 average income". The privacy ledger shows the exact JSON and byte count sent.
- **Code checks every figure the AI writes**, on-device or cloud, against the transactions, including the figures in the cover note.
- The fallback order is **Gemini Nano → opt-in cloud → deterministic rules**. Every result is labelled with its real `inferenceSource`, and if an AI call fails the app says why.

## How we built it
- **TypeScript + Vite** single-page app with no framework, so it stays light on low-end Android phones.
- `parse.ts`:
  - parses M-Pesa SMS and statement text
  - folds statement charge rows into fees
  - dedupes by transaction code
  - a test proves both parsers produce identical amounts, fees and balances on the same data
- `proof.ts`: claim catalogue plus deterministic computation. Every claim keeps the transaction rows it came from.
- `verify.ts`:
  - number extraction (KES, "49k", %, months; years are ignored)
  - tolerance matching at the proof's rounding
  - identifier leak detection
  - balance chain
  - canonical JSON
  - SHA-256 proof ID and salted source commitment
- **Firebase:**
  - App Check with reCAPTCHA Enterprise, enforced for AI Logic (a dev-only debug token for local testing, never in the production build)
  - Remote Config for the cloud model, prompt version and privacy default
  - anonymous Auth and Firestore for a hash-only proof registry: `get` by ID, no `list`, create-only, whitelisted fields
  - Hosting
- **27 Vitest tests**, covering inflated income, a wrong percentage, leaked names, phones and codes, an edited SMS, an edited proof, and key-order-independent hashing.

## How it's different
- **Personal-finance trackers** (Safaricom's own *My Spend* in the M-PESA app, and Kenyan apps that categorise SMS on-device) answer *"where did my money go?"* for you.
  - In this same hackathon, *Where Did My MoMo Go?* does this nicely for Rwandan mobile money, with masking before the cloud.
  - TunzaSiri answers a different question: *"what is the least I must show someone else, and how do they know it's true?"* It's outbound data minimisation, not budgeting.
- **"No-upload" PDF redactors** black out what you select by hand. They don't know what a landlord needs. They can't turn 54 transactions into "steady income in 3 of 3 months". The recipient can't check the result. And they don't notice an edited amount.
  - TunzaSiri chooses by requester, computes and verifies aggregates, and attaches a checkable proof ID and a balance-chain check.

## Challenges we ran into
- **LLMs and numbers.** Even small models phrase well but compute badly, so we never let the model produce a number. It selects and phrases; code computes; a verifier compares. Mismatches are corrected and shown, not hidden.
- **Statement PDFs lose their columns** when converted to text, so direction comes from the amount's sign and the row wording, then the balance chain confirms it.
- **Ambiguity.** "SACCO" can mean savings or a matatu fare. Transport SACCOs are excluded from savings, and a test pins that down.
- **Devices without Nano.** Many phones and managed (work) Chromes can't run Gemini Nano. So the AI never sees raw transactions at all, and the opt-in cloud fallback works only on code-computed aggregates. Without either, the app still runs on labelled deterministic rules.

## Accomplishments we're proud of
- The model can't inflate your income, and a faked SMS shows up on the card.
- A recipient can verify a proof without an account, an app or seeing your statement.
- It works fully offline in rules mode, and gets smarter on-device with Nano.

## What we learned
On-device AI changes the privacy conversation from "trust our server" to "the data never left". It works best paired with deterministic code that checks the AI's work.

## What's next
- Android app (Firebase AI Logic on Android with Gemini Nano via ML Kit)
- Bank and SACCO statement formats
- Signed proofs using passkeys
- A Kiswahili-first UI
- Partnering with landlords' associations and SACCOs to accept TunzaSiri proofs instead of full statements

## Built during the submission period, and disclosure
- **Everything was built during the Submission Period (Nov 26–30, 2026).** There is no pre-existing app. The first commit is dated Nov 26, 2026.
- ✏️ **AI assistance:** I developed TunzaSiri with the help of an AI coding assistant. I directed the product, the privacy design and the scope, and I reviewed and tested the result. All demo data is synthetic.
- **Open-source libraries:** Firebase JS SDK, pdf.js (Apache-2.0), Vite and Vitest (MIT). No other pre-existing code is used.

## Testing instructions
1. Open https://tunzasiri.web.app in desktop Chrome. No login is needed.
2. Click **Demo statement** (synthetic data), choose **Landlord / agent**, type a rent of `18000`, and click **Build my proof privately**.
   - If Gemini Nano is available in your Chrome, the Verification log shows "🔒 On-device · Gemini Nano". The first run may download the model; progress is shown.
   - If Nano isn't available, tick **Allow the cloud fallback** and build again. It then shows "☁️ Cloud · computed facts only", and the privacy ledger shows exactly what was sent.
   - With neither, the app runs on deterministic rules, clearly labelled.
   - To see the cloud fallback on a Chrome that does have Nano, open https://tunzasiri.web.app/?nonano, which simulates a device without Nano.
3. Click **Try to fake it**, then **Build**. The balance-chain check flags the edited SMS.
4. Click **Draft cover note** (English or Kiswahili). Then use **Proof file (.json)** and paste it into **Check a TunzaSiri proof**: it shows ✔ Authentic, and editing any number shows ✖ Not valid.

## Try it
- Live: https://tunzasiri.web.app (try https://tunzasiri.web.app/?demo, synthetic data)
- Repo: `https://github.com/princenzmw/tunzasiri` (Apache-2.0)

*M-PESA is a trademark of Safaricom PLC. TunzaSiri is an independent open-source project and is not affiliated with, endorsed by, or sponsored by Safaricom PLC. All demo data is synthetic.*
