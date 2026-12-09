// Smoke tests: every existing tool must still work after any change.
// Run: npm test   (needs Chrome; set CHROME_PATH if it is not at /usr/bin/google-chrome)
import { chromium } from 'playwright-core';
import { fileURLToPath } from 'node:url';

const page_url = new URL('../docs/index.html', import.meta.url).href;
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
page.on('console', m => { if (m.type() === 'error' && !/ERR_|Failed to load resource/.test(m.text())) errors.push(m.text()); });

let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  ' + detail}`); if (!ok) failed++; };
const L = expr => page.evaluate(expr);
const wait = ms => page.waitForTimeout(ms);
async function at(p) { const [x, y] = await page.evaluate(q => window.__lloyd.screenOf(q), p); await page.mouse.move(x, y); await wait(120); return [x, y]; }
async function click(p, button = 'left') { await at(p); await page.mouse.down({ button }); await page.mouse.up({ button }); await wait(150); }
const parts = () => L('__lloyd.doc().parts.length');
const part = id => L(`JSON.stringify(__lloyd.doc().parts.find(p => p.id === ${id}))`).then(JSON.parse);

await page.goto(page_url);
await wait(1500);
await L("document.getElementById('intro').hidden = true; __lloyd.st.cursorMode = true");

check('boots with the sample bracket', (await parts()) === 6);

await L("__lloyd.setView('top')"); await wait(300);
check('top view', (await L('__lloyd.st.view')) === 'top');

check('hotbar has 9 slots with Shape in slot 2', (await L('__lloyd.prefs.hotbar.length')) === 9 && (await L('__lloyd.prefs.hotbar[1]')) === 'shape');
await L("__lloyd.setTool('shape'); __lloyd.st.shape = 'box'");
await click([-45, 0, 20]);
const nb = await L('JSON.stringify(__lloyd.doc().parts.at(-1))').then(JSON.parse);
check('box tool places a box on the plate', (await parts()) === 7 && nb.type === 'box' && nb.p[1] === 5, JSON.stringify(nb));

await at([-60, 0, -30]);
await page.keyboard.press('Digit2'); await wait(150);
check('pressing the Shape key again swaps to cylinder', (await L('__lloyd.st.shape')) === 'cyl');
await page.mouse.move(400, 300); await page.keyboard.down('Alt'); await page.mouse.wheel(0, 100); await page.keyboard.up('Alt'); await wait(150);
check('Alt+scroll swaps the shape back', (await L('__lloyd.st.shape')) === 'box');
await page.keyboard.down('Digit2'); await wait(400);
check('holding the Shape key opens the wheel', (await L("!document.getElementById('wheel').hidden")));
await page.mouse.move(400, 300); await page.mouse.move(470, 300); await wait(100);
await page.keyboard.up('Digit2'); await wait(150);
check('the wheel picks the shape you point at', (await L('__lloyd.st.shape')) === 'cyl' && (await L("document.getElementById('wheel').hidden")));
const n0 = await parts();
await click([-60, 0, -30]);
const cyl = await L('JSON.stringify(__lloyd.doc().parts.at(-1))').then(JSON.parse);
check('shape tool places a cylinder', (await parts()) === n0 + 1 && cyl.type === 'cyl' && cyl.p[1] === 5, JSON.stringify(cyl));
await page.keyboard.press('z'); await wait(150);
await L("__lloyd.setTool('drill')");
await click([-10, 5, 8]);
const hole = await L('JSON.stringify(__lloyd.doc().parts.at(-1))').then(JSON.parse);
check('drill makes a through hole in the base', hole.kind === 'hole' && hole.d === 3.4 && hole.axis === 'y' && hole.parent === 1 && hole.h === 5, JSON.stringify(hole));

await L("__lloyd.setTool('push')");
await click([10, 5, 8]);
check('push/pull pulls a face out', (await part(1)).s[1] === 6, JSON.stringify(await part(1)));
await click([10, 6, 8], 'right');
check('push/pull pushes it back in', (await part(1)).s[1] === 5, JSON.stringify(await part(1)));

await L("__lloyd.setTool('select')");
await click([55, 8, 25]);
check('move tool picks a part up', (await L('__lloyd.st.held && __lloyd.st.held.id')) === 6);
await at([-40, 0, 45]); await wait(200);
await page.mouse.down(); await page.mouse.up(); await wait(150);
const moved = await part(6);
check('move tool drops it somewhere new', !(await L('__lloyd.st.held')) && moved.p[0] !== 55, JSON.stringify(moved));
await page.keyboard.press('z'); await wait(200);
check('undo puts it back', JSON.stringify((await part(6)).p) === JSON.stringify([55, 4, 25]), JSON.stringify(await part(6)));

await L("__lloyd.setTool('paint'); __lloyd.st.active = 3");
await click([55, 8, 25]);
check('paint colours a part', (await part(6)).color === 3);

await L("__lloyd.setTool('measure')");
await click([-50, 0, 40]); await click([-30, 0, 40]);
check('measure takes two points 20 mm apart', await L('__lloyd.st.measure.length === 2 && Math.abs(__lloyd.st.measure[1][0] - __lloyd.st.measure[0][0]) === 20'));

const before = await parts();
await L("__lloyd.setTool('erase')");
await click([-45, 10, 20]);
check('delete tool removes a part', (await parts()) === before - 1);
await page.keyboard.press('z'); await wait(200);
check('undo restores it', (await parts()) === before);
await page.keyboard.press('y'); await wait(200);
check('redo removes it again', (await parts()) === before - 1);

const zipOk = await L(`(() => { const b = __lloyd.makeBundle(); const s = new TextDecoder().decode(b); return b[0] === 0x50 && b[1] === 0x4b && s.includes('part.3mf') && s.includes('part.stl'); })()`);
check('export builds a zip with 3MF and STL', zipOk);

await page.click('#ovh'); await wait(300);
check('overhang check runs', /triangle|No overhangs/.test(await L("document.getElementById('warn').textContent")));

await page.dragAndDrop('#toolChips .chip-tool[data-t="erase"]', '#bar .slot[data-i="2"]'); await wait(150);
check('dragging a tool onto an empty slot places it', (await L('__lloyd.prefs.hotbar[2]')) === 'erase');
await page.dragAndDrop('#bar .slot[data-i="2"]', '#toolChips'); await wait(150);
check('dragging a slot back to the list empties it', (await L('__lloyd.prefs.hotbar[2]')) === null);

await L("__lloyd.setView('fly')"); await wait(300);
const cm = await L('__lloyd.st.cursorMode');
await page.keyboard.press('q'); await wait(300);
check('Q switches between cursor and mouse-look', (await L('__lloyd.st.cursorMode')) !== cm || (await L('!!document.pointerLockElement')));
await L('document.pointerLockElement && document.exitPointerLock(); __lloyd.st.cursorMode = true'); await wait(200);
check('fly view renders', (await L('__lloyd.st.view')) === 'fly');
await page.screenshot({ path: fileURLToPath(new URL('./last-run.png', import.meta.url)) });

check('no page errors', errors.length === 0, errors.join(' | '));
await browser.close();
console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
