# TunzaSiri demo video script (target 2:50, hard limit 3:00, English)

**Setup before recording (on Prince's laptop, Chrome):**
- Gemini Nano must be downloaded. In `chrome://on-device-internals`, check **Broker State → Models**: `nano_v3…` should show a non-zero folder size. If it doesn't, open https://tunzasiri.web.app, click **Demo statement**, then **Build my proof privately** once, and wait for the "downloading Gemini Nano …%" line to finish (about 4 GB).
- Use one window at 1280×800, browser zoom 100%, bookmarks bar hidden. Close other tabs and notifications.
- Pre-open two tabs: **Tab A** `https://tunzasiri.web.app/` and **Tab B** `https://tunzasiri.web.app/?nonano`.
- Use only the synthetic demo data. Never use a real statement.

| Time | Screen | Voice-over |
|---|---|---|
| 0:00–0:15 | Tab A, landing (hero) | "In Kenya, renting a room or getting a loan usually means sending six months of your M-Pesa statement: everyone you pay, your clinic, your church, your family. The landlord needs three facts. This is TunzaSiri: share the proof, not your whole statement." |
| 0:15–0:30 | Click **Landlord / agent**, type rent `18000`, click **Demo statement** | "I pick who's asking and the rent they want, and load my statement. It's synthetic here, and it never leaves this tab. Real statement PDFs work too, password included." |
| 0:30–0:55 | Click **Build my proof privately**. Point at the pill **Gemini Nano ready**, the **balance chain intact** badge, and "Chosen by: 🔒 On-device · Gemini Nano" | "Plain code parses 54 transactions and computes every number. Gemini Nano, running on this laptop through Firebase AI Logic, decides which facts a landlord actually needs and writes them up. No AI ever sees a raw transaction." |
| 0:55–1:20 | Proof card and Verification log | "Every sentence Nano wrote is re-checked against the transactions. Green means every figure matched; a wrong number would be corrected and flagged. The AI can't inflate my income." |
| 1:20–1:30 | **Kept on this device** panel | "And here's what I didn't share: 18 names, 9 personal transfers, health, church and betting payments." |
| 1:30–1:50 | Click **Try to fake it**, then **Build** | "What if someone edits an SMS to look richer? Every M-Pesa message carries the new balance, so the chain breaks and the card says *integrity warning*." |
| 1:50–2:15 | Switch to **Tab B** (`?nonano`). Pick Landlord, rent `18000`, **Demo statement**, tick **Allow the cloud fallback**, **Build**. Open **Privacy ledger → Exactly what was last sent** | "Now a phone that can't run Gemini Nano; I'm simulating one. With my permission, Firebase AI Logic falls back to Gemini in the cloud. The ledger shows exactly what it received: computed facts only, no transactions, no names. And code still verifies every figure." |
| 2:15–2:30 | Choose **Kiswahili**, click **Draft cover note** | "It drafts a polite cover note, here in Kiswahili. Even the note's numbers are checked against the proof." |
| 2:30–2:45 | **Proof file (.json)**, paste it into **Check a TunzaSiri proof** → ✔ Authentic. Change one number → ✖ Not valid | "The landlord can verify the proof: the hash is recomputed in their browser and checked in Firestore. Change one number and it fails." |
| 2:45–2:55 | Back to the top of Tab A | "On-device first, an opt-in cloud that only sees aggregates, and code that checks the AI. TunzaSiri: keep your secrets, share the proof." |

**If Nano won't run on the laptop:** skip 0:30–0:55's on-device claim. Use Tab B for the whole video, say plainly on screen "this laptop can't run Gemini Nano, so you'll see the cloud fallback", and never fake an on-device label.

**Export:** 1080p MP4, under 3:00, English voice-over (or English subtitles). No music with lyrics, and no third-party logos (the Safaricom/M-PESA logo must not appear).
