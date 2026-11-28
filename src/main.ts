import './style.css';
import { parseAny, type Txn } from './lib/parse';
import { SAMPLE, SAMPLE_STATEMENT } from './lib/sample';
import { PRESETS, computeAll, keptPrivate, rulesPick, months, CLAIMS, type ClaimId, type RequesterId, type ClaimValue } from './lib/proof';
import { checkSentence, markUnconfirmed, checkCoverNote, identifiers, balanceChain, commit, proofHash, shortHash, verifyExport, type Checked, type Proof } from './lib/verify';
import { configured, appCheckOn, loadFlags, registerProof, lookupProof, DEFAULTS, type Flags } from './lib/firebase';
import { initModels, setSimulateNoNano, warmUp, onDeviceStatus, pickClaims, pickPayload, coverNote, lastAIError, coverTemplate, coverPayload, type Source, type Lang, type CoverInput } from './lib/ai';

const MAX_INPUT = 400_000;
const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

let flags: Flags = { ...DEFAULTS };
let requester: RequesterId = 'landlord';
let txns: Txn[] = [];
let checked: Checked[] = [];
let withheld: string[] = [];
let pickSource: Source = 'rules';
let proof: Proof | undefined;
let hash = '';
let cloudAllowed = false;
let nano = 'unknown';
let lastPayload = '';
let simulatedNoNano = false;
const ledger = { on_device: 0, in_cloud: 0, rules: 0, cloudBytes: 0 };

const nanoReady = () => nano === 'available' && configured;
const preset = () => PRESETS.find((p) => p.id === requester)!;
const LABEL: Record<Source, string> = { on_device: 'On-device · Gemini Nano', in_cloud: 'Cloud · computed facts only', rules: 'Rules · no AI' };
const PILL: Record<Source, string> = { on_device: 'ok', in_cloud: 'cloud', rules: 'warn' };
const BADGE = {
  verified: ['Verified', 'ok'],
  no_figures: ['Verified', 'ok'],
  mismatch: ['Corrected', 'warn'],
  leak: ['Leak removed', 'bad'],
  unconfirmed: ['Unconfirmed', 'bad'],
} as const;

