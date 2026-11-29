import { describe, it, expect } from 'vitest';
import { parseAll } from '../src/lib/parse';
import { SAMPLE } from '../src/lib/sample';
import { CLAIMS, PRESETS, computeAll, compute, recurringRecipients } from '../src/lib/proof';
import { InferenceMode } from 'firebase/ai';
import { resolveMode } from '../src/lib/firebase';
import { minimizeSelection, pickPayload, pickPrompt, scrubRequest, payloadHasNoFigures, coverPayload, coverPrompt, fillCover, coverHasOwnFigures, PERIOD_TOKEN, BULLETS_TOKEN, PROOF_TOKEN, routeFor, withTimeout, sourceOf, describeAIError, coverTemplate, STREAM_STALL_MS, placeBullets, coverBullets, coverWordingProblem, coverUsesAI, firstBudget, AI_TIMEOUT_MS, COLD_BUDGET_MS, DEVICE_FIRST_MS, DEVICE_CAP_MS, CLOUD_CAP_MS, budgetFor, drainStream, tidyCover, normalizeTokens, previewCover, type DiagCall, coverClaims, polishCover, coreFacts, withCore } from '../src/lib/ai';

const txns = parseAll(SAMPLE);
const rentKey = recurringRecipients(txns, 18000).find((r) => r.party === 'SUNRISE HOMES')!.key;
const facts = [...computeAll(CLAIMS.map((c) => c.id), { txns, rentKES: 18000, rentMode: 'mpesa', rentParties: [rentKey], incomeLabel: 'salary', declaredIncome: 48000 }), compute('rent_declared', { txns, rentMode: 'third_party' })!];
const landlordPreset = PRESETS.find((p) => p.id === 'landlord')!;

describe('AI data minimization and payload scrubbing', () => {
  it('trims an over-selection of all facts down to the requester minimum', () => {
    const dumped = facts.map((f) => ({ id: f.id, sentence: `Custom phrasing: ${f.display}` }));
    const res = minimizeSelection(dumped, landlordPreset.claims, '', facts, ['who you send money to']);
    const ids = res.claims.map((c) => c.id);
    expect(ids).toEqual(['period', 'avg_income', 'income_months', 'rent_ratio', 'min_end_balance']);
    expect(res.claims[1].sentence).toContain('Custom phrasing:');
    expect(res.withheld.some((w) => /lowest monthly income/i.test(w))).toBe(true);
    expect(res.withheld.length).toBeLessThanOrEqual(6);
  });

  it('keeps explicitly requested facts alongside typical landlord facts', () => {
    const dumped = facts.map((f) => ({ id: f.id, sentence: f.display }));
    const res = minimizeSelection(dumped, landlordPreset.claims, 'also check my savings balance', facts, []);
    const ids = res.claims.map((c) => c.id);
    expect(ids).toContain('savings');
    expect(ids).toContain('avg_end_balance');
    expect(ids).not.toContain('loan_repayments');
  });

  it('always injects period and deduplicates repeated claims', () => {
    const res = minimizeSelection(
      [
        { id: 'avg_income', sentence: 'Income is KES 49,000.' },
        { id: 'avg_income', sentence: 'Duplicate.' },
      ],
      landlordPreset.claims,
      '',
      facts,
      [],
    );
    expect(res.claims.map((c) => c.id)).toEqual(['period', 'avg_income']);
  });

  it('scrubs phones, emails, ID numbers and every 3+ digit figure from the request', () => {
    const r = scrubRequest('Call 0712345678 or 0110222333 or +254 722 111 222, email jane@example.com, ID 29481234. I earn KES 49,000 and 50k.');
    expect(r).not.toMatch(/0712345678|0110222333|722 111 222|jane@example\.com|29481234|49,000|50k/);
  });
});

