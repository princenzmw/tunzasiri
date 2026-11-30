// Fails if any emoji / pictograph appears in the app source, docs or the built bundle.
// Typographic characters (•, →, –, ·, █ redaction, ▍ caret) are allowed; icons in the UI are SVG (src/ui/icons.ts).
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
export const EMOJI = /[\p{Extended_Pictographic}\u{FE0F}\u{20E3}\u{1F1E6}-\u{1F1FF}\u2713\u2714\u2715\u2716\u2717\u2718]/u;
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
export function findEmoji(root = process.cwd()) {
  const targets = ['src', 'public', 'dist', 'index.html', 'sw.template.js', 'README.md', 'DEVPOST.md', 'DEMO_SCRIPT.md', 'SETUP_FOR_PRINCE.md', 'docs']
    .map((t) => join(root, t)).filter(existsSync);
  const hits = [];
  for (const t of targets) for (const f of statSync(t).isDirectory() ? walk(t) : [t]) {
    if (!/\.(ts|js|mjs|css|html|md|json|webmanifest|svg|txt)$/.test(f)) continue;
    readFileSync(f, 'utf8').split('\n').forEach((l, i) => { const m = l.match(EMOJI); if (m) hits.push(`${f}:${i + 1}: U+${m[0].codePointAt(0).toString(16).toUpperCase()}`); });
  }
  return hits;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const hits = findEmoji();
  if (hits.length) { console.error('Emoji found:\n' + hits.join('\n')); process.exit(1); }
  console.log('No emoji in src, public, docs or dist.');
}
