import { groupReasons, humanize, logCells, withheldLabels } from './lib/labels';
import '@fontsource-variable/inter';
import '@fontsource-variable/fraunces/opsz.css';
import '@fontsource-variable/fraunces/opsz-italic.css';
import './style.css';
import { parseAny, lastParse, statementPeriod, type Txn } from './lib/parse';
import { fakeSalary, SAMPLE, SAMPLE_STATEMENT } from './lib/sample';
import { holderFromText, type Holder } from './lib/holder';
import { PRESETS, CLAIMS, computeAll, incomeBreakdown, catOf, keptPrivate, rulesPick, months, typicalFor, recurringRecipients, fullMonths, kes, USER_CONFIRMED, INCOME_LABELS, normIncomeLabel, type ClaimId, type RequesterId, type ClaimValue, type RentMode, type IncomeLabel, type Ctx } from './lib/proof';
import {
  checkSentence, markUnconfirmed, checkCoverNote, identifiers, balanceChain, breakKind, commit, proofHash, shortHash,
  verifyExport, sniffProofFile, verifyProof, decodeCompact, proofLink, type Checked, type Proof, type VerifyResult,
} from './lib/verify';
import { configured, loadFlags, loadSdk, cloudReady, registerProof, lookupProof, DEFAULTS, type Flags } from './lib/firebase';
import {
  initModels, setSimulateNoNano, onDeviceStatus, downloadNano, pickClaims, pickPayload, scrubRequest, payloadHasNoFigures,
  coverNote, coverTemplate, coverClaims, coreFacts, withCore, coverPayload, coverUsesAI, lastAIError, lastAttemptMs, diag, onDiag, currentRoute, warmNano, onWarmChange, nanoWarmState, firstBudget, type Source, type Mode, type Lang, type CoverInput, type PickInput,
} from './lib/ai';
import { InferenceMode } from './lib/modes';
import { icon } from './ui/icons';
import { qrSvg } from './ui/qr';

// ============================================================================================================
// State
// ============================================================================================================
const MAX_INPUT = 400_000;
const QR_MAX_CODE = 700; // compact proofs longer than this get an ID-only QR, so the code stays scannable
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const $$ = <T extends HTMLElement = HTMLElement>(s: string) => [...document.querySelectorAll(s)] as T[];
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const store = {
  get: (k: string) => { try { return localStorage.getItem('tunzasiri.' + k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem('tunzasiri.' + k, v); } catch { /* private mode */ } },
};
const q0 = new URLSearchParams(location.search);

let flags: Flags = { ...DEFAULTS };
let mode: Mode = (store.get('mode') as Mode) || 'auto';
let nano = 'checking';
let downloading = false;
const simulatedNoNano = q0.has('nonano');
let requester: RequesterId = 'landlord';
let txns: Txn[] = [];
let holder: Holder = { source: 'none' };
let all: ClaimValue[] = [];
let ids: string[] = [];
let chain: ReturnType<typeof balanceChain> = { checked: 0, breaks: [] };
let selected = new Set<ClaimId>();
let aiPicked = new Set<ClaimId>();
let reasons = new Map<ClaimId, string>();
let withheld: string[] = [];
let pickSource: Source = 'rules';
let pickNote = '';
/** Set when the AI's pick left out core facts for this requester and they were merged back in (shown in the log). */
let coreNote = '';
let checked: Checked[] = [];
let proof: Proof | undefined;
let hash = '';
let sealed = false;
let buildSeq = 0;
let cloudRequestOk = false;
/** Rent and income are user-confirmed, never guessed: how rent is paid, the recipients ticked, the declared income source. */
let rentMode: RentMode | undefined;
let rentParties = new Set<string>();
/** The facts this requester typically needs for this user's situation (see typicalFor). */
let typicalNow: ClaimId[] = [];
/** One AI pick per (requester, request, facts): changing rent or income choices rebuilds without a second AI call. */
let pickCache: { key: string; res: NonNullable<Awaited<ReturnType<typeof pickClaims>>> } | undefined;
let layoutStats: Record<string, unknown> | undefined;
let diagRedraw: (() => void) | undefined;
let moreOpen = false; // user approved sending their (scrubbed) custom request text this session

interface LedgerRow { step: string; source: Source; ms: number; bytes: number; payload?: string; note?: string; attempted?: string }
const ledger: LedgerRow[] = [];

const preset = () => PRESETS.find((p) => p.id === requester)!;
const SRC: Record<Source, { label: string; short: string; cls: string; ic: string }> = {
  on_device: { label: 'On this device · Gemini Nano', short: 'On-device', cls: 'ok', ic: 'chip' },
  in_cloud: { label: 'Cloud assist · names only, zero figures', short: 'Cloud · 0 figures', cls: 'cloud', ic: 'cloud' },
  rules: { label: 'Built-in rules · no AI', short: 'Rules', cls: 'neutral', ic: 'ruler' },
};
/** Always in every proof: the statement period and the masked account holder. */
const ALWAYS = new Set<ClaimId>(['period', 'account_holder']);
const HOLDER_BADGE = ['From statement header', 'header'] as const;
const BADGE = {
  verified: ['Verified', 'ok'], no_figures: ['Verified', 'ok'], mismatch: ['Corrected', 'warn'],
  leak: ['Identifier removed', 'bad'], unconfirmed: ['Unconfirmed', 'bad'], declared: ['Declared by me', 'declared'],
} as const;
const PRESET_IC: Record<RequesterId, string> = { landlord: 'home', lender: 'bank', employer: 'briefcase', custom: 'sparkle' };
const MODES: { id: Mode; label: string; sub: string; ic: string }[] = [
  { id: 'auto', label: 'Auto Hybrid', sub: 'Gemini Nano when ready, otherwise cloud assist with fact names only', ic: 'wand' },
  { id: 'device', label: 'On-Device Only', sub: 'Gemini Nano or built-in rules. Nothing leaves this device', ic: 'chip' },
  { id: 'rules', label: 'Offline Rules', sub: 'No AI and no network requests', ic: 'ruler' },
];

// ============================================================================================================
// Shell
// ============================================================================================================
function shell() {
  $('#root').innerHTML = `
<header class="top">
  <a class="brand" href="/" aria-label="TunzaSiri home">
    <span class="mark" aria-hidden="true">${icon('shield')}</span>
    <span class="brand-text"><b>TunzaSiri</b><small>Share the proof, not the statement</small></span>
  </a>
  <div class="top-right">
    <div id="status" class="status"><button type="button" class="ai-btn" id="aiSettings" aria-haspopup="dialog" aria-controls="aiDlg"><span id="statusPill" role="status" aria-live="polite"></span>${icon('sliders', 'ai-gear')}<span class="sr">AI settings</span></button></div>
    <button class="icon-btn" id="theme" aria-label="Switch between light and dark theme">${icon('moon', 'only-light')}${icon('sun', 'only-dark')}</button>
  </div>
</header>
<main id="main">
  <div id="builder">
  <section class="hero">
    <div class="hero-copy">
      <p class="eyebrow">Private by design · Built for M-Pesa</p>
      <h1>Share the proof,<br /><em>not your whole statement.</em></h1>
      <p class="lede">Landlords, lenders and employers ask for months of M-Pesa history, exposing everyone you pay. TunzaSiri reads your statement inside this browser tab and turns it into a short proof with only the facts they need. They scan it, and their phone re-checks every figure.</p>
      <div class="cta">
        <a class="btn primary big" href="#s1" id="ctaStart">${icon('shield')}<span>Build my proof</span></a>
        <button type="button" class="btn big" id="ctaDemo">${icon('file')}<span>Try with demo data</span></button>
      </div>
      <ul class="trust">
        <li>${icon('lock')}<span>Your statement never leaves this tab</span></li>
        <li>${icon('cloud')}<span>No figures go to the cloud</span></li>
        <li>${icon('ruler')}<span>Works on any phone, even offline</span></li>
      </ul>
    </div>
    <figure class="hero-proof" aria-labelledby="heroCap">
      <div id="heroProof" class="mini-proof" aria-busy="true"></div>
      <figcaption id="heroCap">A real proof, built from synthetic demo data.</figcaption>
    </figure>
  </section>

  <ol class="steps">
    <li class="card step" id="s1">
      <header><span class="num">1</span><div><h2>Who is asking?</h2><p class="hint" id="asks"></p></div></header>
      <div class="presets" role="radiogroup" aria-label="Who is asking for your statement">
        ${PRESETS.map((p) => `<button class="preset" role="radio" aria-checked="false" data-id="${p.id}">${icon(PRESET_IC[p.id])}<b>${p.label}</b><small lang="sw">${p.labelSw}</small></button>`).join('')}
      </div>
      <div class="fields">
        <label class="field" id="rentF"><span>Proposed monthly rent</span><div class="affix"><i>KES</i><input type="number" inputmode="numeric" min="0" step="500" id="rent" /></div></label>
        <label class="field" id="loanF"><span>Loan amount</span><div class="affix"><i>KES</i><input type="number" inputmode="numeric" min="0" step="500" id="loan" /></div></label>
        <label class="field" id="incF"><span>Main income <em>optional · declared</em></span><select id="incomeLabel"><option value="">Not stated</option>${(Object.keys(INCOME_LABELS) as IncomeLabel[]).map((k) => `<option value="${k}">${INCOME_LABELS[k].en}</option>`).join('')}</select></label>
        <label class="field" id="decF"><span>My monthly income <em>optional · declared</em></span><div class="affix"><i>KES</i><input type="number" inputmode="numeric" min="0" step="500" id="incomeDeclared" /></div></label>
        <label class="field grow"><span>What exactly did they ask for? <em>optional</em></span><input type="text" id="req" maxlength="300" autocomplete="off" placeholder="For example: 6 months of statements to confirm I can pay rent" /></label>
      </div>
      <fieldset class="rent-how" id="rentHow">
        <legend>How do you pay rent? <em>you confirm it, TunzaSiri never guesses</em></legend>
        <div class="opts">
          <label class="opt"><input type="radio" name="rentMode" value="mpesa" /><span class="dot" aria-hidden="true"></span><span><b>From my M-Pesa</b><small>I'll tick who I pay</small></span></label>
          <label class="opt"><input type="radio" name="rentMode" value="third_party" /><span class="dot" aria-hidden="true"></span><span><b>Paid for me</b><small>A sponsor, parent or employer pays it directly</small></span></label>
          <label class="opt"><input type="radio" name="rentMode" value="first_time" /><span class="dot" aria-hidden="true"></span><span><b>First-time renter</b><small>No rent history yet: show affordability</small></span></label>
        </div>
        <div class="rent-pick" id="rentPick" hidden></div>
      </fieldset>
    </li>

    <li class="card step" id="s2">
      <header><span class="num">2</span><div><h2>Your statement</h2><p class="hint">Your M-Pesa statement PDF from the M-PESA app, or your M-Pesa SMS. It stays in this tab.</p></div></header>
      <label class="drop" id="drop">
        <input type="file" id="pdf" accept="application/pdf,.pdf" />
        <span class="drop-ic">${icon('upload')}</span>
        <span class="drop-txt"><b>Drop your M-Pesa statement PDF</b><small>or tap to choose · read on this device, never uploaded</small></span>
      </label>
      <div class="pw-row" id="pwRow" hidden>
        <label class="field grow"><span>This PDF is locked. Enter its password (usually your ID number)</span><input type="password" id="pdfPw" autocomplete="off" /></label>
        <button class="btn" id="pwGo">Unlock</button>
      </div>
      <details class="paste" id="pasteBox">
        <summary>${icon('file')} Or paste SMS / statement text</summary>
        <label for="sms" class="sr">M-Pesa messages or statement text</label>
        <textarea id="sms" maxlength="${MAX_INPUT}" spellcheck="false" placeholder="Paste M-Pesa SMS messages or statement text here"></textarea>
      </details>
      <div class="chips">
        <span class="chips-label">Try it with synthetic data:</span>
        <button class="chip" id="demo">Demo SMS</button>
        <button class="chip" id="demoStmt">Demo statement</button>
        <button class="chip warnchip" id="tamper" title="Changes one salary amount so you can watch the balance check catch it">Try to fake it</button>
        <button class="chip ghost" id="clear">Clear</button>
      </div>
      <p class="loaded" id="loaded" role="status" aria-live="polite"></p>
      <div class="inc-opts" id="incOpts" hidden></div>
    </li>

    <li class="card step" id="s3">
      <header><span class="num">3</span><div><h2>Your proof</h2><p class="hint">Code computes and checks every figure. You choose what to share, then seal it.</p></div></header>
      <div class="build-row">
        <button class="btn primary big" id="build">${icon('shield')}<span>Build my proof</span></button>
        <p class="parsed" id="parsed" role="status" aria-live="polite"></p>
      </div>
      <p class="ai-note" id="aiNote"></p>
    </li>
  </ol>

  <section class="results" id="results" hidden>
    <div class="col-main">
      <div class="card proof-card-wrap">
        <div class="section-head"><h2 id="proofTitle">Choose what to share</h2><span id="draftState" class="state"></span></div>
        <div id="proofWrap"></div>
        <div id="sealBar" class="seal-bar"></div>
      </div>
    </div>
    <div class="col-side">
        <div class="card" id="shareCard" hidden>
        <div class="section-head"><h2>Share it</h2><span class="state ok">${icon('check')} Sealed</span></div>
        <div class="share">
          <div class="qr-wrap" id="qrWrap"></div>
          <div class="share-actions">
            <p class="hint">The recipient scans the code or opens the link. Their browser re-checks every figure against the Proof ID, offline. The proof is in the link's <code>#</code> part, which is never sent to any server.</p>
            <div class="btns">
              <button class="btn primary" id="nativeShare" hidden>${icon('share')}<span>Share…</span></button>
              <button class="btn" id="copyLink">${icon('copy')}<span>Copy link</span></button>
              <a class="btn" id="waLink" target="_blank" rel="noopener">${icon('chat')}<span>WhatsApp</span></a>
              <button class="btn" id="pdfOut">${icon('printer')}<span>Save PDF</span></button>
              <button class="btn" id="jsonOut">${icon('download')}<span>Proof file</span></button>
            </div>
            <p class="reg" id="reg" role="status" aria-live="polite"></p>
          </div>
        </div>
      </div>
      <div class="card" id="coverCard">
        <div class="section-head"><h2>Cover note</h2>
          <div class="inline"><label for="lang" class="sr">Language</label><select id="lang"><option value="en">English</option><option value="sw">Kiswahili</option></select>
          <button class="btn" id="cover">${icon('wand')}<span>Draft note</span></button></div>
        </div>
        <p class="hint">In English, AI writes the polite wording and your device fills in the verified facts, so the model never sees them. Kiswahili notes use wording written by people.</p>
        <details class="tech"><summary>How the note is built</summary><p class="hint">The model writes around three placeholders: <code>{PERIOD}</code>, <code>{CLAIMS_BULLETS}</code> and <code>{PROOF_ID}</code>. Your device swaps in the sealed facts and checks that every figure in the note matches the proof.</p></details>
        <div class="note-out" id="note" aria-live="polite" tabindex="0">Seal your proof, then draft a polite note to send with it.</div>
        <div class="row" id="noteSrc"></div>
      </div>
    </div>
    <details class="card how" id="howChecked">
      <summary><span class="how-ic" aria-hidden="true">${icon('shield')}</span><span><b>How it was checked</b><small>What AI saw, how each figure was computed, and what stayed on this device</small></span>${icon('arrow', 'how-chev')}</summary>
      <div class="how-grid">
        <section class="how-sec" aria-labelledby="ledgerTitle">
          <div class="section-head"><h3 id="ledgerTitle">Privacy ledger</h3><button class="linkbtn" id="payloadLink" type="button">${icon('eye')}<span>See exact payload</span></button></div>
          <div class="kpis" id="kpis"></div>
          <div id="ledger"></div>
        </section>
        <section class="how-sec" aria-labelledby="vlogTitle">
          <div class="section-head"><h3 id="vlogTitle">Verification log</h3></div>
          <div id="vlog"></div>
        </section>
        <section class="how-sec" aria-labelledby="keptTitle">
          <div class="section-head"><h3 id="keptTitle">Kept on this device</h3></div>
          <div id="kept" class="kept"></div>
        </section>
      </div>
    </details>
  </section>

  <section class="card recipient-check" id="verifySec">
    <div class="section-head"><h2>Received a TunzaSiri proof?</h2></div>
    <p class="hint">Paste the link or load the proof file. Your browser recomputes its SHA-256 fingerprint and compares it with the Proof ID.</p>
    <p class="hint small">Proofs come from the person who shared them: the share link or QR code, or the <b>Proof file</b> (.json) they downloaded under <b>Share it → Proof file</b>.</p>
    <label for="vin" class="sr">Proof link or file contents</label>
    <textarea id="vin" class="short" spellcheck="false" placeholder="https://tunzasiri.web.app/#v=…   or   {&quot;proof&quot;: …}"></textarea>
    <div class="row">
      <button class="btn" id="vbtn">${icon('shield')}<span>Check proof</span></button>
      <label class="btn ghost filebtn">${icon('file')}<span>Load proof file</span><input type="file" id="vfile" accept=".json,application/json,.pdf,application/pdf" /></label>
    </div>
    <div id="vout" role="status" aria-live="polite"></div>
  </section>
  </div>
  <div id="recipient" hidden></div>
</main>
<footer class="foot">
  <p>Parsing, verification and figures stay in your browser. Gemini Nano runs on-device where Chrome supports it; cloud assist (Firebase AI Logic) receives fact names only, never your figures, names or phone numbers. Cloud assist is for users 18+ outside the EEA, UK and Switzerland.</p>
  <p class="fine">M-PESA is a trademark of Safaricom PLC. TunzaSiri is an independent open-source project, not affiliated with or endorsed by Safaricom PLC. All demo data is synthetic. <a href="https://github.com/princenzmw/tunzasiri" target="_blank" rel="noopener">Source code</a></p>
</footer>
<dialog id="dlg" aria-labelledby="dlgTitle"><form method="dialog" id="dlgBody"></form></dialog>
<dialog id="aiDlg" class="ai-dlg" aria-labelledby="aiDlgTitle"><form method="dialog">
  <h2 id="aiDlgTitle">${icon('sliders')} AI settings</h2>
  <p class="fine">Code computes and checks every figure in every mode. AI only helps choose which facts to share and words the English cover note.</p>
  <div class="seg" role="radiogroup" aria-label="AI mode">
    ${MODES.map((m) => `<button type="button" class="seg-btn" role="radio" aria-checked="false" data-mode="${m.id}">${icon(m.ic)}<span><b>${m.label}</b><small>${m.sub}</small></span></button>`).join('')}
  </div>
  <div class="nano" id="nanoBox"></div>
  <p class="fine modenote">Cloud assist uses Google's Gemini API free tier, where people at Google may read prompts. That's why prompts hold fact names only: never amounts, names or phone numbers. For users 18+ outside the EEA, UK and Switzerland. Your choice is remembered on this device.</p>
  <div class="dlg-actions"><button type="button" class="btn ghost" id="payloadDlg">${icon('eye')}<span>See exact payload</span></button><button class="btn primary" value="ok">Done</button></div>
</form></dialog>
<div class="sticky-cta" id="stickyCta" hidden><button type="button" class="btn primary big" id="stickyBtn"></button></div>
<div class="toasts" id="toasts" aria-live="polite"></div>`;
}

// ============================================================================================================
// Small UI helpers
// ============================================================================================================
function toast(msg: string, kind = '') {
  const t = document.createElement('div');
  t.className = `toast ${kind}`; t.textContent = msg; t.setAttribute('role', 'status');
  $('#toasts').append(t);
  setTimeout(() => t.classList.add('out'), 2800);
  setTimeout(() => t.remove(), 3200);
}
/** Disable a button while its work runs. With a label, the button says what is happening ("Drafting…") instead of a bare spinner. */
async function busy(btn: HTMLButtonElement, fn: () => Promise<void>, label?: string) {
  if (btn.disabled) return;
  const span = btn.querySelector('span');
  const before = span?.textContent ?? '';
  btn.disabled = true; btn.setAttribute('aria-busy', 'true');
  if (label && span) { btn.classList.add('labelled-busy'); span.textContent = label; } else btn.classList.add('loading');
  try { await fn(); } catch (e) { console.error(e); toast('Something went wrong. Your data stayed on this device.', 'bad'); }
  finally { btn.disabled = false; btn.classList.remove('loading', 'labelled-busy'); btn.removeAttribute('aria-busy'); if (label && span) span.textContent = before; }
}
function dialog(html: string): Promise<string> {
  const d = $<HTMLDialogElement>('#dlg');
  $('#dlgBody').innerHTML = html;
  return new Promise((res) => {
    d.onclose = () => res(d.returnValue || 'cancel');
    d.returnValue = '';
    d.showModal();
    d.querySelector<HTMLButtonElement>('[autofocus]')?.focus();
  });
}
const fmtBytes = (b: number) => (b < 1024 ? `${b} B` : `${(b / 1024).toFixed(1)} KB`);
function setTheme(t?: string) {
  const cur = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const next = t ?? (cur === 'dark' ? 'light' : 'dark');
  document.documentElement.dataset.theme = next;
  store.set('theme', next);
}

// ============================================================================================================
// Status, mode, Nano
// ============================================================================================================
const nanoReady = () => nano === 'available' && configured && !simulatedNoNano;
const route = () => {
  const r = initModels(flags, mode, simulatedNoNano ? 'unavailable' : nano);
  // No network and no Nano: skip straight to rules instead of waiting for a cloud timeout.
  if (r === InferenceMode.ONLY_IN_CLOUD && !navigator.onLine) return undefined;
  return r;
};

function routeLabel(): { text: string; short: string; cls: string; ic: string } {
  if (mode === 'rules') return { text: 'Offline rules', short: 'Offline', cls: 'neutral', ic: 'ruler' };
  if (!configured) return { text: 'Offline rules', short: 'Offline', cls: 'neutral', ic: 'ruler' };
  if (nanoReady()) return { text: 'Private AI on this device', short: 'On-device', cls: 'ok', ic: 'chip' };
  if (mode === 'device') return { text: 'Offline rules', short: 'Offline', cls: 'neutral', ic: 'ruler' };
  return { text: 'Cloud assist (no figures)', short: '0 figures', cls: 'cloud', ic: 'cloud' };
}

function setStatus() {
  const r = routeLabel();
  $('#statusPill').innerHTML = `<span class="pill ${r.cls}" title="${esc(r.text)}">${icon(r.ic)}<span class="long">${esc(r.text)}</span><span class="short" aria-hidden="true">${esc(r.short)}</span></span>`;
  $$('.seg-btn').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === mode)));
  renderNano();
}

