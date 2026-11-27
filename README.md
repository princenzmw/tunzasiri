# TunzaSiri: share the proof, not your whole statement

**Live:** https://tunzasiri.web.app · demo with synthetic data: https://tunzasiri.web.app/?demo

**TunzaSiri** ("keep the secret" in Swahili) turns an M-Pesa statement or a pile of confirmation SMS into a **minimal, verified proof** for one specific requester: a landlord, a lender or SACCO, an employer, or anyone else. It never hands over the statement itself.

In Kenya, renting a flat, joining a SACCO, taking a loan or negotiating a job offer routinely means sending **six months of your full M-Pesa statement**. That statement lists every person you send money to, your clinic visits, your church giving, your betting, your family. The requester needs maybe three numbers. The Data Protection Act 2019 says collection should be minimal, but nothing helps an ordinary person actually do that.

TunzaSiri does it **on the device**, with **Firebase AI Logic hybrid inference**:

| Step | Where it runs | What it sees |
|---|---|---|
| Parse SMS / statement text / statement PDF | Browser: deterministic parser and pdf.js | Raw data (the PDF password is used locally, never stored) |
| Compute every possible fact (income, rent paid, balances, repayments…) | Browser: plain TypeScript | Parsed transactions |
| **Choose the minimum facts this requester needs** and phrase them | **Gemini Nano on-device** (`ONLY_ON_DEVICE`, JSON `responseConstraint`). If the user allows the fallback and Nano isn't available: `PREFER_ON_DEVICE` with cloud Gemini (`responseSchema`) | Computed aggregates (e.g. "KES 49,000 average income") and the request. Never transactions, names or phone numbers |
| **Verify** every figure the AI wrote, strip names/phones/codes, check the balance chain | Browser: deterministic verifier | Parsed transactions |
| Proof card, PDF export, SHA-256 proof ID | Browser: WebCrypto | The proof only |
| Cover note in English or Kiswahili, with its figures checked against the card | Gemini Nano first; **cloud Gemini only if the user opts in** (`PREFER_ON_DEVICE` + `inCloudParams`); template otherwise | **Only the facts already on the proof card** |

