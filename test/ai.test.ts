import { describe, it, expect } from 'vitest';
import { parseAll } from '../src/lib/parse';
import { SAMPLE } from '../src/lib/sample';
import { CLAIMS, PRESETS, computeAll } from '../src/lib/proof';
import { InferenceMode } from 'firebase/ai';
import { minimizeSelection, pickPayload, pickPrompt, scrubRequest, payloadHasNoFigures, coverPayload, coverPrompt, fillCover, coverHasOwnFigures, token, PERIOD_TOKEN, PROOF_TOKEN, routeFor, withTimeout, sourceOf } from '../src/lib/ai';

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
  const input = { requester: 'Landlord / agent', request: 'Need to see I can pay KES 18,000 rent, income 49000', facts, hasRent: true, hasLoan: false, typical: landlordPreset.claims };

  it('the picker payload carries fact names only, never values or wording with figures', () => {
    const p = pickPayload(input);
    expect(payloadHasNoFigures(p, facts)).toBe(true);
    const s = JSON.stringify(p);
    for (const f of facts) expect(s).not.toContain(f.display);
    expect(s).not.toMatch(/KIBO|NAIVAS|NJERI|SUNRISE/);
    expect(p.facts.map((f) => f.id)).toContain('avg_income');
  });

  it('the picker prompt text itself has no figures from the statement', () => {
    const prompt = pickPrompt(pickPayload(input));
    expect(payloadHasNoFigures(prompt, facts)).toBe(true);
  });

  it('the cover-note payload and prompt carry placeholders, not numbers', () => {
    const ci = { requester: 'landlord', lang: 'en' as const, period: 'Sep 2026 – Nov 2026', hash: 'TS-AAAA-BBBB-CCCC',
      claims: facts.slice(1, 4).map((f) => ({ id: f.id, label: f.label, text: f.display })) };
    const p = coverPayload(ci);
    expect(payloadHasNoFigures(p, facts)).toBe(true);
    expect(payloadHasNoFigures(coverPrompt(p), facts)).toBe(true);
    expect(JSON.stringify(p)).not.toContain('TS-AAAA');
  });

  it('fills placeholders on the device and rejects notes with missing tokens or invented figures', () => {
    const ci = { requester: 'landlord', lang: 'en' as const, period: 'Sep 2026 – Nov 2026', hash: 'TS-AAAA-BBBB-CCCC',
      claims: [{ id: 'avg_income', label: 'Average monthly income', text: 'KES 49,000 received per month on average over 3 months' }] };
    const raw = `Hello,\nMy summary covers ${PERIOD_TOKEN}:\n- ${token('avg_income')}\nProof ID ${PROOF_TOKEN}.`;
    const filled = fillCover(raw, ci)!;
    expect(filled).toContain('KES 49,000 received per month');
    expect(filled).toContain('TS-AAAA-BBBB-CCCC');
    expect(fillCover('Hello without tokens', ci)).toBeUndefined();
    expect(coverHasOwnFigures('I earn about 60,000 a month {AVG_INCOME}')).toBe(true);
    expect(coverHasOwnFigures(raw)).toBe(false);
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