describe('zero-figure payloads (the privacy rule)', () => {
  const input = { requester: 'Landlord / agent', request: 'Need to see I can pay KES 18,000 rent, income 49000', facts, sendRequest: true, typical: landlordPreset.claims };

  it('the picker payload carries fact names only, never values or wording with figures', () => {
    const p = pickPayload(input);
    expect(payloadHasNoFigures(p, facts)).toBe(true);
    const s = JSON.stringify(p);
    for (const f of facts) expect(s).not.toContain(f.display);
    expect(s).not.toMatch(/KIBO|NAIVAS|NJERI|SUNRISE/);
    expect(p.availableFacts.map((f) => f.id)).toContain('avg_income');
    expect(Object.keys(p).sort()).toEqual(['availableFacts', 'request', 'requester', 'typical']);
    expect(pickPayload({ ...input, sendRequest: false }).request).toBe('');
  });

  it('the picker prompt text itself has no figures from the statement', () => {
    const prompt = pickPrompt(pickPayload(input));
    expect(payloadHasNoFigures(prompt, facts)).toBe(true);
  });

  it('the cover-note payload and prompt carry placeholders, not numbers', () => {
    const ci = { requester: 'landlord', lang: 'en' as const, period: 'Sep 2026 – Nov 2026', hash: 'TS-AAAA-BBBB-CCCC',
      claims: facts.slice(1, 4).map((f) => ({ id: f.id, label: f.label, text: f.display, textSw: f.displaySw })) };
    const p = coverPayload(ci);
    expect(payloadHasNoFigures(p, facts)).toBe(true);
    expect(payloadHasNoFigures(coverPrompt(p), facts)).toBe(true);
    expect(JSON.stringify(p)).not.toContain('TS-AAAA');
    expect(p.placeholders).toEqual([PERIOD_TOKEN, BULLETS_TOKEN, PROOF_TOKEN]);
    expect(Object.keys(p).sort()).toEqual(['language', 'placeholders', 'requester']);
    for (const c of ci.claims) { expect(JSON.stringify(p)).not.toContain(c.text); expect(coverPrompt(p)).not.toContain(c.textSw); }
  });

  const ci = (lang: 'en' | 'sw') => ({ requester: 'landlord', lang, period: 'Sep 2026 – Nov 2026', hash: 'TS-AAAA-BBBB-CCCC',
    claims: [{ id: 'avg_income', label: 'Average monthly income', text: 'KES 49,000 received per month on average over 3 months', textSw: 'Wastani wa KES 49,000 kwa mwezi kwa miezi 3' }] });
  const raw = `Hello,\nMy summary covers ${PERIOD_TOKEN}:\n${BULLETS_TOKEN}\nProof ID ${PROOF_TOKEN}.`;

  it('fills the three placeholders on the device (English)', () => {
    const filled = fillCover(raw, ci('en'))!;
    expect(filled).toContain('\u2022 KES 49,000 received per month');
    expect(filled).toContain('TS-AAAA-BBBB-CCCC');
    expect(filled).toContain('Sep 2026 – Nov 2026');
    expect(filled).not.toMatch(/\{[A-Z_]+\}/);
  });

  it('fills with native Kiswahili claim text when the language is Kiswahili', () => {
    const filled = fillCover(raw, ci('sw'))!;
    expect(filled).toContain('Wastani wa KES 49,000 kwa mwezi');
    expect(filled).not.toContain('received per month');
  });

  it('a missing placeholder or invented figures means the deterministic template is used instead', () => {
    expect(fillCover('Hello without tokens', ci('en'))).toBeUndefined();
    expect(fillCover(`Hi ${PERIOD_TOKEN} ${BULLETS_TOKEN}`, ci('en'))).toBeUndefined(); // no Proof ID
    expect(coverHasOwnFigures('I earn about 60,000 a month ' + BULLETS_TOKEN)).toBe(true);
    expect(coverHasOwnFigures(raw)).toBe(false);
    const t = coverTemplate(ci('sw'));
    expect(t).toContain('Wastani wa KES 49,000');
    expect(t).toContain('TS-AAAA-BBBB-CCCC');
  });
});

describe('Kiswahili claim text', () => {
  it('every claim has native displaySw, with the same figures, and no names or numbers from the raw statement', () => {
    expect(facts.length).toBe(CLAIMS.length - 1); // other_income needs one-off money (the demo has none); covered in quirks tests
    for (const f of facts) {
      expect(f.displaySw.length).toBeGreaterThan(8);
      expect(f.displaySw).not.toBe(f.display);
      expect(f.displaySw).not.toMatch(/KIBO|NAIVAS|NJERI|SUNRISE|\b07\d{8}\b/);
      const figs = (t: string) => (t.match(/KES [\d,]+|\d+%/g) ?? []).join('|');
      expect(figs(f.displaySw)).toBe(figs(f.display));
    }
  });
});

describe('errors and timeouts', () => {
  it('maps HTTP 429 / quota errors to a calm reason (the app then silently falls back to rules)', () => {
    expect(describeAIError(new Error('[GoogleGenerativeAI Error]: 429 Too Many Requests'))).toBe('the free AI quota is busy');
    expect(describeAIError({ message: 'RESOURCE_EXHAUSTED: quota exceeded' })).toBe('the free AI quota is busy');
    expect(describeAIError(new Error('timeout'))).toBe('the AI took too long');
    expect(describeAIError(new Error('cloud unreachable'))).toBe('the cloud is not reachable');
    expect(describeAIError(new Error('cloud still connecting'))).toBe('the cloud was still connecting');
    expect(describeAIError(new Error('stalled: no data for 5 s'))).toBe('the AI took too long');
    expect(describeAIError(new Error('App Check token rejected 403'))).toBe('the cloud could not verify this browser');
  });
  it('a stream that stops yielding is cut off after the 5 s stall limit', async () => {
    expect(STREAM_STALL_MS).toBe(5000);
    const stalled = { next: () => new Promise<never>(() => {}) };
    await expect(withTimeout(stalled.next(), 20)).rejects.toThrow(/timeout/);
  });
});

describe('Remote Config mode_default', () => {
  it('uses mode_default when set remotely, falls back to allow_cloud_default, else auto', () => {
    expect(resolveMode('rules', 'remote', true, 'remote')).toBe('rules');
    expect(resolveMode('device', 'remote', true, 'default')).toBe('device');
    expect(resolveMode('auto', 'default', false, 'remote')).toBe('device');
    expect(resolveMode('auto', 'default', true, 'remote')).toBe('auto');
    expect(resolveMode('auto', 'default', false, 'default')).toBe('auto');
    expect(resolveMode('bogus', 'remote', false, 'default')).toBe('auto');
  });
});