function renderNano() {
  const box = $('#nanoBox');
  const sim = simulatedNoNano ? ' <em>(simulated for demo)</em>' : '';
  let html = '';
  if (nanoReady()) {
    const w = nanoWarmState();
    const warmLine = mode === 'rules' ? '' : w === 'warming' ? ' Loading the model into memory (first run only)…' : w === 'warm' ? ' Model loaded in memory.' : '';
    html = `<div class="nano-card ok">${icon('chip')}<div><b>Gemini Nano is ready on this device.</b><small>${mode === 'rules' ? 'Offline Rules: AI is switched off.' : 'Fact picking and English cover notes run privately on your device.'}${warmLine}</small></div></div>`;
  } else if (!simulatedNoNano && (nano === 'downloadable' || nano === 'downloading' || downloading)) {
    html = `<div class="nano-card">${icon('chip')}<div><b>Gemini Nano can run on this device.</b><small>One-time download of several GB (cached once by Chrome), in the background. You can build your proof right now; it switches to on-device when ready.</small>
      <div class="progress" id="nanoProg" ${downloading ? '' : 'hidden'}><span style="width:0%"></span></div></div>
      <button class="btn" id="nanoDl" ${downloading ? 'disabled' : ''}>${icon('download')}<span>${downloading ? 'Downloading…' : 'Download Nano'}</span></button></div>`;
  } else if (nano === 'checking') {
    html = `<div class="nano-card muted">${icon('chip')}<div><b>Checking for on-device AI…</b></div></div>`;
  } else {
    const why = mode === 'device'
      ? 'On-device only: TunzaSiri will use its built-in rules here. Every figure is still verified.'
      : mode === 'rules'
        ? 'Offline mode: no AI is used. Every figure is still verified.'
        : configured ? 'Cloud assist picks facts from their names only. Your figures stay here.' : 'Using built-in rules.';
    html = `<div class="nano-card muted">${icon('chip')}<div><b>On-device AI isn't available in this browser${sim}.</b><small>${why} Gemini Nano needs desktop Chrome on a capable computer; phones and other browsers use cloud assist or Offline Rules.</small></div></div>`;
  }
  box.innerHTML = html;
  // One plain line beside Build: who will choose the facts. The full explanation lives in AI settings.
  const canGet = !simulatedNoNano && (nano === 'downloadable' || nano === 'downloading' || downloading);
  const who = mode === 'rules' || !configured ? 'Built-in rules choose the facts. No AI, nothing sent.'
    : nanoReady() ? 'Gemini Nano on this device helps choose the facts.'
      : mode === 'device' ? 'Built-in rules choose the facts. Nothing leaves this device.'
        : 'Cloud assist helps choose the facts from their names only. Your figures stay here.';
  $('#aiNote').innerHTML = `${icon(SRC[mode === 'rules' || !configured || (mode === 'device' && !nanoReady()) ? 'rules' : nanoReady() ? 'on_device' : 'in_cloud'].ic)}<span>${who}${canGet && mode !== 'rules' ? ' Gemini Nano can also run on this device.' : ''} <button type="button" class="linkbtn" data-ai-open>${canGet && mode !== 'rules' ? 'Set it up' : 'Change'}</button></span>`;
  $$('[data-ai-open]').forEach((b) => (b.onclick = openAiSettings));
  const dl = document.querySelector<HTMLButtonElement>('#nanoDl');
  if (dl) dl.onclick = startNanoDownload;
}

function startNanoDownload() {
  if (downloading) return;
  downloading = true; renderNano();
  // Never awaited by build(): proofs keep working while the model downloads.
  void downloadNano(flags, (p) => {
    const bar = document.querySelector<HTMLElement>('#nanoProg');
    if (bar) { bar.hidden = false; (bar.firstElementChild as HTMLElement).style.width = `${Math.round(p * 100)}%`; }
  }).then((s) => {
    downloading = false; nano = s;
    toast(s === 'available' ? 'Gemini Nano is ready. Fact picking now runs on this device.' : 'Nano download paused. TunzaSiri keeps working without it.');
    setStatus();
  });
}

let flagsPromise: Promise<Flags> | undefined;
/** Firebase is only touched when an online feature is needed: Offline Rules never loads it (0 outbound requests). */
function ensureFlags(): Promise<Flags> {
  return (flagsPromise ??= loadFlags().then((f) => { flags = f; return f; }));
}
const online = () => configured && mode !== 'rules';
/** Only Auto Hybrid ever talks to the cloud for AI; Offline Rules and On-Device Only load no cloud config at all. */
const cloudAI = () => configured && mode === 'auto';

