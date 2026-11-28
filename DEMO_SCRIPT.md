# TunzaSiri demo video script (target 2:45, hard limit 3:00, English)

**Setup before recording**
- Desktop Chrome with Gemini Nano ready (`chrome://on-device-internals` → Model status shows the model downloaded). Window 1280×800 or 1920×1080 at 100% zoom, bookmarks bar hidden.
- **Tab A:** `https://tunzasiri.web.app/` (Nano path). **Tab B:** `https://tunzasiri.web.app/?nonano` (no-Nano path).
- Your phone, unlocked, camera ready (for the QR scan), or a second browser window at phone size.
- Synthetic demo data only.

| Time | Screen | Voice-over |
|---|---|---|
| 0:00–0:15 | Tab A hero: headline and the "privacy boundary" diagram | "In Kenya, renting a room or applying for a loan usually means forwarding six months of your M-Pesa statement: everyone you pay, your clinic visits, your church giving. The landlord needs three facts. This is TunzaSiri: share the proof, not your whole statement." |
| 0:15–0:30 | Click **Landlord / agent**, type rent `18000`, drop the statement PDF (or **Demo statement**) | "I pick who is asking, enter the rent, and drop my statement. It is read inside this browser tab. Nothing is uploaded." |
| 0:30–0:55 | **Auto** selected, status **Gemini Nano ready**. Click **Build my proof privately**. Ledger shows **On-device** | "Code computes every figure. Through Firebase AI Logic, Gemini Nano on this laptop picks only the facts a landlord needs. The privacy ledger shows it ran on-device: zero bytes left this computer." |
| 0:55–1:15 | Draft card: open "more facts you could add", tick one, watch the Draft ID change, untick | "I stay in control. Every tick changes the Proof ID, so nobody can add a fact later without it showing." |
| 1:15–1:40 | Switch to **Tab B** (`?nonano`). Same steps, Build. Ledger shows **Cloud · 0 figures**; open **Exact payload sent** | "But most people don't have Nano: phones, older laptops. Here TunzaSiri uses cloud assist, and look at exactly what it sends: the names of facts, 'Average monthly income', never 'KES 49,000'. The figures are filled in on my device. Zero figures sent." |
| 1:40–2:05 | **Seal & share** → QR. Scan with the phone; phone shows **Unchanged since issued** | "I seal it and share a QR code. My landlord scans it: no account, no app. Their phone recomputes the fingerprint and confirms the summary is unchanged since I issued it." |
| 2:05–2:20 | Copy link, change one character in the middle, open → **Not valid** | "Change a single character and it fails." |
| 2:20–2:35 | **Try to fake it** → Build → **Integrity warning** | "And if someone edits an M-Pesa amount to look richer, the running balance stops adding up and the card says so." |
| 2:35–2:50 | **Draft note** in Kiswahili; mention Offline mode and the installable app | "A polite cover note in Kiswahili, written with placeholders so the AI never sees my numbers. It even works offline, on any phone. TunzaSiri: keep your secrets, share the proof." |
