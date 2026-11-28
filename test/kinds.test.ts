import { describe, it, expect } from 'vitest';
import { EXTRA_KINDS, tagExtra, type ExtraKind } from '../src/lib/kinds';

describe('extra product rows (Fuliza, Pochi, M-Shwari, KCB M-Pesa)', () => {
  it('ships placeholders only: no guessed formats until real row labels are confirmed', () => {
    for (const id of ['fuliza', 'pochi', 'mshwari', 'kcb_mpesa']) {
      const k = EXTRA_KINDS.find((x) => x.id === id)!;
      expect(k).toBeDefined();
      expect(k.verified).toBe(false);
      expect(k.statement).toBeNull();
      expect(k.sms).toBeNull();
      expect(k.todo).toBeTruthy();
    }
  });

  it('unverified kinds never tag anything', () => {
    expect(tagExtra('Fuliza M-PESA something', 'statement')).toBeUndefined();
  });

  it('plumbing: a confirmed pattern tags rows from the right source (synthetic test label)', () => {
    const test: ExtraKind[] = [{ id: 'test_kind', label: 'Synthetic test kind', role: 'savings', statement: /SYNTHETIC-LABEL-XYZ/, sms: null, verified: true }];
    expect(tagExtra('row SYNTHETIC-LABEL-XYZ 100.00', 'statement', test)?.role).toBe('savings');
    expect(tagExtra('row SYNTHETIC-LABEL-XYZ 100.00', 'sms', test)).toBeUndefined();
  });
});
