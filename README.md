# TunzaSiri: share the proof, not your whole statement

**Live:** https://tunzasiri.web.app · Synthetic demo: https://tunzasiri.web.app/?demo

**TunzaSiri** ("keep the secret" in Swahili) turns an M-Pesa statement PDF or SMS confirmations into a minimal, verifiable financial proof for one requester (landlord, lender/SACCO, employer, or someone else) without handing over the full statement. Every proof also seals the masked account holder from the statement header (for example `A**** W******, 07*****512`), so the recipient can match it to the sender's ID and phone.

In Kenya, renting a flat, joining a SACCO or confirming income often means forwarding six months of raw M-Pesa PDFs: everyone you pay, clinic visits, church or mosque giving, betting and family support. Kenya's Data Protection Act (2019) asks for data minimisation; TunzaSiri gives individuals a tool to enforce it themselves.

## Works on every device: three paths, one privacy rule

| Path | Who gets it | What leaves the device |
|---|---|---|
| **Gemini Nano on-device** (Firebase AI Logic `PREFER_ON_DEVICE` / `ONLY_ON_DEVICE`) | Desktop Chrome on a capable computer | Nothing |
| **Cloud assist** (Firebase AI Logic `ONLY_IN_CLOUD`, `gemini-3.5-flash-lite`) | Phones, other browsers, any computer without Nano | **Fact names and placeholder tokens only. Zero figures** |
| **Built-in rules** (no AI) | Everyone, including offline | Nothing |

The user picks **Auto Hybrid** (default), **On-Device Only** or **Offline Rules** in **AI settings**, opened from the status pill in the header (no pop-up on arrival; the choice is remembered; **See exact payload** there and in the privacy ledger shows what cloud assist would receive). **Offline Rules makes zero outbound network requests**: fonts are self-hosted and Firebase is never loaded. Auto uses Nano when it is already downloaded; otherwise it uses cloud assist immediately instead of silently starting a multi-GB model download. A **Download Nano** button starts the download explicitly, in the background, with a progress bar; proofs keep working while it runs.

**The zero-figure design.** The fact picker sends the cloud the *names* of computed facts ("Average monthly income: average money received per month"), never their values. The cover-note prompt receives only `{requester, language, placeholders: ['{PERIOD}', '{CLAIMS_BULLETS}', '{PROOF_ID}']}`; the device fills in the verified facts (hand-written English `display` or Kiswahili `displaySw`) after the reply arrives. The same prompts are used for Nano and the cloud, so even a `PREFER_ON_DEVICE` fallback can never leak a figure. The **Privacy ledger** shows every AI call: where it ran, latency, bytes sent, and the exact payload, with a live "0 figures sent" check. Free text is sent only for the "Someone else" requester, scrubbed of phone numbers, emails and any 3+ digit number, and shown to the user for approval before the first cloud call.

| Draft with fact ticks | Sealed, with QR and share |
|---|---|
| ![Draft proof](docs/1-draft.png) | ![Share](docs/2-share.png) |

| Recipient: unchanged | Recipient: tampered | Phone |
|---|---|---|
| ![Valid](docs/3-recipient.png) | ![Tampered](docs/4-tampered.png) | ![Phone](docs/5-phone.png) |

## Architecture and data boundaries

| Step | Where it runs | What it sees |
|---|---|---|
| Parse SMS, statement text or PDF (incl. password-protected) | Browser: deterministic parser + `pdf.js` | Raw data, in this tab only |
| Compute 14 candidate facts and the masked account holder | Browser: plain TypeScript | Parsed transactions and the statement header |
| Choose the minimum facts for this requester | Nano on-device, or cloud assist | **Fact names and meanings only**, plus the scrubbed request |
| Verify figures, balance chain, identifier leaks | Browser: deterministic verifier | Parsed transactions |
| Draft proof, user ticks facts, Proof ID recomputed live | Browser: WebCrypto SHA-256 | The proof object |
| Seal: register the hash | Firestore (hash, requester type, claim count, date) | No figures, no names |
| Share: QR code / link / WhatsApp / Web Share / PDF / file | Proof travels in the URL fragment `#v=…` (never sent to a server) | Compact, lossless proof (≈600 chars, QR level L at whole pixels per module so a phone reads it off a laptop screen) |
| Cover note (English / Kiswahili) | English: Nano or cloud assist writes the words around placeholders. Kiswahili: wording written by people. The device fills in the figures | Placeholder tokens only (English); nothing (Kiswahili) |

