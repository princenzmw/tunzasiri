import { describe, expect, it } from 'vitest';
import { claimIdOf, DEFAULT_WITHHELD, humanize, logCells, withheldLabels } from '../src/lib/labels';
import { CLAIMS, type ClaimId, type ClaimValue } from '../src/lib/proof';

const sel = (...ids: ClaimId[]) => new Set<ClaimId>(ids);
const LANDLORD = sel('period', 'account_holder', 'avg_income', 'income_months', 'min_end_balance', 'rent_ratio');
const KEYISH = /[a-z]_[a-z]/;

describe('withheld line', () => {
  it('turns raw internal keys from the model into plain labels (the phone bug)', () => {
    const out = withheldLabels(['min_income', 'savings', 'net_flow'], LANDLORD);
    expect(out).toEqual(['lowest monthly income', 'regular savings', 'average monthly surplus']);
    expect(out.join(' ')).not.toMatch(KEYISH);
  });
  it('accepts spaced keys, labels and plain words', () => {
    expect(claimIdOf('min end balance')).toBe('min_end_balance');
    expect(claimIdOf('Lowest Balance')).toBe('lowest_balance');
    expect(claimIdOf('loan-repayments')).toBe('loan_repayments');
    expect(withheldLabels(['regular payer', 'lowest balance', 'personal transfers'], LANDLORD)).toEqual(['regular income source', 'lowest balance', 'personal transfers']);
  });
  it('drops facts that are in the proof, and unknown keys', () => {
    expect(withheldLabels(['avg_income', 'net_flow', 'some_internal_key', 'camelCaseKey', 'period'], LANDLORD)).toEqual(['average monthly surplus']);
  });
  it('falls back to facts left out, then to the standard privacy items', () => {
    expect(withheldLabels(['avg_income', 'x_y'], LANDLORD, ['period', 'avg_income', 'min_income', 'savings', 'net_flow', 'lowest_balance'])).toEqual(['lowest monthly income', 'regular savings', 'average monthly surplus']);
    expect(withheldLabels([], LANDLORD)).toEqual(DEFAULT_WITHHELD);
  });
  it('never shows a raw key for any fact id', () => {
    const out = withheldLabels(CLAIMS.map((c) => c.id), sel());
    expect(out.join(' · ')).not.toMatch(KEYISH);
  });
  it('humanizes keys inside model reasons', () => {
    expect(humanize('needs min_end_balance and `rent_ratio`')).toBe('needs lowest month-end balance and rent-to-income');
    expect(humanize('cushion for rent')).toBe('cushion for rent');
    expect(humanize('uses foo_bar')).toBe('uses foo bar');
  });
});

describe('verification log cells', () => {
  const base = { label: 'x', also: [], rounding: 1, displaySw: '' };
  const v = (o: Partial<ClaimValue>) => ({ ...base, id: 'avg_income', value: 0, unit: 'KES', rows: [], display: '', ...o }) as ClaimValue;
  it('account holder: masked from the header, never the phone digits', () => {
    const c = logCells(v({ id: 'account_holder', value: 512, unit: 'count', display: 'A**** W******, phone 07*****512 (as printed on the statement)' }));
    expect(c).toEqual({ computed: 'masked', rows: 'header' });
    expect(logCells(v({ id: 'account_holder', unit: 'count', display: 'not found in the statement header' }))).toEqual({ computed: 'not found', rows: '—' });
    expect(logCells(v({ id: 'account_holder', unit: 'count', display: 'not in source (SMS)' }))).toEqual({ computed: 'not in SMS', rows: '—' });
  });
  it('numbers, declared facts and empty rows', () => {
    expect(logCells(v({ value: 37000, rows: ['A', 'B'] }))).toEqual({ computed: 'KES 37,000', rows: '2' });
    expect(logCells(v({ id: 'income_months', value: 3, unit: 'months', rows: ['A'] }))).toEqual({ computed: '3 mo', rows: '1' });
    expect(logCells(v({ id: 'rent_ratio', value: 37, unit: '%' })).rows).toBe('—');
    expect(logCells(v({ id: 'rent_declared', value: 1, unit: 'count', declared: true }))).toEqual({ computed: 'declared', rows: '—' });
    expect(logCells(v({ id: 'income_declared', value: 35000, declared: true, rows: ['A'] })).computed).toBe('KES 35,000 (declared)');
  });
});

import { groupReasons, sameReason } from '../src/lib/labels';
describe('AI reasons', () => {
  it('says a repeated reason once and keeps distinct ones per fact', () => {
    const r = new Map([['a', 'Required for all landlord decisions.'], ['b', 'required for all landlord decisions'], ['c', 'Required for all landlord decisions!'], ['d', 'shows the rent cushion']]);
    const g = groupReasons(r, ['a', 'b', 'c', 'd']);
    expect(g.shared).toBe('Required for all landlord decisions.');
    expect([...g.per]).toEqual([['d', 'shows the rent cushion']]);
  });
  it('near-identical counts, different does not', () => {
    expect(sameReason('Required typical fact for lender', 'Required typical fact for the lender')).toBe(true);
    expect(sameReason('shows steady pay', 'rent versus income')).toBe(false);
  });
  it('all distinct: no shared line; only shown facts count', () => {
    const r = new Map([['a', 'covers the dates'], ['b', 'shows steady pay'], ['c', 'shows steady pay']]);
    expect(groupReasons(r, ['a', 'b'])).toEqual({ shared: undefined, per: new Map([['a', 'covers the dates'], ['b', 'shows steady pay']]) });
    expect(groupReasons(new Map(), ['a']).shared).toBeUndefined();
  });
});