function setMode(m: Mode) {
  mode = m; store.set('mode', m); setStatus();
  if (m === 'auto') { void ensureFlags(); if (!nanoReady()) void cloudReady(); }
  if (m !== 'rules' && nanoReady()) void warmNano();
}

/** The exact text/JSON the current settings would send to cloud assist. Nothing in rules/device-only mode. */
function showPayload() {
  const facts = (all.length ? all : CLAIMS.map((c) => ({ id: c.id }))).filter((c) => !USER_CONFIRMED.has(c.id)) as ClaimValue[];
  const input: PickInput = { requester: preset().label, request: $<HTMLInputElement>('#req').value.trim(), facts, typical: (typicalNow.length ? typicalNow : preset().claims).filter((id) => !USER_CONFIRMED.has(id)), sendRequest: requester === 'custom' };
  const none = mode === 'rules' ? 'Offline Rules: nothing is sent anywhere. Zero network requests.'
    : mode === 'device' ? 'On-Device Only: nothing leaves this device. If Gemini Nano is not ready, built-in rules are used.' : '';
  const ci: CoverInput = { requester: preset().label.toLowerCase(), lang: $<HTMLSelectElement>('#lang').value as Lang, period: '', hash: '', claims: [] };
  void dialog(`<h2 id="dlgTitle">${icon('eye')} Exact payload</h2>
    ${none ? `<p>${esc(none)}</p>` : `<p>When cloud assist is used, this is <b>everything</b> it receives. Fact names and descriptions only: no KES figures, no values, no names.</p>
    <p class="fine">Choosing facts</p><pre class="payload">${esc(JSON.stringify(pickPayload(input), null, 2))}</pre>
    <p class="fine">Cover note (your device fills the placeholders afterwards)</p><pre class="payload">${esc(JSON.stringify(coverPayload(ci), null, 2))}</pre>`}
    <div class="dlg-actions"><button class="btn primary" value="ok" autofocus>Close</button></div>`);
}

