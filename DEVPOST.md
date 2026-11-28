# Devpost submission: TunzaSiri

> Prince: review the two ✏️ lines below before pasting on Devpost.

**Project name:** TunzaSiri
**Tagline:** Share minimal verified M-Pesa proofs, not full statements
**Platform:** Web (Chrome)
**Built with:** `firebase-ai-logic`, `gemini-nano`, `gemini`, `firebase-app-check`, `recaptcha-enterprise`, `firebase-remote-config`, `firebase-authentication`, `cloud-firestore`, `firebase-hosting`, `typescript`, `vite`, `vitest`, `pdf.js`

## Inspiration
In Kenya, almost every routine financial application starts with the same demand: *"Send me your last six months of M-Pesa statements."* Landlords ask for it before signing a lease. Digital lenders and SACCOs ask before approving credit. Employers sometimes ask before extending an offer.

That statement is one of the most revealing personal records a person carries. It exposes the names and phone numbers of everyone you send money to, your clinic and pharmacy visits, religious giving, betting activity, and family support. A landlord only needs to know three things: whether your income covers rent, whether it is steady, and whether you already pay rent on time. Instead of three facts, the tenant hands over six months of private life.

✏️ *Living in Kenya, people routinely run into requests for full six-month M-Pesa PDFs just to prove basic affordability. TunzaSiri was built so an ordinary applicant can hand over only the verified proof instead of the whole statement.*

Kenya's Data Protection Act (2019) states that personal data collection should stay limited to what is necessary. TunzaSiri ("keep the secret" in Swahili) turns minimal disclosure into a 30-second client-side workflow on a laptop or phone.

## What it does
1. **Select who is asking:** Choose a preset (`Landlord / agent`, `Lender / SACCO`, `Employer / HR`) or describe a custom request, with optional proposed monthly rent or loan amount.
2. **Keep raw evidence in the browser:** Paste M-Pesa SMS confirmations, paste statement text, or open a password-protected statement PDF directly with `pdf.js`. The password stays in memory for that single read and is never saved.
3. **Select only the required minimum with Gemini Nano:** From 12 deterministically computed candidate facts (period, average and lowest income, steady income months, regular payer with identity withheld, rent paid, rent-to-income ratio, month-end balance, lowest balance, loan repayments, SACCO savings, monthly surplus), Gemini Nano on-device picks only the facts that requester needs (4 to 5 facts for a landlord, rather than dumping all facts), writes short plain sentences, and lists what was withheld. A deterministic post-selection guard ensures smaller on-device models do not over-share beyond what the requester asked for.
4. **Recompute and verify every number and identifier:** Code extracts every figure in the AI output and checks it against values computed directly from the parsed transactions:
   - **Verified:** All figures match computed facts and contain zero leaked identifiers.
   - **Corrected:** Any mismatched or invented figure is replaced automatically with verified code phrasing.
   - **Leak removed:** Any leaked counterparty name, `07...`/`01...`/`+254...` phone number, email address, account number, or transaction code is stripped and replaced.
   - **Balance-chain integrity check:** Verifies `previous balance +/- amount - fee = new balance` across sequential messages so an edited SMS flags the proof card with an **Integrity Warning**.
5. **Sealed attestation card and recipient verifier:** Outputs a printable notary-style proof card, `.json` proof export, **Copy JSON**, **Copy text**, and a SHA-256 Proof ID (`TS-...`) registered (hash-only) in Cloud Firestore. Recipients paste the JSON or load the `.json` file directly in **Check a TunzaSiri proof**; any tampered figure breaks the hash locally.
6. **English or Kiswahili cover note:** Drafted on-device by Gemini Nano (or cloud Gemini when the user opts in), seeing only the facts already approved on the card, then audited for figure consistency and PII leaks.
7. **Privacy ledger and Kept Private counters:** Displays exact counts kept off the card (counterparties, personal transfers, clinic payments, church/mosque payments, betting payments, total rows) alongside live `inferenceSource` telemetry and the exact JSON payload whenever cloud fallback is used.

## How it uses Firebase AI Logic hybrid inference
```ts
const ai = getAI(app, { backend: new GoogleAIBackend() });

// 1) Fact selection: Gemini Nano on-device by default (JSON responseConstraint).
//    Cloud fallback runs only if the user ticks the opt-in box, receiving computed facts only.
const picker = getGenerativeModel(ai, {
  mode: cloudAllowed ? InferenceMode.PREFER_ON_DEVICE : InferenceMode.ONLY_ON_DEVICE,
  onDeviceParams: { promptOptions: { responseConstraint: pickSchema } },
  inCloudParams: { model: remoteConfig.cloud_model, generationConfig: { responseMimeType: 'application/json', responseSchema } },
});
await picker.initializeDeviceModel(p => showDownload(p));

// 2) Cover note: on-device by default; cloud fallback sees only the proof card.
const cover = getGenerativeModel(ai, {
  mode: cloudAllowed ? InferenceMode.PREFER_ON_DEVICE : InferenceMode.ONLY_ON_DEVICE,
  inCloudParams: { model: remoteConfig.cloud_model },
});
```
Data boundaries across layers:
- **Raw transactions never enter any AI prompt**, even on-device. Deterministic TypeScript parses SMS/PDF rows and computes every figure.
- **Gemini Nano on-device** chooses the minimal facts, drafts sentences, and drafts cover notes locally.
- **Cloud Gemini fallback** runs only when explicitly permitted by the user (for browsers without Nano), receives only scrubbed aggregate facts (`pickPayload`) or the finished proof card (`coverPayload`), and logs every payload and byte count in the Privacy Ledger.
- **Code audits every AI sentence and cover note** before display, inspecting and displaying the real `response.inferenceSource` (`on_device` vs `in_cloud`, falling back to `rules`).