describe('hybrid routing', () => {
  it('maps modes and Nano state to Firebase AI Logic inference modes', () => {
    expect(routeFor('auto', 'available')).toBe(InferenceMode.PREFER_ON_DEVICE);
    expect(routeFor('auto', 'downloadable')).toBe(InferenceMode.ONLY_IN_CLOUD);
    expect(routeFor('auto', 'unsupported')).toBe(InferenceMode.ONLY_IN_CLOUD);
    expect(routeFor('auto', 'available', true)).toBe(InferenceMode.ONLY_IN_CLOUD);
    expect(routeFor('device', 'available')).toBe(InferenceMode.ONLY_ON_DEVICE);
    expect(routeFor('device', 'unsupported')).toBeUndefined();
    expect(routeFor('rules', 'available')).toBeUndefined();
  });

  it('reports where a call ran, never over-claiming on-device', () => {
    expect(sourceOf(undefined, InferenceMode.ONLY_IN_CLOUD)).toBe('in_cloud');
    expect(sourceOf('on_device', InferenceMode.ONLY_IN_CLOUD)).toBe('in_cloud');
    expect(sourceOf(undefined, InferenceMode.ONLY_ON_DEVICE)).toBe('on_device');
    expect(sourceOf(undefined, InferenceMode.PREFER_ON_DEVICE)).toBe('in_cloud');
    expect(sourceOf('on_device', InferenceMode.PREFER_ON_DEVICE)).toBe('on_device');
  });

  it('withTimeout rejects a promise that never settles', async () => {
    await expect(withTimeout(new Promise(() => {}), 30)).rejects.toThrow(/timeout/);
  });
});


describe('cover note layout: bullets always on their own lines', () => {
  const mk = (lang: 'en' | 'sw') => ({ requester: 'landlord / agent', lang, period: 'Sep 2026 – Nov 2026', hash: 'TS-AAAA-BBBB-CCCC',
    claims: [{ id: 'avg_income', label: 'x', text: 'KES 49,000 received per month on average over 3 months', textSw: 'Wastani wa KES 49,000 kwa mwezi kwa miezi 3' },
             { id: 'steady', label: 'y', text: 'Steady income in 3 of 3 months', textSw: 'Kipato thabiti katika miezi 3 kati ya 3' }] });
  const lines = (t: string) => t.split('\n');
  const bulletLines = (t: string) => lines(t).filter((l) => l.startsWith('\u2022 '));

  it('the exact bug: "Kwa ujumla, {CLAIMS_BULLETS}" no longer leaves a dangling comma or inline bullet', () => {
    const f = fillCover(`Habari, muhtasari wangu wa ${PERIOD_TOKEN}. Kwa ujumla, ${BULLETS_TOKEN} Kitambulisho ${PROOF_TOKEN}.`, mk('sw'))!;
    expect(f).toContain('Kwa ujumla:\n\n\u2022 Wastani wa KES 49,000');
    expect(f).not.toMatch(/ujumla,\s*[\u2022-]/);
    expect(bulletLines(f)).toHaveLength(2);
    expect(f).toContain('\n\nKitambulisho TS-AAAA-BBBB-CCCC.');
  });

  it('works wherever the model puts the token, in both languages', () => {
    for (const lang of ['en', 'sw'] as const) {
      for (const raw of [
        `Hello. In short, ${BULLETS_TOKEN} Proof ${PROOF_TOKEN} ${PERIOD_TOKEN}`,
        `Hello ${PERIOD_TOKEN}.\n${BULLETS_TOKEN}\nProof ${PROOF_TOKEN}`,
        `Hello ${PERIOD_TOKEN}:\n\n${BULLETS_TOKEN}\n\nProof ${PROOF_TOKEN}`,
        `${BULLETS_TOKEN} Proof ${PROOF_TOKEN} ${PERIOD_TOKEN}`,
        `Hello - ${BULLETS_TOKEN} - Proof ${PROOF_TOKEN} ${PERIOD_TOKEN}`,
      ]) {
        const f = fillCover(raw, mk(lang))!;
        expect(bulletLines(f)).toHaveLength(2);
        const l = lines(f); const first = l.findIndex((x) => x.startsWith('\u2022 '));
        if (first > 0) { expect(l[first - 1]).toBe(''); expect(l[first - 2]).toMatch(/[.:!?]$/); } // blank line, then a lead-in sentence
        expect(l.filter((x) => x.startsWith('\u2022 ')).every((x) => !/[,;]\s*\u2022/.test(x))).toBe(true);
        expect(f).not.toMatch(/\{[A-Z_]+\}/);
        expect(f).not.toMatch(/\n{3,}/);
      }
    }
  });

  it('the vetted templates use the same layout (lead-in sentence, blank line, bullets)', () => {
    for (const lang of ['en', 'sw'] as const) {
      const t = coverTemplate(mk(lang));
      expect(bulletLines(t)).toHaveLength(2);
      expect(t).toMatch(/:\n\n\u2022 /);
      expect(t).toContain('TS-AAAA-BBBB-CCCC');
    }
  });

  it('placeBullets alone: lead-in punctuation repaired, trailing text starts a paragraph', () => {
    expect(placeBullets(`So, ${BULLETS_TOKEN} thanks`, '\u2022 a')).toBe('So:\n\n\u2022 a\n\nThanks');
    expect(coverBullets(mk('en'))).toBe('\u2022 KES 49,000 received per month on average over 3 months\n\u2022 Steady income in 3 of 3 months');
  });
});

