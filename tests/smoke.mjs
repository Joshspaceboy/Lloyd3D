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
const part = id => L(`JSON.stringify(__lloyd.doc().parts.find(p => p.id === ${id}) || null)`).then(JSON.parse);

await page.goto(page_url);
await wait(1500);
await L("document.getElementById('intro').hidden = true; __lloyd.st.cursorMode = true");

check('boots with the sample bracket', (await parts()) === 6);
check('Manifold engine loaded', (await L('__lloyd.engine()')) === 'Manifold');

await L("__lloyd.setView('top')"); await wait(300);
check('top view', (await L('__lloyd.st.view')) === 'top');
check('hole outlines are hidden by default', !(await L('__lloyd.holeOutlineVisible(3)')));
await L("__lloyd.setTool('select')"); await at([-20, 5, 3]); await wait(150);
check('aiming at a hole shows its outline', await L('__lloyd.holeOutlineVisible(3)'));
await page.mouse.move(640, 760); await wait(150);
check('the outline hides again when you look away', !(await L('__lloyd.holeOutlineVisible(3)')));

check('hotbar has 9 slots with Shape in slot 2', (await L('__lloyd.prefs.hotbar.length')) === 9 && (await L('__lloyd.prefs.hotbar[1]')) === 'shape');
await L("__lloyd.setTool('shape'); __lloyd.st.shape = 'box'");
await click([-45, 0, 20]);
const nb = await L('JSON.stringify(__lloyd.doc().parts.at(-1))').then(JSON.parse);
check('box tool places a box on the plate', (await parts()) === 7 && nb.type === 'box' && nb.p[1] === 5, JSON.stringify(nb));

await at([-60, 0, -30]);
await page.keyboard.press('Digit2'); await wait(150);
check('pressing the Shape key again swaps to cylinder', (await L('__lloyd.st.shape')) === 'cyl');
await page.keyboard.press('Digit2'); await wait(150);
check('pressing it again goes on to the prism', (await L('__lloyd.st.shape')) === 'prism');
await page.keyboard.press('Digit2'); await wait(150);
check('and round to box', (await L('__lloyd.st.shape')) === 'box');
await page.mouse.move(400, 300); await page.keyboard.down('Alt'); await page.mouse.wheel(0, -100); await page.keyboard.up('Alt'); await wait(150);
check('Alt+scroll up grows the shape by one grid step, keeping proportions', JSON.stringify(await L('__lloyd.st.box')) === JSON.stringify([21, 10.5, 21]), JSON.stringify(await L('__lloyd.st.box')));
await page.keyboard.down('Alt'); await page.mouse.wheel(0, 100); await page.keyboard.up('Alt'); await wait(150);
check('Alt+scroll down shrinks it back', JSON.stringify(await L('__lloyd.st.box')) === JSON.stringify([20, 10, 20]), JSON.stringify(await L('__lloyd.st.box')));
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
await L("__lloyd.st.shape = 'prism'; __lloyd.setTool('shape')"); await wait(100);
await click([-60, 0, -30]);
const hex = await L('JSON.stringify(__lloyd.doc().parts.at(-1))').then(JSON.parse);
check('shape tool places a hexagon prism', hex.type === 'prism' && hex.sides === 6 && hex.p[1] === 5, JSON.stringify(hex));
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

await L("__lloyd.setTool('select')");
await click([10, 5, 8], 'right');
check('right click selects a part', (await L('__lloyd.st.sel')) === 1);
await at([55, 8, 25]); await page.keyboard.down('Shift'); await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' }); await page.keyboard.up('Shift'); await wait(150);
check('Shift+click adds to the selection', (await L('__lloyd.st.selSet.size')) === 2);
check('coordinate box shows for the selection', await L("!document.getElementById('coord').hidden"));
const p1 = await part(1), p6 = await part(6), h3 = await part(3);
// gizmo centre = centre of the selection's bounding box; the X arrow starts just right of it
const centre = await L(`(() => { const ids = [...__lloyd.st.selSet], ps = __lloyd.doc().parts.filter(p => ids.includes(p.id));
  const box = p => { const e = p.type === 'box' ? p.s : [p.d, p.h, p.d]; return [p.p.map((v, i) => v - e[i] / 2), p.p.map((v, i) => v + e[i] / 2)]; };
  const bs = ps.map(box), mn = [0, 1, 2].map(i => Math.min(...bs.map(b => b[0][i]))), mx = [0, 1, 2].map(i => Math.max(...bs.map(b => b[1][i])));
  return mn.map((v, i) => (v + mx[i]) / 2); })()`);