## How we built it
- **No-framework TypeScript + Vite architecture** to keep bundle size small and fast on mobile connections.
- `src/lib/parse.ts`: M-Pesa confirmation SMS and statement PDF text parsers, charge-row folding into fees, and code deduplication verified across paired SMS and statement fixtures.
- `src/lib/proof.ts`: 12 deterministic claim definitions with transaction row lineage and "kept private" category counters.
- `src/lib/verify.ts`: Number extraction (KES, `49k`, percentages, month counts, ignoring calendar years), leak detection (`07...`/`01...`/`+254...` phones, emails, M-Pesa codes, counterparty names), balance-chain continuity verification, canonical JSON sorting, SHA-256 Proof ID, and salted source commitment.
- `src/lib/ai.ts`: Hybrid model wiring, JSON response schemas, requester-aware minimization guard (`minimizeSelection`), request PII scrubber (`pickPayload`), and fallback templates.
- **Firebase services:** App Check with reCAPTCHA Enterprise (plus dev-only debug token isolation), Remote Config (`cloud_model`, `prompt_version`, `allow_cloud_default`), Anonymous Auth + Firestore hash-only proof registry (`firestore.rules` permits `get` by 64-hex hash, denies `list`, allows create-only with whitelisted fields), and Firebase Hosting.
- **33 Vitest unit tests** covering parsing parity, claim computation, leak detection, over-selection minimization, cloud payload scrubbing, balance-chain tamper detection, and canonical proof hashing.

## How it is different
- **Spending trackers** answer *"where did my money go?"* for the account owner. TunzaSiri solves **outbound data minimization**: answering *"what is the minimum I must prove to an outside party, and how can they verify it independently?"*
- **Manual PDF black-out editors** require users to redact line by line and cannot condense 54 transactions into verified multi-month statements, detect an edited SMS balance chain, or give the recipient a SHA-256 Proof ID to verify authenticity.

## Challenges we ran into
- **Small on-device model over-selection:** Real testing on Chrome Gemini Nano showed the on-device model sometimes selected all 11 available facts for a landlord instead of 4 to 5 minimal facts. Tightening the prompt with explicit bounds and adding `minimizeSelection` guarantees minimal output while honoring any explicit custom request.
- **Arithmetic reliability:** Even helpful models hallucinate or misround percentages, so arithmetic never happens inside a prompt. Code computes first and audits the generated sentences afterward.
- **PDF statement column extraction:** Exported PDF text flattens tables into single lines, requiring sign-aware direction checks verified by balance-chain continuity (`previous +/- amount - fee = balance`).
- **Disambiguating SACCO names:** Transport matatu SACCOs share the word "SACCO" with savings cooperatives, so transport keywords are filtered before computing savings totals.

## Accomplishments we are proud of
- Proven live end-to-end on Chrome with both real on-device Gemini Nano weights and App Check-enforced Cloud Gemini fallback.
- Deterministic verification badges catch both hallucinated figures and leaked PII before anything reaches the recipient card.
- Zero external dependencies needed by a landlord or SACCO to verify authenticity: paste the JSON or load `.json` directly in the browser.

## What we learned
On-device inference changes privacy from "trust our server policy" to "raw records never left the browser tab," and pairing small local models with strict deterministic post-checks makes their outputs reliable enough for real financial workflows.

## What is next
- Android companion app using Gemini Nano via Firebase AI Logic and ML Kit.
- Direct importers for Kenyan commercial bank and SACCO PDF statements.
- Optional WebAuthn passkey signatures alongside the Firestore timestamp registry.

## Built during the submission period, and disclosure
- **Built during the Submission Period (Nov 26 to Nov 30, 2026):** First commit is dated Nov 26, 2026.
- ✏️ **AI assistance:** TunzaSiri was developed with assistance from AI coding tools. Product direction, privacy boundaries, scope decisions, live Nano verification, and final review were performed by the author. All demo statements and SMS fixtures are synthetic.
- **Open-source dependencies:** Firebase JS SDK, pdf.js (Apache-2.0), Vite, and Vitest (MIT).

## Testing instructions
1. Open `https://tunzasiri.web.app` in desktop Chrome (no sign-in required).
2. Choose **Landlord / agent**, enter `18000` for proposed rent, click **Demo statement**, then click **Build my proof privately**.
   - On Chrome with Gemini Nano ready, the Verification log reports **On-device · Gemini Nano** with minimal landlord facts (`Statement period`, `Average monthly income`, `Steady income months`, `Rent paid`, `Rent-to-income`) while hiding balances, loans, savings, clinic visits, church giving, and betting payments.
   - To inspect the cloud fallback path on any machine, open `https://tunzasiri.web.app/?nonano`, load the demo statement, tick the **Allow the cloud fallback** checkbox, and click **Build my proof privately**. Inspect **Privacy ledger -> Exactly what was last sent to the cloud**.
   - With cloud fallback unchecked and no Nano, the app runs deterministically in labelled **Rules · no AI** mode.
3. Click **Try to fake it** and rebuild: the balance-chain check flags the tampered amount with an **Integrity Warning** stamp.
4. Click **Draft cover note** (English or Kiswahili). Then click **Copy JSON** (or **Proof file (.json)**), paste or load it under **For recipients: Check a TunzaSiri proof**, verify it reads **Authentic**, and change one number to observe **Not valid**.

## Try it
- Live app: https://tunzasiri.web.app (instant synthetic demo: https://tunzasiri.web.app/?demo)
- Public repository: https://github.com/princenzmw/tunzasiri (Apache-2.0)

*M-PESA is a trademark of Safaricom PLC. TunzaSiri is an independent open-source project and is not affiliated with, endorsed by, or sponsored by Safaricom PLC. All demo data is synthetic.*
