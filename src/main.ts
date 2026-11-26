import './style.css';
import { parseAll, type Txn } from './lib/parse';
import { SAMPLE } from './lib/sample';
import { CATEGORIES, ruleCategory, summarize, redactForCloud, ksh, type Summary } from './lib/insights';
import { configured, appCheckOn, loadFlags, saveGoal, loadGoal, DEFAULTS, type Flags } from './lib/firebase';
import { initModels, setCloudAllowed, warmUp, onDeviceStatus, classifyParties, askPrivately, askRedacted, coachPlan, type Source } from './lib/ai';

const MAX_INPUT = 300_000; // ~2,000 SMS; keeps parsing instant on low-end phones
const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

let flags: Flags = { ...DEFAULTS };
let txns: Txn[] = [];
let aiCats: Record<string, string> = {};
let summary: Summary | undefined;
let cloudAllowed = false;
let nano = 'unknown';
const ledger = { on_device: 0, in_cloud: 0, rules: 0, cloudBytes: 0 };

const nanoReady = () => nano === 'available' && configured;
const catOf = (t: Txn) => (t.direction === 'out' && aiCats[t.party]) || ruleCategory(t);
const LABEL: Record<Source, string> = { on_device: '🔒 On-device · Gemini Nano', in_cloud: '☁️ Cloud · redacted totals only', rules: '⚙️ Rules · no AI' };
const PILL: Record<Source, string> = { on_device: 'ok', in_cloud: 'cloud', rules: 'warn' };

$('#app').innerHTML = `
<section class="hero span2">
  <div>
    <h2>Know where your M-Pesa went, without handing your SMS to anyone.</h2>
    <p>Hesabu reads your M-Pesa confirmation messages and coaches you to save. The AI runs <b>on your device</b> with Gemini Nano through Firebase AI Logic. The cloud is an opt-in fallback that only ever sees rounded totals.</p>
  </div>
  <ol class="flow" aria-label="How Hesabu handles your data">
    <li><b>1. Parse</b><span>SMS → transactions, in this tab</span></li>
    <li><b>2. Understand</b><span>Gemini Nano on-device</span></li>
    <li><b>3. Redact</b><span>names, phones, codes removed</span></li>
    <li><b>4. Plan</b><span>on-device, or cloud if you allow</span></li>
  </ol>
</section>
<section class="card span2">
  <h2>1 · Paste your M-Pesa SMS</h2>
  <p class="note">Copy confirmation messages from your phone and paste them here. Nothing is uploaded: parsing happens in this browser tab.</p>
  <label for="sms" class="sr">M-Pesa messages</label>
  <textarea id="sms" maxlength="${MAX_INPUT}" placeholder="SKA1B2C3D4 Confirmed. Ksh450.00 paid to ..."></textarea>
  <div class="row"><button id="analyse">Analyse privately</button><button class="ghost" id="demo">Load demo messages</button><button class="ghost" id="clear">Clear</button><span class="note" id="parsed" role="status"></span></div>
</section>
<section class="card"><h2>2 · Where the money went</h2><div id="kpis" class="kpis"></div><div id="bars"><p class="note">Analyse your messages to see your month.</p></div></section>
<section class="card"><h2>Ask about your money</h2>
  <div class="row" style="margin-top:0"><label for="q" class="sr">Question</label><input type="text" id="q" maxlength="300" placeholder="e.g. How much did I spend on transport and betting?" /><button id="ask">Ask</button></div>
  <div class="row"><button class="ghost chip">What are my 3 biggest leaks?</button><button class="ghost chip">How much went to M-Pesa fees?</button><button class="ghost chip">Can I save KES 2,000 next month?</button></div>
  <div class="answer" id="answer" aria-live="polite">Answers come from Gemini Nano running on this device.</div><div class="row" id="answerSrc"></div>
</section>
<section class="card"><h2>3 · Your 4-week plan</h2>
  <label class="row note toggle" style="margin-top:0"><input type="checkbox" id="cloud" /> Allow cloud fallback (only rounded category totals are sent)</label>
  <div class="row"><label for="goalCat" class="sr">Goal category</label><select id="goalCat">${CATEGORIES.filter((c) => c !== 'Income').map((c) => `<option>${c}</option>`).join('')}</select><label for="goalAmt" class="sr">Monthly limit</label><input type="number" min="0" step="100" id="goalAmt" placeholder="Monthly limit (KES)" /><button class="ghost" id="saveGoal">Save goal</button></div>
  <div class="row"><button id="plan">Build my plan</button><span class="note" id="goalNote" role="status"></span></div>
  <div class="answer" id="planOut" aria-live="polite">Your plan appears here.</div><div class="row" id="planSrc"></div>
</section>
<section class="card"><h2>Privacy ledger</h2>
  <div class="kpis three" id="ledger"></div>
  <details open><summary class="note">Exactly what may leave this device</summary><pre id="redacted">Analyse messages first.</pre></details>
</section>
<section class="card span2"><h2>Transactions <span class="note" id="aiNote"></span></h2><div class="scroll"><table id="tbl"><tr><td class="note">No transactions yet.</td></tr></table></div></section>`;