const [cx0, cy0] = await L(`__lloyd.screenOf(${JSON.stringify(centre)})`);
await page.mouse.move(cx0 + 28, cy0); await wait(120);
check('hovering the X arrow highlights it', /along X/.test(await L("document.getElementById('tip').textContent")), await L("document.getElementById('tip').textContent"));
await page.mouse.down(); await page.mouse.move(cx0 + 60, cy0, { steps: 4 }); await page.mouse.move(cx0 + 90, cy0, { steps: 4 }); await page.mouse.up(); await wait(200);
const p1b = await part(1), p6b = await part(6), h3b = await part(3), dx = p1b.p[0] - p1.p[0];
check('dragging the X arrow moves the whole selection along X', dx > 0 && Number.isInteger(dx) && p6b.p[0] - p6.p[0] === dx && h3b.p[0] - h3.p[0] === dx && p1b.p[1] === p1.p[1] && p1b.p[2] === p1.p[2], JSON.stringify([p1.p, p1b.p, p6b.p]));
await page.keyboard.press('z'); await wait(200);
check('one undo reverts the whole drag', (await part(1)).p[0] === p1.p[0] && (await part(6)).p[0] === p6.p[0]);
await page.mouse.move(300, 560); await page.keyboard.down('Alt'); await page.mouse.wheel(0, -100); await wait(60); await page.mouse.wheel(0, -100); await page.keyboard.up('Alt'); await wait(150);
const s1 = await part(1), s6 = await part(6), s3 = await part(3);
check('Alt+scroll resizes the selection, holes included, staying on the bed', s1.s[0] > 60 && s6.s[0] > 20 && s3.d > 4.5 && Math.abs((s1.p[1] - s1.s[1] / 2)) < 0.002, JSON.stringify([s1.s, s1.p, s6.s, s3.d]));
await page.keyboard.press('z'); await wait(200);
check('one undo reverts several resize notches', (await part(1)).s[0] === 60 && (await part(6)).s[0] === 20 && (await part(3)).d === 4.5);
await click([10, 5, 8], 'right'); await wait(150);
const [rx, ry] = await L('__lloyd.gizmoScreen([0.5, 0, -0.5])');
await page.mouse.move(rx, ry); await wait(150);
check('hovering a rotate plate offers a quarter turn', /turn 90° about Z/.test(await L("document.getElementById('tip').textContent")), await L("document.getElementById('tip').textContent"));
const h3r = await part(3);
await page.mouse.down(); await page.mouse.up(); await wait(200);
check('clicking it turns the part 90° with its holes', JSON.stringify((await part(1)).s) === JSON.stringify([30, 5, 60]) && JSON.stringify((await part(3)).p) !== JSON.stringify(h3r.p), JSON.stringify([(await part(1)).s, (await part(3)).p]));
await page.keyboard.press('z'); await wait(200);
check('undo turns it back', JSON.stringify((await part(1)).s) === JSON.stringify([60, 5, 30]));
await click([55, 8, 25], 'right'); await page.keyboard.down('Shift'); await click([10, 5, 8], 'right'); await page.keyboard.up('Shift'); await wait(150);
await page.fill('#cx', '100'); await page.press('#cx', 'Enter'); await wait(200);
check('typing in the coordinate box moves the selection', Math.abs(Math.min((await part(1)).p[0] - 30, (await part(6)).p[0] - 10) - 100) < 1e-6, JSON.stringify([(await part(1)).p, (await part(6)).p]));
await page.keyboard.press('z'); await wait(200);
await page.mouse.move(640, 700);
await page.keyboard.press('j'); await wait(200);
check('J hides the selection', (await L('__lloyd.doc().parts.filter(p => p.hidden).length')) === 2 && (await L('__lloyd.st.selSet.size')) === 0);
await page.keyboard.press('Shift+J'); await wait(200);
check('Shift+J shows everything again', (await L('__lloyd.doc().parts.filter(p => p.hidden).length')) === 0);
await click([55, 8, 25], 'right'); await page.keyboard.press('l'); await wait(150);
check('L locks the selected part', (await part(6)).locked === true);
await L("__lloyd.setTool('paint'); __lloyd.st.active = 5"); await click([55, 8, 25]);
await L("__lloyd.setTool('erase')"); await click([55, 8, 25]);
check('a locked part cannot be painted or deleted', (await part(6)) && (await part(6)).color === 3);
await L("__lloyd.setTool('select')"); await click([55, 8, 25], 'right'); await page.keyboard.press('l'); await wait(150);
check('L again unlocks it', !(await part(6)).locked);
await page.keyboard.press('Delete'); await wait(150);
check('Delete removes the selection', !(await part(6)));
await page.keyboard.press('z'); await wait(150);

await L("__lloyd.setView('top'); __lloyd.setTool('measure'); __lloyd.st.measure = []"); await wait(200);
await click([28.9, 5, 13.9]);
check('snaps to a part corner', JSON.stringify(await L('__lloyd.st.measure[0]')) === JSON.stringify([30, 5, 15]), JSON.stringify(await L('__lloyd.st.measure[0]')));
await L('__lloyd.st.measure = []'); await click([-19.3, 5, 3.6]);
const hm = await L('__lloyd.st.measure[0]');
check('aiming into a hole snaps to its centre', hm[0] === -20 && hm[2] === 3, JSON.stringify(hm));
await at([-19.3, 5, 3.6]); await wait(150);
check('tooltip names the snap', /hole centre/.test(await L("document.getElementById('tip').textContent")));
await L('__lloyd.st.snapParts = false; __lloyd.st.measure = []'); await click([28.9, 5, 13.9]);
check('with part snapping off it uses the grid', JSON.stringify(await L('__lloyd.st.measure[0]')) === JSON.stringify([29, 5, 14]), JSON.stringify(await L('__lloyd.st.measure[0]')));
await L('__lloyd.st.snapParts = true; __lloyd.st.measure = []');

