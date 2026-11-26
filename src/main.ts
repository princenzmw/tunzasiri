import './style.css';
import { parseAll, type Txn } from './lib/parse';
import { SAMPLE } from './lib/sample';
import { CATEGORIES, ruleCategory, summarize, redactForCloud, ksh, type Summary } from './lib/insights';
import { configured, loadFlags, saveGoal, loadGoal, DEFAULTS, type Flags } from './lib/firebase';
import { initModels, setCloudAllowed, warmUp, onDeviceStatus, classifyParties, askPrivately, coachPlan, type Source } from './lib/ai';

const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

let flags: Flags = { ...DEFAULTS };
let txns: Txn[] = [];
let aiCats: Record<string, string> = {};
let summary: Summary | undefined;
let cloudAllowed = false;
let aiReady = false;

const catOf = (t: Txn) => (t.direction === 'out' && aiCats[t.party]) || ruleCategory(t);
const sourceLabel: Record<Source, string> = { on_device: 'On-device · Gemini Nano', in_cloud: 'Cloud · redacted totals only', rules: 'Rules · no AI' };
const pillClass: Record<Source, string> = { on_device: 'ok', in_cloud: 'cloud', rules: 'warn' };

$('#app').innerHTML = `
<section class="card span2">
  <h2>1 · Paste your M-Pesa SMS</h2>
  <p class="note">Copy confirmation messages from your phone (or a statement export) and paste them here. Nothing is uploaded: parsing happens in this browser tab.</p>
  <textarea id="sms" placeholder="SKA1B2C3D4 Confirmed. Ksh450.00 paid to ..."></textarea>
  <div class="row"><button id="analyse">Analyse privately</button><button class="ghost" id="demo">Load demo messages</button><span class="note" id="parsed"></span></div>
</section>
<section class="card"><h2>2 · Where the money went</h2><div id="kpis" class="kpis"></div><div id="bars"></div></section>
<section class="card"><h2>Ask about your money <span class="pill ok">stays on device</span></h2>
  <div class="row" style="margin-top:0"><input type="text" id="q" placeholder="e.g. How much did I spend on transport and betting?" /><button id="ask">Ask</button></div>
  <div class="row"><button class="ghost chip">What are my 3 biggest leaks?</button><button class="ghost chip">How much went to M-Pesa fees?</button><button class="ghost chip">Can I save KES 2,000 next month?</button></div>
  <div class="answer" id="answer">Answers come from Gemini Nano running on this device.</div><div class="row" id="answerSrc"></div>
</section>
<section class="card"><h2>3 · Your 4-week plan</h2>
  <label class="row note" style="margin-top:0"><input type="checkbox" id="cloud" /> Allow cloud fallback for the plan (only rounded category totals are sent)</label>
  <div class="row"><select id="goalCat">${CATEGORIES.filter((c) => c !== 'Income').map((c) => `<option>${c}</option>`).join('')}</select><input type="number" id="goalAmt" placeholder="Monthly limit (KES)" /><button class="ghost" id="saveGoal">Save goal</button></div>
  <div class="row"><button id="plan">Build my plan</button><span class="note" id="goalNote"></span></div>
  <div class="answer" id="planOut">Your plan appears here.</div><div class="row" id="planSrc"></div>
  <details><summary class="note">Exactly what may leave this device</summary><pre id="redacted">Analyse messages first.</pre></details>
</section>
<section class="card"><h2>Transactions</h2><div style="max-height:360px;overflow:auto"><table id="tbl"></table></div></section>`;

function setStatus(items: [string, string][]) {
  $('#status').innerHTML = items.map(([cls, t]) => `<span class="pill ${cls}">${esc(t)}</span>`).join('');
}

async function refreshStatus() {
  const s = await onDeviceStatus();
  const dev: [string, string] =
    s === 'available' ? ['ok', 'Gemini Nano ready'] :
    s === 'downloadable' || s === 'downloading' ? ['warn', 'Gemini Nano: tap Analyse to download'] :
    ['warn', 'On-device AI unavailable in this browser: rules mode'];
  setStatus([dev, configured ? ['ok', 'Firebase AI Logic + App Check'] : ['warn', 'Firebase not configured: offline demo'], cloudAllowed ? ['cloud', 'Cloud fallback ON (redacted)'] : ['ok', 'Cloud OFF']]);
  aiReady = s === 'available' && configured;
}

function render() {
  summary = summarize(txns, catOf);
  const s = summary;
  $('#parsed').textContent = `${txns.length} transactions parsed on-device${s.from ? ` · ${s.from} → ${s.to}` : ''}`;
  $('#kpis').innerHTML = [['Money in', ksh(s.income)], ['Money out', ksh(s.spend)], ['M-Pesa fees', ksh(s.fees)], ['Late-night spend', ksh(s.lateNightSpend)]]
    .map(([k, v]) => `<div class="kpi"><b>${v}</b><span>${k}</span></div>`).join('');
  const entries = Object.entries(s.byCategory).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...entries.map((e) => e[1]));
  $('#bars').innerHTML = entries.map(([c, v]) => `<div class="bar"><span>${esc(c)}</span><i style="width:${(v / max) * 100}%"></i><em>${ksh(v)}</em></div>`).join('') || '<p class="note">No spending yet.</p>';
  $('#tbl').innerHTML = '<tr><th>Date</th><th>Party</th><th>Category</th><th class="n">KES</th></tr>' + [...txns].reverse().map((t) =>
    `<tr><td>${t.date ?? ''} ${t.time ?? ''}</td><td>${esc(t.party || t.kind)}</td><td><span class="tag ${aiCats[t.party] ? 'ai' : ''}">${esc(catOf(t))}</span></td><td class="n ${t.direction === 'in' ? 'in' : ''}">${t.direction === 'in' ? '+' : '−'}${t.amount.toLocaleString('en-KE')}</td></tr>`).join('');
  $('#redacted').textContent = JSON.stringify(redactForCloud(s), null, 2);
}

