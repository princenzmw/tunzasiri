# Devpost submission: TunzaSiri

**Project name:** TunzaSiri
**Tagline:** Share a verified M-Pesa proof, not your whole statement, on any device, with zero figures sent to the cloud
**Platform:** Web (any modern browser; Gemini Nano on desktop Chrome; installable PWA)
**Built with:** `firebase-ai-logic`, `gemini-nano`, `gemini-3.5-flash-lite`, `firebase-app-check`, `recaptcha-enterprise`, `firebase-remote-config`, `firebase-authentication`, `cloud-firestore`, `firebase-hosting`, `typescript`, `vite`, `vitest`, `pdf.js`, `pwa`

## Inspiration
In Kenya, almost every routine financial application starts with the same demand: *"Send me your last six months of M-Pesa statements."* Landlords ask for it before signing a lease. Digital lenders and SACCOs ask before approving credit. Employers sometimes ask before extending an offer.

That statement is one of the most revealing personal records a person carries. It exposes the names and phone numbers of everyone you send money to, your clinic and pharmacy visits, religious giving, betting activity, and family support. A landlord only needs to know three things: whether your income covers rent, whether it is steady, and whether you already pay rent on time. Instead of three facts, the tenant hands over six months of private life.

As a student renting in Nairobi, I've seen landlords and lenders ask for six months of full M-Pesa statements just to prove I can pay. That hands over every person I've ever sent money to. TunzaSiri lets anyone share only the verified facts that were asked for, instead of the whole statement.

Kenya's Data Protection Act (2019) states that personal data collection should stay limited to what is necessary. TunzaSiri ("keep the secret" in Swahili) lets a person share only those facts from a laptop or phone, and the recipient checks them with one scan.

## What it does
1. **Who is asking:** Landlord / agent, Lender / SACCO, Employer / HR, or someone else (with what they asked for), plus the proposed rent or loan amount.
2. **Evidence stays in the browser:** drop the statement PDF (password-protected PDFs open locally), paste statement text or SMS, or, on Android with the app installed, share the PDF straight from Files or WhatsApp.
3. **AI picks the minimum; code computes every number:** 14 facts are computed deterministically (income, other money in, steady months, regular sender, rent to a recipient the user ticked, rent-to-income, balances, repayments, savings, surplus), plus 3 the user declares (income source, monthly income, rent paid by a third party), always badged "Declared by me". AI chooses which ones this requester needs and why. Sentences are deterministic wording, verified against the transactions.
4. **Bound to the account holder:** every proof seals an always-included **Account holder** fact: the name and mobile number printed in the statement header, masked on the device (`A**** W******, phone 07*****512`). Only the masked form is hashed, shared or shown; the full name and number never leave the tab, and the AI never sees them. The recipient view says: "Check this matches the ID and phone number of the person who sent it." SMS have no header, so the proof says so ("not in source (SMS)").
5. **You stay in control:** a draft card with tick boxes; every tick recomputes the Proof ID live. Facts a requester doesn't usually need come with a gentle warning.
6. **Seal and share in one scan:** sealing registers only the hash. A QR code and link carry a compact, lossless copy of the proof in the URL fragment (`#v=…`, never sent to any server). Share by WhatsApp, the native share sheet, copy link, PDF, or proof file.
7. **Recipient check:** scanning opens a full-screen card that recomputes the SHA-256 offline: **Unchanged since issued**, or **Not valid** if any figure was edited, plus the registry date and an honest line on what this does and doesn't prove.
8. **Cover note (English / Kiswahili):** AI writes only the polite words around three placeholders, `{PERIOD}`, `{CLAIMS_BULLETS}` and `{PROOF_ID}`. The device fills in the verified facts, in natural Kiswahili (`displaySw`, written by hand for every fact, never by a model) or English. If the model drops a placeholder or writes a number, the deterministic template is used instead.
9. **Privacy ledger:** every AI call with where it ran (on-device, cloud, rules), latency, bytes sent and the exact payload, and a live "0 figures sent to cloud" check.

