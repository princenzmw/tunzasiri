import { describe, it, expect } from 'vitest';
import { parseAll } from '../src/lib/parse';
import { SAMPLE } from '../src/lib/sample';
import { ruleCategory, summarize, redactForCloud } from '../src/lib/insights';

describe('insights', () => {
  const txns = parseAll(SAMPLE);
  const s = summarize(txns, ruleCategory);
  it('totals add up', () => {
    const cats = Object.values(s.byCategory).reduce((a, b) => a + b, 0);
    expect(cats).toBe(s.spend);
    expect(s.income).toBe(18000);
    expect(s.byCategory['Betting']).toBe(1000);
  });
  it('redaction leaks no names, phones or codes', () => {
    const json = JSON.stringify(redactForCloud(s));
    for (const t of txns) {
      if (t.party) expect(json).not.toContain(t.party);
      expect(json).not.toContain(t.code);
    }
    expect(json).not.toMatch(/07\d{8}/);
  });
});
