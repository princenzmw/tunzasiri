// Account holder: masked on the device from the statement header; only masked forms reach a proof (invented values).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { maskName, maskPhone, holderFromText, holderText } from '../src/lib/holder';
import { parseAny, parseStatement } from '../src/lib/parse';
import { compute, computeAll, CLAIMS } from '../src/lib/proof';
import { SAMPLE, SAMPLE_STATEMENT } from '../src/lib/sample';
import { encodeCompact, decodeCompact, verifyProof, proofHash, checkCoverNote, checkSentence, type Proof } from '../src/lib/verify';
import { coverClaims, coverTemplate } from '../src/lib/ai';
import { toItems, pagesToText, headerLines } from '../src/lib/pdf';

describe('masking', () => {
  it('names: first letter of each name, the rest as stars', () => {
    expect(maskName('Amani Wanjiru')).toBe('A**** W******');
    expect(maskName('AMANI WANJIRU')).toBe('A**** W******');
    expect(maskName('Amani')).toBe('A****'); // single name
    expect(maskName('Mary-Jane Otieno')).toBe('M***-J*** O*****'); // hyphenated
    expect(maskName("Wa'Njeri O'Brien")).toBe('W****** O*****');
    expect(maskName('  amani   wanjiru  ')).toBe('A**** W******');
    expect(maskName('A')).toBe('A*'); // never shows a whole name, even one letter
    expect(maskName('Zoë Ñjoki')).toBe('Z** Ñ****');
    expect(maskName('')).toBeUndefined();
    expect(maskName('12345')).toBeUndefined();
  });
  it('phones: any Kenyan format becomes 07*****512 (last 3 kept)', () => {
    expect(maskPhone('0712345512')).toBe('07*****512');
    expect(maskPhone('0712 345 512')).toBe('07*****512');
    expect(maskPhone('254712345512')).toBe('07*****512');
    expect(maskPhone('+254 712 345 512')).toBe('07*****512');
    expect(maskPhone('+254-712-345-512')).toBe('07*****512');
    expect(maskPhone('712345512')).toBe('07*****512');
    expect(maskPhone('0112345512')).toBe('01*****512');
    expect(maskPhone('254112345512')).toBe('01*****512');
    expect(maskPhone('0712***512')).toBe('07*****512'); // already masked on the statement
    expect(maskPhone('0712345***')).toBeUndefined(); // last digits hidden: nothing to keep
    expect(maskPhone('12345')).toBeUndefined();
    expect(maskPhone('')).toBeUndefined();
  });
});

describe('statement header', () => {
  it('reads the masked holder from statement text, never returning raw values', () => {
    const h = holderFromText('M-PESA STATEMENT\nCustomer Name: AMANI WANJIRU\nMobile Number: 0712 345 512\nEmail Address: x@example.com');
    expect(h).toEqual({ name: 'A**** W******', phone: '07*****512', source: 'statement' });
    expect(JSON.stringify(h)).not.toMatch(/AMANI|WANJIRU|345/);
  });
  it('reads the header when the PDF text runs it into one line', () => {
    const h = holderFromText('M-PESA STATEMENT Customer Name: AMANI WANJIRU Mobile Number: 254712345512 Email Address: x@example.com Statement Period: 01 Sep 2026 - 30 Nov 2026');
    expect(h).toEqual({ name: 'A**** W******', phone: '07*****512', source: 'statement' });
  });
  it('PDF header read from positions when the value sits a point above its label (real Safaricom layout shape)', () => {
    const it = (s: string, x: number, y: number) => ({ s, x, y, w: 50, h: 8 });
    const page = [it('M-PESA STATEMENT', 227, 778), it('AMANI WANJIRU', 195, 748.5), it('Customer Name:', 38, 747.5), it('0712345512', 195, 731.5), it('Mobile Number:', 38, 730.5), it('x@example.com', 195, 714.5), it('Email Address:', 38, 713.5)];
    expect(holderFromText(headerLines(page))).toEqual({ name: 'A**** W******', phone: '07*****512', source: 'statement' });
    expect(headerLines([it('Receipt No.', 38, 700)])).toBe('');
  });
  it('missing header parts are stated, never guessed', () => {
    expect(holderFromText('Receipt No. Completion Time')).toEqual({ name: undefined, phone: undefined, source: 'none' });
    expect(holderText({ source: 'none' }).en).toBe('not found in the statement header');
    expect(holderText({ name: 'A****', source: 'statement' }).en).toBe('A****, phone not found (as printed on the statement)');
    expect(holderText({ source: 'sms' }).en).toBe('not in source (SMS)');
  });
  it('the demo statement carries a synthetic holder; demo SMS say "not in source (SMS)"', () => {
    const t = parseAny(SAMPLE_STATEMENT);
    const v = compute('account_holder', { txns: t, holder: holderFromText(SAMPLE_STATEMENT) })!;
    expect(v.display).toBe('A**** W******, phone 07*****512 (as printed on the statement)');
    expect(v.displaySw).toBe('A**** W******, simu 07*****512 (kama ilivyochapishwa kwenye taarifa)');
    expect(compute('account_holder', { txns: parseAny(SAMPLE) })!.display).toBe('not in source (SMS)');
  });
  it('Safaricom-layout PDF: the header survives the table rebuild and is masked', async () => {
    const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync('test/fixtures/stmt-renter.pdf')), useSystemFonts: true }).promise;
    const pages = [];
    for (let i = 1; i <= Math.min(2, doc.numPages); i++) pages.push(toItems(await (await doc.getPage(i)).getTextContent()));
    const text = pagesToText(pages);
    expect(parseStatement(text).length).toBeGreaterThan(10);
    expect(holderFromText(text)).toEqual({ name: 'S******** R***** B*', phone: '07*****111', source: 'statement' });
  }, 30_000);
});