function toast(msg: string) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.append(t);
  setTimeout(() => t.remove(), 4000);
}

function setStatus() {
  const dev: [string, string] =
    nano === 'available' ? ['ok', '🔒 Gemini Nano ready'] :
    nano === 'downloadable' || nano === 'downloading' ? ['warn', 'Gemini Nano: click Analyse to download'] :
    ['warn', 'No on-device model here'];
  const items: [string, string][] = [dev,
    configured ? ['ok', appCheckOn() ? 'Firebase AI Logic · App Check' : 'Firebase AI Logic · App Check missing'] : ['warn', 'Firebase not configured: offline demo'],
    cloudAllowed ? ['cloud', '☁️ Cloud fallback ON (redacted)'] : ['ok', 'Cloud OFF']];
  $('#status').innerHTML = items.map(([c, t]) => `<span class="pill ${c}">${esc(t)}</span>`).join('');
}

function renderLedger() {
  $('#ledger').innerHTML = [['On-device answers', ledger.on_device], ['Cloud answers', ledger.in_cloud], ['Bytes of personal data sent', 0]]
    .map(([k, v]) => `<div class="kpi"><b>${v}</b><span>${k}</span></div>`).join('') +
    `<p class="note" style="grid-column:1/-1;margin:4px 0 0">Redacted summary bytes sent to the cloud so far: ${ledger.cloudBytes}</p>`;
}

function record(src: Source, sentBytes = 0) { ledger[src]++; ledger.cloudBytes += src === 'in_cloud' ? sentBytes : 0; renderLedger(); }

function render() {
  summary = summarize(txns, catOf);
  const s = summary;
  $('#parsed').textContent = txns.length ? `${txns.length} transactions parsed on-device · ${s.from} → ${s.to}` : 'No M-Pesa confirmations found. Each message should start with its code, e.g. "SKA1B2C3D4 Confirmed."';
  $('#kpis').innerHTML = [['Money in', ksh(s.income)], ['Money out', ksh(s.spend)], ['M-Pesa fees', ksh(s.fees)], ['Late-night spend', ksh(s.lateNightSpend)]]
    .map(([k, v]) => `<div class="kpi"><b>${v}</b><span>${k}</span></div>`).join('');
  const entries = Object.entries(s.byCategory).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...entries.map((e) => e[1]));
  $('#bars').innerHTML = entries.map(([c, v]) => `<div class="bar"><span>${esc(c)}</span><i style="width:${(v / max) * 100}%"></i><em>${ksh(v)} · ${Math.round((v / Math.max(1, s.spend)) * 100)}%</em></div>`).join('') || '<p class="note">No spending yet.</p>';
  $('#tbl').innerHTML = '<tr><th>Date</th><th>Party</th><th>Type</th><th>Category</th><th class="n">KES</th><th class="n">Fee</th></tr>' + [...txns].reverse().map((t) =>
    `<tr><td>${t.date ?? ''} ${t.time ?? ''}</td><td>${esc(t.party || '—')}</td><td>${t.kind}</td><td><span class="tag ${aiCats[t.party] ? 'ai' : ''}">${esc(catOf(t))}${aiCats[t.party] ? ' ✦' : ''}</span></td><td class="n ${t.direction === 'in' ? 'in' : ''}">${t.direction === 'in' ? '+' : '−'}${t.amount.toLocaleString('en-KE')}</td><td class="n">${t.fee ? t.fee : ''}</td></tr>`).join('');
  $('#aiNote').textContent = Object.keys(aiCats).length ? `✦ = categorised by Gemini Nano on-device (${Object.keys(aiCats).length} merchants)` : '';
  $('#redacted').textContent = JSON.stringify(redactForCloud(s), null, 2);
}