// ============================================================================================================
// Requester and evidence
// ============================================================================================================
function setRequester(id: RequesterId) {
  requester = id;
  $$('.preset').forEach((b) => { const on = b.dataset.id === id; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
  $('#asks').textContent = preset().asks;
  $('#rentF').hidden = id !== 'landlord';
  $('#loanF').hidden = id !== 'lender';
  $('#rentHow').hidden = id !== 'landlord';
  $('#incF').hidden = id === 'custom';
  $('#decF').hidden = id === 'custom';
  const reqPlaceholders: Record<RequesterId, string> = {
    landlord: 'For example: 6 months of statements to confirm I can pay rent',
    lender: 'For example: 6 months of statements for a SACCO loan',
    employer: 'For example: 3 months of income history for HR',
    custom: 'For example: 3 months of regular income',
  };
  $<HTMLInputElement>('#req').placeholder = reqPlaceholders[id];
}

/** Mask a counterparty for the on-screen picker: first word and initials ("SAMUEL N."). Shown only on this device. */
function mask(name: string): string {
  const w = name.replace(/[^\p{L}\p{N}&' .-]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  if (!w.length) return 'Unnamed';
  return [w[0], ...w.slice(1, 3).map((x) => x[0] + '.')].join(' ');
}

/** The recurring recipients the user may tick as rent. Names stay on screen only; the proof gets months and a rounded amount. */
function renderRentPick() {
  const box = $('#rentPick');
  box.hidden = rentMode !== 'mpesa';
  if (rentMode !== 'mpesa') return;
  const t = parseAny($<HTMLTextAreaElement>('#sms').value.slice(0, MAX_INPUT));
  if (!t.length) { box.innerHTML = `<p class="hint">${icon('info')} Add your statement in step 2. The people and Pay Bills you pay every month will appear here to tick.</p>`; return; }
  const per = statementPeriod($<HTMLTextAreaElement>('#sms').value);
  const full = fullMonths(t, per?.from, per?.to).full, total = full.length;
  const list = recurringRecipients(t, num('#rent'), full).slice(0, 6);
  const valid = new Set(list.map((r) => r.key));
  rentParties = new Set([...rentParties].filter((k) => valid.has(k)));
  const kind = (k: string) => (k === 'paybill' ? 'Pay Bill' : k === 'till' ? 'Till' : 'Person');
  box.innerHTML = list.length
    ? `<p class="hint">Tick who you pay rent to. Names stay on this device; the proof says only "the same recipient (chosen by me)".</p>
      <ul class="picks">${list.map((r) => `<li><label class="pick"><input type="checkbox" value="${esc(r.key)}" ${rentParties.has(r.key) ? 'checked' : ''} /><span class="box" aria-hidden="true"></span><span><b>${esc(mask(r.party))}</b><small>${kind(r.kind)} · about ${kes(Math.round(r.typical / 100) * 100)} · ${r.months} of ${total} months</small></span></label></li>`).join('')}</ul>`
    : `<p class="hint">${icon('info')} No payment repeats across months in this statement. If someone else pays your rent, choose "Paid for me".</p>`;
  box.querySelectorAll<HTMLInputElement>('input[type=checkbox]').forEach((cb) => (cb.onchange = () => { if (cb.checked) rentParties.add(cb.value); else rentParties.delete(cb.value); rebuildIfShown(); }));
}

/** Regular income is counted by default; one-off payments, money from people, deposits and bank transfers only if the user says so. */
function renderIncOpts(t: Txn[]) {
  const self = t.filter((x) => x.direction === 'in' && catOf(x) === 'self_in');
  const dep = self.filter((x) => x.kind === 'deposit').length, bank = self.length - dep;
  const fm = fullMonths(t), inc = incomeBreakdown(t, fm.full, fm.all, { txns: t });
  const sum = (a: number[]) => Math.round(a.reduce((x, y) => x + y, 0) / 100) * 100;
  const one = sum(inc.oneOff), ppl = sum(inc.people);
  const box = $('#incOpts');
  const was = { d: !!document.querySelector<HTMLInputElement>('#countDep')?.checked, b: !!document.querySelector<HTMLInputElement>('#countBank')?.checked, p: !!document.querySelector<HTMLInputElement>('#countPeople')?.checked, o: !!document.querySelector<HTMLInputElement>('#countOneOff')?.checked };
  box.hidden = !t.length;
  box.innerHTML = `<p class="fine inc-rule">${icon('info')} Regular income counts only payers who paid you in at least 6 of every 10 full months, with steady amounts. One-off payments and money from people are shown apart and count only if you tick them below.</p>
    ${one ? `<label class="pick sm"><input type="checkbox" id="countOneOff" ${was.o ? 'checked' : ''} /><span class="box" aria-hidden="true"></span><span>Also count one-off business payments (${kes(one)} in total)</span></label>` : ''}
    ${ppl ? `<label class="pick sm"><input type="checkbox" id="countPeople" ${was.p ? 'checked' : ''} /><span class="box" aria-hidden="true"></span><span>Also count money from people (${kes(ppl)} in total, net of what I sent to people)</span></label><small class="fine">Off by default: money from friends and family often passes straight through, for example to buy something for them.</small>` : ''}
    ${dep ? `<label class="pick sm"><input type="checkbox" id="countDep" ${was.d ? 'checked' : ''} /><span class="box" aria-hidden="true"></span><span>Count my ${dep} cash deposit${dep > 1 ? 's' : ''} at agents as income</span></label>` : ''}
    ${bank ? `<label class="pick sm"><input type="checkbox" id="countBank" ${was.b ? 'checked' : ''} /><span class="box" aria-hidden="true"></span><span>Count ${bank} transfer${bank > 1 ? 's' : ''} from banks as income</span></label>` : ''}
    <small class="fine">${dep || bank ? 'Deposits and bank transfers are off by default: they are often your own money moving. ' : ''}Loans (Fuliza, M-Shwari, KCB M-Pesa, Hustler Fund), savings withdrawals, betting winnings and reversals never count as income.</small>`;
  box.querySelectorAll<HTMLInputElement>('input').forEach((cb) => (cb.onchange = rebuildIfShown));
}

const rebuildIfShown = () => { if (!$('#results').hidden && txns.length && !sealed) void build(true); };

function loadText(text: string, label: string) {
  $<HTMLTextAreaElement>('#sms').value = text;
  const t = parseAny(text.slice(0, MAX_INPUT));
  $('#loaded').innerHTML = t.length
    ? `${icon('check')} <b>${esc(label)}</b> · ${t.length} transactions across ${months(t).length} months, kept on this device`
    : text.trim() ? `${icon('alert')} No M-Pesa transactions recognised yet. Check the format.` : '';
  $('#loaded').className = `loaded ${t.length ? 'ok' : 'warn'}`;
  renderIncOpts(t);
  renderRentPick();
}

async function readPdf(file: File, password?: string) {
  const { pdfText, NeedsPassword } = await import('./lib/pdf');
  try {
    const t = await pdfText(file, password);
    layoutStats = (await import('./lib/pdf')).lastLayout as Record<string, unknown> | undefined;
    loadText(t, file.name);
    $('#pwRow').hidden = true;
    pendingPdf = undefined;
  } catch (err) {
    if (err instanceof NeedsPassword) {
      pendingPdf = file;
      $('#pwRow').hidden = false;
      $<HTMLInputElement>('#pdfPw').focus();
      if (err.message === 'wrong') toast('That password did not open the PDF.', 'warn');
    } else toast('Could not read that PDF. Try pasting the text instead.', 'warn');
  } finally { $<HTMLInputElement>('#pdfPw').value = ''; }
}
let pendingPdf: File | undefined;

// ============================================================================================================
// Build (draft) → toggle facts → seal
// ============================================================================================================
const num = (sel: string) => Math.max(0, Number($<HTMLInputElement>(sel).value) || 0) || undefined;

async function build(quiet = false) {
  const seq = ++buildSeq;
  const text = $<HTMLTextAreaElement>('#sms').value.slice(0, MAX_INPUT);
  txns = parseAny(text);
  chain = balanceChain(txns);
  const smsN = txns.filter((t) => t.source === 'sms').length;
  if (!txns.length) {
    $('#parsed').innerHTML = `${icon('alert')} Add your statement first: drop the PDF, paste the text, or try a demo.`;
    $('#parsed').className = 'parsed warn';
    return;
  }
  const bk = breakKind(chain.breaks.length, chain.checked);
  $('#parsed').innerHTML = `${txns.length} transactions (${smsN} SMS, ${txns.length - smsN} statement rows) · ${months(txns).length} months · ` +
    (bk === 'unread' ? `<span class="badge warn">${icon('alert')} Could not fully read ${chain.breaks.length} row${chain.breaks.length > 1 ? 's' : ''}</span>`
      : bk === 'edited' ? `<span class="badge bad">${icon('alert')} Balance chain broken at ${chain.breaks.length} point(s)</span>` : `<span class="badge ok">${icon('check')} Balance chain intact</span>`);
  // Account holder: masked on this device from the statement header; SMS carry no header.
  holder = txns.some((t) => t.source !== 'sms') ? holderFromText(text) : { source: 'sms' };
  if (holder.source !== 'sms' && (!holder.name || !holder.phone))
    $('#parsed').innerHTML += ` <span class="badge warn">${icon('alert')} Statement header: ${!holder.name && !holder.phone ? 'account holder name and phone' : !holder.name ? 'account holder name' : 'mobile number'} not found</span>`;
  $('#parsed').className = 'parsed';

  const period = statementPeriod(text);
  const ctx: Ctx = {
    txns, rentKES: num('#rent'), loanKES: num('#loan'), from: period?.from, to: period?.to,
    rentMode: requester === 'landlord' ? rentMode : undefined, rentParties: [...rentParties],
    incomeLabel: requester === 'custom' ? undefined : normIncomeLabel($<HTMLSelectElement>('#incomeLabel').value),
    countDeposits: !!document.querySelector<HTMLInputElement>('#countDep')?.checked, countBank: !!document.querySelector<HTMLInputElement>('#countBank')?.checked,
    countPeople: !!document.querySelector<HTMLInputElement>('#countPeople')?.checked,
    countOneOff: !!document.querySelector<HTMLInputElement>('#countOneOff')?.checked,
    declaredIncome: requester === 'custom' ? undefined : num('#incomeDeclared') || undefined,
    holder,
  };
  const req = $<HTMLInputElement>('#req').value.trim();
  all = computeAll(CLAIMS.map((c) => c.id), ctx);
  const have0 = new Set(all.map((c) => c.id));
  // A cushion that rounds to nothing says little: it stays available under "more facts" but is not pre-ticked.
  const thin = (id: ClaimId) => id === 'min_end_balance' && (all.find((c) => c.id === id)?.value ?? 0) < 500;
  typicalNow = typicalFor(requester, ctx).filter((id) => have0.has(id) && !thin(id));
  // The AI sees fact names only, and never the user-confirmed ones (rent recipient, declared facts): those are the user's call.
  const aiFacts = all.filter((c) => !USER_CONFIRMED.has(c.id) && c.id !== 'account_holder'); // the holder is always sealed, never an AI choice
  const aiTypical = typicalNow.filter((id) => !USER_CONFIRMED.has(id));
  const confirmed = typicalNow.filter((id) => USER_CONFIRMED.has(id));
  ids = identifiers(txns);
  reasons = new Map(); withheld = []; pickNote = ''; coreNote = '';
  let picked: ClaimId[] | undefined;

  if (mode !== 'rules' && configured) await loadSdk().catch(() => undefined);
  const r = mode === 'rules' ? undefined : route();
  if (r !== undefined && configured) {
    const input: PickInput = { requester: preset().label, request: req, facts: aiFacts, typical: aiTypical, sendRequest: requester === 'custom' };
    let allowRequest = true;
    if (r !== InferenceMode.ONLY_ON_DEVICE && input.sendRequest && scrubRequest(req) && !cloudRequestOk) allowRequest = await confirmRequest(input);
    if (!allowRequest) input.request = '';
    const onDevice = r !== InferenceMode.ONLY_IN_CLOUD;
    const coldNano = onDevice && nanoWarmState() !== 'warm';
    const parsedHtml = $('#parsed').innerHTML;
    const t0 = performance.now();
    const key = JSON.stringify([requester, input.request, input.sendRequest, aiFacts.map((c) => c.id), aiTypical, r]);
    const cached = pickCache?.key === key ? pickCache.res : undefined;
    let res = cached;
    if (!cached) {
      const where = onDevice ? 'on-device' : 'with cloud assist (no figures)';
      const last = Number(store.get(onDevice ? 'pickMsDevice' : 'pickMsCloud')) || 0;
      const est = coldNano ? Math.round(firstBudget() / 1000) : last ? Math.max(2, Math.round(last / 1000)) : onDevice ? 15 : 5;
      const sub = coldNano ? `The first run loads Gemini Nano into memory. Built-in rules take over if it takes longer.` : onDevice ? 'Gemini Nano is reading the fact names. Built-in rules take over if it stalls.' : 'Built-in rules take over if the cloud is slow.';
      $('#parsed').innerHTML = `<span class="working"><span class="dot-spin" aria-hidden="true"></span> Picking facts ${where}… (~${est} s) <b class="mono" id="pickProg">0 s</b><small>${sub}</small></span>`;
      const tick = setInterval(() => { const el = document.getElementById('pickProg'); if (el && !el.dataset.words) el.textContent = `${Math.round((performance.now() - t0) / 1000)} s`; }, 500);
      res = await pickClaims(input, (chars) => { const el = document.getElementById('pickProg'); if (el) { el.dataset.words = '1'; el.textContent = `${Math.round((performance.now() - t0) / 1000)} s · writing (${chars} chars)`; } });
      clearInterval(tick);
      $('#parsed').innerHTML = parsedHtml;
      if (res) { pickCache = { key, res }; store.set(res.source === 'on_device' ? 'pickMsDevice' : 'pickMsCloud', String(Math.round(res.ms))); }
    }
    if (seq !== buildSeq) return;
    if (res) {
      // The AI refines the requester's preset; it may add facts, but never thins out the core.
      const aiIds = res.value.claims.map((c) => c.id);
      const merged = withCore(aiIds, coreFacts(requester, aiTypical), aiFacts.map((c) => c.id));
      picked = merged.ids;
      if (merged.added.length) {
        const name = (id: ClaimId) => all.find((c) => c.id === id)?.label ?? id;
        const who = res.source === 'on_device' ? 'Gemini Nano' : 'Cloud assist';
        coreNote = `${who} chose ${aiIds.map(name).join(', ') || 'no facts'}; core ${preset().label.toLowerCase()} facts kept: ${merged.added.map(name).join(', ')}.`;
        const addedSet = new Set(merged.added.map(name).map((x) => x.toLowerCase()));
        res.value.withheld = res.value.withheld.filter((w) => !addedSet.has(w.toLowerCase()));
      }
      res.value.claims.forEach((c) => c.reason && reasons.set(c.id, humanize(c.reason)));
      withheld = [...res.value.withheld];
      pickSource = res.source;
      if (cached) ledger.push({ step: 'Choose facts', source: res.source, ms: 0, bytes: 0, note: 'Reused the earlier pick (same request and facts): no new AI call' });
      else ledger.push({ step: 'Choose facts', source: res.source, ms: res.ms, bytes: res.source === 'in_cloud' ? res.bytes : 0, payload: res.payload, note: coreNote || undefined });
    } else {
      pickNote = lastAIError;
      // A failed cloud call may still have transmitted its payload: show it, never hide it.
      const attempted = r !== InferenceMode.ONLY_ON_DEVICE ? JSON.stringify(pickPayload(input), null, 2) : undefined;
      ledger.push({ step: 'Choose facts', source: 'rules', ms: lastAttemptMs, bytes: 0, attempted, note: lastAIError ? `AI unavailable (${lastAIError}), used rules` : 'used rules' });
    }
  } else {
    ledger.push({ step: 'Choose facts', source: 'rules', ms: 0, bytes: 0, note: mode === 'rules' ? 'Offline mode' : 'No on-device AI' });
  }
  if (!picked) {
    picked = requester === 'custom' ? rulesPick(req, ctx.rentKES) : aiTypical;
    pickSource = 'rules';
  }
  picked = [...picked, ...confirmed];
  const have = new Set(all.map((c) => c.id));
  aiPicked = new Set(picked.filter((id) => have.has(id)));
  selected = new Set(['period', 'account_holder', ...aiPicked].filter((id) => have.has(id as ClaimId)) as ClaimId[]);
  if (!withheld.length) withheld = ['who you send money to and receive it from', 'individual transactions and dates', 'health, faith and personal spending'];
  sealed = false;
  $('#results').hidden = false;
  $('#shareCard').hidden = true;
  await refreshDraft();
  renderLog(); renderLedger(); renderKept();
  resetCover();
  diagRedraw?.();
  if (!quiet) $('#results').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}

async function confirmRequest(input: PickInput): Promise<boolean> {
  const p = pickPayload(input);
  const v = await dialog(`
    <h2 id="dlgTitle">${icon('eye')} Send this to cloud assist?</h2>
    <p>Gemini Nano isn't available here, so cloud assist will help choose facts. This is <b>exactly</b> what it receives: your request with numbers, phones and emails removed, plus fact names. No figures.</p>
    <pre class="payload">${esc(JSON.stringify(p, null, 2))}</pre>
    <div class="dlg-actions"><button class="btn ghost" value="no">Leave out my request</button><button class="btn primary" value="yes" autofocus>Send names only</button></div>`);
  if (v === 'yes') cloudRequestOk = true;
  return v === 'yes';
}

async function refreshDraft() {
  const byId = new Map(all.map((c) => [c.id, c] as [ClaimId, ClaimValue]));
  const order = [...selected].sort((a, b) => CLAIMS.findIndex((c) => c.id === a) - CLAIMS.findIndex((c) => c.id === b));
  checked = markUnconfirmed(order.filter((id) => byId.has(id)).map((id) => checkSentence(byId.get(id)!, '', ids)), chain.breaks);
  const salt = store.get('salt') ?? crypto.getRandomValues(new Uint32Array(4)).join('-');
  store.set('salt', salt);
  const p: Proof = {
    v: 1, app: 'TunzaSiri',
    requester: { type: requester, label: preset().label },
    issued: new Date().toISOString().slice(0, 10),
    claims: checked.map((c) => ({ id: c.claim.id, label: c.claim.label, value: c.claim.value, unit: c.claim.unit, text: c.final, badge: c.badge === 'no_figures' ? 'verified' : c.badge })),
    integrity: { transactions: txns.length, chainChecked: chain.checked, chainBreaks: chain.breaks.length },
    sourceCommitment: await commit(txns, salt),
  };
  proof = p;
  hash = await proofHash(p);
  renderProof();
}

function renderProof() {
  if (!proof) return;
  const warned = proof.integrity.chainBreaks > 0;
  const bk = breakKind(proof.integrity.chainBreaks, proof.integrity.chainChecked);
  const extra = [...selected].filter((id) => !ALWAYS.has(id) && !aiPicked.has(id) && !typicalNow.includes(id));
  $('#proofTitle').textContent = sealed ? 'Your sealed proof' : 'Choose what to share';
  $('#draftState').innerHTML = sealed ? `${icon('lock')} Sealed` : 'Draft · choose what to share';
  $('#draftState').className = `state ${sealed ? 'ok' : ''}`;
  const why = groupReasons(reasons, CLAIMS.filter((d) => selected.has(d.id)).map((d) => d.id));
  const row = (d: (typeof CLAIMS)[number]) => {
    const v = all.find((c) => c.id === d.id);
    const on = selected.has(d.id);
    const c = checked.find((x) => x.claim.id === d.id);
    if (!v) {
      const hint = d.needs === 'rentKES' ? 'Enter the proposed rent in step 1 to add this'
        : d.id === 'rent_paid' ? (requester === 'landlord' ? 'Choose "From my M-Pesa" in step 1 and tick who you pay' : 'Only for a landlord, after you tick who you pay')
        : d.id === 'rent_declared' ? (requester === 'landlord' ? 'Choose "Paid for me" in step 1 to add this' : 'Only for a landlord')
        : d.id === 'income_declared' ? (requester === 'custom' ? 'Not used for this requester' : 'Enter your monthly income in step 1 to add this')
        : d.id === 'other_income' ? 'No one-off payments or money from people in this statement'
        : d.id === 'income_source' ? (requester === 'custom' ? 'Not used for this requester' : 'Choose your main income in step 1 to add this')
        : 'Not found in this statement';
      return `<li class="fact off disabled"><label><input type="checkbox" disabled /><span class="box" aria-hidden="true"></span><span class="fact-txt"><small>${esc(d.label)}</small><span class="muted">${hint}</span></span></label></li>`;
    }
    const badge = d.id === 'account_holder' ? (/as printed/.test(v.display) ? HOLDER_BADGE : undefined) : c ? BADGE[c.badge] : undefined;
    const locked = ALWAYS.has(d.id);
    const reason = why.per.get(d.id);
    return `<li class="fact ${on ? 'on' : 'off'}"><label>
      ${sealed ? '' : `<input type="checkbox" data-claim="${d.id}" ${on ? 'checked' : ''} ${locked ? 'disabled' : ''}  />`}
      ${sealed ? `<span class="tick" aria-hidden="true">${icon('check')}</span>` : '<span class="box" aria-hidden="true"></span>'}
      <span class="fact-txt" id="fx-${d.id}"><small>${esc(d.label)}${locked && !sealed ? ' · always included' : ''}</small>
      <span class="val">${esc(c?.final ?? v.display)}</span>
      ${reason && on && !sealed ? `<span class="why">${icon('wand')} ${esc(reason)}</span>` : ''}</span>
      ${on && badge ? `<span class="badge ${badge[1]}">${badge[0]}</span>` : ''}
    </label></li>`;
  };
  const shared = CLAIMS.filter((d) => selected.has(d.id));
  const others = CLAIMS.filter((d) => !selected.has(d.id));
  const rows = shared.map(row).join('') + (sealed || !others.length ? '' :
    `<li class="more-wrap"><details class="more" ${moreOpen ? 'open' : ''}><summary>${icon('eye')} <span>${others.length} more fact${others.length > 1 ? 's' : ''} you could add</span><small>not shared</small></summary><ul class="facts">${others.map(row).join('')}</ul></details></li>`);
  $('#proofWrap').innerHTML = `
  <article class="proof ${sealed ? 'sealed' : 'draft'} ${warned ? 'warned' : ''}" id="proofCard" aria-label="Proof card">
    <header class="proof-head">
      <div><span class="mark sm" aria-hidden="true">${icon('shield')}</span>
        <div><b>${bk === 'unread' ? 'Financial summary · partly read' : warned ? 'Financial summary · integrity warning' : 'Verified financial summary'}</b><small>For ${esc(proof.requester.label)} · issued ${proof.issued}</small></div></div>
      <span class="stamp ${warned ? 'bad' : sealed ? 'ok' : ''}">${bk === 'unread' ? 'Partly read' : warned ? 'Warning' : sealed ? 'Sealed' : 'Draft'}</span>
    </header>
    ${why.shared && !sealed ? `<p class="why why-all">${icon('wand')} <span><b>Why these:</b> ${esc(why.shared)}</span></p>` : ''}
    <ul class="facts">${rows}</ul>
    ${extra.length && !sealed ? `<p class="callout warn" role="status">${icon('alert')} <span><b>This includes more than a ${esc(preset().label.toLowerCase())} usually needs</b> (${extra.length} extra fact${extra.length > 1 ? 's' : ''}). Share only what they asked for.</span></p>` : ''}
    <p class="withheld"><b>Deliberately not shared:</b> ${withheldLabels(withheld, selected, all.map((c) => c.id)).map(esc).join(' · ')}</p>
    <p class="integ ${warned ? 'bad' : ''}">${bk === 'unread' ? `${icon('alert')} Could not fully read ${proof.integrity.chainBreaks} row(s) of this statement: a limit of TunzaSiri's reader, not a sign of editing. Figures that use those rows are marked Unconfirmed.` : warned ? `${icon('alert')} ${proof.integrity.chainBreaks} balance-chain break(s): an amount in the source doesn't add up. Figures from the affected months are marked Unconfirmed.` : `${icon('check')} Balance chain intact across ${proof.integrity.transactions} transactions. Every figure recomputed by code.`}</p>
    <footer class="proof-foot">
      <div><small>${sealed ? 'Proof ID' : 'Draft ID · changes as you tick'}</small><b class="mono" id="proofId">${shortHash(hash)}</b></div>
      <div class="qr-print" id="qrPrint"></div>
    </footer>
    <p class="fine">Checked with TunzaSiri · tunzasiri.web.app. Not affiliated with Safaricom PLC.</p>
  </article>`;
  const more = document.querySelector<HTMLDetailsElement>('#proofCard details.more');
  if (more) more.ontoggle = () => { moreOpen = more.open; };
  $$<HTMLInputElement>('#proofCard input[data-claim]').forEach((cb) => (cb.onchange = async () => {
    const id = cb.dataset.claim as ClaimId;
    if (cb.checked) selected.add(id); else selected.delete(id);
    await refreshDraft();
    renderKept();
    document.querySelector<HTMLInputElement>(`#proofCard input[data-claim="${id}"]`)?.focus();
  }));
  $('#sealBar').innerHTML = sealed
    ? `<button class="btn ghost" id="unseal">${icon('x')}<span>Change facts (new Proof ID)</span></button>`
    : `<button class="btn primary big" id="seal">${icon('lock')}<span>Seal &amp; share ${selected.size} fact${selected.size > 1 ? 's' : ''}</span></button><span class="hint">Sealing fixes the Proof ID. The registry stores only its hash.</span>`;
  const s = document.querySelector<HTMLButtonElement>('#seal');
  if (s) s.onclick = () => busy(s, seal);
  const u = document.querySelector<HTMLButtonElement>('#unseal');
  if (u) u.onclick = () => { sealed = false; $('#shareCard').hidden = true; renderProof(); resetCover(); };
  if (sealed) void renderQr();
}

async function seal() {
  if (!proof) return;
  sealed = true;
  renderProof();
  $('#shareCard').hidden = false;
  $('#cover').removeAttribute('disabled');
  $('#note').textContent = 'Draft a polite note to send with your proof.';
  coverText = '';
  await renderQr();
  $('#shareCard').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest' });
  // The registry is a bonus, never a gate: it runs in the background and the proof is already usable.
  const regEl = $('#reg');
  if (!configured) { regEl.textContent = 'Offline: the proof still verifies from its link.'; return; }
  if (mode === 'rules') { regEl.textContent = 'Offline Rules: nothing was sent. The proof still verifies from its link.'; return; }
  regEl.textContent = 'Registering the Proof ID (hash only)…';
  const h = hash, p = proof;
  void registerProof(h, { requester, claims: p.claims.length, issued: p.issued }).then((res) => {
    if (h !== hash || !sealed) return;
    $('#reg').innerHTML = res.status === 'created' ? `${icon('check')} Registered: the recipient can see it was issued on ${esc(res.issued ?? p.issued)}. Only the hash is stored.`
      : res.status === 'exists' ? `${icon('check')} Already registered since ${esc(res.issued ?? p.issued)}. Only the hash is stored.`
        : `${icon('alert')} Registry offline (local hash verified). The link still verifies on its own.`;
  });
}

let share: { hash: string; url: string; compact: boolean } | undefined;
let coverText = '';
const QR_FALLBACK_CAPTION = 'Use Copy Link or the .json file to view all facts';

/** Encode once per Proof ID (async native compression). */
async function ensureShare() {
  if (!proof) return undefined;
  if (share?.hash === hash) return share;
  const full = await proofLink(location.origin, proof, hash);
  const compact = full.length - location.origin.length - 4 <= QR_MAX_CODE;
  share = { hash, url: full, compact };
  return share;
}
const link = () => (share?.hash === hash ? share.url : '');

/** Centred layouts can land the QR on a half pixel, which blurs every module edge at 1x: nudge it onto whole pixels. */
function snapQr(el: Element | null) {
  if (!(el instanceof SVGElement)) return;
  el.style.transform = '';
  requestAnimationFrame(() => {
    const r = el.getBoundingClientRect();
    const dx = Math.round(r.x) - r.x, dy = Math.round(r.y) - r.y;
    if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) el.style.transform = `translate(${dx.toFixed(3)}px, ${dy.toFixed(3)}px)`;
  });
}

async function renderQr() {
  if (!proof) return;
  const h = hash;
  const sh = await ensureShare();
  if (!sh || h !== hash) return;
  const url = sh.compact ? sh.url : `${location.origin}/#id=${hash}`;
  const label = `QR code for Proof ID ${shortHash(hash)}`;
  const cap = sh.compact ? '' : `<small class="qr-cap">${QR_FALLBACK_CAPTION}</small>`;
  // Share card: whole CSS pixels per module, at least ~240px on a laptop; on a phone, as wide as fits up to ~280px.
  const wide = matchMedia('(min-width: 700px)').matches;
  const room = Math.max(160, ($('#shareCard').clientWidth || innerWidth) - 72);
  const big = wide ? qrSvg(url, label, { px: 260, maxPx: Math.min(340, room) }) : qrSvg(url, label, { px: Math.min(280, room), maxPx: Math.min(300, room) });
  $('#qrWrap').innerHTML = `${big}<small class="mono">${shortHash(hash)}</small>${cap}`;
  snapQr($('#qrWrap .qr'));
  // Proof card: a thumbnail that opens the code enlarged (and prints at a fixed size).
  $('#qrPrint').innerHTML = `<button type="button" class="qr-thumb" id="qrZoom" aria-haspopup="dialog" aria-label="Enlarge QR code for Proof ID ${shortHash(hash)}">${qrSvg(url, label)}<span class="qr-zoom-hint">${icon('expand')}<span>Enlarge</span></span></button>${cap}`;
  $('#qrZoom').onclick = () => {
    const fit = Math.min(innerWidth - 80, innerHeight - 200, 460);
    void dialog(`<h2 id="dlgTitle">${icon('qr')} Scan this proof</h2>
      <p class="fine">Point a phone camera at the code. It opens the proof in the phone's browser, which re-checks every figure offline.</p>
      <div class="qr-big">${qrSvg(url, label, { px: fit, maxPx: fit })}<small class="mono">${shortHash(hash)}</small></div>
      <div class="dlg-actions"><button class="btn primary" value="ok" autofocus>Close</button></div>`);
    setTimeout(() => snapQr(document.querySelector('.qr-big .qr')), 300); // after the open animation
  };
  updateShare();
  const ns = $<HTMLButtonElement>('#nativeShare');
  const data = { title: 'TunzaSiri proof', text: `Verified financial summary · ${shortHash(hash)}`, url: sh.url };
  ns.hidden = !('share' in navigator && (!navigator.canShare || navigator.canShare(data)));
  ns.onclick = () => navigator.share(data).catch(() => {});
}

/** WhatsApp text: the cover note when one has been drafted (it already carries the Proof ID), plus the link. */
function updateShare() {
  if (!share || share.hash !== hash) return;
  const text = coverText ? `${coverText}\n\n${share.url}` : `My verified financial summary (TunzaSiri ${shortHash(hash)}): ${share.url}`;
  $<HTMLAnchorElement>('#waLink').href = `https://wa.me/?text=${encodeURIComponent(text)}`;
}

// ============================================================================================================
// Side panels
// ============================================================================================================
const fmtMs = (ms: number) => (ms >= 10000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`);
// ============================================================================================================
// ?diag: on-device timing panel (for testing on real hardware; never shown otherwise, nothing leaves the device)
// A dev overlay that stays out of the way: it lives in one of the four corners (so it never half-covers a card),
// is dragged by its header and snaps to the nearest corner, collapses to a small status pill, and remembers both.
// ============================================================================================================
type Corner = 'tl' | 'tr' | 'bl' | 'br';
const DIAG_KEY = 'tunzasiri.diag';
/** Nearest viewport corner for a point (pure; used on drag release). */
function nearestCorner(x: number, y: number, w: number, h: number): Corner {
  return `${y < h / 2 ? 't' : 'b'}${x < w / 2 ? 'l' : 'r'}` as Corner;
}
function startDiag() {
  let saved: { corner?: Corner; collapsed?: boolean } = {};
  try { saved = JSON.parse(localStorage.getItem(DIAG_KEY) || '{}'); } catch { /* private mode: defaults */ }
  let corner: Corner = (['tl', 'tr', 'bl', 'br'] as const).includes(saved.corner as Corner) ? saved.corner! : 'br';
  let collapsed = !!saved.collapsed;
  const persist = () => { try { localStorage.setItem(DIAG_KEY, JSON.stringify({ corner, collapsed })); } catch { /* ignore */ } };
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  const box = document.createElement('aside');
  box.id = 'diag'; box.className = 'diag'; box.setAttribute('aria-label', 'AI diagnostics');
  const grip = '<svg class="diag-grip" viewBox="0 0 10 16" width="10" height="16" aria-hidden="true"><g fill="currentColor"><circle cx="2" cy="2" r="1.4"/><circle cx="8" cy="2" r="1.4"/><circle cx="2" cy="8" r="1.4"/><circle cx="8" cy="8" r="1.4"/><circle cx="2" cy="14" r="1.4"/><circle cx="8" cy="14" r="1.4"/></g></svg>';
  box.innerHTML = `
    <div class="diag-panel">
      <div class="diag-head" tabindex="0" role="toolbar" aria-label="AI diagnostics panel. Drag, or press Alt and an arrow key, to move it to another corner.">
        ${grip}<b>AI diagnostics</b>
        <button class="diag-btn" id="diagCopy" type="button">Copy</button>
        <button class="diag-btn icon" id="diagMin" type="button" aria-label="Collapse diagnostics to a pill" title="Collapse"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 8h10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>
        <button class="diag-btn icon" id="diagClose" type="button" aria-label="Close diagnostics" title="Close"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>
      </div>
      <div class="diag-body" id="diagBody"></div>
    </div>
    <button class="diag-pill" id="diagPill" type="button" aria-label="Expand AI diagnostics. Drag, or press Alt and an arrow key, to move it."><span class="diag-dot" aria-hidden="true"></span><span id="diagPillText">AI diag</span>${grip}</button>`;
  document.body.append(box);
  // Top corners sit below the sticky header, so the panel never covers the mode pill.
  const topH = () => document.documentElement.style.setProperty('--top-h', `${document.querySelector<HTMLElement>('.top')?.offsetHeight ?? 64}px`);
  topH(); addEventListener('resize', topH);
  const head = box.querySelector<HTMLElement>('.diag-head')!;
  const pill = box.querySelector<HTMLButtonElement>('#diagPill')!;
  const body = box.querySelector<HTMLElement>('#diagBody')!;

  const place = () => { box.dataset.corner = corner; box.classList.toggle('collapsed', collapsed); };
  /** Move to a corner; animate from where it is now (FLIP) unless the user prefers reduced motion. */
  const snapTo = (c: Corner) => {
    const before = box.getBoundingClientRect();
    corner = c; box.style.transform = ''; place(); persist();
    if (reduced()) return;
    const after = box.getBoundingClientRect();
    const dx = before.left - after.left, dy = before.top - after.top;
    if (!dx && !dy) return;
    box.style.transition = 'none'; box.style.transform = `translate(${dx}px, ${dy}px)`;
    void box.offsetWidth;
    box.style.transition = 'transform 260ms cubic-bezier(.2,.8,.2,1)'; box.style.transform = '';
    box.addEventListener('transitionend', () => { box.style.transition = ''; }, { once: true });
  };

  // ---- drag (pointer events: mouse, pen and touch) ----
  let drag: { id: number; x: number; y: number; base: DOMRect; moved: boolean; handle: HTMLElement } | undefined;
  let suppressClick = false;
  const down = (e: PointerEvent, handle: HTMLElement) => {
    if (e.button !== 0) return;
    if (handle === head && (e.target as Element).closest('button')) return; // header buttons never start a drag
    box.style.transition = ''; box.style.transform = '';
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, base: box.getBoundingClientRect(), moved: false, handle };
    handle.setPointerCapture(e.pointerId);
    if (e.pointerType === 'mouse') e.preventDefault(); // no native link/image drag or text selection can steal the gesture
  };
  const move = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    let dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    if (!drag.moved) { drag.moved = true; box.classList.add('dragging'); }
    const m = 6, b = drag.base, vw = innerWidth, vh = innerHeight; // keep the whole panel inside the viewport
    dx = Math.min(Math.max(dx, m - b.left), vw - m - b.right);
    dy = Math.min(Math.max(dy, m - b.top), vh - m - b.bottom);
    box.style.transform = `translate(${dx}px, ${dy}px)`;
    e.preventDefault();
  };
  const up = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; drag = undefined;
    try { d.handle.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    box.classList.remove('dragging');
    if (!d.moved) return;
    suppressClick = true; setTimeout(() => (suppressClick = false), 0);
    const r = box.getBoundingClientRect();
    snapTo(nearestCorner(r.left + r.width / 2, r.top + r.height / 2, innerWidth, innerHeight));
  };
  for (const h of [head, pill]) {
    h.addEventListener('pointerdown', (e) => down(e, h));
    h.addEventListener('pointermove', move);
    h.addEventListener('pointerup', up);
    h.addEventListener('pointercancel', up);
    h.addEventListener('keydown', (e) => {
      if (!e.altKey || !e.key.startsWith('Arrow')) return;
      e.preventDefault();
      const v = e.key === 'ArrowUp' ? 't' : e.key === 'ArrowDown' ? 'b' : corner[0];
      const hz = e.key === 'ArrowLeft' ? 'l' : e.key === 'ArrowRight' ? 'r' : corner[1];
      snapTo(`${v}${hz}` as Corner);
    });
  }
  box.addEventListener('dragstart', (e) => e.preventDefault());
  addEventListener('resize', () => { if (drag) { drag = undefined; box.classList.remove('dragging'); } box.style.transform = ''; });

  const setCollapsed = (v: boolean) => {
    collapsed = v; place(); persist();
    (v ? pill : head).focus({ preventScroll: true });
  };
  pill.addEventListener('click', () => { if (!suppressClick) setCollapsed(false); });
  box.querySelector<HTMLButtonElement>('#diagMin')!.onclick = () => setCollapsed(true);
  box.querySelector<HTMLButtonElement>('#diagClose')!.onclick = () => box.remove();

  // ---- content (only the body re-renders, so a drag in progress is never interrupted) ----
  const chrome = (navigator.userAgent.match(/Chrome\/([\d.]+)/) || [])[1] || 'n/a';
  const row = (k: string, v: unknown) => `<tr><th>${esc(k)}</th><td class="mono">${esc(String(v ?? ''))}</td></tr>`;
  const text = () => [
    `TunzaSiri diag · ${new Date().toISOString()}`, `chrome ${chrome} · mode ${mode} · route ${currentRoute() ?? 'rules'} · nano ${nano}`,
    `LanguageModel ${diag.lm || 'LanguageModel' in self ? 'yes' : 'no'} · availability ${diag.availability || nano} · warm ${nanoWarmState()}`,
    `warm: create ${diag.warmCreateMs} ms · first prompt ${diag.warmPromptMs} ms${diag.warmError ? ' · error ' + diag.warmError : ''} · sessions new ${diag.creates} / cloned ${diag.clones}`,
    ...stmtCheck().map(([k, v]) => `statement check · ${k}: ${v}`),
    ...diag.calls.map((c) => `#${c.id} ${c.kind} [${c.route}] session ${c.session ?? '-'} ${c.sessionMs ?? '-'} ms · first words ${c.firstMs ?? '-'} ms · total ${c.totalMs ?? '…'} ms · ${c.chunks} chunks / ${c.chars} chars · ${c.source ?? '-'} · ${c.outcome}${c.rejected ? '\n   rejected text: ' + JSON.stringify(c.rejected) : ''}`),
  ].join('\n');
  const openRaw = new Set<number>();
  const pillState = () => {
    const n = diag.calls.length;
    const running = diag.calls.some((c) => c.outcome === 'running');
    const failed = diag.calls.filter((c) => c.outcome !== 'ok' && c.outcome !== 'running').length;
    const where = [...new Set(diag.calls.filter((c) => c.outcome === 'ok').map((c) => (c.source === 'in_cloud' ? 'cloud' : 'on-device')))].join(' + ');
    const status = running ? 'running…' : failed ? `${failed} fell back` : n ? where : `warm: ${nanoWarmState()}`;
    return { label: `AI diag · ${n} call${n === 1 ? '' : 's'} · ${status}`, tone: running ? 'busy' : failed ? 'bad' : n ? 'ok' : 'idle' };
  };
  const draw = () => {
    body.innerHTML = `<table>${row('Chrome', chrome)}${row('Mode / route', `${mode} / ${currentRoute() ?? 'rules'}`)}${row('availability()', diag.availability || nano)}${row('Warm state', nanoWarmState())}
      ${row('Warm session create', diag.warmCreateMs + ' ms')}${row('Warm first prompt', diag.warmPromptMs + ' ms')}${diag.warmError ? row('Warm error', diag.warmError) : ''}${row('Sessions new / cloned', `${diag.creates} / ${diag.clones}`)}</table>
      <p class="diag-sec">Statement check <small>counts only, no names or details</small></p><table>${stmtCheck().map(([k, v]) => row(k, v)).join('') || row('Statement', 'not built yet')}</table>
      <ol class="diag-calls">${diag.calls.map((c) => `<li><b>#${c.id} ${c.kind}</b> <span class="mono">${esc(c.route)}</span><br><span class="mono">session ${c.session ?? '-'} ${c.sessionMs ?? '-'} ms · first words ${c.firstMs ?? '-'} ms · total ${c.totalMs ?? '…'} ms · ${c.chunks} chunks / ${c.chars} chars · ${c.source ?? '-'}</span><br><span class="${c.outcome === 'ok' ? 'ok' : c.outcome === 'running' ? '' : 'bad'}">${esc(c.outcome)}</span>${c.rejected ? `<details class="diag-raw" data-call="${c.id}" ${openRaw.has(c.id) ? 'open' : ''}><summary>Rejected AI text (stays on this device)</summary><pre>${esc(c.rejected)}</pre></details>` : ''}</li>`).join('') || '<li>No AI calls yet. Build or Draft note.</li>'}</ol>`;
    body.querySelectorAll<HTMLDetailsElement>('details[data-call]').forEach((d) => d.addEventListener('toggle', () => { const id = Number(d.dataset.call); if (d.open) openRaw.add(id); else openRaw.delete(id); }));
    const ps = pillState();
    box.querySelector('#diagPillText')!.textContent = ps.label;
    pill.dataset.tone = ps.tone;
  };
  box.querySelector<HTMLButtonElement>('#diagCopy')!.onclick = () => copy(text(), 'Diagnostics copied.');
  let queued = false;
  onDiag(() => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; if (box.isConnected) draw(); }); } });
  onWarmChange(() => box.isConnected && draw());
  diagRedraw = () => box.isConnected && draw();
  place(); draw();
}