## How it uses Firebase AI Logic hybrid inference
We designed for the people whose machines can't run Gemini Nano, and for everyone on a phone. Nano in the browser needs desktop Chrome with lots of disk and memory. So TunzaSiri has three paths and one privacy rule: **the cloud never receives a figure.**

```ts
const ai = getAI(app, { backend: new GoogleAIBackend() });
// Auto: Nano if it's already on the device, otherwise cloud assist right away (no surprise multi-GB download).
const mode = nano === 'available' ? InferenceMode.PREFER_ON_DEVICE : InferenceMode.ONLY_IN_CLOUD;
const picker = getGenerativeModel(ai, {
  mode,
  onDeviceParams: { promptOptions: { responseConstraint: pickSchema } },
  inCloudParams: { model: remoteConfig.cloud_model, generationConfig: { responseMimeType: 'application/json', responseSchema } },
});
// The prompt carries fact NAMES only: { id: 'avg_income', label: 'Average monthly income', describe: '…' }
const res = await withTimeout(picker.generateContent(pickPrompt(pickPayload(input))), 8000);
ledger.push({ source: res.response.inferenceSource, ms, bytes, payload });
// Explicit, user-started Nano download with progress (never blocks the proof):
await downloadModel.initializeDeviceModel((p) => progressBar(p));
```
- **Identical prompts for Nano and the cloud**, both figure-free, so a `PREFER_ON_DEVICE` fallback can never leak data.
- **Cover note with placeholders:** the cloud receives `{ requester, language, placeholders: ['{PERIOD}', '{CLAIMS_BULLETS}', '{PROOF_ID}'] }` and nothing else. The device substitutes the verified facts after the reply and rejects any note with a dropped placeholder or invented figure.
- **Honest source reporting:** the ledger shows `inferenceSource`; if the SDK doesn't report it, we label the call as cloud rather than over-claim on-device privacy.
- **Fails safe:** an 8 s first-words limit for the cloud (30 s on-device), a 5 s stream-stall timer reset by every chunk, aborted calls that can never leak late text onto the screen, HTTP 429 and App Check failures degrade silently to the rules engine, a 5 s non-blocking registry (a blocked Firebase never freezes Build or Seal), and **Offline Rules mode makes zero outbound network requests** (fonts are self-hosted; Firebase is never even loaded).

## How we built it
- **No-framework TypeScript + Vite**, installable PWA with an offline app shell and self-hosted fonts, so it is fast on mobile data and works with no connection. No compression library is shipped: the QR/link codec uses the browser's native `CompressionStream('deflate-raw')`.
- `parse.ts`: SMS and statement parsers; keeps statement seconds, normalises newest-first statements and orders same-minute rows by balance continuity.
- `proof.ts`: 18 claims (15 read from the statement, 3 declared by the user) with transaction lineage and kept-private counters.
- `verify.ts`: figure and leak checks, balance chain, canonical SHA-256 Proof ID, and a lossless compact codec (native deflate-raw + base64url, ≈600 chars, 4 KB decode cap) for QR codes and links.
- `ai.ts`: hybrid routing, zero-figure payloads, placeholder cover notes, timeouts, minimisation guard.
- **Firebase:** AI Logic, App Check (reCAPTCHA Enterprise), Remote Config (`cloud_model`, `prompt_version`, `mode_default`), Anonymous Auth + Firestore hash-only registry, Hosting.
- **278 unit tests** plus a scripted browser hand-test (real clicks, typing and PDF upload on desktop and a 390×844 phone viewport) covering all three modes, network-level zero-figure checks, QR decoding, tamper detection, timeouts and offline use.

## How it is different
- **Spending trackers** answer *"where did my money go?"* for the account owner. TunzaSiri solves **outbound data minimization**: answering *"what is the minimum I must prove to an outside party, and how can they verify it independently?"*
- **Manual PDF black-out editors** require users to redact line by line and cannot condense 54 transactions into verified multi-month statements, detect an edited SMS balance chain, or give the recipient a QR code that proves the summary was not altered.