describe('account holder in the proof', () => {
  const txns = parseAny(SAMPLE_STATEMENT);
  const holder = holderFromText(SAMPLE_STATEMENT);
  const facts = computeAll(CLAIMS.map((c) => c.id), { txns, holder, rentKES: 18000 });
  const mk = (ids: string[]): Proof => ({
    v: 1, app: 'TunzaSiri', requester: { type: 'landlord', label: 'Landlord / agent' }, issued: '2026-11-29',
    claims: facts.filter((f) => ids.includes(f.id)).map((f) => ({ id: f.id, label: f.label, value: f.value, unit: f.unit, text: f.display, badge: 'verified' as const })),
    integrity: { transactions: txns.length, chainChecked: 1, chainBreaks: 0 }, sourceCommitment: 'x',
  });
  it('is sealed in the hash and survives the compact link round trip, masked only', async () => {
    const p = mk(['period', 'account_holder', 'avg_income']);
    const h = await proofHash(p);
    const d = await decodeCompact(await encodeCompact(p, h));
    expect((await verifyProof(d!.proof, d!.hash)).ok).toBe(true);
    const text = JSON.stringify(d!.proof);
    expect(text).toContain('A**** W******');
    expect(text).not.toMatch(/AMANI|WANJIRU|0712 ?345/);
    // editing the masked holder breaks the seal
    const edited = { ...d!.proof, claims: d!.proof.claims.map((c) => (c.id === 'account_holder' ? { ...c, text: c.text.replace('A****', 'B****') } : c)) };
    expect((await verifyProof(edited, d!.hash)).ok).toBe(false);
  });
  it('older proofs without the fact still verify', async () => {
    const p = mk(['period', 'avg_income']);
    const h = await proofHash(p);
    const d = await decodeCompact(await encodeCompact(p, h));
    expect((await verifyProof(d!.proof, d!.hash)).ok).toBe(true);
    expect(d!.proof.claims.some((c) => c.id === 'account_holder')).toBe(false);
  });
  it('cover note bullets carry the masked holder (EN + Kiswahili) and pass the stray-figure and leak checks', () => {
    const sealed = facts.filter((f) => ['period', 'account_holder', 'avg_income'].includes(f.id));
    const claims = coverClaims(sealed.map((f) => ({ id: f.id, label: f.label, final: f.display, displaySw: f.displaySw })));
    const en = coverTemplate({ requester: 'landlord / agent', lang: 'en', period: 'Sep 2026 – Nov 2026', hash: 'TS-AAAA-BBBB-CCCC', claims });
    const sw = coverTemplate({ requester: 'landlord / agent', lang: 'sw', period: 'Sep 2026 – Nov 2026', hash: 'TS-AAAA-BBBB-CCCC', claims });
    expect(en).toContain('Account holder: A**** W******, phone 07*****512');
    expect(sw).toContain('Mwenye akaunti: A**** W******, simu 07*****512');
    const checked = sealed.map((f) => checkSentence(f, '', []));
    expect(checkCoverNote(en, checked, [])).toEqual({ leaks: [], stray: [] });
    expect(checkCoverNote(sw, checked, [])).toEqual({ leaks: [], stray: [] });
  });
});
