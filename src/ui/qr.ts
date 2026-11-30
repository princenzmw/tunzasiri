import qrcode from 'qrcode-generator';

/**
 * QR code as an SVG string. Level L (7% recovery) keeps the code as coarse as possible for a long proof link, so a
 * phone camera can read it off a laptop screen; the screen is clean, so glare recovery matters less than module size.
 * With `px`, the SVG is drawn at an integer number of CSS pixels per module (crisp, no blurred half-pixels), at least
 * that many pixels wide; without it, the caller sizes it with CSS (thumbnails, print).
 */
export function qrSvg(text: string, label = 'QR code', opts: { px?: number; maxPx?: number } = {}): string {
  const q = qrcode(0, 'L');
  q.addData(text, 'Byte');
  q.make();
  const n = q.getModuleCount();
  const m = 4; // quiet zone: 4 modules, as the spec asks
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + m} ${r + m}h1v1h-1z`;
  const s = n + m * 2;
  const k = qrScale(s, opts.px, opts.maxPx);
  const size = k ? ` width="${s * k}" height="${s * k}" style="width:${s * k}px;height:${s * k}px" data-module-px="${k}"` : '';
  return `<svg class="qr" viewBox="0 0 ${s} ${s}"${size} role="img" aria-label="${label.replace(/[&<>"\']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!))}" shape-rendering="crispEdges" xmlns="http://www.w3.org/2000/svg" data-modules="${n}"><rect width="${s}" height="${s}" fill="#fff"/><path d="${d}" fill="#0b1513"/></svg>`;
}

/** Whole CSS pixels per module: the smallest scale reaching `px`, but never wider than `maxPx` (then the largest that fits). */
export function qrScale(total: number, px?: number, maxPx?: number): number {
  if (!px) return 0;
  let k = Math.max(1, Math.ceil(px / total));
  if (maxPx) while (k > 1 && total * k > maxPx) k--;
  return k;
}
