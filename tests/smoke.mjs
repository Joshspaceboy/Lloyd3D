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

await L("__lloyd.setTool('move')");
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

await L("__lloyd.setTool('move')");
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
await L("__lloyd.setTool('move')"); await click([55, 8, 25], 'right'); await page.keyboard.press('l'); await wait(150);
check('L again unlocks it', !(await part(6)).locked);
await page.keyboard.press('Delete'); await wait(150);
check('Delete removes the selection', !(await part(6)));
await page.keyboard.press('z'); await wait(150);

// Select tool: components, box select, carry, extrude, taper
await L("__lloyd.setTool('select')"); await page.mouse.move(640, 700);
await page.keyboard.press('Digit1'); await wait(100);
check('pressing slot 1 again switches Select to Move', (await L('__lloyd.st.tool')) === 'move');
await page.keyboard.press('Digit1'); await wait(100);
check('and back to Select', (await L('__lloyd.st.tool')) === 'select');
await click([55, 8, 25]);
check('clicking a face selects that face', JSON.stringify(await L('__lloyd.st.comps')) === JSON.stringify([{ pid: 6, k: 'f', i: 3 }]) && (await L('__lloyd.st.selSet.size')) === 0, JSON.stringify(await L('__lloyd.st.comps')));
check('the coordinate box shows the face centre', await L("!document.getElementById('coord').hidden && document.getElementById('coordWhat').textContent === 'Centre'"));
await page.fill('#cz', '12'); await page.press('#cz', 'Enter'); await wait(200);
const f6 = await part(6);
check('sliding a box face along its normal keeps it a box', f6.type === 'box' && f6.s[1] === 12 && f6.p[1] === 6, JSON.stringify(f6));
await page.keyboard.press('z'); await wait(150);
await click([64.85, 8, 34.85]);
check('clicking right by a corner selects the corner', JSON.stringify(await L('__lloyd.st.comps')) === JSON.stringify([{ pid: 6, k: 'v', i: 7 }]), JSON.stringify(await L('__lloyd.st.comps')));
await page.fill('#cz', '14'); await page.press('#cz', 'Enter'); await wait(250);
const c6 = await part(6), top = c6 && c6.v ? Math.max(...c6.v.map(w => w[1] + c6.p[1])) : null;
check('moving a corner turns the box into an editable solid', c6.type === 'poly' && c6.v.length === 8 && c6.f.length === 6 && top === 14 && c6.color === 3, JSON.stringify(c6));
check('the editable solid still exports', await L('!!__lloyd.makeBundle()'));
await page.keyboard.press('z'); await wait(150);
check('undo makes it a box again', (await part(6)).type === 'box');
await click([55, 8, 25]); await page.keyboard.press('e'); await wait(250);
const e6 = await part(6), eh = e6.v ? Math.max(...e6.v.map(w => w[1] + e6.p[1])) : 0;
check('E extrudes the selected face', e6.type === 'poly' && e6.f.length === 10 && e6.v.length === 12 && eh > 8 && JSON.stringify(await L('__lloyd.st.comps')) === JSON.stringify([{ pid: 6, k: 'f', i: 3 }]), JSON.stringify(e6));
await page.mouse.move(300, 560); await page.keyboard.down('Alt'); await page.mouse.wheel(0, 100); await page.keyboard.up('Alt'); await wait(200);
const t6 = await part(6), topW = (() => { const ys = t6.v.map(w => w[1]), mx = Math.max(...ys), xs = t6.v.filter(w => w[1] === mx).map(w => w[0]); return Math.max(...xs) - Math.min(...xs); })();
check('Alt+scroll tapers the selected face', topW < 20 && Math.max(...t6.v.map(w => w[0])) - Math.min(...t6.v.map(w => w[0])) === 20, JSON.stringify(t6.v));
await page.keyboard.press('z'); await wait(150); await page.keyboard.press('z'); await wait(150);
check('undo takes back the taper and the extrusion', (await part(6)).type === 'box');
await click([55, 8, 25]);
const [gx, gy] = await L('__lloyd.gizmoScreen([0.6, 0, 0])');
await page.mouse.move(gx, gy); await wait(120); await page.mouse.down(); await page.mouse.move(gx + 30, gy, { steps: 4 }); await page.mouse.move(gx + 60, gy, { steps: 4 }); await page.mouse.up(); await wait(200);
const sl6 = await part(6);
check('dragging an arrow slides the face sideways (the part becomes editable)', sl6.type === 'poly' && Math.max(...sl6.v.map(w => w[0])) - Math.min(...sl6.v.map(w => w[0])) > 20, JSON.stringify(sl6));
await L("__lloyd.setTool('push')"); const ph0 = Math.max(...sl6.v.map(w => w[1] + sl6.p[1]));
await click([55, 4, 25]);
const pu6 = await part(6);
check('push/pull moves a face of an editable solid', pu6.type === 'poly' && Math.max(...pu6.v.map(w => w[1] + pu6.p[1])) > ph0, JSON.stringify(pu6.v));
await page.keyboard.press('z'); await wait(150); await page.keyboard.press('z'); await wait(150);
check('undo brings the box back', (await part(6)).type === 'box');
await L("__lloyd.setTool('select')"); await page.mouse.move(640, 700);
await click([55, 8, 25]); await page.keyboard.down('Control'); await click([0, 5, 5]); await page.keyboard.up('Control');
check('Ctrl+click adds another face', (await L('__lloyd.st.comps.length')) === 2);
const [bx0, by0] = await L('__lloyd.screenOf([40, 0, 10])'), [bx1, by1] = await L('__lloyd.screenOf([72, 0, 42])');
await page.mouse.move(bx0, by0); await page.mouse.down(); await page.mouse.move((bx0 + bx1) / 2, (by0 + by1) / 2, { steps: 4 }); await page.mouse.move(bx1, by1, { steps: 4 });
check('dragging draws a selection box', await L("!document.getElementById('boxSel').hidden"));
await page.mouse.up(); await wait(150);
check('box select picks the whole parts inside', JSON.stringify(await L('[...__lloyd.st.selSet]')) === '[6]' && (await L('__lloyd.st.comps.length')) === 0 && await L("document.getElementById('boxSel').hidden"), JSON.stringify(await L('[...__lloyd.st.selSet]')));
const before6 = await part(6), [sx0, sy0] = await L('__lloyd.screenOf([55, 8, 25])');
await page.keyboard.down('Shift'); await page.mouse.move(sx0, sy0); await page.mouse.down(); await page.mouse.move(sx0 - 40, sy0 + 30, { steps: 5 }); await page.mouse.move(sx0 - 90, sy0 + 60, { steps: 5 }); await wait(150);
check('Shift+drag carries the part', (await L('__lloyd.st.held && __lloyd.st.held.id')) === 6);
await page.mouse.up(); await page.keyboard.up('Shift'); await wait(150);
const after6 = await part(6);
check('releasing drops it somewhere new', !(await L('__lloyd.st.held')) && after6.p[0] !== before6.p[0], JSON.stringify(after6.p));
await page.keyboard.press('z'); await wait(150);
check('one undo puts it back', JSON.stringify((await part(6)).p) === JSON.stringify(before6.p));
await page.keyboard.press('Escape'); await wait(100);
await L('__lloyd.st.selSet = new Set([6]); __lloyd.st.sel = 6'); await page.mouse.move(640, 700); await page.keyboard.press('Enter'); await wait(100);
check('Enter clears the selection', (await L('__lloyd.st.selSet.size')) === 0);
await page.keyboard.down('KeyW'); await wait(50);
const heldW = (await L('__lloyd.heldKeys()')).includes('KeyW');
await L("window.dispatchEvent(new Event('focus'))"); await wait(50);
check('a key whose release was missed is let go when focus changes', heldW && (await L('__lloyd.heldKeys()')).length === 0);
await page.keyboard.up('KeyW');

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
await L("__lloyd.setTool('move')"); await click([-70, 10, -30], 'right');
await page.fill('#pz', '5'); await page.press('#pz', 'Enter'); await wait(150);
await page.fill('#px', '-90'); await page.press('#px', 'Enter'); await wait(150);
const ma2 = await part(ma.id), mb2 = await part(mb.id);
check('editing one twin mirrors the other', Math.abs(ma2.p[0] - ma2.s[0] / 2 + 90) < 1e-9 && mb2.p[0] === -ma2.p[0] && Math.abs(ma2.p[1] - ma2.s[1] / 2 - 5) < 1e-9 && mb2.p[1] === ma2.p[1], JSON.stringify([ma2, mb2]));
await L(`__lloyd.setTool('select'); __lloyd.st.selSet = new Set(); __lloyd.st.sel = null; __lloyd.st.comps = [{ pid: ${ma.id}, k: 'v', i: 7 }]`); await wait(200);
await page.fill('#cz', '16'); await page.press('#cz', 'Enter'); await wait(250);
const [mc, md] = [await part(ma.id), await part(mb.id)], world = (p, sx) => p.v.map(w => [sx * (w[0] + p.p[0]), w[1] + p.p[1], w[2] + p.p[2]].map(x => +x.toFixed(3)).join()).sort().join(';');
check('moving a corner of one twin reshapes the other as its mirror', mc.type === 'poly' && md.type === 'poly' && world(mc, -1) === world(md, 1), JSON.stringify([mc, md]));
await L(`__lloyd.st.comps = []; __lloyd.st.selSet = new Set([${ma.id}]); __lloyd.st.sel = ${ma.id}`);
await page.keyboard.press('Delete'); await wait(150);
check('deleting one twin deletes both', !(await part(ma.id)) && !(await part(mb.id)));
await L("__lloyd.setTool('drill')"); const nh = await parts();
await click([-15, 5, -5]);
const [ha, hb] = await L('JSON.stringify(__lloyd.doc().parts.slice(-2))').then(JSON.parse);
check('a hole drilled with symmetry is mirrored into the same part', (await parts()) === nh + 2 && ha.p[0] === -15 && hb.p[0] === 15 && ha.parent === 1 && hb.parent === 1, JSON.stringify([ha, hb]));
await page.click('#symX'); await wait(100);

