import { describe, expect, it } from 'vitest';
import jsQR from 'jsqr';
import { qrScale, qrSvg } from '../src/ui/qr';

const LINK = 'https://tunzasiri.web.app/#v=' + 'Aa0-_'.repeat(118); // about the length of a sealed landlord proof link

/** Paint the SVG's modules into an RGBA buffer at k pixels per module, as a 1x screen would show it. */
function raster(svg: string, k: number) {
  const s = Number(/viewBox="0 0 (\d+) /.exec(svg)![1]);
  const w = s * k;
  const px = new Uint8ClampedArray(w * w * 4).fill(255);
  for (const m of svg.matchAll(/M(\d+) (\d+)h1v1h-1z/g)) {
    const x0 = Number(m[1]) * k, y0 = Number(m[2]) * k;
    for (let y = y0; y < y0 + k; y++) for (let x = x0; x < x0 + k; x++) { const i = (y * w + x) * 4; px[i] = 11; px[i + 1] = 21; px[i + 2] = 19; }
  }
  return { px, w, s };
}

describe('qr', () => {
  it('uses level L with a 4-module quiet zone', () => {
    const svg = qrSvg(LINK);
    const n = Number(/data-modules="(\d+)"/.exec(svg)![1]);
    expect(Number(/viewBox="0 0 (\d+) /.exec(svg)![1])).toBe(n + 8);
    // No dark module inside the quiet zone.
    for (const m of svg.matchAll(/M(\d+) (\d+)h1v1h-1z/g)) {
      expect(Number(m[1])).toBeGreaterThanOrEqual(4); expect(Number(m[2])).toBeGreaterThanOrEqual(4);
      expect(Number(m[1])).toBeLessThan(n + 4); expect(Number(m[2])).toBeLessThan(n + 4);
    }
    // Level M would need a larger symbol for the same link.
    expect(n).toBeLessThanOrEqual(97);
  });
  it('sizes in whole pixels per module, at least the target', () => {
    const svg = qrSvg(LINK, 'x', { px: 240, maxPx: 340 });
    const s = Number(/viewBox="0 0 (\d+) /.exec(svg)![1]);
    const w = Number(/<svg[^>]* width="(\d+)"/.exec(svg)![1]);
    expect(w % s).toBe(0);
    expect(w).toBeGreaterThanOrEqual(240);
    expect(w).toBeLessThanOrEqual(340);
    expect(qrScale(100, 240, 340)).toBe(3);
    expect(qrScale(100, 280, 280)).toBe(2);
    expect(qrScale(100)).toBe(0);
    expect(qrSvg(LINK)).not.toMatch(/<svg[^>]* width="/);
  });
  it('decodes at the on-screen scale with no upscaling', () => {
    const svg = qrSvg(LINK, 'x', { px: 240, maxPx: 340 });
    const k = Number(/data-module-px="(\d+)"/.exec(svg)![1]);
    const { px, w } = raster(svg, k);
    expect(jsQR(px, w, w)?.data).toBe(LINK);
  });
});