/** ?diag Statement check: how the reader and parser saw the statement. Counts, row indexes and deltas only. */
function stmtCheck(): [string, string][] {
  if (!txns.length) return [];
  const out: [string, string][] = [];
  const L = layoutStats as any;
  if (L) out.push(['PDF reader', `${L.mode}${L.layoutBreaks != null ? ` (layout ${L.layoutBreaks} / text ${L.textBreaks} breaks)` : ''} · ${L.pages} page(s) · ${L.anchors} rows found · ${L.wrapped} wrapped lines joined · dropped: ${L.columnHeaderPages} column headers, ${L.headerLines} header, ${L.summaryLines} summary, ${L.footerLines} footer, ${L.strayLines} stray`]);
  const P = lastParse;
  out.push(['Rows', `${P.rows} read · ${P.completed} completed · ${P.skippedStatus} skipped (failed/reversed status) · ${P.noBalance} without balance · source ${P.source}`]);
  out.push(['Charges', `${P.chargesFolded} folded into their payment · ${P.chargesAlone} kept as own rows · ${P.sharedReceipts} rows sharing a receipt`]);
  if (P.balancesRepaired) out.push(['Reversals', `${P.balancesRepaired} reversal balance${P.balancesRepaired > 1 ? 's' : ''} printed off the running balance; neighbours agree, so the running balance is used`]);
  const kinds: Record<string, number> = {};
  for (const t of txns) kinds[t.kind] = (kinds[t.kind] ?? 0) + 1;
  out.push(['Kinds', Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(' · ')]);
  const fm = fullMonths(txns, statementPeriod($<HTMLTextAreaElement>('#sms').value)?.from, statementPeriod($<HTMLTextAreaElement>('#sms').value)?.to);
  out.push(['Account holder', holder.source === 'sms' ? 'not in source (SMS)' : `name ${holder.name ? 'found' : 'not found'} · phone ${holder.phone ? 'found' : 'not found'} (masked on device)`]);
  out.push(['Months', `${fm.all.length} in period · ${fm.full.length} full · ${fm.partial.length} partial edge month(s) left out of monthly figures`]);
  const bk = breakKind(chain.breaks.length, chain.checked);
  out.push(['Balance chain', `${chain.checked} links checked · ${chain.breaks.length} break(s)${chain.breaks.length ? ` · reads as ${bk === 'unread' ? 'reader limit' : 'possible edit'}` : ''}`]);
  const withBal = txns.filter((t) => t.balance != null);
  chain.breaks.slice(0, 25).forEach((b, i) => {
    const t = withBal[b.index];
    out.push([`Break ${i + 1}`, `row ${b.index} of ${withBal.length} · ${t?.kind ?? '?'} ${t?.direction ?? ''} · expected change ${b.delta.toFixed(2)} · actual ${b.actual.toFixed(2)}`]);
  });
  if (chain.breaks.length > 25) out.push(['More breaks', String(chain.breaks.length - 25)]);
  return out;
}

