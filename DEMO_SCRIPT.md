# TunzaSiri demo video script

Target **2:50**, hard limit **3:00**. English, uploaded to YouTube as Public. You record it yourself on your laptop.
Spoken words: about 305. Read the lines at a calm pace; the time column has room for clicks.
A one-page version to read from while recording is in `docs/TELEPROMPTER.txt`.

## Before you record

1. **Warm up Gemini Nano.** About 10 minutes before recording, open `https://tunzasiri.web.app` in desktop Chrome, click **Try with demo data** once (it picks Landlord / agent, rent 18,000 and the synthetic statement, then builds). This loads the model. Then reload the page so you start clean.
2. **Expect a real wait.** On your laptop, Nano takes about 9 to 13 seconds to pick facts, even when warm. Never say it is instant.
3. **Two tabs:**
   - **Tab A:** `https://tunzasiri.web.app` (Auto Hybrid, uses Nano).
   - **Tab B:** `https://tunzasiri.web.app/?nonano` (the same app acting as a browser without Nano, like most phones; it uses cloud assist).
4. **DevTools** in Tab A: press F12, open the **Network** tab, dock it at the bottom, keep it closed until beat 6.
5. **Screen:** browser at 100% zoom, bookmarks bar hidden, notifications off. Use the synthetic demo data only, never your own statement.
6. **Phone:** unlocked, camera app open, for beat 4. Ask a friend to film the phone, or mirror the phone screen into the recording.

## Editing rule for the Nano wait

Keep the first 2 seconds of the live timer ("Picking facts on-device… (~N s)"), then cut to a plain title card for 2 seconds:
**"Gemini Nano working on this laptop: 11 s in real time. Skipped ahead."** Put the real number you saw.
Then resume on the finished proof card. Never speed up the footage without the card, and never cut a wait without saying so.

## Beats

| Time | Clicks and screen | Voice-over |
|---|---|---|
| 0:00–0:15 | Tab A, top of the page: the headline and the example sealed proof beside it. Move the mouse slowly down the example proof. | "I'm a student at USIU, renting in Nairobi. Every landlord asks for six months of my M-Pesa statement. That's everyone I pay, my clinic, my church, all to answer three questions. TunzaSiri shares the proof, not the statement." |
| 0:15–0:45 | Tab A. Point at the header pill **Private AI on this device**. Click **Try with demo data** under the headline: it picks **Landlord / agent**, fills rent `18000`, loads the synthetic statement and builds. Keep 2 s of the timer, cut to the title card, resume on **Choose what to share**. Point at the six lines. Click **How it was checked** below the proof and point at the **Privacy ledger** showing **On-device** and **0 B left device**. | "This is synthetic demo data. Gemini Nano runs right here on my laptop, through Firebase AI Logic. It takes about ten seconds, so I've cut the wait. It picked only what a landlord needs: income, steady months, my lowest balance, and rent against income. Two lines are always included: the statement period, and the account holder's name and phone, masked. The ledger says zero bytes left my laptop." |
| 0:45–1:00 | Open **N more facts you could add**, tick **Average month-end balance**: the Draft ID changes. Untick it: the ID goes back. Point at the **Verification log** in the same section (Account holder shows **masked / header**). Click **Seal & share 6 facts**. | "AI picks which facts. Code computes every number. I stay in control: each tick changes the proof ID. When I'm happy, I seal it." |
| 1:00–1:12 | On the right, in **Cover note**, choose **Kiswahili**, click **Draft note**. | "It also drafts a polite note. In Kiswahili it uses wording written and checked by people, filled with the same verified facts." |
| 1:12–1:40 | **Share it** sits beside the sealed proof. Film the phone camera scanning the big QR on the laptop screen, tap the link. On the phone, show **Unchanged since issued**, the masked account holder, and the line **"Check this matches the ID and phone number of the person who sent it."** | "My landlord just scans it. No app, no account. It checks the proof on the phone, offline, and says unchanged since issued. It also tells them to check the masked name and phone against my ID, and says plainly that this is not a Safaricom certificate." |
| 1:40–1:52 | Laptop: click **Copy link**, open a new tab, paste it into the address bar, change one letter in the middle of the part after `#v=`, press Enter: the card says **Not valid**. | "If anyone changes even one character, it says not valid." |
| 1:52–2:15 | Back to Tab A. Click the AI settings button at the top right (the status pill with the sliders icon), choose **Offline Rules**, click **Done**. Open DevTools **Network**, click the clear button. In step 2 click **Try to fake it**, then in step 3 **Build my proof**. Show the **Warning** stamp and the **integrity warning**, then the empty Network list. | "Now, no AI at all. I'll try to fake my statement by raising one salary payment. The running balance no longer adds up, so the card shows a warning. And look at the network tab: nothing was sent. Offline Rules works on any phone, even without data." |
| 2:15–2:38 | Tab B (`?nonano`). Click **Try with demo data**. Open **How it was checked** and show the ledger pill **Cloud · 0 figures**. Click **See exact payload** beside **Privacy ledger** and scroll the dialog slowly, then **Close**. | "Most phones don't have Nano yet, so cloud assist helps instead. This is everything the cloud receives: fact names and descriptions. No amounts, no names, no phone numbers. My device fills in the figures." |
| 2:38–2:50 | Tab A, scroll back to the headline ("Share the proof, not your whole statement."). | "Try it at tunzasiri dot web dot app. TunzaSiri: keep your secrets, share the proof." |

## If something goes differently on the day

- **Nano is not ready** (the ledger shows Cloud or Rules in Tab A): say what the ledger shows. Do not call a cloud or rules result on-device.
- **Nano takes longer than 13 s:** keep the same title card with the real number.
- **The phone will not scan:** click the small QR on the proof card to open the large one, or move the phone back a little so the whole code fits.
- **A different fact list:** the AI may pick slightly differently. Describe what is on screen, not this script.
