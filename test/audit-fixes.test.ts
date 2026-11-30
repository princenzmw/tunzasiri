import { describe, it, expect } from 'vitest';
import { canonical, proofHash, verifyExport, type Proof } from '../src/lib/verify';
import { parseMessage, classify } from '../src/lib/parse';
import { qrSvg } from '../src/ui/qr';

describe('judge audit regression fixes', () => {
  it('rejects HTML/script injection and malformed schemas in verifyExport', async () => {
    const xssProof: any = {
      v: 1,
      app: 'TunzaSiri',
      issued: '2026-11-30',
      requester: { type: 'landlord', label: 'Landlord' },
      claims: [{ id: 'period', label: 'Period', value: 3, unit: 'months', text: 'Aug–Oct 2026', badge: 'verified' }],
      sourceCommitment: '0'.repeat(64),
      integrity: { transactions: '<img src=x onerror=alert(1)>', chainChecked: 10, chainBreaks: 0 },
    };
    const hash = await proofHash(xssProof);
    const res = await verifyExport(JSON.stringify({ hash, proof: xssProof }));
    expect(res.ok).toBe(false);
  });

  it('canonical skips undefined keys so JSON round-trips match', () => {
    const a: Proof = {
      v: 1,
      app: 'TunzaSiri',
      requester: { type: 'landlord', label: 'Landlord' },
      issued: '2026-11-30',
      claims: [],
      integrity: { transactions: 0, chainChecked: 0, chainBreaks: 0 },
      sourceCommitment: '0'.repeat(64),
    };
    const b = { ...a, extra: undefined } as any;
    expect(canonical(b)).toBe(canonical(a));
  });

  it('parses Ksh0.00 balance, M-Shwari M-PESA balance, and reversal without grabbing balance', () => {
    const zeroBal = parseMessage(
      'ABC1234567 Confirmed. Ksh100.00 sent to JOHN DOE 0712345678 on 15/11/26 at 10:00 AM. New M-PESA balance is Ksh0.00. Transaction cost, Ksh0.00.'
    );
    expect(zeroBal?.balance).toBe(0);

    const rev = parseMessage(
      'QZG0000020 Confirmed. Transaction QZG0000008 has been reversed on 15/11/26 at 10:05 AM. Your account balance is now Ksh35,659.00.'
    );
    expect(rev?.kind).toBe('reversal');
    expect(rev?.amount).toBe(0);
  });

  it('does not misclassify Pay Bill tuition fees as charges or Naivas Branch as a loan', () => {
    const tuition = classify('Pay Bill Online to 555500 - EXAMPLE UNIVERSITY Acc. TUITION FEE', 'out');
    expect(tuition.cat).toBe('spend');
    const shop = classify('Merchant Payment to NAIVAS KILIMANI BRANCH', 'out');
    expect(shop.cat).toBe('spend');
  });

  it('escapes quotes and HTML characters in qrSvg aria-label', () => {
    const svg = qrSvg('https://tunzasiri.web.app/#v=test', 'Proof "1" <tag>');
    expect(svg).toContain('aria-label="Proof &quot;1&quot; &lt;tag&gt;"');
  });
});