function factsForModel(): string {
  const s = summary!;
  return [
    `Period: ${s.from} to ${s.to}. Money in ${s.income}. Money out ${s.spend}. M-Pesa fees ${s.fees}. Late-night spend ${s.lateNightSpend}.`,
    'By category: ' + Object.entries(s.byCategory).map(([k, v]) => `${k} ${v}`).join('; '),
    'Top payees: ' + s.topParties.map((p) => `${p.party} ${p.total} (${p.n}x)`).join('; '),
    'Transactions: ' + txns.slice(-60).map((t) => `${t.date} ${t.direction === 'in' ? '+' : '-'}${t.amount} ${t.party || t.kind} [${catOf(t)}] fee ${t.fee}`).join(' | '),
  ].join('\n');
}

async function busy<T>(btn: HTMLButtonElement, fn: () => Promise<T>): Promise<T | undefined> {
  if (btn.disabled) return;
  const label = btn.textContent; btn.disabled = true; btn.textContent = 'Working…';
  try { return await fn(); } catch (e) { toast('Something went wrong: ' + (e as Error).message); } finally { btn.disabled = false; btn.textContent = label; }
}

async function analyse() {
  const raw = $<HTMLTextAreaElement>('#sms').value.slice(0, MAX_INPUT);
  nano = await warmUp(); // user gesture: may download Gemini Nano on first use
  setStatus();
  txns = parseAll(raw);
  aiCats = {};
  render();
  if (!nanoReady() || !txns.length) return;
  const unknown = [...new Set(txns.filter((t) => t.direction === 'out' && t.party && ruleCategory(t) === 'Other').map((t) => t.party))].slice(0, 40);
  const res = await classifyParties(unknown);
  if (res) { aiCats = res.value; record(res.source); render(); }
}

function rulesAnswer(q: string): string {
  const s = summary!; const ql = q.toLowerCase();
  const hits = CATEGORIES.filter((c) => ql.includes(c.split(' ')[0].toLowerCase()));
  if (/fee|cost|charge/.test(ql)) return `You paid ${ksh(s.fees)} in M-Pesa transaction fees.`;
  if (hits.length) return hits.map((c) => `${c}: ${ksh(s.byCategory[c] ?? 0)}`).join('\n');
  const top = Object.entries(s.byCategory).sort((a, b) => b[1] - a[1]).slice(0, 3);
  return 'Biggest categories: ' + top.map(([c, v]) => `${c} ${ksh(v)}`).join(', ') + '.';
}

async function ask(q: string) {
  if (!summary || !txns.length) { $('#answer').textContent = 'Paste and analyse your messages first.'; return; }
  const out = $('#answer'); out.textContent = '';
  let src: Source | undefined;
  if (nanoReady()) src = await askPrivately(q, factsForModel(), (t) => { out.textContent += t; });
  if (!src && cloudAllowed && configured) {
    const red = redactForCloud(summary);
    src = await askRedacted(q, red, (t) => { out.textContent += t; });
    if (src) record(src, JSON.stringify(red).length);
  } else if (src) record(src);
  if (!src) { out.textContent = rulesAnswer(q); src = 'rules'; record(src); }
  $('#answerSrc').innerHTML = `<span class="pill ${PILL[src]}">${LABEL[src]}</span>`;
}

