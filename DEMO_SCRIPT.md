# TunzaSiri demo video script (target 2:45, hard limit 3:00, English)

**Setup before recording (Chrome desktop):**
- Confirm Gemini Nano is ready (`chrome://on-device-internals` -> Broker State -> Models shows `nano_v3...` downloaded). If needed, open `https://tunzasiri.web.app`, load **Demo statement**, click **Build my proof privately**, and wait until the header badge reads **Gemini Nano ready**.
- Browser window at 1280x800 (or 1920x1080 at 100% zoom), bookmarks bar hidden.
- Pre-open **Tab A** `https://tunzasiri.web.app/` and **Tab B** `https://tunzasiri.web.app/?nonano`.
- Use only synthetic demo data.

| Time | Screen | Voice-over |
|---|---|---|
| 0:00 to 0:15 | Tab A, landing masthead and data boundary panel | "In Kenya, renting a room or applying for a loan usually means forwarding six months of your full M-Pesa statement: everyone you pay, your clinic visits, church giving, and family transfers. The landlord needs three facts. This is TunzaSiri: share the proof, not your whole statement." |
| 0:15 to 0:30 | Click **Landlord / agent**, type rent `18000`, click **Demo statement** | "I pick who is asking, enter the proposed rent, and load my statement. All demo data here is synthetic, and real statement PDFs parse right inside this browser tab without uploading anything." |
| 0:30 to 0:55 | Click **Build my proof privately**. Show **Gemini Nano ready**, **Balance chain intact**, and **Chosen by On-device · Gemini Nano** | "Plain TypeScript parses 54 transactions and computes every summary figure. Through Firebase AI Logic, Gemini Nano runs right on this laptop to pick only the five facts a landlord needs, instead of dumping everything in my history. No AI model ever sees a raw transaction." |
| 0:55 to 1:18 | Proof card certificate and Verification log table | "Every sentence Nano writes is re-checked by deterministic code against the ledger. Green Verified badges confirm every number matches and no names or phone numbers leaked. An AI model cannot inflate my income." |
| 1:18 to 1:30 | **Kept on this device** counters | "Meanwhile, Kept on this device shows what never touched the card: 18 counterparties, 9 personal transfers, health visits, church giving, and betting rows." |
| 1:30 to 1:48 | Click **Try to fake it**, then **Build my proof privately** | "What if someone edits an SMS to look wealthier? Because every M-Pesa confirmation carries the updated balance, the chain breaks immediately and stamps the card with an Integrity Warning." |
| 1:48 to 2:15 | Switch to **Tab B** (`?nonano`). Pick Landlord, rent `18000`, **Demo statement**, tick **Allow the cloud fallback**, click **Build my proof privately**. Open **Privacy ledger -> Exactly what was last sent to the cloud** | "Now imagine a phone without Gemini Nano support. With explicit permission, Firebase AI Logic falls back to Gemini in the cloud. Opening the Privacy ledger shows the exact JSON payload and byte count: computed facts only, never raw transactions, names, or phone numbers." |
| 2:15 to 2:30 | Select **Kiswahili**, click **Draft cover note** | "TunzaSiri also drafts a polite Kiswahili cover note using only the finished proof card, and verifies every figure in the note against the card." |
| 2:30 to 2:45 | Click **Copy JSON**, paste into **For recipients: Check a TunzaSiri proof** (or **Load proof file (.json)**) -> Authentic. Edit one number -> Not valid | "A landlord pastes the JSON or drops the file into Check a TunzaSiri proof. The browser recomputes the SHA-256 hash and checks the Firestore issue registry. Edit even one digit and verification fails." |
| 2:45 to 2:55 | Scroll to masthead on Tab A | "On-device first, an opt-in cloud boundary that sees only aggregates, and deterministic verification on top. TunzaSiri: keep your secrets, share the proof." |
