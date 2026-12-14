// Builds docs/index.html: bundles src/main.js and inlines it into src/index.html.
// docs/ is what GitHub Pages serves.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

// the texture worker (src/texworker.js) is bundled on its own and handed to the app as text (__TEXWORKER__)
const worker = await build({ entryPoints: ['src/texworker.js'], bundle: true, minify: true, format: 'iife', target: 'es2020', write: false });
// the Manifold engine's .wasm is embedded as bytes; its Node-only imports are never reached in the browser
const out = await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', target: 'es2020', write: false,
  define: { __TEXWORKER__: JSON.stringify(worker.outputFiles[0].text) },
  loader: { '.wasm': 'binary', '.woff': 'binary', '.txt': 'text' }, external: ['node:module', 'node:url', 'node:fs', 'node:path', 'module', 'fs', 'path', 'url'] });
const js = out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = readFileSync('src/index.html', 'utf8');
if (!html.includes('/*APP*/')) throw new Error('src/index.html is missing the /*APP*/ placeholder');
mkdirSync('docs', { recursive: true });
writeFileSync('docs/index.html', html.replace('/*APP*/', () => js));
console.log(`docs/index.html written (${Math.round((html.length + js.length) / 1024)} KB)`);