## How TunzaSiri is different from my other entry, SokoMind
I entered two projects in this hackathon, and they solve different problems for different people.
- **SokoMind** is for the shopkeeper: counter bookkeeping and wholesale receipt OCR, helping a merchant run the business.
- **TunzaSiri** is for the *customer, tenant or job applicant*: it minimizes what they send **outward** to a landlord, lender or employer, and gives the recipient a QR code to verify it offline. Nothing in it keeps books or reads receipts.

## Honest limits
- **The recipient card says "Unchanged since issued".** It confirms the card was not edited after TunzaSiri issued it. It does not mean Safaricom certified the statement.
- **Whose statement is it?** The proof binds to the masked account holder printed on the statement header (name initials and the last 3 digits of the phone number). Safaricom statements are not digitally signed for third parties, so TunzaSiri cannot detect a statement forged from scratch. It ties the proof to the holder printed on the statement, and the recipient matches that against the sender's ID and phone, the same check a landlord already does in person. An edited statement still shows up as balance-chain breaks. The registry is a convenience (issue date); the offline hash check stands on its own.
- **Gemini Nano in the browser** runs on desktop Chrome only, with plenty of free disk and memory. Everyone else uses zero-figure cloud assist or Offline Rules, which is why Layer 0 is a complete product.
- **Free-tier cloud assist.** Google's Gemini API free tier lets people at Google read prompts, so prompts hold fact names only. It is for users 18+ outside the EEA, UK and Switzerland; those users (and anyone offline) use on-device or Offline Rules and lose nothing.
- **Rent is user-confirmed, never guessed.** TunzaSiri does not infer rent from payee names. The user ticks the recipient they pay (the proof says "the same recipient (chosen by me)"), declares that a sponsor, parent or employer pays it (shown as "Declared by me", never as verified), or marks themselves a first-time renter, which shifts the landlord facts to affordability.
- **Real statements.** The PDF reader rebuilds Safaricom's table from text positions (Receipt No, Completion Time, Details, Status, Paid In, Withdrawn, Balance), drops page headers, the page-1 summary and footers, skips Failed and Reversed rows, and takes direction from the column, never from the wording. Average income counts only recurring sources: a payer who paid in at least 6 of every 10 full months with steady amounts. One-off business payments and money from people (net of what was sent back to people) are shown apart as "Other money in" and count only if the user ticks them, so pass-through money can't inflate income. Users can also declare their monthly income; the proof shows it as "Declared by me" beside the computed figure with a consistent/differs marker, never in its place. A coverage table maps 71 statement patterns and 12 SMS formats across M-Pesa and Safaricom services (Fuliza, M-Shwari, KCB M-Pesa, Hustler Fund, Ziidi, M-Pesa Global, Pay Bill by payee, betting, bank and B2C payments, Bonga, Lipa Mdogo Mdogo, Okoa Jahazi, charges, reversals); loan draws, betting winnings, savings withdrawals, own-account moves and reversals never count as income. The surplus uses all real money in and out. It is tested on synthetic multi-page statements that copy the public layout (Fuliza draws and repayments, M-Shwari, Pochi, charges, reversals, same-second rows) with 0 balance-chain breaks. The author also tests it privately on his own real statements; only counts (rows read, rows skipped, chain breaks) leave that test, via the `?diag` Statement check. Rows the reader cannot lay out are reported as "could not fully read", not guessed and not called tampering.

## Challenges we ran into
- **Phones and low-end laptops can't run Nano in the browser.** Rather than make them wait for a model they can't use, or send their data to the cloud, we redesigned the prompts so the cloud only ever sees fact names. The figures are filled in on the device.
- **A cold Gemini Nano is slow on its first call** (the model has to load into memory, about 10 s or more). On an integrated-GPU laptop every call also needs several seconds before its first words. TunzaSiri warms one Nano session at page load and clones it for each call, allows 45 s for the first words on a cold start and 30 s once warm, never cuts off a stream that is still writing, and falls back to the built-in rules otherwise. Small-model English notes are checked for perspective, placeholders and tone, and replaced by a vetted template if they fail. Kiswahili cover notes use hand-written wording because on-device AI Kiswahili was not reliable enough in our test.
- **A first on-device request silently starts a multi-GB download.** Auto mode therefore uses Nano only when it is already available, and the download is an explicit button with progress.
- **Small on-device models over-select.** A deterministic `minimizeSelection` guard keeps the selection to what the requester needs.
- **False integrity warnings.** Statement rows sharing the same minute, or listed newest-first, could break the balance chain on honest statements; ordering now uses seconds and balance continuity.
- **Saying only what is true.** The recipient card says "Unchanged since issued", never "Authentic", and adds one plain line explaining that this is not a Safaricom certificate.