describe('Kiswahili is vetted wording, not AI prose', () => {
  it('AI is used for English notes only', () => {
    expect(coverUsesAI('en')).toBe(true);
    expect(coverUsesAI('sw')).toBe(false);
  });
  it('the Kiswahili template is complete: greeting, period, bullets, Proof ID line, closing, per requester', () => {
    for (const requester of ['landlord / agent', 'lender / sacco', 'employer / hr', 'someone else']) {
      const t = coverTemplate({ requester, lang: 'sw', period: 'Sep 2026 – Nov 2026', hash: 'TS-AAAA-BBBB-CCCC', claims: [{ id: 'a', label: 'a', text: 'x', textSw: 'Wastani wa KES 49,000 kwa mwezi' }] });
      expect(t.startsWith('Habari,')).toBe(true);
      expect(t).toContain('kipindi cha Sep 2026 – Nov 2026');
      expect(t).toContain('\u2022 Wastani wa KES 49,000 kwa mwezi');
      expect(t).toContain('Proof ID: TS-AAAA-BBBB-CCCC');
      expect(t.trim().endsWith('Asante kwa muda wako.')).toBe(true);
      expect(t).not.toMatch(/\{[A-Z_]+\}/);
    }
    expect(coverTemplate({ requester: 'landlord / agent', lang: 'sw', period: 'p', hash: 'h', claims: [] })).toContain('kulipa kodi');
    expect(coverTemplate({ requester: 'lender / sacco', lang: 'sw', period: 'p', hash: 'h', claims: [] })).toContain('kulipa mkopo');
    expect(coverTemplate({ requester: 'employer / hr', lang: 'sw', period: 'p', hash: 'h', claims: [] })).toContain('kuthibitisha kipato');
  });
});

describe('wording gate for AI-written English notes', () => {
  const good = `Hello, thank you for asking for my M-Pesa statement. I would like to share a verified summary for ${PERIOD_TOKEN} instead, because it contains what you need to decide. Here is what it shows:\n${BULLETS_TOKEN}\nYou can check it with proof ID ${PROOF_TOKEN}, and I am happy to answer any question. Thank you for your time.`;
  it('accepts a normal polite note', () => {
    expect(coverWordingProblem(good.replace('Here is what it shows', 'This is what it shows'))).toBeUndefined();
  });
  it('rejects garbled, foreign, repetitive, boilerplate or off-tone text', () => {
    expect(coverWordingProblem('Mtu mwanangu, huu ni kifupi cha wafanyakazi, na ninaamini unatosha kwa mtazamo wako. Asante sana kwa upendaji wako ' + BULLETS_TOKEN + ' ' + PROOF_TOKEN)).toBeTruthy();
    expect(coverWordingProblem('Here is a polite note you can send:\n' + good)).toBe('chat boilerplate'); // chatty model lead-in
    expect(coverWordingProblem(good)).toBeUndefined(); // "Here is what it shows:" is the tenant's own phrasing
    expect(coverWordingProblem('Hello hello hello I thank you thank you for the the summary of my statement please check it kindly today ' + BULLETS_TOKEN)).toBeTruthy();
    expect(coverWordingProblem('Short. ' + BULLETS_TOKEN)).toBe('length');
    expect(coverWordingProblem('Thank you. I am sharing a summary of my statement with you because it is enough to decide. \u{1F600} I hope it helps and I am happy to answer questions, thanks. ' + BULLETS_TOKEN)).toBe('unexpected characters');
    expect(coverWordingProblem('The weather today is quite nice and the sky is blue so we can all go to the market and buy some fresh fruit and vegetables for the whole family to eat later tonight at home ' + BULLETS_TOKEN)).toBeTruthy();
  });
});

describe('Nano budgets (real integrated-GPU laptops need more than 8 s)', () => {
  it('on-device: 45 s while Nano loads, 30 s once warm; cloud keeps 8 s', () => {
    expect(firstBudget('cold', true)).toBe(COLD_BUDGET_MS);
    expect(firstBudget('warming', true)).toBe(COLD_BUDGET_MS);
    expect(firstBudget('warm', true)).toBe(DEVICE_FIRST_MS);
    expect(DEVICE_FIRST_MS).toBeGreaterThanOrEqual(25000);
    expect(firstBudget('warm', false)).toBe(AI_TIMEOUT_MS);
    expect(budgetFor(true, 'warm')).toEqual({ first: DEVICE_FIRST_MS, stall: STREAM_STALL_MS, cap: DEVICE_CAP_MS });
    expect(budgetFor(false, 'warm')).toEqual({ first: AI_TIMEOUT_MS, stall: STREAM_STALL_MS, cap: CLOUD_CAP_MS });
    expect(DEVICE_CAP_MS).toBeGreaterThanOrEqual(45000);
  });
});

