// Quick checks for one change: `npm run check -- <name> [<name> …]` runs tests/checks/<name>.mjs, each on a fresh page
// with the sample model. With no names it runs every file in tests/checks/ (npm test does that after the smoke tests).
// A check file exports one async function that gets the helpers from harness.mjs; files starting with _ are helpers.
import { readdirSync } from 'node:fs';
import { openApp } from './harness.mjs';

const dir = new URL('./checks/', import.meta.url);
const names = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(dir).filter(f => f.endsWith('.mjs') && !f.startsWith('_')).map(f => f.slice(0, -4)).sort();
let failed = 0;
for (const name of names) {
  console.log(`\n# ${name}`);
  const run = (await import(new URL(`${name}.mjs`, dir).href)).default, app = await openApp();
  try { await run(app); } catch (e) { app.check(`${name} ran to the end`, false, String(e)); }
  failed += await app.done();
}
console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