## Accomplishments we are proud of
- One privacy rule that holds on every device: zero figures leave the phone or laptop, verified in tests and in the browser's network log.
- A landlord can verify a proof by scanning a QR code: no account, no app, works offline.
- Verified live on Chrome 158.0.8127.88 (Windows 11, AMD Radeon 780M): Gemini Nano picked the facts and wrote the English cover note fully on-device, about 9 s each, with 0 bytes sent to the cloud. Cloud assist is protected by App Check.

## What we learned
Hybrid AI isn't only about where the model runs; it's about what the model needs to see. Once the cloud only needs fact names, the privacy promise is the same on every path a device can take.

## What is next
- Android companion app using Gemini Nano via ML Kit GenAI and the Firebase AI Logic Android SDK.
- Direct importers for Kenyan commercial bank and SACCO PDF statements.
- Optional WebAuthn passkey signatures alongside the Firestore timestamp registry.

## Built during the submission period, and disclosure
- **Built during the Submission Period (Nov 26 to Nov 30, 2026):** First commit is dated Nov 26, 2026.
- **AI assistance:** TunzaSiri was developed with assistance from AI coding tools. Product direction, privacy boundaries, scope decisions, live Nano verification, and final review were performed by the author. All demo statements and SMS fixtures are synthetic.
- **Open-source dependencies:** Firebase JS SDK, pdf.js (Apache-2.0), qrcode-generator, Inter and Fraunces fonts (OFL), Vite and Vitest (MIT).

## Testing instructions
1. Open `https://tunzasiri.web.app` (desktop or phone; no sign-in, no pop-up). The card beside the headline is a real sealed proof built from synthetic data; **See what they see** opens it as the recipient would.
2. Click **Try with demo data**. It picks **Landlord / agent**, fills a rent of 18,000, loads the synthetic statement and builds. (Or do it by hand: Landlord / agent, rent `18000`, **Demo statement**, **Build my proof**.)
   - Open **How it was checked** under the proof. With Gemini Nano ready (desktop Chrome), the privacy ledger shows **On-device**. Without it, it shows **Cloud · 0 figures**: **See exact payload** shows fact names only. In **AI settings** (the status pill at the top right, default **Auto Hybrid**), choose **Offline Rules** to see the rules path (zero network requests; check the Network tab).
   - To force the no-Nano path on any machine, open `https://tunzasiri.web.app/?nonano`.
3. Tick or untick a fact under "more facts you could add" and watch the Draft ID change. Click **Seal & share**.
4. Scan the QR code with a phone (or click **Copy link** and open it): the recipient card reads **Unchanged since issued**. Edit any character in the middle of the link: **Not valid**.
5. In step 2 click **Try to fake it**, then **Build my proof** again: the balance-chain check stamps an **Integrity warning**.
6. Click **Draft note** (English or Kiswahili) after sealing; **WhatsApp** then carries the note and the link.

## Try it
- Live app: https://tunzasiri.web.app (instant synthetic demo: https://tunzasiri.web.app/?demo=landlord&statement)
- Public repository: https://github.com/princenzmw/tunzasiri (Apache-2.0)

TunzaSiri: keep your secrets, share the proof.

*M-PESA is a trademark of Safaricom PLC. TunzaSiri is an independent open-source project and is not affiliated with, endorsed by, or sponsored by Safaricom PLC. All demo data is synthetic.*
