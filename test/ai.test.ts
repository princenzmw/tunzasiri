import { describe, it, expect } from 'vitest';
import { parseAll } from '../src/lib/parse';
import { SAMPLE } from '../src/lib/sample';
import { CLAIMS, PRESETS, computeAll } from '../src/lib/proof';
import { minimizeSelection, pickPayload } from '../src/lib/ai';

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

  it('scrubs 07..., 01..., +254..., emails, and ID numbers from cloud pickPayload requests', () => {
    const payload = pickPayload(
      'Landlord / agent',
      'Call 0712345678 or 0110222333 or +254 722 111 222, email jane@example.com, ID 29481234.',
      facts,
    );
    expect(payload.request).not.toMatch(/0712345678|0110222333|722 111 222|jane@example\.com|29481234/);
    expect(payload.facts.every((f) => !/KIBO|NAIVAS|NJERI/.test(f))).toBe(true);
  });
});