async function plan() {
  if (!summary || !txns.length) { $('#planOut').textContent = 'Paste and analyse your messages first.'; return; }
  const g = `${$<HTMLSelectElement>('#goalCat').value} at most KES ${$<HTMLInputElement>('#goalAmt').value || 'a lower amount'} per month`;
  const out = $('#planOut'); out.textContent = '';
  const red = redactForCloud(summary);
  let src: Source | undefined;
  if (configured && (nanoReady() || cloudAllowed)) src = await coachPlan(red, g, (t) => { out.textContent += t; });
  if (src) record(src, JSON.stringify(red).length);
  if (!src) {
    const s = summary; const top = Object.entries(s.byCategory).sort((a, b) => b[1] - a[1]);
    out.textContent = `Week 1 · Cap ${top[0]?.[0] ?? 'your top category'} at ${ksh(((top[0]?.[1] ?? 0) * 0.8) / 4)} a week (20% less).\nWeek 2 · Batch small sends to cut fees (you paid ${ksh(s.fees)}).\nWeek 3 · On payday, move ${ksh(Math.max(500, s.income * 0.1))} to locked savings first.\nWeek 4 · Review your goal: ${g}.`;
    src = 'rules'; record(src);
  }
  $('#planSrc').innerHTML = `<span class="pill ${PILL[src]}">${LABEL[src]}</span>`;
}

$('#demo').onclick = () => { $<HTMLTextAreaElement>('#sms').value = SAMPLE; busy($<HTMLButtonElement>('#analyse'), analyse); };
$('#clear').onclick = () => { $<HTMLTextAreaElement>('#sms').value = ''; txns = []; aiCats = {}; render(); };
$('#analyse').onclick = (e) => busy(e.currentTarget as HTMLButtonElement, analyse);
$('#ask').onclick = (e) => busy(e.currentTarget as HTMLButtonElement, () => ask($<HTMLInputElement>('#q').value.trim() || 'Summarise my month'));
$<HTMLInputElement>('#q').onkeydown = (e) => { if (e.key === 'Enter') $('#ask').click(); };
document.querySelectorAll<HTMLButtonElement>('.chip').forEach((b) => (b.onclick = () => { $<HTMLInputElement>('#q').value = b.textContent!; $('#ask').click(); }));
$('#plan').onclick = (e) => busy(e.currentTarget as HTMLButtonElement, plan);
$<HTMLInputElement>('#cloud').onchange = (e) => { cloudAllowed = (e.target as HTMLInputElement).checked; setCloudAllowed(flags, cloudAllowed); setStatus(); };
$('#saveGoal').onclick = (e) => busy(e.currentTarget as HTMLButtonElement, async () => {
  const synced = await saveGoal({ category: $<HTMLSelectElement>('#goalCat').value, monthlyLimitKES: Math.max(0, Number($<HTMLInputElement>('#goalAmt').value) || 0) });
  $('#goalNote').textContent = synced ? 'Goal saved (anonymous Firestore sync).' : 'Goal saved on this device.';
});

(async () => {
  renderLedger();
  flags = await loadFlags();
  cloudAllowed = flags.allow_cloud_coach_default;
  $<HTMLInputElement>('#cloud').checked = cloudAllowed;
  initModels(flags);
  nano = await onDeviceStatus();
  setStatus();
  const g = await loadGoal().catch(() => undefined);
  if (g) { $<HTMLSelectElement>('#goalCat').value = g.category; $<HTMLInputElement>('#goalAmt').value = String(g.monthlyLimitKES || ''); }
  if (new URLSearchParams(location.search).has('demo')) $('#demo').click();
})();