**Recipient check.** Opening a `#v=` link (or scanning the QR) shows a full-screen card: the browser decodes the compact proof, recomputes its SHA-256 and compares it with the Proof ID inside the link (works offline), then checks the hash-only registry. A changed figure shows **Not valid**. A match shows **Unchanged since issued**, with one plain line on the limit: it confirms the card was not edited after TunzaSiri issued it, and it is not a Safaricom certificate.

**Resilience.** Cloud AI calls must start answering within 8 s; on-device Gemini Nano gets 30 s for its first words (45 s while the model loads), because integrated-GPU laptops need it. Every streamed chunk resets a 5 s stall timer, so a working stream is never cut short (absolute ceiling 90 s on-device, 20 s cloud), and a timed-out call is aborted so none of its text can reach the screen. Calls clone one warm Nano session instead of starting a new one each time, and `?diag` shows per-call timings. HTTP 429, App Check failures and blocked networks fall back silently to rules or the template. The app learns in the background (5 s cap) whether the cloud is reachable, so Build never waits on a blocked network. Registry writes never block Build or Seal (5 s cap; the status line then reads "Registry offline (local hash verified)"). The app is an installable **PWA** that loads and builds proofs fully offline (self-hosted fonts; the PDF reader and its worker are cached lazily on first PDF open). On Android, the installed app appears in the **share sheet**, so a statement PDF can be shared straight from Files or WhatsApp.

## Why the AI cannot inflate figures or leak identities
- **Code computes every number** (`src/lib/proof.ts`); each claim traces back to transaction codes.
- **AI only chooses which facts** (`src/lib/ai.ts`: `pickClaims` + `minimizeSelection`); sentences come from deterministic wording, and any model-written reason containing a figure is dropped.
- **Placeholders for the cover note** (`fillCover`); a note with invented figures or missing tokens is replaced by the verified template.
- **Balance-chain check:** `previous ± amount − fee = new balance`; an edited amount marks the card **Integrity warning** and affected facts **Unconfirmed**. Rows are ordered by date, time, seconds and balance continuity, and newest-first statements are normalised, so honest statements never show false breaks.
- **SHA-256 Proof ID** over canonical JSON; the compact QR/link codec (native `CompressionStream('deflate-raw')`, no library, 4 KB decode cap) is lossless, so the recipient recomputes the exact hash.
- **Fast first screen.** The Firebase SDK is its own chunk, loaded on first use (Offline Rules never loads it), and pdf.js loads only when a PDF is opened, so the first download is about 65 kB of gzipped JavaScript. Lighthouse mobile on the live site: Performance 94 to 98, Accessibility 100, Best Practices 100. Motion is CSS only (transform and opacity) and switches off under reduced motion; the border beam and number ticker follow Magic UI's look, with no code copied.

## Firebase products used
- **Firebase AI Logic** (`firebase/ai`): hybrid inference modes, `initializeDeviceModel` with progress, JSON `responseConstraint` (Nano) and `responseSchema` (cloud), streaming, `inferenceSource` reporting.
- **App Check** with reCAPTCHA Enterprise. Debug tokens never ship in production builds.
- **Remote Config:** `cloud_model`, `prompt_version`, `mode_default` (the older `allow_cloud_default` still works as a fallback).
- **Anonymous Auth + Cloud Firestore:** hash-only registry; rules allow `get` by 64-hex hash, deny `list`, create-only with a strict field whitelist and date format.
- **Firebase Hosting** with cache and privacy headers.

## Local development and tests
```bash
npm install
npm run dev     # Chrome with Gemini Nano enabled for the on-device path
npm test        # 278 Vitest tests: plain-English labels (no raw keys), account-holder masking, QR level, quiet zone and 1x decode, parsers (incl. synthetic Safaricom-layout PDFs and a heavy-services user), every service pattern, ordering, claims, zero-figure payloads, placeholders, routing, codec, tamper
npm run build   # type check + production bundle + service worker
```
Demo URL parameters (synthetic data): `/?demo`, `/?demo=lender&statement`, `/?demo=employer`, `/?demo&tamper`, `/?demo&seal`, `/?demo&note`, `/?nonano` (behave as a device without Nano), `/?mode=rules|device|auto`.