The fallback order is always **Gemini Nano → opt-in cloud → rules**, and every result is labelled with its real `inferenceSource`. No AI prompt, on-device or cloud, ever contains a raw transaction: the AI works only on code-computed aggregates, and code checks every figure it writes. If an AI call fails (no Nano, or App Check can't verify the browser), the app says why and continues with the rules.

![proof](docs/2-proof.png)

| Integrity check catches a faked SMS | Cover note via Firebase AI Logic (cloud sees only the proof) |
|---|---|
| ![tamper](docs/3-tamper.png) | ![cover](docs/6-cover-note.png) |

| Recipient checks a proof | Mobile |
|---|---|
| ![recipient](docs/5-recipient-check.png) | ![mobile](docs/4-mobile.png) |

## Why the AI can't lie on your behalf
LLMs are good at deciding *what* matters to a landlord. They are bad at arithmetic, and a proof has to be right. So TunzaSiri splits the work:
- **Code computes every number** (`src/lib/proof.ts`). Each claim records the transaction rows it came from.
- **Gemini Nano only chooses and phrases** (`src/lib/ai.ts → pickClaims`). It is told to use the computed figures verbatim.
- **The verifier re-reads every figure in the AI's sentence** (`src/lib/verify.ts → checkSentence`): KES amounts, "49k", percentages, month counts.
  - If a figure doesn't match the recomputed value, the sentence is replaced by the deterministic wording and badged **⚠ Corrected**.
  - If the sentence contains a name, phone number, account number or transaction code, it is replaced and badged **⛔ Leak removed**.
  - Otherwise it is badged **✔ Verified**.
- **Balance-chain check:** every M-Pesa message carries the new balance, so `previous ± amount − fee = balance` must hold. An edited SMS ("82,500" instead of "42,500") breaks the chain, and the proof card says so.
- **Proof ID:** SHA-256 of the canonical proof JSON. The recipient pastes the proof file into "Check a TunzaSiri proof" and the hash is recomputed locally; any edit breaks it. With Firebase connected, the hash (and only the hash, requester type, claim count and date) is registered in Firestore so the recipient can confirm the proof was issued on that date.
- **Source commitment:** a salted SHA-256 of the raw rows. If a dispute ever arises, the owner can reveal the salt and statement to show the proof came from that exact data.

## Firebase products used
- **Firebase AI Logic** (`firebase/ai`): `getAI` + `GoogleAIBackend`, and two `getGenerativeModel` hybrid configurations in `src/lib/ai.ts`:
  - `ONLY_ON_DEVICE` with `onDeviceParams.promptOptions.responseConstraint`, used for fact selection
  - `PREFER_ON_DEVICE`/`ONLY_ON_DEVICE` with `inCloudParams`, used for the cover note
  - It also uses `generateContentStream` and the real `response.inferenceSource`, which is shown on every result.
- **App Check** (enforced for AI Logic): reCAPTCHA Enterprise. A debug token is only read in dev builds via git-ignored `.env.development.local` / `.env.debugtoken.local`, never in the production build.
- **Remote Config:** cloud model (default `gemini-3.5-flash-lite`, free tier), prompt version and privacy default (`remoteconfig.template.json`).
- **Anonymous Auth and Firestore:** a hash-only proof registry. `firestore.rules` allows `get` by ID, no `list`, create-only, and only whitelisted fields.
- **Hosting:** `firebase.json`.

## Run it
```bash
npm install
npm run dev     # open in Chrome with built-in AI (Gemini Nano)
npm test        # 27 tests: parsers, claims, verifier, balance chain, hashing
```
Without Firebase config the app runs as an offline demo in rules mode. Try `/?demo`, `/?demo=lender&statement`, `/?demo=employer`, `/?demo&tamper`, or `/?nonano&demo&cloud` (simulates a device without Gemini Nano, so the opt-in cloud path runs); all demo data is synthetic. To connect Firebase, fill in `src/firebase.config.ts` (or `.env`, see `.env.example`).

**Gemini Nano in Chrome (desktop):**
- Requirements: Chrome 138+ on Windows 10/11, macOS 13+, Linux or Chromebook Plus; 22 GB free disk; a GPU with more than 4 GB VRAM, or 16 GB RAM and 4+ cores.
- The first **Build my proof** click downloads the model.
- Managed (work/school) Chrome can block it by policy (`GenAILocalFoundationalModelSettings`). TunzaSiri then says so and uses its labelled fallbacks.

Deploy: `npm run build && npx firebase-tools deploy --only hosting,firestore`

## Project layout
- `src/lib/parse.ts`: M-Pesa SMS parser and statement-text parser (charge rows folded into fees)
- `src/lib/pdf.ts`: local statement-PDF reader (pdf.js, password-protected PDFs supported)
- `src/lib/proof.ts`: requester presets, claim catalogue, deterministic claim computation, "kept private" counts
- `src/lib/verify.ts`: figure extraction, mismatch and leak detection, balance chain, canonical JSON, SHA-256 proof ID
- `src/lib/ai.ts`: Firebase AI Logic hybrid models, prompts and the redacted cloud payload
- `src/lib/firebase.ts`: App Check, Remote Config, Auth, Firestore proof registry
- `src/firebase.config.ts`: **the single file to edit** with your Firebase config
- `test/`: Vitest tests

## About the Firebase config in this repo
`src/firebase.config.ts` holds the Firebase **web** config (API key, project ID, app ID). These are public client identifiers that ship in every Firebase web app, not secrets. Access is protected by App Check (reCAPTCHA Enterprise, enforced for AI Logic) and `firestore.rules`. The App Check **debug token** is never committed and never in the production build.

## Trademark notice
M-PESA is a trademark of Safaricom PLC. TunzaSiri is an independent open-source project. It is not affiliated with, endorsed by, or sponsored by Safaricom PLC. "M-Pesa" is used only to describe the data format the app reads. All demo names, numbers and transactions are synthetic.

Licensed under Apache-2.0.
