import qrcode from 'qrcode-generator';

/** QR code as an SVG string. Level M (15% recovery) survives phone-camera glare while staying scannable. */
export function qrSvg(text: string, label = 'QR code'): string {
  const q = qrcode(0, 'M');
  q.addData(text, 'Byte');
  q.make();
  const n = q.getModuleCount();
  const m = 4; // quiet zone
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + m} ${r + m}h1v1h-1z`;
  const s = n + m * 2;
  return `<svg class="qr" viewBox="0 0 ${s} ${s}" role="img" aria-label="${label}" shape-rendering="crispEdges" xmlns="http://www.w3.org/2000/svg"><rect width="${s}" height="${s}" fill="#fff"/><path d="${d}" fill="#0b1513"/></svg>`;
}
