# TunzaSiri: the only steps that need Prince

Deadline: **#BuildHybridAI closes Mon Dec 1, 2026 at 01:00 EAT** (Nov 30, 2:00 PM Pacific). The bot has done the code, tests, docs, screenshots and demo script. It has pushed nothing and deployed nothing.

## Done by the bot (Nov 26)
- Firebase project `tunzasiri` on the free Spark plan, with no billing. It has AI Logic (Gemini Developer API), Anonymous Auth, Firestore (eur3) and Hosting.
- App Check uses reCAPTCHA Enterprise and is enforced for AI Logic. The debug token is kept out of git and out of the public build.
- The site is live at **https://tunzasiri.web.app**. Try the demo at https://tunzasiri.web.app/?demo
- Tested end to end on the live site:
  - the PDF statement loads
  - the proof is built
  - the proof ID is registered in Firestore
  - the recipient check shows Authentic, and an edited file shows Not valid
  - the cloud cover note works through Firebase AI Logic (`gemini-3.5-flash-lite`)

## 5. Your steps, in order (about 45 minutes total)

### A. Download Gemini Nano (10–30 min, mostly waiting)
1. In Chrome on your EliteBook, open https://tunzasiri.web.app
2. Click **Demo statement**, then **Build my proof privately**.
3. Wait for "downloading Gemini Nano …%" to finish. When it's done, the top-left pill says **Gemini Nano ready**.
4. Check it: `chrome://on-device-internals` → **Broker State → Models** → `nano_v3…` shows a size above 0 MiB.
5. If the pill never says ready, tell the bot what `chrome://on-device-internals` → **Event Logs** shows.

### B. Record the demo (about 15 min)
- Follow `DEMO_SCRIPT.md`. Use Tab A `https://tunzasiri.web.app/` and Tab B `https://tunzasiri.web.app/?nonano`.
- Recording tool options: the Windows Game Bar (Win+Alt+R) or OBS (free). Keep it under 3:00.

### C. Upload to YouTube (5 min)
- Upload the video and set visibility to **Public**.
- Title: `TunzaSiri: share the proof, not your whole statement (#BuildHybridAI)`
- Description:
  ```
  TunzaSiri turns an M-Pesa statement into a minimal, verified proof for a landlord, lender/SACCO or employer. Gemini Nano runs on-device via Firebase AI Logic to choose only the facts the requester needs; deterministic code verifies every figure; an opt-in cloud fallback only ever sees computed aggregates. Live: https://tunzasiri.web.app  Code: https://github.com/princenzmw/tunzasiri
  Not affiliated with Safaricom PLC. All demo data is synthetic.
  ```

### D. Devpost (10 min), before Mon Dec 1, 01:00 EAT
1. Go to https://firebasehybridaihackathon.devpost.com/ → **Join hackathon** (if you haven't) → **Enter a submission**.
2. **Project name:** `TunzaSiri`. **Tagline:** copy it from DEVPOST.md.
3. **About the project:** paste everything in DEVPOST.md from "## Inspiration" down. First fix the two ✏️ lines so they're true for you.
4. **Built with:** `firebase-ai-logic, gemini-nano, gemini, app-check, recaptcha-enterprise, remote-config, firebase-authentication, cloud-firestore, firebase-hosting, typescript, vite, vitest, pdf.js`
5. **Try it out links:** `https://tunzasiri.web.app` and `https://github.com/princenzmw/tunzasiri` (the bot publishes the repo once you OK it).
6. **Video demo link:** your YouTube URL.
7. **Platform:** Web (Chrome).
8. **Image gallery:** upload `docs/2-proof.png`, `docs/6-cover-note.png`, `docs/3-tamper.png`, `docs/4-mobile.png`, `docs/1-landing.png`.
9. Tick the rules box and click **Submit**. Saving a draft is fine too; you can edit until the deadline.

### Things the bot still needs you to OK
- **Publish the repo** `princenzmw/tunzasiri` (public, Apache-2.0 licence shown in About). This needs `gh auth login` on the bot's computer, or your approval to push.
- **Trademark hygiene:** no M-PESA or Safaricom logo in the video, thumbnail or gallery. The disclaimer is already in the app, README and every proof card.