describe('drainStream: timing that never discards a working stream', () => {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const call = (): DiagCall => ({ id: 1, kind: 'cover', route: 'x', startedAt: performance.now(), chunks: 0, chars: 0, outcome: 'running' });
  const fake = (chunks: string[], gap: number, firstDelay = 0, hangAfter = false) => async () => {
    let i = 0;
    const stream = { [Symbol.asyncIterator]() { return { async next() {
      await sleep(i === 0 ? firstDelay : gap);
      if (i < chunks.length) return { done: false, value: { text: () => chunks[i++] } };
      if (hangAfter) await new Promise(() => {});
      return { done: true, value: undefined };
    }, async return() { return { done: true, value: undefined }; } }; } };
    return { stream, response: Promise.resolve({ inferenceSource: 'on_device' }) } as any;
  };
  it('a slow but steady stream finishes even when its total time is far beyond the first-words budget', async () => {
    const c = call(); const seen: string[] = [];
    const r = await drainStream(fake(Array.from({ length: 12 }, (_, k) => `w${k} `), 40), c, { first: 100, stall: 80, cap: 5000 }, (t) => seen.push(t));
    expect(r.text.split(' ').filter(Boolean)).toHaveLength(12);
    expect(c.totalMs!).toBeGreaterThan(400); // 12 × 40 ms, well past the 100 ms first-words budget
    expect(c.chunks).toBe(12); expect(c.firstMs).toBeGreaterThan(0); expect(c.outcome).toBe('ok');
    expect(r.reported).toBe('on_device');
  });
  it('the stall timer resets on every chunk; a real stall is reported as such', async () => {
    const c = call();
    await expect(drainStream(fake(['a ', 'b '], 20, 0, true), c, { first: 200, stall: 60, cap: 5000 })).rejects.toThrow(/stalled: no new words/);
    expect(c.chunks).toBe(2); expect(c.outcome).toMatch(/stalled/);
  });
  it('no first words in time: honest timeout, and nothing reaches the screen afterwards', async () => {
    const c = call(); let shown = 0;
    await expect(drainStream(fake(['late '], 10, 200), c, { first: 60, stall: 50, cap: 5000 }, () => shown++)).rejects.toThrow(/no words within/);
    await sleep(250);
    expect(shown).toBe(0);
    expect(c.totalMs!).toBeLessThan(200);
  });
  it('the absolute ceiling applies only while still writing', async () => {
    const c = call();
    await expect(drainStream(fake(Array.from({ length: 50 }, () => 'x '), 20), c, { first: 100, stall: 100, cap: 150 })).rejects.toThrow(/still writing/);
  });
});

describe('cover note repair and checks on real Gemini Nano output', () => {
  const ci = { requester: 'landlord / agent', lang: 'en' as const, period: 'Sep 2026 – Nov 2026', hash: 'TS-AAAA-BBBB-CCCC', claims: [{ id: 'a', label: 'a', text: 'KES 49,000 received per month on average over 3 months', textSw: 'x' }] };
  // Verbatim shape of what Prince's laptop produced (Chrome 158, Radeon 780M):
  const prince = "Dear [Landlord/Agent Name],\n\nI hope you're having a good day. The summary you sent includes all the information we need to make a decision, and I appreciate your promptness.\n\n{CLAIMS_BULLETS}\n\nI can certainly verify the details with proof ID [PROOF_ID] if required. Please don't hesitate to ask if you have any questions.";
  it('placeholders in any bracket style are mapped to our tokens', () => {
    expect(normalizeTokens('[PROOF_ID] <PERIOD> {{CLAIMS BULLETS}} [Proof ID] {proof-id} [Claims_Bullets]')).toBe('{PROOF_ID} {PERIOD} {CLAIMS_BULLETS} {PROOF_ID} {PROOF_ID} {CLAIMS_BULLETS}');
    expect(fillCover('Hi. Summary for [PERIOD]: [CLAIMS_BULLETS] Check [PROOF_ID].', ci)).toContain('TS-AAAA-BBBB-CCCC');
  });
  it('a bracketed name in the greeting becomes a polite default; bracketed sign-off names are removed', () => {
    expect(tidyCover('Dear [Landlord/Agent Name],\nText').split('\n')[0]).toBe('Dear Sir/Madam,');
    expect(tidyCover('Hello {NAME},\nText').split('\n')[0]).toBe('Hello,');
    expect(tidyCover('Hello,\nText here.\n\nSincerely,\n[Your Name]')).toBe('Hello,\nText here.');
    expect(tidyCover('Hello,\nText here.\n\nBest regards,\n<name>\n')).toBe('Hello,\nText here.');
  });
  it("Prince's note is rejected for the right reason (wrong perspective), never shown with [PROOF_ID] unfilled", () => {
    const t = tidyCover(prince);
    expect(t).not.toContain('[PROOF_ID]');
    expect(t.startsWith('Dear Sir/Madam,')).toBe(true);
    expect(coverWordingProblem(t)).toBe('wrong perspective');
    const preview = previewCover(prince, ci);
    expect(preview).not.toMatch(/\[|\]|\{|\}/);
    expect(preview).toContain('TS-AAAA-BBBB-CCCC');
  });
  it('perspective: the applicant shares, the requester decides', () => {
    const base = 'Hello, thank you for considering my application. I am sharing a verified summary of my statement for {PERIOD} so you can decide easily:\n{CLAIMS_BULLETS}\nYou can check it with proof ID {PROOF_ID}. I am happy to answer any question.';
    expect(coverWordingProblem(base)).toBeUndefined();
    for (const bad of ['the summary you sent', 'we need to make a decision', 'I appreciate your promptness', 'I can verify the details', 'thank you for sharing your summary', 'your application looks good'])
      expect(coverWordingProblem(base.replace('so you can decide easily', bad)), bad).toBe('wrong perspective');
  });
  it('any leftover bracket placeholder fails the check', () => {
    expect(coverWordingProblem('Hello, I am sharing my summary for {PERIOD} with you, [Landlord]. Thank you, I hope it helps you decide:\n{CLAIMS_BULLETS}\nProof {PROOF_ID}.')).toBe('unfilled placeholder');
  });
  it('preview while streaming never shows half-written placeholders', () => {
    expect(previewCover('Hello,\nMy summary for [PERI', ci)).toBe('Hello,\nMy summary for');
    expect(previewCover('Hello,\nMy summary for {PERIOD}', ci)).toContain('Sep 2026 – Nov 2026');
  });
});

