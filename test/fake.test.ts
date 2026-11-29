import { describe, expect, it } from 'vitest';
import { fakeSalary, SAMPLE, SAMPLE_STATEMENT } from '../src/lib/sample';
import { parseAny } from '../src/lib/parse';
import { balanceChain } from '../src/lib/verify';

describe('Try to fake it', () => {
  for (const [name, text] of [['SMS', SAMPLE], ['statement', SAMPLE_STATEMENT]] as const) {
    it(`edits one salary in the demo ${name} and the balance chain catches it`, () => {
      const r = fakeSalary(text)!;
      expect(r).toBeDefined();
      expect(r.to - r.from).toBe(40000);
      expect(r.text).not.toBe(text);
      expect(r.text.length - text.length).toBeLessThanOrEqual(1);
      expect(balanceChain(parseAny(text)).breaks.length).toBe(0);
      expect(balanceChain(parseAny(r.text)).breaks.length).toBeGreaterThan(0);
    });
  }
  it('never edits text without the demo salary', () => {
    expect(fakeSalary('ABC123 Confirmed. You have received Ksh1,000.00 from JOHN')).toBeUndefined();
  });
});