function renderLedger() {
  const cloud = ledger.filter((l) => l.source === 'in_cloud');
  const dev = ledger.filter((l) => l.source === 'on_device').length;
  const rules = ledger.filter((l) => l.source === 'rules').length;
  const sentBytes = cloud.reduce((a, l) => a + l.bytes, 0);
  const figuresClean = ledger.every((l) => [l.source === 'in_cloud' ? l.payload : undefined, l.attempted].every((x) => !x || payloadHasNoFigures(JSON.parse(x), all)));
  $('#kpis').innerHTML = `
    <div class="kpi"><b>${dev}</b><span>on-device calls</span></div>
    <div class="kpi"><b>${cloud.length}</b><span>cloud calls · ${fmtBytes(sentBytes)}</span></div>
    <div class="kpi"><b>${rules}</b><span>rules fallbacks</span></div>
    <div class="kpi ${figuresClean ? 'good' : 'bad'}"><b>${figuresClean ? '0' : '!'}</b><span>figures sent to cloud${figuresClean ? ' · checked' : ''}</span></div>`;
  $('#ledger').innerHTML = ledger.length ? `<ol class="ledger">${ledger.map((l, i) => `
    <li><span class="pill ${SRC[l.source].cls}">${icon(SRC[l.source].ic)}${SRC[l.source].short}</span>
      <span class="l-step">${esc(l.step)}</span>
      <span class="l-meta mono">${l.source === 'rules' ? (l.ms ? `AI tried ${fmtMs(l.ms)} · answer not used` : 'nothing sent') : `${l.ms} ms · ${l.source === 'in_cloud' ? fmtBytes(l.bytes) + ' sent' : '0 B left device'}`}</span>
      ${l.note ? `<small class="l-note">${esc(l.note)}</small>` : ''}
      ${l.payload ? `<details><summary>Exact ${l.source === 'in_cloud' ? 'payload sent' : 'prompt data (stayed on device)'}</summary><pre class="payload" data-ledger="${i}">${esc(l.payload)}</pre></details>` : ''}
      ${l.attempted ? `<details><summary>Payload offered to cloud assist (no answer used)</summary><pre class="payload" data-ledger="${i}">${esc(l.attempted)}</pre></details>` : ''}
    </li>`).join('')}</ol>` : '<p class="hint">No AI calls yet.</p>';
}

function renderLog() {
  $('#vlog').innerHTML = `<p class="hint">Facts chosen by <span class="pill ${SRC[pickSource].cls}">${icon(SRC[pickSource].ic)}${SRC[pickSource].label}</span>. AI picks <em>which</em> facts; code computes <em>every</em> number.</p>
  <div class="table-scroll"><table><thead><tr><th scope="col">Fact</th><th scope="col">Computed</th><th scope="col">Rows</th></tr></thead><tbody>${all.map((c) => `<tr class="${selected.has(c.id) ? '' : 'dim'}">
    <td>${esc(c.label)}</td><td class="n mono">${esc(logCells(c).computed)}</td><td class="n">${esc(logCells(c).rows)}</td></tr>`).join('')}</tbody></table></div>
  ${coreNote ? `<p class="hint core-note">${icon('check')} ${esc(coreNote)}</p>` : ''}
  ${pickNote ? `<p class="hint">AI was unavailable (${esc(pickNote)}); built-in rules chose the facts.</p>` : ''}`;
}

function renderKept() {
  const k = keptPrivate(txns);
  const hiddenFacts = all.filter((c) => !selected.has(c.id)).length;
  $('#kept').innerHTML = ([
    [hiddenFacts, 'computed facts not shared'],
    [k.counterparties, 'people & businesses'], [k.personalTransfers, 'personal transfers'], [k.health, 'health payments'],
    [k.religion, 'faith payments'], [k.betting, 'betting payments'], [k.loans, 'loan moves'], [k.savings, 'savings moves'], [k.transactions, 'transactions'],
  ] as [number, string][]).map(([n, l]) => `<div class="kpi"><b>${n}</b><span>${l}</span></div>`).join('');
}

// ============================================================================================================
// Cover note
// ============================================================================================================
function resetCover() {
  coverText = ''; updateShare();
  $('#note').textContent = sealed ? 'Draft a polite note to send with your proof.' : 'Seal your proof, then draft a polite note to send with it.';
  $('#noteSrc').innerHTML = '';
  if (!sealed) $('#cover').setAttribute('disabled', ''); else $('#cover').removeAttribute('disabled');
}

