# TunzaSiri demo video script (target 2:55, hard limit 3:00, English, Public on YouTube)

> **Narration warning:** the pre-mastered `TunzaSiri_Demo_Voiceover.wav` and `TunzaSiri_Demo_Narration.srt` were cut to the *previous* script (Tab A/Tab B, "Gemini Nano ready"). This script has a different order (Offline Rules + empty Network tab, then Verification Log, then phone QR), so that audio will drift out of sync. Re-record the voice-over from the lines below, or re-time the captions.

**Setup before recording**
- Desktop Chrome with Gemini Nano ready (`chrome://on-device-internals` shows the model downloaded). 1280×800 or 1920×1080 at 100% zoom, bookmarks bar hidden.
- **Tab A:** `https://tunzasiri.web.app/` (Nano path). **Tab B:** `https://tunzasiri.web.app/?nonano` (the no-Nano path; same as a phone).
- DevTools open on a **separate window** or docked and cleared, on the **Network** tab, for the Offline Rules beat.
- Your phone, unlocked, camera ready for the QR scan (or a second browser window at phone size). Synthetic demo data only.
- Start from the first view with no mode stored (fresh profile), so the inline mode bar shows **Auto Hybrid**.

| Time | Screen | Story beat / voice-over |
|---|---|---|
| 0:00–0:15 | Masthead and the privacy-boundary diagram | "Renting a room in Kenya often means forwarding six months of M-Pesa history, everyone you pay, your clinic visits, your church giving, for just three facts. This is TunzaSiri: share the proof, not your whole statement." |
| 0:15–0:40 | Tab A: **Landlord / agent**, rent `18000`, **Demo statement**, **Build** | **Layer 1, on-device Nano.** "Gemini Nano on this laptop, through Firebase AI Logic, picks only the five facts a landlord needs. It finishes in under a second. The privacy ledger shows zero bytes sent to the cloud, and the latency." |
| 0:40–1:10 | Tab B (`?nonano`, or a phone): **Auto Hybrid** → **Build** → expand the **Privacy ledger** and **See exact payload**; then **Draft note** in Kiswahili after sealing | **Layer 2, zero-figure cloud.** "Most people don't have Nano. Here cloud assist helps, and this is everything it receives: fact names and descriptions, never 'KES 49,000'. The cover note comes back in Kiswahili with placeholders; my device fills in the verified figures." |
| 1:10–1:30 | Switch to **Offline Rules**; show the **empty Network tab**; Build | **Offline Rules.** "And with no AI at all, it builds instantly, with literally zero outbound network requests. Look at the Network tab." |
| 1:30–1:55 | Proof card, **Verification log**, **Kept on this device** counters; untick or tick a fact (the Proof ID changes) → **Seal** | **Deterministic verification and human control.** "Code computes and checks every figure. I choose what to share, and every tick changes the Proof ID. Sealing fixes it and makes the QR." |
| 1:55–2:10 | Click **Try to fake it** → **Build** | "If someone edits an M-Pesa amount to look richer, the running balance stops adding up, and the card stamps an integrity warning." |
| 2:10–2:40 | Phone scans the QR on the proof card → recipient card opens; then edit one character in the `#v=` link → **Not valid** | "My landlord scans it: no account, no app. It says 'Unchanged since issued', and is honest that this is not Safaricom certifying the SMS. Change a single character and it says 'Not valid'." |
| 2:40–2:55 | Closing on the masthead | "On-device Nano first, zero-figure cloud assist for phones, offline rules anytime, and code checking every figure. TunzaSiri: keep your secrets, share the proof." |

**Tips**
- Do the Offline Rules beat with the Network tab cleared **after** page load: the only entries are same-origin (`index`, `sw.js`, fonts, icons).
- If Nano is not ready on the recording machine, say so honestly and use Tab B for Layer 2; do not claim on-device for a call the ledger shows as cloud.
- Record the phone scan with a second camera or a screen mirror; the printed-PDF QR also scans (Save PDF → print preview).
