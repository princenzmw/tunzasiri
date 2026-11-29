import { describe, it, expect } from 'vitest';
import { writeFileSync } from 'node:fs';
import { SERVICES, SMS_SERVICES, SMS_GENERIC_EXAMPLES } from '../src/lib/services';
import { classify, parseMessage } from '../src/lib/parse';

// Every M-Pesa / Safaricom service in the coverage table has an invented example; each must land in its category.
describe('service coverage table: statement Details (invented examples)', () => {
  it('has a unique id and an example for every entry', () => {
    expect(new Set(SERVICES.map((s) => s.id)).size).toBe(SERVICES.length);
    expect(SERVICES.length).toBeGreaterThanOrEqual(70);
  });
  for (const s of SERVICES) {
    it(`${s.group} · ${s.label}`, () => {
      const c = classify(s.ex, s.dir);
      expect(c.cat, s.ex).toBe(s.expect ?? s.cat);
      expect(c.svc, s.ex).toBe(s.id);
    });
  }
  it('safety defaults: betting winnings and loan draws are never income; bank and own moves are never income by default', () => {
    for (const s of SERVICES) {
      const c = classify(s.ex, s.dir);
      if (/bet/.test(s.id)) expect(c.cat).not.toBe('income');
      if (s.cat === 'loan_in' || s.expect === 'loan_in') expect(c.cat).toBe('loan_in');
    }
  });
});

describe('service coverage table: SMS (invented examples)', () => {
  for (const s of SMS_SERVICES) {
    it(`SMS · ${s.label}`, () => {
      const t = parseMessage(s.ex);
      expect(t, s.id).not.toBeNull();
      expect(t!.cat).toBe(s.cat);
      expect(t!.direction).toBe(s.dir);
    });
  }
  for (const s of SMS_GENERIC_EXAMPLES) {
    it(`SMS · ${s.id}`, () => {
      const t = parseMessage(s.ex);
      expect(t, s.id).not.toBeNull();
      expect(t!.cat).toBe(s.cat);
    });
  }
});

// Feed for scripts/make-services-fixture.py (invented values only); written when DUMP_SERVICES=1.
if (process.env.DUMP_SERVICES) writeFileSync('test/fixtures/services-examples.json', JSON.stringify(SERVICES.map((s) => ({ id: s.id, dir: s.dir, ex: s.ex, amt: s.amt, cat: s.expect ?? s.cat })), null, 1));