$('#app').innerHTML = `
<section class="hero span2">
  <div>
    <h2>Share the proof, not your whole statement.</h2>
    <p>Landlords, lenders, SACCOs and employers often ask for a full M-Pesa statement, exposing everyone you pay and everything you buy. TunzaSiri parses it inside this browser tab, uses Gemini Nano on-device to pick only what this requester needs, recomputes every number with plain code, and seals a verifiable proof ID.</p>
  </div>
  <ol class="flow" aria-label="How TunzaSiri handles your data">
    <li><b>1. Parse in browser</b><span>SMS, statement text, or PDF stays in this tab</span></li>
    <li><b>2. Pick minimal facts</b><span>Gemini Nano selects only what is needed on-device</span></li>
    <li><b>3. Recompute &amp; verify</b><span>Deterministic code checks numbers and balance chain</span></li>
    <li class="boundary"><b>4. Opt-in cloud boundary</b><span>Cloud fallback sees only computed facts and the proof card</span></li>
  </ol>
</section>
<section class="card span2">
  <h2>1. Who is asking?</h2>
  <div class="presets" role="radiogroup" aria-label="Requester">${PRESETS.map((p) => `<button class="preset" role="radio" data-id="${p.id}"><b>${p.label}</b><span>${p.labelSw}</span></button>`).join('')}</div>
  <p class="note" id="asks"></p>
  <div class="row">
    <label class="field" id="rentF">Proposed monthly rent (KES)<input type="number" min="0" step="500" id="rent" placeholder="e.g. 18000" /></label>
    <label class="field" id="loanF">Loan amount (KES)<input type="number" min="0" step="500" id="loan" placeholder="e.g. 50000" /></label>
    <label class="field grow">What exactly did they ask for? (optional)<input type="text" id="req" maxlength="300" placeholder="e.g. 6 months M-Pesa statement to confirm you can pay rent" /></label>
  </div>
</section>
<section class="card span2">
  <h2>2. Your evidence (stays on this device)</h2>
  <p class="note">Paste M-Pesa confirmation SMS or statement text, or open the statement PDF. Parsing and PDF extraction run inside this browser tab; nothing raw leaves your device.</p>
  <label for="sms" class="sr">M-Pesa messages or statement text</label>
  <textarea id="sms" maxlength="${MAX_INPUT}" placeholder="SKA1B2C3D4 Confirmed. Ksh450.00 paid to ...   or   SKA1B2C3D4 2026-11-03 18:42:10 Merchant Payment to ... Completed -450.00 8,210.50"></textarea>
  <div class="row">
    <label class="ghost filebtn">Open statement PDF<input type="file" id="pdf" accept="application/pdf" /></label>
    <input type="password" id="pdfPw" placeholder="PDF password (if any)" autocomplete="off" aria-label="PDF password" />
    <button class="ghost" id="demo">Demo SMS</button><button class="ghost" id="demoStmt">Demo statement</button><button class="ghost" id="tamper" title="Change one amount to see the integrity check catch it">Try to fake it</button><button class="ghost" id="clear">Clear</button>
  </div>
  <label class="row note toggle"><input type="checkbox" id="cloud" /> Allow the cloud fallback if Gemini Nano is not available on this device. The cloud receives only computed summary facts (for example "KES 49,000 average income") and your redacted proof card, never raw transactions, names, or phone numbers.</label>
  <p class="callout" id="nanoHint" hidden></p>
  <div class="row"><button id="build">Build my proof privately</button><span class="note" id="parsed" role="status"></span></div>
</section>
<section class="card">
  <h2>3. Proof card</h2>
  <div id="proofWrap"><p class="note">Choose who is asking and load your evidence.</p></div>
  <div class="row" id="proofBtns" hidden>
    <button class="ghost" id="pdfOut">Save as PDF</button>
    <button class="ghost" id="jsonOut">Proof file (.json)</button>
    <button class="ghost" id="copyJson">Copy JSON</button>
    <button class="ghost" id="copyProof">Copy text</button>
  </div>
  <p class="note" id="reg" role="status"></p>
</section>
<section class="card">
  <h2>Verification log</h2>
  <div id="vlog"><p class="note">Every figure written by AI is recomputed from your transactions. Mismatches and leaked identifiers are replaced by verified code wording.</p></div>
  <h2 style="margin-top:18px">Kept on this device</h2>
  <div id="kept" class="kept"><p class="note">Build a proof to see how many sensitive details stayed local.</p></div>
</section>
<section class="card">
  <h2>4. Cover note</h2>
  <div class="row" style="margin-top:0">
    <label for="lang" class="sr">Language</label>
    <select id="lang"><option value="en">English</option><option value="sw">Kiswahili</option></select>
    <button id="cover">Draft cover note</button>
  </div>
  <p class="note">Gemini Nano drafts the note on-device when ready. If you allowed the cloud fallback in Step 2, cloud Gemini sees only the facts already on your proof card.</p>
  <div class="answer" id="note" aria-live="polite">Your note is drafted from the proof only, never from your transactions.</div>
  <div class="row" id="noteSrc"></div>
</section>
<section class="card">
  <h2>Privacy ledger</h2>
  <div id="ledger" class="kpis three"></div>
  <p class="note">Raw transactions are seen only by the parser and verifier in this browser tab; no AI model (not even Gemini Nano) reads individual transactions. With cloud fallback allowed, cloud Gemini receives only computed facts to select claims and your proof card to draft the note.</p>
  <details><summary class="note">Exactly what was last sent to the cloud</summary><pre id="sent">Nothing yet.</pre></details>
</section>
<section class="card span2" id="verifySec">
  <h2>For recipients: Check a TunzaSiri proof</h2>
  <p class="note">Received a TunzaSiri proof file? Load the <code>.json</code> file or paste its JSON below. Your browser recomputes the SHA-256 hash locally and checks the Firestore issue registry; any change to a figure fails immediately.</p>
  <label for="vin" class="sr">Proof file contents</label>
  <textarea id="vin" class="short" placeholder='{"proof":{...},"hash":"..."}'></textarea>
  <div class="row">
    <label class="ghost filebtn">Load proof file (.json)<input type="file" id="vfile" accept=".json,application/json" /></label>
    <button class="ghost" id="vbtn">Check proof</button>
    <span id="vout" role="status"></span>
  </div>
</section>`;