await page.fill('#bedW', '100'); await page.press('#bedW', 'Enter'); await wait(250);
check('bed size can be changed', (await L('__lloyd.doc().bed[0]')) === 100);
check('parts outside a smaller bed are flagged', /off the bed/.test(await L("document.getElementById('warn').textContent")));
await page.keyboard.press('z'); await wait(200);
check('bed size change is undoable', (await L('__lloyd.doc().bed[0]')) === 256);
await page.selectOption('#units', 'in'); await wait(200);
check('inch option changes displayed units', /in/.test(await L("document.getElementById('hGrid').textContent")) && Math.abs(parseFloat(await L("document.getElementById('bedW').value")) - 256 / 25.4) < 0.01);
await L("__lloyd.st.shape = 'box'; __lloyd.setTool('shape')"); await wait(100);
await page.fill('#bw', '1'); await page.press('#bw', 'Enter'); await wait(150);
check('typed inches are stored as mm', Math.abs((await L('__lloyd.st.box[0]')) - 25.4) < 1e-9);
check('fields you did not touch keep their exact mm value', (await L('__lloyd.st.box[1]')) === 10 && (await L('__lloyd.st.box[2]')) === 20, JSON.stringify(await L('__lloyd.st.box')));
await page.selectOption('#units', 'mm'); await wait(150);
await page.click('#showPlate'); await wait(150);
check('plate can be hidden', (await L('__lloyd.prefs.showPlate')) === false);
await page.click('#showPlate'); await wait(150);

await page.click('#symX'); await wait(100);
check('mirror X turns on', await L('__lloyd.st.sym.x'));
await L("__lloyd.st.shape = 'box'; __lloyd.setTool('shape')"); await wait(100);
const ns = await parts();
await click([-70, 0, -30]);
const [ma, mb] = await L('JSON.stringify(__lloyd.doc().parts.slice(-2))').then(JSON.parse);
check('placing with symmetry adds a mirrored twin', (await parts()) === ns + 2 && ma.p[0] === -70 && mb.p[0] === 70 && mb.sym === ma.id, JSON.stringify([ma, mb]));
await L("__lloyd.setTool('select')"); await click([-70, 10, -30], 'right');
await page.fill('#pz', '5'); await page.press('#pz', 'Enter'); await wait(150);
await page.fill('#px', '-90'); await page.press('#px', 'Enter'); await wait(150);
const ma2 = await part(ma.id), mb2 = await part(mb.id);
check('editing one twin mirrors the other', Math.abs(ma2.p[0] - ma2.s[0] / 2 + 90) < 1e-9 && mb2.p[0] === -ma2.p[0] && Math.abs(ma2.p[1] - ma2.s[1] / 2 - 5) < 1e-9 && mb2.p[1] === ma2.p[1], JSON.stringify([ma2, mb2]));
await page.keyboard.press('Delete'); await wait(150);
check('deleting one twin deletes both', !(await part(ma.id)) && !(await part(mb.id)));
await L("__lloyd.setTool('drill')"); const nh = await parts();
await click([-15, 5, -5]);
const [ha, hb] = await L('JSON.stringify(__lloyd.doc().parts.slice(-2))').then(JSON.parse);
check('a hole drilled with symmetry is mirrored into the same part', (await parts()) === nh + 2 && ha.p[0] === -15 && hb.p[0] === 15 && ha.parent === 1 && hb.parent === 1, JSON.stringify([ha, hb]));
await page.click('#symX'); await wait(100);

const proj = await L('__lloyd.projectJson()'), nBefore = await parts();
await page.mouse.move(300, 560);
const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')]);
check('Ctrl+S saves a project file', dl.suggestedFilename() === 'model.lloyd3d.json');
await page.click('#clear'); await wait(150);
await page.setInputFiles('#openFile', { name: 'model.lloyd3d.json', mimeType: 'application/json', buffer: Buffer.from(proj) }); await wait(300);
check('opening a project restores the model', (await parts()) === nBefore && (await L('__lloyd.projectJson()')) === proj);
await page.mouse.move(300, 560); await page.keyboard.press('z'); await wait(200);
check('undo after opening goes back to the previous model', (await parts()) === 0);
await page.keyboard.press('y'); await wait(200);
await page.setInputFiles('#openFile', { name: 'notes.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') }); await wait(300);
check('a file that is not a project is refused', (await parts()) === nBefore && /isn't a Lloyd3D project/.test(await L("document.getElementById('toast').textContent")));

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