function coverInput(): CoverInput | undefined {
  if (!proof) return undefined;
  const lang = $<HTMLSelectElement>('#lang').value as Lang;
  const pc = checked.find((c) => c.claim.id === 'period')?.claim;
  const period = ((lang === 'sw' ? pc?.displaySw : pc?.display) ?? '').replace(/\s*\(.*$/, '').replace(/,.*$/, '');
  return { requester: preset().label.toLowerCase(), lang, period, hash: shortHash(hash),
    claims: coverClaims(checked.map((c) => ({ id: c.claim.id, label: c.claim.label, final: c.final, displaySw: c.claim.displaySw, unconfirmed: c.badge === 'unconfirmed' }))) };
}

/** Plain-language status labels under the cover note. */
function noteTags(src: Source, lang: Lang, how: string): { cls: string; text: string; tip: string }[] {
  if (src === 'on_device') return [{ cls: 'dev', text: 'On-device AI', tip: 'Written by Gemini Nano on this device. Nothing was sent anywhere.' }, { cls: 'neutral', text: 'AI-written, wording and figures checked', tip: 'The AI wrote only the polite words; your device inserted the verified facts and checked the wording.' }];
  if (src === 'in_cloud') return [{ cls: 'cloud', text: 'Cloud AI, no figures sent', tip: 'Cloud assist saw only placeholders, never your figures; your device inserted the verified facts.' }, { cls: 'neutral', text: 'AI-written, wording and figures checked', tip: 'The AI wrote only the polite words; your device inserted the verified facts and checked the wording.' }];
  const t = [{ cls: 'neutral', text: 'Template, no AI', tip: 'Written from a vetted template on your device. No AI was used for this note.' }];
  if (lang === 'sw') t.push({ cls: 'neutral', text: 'Kiswahili template', tip: 'Gemini Nano writes English only, so Kiswahili notes use a human-written template.' });
  else if (how) t.push({ cls: 'neutral', text: 'AI draft not used', tip: how });
  return t;
}

async function cover() {
  const i = coverInput();
  if (!i || !sealed) { toast('Seal your proof first.'); return; }
  const out = $('#note');
  out.textContent = '';
  out.classList.add('streaming');
  let src: Source = 'rules';
  let how = '';
  if (mode !== 'rules' && configured) await loadSdk().catch(() => undefined);
  const r = mode === 'rules' ? undefined : route();
  if (!coverUsesAI(i.lang)) {
    // Kiswahili: hand-written, vetted wording. On-device and cloud models write Kiswahili too unreliably for a message
    // someone will send to a landlord, lender or employer.
    ledger.push({ step: 'Cover note', source: 'rules', ms: 0, bytes: 0, note: 'Hand-written Kiswahili wording (no AI: AI Kiswahili is not reliable enough yet). Nothing sent.' });
    how = '';
  } else if (r !== undefined && configured) {
    const cold = r !== InferenceMode.ONLY_IN_CLOUD && nanoWarmState() !== 'warm';
    const where = r === InferenceMode.ONLY_IN_CLOUD ? 'with cloud assist (no figures)' : 'on your device';
    $('#noteSrc').innerHTML = `<span class="working"><span class="dot-spin" aria-hidden="true"></span> Drafting ${where}…${cold ? ' <small>first run loads Gemini Nano, up to ' + Math.round(firstBudget() / 1000) + ' s</small>' : ''}</span>`;
    const res = await coverNote(i, (t) => (out.textContent = t));
    if (res) {
      out.textContent = res.value; src = res.source; how = 'AI-written, wording and figures checked';
      ledger.push({ step: 'Cover note', source: res.source, ms: res.ms, bytes: res.source === 'in_cloud' ? res.bytes : 0, payload: res.payload });
    } else {
      how = lastAIError ? `The AI draft was not used (${lastAIError}), so the vetted template is shown.` : '';
      ledger.push({ step: 'Cover note', source: 'rules', ms: lastAttemptMs, bytes: 0, attempted: r !== InferenceMode.ONLY_ON_DEVICE ? JSON.stringify(coverPayload(i), null, 2) : undefined, note: lastAIError ? `AI note not used (${lastAIError}), vetted template instead` : 'vetted template' });
    }
  } else { ledger.push({ step: 'Cover note', source: 'rules', ms: 0, bytes: 0, note: 'Vetted template. Nothing sent.' }); how = ''; }
  if (src === 'rules') out.textContent = coverTemplate(i);
  out.classList.remove('streaming');
  renderLedger();
  const check = checkCoverNote(out.textContent ?? '', checked, ids);
  let fig = { cls: 'ok', text: 'Figures match proof', tip: 'Every number in this note was checked against the sealed proof on your device.' };
  if (check.leaks.length || check.stray.length) { out.textContent = coverTemplate(i); src = 'rules'; how = ''; fig = { cls: 'warn', text: 'Replaced with verified template', tip: 'The draft contained a figure that is not in the proof, so the verified template is shown instead.' }; }
  // Status labels (not buttons): what wrote the note, and what was checked. Kept apart from the real Copy button.
  const tags = noteTags(src, i.lang, how);
  $('#noteSrc').innerHTML = `<ul class="note-status" aria-label="How this note was made">${[...tags, fig].map((t) => `<li class="status-tag ${t.cls}" title="${esc(t.tip)}">${t.cls === 'ok' || t.cls === 'dev' ? icon('check') : ''}${esc(t.text)}</li>`).join('')}</ul><button class="btn ghost sm" id="copyNote">${icon('copy')}<span>Copy note</span></button>`;
  $('#copyNote').onclick = () => copy(out.textContent ?? '', 'Note copied.');
  coverText = out.textContent ?? '';
  updateShare();
}

// ============================================================================================================
// Export
// ============================================================================================================
function copy(text: string, msg: string) {
  (navigator.clipboard?.writeText(text) ?? Promise.reject()).then(() => toast(msg), () => {
    const ta = document.createElement('textarea'); ta.value = text; document.body.append(ta); ta.select();
    try { document.execCommand('copy'); toast(msg); } catch { toast('Copy failed. Select and copy manually.', 'warn'); } ta.remove();
  });
}
function download(name: string, body: string, type: string) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([body], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ============================================================================================================
// Recipient
// ============================================================================================================
function verdictHtml(r: VerifyResult, rec: Awaited<ReturnType<typeof lookupProof>> | 'skip' | 'pending'): string {
  const regLine = rec === 'skip' ? '' : rec === 'pending' ? 'Checking the registry…' : rec ? `${icon('check')} Registered as issued on ${esc(rec.issued)}`
    : rec === null ? `${icon('alert')} Not found in the TunzaSiri registry` : `${icon('alert')} Registry offline (local hash verified)`;
  if (!r.ok) {
    return `<div class="verdict bad"><span class="v-ic">${icon('x')}</span><div><b>Not valid</b><p>${esc(r.reason ?? 'This is not a valid TunzaSiri proof.')}</p></div></div>
      ${r.proof ? `<p class="hint">Do not rely on any figure in this proof. Ask the sender for a fresh link.</p>` : ''}`;
  }
  const p = r.proof!;
  return `<div class="verdict ok"><span class="v-ic">${icon('check')}</span><div><b>Unchanged since issued</b><p>Every figure matches Proof ID <span class="mono">${shortHash(r.hash!)}</span>.</p></div></div>
    <ul class="facts r-facts">${p.claims.map((c) => `<li class="fact on"><span class="tick" aria-hidden="true">${icon('check')}</span><span class="fact-txt"><small>${esc(c.label)}</small><span class="val">${esc(c.text)}</span></span>${c.id === 'account_holder' ? (/as printed/.test(c.text) ? '<span class="badge header">From statement header</span>' : '') : c.badge === 'unconfirmed' ? '<span class="badge bad">Unconfirmed</span>' : c.badge === 'declared' ? '<span class="badge declared">Declared by sender</span>' : ''}</li>`).join('')}${p.claims.some((c) => c.id === 'account_holder') ? '' : `<li class="fact off"><span class="tick" aria-hidden="true">${icon('info')}</span><span class="fact-txt"><small>Account holder</small><span class="val muted">Account holder: not included (older proof)</span></span></li>`}</ul>
    <p class="callout holder-check">${icon('idcard')}<span><b>Check this matches the ID and phone number of the person who sent it.</b> The name and number are masked as printed on the statement header.</span></p>
    <dl class="r-meta"><div><dt>Prepared for</dt><dd>${esc(p.requester.label)}</dd></div><div><dt>Issued</dt><dd>${esc(p.issued)}</dd></div>
      <div><dt>Balance chain</dt><dd>${p.integrity.chainBreaks ? (breakKind(p.integrity.chainBreaks, p.integrity.chainChecked) === 'unread' ? `<span class="badge warn">${p.integrity.chainBreaks} row(s) not fully read</span>` : `<span class="badge bad">${p.integrity.chainBreaks} break(s)</span>`) : `Intact · ${p.integrity.transactions} transactions`}</dd></div>
      <div><dt>Registry</dt><dd id="regLine">${regLine || '…'}</dd></div></dl>
    <p class="fine honest">This confirms the card was not edited after TunzaSiri issued it. It is not a Safaricom certificate: statements are not digitally signed for third parties, so a statement forged from scratch can't be detected. Matching the account holder to the sender's ID and phone is your check.</p>`;
}

async function showRecipient(code: string) {
  $('#builder').hidden = true;
  const box = $('#recipient');
  box.hidden = false;
  box.innerHTML = `<section class="card recipient"><div class="verdict pending"><span class="v-ic spin"></span><div><b>Checking proof…</b></div></div></section>`;
  const d = await decodeCompact(code);
  const r = d ? await verifyProof(d.proof, d.hash) : { ok: false, reason: 'This link is damaged or was edited, so it cannot be read.' } as VerifyResult;
  box.innerHTML = `<section class="card recipient" aria-labelledby="rTitle">
    <p class="eyebrow">TunzaSiri proof check</p><h1 id="rTitle" class="sr">Proof check</h1>
    <div id="rBody">${verdictHtml(r, r.ok && online() ? 'pending' : 'skip')}</div>
    <div class="row"><a class="btn" href="/">${icon('arrow')}<span>Build your own proof</span></a></div>
  </section>`;
  if (r.ok && online()) {
    const rec = await lookupProof(r.hash!);
    const line = document.querySelector('#regLine');
    if (line) line.innerHTML = rec ? `${icon('check')} Registered as issued on ${esc(rec.issued)}` : rec === null ? `${icon('alert')} Not found in the TunzaSiri registry` : `${icon('alert')} Registry offline (local hash verified)`;
  }
}

async function showIdOnly(h: string) {
  $('#builder').hidden = true;
  const box = $('#recipient'); box.hidden = false;
  const rec = /^[0-9a-f]{64}$/.test(h) && online() ? await lookupProof(h) : undefined;
  box.innerHTML = `<section class="card recipient"><p class="eyebrow">TunzaSiri proof check</p>
    <div class="verdict ${rec ? 'ok' : 'pending'}"><span class="v-ic">${icon(rec ? 'check' : 'alert')}</span><div><b>${rec ? `Proof ID ${shortHash(h)} was issued on ${esc(rec.issued)}` : 'Proof ID not confirmed'}</b>
    <p>This code carries only the ID. To check the figures, ask the sender for the proof link or file.</p></div></div>
    <div class="row"><a class="btn" href="/">${icon('arrow')}<span>Build your own proof</span></a></div></section>`;
}

const vNote = (msg: string) => { $('#vout').innerHTML = `<p class="v-note">${icon('info')}<span>${msg}</span></p>`; };
async function verifyPasted() {
  if (!$<HTMLTextAreaElement>('#vin').value.trim()) { vNote('Paste a share link or load a Proof file (.json) to check it.'); return; }
  const r = await verifyExport($<HTMLTextAreaElement>('#vin').value);
  $('#vout').innerHTML = verdictHtml(r, r.ok && online() ? 'pending' : 'skip');
  if (r.ok && online()) {
    const rec = await lookupProof(r.hash!);
    const line = document.querySelector('#vout #regLine');
    if (line) line.innerHTML = rec ? `${icon('check')} Registered as issued on ${esc(rec.issued)}` : rec === null ? `${icon('alert')} Not found in the TunzaSiri registry` : `${icon('alert')} Registry offline (local hash verified)`;
  }
}

function route0(): boolean {
  const h = location.hash;
  const v = h.match(/^#v=([A-Za-z0-9_-]+)/);
  $('#status').hidden = !!(v || h.startsWith('#id='));
  if (v) { void showRecipient(v[1]); return true; }
  const id = h.match(/^#id=([0-9a-f]{64})/);
  if (id) { void showIdOnly(id[1]); return true; }
  $('#builder').hidden = false; $('#recipient').hidden = true;
  return false;
}

// ============================================================================================================
// Wiring
// ============================================================================================================
function wire() {
  $('#theme').onclick = () => setTheme();
  $$('.preset').forEach((b) => (b.onclick = () => setRequester(b.dataset.id as RequesterId)));
  $('.presets').addEventListener('keydown', (e) => radioKeys(e as KeyboardEvent, '.preset', (b) => setRequester(b.dataset.id as RequesterId)));
  $('#payloadLink').onclick = showPayload;
  $('#payloadDlg').onclick = () => { ($('#aiDlg') as HTMLDialogElement).close(); showPayload(); };
  $('#aiSettings').onclick = openAiSettings;
  $('#ctaStart').onclick = (e) => { e.preventDefault(); goTo('#s1', '.preset[aria-checked="true"]'); };
  $('#ctaDemo').onclick = (e) => busy(e.currentTarget as HTMLButtonElement, tryDemo, 'Building…');
  $('#stickyBtn').onclick = (e) => { const t = (e.currentTarget as HTMLElement).dataset.target; if (t) document.querySelector<HTMLElement>(t)?.click(); };
  addEventListener('scroll', () => requestAnimationFrame(updateSticky), { passive: true });
  addEventListener('resize', () => requestAnimationFrame(updateSticky));
  $$('.seg-btn').forEach((b) => (b.onclick = () => setMode(b.dataset.mode as Mode)));
  $('.seg').addEventListener('keydown', (e) => radioKeys(e as KeyboardEvent, '.seg-btn', (b) => setMode(b.dataset.mode as Mode)));
  $('#demo').onclick = () => loadText(SAMPLE, 'Demo SMS (synthetic)');
  $('#demoStmt').onclick = () => loadText(SAMPLE_STATEMENT, 'Demo statement (synthetic)');
  $('#tamper').onclick = () => {
    const ta = $<HTMLTextAreaElement>('#sms');
    const r = fakeSalary(ta.value || SAMPLE);
    if (!r) { toast('Try to fake it works on the demo data. Click Demo SMS or Demo statement first.'); return; }
    const f = (n: number) => n.toLocaleString('en-US');
    loadText(r.text, `Edited: one salary changed from ${f(r.from)} to ${f(r.to)}`);
    toast(`Changed one salary from ${f(r.from)} to ${f(r.to)}. Build to watch the balance check catch it.`);
  };
  $('#clear').onclick = () => {
    $<HTMLTextAreaElement>('#sms').value = '';
    txns = []; all = []; holder = { source: 'none' }; checked = []; ids = [];
    chain = { checked: 0, breaks: [] }; rentParties = new Set(); pickCache = undefined; coverText = '';
    proof = undefined; sealed = false; pendingPdf = undefined;
    $('#pwRow').hidden = true; $<HTMLInputElement>('#pdfPw').value = '';
    $('#incOpts').hidden = true; $('#incOpts').innerHTML = '';
    $('#rentPick').hidden = true; $('#rentPick').innerHTML = '';
    $('#results').hidden = true; $('#loaded').textContent = ''; $('#parsed').textContent = '';
  };
  $<HTMLTextAreaElement>('#sms').addEventListener('input', debounce(() => loadText($<HTMLTextAreaElement>('#sms').value, 'Pasted text'), 400));
  $<HTMLInputElement>('#pdf').onchange = (e) => { const f = (e.target as HTMLInputElement).files?.[0]; (e.target as HTMLInputElement).value = ''; if (f) void readPdf(f); };
  $('#pwGo').onclick = () => pendingPdf && void readPdf(pendingPdf, $<HTMLInputElement>('#pdfPw').value);
  $<HTMLInputElement>('#pdfPw').onkeydown = (e) => { if (e.key === 'Enter') $('#pwGo').click(); };
  const drop = $('#drop');
  ['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, () => drop.classList.remove('over')));
  drop.addEventListener('drop', (e) => { e.preventDefault(); const f = (e as DragEvent).dataTransfer?.files?.[0]; if (f) void readPdf(f); });
  $$<HTMLInputElement>('input[name=rentMode]').forEach((r) => (r.onchange = () => { rentMode = r.value as RentMode; renderRentPick(); rebuildIfShown(); }));
  $<HTMLSelectElement>('#incomeLabel').onchange = rebuildIfShown;
  $<HTMLInputElement>('#incomeDeclared').onchange = rebuildIfShown;
  $('#build').onclick = (e) => busy(e.currentTarget as HTMLButtonElement, () => build());
  $('#cover').onclick = (e) => busy(e.currentTarget as HTMLButtonElement, cover, 'Drafting…');
  $('#copyLink').onclick = () => copy(link(), 'Link copied. Paste it anywhere.');
  $('#pdfOut').onclick = () => window.print();
  $('#jsonOut').onclick = () => proof && download(`tunzasiri-proof-${hash.slice(0, 8)}.json`, JSON.stringify({ proof, hash }, null, 2), 'application/json');
  $('#vbtn').onclick = (e) => busy(e.currentTarget as HTMLButtonElement, verifyPasted);
  $<HTMLInputElement>('#vfile').onchange = async (e) => {
    const f = (e.target as HTMLInputElement).files?.[0]; if (!f) return;
    (e.target as HTMLInputElement).value = '';
    const got = sniffProofFile(new Uint8Array(await f.arrayBuffer()));
    if (got.kind === 'text') { $<HTMLTextAreaElement>('#vin').value = got.text; await verifyPasted(); return; }
    if (got.link) { $<HTMLTextAreaElement>('#vin').value = got.link; await verifyPasted(); return; }
    vNote(`That looks like a${got.kind === 'image' ? 'n image' : got.kind === 'pdf' ? ' PDF' : ' binary file'}. Load the .json Proof file (from Share it → Proof file) or paste the share link.`);
  };
  window.addEventListener('hashchange', route0);
}

function openAiSettings() {
  const d = $<HTMLDialogElement>('#aiDlg');
  if (d.open) return;
  d.showModal();
  ($('#aiDlg .seg-btn[aria-checked="true"]') ?? $('#aiDlg .seg-btn')).focus();
}

const smooth = (): ScrollBehavior => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
function goTo(sel: string, focusSel?: string) {
  $(sel).scrollIntoView({ behavior: smooth(), block: 'start' });
  const f = focusSel ? document.querySelector<HTMLElement>(focusSel) : null;
  f?.focus({ preventScroll: true });
}

/** One click for a first look: Landlord, rent of 18,000, the synthetic statement, then Build. */
async function tryDemo() {
  setRequester('landlord');
  if (!num('#rent')) $<HTMLInputElement>('#rent').value = '18000';
  loadText(SAMPLE_STATEMENT, 'Demo statement (synthetic)');
  $('#s3').scrollIntoView({ behavior: smooth(), block: 'start' });
  await busy($<HTMLButtonElement>('#build'), () => build());
}

/** Phones: keep the next step one thumb away when its own button is off screen. */
function sticky(): { target: string; label: string } | undefined {
  if (!matchMedia('(max-width: 720px)').matches || !$('#recipient').hidden) return undefined;
  const off = (sel: string) => { const el = document.querySelector(sel); if (!el) return false; const r = el.getBoundingClientRect(); return r.bottom < 0 || r.top > innerHeight - 80; };
  const resultsShown = !$('#results').hidden;
  if (!resultsShown && txns.length && off('#build') && $('#s3').getBoundingClientRect().top > innerHeight - 80) return { target: '#build', label: 'Build my proof' };
  if (resultsShown && !sealed && document.querySelector('#seal') && off('#seal')) {
    const r = $('#proofWrap').getBoundingClientRect();
    if (r.top < innerHeight && r.bottom > 0) return { target: '#seal', label: `Seal &amp; share ${selected.size} facts` };
  }
  return undefined;
}
function updateSticky() {
  const t = sticky();
  const bar = $('#stickyCta');
  bar.hidden = !t;
  document.body.classList.toggle('has-sticky', !!t);
  if (t) $('#stickyBtn').dataset.target = t.target;
  if (t) $('#stickyBtn').innerHTML = `${icon(t.target === '#seal' ? 'lock' : 'shield')}<span>${t.label}</span>`;
}

/** The hero card is a real proof: the synthetic statement run through the same parser, checks and hash as yours. */
async function heroPreview() {
  const box = $('#heroProof');
  try {
    const text = SAMPLE_STATEMENT;
    const tx = parseAny(text);
    const per = statementPeriod(text);
    const ctx: Ctx = { txns: tx, rentKES: 18000, from: per?.from, to: per?.to, holder: holderFromText(text) };
    const vals = computeAll(CLAIMS.map((c) => c.id), ctx);
    const byId = new Map(vals.map((c) => [c.id, c] as [ClaimId, ClaimValue]));
    const want = new Set<ClaimId>(['period', 'account_holder', ...typicalFor('landlord', ctx)]);
    const order = CLAIMS.map((c) => c.id).filter((id) => want.has(id) && byId.has(id));
    const idsH = identifiers(tx);
    const ch = balanceChain(tx);
    const done = markUnconfirmed(order.map((id) => checkSentence(byId.get(id)!, '', idsH)), ch.breaks);
    const p: Proof = {
      v: 1, app: 'TunzaSiri', requester: { type: 'landlord', label: PRESETS.find((x) => x.id === 'landlord')!.label },
      issued: new Date().toISOString().slice(0, 10),
      claims: done.map((c) => ({ id: c.claim.id, label: c.claim.label, value: c.claim.value, unit: c.claim.unit, text: c.final, badge: c.badge === 'no_figures' ? 'verified' : c.badge })),
      integrity: { transactions: tx.length, chainChecked: ch.checked, chainBreaks: ch.breaks.length },
      sourceCommitment: await commit(tx, 'tunzasiri-example'),
    };
    const h = await proofHash(p);
    const url = await proofLink(location.origin, p, h);
    const show = p.claims.filter((c) => c.id !== 'period').slice(0, 4);
    const rest = p.claims.length - 1 - show.length;
    const per0 = p.claims.find((c) => c.id === 'period');
    box.innerHTML = `
      <header class="mp-head"><span class="mark sm" aria-hidden="true">${icon('shield')}</span><div><b>Verified financial summary</b><small>For ${esc(p.requester.label)}</small></div><span class="stamp ok">Sealed</span></header>
      ${per0 ? `<p class="mp-period">${icon('check')}<span>${esc(per0.text)}</span></p>` : ''}
      <ul class="mp-facts">${show.map((c) => `<li><small>${esc(c.label)}</small><span>${esc(c.text)}</span></li>`).join('')}</ul>
      ${rest > 0 ? `<p class="mp-more">and ${rest} more verified fact${rest > 1 ? 's' : ''}</p>` : ''}
      <footer class="mp-foot"><div><small>Proof ID</small><b class="mono">${shortHash(h)}</b></div>
        <a class="btn" href="${esc(url)}" target="_blank" rel="noopener">${icon('eye')}<span>See what they see</span></a></footer>`;
    tickNumbers(box);
  } catch { box.closest('figure')!.hidden = true; }
  box.removeAttribute('aria-busy');
}

/** Count figures up to their real value once (a number ticker). The final text is always the exact figure. */
function tickNumbers(root: HTMLElement) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  root.querySelectorAll<HTMLElement>('.mp-facts span').forEach((el) => {
    el.innerHTML = el.innerHTML.replace(/(KES )(\d{1,3}(?:,\d{3})+)|(\d+)(%)/g, (m, k, a, p, pc) => `<span class="num-tick" data-to="${(a ?? p).replace(/,/g, '')}" data-pre="${k ?? ''}" data-suf="${pc ?? ''}" data-sep="${a ? 1 : 0}">${m}</span>`);
  });
  const nums = [...root.querySelectorAll<HTMLElement>('.num-tick')];
  const t0 = performance.now(), dur = 1100;
  const fmt = (el: HTMLElement, v: number) => `${el.dataset.pre}${el.dataset.sep === '1' ? v.toLocaleString('en-US') : v}${el.dataset.suf}`;
  const step = (now: number) => {
    const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
    nums.forEach((el) => { const to = Number(el.dataset.to); el.textContent = fmt(el, k < 1 ? Math.round(to * e / (to >= 1000 ? 100 : 1)) * (to >= 1000 ? 100 : 1) : to); });
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function radioKeys(e: KeyboardEvent, sel: string, act: (b: HTMLElement) => void) {
  const items = $$(sel); const i = items.indexOf(document.activeElement as HTMLElement);
  if (i < 0) return;
  const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
  if (!d) return;
  e.preventDefault();
  const n = items[(i + d + items.length) % items.length]; n.focus(); act(n);
}
function debounce(fn: () => void, ms: number) { let t: number | undefined; return () => { clearTimeout(t); t = window.setTimeout(fn, ms); }; }

/** A PDF shared to the installed app from the Android share sheet (see sw.js). Read once, then deleted. */
async function openShared() {
  history.replaceState(null, '', '/');
  try {
    const inbox = await caches.open('tunzasiri-share-inbox');
    const r = await inbox.match('/shared-statement');
    if (!r) return;
    const name = decodeURIComponent(r.headers.get('X-Name') || 'statement.pdf');
    const file = new File([await r.blob()], name, { type: 'application/pdf' });
    await inbox.delete('/shared-statement');
    await readPdf(file);
    toast('Statement received from the share sheet. It stays on this device.');
  } catch { /* nothing shared */ }
}

// ============================================================================================================
// Boot
// ============================================================================================================
(async () => {
  shell();
  wire();
  // The example proof is built after the first paint; its space is reserved, so nothing shifts.
  ('requestIdleCallback' in window ? (window as any).requestIdleCallback : (f: () => void) => setTimeout(f, 50))(() => void heroPreview(), { timeout: 800 });
  setRequester('landlord');
  resetCover();
  const recipientView = route0();
  if (simulatedNoNano) setSimulateNoNano(true);
  setStatus();
  if (recipientView) { if (!store.get('mode')) mode = 'auto'; }
  if (q0.get('mode') && ['auto', 'device', 'rules'].includes(q0.get('mode')!)) mode = q0.get('mode') as Mode;
  const explicit = !!store.get('mode') || !!q0.get('mode');
  // Offline Rules never touches Firebase at all (0 outbound requests). Otherwise load Remote Config in the background.
  // The Firebase SDK loads after the first screen has painted, so it never delays it.
  // Wait for the first sign of use (a tap, a key, a scroll): visitors who only look never download it.
  const idle = () => new Promise<void>((r) => {
    const evs = ['pointerdown', 'keydown', 'touchstart', 'wheel', 'scroll'];
    const go = () => { evs.forEach((e) => removeEventListener(e, go, true)); r(); };
    evs.forEach((e) => addEventListener(e, go, { capture: true, passive: true, once: true }));
  });
  const flagsDone = explicit && mode !== 'auto' ? Promise.resolve(flags) : idle().then(ensureFlags);
  nano = simulatedNoNano ? 'unavailable' : await onDeviceStatus();
  setStatus();
  // Learn in the background whether the cloud is reachable, so Build never waits on a blocked network.
  if (cloudAI() && !nanoReady()) void idle().then(() => cloudReady());
  // Chrome already has Nano: load it into memory in the background so the first real request is fast (no download, no network).
  onWarmChange(() => renderNano());
  if (q0.has('diag')) startDiag();
  let qrT = 0; // keep the share QR at whole pixels per module when the window changes width
  let qrW = innerWidth;
  let snapT = 0; // and on whole pixels after scrolling (content above can sit at fractional heights)
  addEventListener('scroll', () => { clearTimeout(snapT); snapT = window.setTimeout(() => { if (!$('#shareCard').hidden) snapQr($('#qrWrap .qr')); }, 120); }, { passive: true });
  addEventListener('resize', () => { if (innerWidth === qrW) return; qrW = innerWidth; clearTimeout(qrT); qrT = window.setTimeout(() => { if (!$('#shareCard').hidden) void renderQr(); }, 200); });
  if (mode !== 'rules' && nanoReady()) void warmNano();
  void flagsDone.then((f) => {
    if (!explicit && ['auto', 'device', 'rules'].includes(f.mode_default)) { mode = f.mode_default as Mode; setStatus(); }
  });
  if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('/sw.js').catch(() => {});
  if (recipientView) return;
  if (q0.has('shared')) await openShared();
  if (q0.has('demo')) {
    const who = (q0.get('demo') || 'landlord') as RequesterId;
    setRequester(PRESETS.some((p) => p.id === who) ? who : 'landlord');
    $<HTMLInputElement>('#rent').value = '18000'; $<HTMLInputElement>('#loan').value = '50000';
    loadText(q0.has('statement') ? SAMPLE_STATEMENT : SAMPLE, q0.has('statement') ? 'Demo statement (synthetic)' : 'Demo SMS (synthetic)');
    if (q0.has('tamper')) $('#tamper').click();
    await busy($<HTMLButtonElement>('#build'), () => build());
    if (q0.has('seal') || q0.has('note')) await seal();
    if (q0.has('note')) await busy($<HTMLButtonElement>('#cover'), cover, 'Drafting…');
    return;
  }
})();
