import { describe, it, expect } from 'vitest';
import { parseAll } from '../src/lib/parse';
import { SAMPLE } from '../src/lib/sample';
import { compute } from '../src/lib/proof';
import { checkSentence, checkCoverNote, findLeaks, extractNumbers, identifiers, balanceChain, proofHash, verifyExport, commit, sniffProofFile, type Proof } from '../src/lib/verify';

const txns = parseAll(SAMPLE);
const ids = identifiers(txns);
const avg = compute('avg_income', { txns })!;

describe('number extraction', () => {
  it('reads KES, k-suffix, percentages and skips years', () => {
    expect(extractNumbers('KES 49,000 a month (about 49k), 37% of income, since 2026').map((x) => x.n)).toEqual([49000, 49000, 37]);
  });
});

describe('verifier', () => {
  it('accepts a sentence whose figures match the recomputed value', () => {
    const r = checkSentence(avg, 'I receive about KES 42,500 per month on average over 3 months.', ids);
    expect(r.badge).toBe('verified');
    expect(r.final).toContain('42,500');
  });
  it('flags an inflated figure and falls back to the computed wording', () => {
    const r = checkSentence(avg, 'I earn KES 65,000 every month.', ids);
    expect(r.badge).toBe('mismatch');
    expect(r.bad).toEqual([65000]);
    expect(r.final).toBe(avg.display);
  });
  it('flags a wrong percentage', () => {
    const ratio = compute('rent_ratio', { txns, rentKES: 18000 })!;
    expect(checkSentence(ratio, 'Rent is 42% of income.', ids).badge).toBe('verified');
    expect(checkSentence(ratio, 'Rent is only 20% of income.', ids).badge).toBe('mismatch');
  });
  it('removes names, phone numbers and transaction codes', () => {
    for (const s of ['My salary comes from KIBO DESIGN STUDIO LTD, KES 49,000.', 'Call me on 0712345678.', `See ${txns[0].code}.`]) {
      const r = checkSentence(avg, s, ids);
      expect(r.badge).toBe('leak');
      expect(r.final).toBe(avg.display);
    }
  });
  it('a sentence without figures is allowed', () => {
    expect(checkSentence(avg, 'My income is steady.', ids).badge).toBe('no_figures');
  });
});

describe('balance chain', () => {
  it('is intact on genuine data', () => {
    expect(balanceChain(txns).breaks).toEqual([]);
  });
  it('catches an edited amount', () => {
    const faked = parseAll(SAMPLE.replace('You have received Ksh42,500.00', 'You have received Ksh82,500.00'));
    expect(balanceChain(faked).breaks.length).toBeGreaterThan(0);
  });
});

describe('proof hash', () => {
  const base = async (): Promise<Proof> => ({
    v: 1, app: 'TunzaSiri', requester: { type: 'landlord', label: 'Landlord / agent' }, issued: '2026-11-26',
    claims: [{ id: 'avg_income', label: avg.label, value: avg.value, unit: avg.unit, text: avg.display, badge: 'verified' }],
    integrity: { transactions: txns.length, chainChecked: 53, chainBreaks: 0 }, sourceCommitment: await commit(txns, 'salt'),
  });
  it('is stable regardless of key order', async () => {
    const p = await base();
    const shuffled = JSON.parse(JSON.stringify({ integrity: p.integrity, claims: p.claims, ...p }));
    expect(await proofHash(shuffled)).toBe(await proofHash(p));
  });
  it('detects an edited proof', async () => {
    const p = await base();
    const hash = await proofHash(p);
    expect((await verifyExport(JSON.stringify({ proof: p, hash }))).ok).toBe(true);
    p.claims[0].value = 90000;
    expect((await verifyExport(JSON.stringify({ proof: p, hash }))).ok).toBe(false);
  });
  it('source commitment depends on the salt and the data', async () => {
    expect(await commit(txns, 'a')).not.toBe(await commit(txns, 'b'));
    expect(await commit(txns.slice(1), 'a')).not.toBe(await commit(txns, 'a'));
  });
});

describe('integrity downgrade', () => {
  it('claims built on rows where the chain breaks are marked unconfirmed', async () => {
    const { markUnconfirmed } = await import('../src/lib/verify');
    const faked = parseAll(SAMPLE.replace('You have received Ksh42,500.00', 'You have received Ksh82,500.00'));
    const chain = balanceChain(faked);
    const inc = compute('avg_income', { txns: faked })!;
    const rent = compute('rent_paid', { txns: faked, rentMode: 'mpesa', rentParties: ['paybill|SUNRISE HOMES|B4-RENT'] })!;
    const [a, b] = markUnconfirmed([checkSentence(inc, '', ids), checkSentence(rent, '', ids)], chain.breaks);
    expect(a.badge).toBe('unconfirmed');
    expect(b.badge).not.toBe('unconfirmed');
  });
});

