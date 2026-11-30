import { defineConfig, type Plugin } from 'vite';
import { readFileSync } from 'node:fs';

/** Emits /sw.js with the exact list of built files to precache (app shell, latin fonts, icons). */
function serviceWorker(): Plugin {
  return {
    name: 'tunzasiri-sw',
    apply: 'build',
    generateBundle(_opts, bundle) {
      // The PDF reader (pdf.js + its 1.27 MB worker) is cached lazily on first PDF open, not precached.
      const lazy = /^assets\/(pdf\.worker|pdf-|sdk-)/;
      const files = Object.keys(bundle).filter((f) => !lazy.test(f) && (
        /\.(js|mjs|css)$/.test(f) ||
        /-latin-(wght|opsz)-(normal|italic).*\.woff2$/.test(f) ||
        false));
      const assets = ['/', '/index.html', '/manifest.webmanifest', '/icon.svg', '/icon-192.png', '/icon-512.png', ...files.map((f) => '/' + f)];
      const version = Date.now().toString(36);
      const src = readFileSync('sw.template.js', 'utf8').replace('__VERSION__', version).replace('__ASSETS__', JSON.stringify(assets));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: src });
    },
  };
}

export default defineConfig({
  plugins: [serviceWorker()],
  build: { chunkSizeWarningLimit: 1500 },
});