describe('vetted English template (first person, applicant to requester)', () => {
  const mk = (requester: string) => coverTemplate({ requester, lang: 'en', period: 'Sep 2026 – Nov 2026', hash: 'TS-AAAA-BBBB-CCCC', claims: [{ id: 'a', label: 'a', text: 'KES 49,000 received per month on average over 3 months', textSw: 'x' }] });
  it('reads as the applicant, passes our own wording gate, no placeholders, honest check wording', () => {
    for (const r of ['landlord / agent', 'lender / sacco', 'employer / hr', 'someone else']) {
      const t = mk(r);
      expect(t.startsWith('Hello,\n\n')).toBe(true);
      expect(t).toMatch(/:\n\n\u2022 KES 49,000/);
      expect(t).toContain('Proof ID: TS-AAAA-BBBB-CCCC');
      expect(t).toContain('nothing was changed after it was issued');
      expect(t).not.toMatch(/\[|\]|\{|\}|authentic/i);
      expect(coverWordingProblem(t.replace(/\u2022[^\n]*/g, '').replace(/\d/g, ''))).toBeUndefined();
    }
    expect(mk('landlord / agent')).toContain('Thank you for considering my rental application.');
    expect(mk('lender / sacco')).toContain('repay the loan');
  });
});


describe('cover bullets list EVERY sealed claim, including the period (bug: period-only proofs had an empty slot)', () => {
  const period = { id: 'period', label: 'Statement period', final: 'Sep 2026 – Nov 2026 (3 months, 54 transactions checked)', displaySw: 'Sep 2026 – Nov 2026 (miezi 3, miamala 54 imekaguliwa)' };
  const avg = { id: 'avg_income', label: 'Average monthly income', final: 'KES 49,000 received per month on average over 3 months', displaySw: 'Wastani wa KES 49,000 kwa mwezi kwa miezi 3' };
  const rent = { id: 'rent_paid', label: 'Rent paid', final: 'Rent of KES 15,000 paid in 3 of 3 months', displaySw: 'Kodi ya KES 15,000 imelipwa miezi 3 kati ya 3', unconfirmed: true };
  const inp = (sealed: any[], lang: 'en' | 'sw') => ({ requester: 'landlord / agent', lang, period: 'Sep 2026 – Nov 2026', hash: 'TS-AAAA-BBBB-CCCC', claims: coverClaims(sealed) });
  const bullets = (t: string) => t.split('\n').filter((l) => l.startsWith('\u2022 '));
  for (const lang of ['en', 'sw'] as const) {
    it(`period only (${lang}): one natural, labelled bullet in the template`, () => {
      const t = coverTemplate(inp([period], lang));
      expect(bullets(t)).toEqual([lang === 'en' ? '\u2022 Statement period: Sep 2026 – Nov 2026 (3 months, 54 transactions checked)' : '\u2022 Kipindi cha taarifa: Sep 2026 – Nov 2026 (miezi 3, miamala 54 imekaguliwa)']);
      expect(t).not.toMatch(/:\n\n\s*\n/);
    });
    it(`one non-period fact (${lang})`, () => {
      expect(bullets(coverTemplate(inp([avg], lang)))).toHaveLength(1);
    });
    it(`several facts (${lang}): every one, in sealed order, period first`, () => {
      const b = bullets(coverTemplate(inp([period, avg, rent], lang)));
      expect(b).toHaveLength(3);
      expect(b[0]).toMatch(lang === 'en' ? /Statement period/ : /Kipindi cha taarifa/);
      expect(b[1]).toMatch(/49,000/);
      expect(b[2]).toMatch(lang === 'en' ? /15,000/ : /haijathibitishwa/);
    });
  }
  it('Nano path: the AI note fills the same bullets (period only and several)', () => {
    const raw = 'Hello,\nI am sharing a verified summary for {PERIOD}. It confirms:\n{CLAIMS_BULLETS}\nYou can check it with proof ID {PROOF_ID}.';
    expect(bullets(fillCover(raw, inp([period], 'en'))!)).toHaveLength(1);
    expect(bullets(fillCover(raw, inp([period, avg, rent], 'en'))!)).toHaveLength(3);
  });
  it('defensive: a claim-less input never leaves a colon over an empty gap', () => {
    const t = coverTemplate({ requester: 'landlord / agent', lang: 'en', period: 'p', hash: 'h', claims: [] });
    expect(t).not.toMatch(/:\n\n\s*\n/);
    expect(t).not.toContain('\u2022');
  });
});

