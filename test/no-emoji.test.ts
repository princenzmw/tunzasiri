import { describe, it, expect } from 'vitest';
// @ts-expect-error plain JS helper shared with `npm run check:emoji`
import { findEmoji, EMOJI } from '../scripts/check-emoji.mjs';

describe('no emoji anywhere in the app, docs or built bundle', () => {
  it('src, public, docs and dist contain no Extended_Pictographic characters (icons are SVG)', () => {
    expect(EMOJI.test('\u270F\uFE0F') && EMOJI.test('\u2705') && EMOJI.test('\u{1F512}') && !EMOJI.test('\u2022 \u2192 \u2013 \u00B7')).toBe(true);
    expect(findEmoji()).toEqual([]);
  });
});