// ---------- status & ledger ----------
function setStatus() {
  nanoHint();
  const nanoTxt = nanoReady()
    ? 'Gemini Nano ready'
    : nano === 'downloadable' || nano === 'downloading'
      ? 'Gemini Nano: tap Build to download'
      : !configured
        ? 'Gemini Nano: connect Firebase'
        : (simulatedNoNano ? '(simulated) ' : '') + (cloudAllowed ? 'Gemini Nano unavailable -> cloud fallback' : 'Gemini Nano unavailable -> rules');
  $('#status').innerHTML = [
    `<span class="pill ${nanoReady() ? 'ok' : 'warn'}">${esc(nanoTxt)}</span>`,
    `<span class="pill ${configured ? 'ok' : 'warn'}">${configured ? 'Firebase connected' : 'Offline demo mode'}</span>`,
    configured ? `<span class="pill ${appCheckOn() ? 'ok' : 'warn'}">${appCheckOn() ? 'App Check on' : 'App Check off'}</span>` : '',
    `<span class="pill ${cloudAllowed ? 'cloud' : 'ok'}">${cloudAllowed ? 'Cloud fallback allowed' : 'Cloud off'}</span>`,
  ].join('');
}

function renderLedger() {
  $('#ledger').innerHTML = `<div class="kpi"><b>${ledger.on_device}</b><span>On-device AI calls</span></div><div class="kpi"><b>${ledger.in_cloud}</b><span>Cloud calls (${ledger.cloudBytes} B)</span></div><div class="kpi"><b>${ledger.rules}</b><span>Rules fallbacks</span></div>`;
  $('#sent').textContent = lastPayload || 'Nothing yet.';
}
const tick = (s: Source) => { ledger[s]++; renderLedger(); };
function sentToCloud(payload: object) {
  lastPayload = JSON.stringify(payload, null, 2);
  ledger.cloudBytes += new TextEncoder().encode(lastPayload).length;
  renderLedger();
}
function nanoHint() {
  const h = $('#nanoHint');
  const show = configured && !nanoReady();
  h.hidden = !show;
  if (show) h.textContent = nano === 'downloadable' || nano === 'downloading'
    ? 'Gemini Nano will download to this device (about 4 GB, once) when you click Build. Until then, the cloud fallback (if allowed) or deterministic rules are used.'
    : 'Gemini Nano is not available on this device or browser. Tick the cloud fallback checkbox above to let Gemini choose and phrase facts from computed numbers only, or continue with the built-in rules.';
}
function toast(msg: string) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; t.setAttribute('role', 'status');
  document.body.append(t); setTimeout(() => t.remove(), 2600);
}
async function busy(btn: HTMLButtonElement, fn: () => Promise<void>) {
  const label = btn.textContent; btn.disabled = true; btn.textContent = '...';
  try { await fn(); } catch (e) { console.error(e); toast('Something went wrong. Your data stayed on this device.'); }
  finally { btn.disabled = false; btn.textContent = label; }
}

