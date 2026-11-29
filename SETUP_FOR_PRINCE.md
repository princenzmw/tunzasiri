# TunzaSiri: what only you need to do

Deadlines (EAT): **code freeze Mon Nov 30, 12:00** · target Devpost submission **Mon Nov 30, 18:00** · hard cutoff **Tue Dec 1, 01:00** (Mon Nov 30, 2:00 PM PST).

## Your list (from your plan, section 8)
1. **Real-statement dry run (20 to 30 min, offline):** load your own M-Pesa PDF at `https://tunzasiri.web.app` with **Offline Rules** selected. Tell me: parsed row count vs the PDF's, any missed rows, and the redacted wording of any Fuliza / Pochi la Biashara / M-Shwari / KCB M-Pesa rows (never paste real names, phones or codes). Until then those rows use clearly-labelled placeholders, not guessed patterns.
2. **Device verification (45 min):** on your Nano Chrome laptop (T1) and your Android phone (T3): build a proof, scan the QR from another screen, and send a `#v=` link to yourself on WhatsApp (the fragment must survive).
3. **Firebase Console and AI Studio (15 min):** check the Gemini free-tier quota in AI Studio. Optionally set Firestore **App Check → Enforced** after the live tests pass, then re-open `https://tunzasiri.web.app/?demo&seal` to confirm it still registers (1-click rollback if ad blockers cause trouble). I did not touch any console setting, and no debug token is in the build.
4. **Record the video and submit on Devpost** before Mon Nov 30, 18:00 EAT. Follow `DEMO_SCRIPT.md` (the old narration audio no longer matches; see the warning at its top). `DEVPOST.md` is final (Inspiration, Nano line and disclosure updated Nov 29); confirm the SokoMind bullet matches your SokoMind Devpost page.

## Timeline
| Window | Task | Owner |
|---|---|---|
| Sat Nov 28 night | Items 1, 2, 3, 4, 5a, 6, 7a built, tested, deployed | Done |
| Sun Nov 29 | Your device tests; send me any bug; docs/screenshots refresh; optional App Check Enforce | You + me |
| Mon Nov 30, 12:00 | **Code freeze** (bug fixes only) | Both |
| Mon Nov 30, 12:00 to 15:00 | Record the 3:00 demo video, upload Public to YouTube | You |
| Mon Nov 30, 15:00 to 18:00 | Final read of `DEVPOST.md`, submit TunzaSiri as your second #BuildHybridAI entry | You |
| Mon 18:00 to Tue 01:00 | Buffer | |

## Known risks (and the mitigation already in the build)
- **Gemini free-tier privacy / EEA-UK-CH:** the cloud only ever receives fact names and placeholders; Offline Rules and on-device paths are complete products.
- **429 quota during judging:** silent fallback to rules.
- **Firestore App Check Enforce + ad blockers:** registry is non-blocking; the status line reads "Registry offline (local hash verified)".
- **Real statement differs from the synthetic one:** item 1 above; no guessed parsers.
- **Stale service worker after a late deploy:** network-first HTML, `sw.js` is `no-cache`.