describe('period claim', () => {
  it('accepts the transaction count in a period sentence', () => {
    const period = compute('period', { txns })!;
    expect(checkSentence(period, `My statement covers Sep 2026 to Nov 2026 (3 months, ${txns.length} transactions).`, ids).badge).toBe('verified');
  });
});

describe('extended PII leak detection and cover note checking', () => {
  it('catches Kenyan 01... numbers and email addresses', () => {
    expect(findLeaks('Reach me on 0112345678 or +254 112 345 678', ids).length).toBeGreaterThanOrEqual(2);
    expect(findLeaks('Send receipt to alice.w@example.co.ke', ids)).toContain('alice.w@example.co.ke');
  });

  it('flags stray numbers and leaks in cover notes while ignoring TS proof IDs', () => {
    const period = compute('period', { txns })!;
    const checked = [checkSentence(period, '', ids), checkSentence(avg, '', ids)];
    const clean = checkCoverNote('Hello, my average income is KES 42,500 over 3 months. Proof ID: TS-AB12-CD34-EF56.', checked, ids);
    expect(clean).toEqual({ leaks: [], stray: [] });

    const tainted = checkCoverNote('I earn KES 75,000 from KIBO DESIGN STUDIO LTD via 0112345678.', checked, ids);
    expect(tainted.stray).toContain(75000);
    expect(tainted.leaks).toEqual(expect.arrayContaining(['KIBO DESIGN STUDIO LTD', '0112345678']));
  });
});

