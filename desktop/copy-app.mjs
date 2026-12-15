// Copies the built app page (docs/index.html, from `npm run build` in the repo root) into desktop/app/ for Electron.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';

const src = new URL('../docs/index.html', import.meta.url), dir = new URL('./app/', import.meta.url);
if (!existsSync(src)) { console.error('docs/index.html is missing: run `npm run build` in the repo root first'); process.exit(1); }
mkdirSync(dir, { recursive: true });
copyFileSync(src, new URL('index.html', dir));
console.log('app/index.html ready');