function factsForModel(): string {
  const s = summary!;
  const lines = [
    `Period: ${s.from} to ${s.to}. Money in ${s.income}. Money out ${s.spend}. M-Pesa fees ${s.fees}. Late-night spend ${s.lateNightSpend}.`,
    'By category: ' + Object.entries(s.byCategory).map(([k, v]) => `${k} ${v}`).join('; '),
    'Top payees: ' + s.topParties.map((p) => `${p.party} ${p.total} (${p.n}x)`).join('; '),
    'Transactions: ' + txns.slice(-60).map((t) => `${t.date} ${t.direction === 'in' ? '+' : '-'}${t.amount} ${t.party || t.kind} [${catOf(t)}] fee ${t.fee}`).join(' | '),
  ];
  return lines.join('\n');
}

async function analyse() {
  const status = await warmUp(); // user gesture: may download Gemini Nano
  await refreshStatus();
  txns = parseAll($<HTMLTextAreaElement>('#sms').value);
  aiCats = {};
  render();
  if (!aiReady || status !== 'available') return;
  const unknown = [...new Set(txns.filter((t) => t.direction === 'out' && t.party && ruleCategory(t) === 'Other').map((t) => t.party))];
  const res = await classifyParties(unknown);
  if (res) { aiCats = res.value; render(); }
}

function rulesAnswer(q: string): string {
  const s = summary!;
  const ql = q.toLowerCase();
  const hits = CATEGORIES.filter((c) => ql.includes(c.split(' ')[0].toLowerCase()));
  if (/fee|cost|charge/.test(ql)) return `You paid ${ksh(s.fees)} in M-Pesa transaction fees.`;
  if (hits.length) return hits.map((c) => `${c}: ${ksh(s.byCategory[c] ?? 0)}`).join('\n');
  const top = Object.entries(s.byCategory).sort((a, b) => b[1] - a[1]).slice(0, 3);
  return 'Biggest categories: ' + top.map(([c, v]) => `${c} ${ksh(v)}`).join(', ') + '.\n(On-device AI is unavailable here, so this answer comes from simple rules.)';
}

async function ask(q: string) {
  if (!summary || !txns.length) { $('#answer').textContent = 'Paste and analyse your messages first.'; return; }
  $('#answer').textContent = '';
  let src: Source | undefined;
  if (aiReady) src = await askPrivately(q, factsForModel(), (t) => { $('#answer').textContent += t; });
  if (!src) { $('#answer').textContent = rulesAnswer(q); src = 'rules'; }
  $('#answerSrc').innerHTML = `<span class="pill ${pillClass[src]}">${sourceLabel[src]}</span>`;
}

async function plan() {
  if (!summary || !txns.length) { $('#planOut').textContent = 'Paste and analyse your messages first.'; return; }
  const g = `${$<HTMLSelectElement>('#goalCat').value} at most KES ${$<HTMLInputElement>('#goalAmt').value || 'a lower amount'} per month`;
  $('#planOut').textContent = '';
  let src: Source | undefined;
  if (configured) src = await coachPlan(redactForCloud(summary), g, (t) => { $('#planOut').textContent += t; });
  if (!src) {
    const s = summary; const top = Object.entries(s.byCategory).sort((a, b) => b[1] - a[1]);
    $('#planOut').textContent = `Week 1: cap ${top[0]?.[0] ?? 'your top category'} at ${ksh((top[0]?.[1] ?? 0) * 0.8 / 4)} a week.\nWeek 2: batch small sends to cut fees (you paid ${ksh(s.fees)}).\nWeek 3: move ${ksh(Math.max(500, s.income * 0.1))} to a locked savings account on payday.\nWeek 4: review: ${g}.\n(Template plan: turn on cloud fallback or use Chrome with Gemini Nano for a personalised plan.)`;
    src = 'rules';
  }
  $('#planSrc').innerHTML = `<span class="pill ${pillClass[src]}">${sourceLabel[src]}</span>`;
}

$('#demo').onclick = () => { $<HTMLTextAreaElement>('#sms').value = SAMPLE; analyse(); };
$('#analyse').onclick = analyse;
$('#ask').onclick = () => ask($<HTMLInputElement>('#q').value || 'Summarise my month');
document.querySelectorAll<HTMLButtonElement>('.chip').forEach((b) => (b.onclick = () => { $<HTMLInputElement>('#q').value = b.textContent!; ask(b.textContent!); }));
$('#plan').onclick = plan;
$<HTMLInputElement>('#cloud').onchange = (e) => { cloudAllowed = (e.target as HTMLInputElement).checked; setCloudAllowed(flags, cloudAllowed); refreshStatus(); };
$('#saveGoal').onclick = async () => {
  const synced = await saveGoal({ category: $<HTMLSelectElement>('#goalCat').value, monthlyLimitKES: Number($<HTMLInputElement>('#goalAmt').value) || 0 });
  $('#goalNote').textContent = synced ? 'Goal saved (anonymous Firestore sync).' : 'Goal saved on this device.';
};

(async () => {
  flags = await loadFlags();
  cloudAllowed = flags.allow_cloud_coach_default;
  $<HTMLInputElement>('#cloud').checked = cloudAllowed;
  initModels(flags);
  const g = await loadGoal().catch(() => undefined);
  if (g) { $<HTMLSelectElement>('#goalCat').value = g.category; $<HTMLInputElement>('#goalAmt').value = String(g.monthlyLimitKES || ''); }
  await refreshStatus();
})();