// 16 filament slots and the colour mixer
check('there are 16 filament slots', (await L('__lloyd.doc().palette.length')) === 16 && (await L("document.querySelectorAll('#pal .sw').length")) === 16);
await L('__lloyd.st.active = 7'); await page.mouse.move(300, 560); await page.keyboard.press('c'); await wait(100);
check('C goes on past slot 8', (await L('__lloyd.st.active')) === 8);
const pal0 = await L('__lloyd.doc().palette[8]');
await page.locator('#mixer').scrollIntoViewIfNeeded(); const mx = await page.locator('#mixer').boundingBox();
await page.mouse.move(mx.x + mx.width * 0.5, mx.y + mx.height * 0.5); await page.mouse.down();
await page.mouse.move(mx.x + mx.width * 0.45, mx.y + mx.height * 0.62, { steps: 4 }); await page.mouse.up(); await wait(200);
const pal1 = await L('__lloyd.doc().palette[8]');
check('dragging in the colour triangle mixes a new colour for the slot', /^#[0-9a-f]{6}$/.test(pal1) && pal1 !== pal0 && (await L("document.getElementById('hexIn').value")) === pal1, pal0 + ' -> ' + pal1);
await page.mouse.move(mx.x + mx.width * 0.5, mx.y + 6); await page.mouse.down(); await page.mouse.up(); await wait(200);
const pal2 = await L('__lloyd.doc().palette[8]');
check('clicking the ring changes the hue', pal2 !== pal1, pal1 + ' -> ' + pal2);
await page.mouse.move(300, 560); await page.keyboard.press('z'); await wait(150);
check('each mixer change is one undo step', (await L('__lloyd.doc().palette[8]')) === pal1);
await page.keyboard.press('z'); await wait(150);
await page.fill('#hexIn', '#123456'); await page.press('#hexIn', 'Enter'); await wait(150);
check('a hex code can still be typed', (await L('__lloyd.doc().palette[8]')) === '#123456');
await page.keyboard.press('z'); await wait(150); await L('__lloyd.st.active = 0');

// carve and make pocket
await L("__lloyd.setTool('shape'); __lloyd.st.shape = 'box'"); await page.click('#carveMode'); await wait(100);
check('the Carve button switches the shape tool to cutting', (await L('__lloyd.st.hole')) && /carve/.test(await L("document.getElementById('toolName').textContent")));
await click([-15, 5, 8]);
const cv = await L('JSON.stringify(__lloyd.doc().parts.at(-1))').then(JSON.parse);
check('carving takes a chunk out of the part you aim at', cv.kind === 'hole' && cv.parent === 1 && cv.p[1] + cv.s[1] / 2 === 5, JSON.stringify(cv));
await page.keyboard.press('z'); await wait(150); await page.click('#addMode'); await wait(100);
await L("__lloyd.st.shape = 'cyl'; __lloyd.st.cyl = { d: 8, h: 3, axis: 'y' }"); await wait(100);
await click([10, 5, 8]);
const ins = await L('JSON.stringify(__lloyd.doc().parts.at(-1))').then(JSON.parse);
await L(`__lloyd.st.comps = []; __lloyd.st.selSet = new Set([${ins.id}]); __lloyd.st.sel = ${ins.id}`); await wait(150);
await page.fill('#pz', '2.5'); await page.press('#pz', 'Enter'); await wait(200);
check('the pocket button shows for a selected part', await L("!document.getElementById('pocketRow').hidden"));
await page.click('#pPocket'); await wait(250);
const pk = await L('JSON.stringify(__lloyd.doc().parts.at(-1))').then(JSON.parse);
check('Make pocket cuts a slightly bigger copy into the part below it', pk.kind === 'hole' && pk.type === 'cyl' && pk.d === 8.4 && pk.h === 3.4 && pk.parent === 1 && pk.spare === ins.id && (await part(ins.id)).kind === 'solid', JSON.stringify(pk));
await page.keyboard.press('z'); await wait(150); await page.keyboard.press('z'); await wait(150); await page.keyboard.press('z'); await wait(150);
await L("__lloyd.st.cyl = { d: 20, h: 10, axis: 'y' }; __lloyd.st.shape = 'box'");

// copy, cut, paste and the standard undo/redo shortcuts
await L("__lloyd.setTool('move'); __lloyd.st.comps = []; __lloyd.st.selSet = new Set([1]); __lloyd.st.sel = 1");
await page.mouse.move(300, 560); await page.keyboard.press('Control+c'); await wait(100);
check('Ctrl+C copies the selected part with its holes', (await L('__lloyd.st.clip.length')) === (await L('__lloyd.doc().parts.filter(p => p.id === 1 || p.parent === 1).length')));
const nc = await parts(), clipN = await L('__lloyd.st.clip.length');
await at([-40, 0, 60]); await page.keyboard.press('Control+v'); await wait(200);
const pasted = await L('JSON.stringify(__lloyd.doc().parts.slice(-' + clipN + '))').then(JSON.parse), base = pasted.find(p => p.parent === null);
check('Ctrl+V pastes the copy where you aim, sitting on the plate', (await parts()) === nc + clipN && base && Math.abs(base.p[0] + 40) < 1.01 && Math.abs(base.p[2] - 60) < 1.01 && Math.abs(base.p[1] - base.s[1] / 2) < 1e-9, JSON.stringify(base));
check('pasted holes belong to the pasted part, which is selected', pasted.filter(p => p.kind === 'hole').every(h => h.parent === base.id) && JSON.stringify(await L('[...__lloyd.st.selSet]')) === JSON.stringify([base.id]));
await page.keyboard.press('Control+x'); await wait(200);
check('Ctrl+X cuts it', (await parts()) === nc);
await page.keyboard.press('Control+z'); await wait(200);
check('Ctrl+Z undoes', (await parts()) === nc + clipN);
await page.keyboard.press('Control+y'); await wait(200);
check('Ctrl+Y redoes', (await parts()) === nc);
await page.keyboard.press('Control+z'); await wait(150); await page.keyboard.press('Control+Shift+z'); await wait(200);
check('Ctrl+Shift+Z redoes too', (await parts()) === nc);
await page.keyboard.press('Control+v'); await wait(200);
check('the cut parts can be pasted again', (await parts()) === nc + clipN);
await page.keyboard.press('Control+z'); await wait(200);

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
const old8 = JSON.parse(proj); old8.doc.palette = old8.doc.palette.slice(0, 8); old8.doc.palette[0] = '#abcdef';
await page.setInputFiles('#openFile', { name: 'old.lloyd3d.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(old8)) }); await wait(300);
check('a model saved with 8 slots opens with 16, its own 8 kept', (await L('__lloyd.doc().palette.length')) === 16 && (await L('__lloyd.doc().palette[0]')) === '#abcdef');
await page.mouse.move(300, 560); await page.keyboard.press('z'); await wait(200);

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
// walk mode: gravity, collision, step-up, double-tap Space to fly, growth blocked in tight spots, pop-out
await page.click('#sample'); await wait(200); await page.mouse.move(640, 400);
await page.keyboard.press('v'); await wait(200);
check('V turns on walk mode', (await L('__lloyd.walker.on')) && /Walk/.test(await L("document.getElementById('hMode').textContent")));
await L('__lloyd.st.scale = 1; __lloyd.fly.pos.set(0, 30, 30); __lloyd.fly.yaw = 0; __lloyd.fly.pitch = 0; __lloyd.walker.vel.set(0, 0, 0)'); await wait(1500);
check('you fall and stand on the plate', Math.abs((await L('__lloyd.fly.pos.y')) - 16.2) < 0.01 && (await L('__lloyd.walker.grounded')), String(await L('__lloyd.fly.pos.y')));
await page.keyboard.down('KeyW'); await wait(2500); await page.keyboard.up('KeyW'); await wait(300);
const wp = await L('__lloyd.fly.pos.toArray()');
check('walking steps up onto the base and stops at the wall', Math.abs(wp[1] - 21.2) < 0.01 && Math.abs(wp[2] + 7) < 0.05, JSON.stringify(wp));
await page.keyboard.press('Space'); await wait(120); await page.keyboard.press('Space'); await wait(100);
check('double-tap Space starts flying', await L('__lloyd.walker.flying'));
await page.keyboard.down('Space'); await wait(500); await page.keyboard.up('Space');
check('Space flies up', (await L('__lloyd.fly.pos.y')) > 40);
await page.keyboard.press('Space'); await wait(120); await page.keyboard.press('Space'); await wait(1500);
check('double-tap again drops you back onto the part', !(await L('__lloyd.walker.flying')) && Math.abs((await L('__lloyd.fly.pos.y')) - 21.2) < 0.01, String(await L('__lloyd.fly.pos.y')));
await L('__lloyd.st.scale = 0.1; __lloyd.fly.pos.set(-20, 1.62, 3); __lloyd.walker.vel.set(0, 0, 0)'); await wait(400);
for (let i = 0; i < 25; i++) { await page.mouse.wheel(0, 100); await wait(25); }
await wait(200);
check('you can grow inside a hole only until you fill it', (await L('__lloyd.st.scale')) < 0.75 && (await L('__lloyd.st.scale')) > 0.5 && /No room/.test(await L("document.getElementById('toast').textContent")), String(await L('__lloyd.st.scale')));
check('growing keeps your feet where they were', Math.abs((await L('__lloyd.fly.pos.y')) - 16.2 * (await L('__lloyd.st.scale'))) < 1e-6);
await L('__lloyd.st.scale = 1; __lloyd.fly.pos.set(-60, 16.2, 40); __lloyd.walker.vel.set(0, 0, 0)'); await wait(500);
await L("__lloyd.setTool('shape'); __lloyd.st.shape = 'box'; __lloyd.st.box = [30, 30, 30]; __lloyd.fly.pitch = -1.5"); await wait(300);
await page.mouse.move(640, 400); await wait(100); await page.mouse.down(); await page.mouse.up(); await wait(500);
check('you can build while walking, and a part placed on you pops you up onto it', (await L('__lloyd.doc().parts.length')) === 7 && Math.abs((await L('__lloyd.fly.pos.y')) - 46.2) < 0.05, String(await L('__lloyd.fly.pos.y')));
await page.keyboard.press('z'); await wait(150); await L("__lloyd.st.box = [20, 10, 20]");
await page.click('#vfly'); await wait(150);
check('the Fly button leaves walk mode', !(await L('__lloyd.walker.on')));

// drilling and placing on a curved side: straight toward the centre, at any angle (5° steps with snap on)
await L(`const d = __lloyd.doc(); d.parts.push({ id: d.nextId, type: 'cyl', kind: 'solid', p: [-60, 10, 40], d: 30, h: 20, axis: 'y', color: 4, parent: null }); d.nextId++; __lloyd.redraw();
  const a = 37 * Math.PI / 180, f = __lloyd.fly; f.pos.set(-60 + 80 * Math.sin(a), 12, 40 + 80 * Math.cos(a)); f.yaw = a; f.pitch = 0; __lloyd.setTool('drill');`);
await page.mouse.move(640, 400); await wait(300);
check('aiming at a curved side offers a hole square to the surface', /square to the surface/.test(await L("document.getElementById('tip').textContent")));
await page.mouse.down(); await page.mouse.up(); await wait(300);
const rh = await L('JSON.stringify(__lloyd.doc().parts.at(-1))').then(JSON.parse);
const dirOf = r => { const D = Math.PI / 180, [a, b] = [Math.cos(r[0] * D), Math.sin(r[0] * D)], [c, d] = [Math.cos(r[1] * D), Math.sin(r[1] * D)], [e, f] = [Math.cos(r[2] * D), Math.sin(r[2] * D)]; return [-c * f, a * e - b * f * d, b * e + a * f * d]; };
const hd = rh.rot ? dirOf(rh.rot) : [0, 1, 0], hang = Math.atan2(hd[0], hd[2]) * 180 / Math.PI;
check('the drilled hole points at the centre, snapped to 35°', rh.kind === 'hole' && rh.h === 30 && Math.abs(Math.abs(hang) - 35) < 0.01 && Math.abs(hd[1]) < 1e-4 && Math.hypot(rh.p[0] + 60, rh.p[2] - 40) < 1e-6, JSON.stringify([rh, hang]));
check('the turned hole still exports', await L('!!__lloyd.makeBundle()'));
await L("__lloyd.setTool('shape'); __lloyd.st.shape = 'box'; __lloyd.st.hole = false; __lloyd.st.box = [6, 4, 6]"); await page.mouse.move(640, 380); await wait(300);
await page.mouse.down(); await page.mouse.up(); await wait(300);
const rb = await L('JSON.stringify(__lloyd.doc().parts.at(-1))').then(JSON.parse);
check('a shape placed on the curved side stands square to it', rb.type === 'box' && Array.isArray(rb.rot) && Math.abs(Math.hypot(rb.p[0] + 60, rb.p[2] - 40) - 17) < 0.01, JSON.stringify(rb));
await L(`__lloyd.setTool('move'); __lloyd.st.comps = []; __lloyd.st.selSet = new Set([${rb.id}]); __lloyd.st.sel = ${rb.id}`); await page.keyboard.press('r'); await wait(200);
check('a turned part still rotates 90°', JSON.stringify((await part(rb.id)).rot) !== JSON.stringify(rb.rot));
await L("__lloyd.st.box = [20, 10, 20]");
await page.screenshot({ path: fileURLToPath(new URL('./last-run.png', import.meta.url)) });

check('no page errors', errors.length === 0, errors.join(' | '));
await browser.close();
console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