Deploy: `npm run build && firebase deploy --only hosting,firestore:rules`

## Project structure
- `src/lib/services.ts`: the M-Pesa / Safaricom service coverage table: 71 statement Details patterns and 12 dedicated SMS formats (Send Money, Pochi, Till, Pay Bill refined by payee: utilities, school, health, NHIF/SHA/NSSF/KRA, betting, banks, SACCOs, lenders; agent and ATM; airtime and bundles; Fuliza draw/repay/fees; M-Shwari, Lock Savings and loans; KCB M-Pesa; Hustler Fund; Ziidi and money market funds; M-Pesa Global and remitters; bank and B2C payments by payer: salary, promotion, betting winnings, lender disbursements; reversals; Bonga; Lipa Mdogo Mdogo; Okoa Jahazi; all charges), each mapped to a category with safe defaults (loan draws and betting winnings are never income), every pattern with an invented example under test
- `src/lib/parse.ts`: SMS and statement parsers (direction from the Paid In / Withdrawn column; categories from services.ts), chronological ordering with balance-continuity tie-break; salary paid through a bank's bulk-pay service counts as income; a reversal printed off the running balance is repaired only when the rows on both sides prove it (counted in `?diag`)
- `src/lib/statement.ts`: Safaricom full-statement layout reader (rebuilds columns from PDF text positions; drops headers, summary and footers)
- `src/lib/kinds.ts`: plumbing for Fuliza, Pochi la Biashara, M-Shwari and KCB M-Pesa rows (placeholders until real row labels are confirmed; no guessed formats)
- `src/lib/pdf.ts`: client-side PDF reading with password support; picks the layout or plain reading, whichever balances chain
- `scripts/make-statement-fixture.py`: builds the synthetic multi-page Safaricom-layout test statements in `test/fixtures/`
- `src/lib/holder.ts`: the account holder from the statement header (PDF positions or pasted text), masked on the device (`A**** W******`, `07*****512` from any 07/01, 254 or +254 format); only masked values reach a proof
- `src/lib/proof.ts`: requester presets (adjusted to how rent is paid), 18 claims (15 from the statement — 14 financial/period facts plus the masked account holder — and 3 declared by the user), kept-private counters; income is grouped by pay month (money that lands on the 25th or later counts for the next month, so a stipend paid on 28 Feb is March's); "at least" figures round down; average income counts only recurring sources (a payer who paid in at least 6 of every 10 full months with steady amounts; money from a person counts net of what went back to them); one-off business payments and other money from people are shown as a separate "Other money in" fact and count only when opted in; an optional declared monthly income is shown beside the computed figure, marked consistent (within 15%) or different, and never replaces it
- `src/lib/verify.ts`: figure and leak checks, balance chain, canonical SHA-256, compact QR/link codec
- `src/lib/ai.ts`: hybrid routing, zero-figure payloads, placeholder cover notes, timeouts
- `src/lib/firebase.ts`: App Check, Remote Config, Auth, Firestore registry with timeouts
- `src/main.ts`, `src/ui/*`, `src/style.css`: interface, QR, icons, print stylesheet
- `sw.template.js`, `vite.config.ts`, `public/manifest.webmanifest`: PWA, offline shell, share target

## Limits, stated plainly
- Every proof seals the account holder printed on the statement header, masked on the device (initials, phone `07*****512`); the recipient matches it against the sender's ID and phone. Safaricom statements are not digitally signed for third parties, so a statement forged from scratch can't be detected; edits to a real one show up as balance-chain breaks.
- Gemini Nano in the browser needs desktop Chrome with enough disk and memory; phones use cloud assist or rules.
- Cloud assist uses the Gemini Developer API free tier, where Google may review prompts. This is why prompts carry no personal data. Cloud assist is intended for users 18+ outside the EEA, UK and Switzerland.
- The share target works on Android Chrome/Edge/Samsung Internet with the app installed; iOS users open the PDF from the page.

## Trademark notice
M-PESA is a trademark of Safaricom PLC. TunzaSiri is an independent open-source project, not affiliated with, endorsed by or sponsored by Safaricom PLC. All demo data is synthetic.

Licensed under Apache-2.0.