describe('perspective check is precise: only the requester\'s voice is rejected', () => {
  const wrap = (mid: string) => `Hello,\nThank you for considering my application. I am sharing a verified summary of my statement for {PERIOD}. ${mid} It confirms:\n{CLAIMS_BULLETS}\nYou can check it with proof ID {PROOF_ID}. I am happy to answer any questions.`;
  it('correct applicant wording toward the requester passes', () => {
    for (const ok of ['I hope it gives you what you need to decide.', 'I hope your week is going well.', 'Thank you for your time and for considering my rental application.', 'I appreciate you taking the time to review it.', 'You will find the key facts below.', 'I would be grateful if you could consider my application.'])
      expect(coverWordingProblem(wrap(ok)), ok).toBeUndefined();
  });
  it('text written as the landlord / requester is rejected', () => {
    for (const bad of ['Thank you for sending me your summary.', 'The summary you sent is helpful.', 'The details you provided are clear.', 'We need to make a decision soon.', 'I appreciate your promptness.', 'Your application has been received.', 'I will review your application shortly.', 'We look forward to hearing from you.', 'You have sent us everything.'])
      expect(coverWordingProblem(wrap(bad)), bad).toBe('wrong perspective');
  });
  it('the few-shot examples in the prompt pass our own checks and carry no digits', () => {
    const pr = coverPrompt(coverPayload({ requester: 'landlord / agent', lang: 'en', period: 'x', hash: 'y', claims: [] }));
    const examples = pr.split(/Example \d:\n/).slice(1);
    expect(examples).toHaveLength(2);
    for (const ex of examples) { expect(ex).not.toMatch(/\d/); expect(coverWordingProblem(ex.trim()), ex).toBeUndefined(); }
  });
});


describe('polishCover: deterministic layout of AI notes', () => {
  // Verbatim from Prince's laptop (Chrome 158, Gemini Nano), after placeholders were filled
  const prince = "Hello,\nThank you for requesting my mobile-money statement. I've attached a verified summary covering Sep 2026 – Nov 2026 which contains all the relevant information. It confirms:\n\n\u2022 Statement period: Sep 2026 – Nov 2026 (3 months, 54 transactions checked)\n\nThis summary can be verified with my proof ID TS-ECF6-D7F8-0CDA.\nPlease don't hesitate to contact me if you require any further clarification.";
  it("Prince's note: blank line after greeting, one blank line between paragraphs, Proof ID, sign-off added", () => {
    expect(polishCover(prince, 'en')).toBe("Hello,\n\nThank you for requesting my mobile-money statement. I've attached a verified summary covering Sep 2026 – Nov 2026 which contains all the relevant information. It confirms:\n\n\u2022 Statement period: Sep 2026 – Nov 2026 (3 months, 54 transactions checked)\n\nThis summary can be verified with my Proof ID TS-ECF6-D7F8-0CDA.\n\nPlease don't hesitate to contact me if you require any further clarification.\n\nThank you for your time.");
  });
  it('keeps several bullets together and collapses extra blank lines', () => {
    const t = polishCover('Hello,\n\n\n\nIt confirms:\n\u2022 a\n\n\u2022 b\n  \u2022 c\n\n\n\nThanks for your time.', 'en');
    expect(t).toBe('Hello,\n\nIt confirms:\n\n\u2022 a\n\u2022 b\n\u2022 c\n\nThanks for your time.');
  });
  it('does not add a second sign-off; adds one in Kiswahili when needed', () => {
    expect(polishCover('Hello,\nI share my summary. Thank you for your time and consideration.', 'en').match(/Thank you/g)).toHaveLength(1);
    expect(polishCover('Habari,\nNinashiriki muhtasari wangu.', 'sw').endsWith('\n\nAsante kwa muda wako.')).toBe(true);
    expect(polishCover('Hello,\nproof-id x. Proof id y.', 'en')).toContain('Proof ID x. Proof ID y.');
  });
  it('a polished note still passes the figure and wording checks', () => {
    const t = polishCover(prince, 'en');
    expect(coverWordingProblem(t.replace(/\u2022[^\n]*/g, '').replace(/TS-[\w-]+/g, '').replace(/\d/g, ''))).toBeUndefined();
  });
});

