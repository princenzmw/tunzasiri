# TunzaSiri demo video script (target 2:45, hard limit 3:00)

Record on Prince's laptop in Chrome with Gemini Nano available (`chrome://on-device-internals` → model ready). Screen at 1280×800, browser zoom 100%. Use the synthetic demo data only. Speak calmly; captions on.

| Time | Screen | Voice-over |
|---|---|---|
| 0:00–0:15 | Landing page (hero) | "In Kenya, renting a room or getting a loan usually means sending six months of your M-Pesa statement. That's everyone you pay, your clinic, your church, your family. The landlord needs three facts. This is TunzaSiri: share the proof, not your whole statement." |
| 0:15–0:30 | Click **Landlord / agent**, type rent `18000`, click **Demo statement** | "I pick who's asking, a landlord, and the rent they want. I load my statement. This is synthetic data, and it never leaves this browser tab. A real statement PDF works too, password included." |
| 0:30–0:55 | Click **Build my proof privately**; point at the status pill "Gemini Nano ready" and the "balance chain intact" badge | "Code parses 54 transactions and checks the balance chain. Then Gemini Nano, running on this laptop through Firebase AI Logic in ONLY_ON_DEVICE mode, decides what a landlord actually needs." |
| 0:55–1:20 | Proof card + Verification log | "Here's the proof: period, average income, steady months, rent paid, rent-to-income. Every sentence Nano wrote was re-checked by plain code against the raw transactions. Green means every figure matched. If the model gets a number wrong, it's corrected and flagged. The AI can't inflate my income." |
| 1:20–1:35 | "Kept on this device" panel | "And this is what I did *not* share: 18 names, 9 personal transfers, 3 health payments, 3 church payments, 3 bets." |
| 1:35–1:55 | Click **Try to fake it**, then **Build** again | "What if someone edits an SMS to look richer? October's salary becomes 82,500. Every M-Pesa message carries the new balance, so the chain breaks, and the card says so." Then click **Demo statement** and **Build** again to restore it. |
| 1:55–2:20 | Cover note: choose **Kiswahili**, tick **Allow cloud fallback**, click **Draft cover note**; open **Privacy ledger → Exactly what was last sent** | "Now a polite cover note in Kiswahili. Nano drafts it on-device. On a phone that can't run Nano, I can allow the cloud, and the ledger shows exactly what it received: only the facts already on my card. No names, no transactions." |
| 2:20–2:40 | **Save as PDF**, then **Proof file**; paste it into **Check a TunzaSiri proof** → ✔ Authentic; edit one number → ✖ Not valid | "I save the card as a PDF with its proof ID. The landlord can check it: the hash is recomputed in their browser. Change one number and it fails." |
| 2:40–2:50 | Back to the top; status pills | "Gemini Nano for anything that touches your statement, the cloud only for redacted text, and rules when there's no AI. TunzaSiri: keep your secrets, share the proof." |

**If Nano isn't available on the recording machine:** say so on screen ("this laptop can't run Gemini Nano, so you'll see the labelled fallbacks"), tick the cloud option for the cover note, and keep everything else the same. Never fake an "on-device" label.

**Shots to have ready:** `?demo` (landlord), `?demo=lender&statement`, `?demo&tamper`.
