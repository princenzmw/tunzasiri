# Hesabu demo video script (target 2:40, hard limit 3:00)

Record in Chrome on a machine where `chrome://on-device-internals` shows Gemini Nano available. Screen 1280×800, browser zoom 110%. Use the synthetic demo data only (no real SMS). Voice-over in English; add English captions.

| Time | Screen | Voice-over |
|---|---|---|
| 0:00–0:15 | Phone photo or mock of an M-Pesa SMS inbox, then the Hesabu hero | "In Kenya, money moves by M-Pesa, and every payment lands as an SMS. That's your whole financial life: names, numbers, bets. Hesabu turns it into a money coach without sending it to anyone." |
| 0:15–0:35 | Status pills: "Gemini Nano ready", "Firebase AI Logic · App Check", "Cloud OFF" | "Hesabu is a web app built on Firebase AI Logic hybrid inference. Gemini Nano runs right here in Chrome. Cloud is off by default." |
| 0:35–0:55 | Click **Load demo messages** → KPIs and bars appear, the "✦" AI tags in the table | "I paste a month of messages. They're parsed in this tab. Merchants the rules don't know are categorised by Gemini Nano on-device, with a JSON schema constraint." |
| 0:55–1:25 | Click **What are my 3 biggest leaks?** → streaming answer, pill "🔒 On-device · Gemini Nano" | "I can ask about my money. This answer is generated on my laptop, from my transactions. The label comes straight from the SDK's inferenceSource." |
| 1:25–1:50 | DevTools Network tab filtered to `firebasevertexai` / `generativelanguage`: no requests during the Q&A | "Proof: the network tab is empty. Nothing left the device." |
| 1:50–2:15 | Set goal "Betting · 0", tick **Allow cloud fallback**, click **Build my plan** → plan streams, pill shows its source; open **Exactly what may leave this device** | "For the 4-week plan, I can opt in to the cloud. Even then, Gemini only sees this: rounded category totals, no names, no phone numbers, no codes. It's enforced by a unit test." |
| 2:15–2:30 | Privacy ledger KPIs | "The privacy ledger counts on-device and cloud answers and the exact bytes sent." |
| 2:30–2:45 | Quick cut: Firebase console showing App Check, Remote Config params, Firestore `goals` doc | "App Check protects the endpoint, Remote Config sets the privacy default and cloud model, and Firestore syncs only my savings goal, anonymously." |
| 2:45–2:55 | Hero + repo URL | "Hesabu: your money, reckoned privately. Open source on GitHub. Asante!" |

**If the recording machine can't run Gemini Nano:** keep the same flow but say: "This laptop can't run Gemini Nano, so Hesabu shows it and falls back. Questions use the opt-in cloud path on redacted totals only, and the pills say so." Never fake the on-device label.

**Shot list for Devpost images:** `docs/1-landing.png`, `docs/2-dashboard.png`, `docs/3-privacy.png`, `docs/4-mobile.png` (rules mode; replace or add on-device shots from the recording machine).