describe('stray punctuation around the bullets (Prince, real Nano)', () => {
  const b = '\u2022 Statement period: Sep 2026 – Nov 2026\n\u2022 KES 49,000 received per month';
  it('collapses "needed for your decision. :" into one clean colon', () => {
    const out = placeBullets(`Here are the key facts needed for your decision. :\n${BULLETS_TOKEN}\nThank you.`, b);
    expect(out).toContain('needed for your decision:\n\n\u2022 Statement period');
    expect(out).not.toMatch(/\s:\s*\n|\.\s*:/);
  });
  it('handles a lone ":" line, "decision.:" and a colon after the slot', () => {
    for (const lead of ['for your decision.\n:', 'for your decision.:', 'for your decision :', 'for your decision::']) {
      const out = placeBullets(`Facts ${lead}\n${BULLETS_TOKEN}`, b);
      expect(out.startsWith('Facts for your decision:\n\n\u2022')).toBe(true);
    }
    expect(placeBullets(`Facts:\n${BULLETS_TOKEN} : Thank you.`, b)).toMatch(/KES 49,000 received per month\n\nThank you\.$/);
  });
  it('polishCover also cleans an orphan colon that is not next to the slot', () => {
    const out = polishCover('Dear Landlord,\nHere are the facts needed for your decision. :\n:\n\u2022 A\n\u2022 B\nThank you.', 'en');
    expect(out).toBe('Dear Landlord,\n\nHere are the facts needed for your decision:\n\n\u2022 A\n\u2022 B\n\nThank you.');
  });
  it('the exact real-Nano string ends up clean through fillCover', () => {
    const ci = { requester: 'landlord', lang: 'en' as const, period: 'Sep 2026 – Nov 2026', hash: 'TS-AAAA-BBBB-CCCC',
      claims: [{ id: 'avg_income', label: 'Average monthly income', text: 'KES 49,000 received per month on average over 3 months', textSw: 'Wastani' }] };
    const out = fillCover(`Dear Landlord,\n\nMy statement covers ${PERIOD_TOKEN}. Please find below the facts needed for your decision. :\n${BULLETS_TOKEN}\n\nProof ID ${PROOF_TOKEN}.`, ci)!;
    expect(out).toContain('needed for your decision:');
    expect(out).not.toContain('. :');
  });
});

describe('AI pick refines the preset, never thins it', () => {
  const landlord = PRESETS.find((p) => p.id === 'landlord')!;
  const all = CLAIMS.map((c) => c.id);
  it('a period-only pick keeps the core landlord facts and reports what was added', () => {
    const r = withCore(['period'], coreFacts('landlord', landlord.claims), all);
    expect(r.ids).toEqual(landlord.claims);
    expect(r.added).toEqual(landlord.claims.filter((id) => id !== 'period'));
  });
  it('extra AI facts are kept after the core; a full pick adds nothing', () => {
    const r = withCore([...landlord.claims, 'savings'], landlord.claims, all);
    expect(r.ids).toEqual([...landlord.claims, 'savings']);
    expect(r.added).toEqual([]);
  });
  it('core facts that are not available (e.g. no rent found) are not forced in', () => {
    const r = withCore(['period'], landlord.claims, all.filter((id) => id !== 'min_end_balance' && id !== 'rent_ratio'));
    expect(r.ids).toEqual(['period', 'avg_income', 'income_months']);
  });
  it('"Someone else" has only the period as core', () => {
    expect(coreFacts('custom', ['period', 'avg_income'])).toEqual(['period']);
  });
  it('the pick prompt tells the model to keep every Typical fact', () => {
    expect(pickPrompt(pickPayload({ request: 'rent', requester: 'landlord', typical: landlord.claims, facts: [] } as any))).toMatch(/ALWAYS include every Typical fact/);
  });
});

describe('chat-boilerplate check: model openers rejected, tenant phrasing allowed', () => {
  const wrap = (mid: string) => `Hello,\n\nI am applying for your rental. ${mid}\n${BULLETS_TOKEN}\nThe summary covers ${PERIOD_TOKEN} and you can check it with my Proof ID ${PROOF_TOKEN}.\n\nThank you for considering my rental application.`;
  it('rejects openers aimed at the model user', () => {
    for (const t of ['Here is a polite note:\n\nHello,\n\nI am sharing a summary.', "Here's a cover note you can send:\nHello,", 'Sure, here is the note:\nHello,', 'Certainly! Here is a short message for your landlord.', 'Here is a draft email:'])
      expect(coverWordingProblem(wrap(t)), t).toBe('chat boilerplate');
  });
  it('allows natural tenant phrasing', () => {
    for (const t of ['Here are the key facts you asked for:', 'Rather than my full statement, here is my summary:', "Here's what my verified summary shows:", 'Here are the facts needed for your decision:'])
      expect(coverWordingProblem(wrap(t)), t).not.toBe('chat boilerplate');
  });
});
