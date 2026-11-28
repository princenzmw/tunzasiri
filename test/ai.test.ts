import { describe, it, expect } from 'vitest';
import { parseAll } from '../src/lib/parse';
import { SAMPLE } from '../src/lib/sample';
import { CLAIMS, PRESETS, computeAll } from '../src/lib/proof';
import { InferenceMode } from 'firebase/ai';
import { resolveMode } from '../src/lib/firebase';
import { minimizeSelection, pickPayload, pickPrompt, scrubRequest, payloadHasNoFigures, coverPayload, coverPrompt, fillCover, coverHasOwnFigures, PERIOD_TOKEN, BULLETS_TOKEN, PROOF_TOKEN, routeFor, withTimeout, sourceOf, describeAIError, coverTemplate, STREAM_STALL_MS } from '../src/lib/ai';

const txns = parseAll(SAMPLE);
const facts = computeAll(CLAIMS.map((c) => c.id), { txns, rentKES: 18000 });
const landlordPreset = PRESETS.find((p) => p.id === 'landlord')!;

describe('AI data minimization and payload scrubbing', () => {
  it('trims an over-selection of all facts down to the requester minimum', () => {
    const dumped = facts.map((f) => ({ id: f.id, sentence: `Custom phrasing: ${f.display}` }));
    const res = minimizeSelection(dumped, landlordPreset.claims, '', facts, ['who you send money to']);
    const ids = res.claims.map((c) => c.id);
    expect(ids).toEqual(['period', 'avg_income', 'income_months', 'rent_paid', 'rent_ratio']);
    expect(res.claims[1].sentence).toContain('Custom phrasing:');
    expect(res.withheld.some((w) => /loan repayments/i.test(w))).toBe(true);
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
    expect(filled).toContain('- KES 49,000 received per month');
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
    expect(facts.length).toBe(CLAIMS.length);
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
