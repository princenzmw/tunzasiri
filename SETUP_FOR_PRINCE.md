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

## 5. Gemini Nano on your laptop (for the demo recording)
The bot's computer can't run Gemini Nano: it has no GPU, and its Chrome reports "the enterprise policy disables the feature". So the on-device part must be recorded on your EliteBook.
1. Open `chrome://on-device-internals` → **Model Status** (or **Tools**) and check that the foundational model says **Ready** / available.
2. If it says *not ready / downloadable*:
   - Open the app and click **Build my proof privately** once; that triggers the download.
   - You need about 22 GB free disk, plus 16 GB RAM and 4+ cores, or a GPU with more than 4 GB VRAM.
3. If it mentions a **policy**, your Chrome is managed (common on work EliteBooks). Check `chrome://policy` for `GenAILocalFoundationalModelSettings`. If it's set to block, use a personal Chrome profile or another machine. Otherwise the demo uses the labelled cloud fallback, and the video says so honestly.

## 6. Things only you can do (the bot will ask for an OK before each)
- **Publish the repo:** OK the bot to push a public repo `princenzmw/tunzasiri`, Apache-2.0, from the local branch `tunzasiri`.
- **Deploy:** OK the bot to deploy to Firebase Hosting (one Google sign-in for `firebase-tools`).
- **Record and upload the demo** from `DEMO_SCRIPT.md` to YouTube as **Public**, 3 minutes or less, in English.
- **Register on Devpost** at https://firebasehybridaihackathon.devpost.com/ and **submit**:
  - Paste the text from `DEVPOST.md` (check the ✏️ personal line first).
  - Add the repo URL, the hosted URL and the YouTube link.
  - Choose platform **Web (Chrome)**.
- **Trademark hygiene (already done in code):** no M-PESA in the name, logo or colours, and the "not affiliated with Safaricom PLC" disclaimer is in the README, the app footer and on every proof card. Keep it that way in the video thumbnail and the Devpost gallery images.