// ---------- requester ----------
function setRequester(id: RequesterId) {
  requester = id;
  document.querySelectorAll<HTMLButtonElement>('.preset').forEach((b) => { const on = b.dataset.id === id; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
  $('#asks').textContent = preset().asks;
  $('#rentF').hidden = id !== 'landlord' && id !== 'custom';
  $('#loanF').hidden = id !== 'lender';
}
document.querySelectorAll<HTMLButtonElement>('.preset').forEach((b) => (b.onclick = () => setRequester(b.dataset.id as RequesterId)));

// ---------- build ----------
const num = (sel: string) => Math.max(0, Number($<HTMLInputElement>(sel).value) || 0) || undefined;

async function build() {
  const text = $<HTMLTextAreaElement>('#sms').value.slice(0, MAX_INPUT);
  txns = parseAny(text);
  const sms = txns.filter((t) => t.source === 'sms').length;
  const chain = balanceChain(txns);
  $('#parsed').innerHTML = txns.length
    ? `${txns.length} transactions (${sms} SMS, ${txns.length - sms} statement rows), ${months(txns).length} months ` +
      (chain.breaks.length ? `<span class="badge warn">Balance chain broken at ${chain.breaks.length} point(s)</span>` : `<span class="badge ok">Balance chain intact (${chain.checked} links)</span>`)
    : 'No M-Pesa transactions found. Check the format, or load a demo sample.';
  if (!txns.length) return;

  if (configured && !simulatedNoNano && nano !== 'available' && nano !== 'unsupported' && nano !== 'unavailable') {
    const base = $('#parsed').innerHTML;
    nano = await warmUp((p) => { $('#parsed').innerHTML = `${base} · downloading Gemini Nano ${Math.round(p * 100)}%`; });
    $('#parsed').innerHTML = base; setStatus();
  }

  const ctx = { txns, rentKES: num('#rent'), loanKES: num('#loan') };
  const req = $<HTMLInputElement>('#req').value.trim();
  const all = computeAll(CLAIMS.map((c) => c.id), ctx);
  const ids = identifiers(txns);
  let picked: { id: ClaimId; sentence: string }[] | undefined;
  withheld = [];

  if (nanoReady() || (configured && cloudAllowed)) {
    const who = `${preset().label}${ctx.rentKES ? `, proposed rent KES ${ctx.rentKES}` : ''}${ctx.loanKES ? `, loan KES ${ctx.loanKES}` : ''}`;
    initModels(flags, cloudAllowed);
    const r = await pickClaims(who, req, all, preset().claims);
    if (!r && lastAIError) toast(`AI fallback: ${lastAIError}. Using deterministic rules; every figure is still verified by code.`);
    if (r) {
      picked = r.value.claims; withheld = r.value.withheld; pickSource = r.source; tick(r.source);
      if (r.source === 'in_cloud') sentToCloud(pickPayload(who, req, all));
    }
  }
  if (!picked) {
    const want = requester === 'custom' ? rulesPick(req, ctx.rentKES) : preset().claims;
    picked = want.map((id) => ({ id, sentence: '' }));
    pickSource = 'rules'; tick('rules');
  }
  if (!picked.some((p) => p.id === 'period')) picked.unshift({ id: 'period', sentence: '' });
  const byId = new Map(all.map((c) => [c.id, c] as [ClaimId, ClaimValue]));
  checked = markUnconfirmed(picked.filter((p) => byId.has(p.id)).map((p) => checkSentence(byId.get(p.id)!, p.sentence, ids)), chain.breaks);
  const k = keptPrivate(txns);
  if (!withheld.length) withheld = ['who you send money to and receive it from', 'individual transactions and timestamps', 'clinic, church and personal spending'];

  const salt = localStorage.getItem('tunzasiri.salt') ?? crypto.getRandomValues(new Uint32Array(4)).join('-');
  localStorage.setItem('tunzasiri.salt', salt);
  proof = {
    v: 1, app: 'TunzaSiri',
    requester: { type: requester, label: preset().label },
    issued: new Date().toISOString().slice(0, 10),
    claims: checked.map((c) => ({ id: c.claim.id, label: c.claim.label, value: c.claim.value, unit: c.claim.unit, text: c.final, badge: c.badge === 'no_figures' ? 'verified' : c.badge })),
    integrity: { transactions: txns.length, chainChecked: chain.checked, chainBreaks: chain.breaks.length },
    sourceCommitment: await commit(txns, salt),
  };
  hash = await proofHash(proof);
  renderProof(); renderLog(k);
  $('#reg').textContent = '';
  if (configured) {
    const res = await registerProof(hash, { requester, claims: proof.claims.length, issued: proof.issued });
    if (res.status === 'created') $('#reg').textContent = `Proof ID registered (hash only) so the recipient can confirm it was issued on ${res.issued ?? proof.issued}.`;
    else if (res.status === 'exists') $('#reg').textContent = `Proof ID already registered (hash only) since ${res.issued ?? proof.issued}.`;
    else $('#reg').textContent = 'Proof card built locally; offline or registry check unavailable right now.';
  }
}

function renderProof() {
  if (!proof) return;
  const warned = proof.integrity.chainBreaks > 0;
  $('#proofWrap').innerHTML = `
  <article class="proof" id="proofCard">
    <header>
      <div class="proof-head-left">
        <span class="logo sm" aria-hidden="true">TS</span>
        <div>
          <b>${warned ? 'Financial summary: integrity warning' : 'Verified financial summary'}</b>
          <span class="sub">Prepared for ${esc(proof.requester.label)}, issued ${proof.issued}</span>
        </div>
      </div>
      <span class="seal-stamp${warned ? ' bad' : ''}">${warned ? 'Integrity Warning' : 'Verified Attestation'}</span>
    </header>
    <ul>${checked.map((c) => `<li><span class="badge ${BADGE[c.badge][1]}">${BADGE[c.badge][0]}</span><div><small>${esc(c.claim.label)}</small>${esc(c.final)}</div></li>`).join('')}</ul>
    <p class="withheld"><b>Deliberately not shared:</b> ${withheld.map(esc).join('; ')}.</p>
    <p class="integ${warned ? ' bad' : ''}">${warned ? `Warning: ${proof.integrity.chainBreaks} balance-chain break(s) found in source messages.` : `Balance chain intact across ${proof.integrity.transactions} transactions; figures recomputed by code, rounded to KES 100.`}</p>
    <footer>
      <div><small>Proof ID</small><b class="mono">${shortHash(hash)}</b></div>
      <div class="mono tiny hash">sha256 ${hash}</div>
    </footer>
    <p class="tiny">Checked with TunzaSiri. M-PESA is a trademark of Safaricom PLC; TunzaSiri is independent and not affiliated with Safaricom PLC.</p>
  </article>`;
  $('#proofBtns').hidden = false;
}

function renderLog(k: ReturnType<typeof keptPrivate>) {
  $('#vlog').innerHTML = `<p class="note">Chosen by <span class="pill ${PILL[pickSource]}">${LABEL[pickSource]}</span></p>
  <table><thead><tr><th>Fact</th><th>AI wrote</th><th>Code recomputed</th><th>Status</th></tr></thead><tbody>${checked.map((c) => `<tr>
    <td>${esc(c.claim.label)}</td><td>${c.sentence ? esc(c.sentence) : '<span class="note">(rules: deterministic wording)</span>'}${c.bad.length ? `<br><span class="note">unsupported figures: ${c.bad.join(', ')}</span>` : ''}${c.leaks.length ? `<br><span class="note">identifiers removed: ${c.leaks.length}</span>` : ''}</td>
    <td class="n">${c.claim.unit === 'KES' ? 'KES ' : ''}${c.claim.value.toLocaleString('en-US')}${c.claim.unit === '%' ? '%' : c.claim.unit === 'months' ? ' mo' : ''}<br><span class="note">${c.claim.rows.length} rows</span></td>
    <td><span class="badge ${BADGE[c.badge][1]}">${BADGE[c.badge][0]}</span></td></tr>`).join('')}</tbody></table>`;
  $('#kept').innerHTML = [
    [k.counterparties, 'names of people & businesses'], [k.personalTransfers, 'personal transfers'], [k.health, 'health payments'],
    [k.religion, 'church or mosque payments'], [k.betting, 'betting payments'], [k.transactions, 'individual transactions'],
  ].map(([n, l]) => `<div class="kpi"><b>${n}</b><span>${l}</span></div>`).join('');
}

// ---------- cover note ----------
function coverInput(): CoverInput | undefined {
  if (!proof) return undefined;
  const period = checked.find((c) => c.claim.id === 'period')?.claim.display.replace(/,.*$/, ')').replace(/\s*\(.*$/, '') ?? '';
  return { requester: preset().label.toLowerCase(), lang: $<HTMLSelectElement>('#lang').value as Lang, period, hash: shortHash(hash),
    claims: checked.filter((c) => c.claim.id !== 'period').map((c) => ({ label: c.claim.label, text: c.final })) };
}

async function cover() {
  const i = coverInput();
  if (!i) { toast('Build your proof first.'); return; }
  const out = $('#note'); out.textContent = '';
  let src: Source | undefined;
  if (configured && (nanoReady() || cloudAllowed)) {
    initModels(flags, cloudAllowed);
    src = await coverNote(i, (t) => (out.textContent += t));
    if (src === 'in_cloud') sentToCloud(coverPayload(i));
  }
  if (!src) {
    if (lastAIError) toast(`AI fallback: ${lastAIError}. Using verified template.`);
    out.textContent = coverTemplate(i);
    src = 'rules';
  }
  tick(src);

  const check = checkCoverNote(out.textContent ?? '', checked, identifiers(txns));
  let figBadge = '';
  if (check.leaks.length > 0) {
    out.textContent = coverTemplate(i);
    figBadge = '<span class="badge bad">Identifier leak removed (template used)</span>';
  } else if (check.stray.length > 0) {
    figBadge = `<span class="badge warn">Check figures: ${check.stray.join(', ')}</span><button class="ghost" id="useTpl">Use verified template</button>`;
  } else {
    figBadge = '<span class="badge ok">Figures match proof</span>';
  }

  $('#noteSrc').innerHTML = `<span class="pill ${PILL[src]}">${LABEL[src]}</span>${figBadge}<button class="ghost" id="copyNote">Copy note</button>`;
  $('#copyNote').onclick = () => navigator.clipboard?.writeText(out.textContent ?? '').then(() => toast('Note copied.'));
  const tplBtn = document.querySelector<HTMLButtonElement>('#useTpl');
  if (tplBtn) {
    tplBtn.onclick = () => {
      out.textContent = coverTemplate(i);
      $('#noteSrc').innerHTML = `<span class="pill warn">${LABEL.rules}</span><span class="badge ok">Figures match proof</span><button class="ghost" id="copyNote">Copy note</button>`;
      $('#copyNote').onclick = () => navigator.clipboard?.writeText(out.textContent ?? '').then(() => toast('Note copied.'));
      toast('Replaced note with verified template.');
    };
  }
}

// ---------- export ----------
function proofText() {
  if (!proof) return '';
  return [`${proof.integrity.chainBreaks ? 'Financial summary (INTEGRITY WARNING)' : 'Verified financial summary'} for ${proof.requester.label} (issued ${proof.issued})`, ...checked.map((c) => `${BADGE[c.badge][0]}: ${c.claim.label} - ${c.final}`),
    `Not shared: ${withheld.join('; ')}.`, `Proof ID: ${shortHash(hash)} (sha256 ${hash})`, 'Checked with TunzaSiri. Not affiliated with Safaricom PLC.'].join('\n');
}
function proofJsonString() {
  return proof ? JSON.stringify({ proof, hash }, null, 2) : '';
}
function download(name: string, body: string, type: string) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([body], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- recipient verification ----------
async function verifyPasted() {
  const r = await verifyExport($<HTMLTextAreaElement>('#vin').value);
  let reg = '';
  if (r.ok && r.hash) {
    const rec = await lookupProof(r.hash).catch(() => undefined);
    if (rec) reg = ` Registered as issued on ${esc(rec.issued)}.`;
    else if (rec === null) reg = ' Not found in registry.';
  }
  $('#vout').innerHTML = r.ok
    ? `<span class="badge ok">Authentic</span> ${esc(shortHash(r.hash!))}: ${r.proof!.claims.length} facts for ${esc(r.proof!.requester.label)}, unchanged since ${esc(r.proof!.issued)}.${reg}`
    : `<span class="badge bad">Not valid</span> ${esc(r.reason ?? '')}`;
}

// ---------- wiring ----------
$('#demo').onclick = () => { $<HTMLTextAreaElement>('#sms').value = SAMPLE; toast('Loaded 3 months of synthetic SMS (fake names and numbers).'); };
$('#demoStmt').onclick = () => { $<HTMLTextAreaElement>('#sms').value = SAMPLE_STATEMENT; toast('Loaded a synthetic statement (fake names and numbers).'); };
$('#tamper').onclick = () => {
  const ta = $<HTMLTextAreaElement>('#sms');
  if (!ta.value) ta.value = SAMPLE;
  ta.value = ta.value.replace(/You have received Ksh42,500\.00/, 'You have received Ksh82,500.00').replace(/Funds received from - KIBO DESIGN STUDIO LTD Completed 42500\.00/, 'Funds received from - KIBO DESIGN STUDIO LTD Completed 82500.00');
  toast("Changed October's salary from 42,500 to 82,500. Build again to see the integrity warning.");
};
$('#clear').onclick = () => { $<HTMLTextAreaElement>('#sms').value = ''; txns = []; proof = undefined; $('#proofWrap').innerHTML = '<p class="note">Cleared.</p>'; $('#proofBtns').hidden = true; $('#parsed').textContent = ''; $('#reg').textContent = ''; };
$<HTMLInputElement>('#pdf').onchange = async (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (!f) return;
  const { pdfText, NeedsPassword } = await import('./lib/pdf');
  try {
    const t = await pdfText(f, $<HTMLInputElement>('#pdfPw').value || undefined);
    $<HTMLTextAreaElement>('#sms').value = t;
    toast(`Read ${f.name} on this device.`);
  } catch (err) {
    toast(err instanceof NeedsPassword ? (err.message === 'wrong' ? 'Wrong PDF password.' : 'This PDF is locked: type its password, then choose the file again.') : 'Could not read that PDF.');
  } finally { $<HTMLInputElement>('#pdfPw').value = ''; (e.target as HTMLInputElement).value = ''; }
};
$<HTMLInputElement>('#vfile').onchange = async (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (!f) return;
  $<HTMLTextAreaElement>('#vin').value = await f.text();
  (e.target as HTMLInputElement).value = '';
  await verifyPasted();
};
$('#build').onclick = (e) => busy(e.currentTarget as HTMLButtonElement, build);
$('#cover').onclick = (e) => busy(e.currentTarget as HTMLButtonElement, cover);
$<HTMLInputElement>('#cloud').onchange = (e) => { cloudAllowed = (e.target as HTMLInputElement).checked; initModels(flags, cloudAllowed); setStatus(); };
$('#pdfOut').onclick = () => window.print();
$('#jsonOut').onclick = () => proof && download(`tunzasiri-proof-${hash.slice(0, 8)}.json`, proofJsonString(), 'application/json');
$('#copyJson').onclick = () => proof && navigator.clipboard?.writeText(proofJsonString()).then(() => toast('Proof JSON copied.'));
$('#copyProof').onclick = () => navigator.clipboard?.writeText(proofText()).then(() => toast('Proof copied.'));
$('#vbtn').onclick = (e) => busy(e.currentTarget as HTMLButtonElement, verifyPasted);

(async () => {
  setRequester('landlord');
  renderLedger();
  flags = await loadFlags();
  cloudAllowed = flags.allow_cloud_default;
  $<HTMLInputElement>('#cloud').checked = cloudAllowed;
  initModels(flags, cloudAllowed);
  const q0 = new URLSearchParams(location.search);
  nano = q0.has('nonano') ? 'unavailable' : await onDeviceStatus();
  if (q0.has('nonano')) { simulatedNoNano = true; setSimulateNoNano(true); initModels(flags, cloudAllowed); }
  setStatus();
  const q = new URLSearchParams(location.search);
  if (q.has('demo')) {
    const who = (q.get('demo') || 'landlord') as RequesterId;
    setRequester(PRESETS.some((p) => p.id === who) ? who : 'landlord');
    $<HTMLInputElement>('#rent').value = '18000'; $<HTMLInputElement>('#loan').value = '50000';
    $<HTMLTextAreaElement>('#sms').value = q.has('statement') ? SAMPLE_STATEMENT : SAMPLE;
    if (q.has('cloud')) { const c = $<HTMLInputElement>('#cloud'); c.checked = true; c.dispatchEvent(new Event('change')); }
    if (q.has('tamper')) $('#tamper').click();
    $('#build').click();
    if (q.has('note')) setTimeout(() => $('#cover').click(), 600);
  }
})();
