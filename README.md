# TunzaSiri: share the proof, not your whole statement

**Live:** https://tunzasiri.web.app | Synthetic demo: https://tunzasiri.web.app/?demo

**TunzaSiri** ("keep the secret" in Swahili) turns an M-Pesa statement PDF or SMS confirmations into a minimal, cryptographically verifiable financial proof for a specific requester (landlord, lender/SACCO, employer, or custom recipient) without exposing the full statement.

In Kenya, renting a flat, applying to a SACCO, or confirming income often demands six months of raw M-Pesa PDFs. Those files list everyone you pay, clinic visits, church or mosque giving, betting activity, and family support. Kenya's Data Protection Act (2019) asks for minimal data collection; TunzaSiri gives individuals a client-side tool to enforce that standard.

## Architecture and data boundaries

| Step | Where it runs | What it sees |
|---|---|---|
| Parse SMS, statement text, or statement PDF | Browser: deterministic parser and `pdf.js` | Raw data (any PDF password is kept in memory only for reading) |
| Compute 12 candidate facts (income, rent paid, balances, repayments) | Browser: plain TypeScript | Parsed transactions |
| Choose the minimum facts this requester needs and phrase them | **Gemini Nano on-device** (`ONLY_ON_DEVICE`, JSON `responseConstraint`). Opt-in fallback: `PREFER_ON_DEVICE` with cloud Gemini (`responseSchema`) | Computed summary facts (e.g. "KES 49,000 average income") and scrubbed request text. Never raw transactions, names, or phone numbers |
| Verify figures, strip leaks, check balance chain | Browser: deterministic verifier + `minimizeSelection` guard | Parsed transactions and candidate identifiers |
| Sealed proof card, PDF export, SHA-256 Proof ID | Browser: WebCrypto | The redacted proof object only |
| English or Kiswahili cover note + figure/leak audit | Gemini Nano first; opt-in cloud Gemini if permitted; verified template otherwise | Only the facts already approved on the proof card |

Fallback order is always **Gemini Nano -> opt-in cloud -> deterministic rules**, with `response.inferenceSource` rendered on every result.

![TunzaSiri proof card and verification log](docs/2-proof.png)

| Integrity warning catches a tampered SMS | Cover note and privacy ledger |
|---|---|
| ![Integrity check catches tampered SMS](docs/3-tamper.png) | ![Cover note and privacy ledger](docs/6-cover-note.png) |

| Recipient verification | Mobile layout |
|---|---|
| ![Recipient verifies proof hash](docs/5-recipient-check.png) | ![Mobile layout](docs/4-mobile.png) |

## Why the AI cannot inflate figures or leak identities
- **Code computes every number (`src/lib/proof.ts`):** Every claim traces back to specific transaction codes.
- **AI chooses and phrases (`src/lib/ai.ts` -> `pickClaims` + `minimizeSelection`):** Selects only the requester's minimal facts (capped so smaller models do not over-share all 11 facts) and scrubs phone numbers, emails, and IDs from custom request text before any cloud call.
- **Deterministic verifier audits every sentence (`src/lib/verify.ts` -> `checkSentence` & `checkCoverNote`):**
  - **Verified:** All figures match computed facts within tolerance and no private identifier appears.
  - **Corrected:** Any mismatched or invented figure is replaced by deterministic wording.
  - **Leak removed:** Any leaked person/business name, `07...`/`01...`/`+254...` phone number, email, account number, or transaction code is blocked and replaced.
- **Balance-chain check:** Validates `previous balance +/- amount - fee = new balance` across messages so an edited SMS flags an **Integrity Warning**.
- **SHA-256 Proof ID and Firestore issue registry:** Canonical JSON produces a deterministic SHA-256 hash (`TS-...`). Recipients can paste JSON or load a `.json` file directly in the browser and verify against the hash-only Firestore registry.

## Firebase products used
- **Firebase AI Logic (`firebase/ai`):** `getAI` + `GoogleAIBackend`, `ONLY_ON_DEVICE` / `PREFER_ON_DEVICE` models with JSON schema constraints, `initializeDeviceModel` progress reporting, streaming cover notes (`generateContentStream`), and live `response.inferenceSource` reporting.
- **Firebase App Check:** Enforced via reCAPTCHA Enterprise (`src/firebase.config.ts`). Dev debug tokens are kept out of git and production bundles.
- **Remote Config:** Stores `cloud_model` (`gemini-3.5-flash-lite`), `prompt_version`, and `allow_cloud_default` (`remoteconfig.template.json`).
- **Anonymous Auth & Cloud Firestore:** Hash-only issue registry enforcing `get` by 64-hex hash, no `list`, create-only, and strict field whitelists in `firestore.rules`.
- **Firebase Hosting:** Single-page delivery (`firebase.json`).

## Local development and tests
```bash
npm install
npm run dev     # open in Chrome with Gemini Nano enabled
npm test        # 33 Vitest tests covering parsers, claims, minimization, redaction, hashing
npm run build   # TypeScript check + production bundle
```

Demo URL parameters (all synthetic data): `/?demo`, `/?demo=lender&statement`, `/?demo=employer`, `/?demo&tamper`, `/?nonano&demo&cloud`.

Deploy:
```bash
npm run build && firebase deploy --only hosting,firestore
```

## Project structure
- `src/lib/parse.ts`: M-Pesa SMS and statement text parsers
- `src/lib/pdf.ts`: Client-side PDF extractor (`pdf.js`) with local password prompt support
- `src/lib/proof.ts`: Requester presets, 12 computed claims, kept-private counters
- `src/lib/verify.ts`: Figure auditor, `07...`/`01...`/email/code leak detection, balance chain check, canonical JSON SHA-256 Proof ID
- `src/lib/ai.ts`: Hybrid model setup, request PII scrubber (`pickPayload`), over-selection guard (`minimizeSelection`), prompts and templates
- `src/lib/firebase.ts`: App Check, Remote Config, Anonymous Auth, Firestore proof lookup and registration
- `src/main.ts` and `src/style.css`: Sealed financial attestation interface and print stylesheet
- `test/`: 4 Vitest suites (33 tests)

## Trademark notice
M-PESA is a trademark of Safaricom PLC. TunzaSiri is an independent open-source project and is not affiliated with, endorsed by, or sponsored by Safaricom PLC. "M-Pesa" is used only to describe the transaction format parsed in the browser. All demo data is synthetic.

Licensed under Apache-2.0.