describe('compact proof codec for QR codes and links', () => {
  const mk = async () => {
    const { parseAll } = await import('../src/lib/parse');
    const { SAMPLE } = await import('../src/lib/sample');
    const { computeAll } = await import('../src/lib/proof');
    const { proofHash, commit, encodeCompact } = await import('../src/lib/verify');
    const txns = parseAll(SAMPLE);
    const cl = computeAll(['period', 'avg_income', 'income_months', 'rent_paid', 'rent_ratio'], { txns, rentKES: 18000 });
    const proof = { v: 1 as const, app: 'TunzaSiri' as const, requester: { type: 'landlord' as const, label: 'Landlord / agent' }, issued: '2026-11-28',
      claims: cl.map((c) => ({ id: c.id, label: c.label, value: c.value, unit: c.unit, text: c.display, badge: 'verified' as const })),
      integrity: { transactions: txns.length, chainChecked: txns.length - 1, chainBreaks: 0 }, sourceCommitment: await commit(txns, 'salt') };
    const hash = await proofHash(proof);
    return { proof, hash, code: await encodeCompact(proof, hash) };
  };

  it('round-trips losslessly, so the recipient recomputes the same hash offline', async () => {
    const { decodeCompact, verifyExport, proofHash } = await import('../src/lib/verify');
    const { proof, hash, code } = await mk();
    const d = (await decodeCompact(code))!;
    expect(d.proof).toEqual(proof);
    expect(await proofHash(d.proof)).toBe(hash);
    const r = await verifyExport(`https://tunzasiri.web.app/#v=${code}`);
    expect(r.ok).toBe(true);
    expect(code.length).toBeLessThan(700); // keeps the QR code scannable
  });

  it('round-trips every preset and any 1-character edit of the shared code is rejected', async () => {
    const { parseAll } = await import('../src/lib/parse');
    const { SAMPLE } = await import('../src/lib/sample');
    const { computeAll, PRESETS } = await import('../src/lib/proof');
    const { proofHash, commit, encodeCompact, decodeCompact, verifyExport } = await import('../src/lib/verify');
    const txns = parseAll(SAMPLE);
    for (const pr of PRESETS) {
      const cl = computeAll(pr.claims, { txns, rentKES: 18000, loanKES: 50000 } as any);
      const proof = { v: 1 as const, app: 'TunzaSiri' as const, requester: { type: pr.id as any, label: pr.label }, issued: '2026-11-28',
        claims: cl.map((c) => ({ id: c.id, label: c.label, value: c.value, unit: c.unit, text: c.display, badge: 'verified' as const })),
        integrity: { transactions: txns.length, chainChecked: txns.length - 1, chainBreaks: 0 }, sourceCommitment: await commit(txns, 'salt') };
      const hash = await proofHash(proof);
      const code = await encodeCompact(proof, hash);
      expect((await decodeCompact(code))!.proof).toEqual(proof);
      expect((await verifyExport('#v=' + code)).ok).toBe(true);
      for (const i of [5, Math.floor(code.length / 2), code.length - 3]) {
        const edited = code.slice(0, i) + (code[i] === 'A' ? 'B' : 'A') + code.slice(i + 1);
        expect((await verifyExport('#v=' + edited)).ok).toBe(false);
      }
    }
  });

  it('detects a tampered figure inside a valid-looking link', async () => {
    const { encodeCompact, verifyExport } = await import('../src/lib/verify');
    const { proof, hash } = await mk();
    const forged = { ...proof, claims: proof.claims.map((c) => (c.id === 'avg_income' ? { ...c, value: 99000, text: 'KES 99,000 received per month on average over 3 months' } : c)) };
    const r = await verifyExport('#v=' + (await encodeCompact(forged, hash)));
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/changed after it was issued/);
  });

  it('rejects damaged, truncated and oversized codes safely', async () => {
    const { decodeCompact, verifyExport } = await import('../src/lib/verify');
    const { code } = await mk();
    expect(await decodeCompact(code.slice(0, code.length - 9))).toBeUndefined();
    expect(await decodeCompact('x'.repeat(5000))).toBeUndefined();
    expect(await decodeCompact('<script>')).toBeUndefined();
    expect(await decodeCompact('')).toBeUndefined();
    // a deflate "bomb": tiny input that inflates far past the cap must fail safely
    const big = new Uint8Array(await new Response(new Blob([new Uint8Array(2_000_000).fill(65)]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    const b64 = btoa(String.fromCharCode(...big)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(b64.length).toBeLessThan(4096);
    expect(await decodeCompact(b64)).toBeUndefined();
    expect((await verifyExport('#v=' + code.slice(0, 30) + 'Q' + code.slice(31))).ok).toBe(false);
  });
});

describe('fact ticks', () => {
  it('adding or removing a fact changes the Proof ID, and restoring it restores the ID', async () => {
    const { proofHash } = await import('../src/lib/verify');
    const base = { v: 1 as const, app: 'TunzaSiri' as const, requester: { type: 'landlord' as const, label: 'Landlord / agent' }, issued: '2026-11-28',
      claims: [{ id: 'period', label: 'Statement period', value: 3, unit: 'months', text: 'Sep 2026 – Nov 2026', badge: 'verified' as const }],
      integrity: { transactions: 10, chainChecked: 9, chainBreaks: 0 }, sourceCommitment: 'x' };
    const extra = { ...base, claims: [...base.claims, { id: 'avg_income', label: 'Average monthly income', value: 49000, unit: 'KES', text: 'KES 49,000', badge: 'verified' as const }] };
    const h1 = await proofHash(base), h2 = await proofHash(extra), h3 = await proofHash({ ...extra, claims: extra.claims.slice(0, 1) });
    expect(h2).not.toBe(h1);
    expect(h3).toBe(h1);
  });
});

describe('Load proof file: never dump binary into the box', () => {
  const enc = (t: string) => new TextEncoder().encode(t);
  it('JSON and links come back as text', () => {
    expect(sniffProofFile(enc('{"proof":{},"hash":"ab"}'))).toEqual({ kind: 'text', text: '{"proof":{},"hash":"ab"}' });
  });
  it('PDF, images and other binaries are recognised', () => {
    expect(sniffProofFile(enc('%PDF-1.7\n%\xE2\xE3 stream')).kind).toBe('pdf');
    expect(sniffProofFile(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])).kind).toBe('image');
    expect(sniffProofFile(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16])).kind).toBe('image');
    expect(sniffProofFile(new Uint8Array([1, 2, 3, 0, 0, 0, 7, 8])).kind).toBe('binary');
  });
  it('a PDF that carries the share link exposes it', () => {
    const r = sniffProofFile(enc('%PDF-1.4\n<< /URI (https://tunzasiri.web.app/#v=AbCdEfGhIjKlMnOpQrStUvWxYz012345) >>'));
    expect(r).toEqual({ kind: 'pdf', link: 'https://tunzasiri.web.app/#v=AbCdEfGhIjKlMnOpQrStUvWxYz012345' });
  });
});
