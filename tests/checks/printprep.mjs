// Phase 4, print prep (1): Lay flat, Bake holes in, Bottom chamfer.
export default async ({ page, L, wait, click, at, select, check }) => {
  const info = id => L(`JSON.stringify(__lloyd.solidInfo(${id}))`).then(JSON.parse);
  const parts = () => L('JSON.stringify(__lloyd.doc().parts)').then(JSON.parse);
  const reset = async (list = []) => { await L(`(() => { const d = __lloyd.doc(); d.parts = ${JSON.stringify(list)}; d.nextId = ${list.length + 1}; __lloyd.redraw(); })()`); await wait(250); };
  const bb = id => L(`JSON.stringify(__lloyd.bbox(${id}))`).then(JSON.parse);
  // the extent along x of the part's points at a height (within 0.01)
  const spanAt = (id, y) => L(`(() => { const P = __lloyd.geomCache(${id}).geo.attributes.position.array; let lo = 1e9, hi = -1e9; for (let k = 0; k < P.length; k += 3) if (Math.abs(P[k + 1] - ${y}) < 0.01) { lo = Math.min(lo, P[k]); hi = Math.max(hi, P[k]); } return [lo, hi]; })()`);
  const box = (id, p, s, extra = {}) => ({ id, type: 'box', kind: 'solid', s, p, color: 0, parent: null, ...extra });
  await L("__lloyd.st.snapParts = false");

  // --- lay flat
  await reset([box(1, [0, 5, 0], [20, 10, 30]), { id: 2, type: 'cyl', kind: 'hole', d: 4, h: 12, axis: 'y', p: [5, 5, 8], color: 0, parent: 1 }]);
  await L("__lloyd.setTool('layflat'); __lloyd.setView('front')"); await wait(200);
  check('Lay flat sits in the Modify slot', await L("__lloyd.st.tool === 'layflat'") && await L("document.getElementById('toolTitle').textContent").then(t => /Lay flat/.test(t)));
  await at([0, 5, 15]); await wait(200);
  check('aiming at the front face shows where it will lie', (await L('__lloyd.ghostShown()')) >= 1 && /lay this face/.test(await L('__lloyd.toolReadout()')), JSON.stringify([await L('__lloyd.ghostShown()'), await L('__lloyd.toolReadout()')]));
  await click([0, 5, 15]); await wait(400);
  let b1 = await bb(1), ps = await parts(), h = ps.find(p => p.id === 2);
  check('the face is now on the bed: 30 tall, resting at 0', Math.abs(b1.min[1]) < 1e-6 && Math.abs(b1.max[1] - 30) < 1e-6 && Math.abs(b1.max[0] - b1.min[0] - 20) < 1e-6, JSON.stringify(b1));
  check('its hole turned with it (now running front to back)', h.parent === 1 && (await bb(2)).max[2] - (await bb(2)).min[2] > 11, JSON.stringify(await bb(2)));
  check('still one watertight piece', (await info(1)).open === 0);
  await L('__lloyd.ops.undo()'); await wait(200);
  check('one undo step puts it back', Math.abs((await bb(1)).max[1] - 10) < 1e-6);
  // a wedge laid on its slope
  await reset([{ id: 1, type: 'wedge', kind: 'solid', s: [20, 10, 20], p: [0, 5, 0], color: 0, parent: null }]);
  await L("__lloyd.setView('fly')"); await wait(100);
  const slope = await L(`(() => { const g = __lloyd.geomCache(1).geo, P = g.attributes.position.array, N = g.attributes.normal.array; for (let k = 0; k < N.length; k += 3) if (N[k + 1] > 0.3 && N[k + 1] < 0.99) return [N[k], N[k + 1], N[k + 2]]; return null; })()`);
  await L(`__lloyd.ops.layFlat(1, ${JSON.stringify(slope)})`); await wait(300);
  const down = await L(`(() => { const g = __lloyd.geomCache(1).geo, N = g.attributes.normal.array, P = g.attributes.position.array; let n = 0; for (let k = 0; k < N.length; k += 9) if (N[k + 1] < -0.999 && Math.abs(P[k + 1]) < 0.01) n++; return n; })()`);
  const low = await L(`(() => { const P = __lloyd.geomCache(1).geo.attributes.position.array; let m = 1e9; for (let k = 1; k < P.length; k += 3) m = Math.min(m, P[k]); return m; })()`);
  check('a wedge laid on its slope: the slope is flat on the bed', down >= 2 && Math.abs(low) < 1e-3, JSON.stringify([slope, down, low]));

  // --- bottom chamfer
  await reset([box(1, [0, 5, 0], [20, 10, 20])]); await L("__lloyd.setTool('select')"); await select([1]); await wait(150);
  check('the part panel offers Bottom chamfer and Bake', await L("!document.getElementById('pChamF').hidden && !document.getElementById('pBake').hidden"));
  await page.fill('#pChamf', '0.5'); await page.dispatchEvent('#pChamf', 'change'); await L('document.activeElement.blur()'); await wait(400);
  let ci = await info(1), bot = await spanAt(1, 0), top = await spanAt(1, 10);
  check('0.5 mm: the bottom edge pulls in 0.5 (the top stays 20 wide)', (await parts())[0].chamf === 0.5 && Math.abs(bot[0] + 9.5) < 0.06 && Math.abs(bot[1] - 9.5) < 0.06 && Math.abs(top[1] - top[0] - 20) < 1e-3, JSON.stringify([bot, top]));
  check('it stays one watertight piece, a little lighter (about the bevel)', ci.open === 0 && ci.shells === 1 && ci.vol < 4000 - 5 && ci.vol > 4000 - 20, JSON.stringify(ci));
  await L(`(() => { __lloyd.doc().parts[0].p[1] = 20; __lloyd.redraw(); })()`); await wait(300);
  check('off the bed it has no chamfer', Math.abs((await info(1)).vol - 4000) < 0.01);
  await reset([box(1, [0, 5, 0], [20, 10, 20], { chamf: 0.5 }), { id: 2, type: 'cyl', kind: 'hole', d: 5, h: 12, axis: 'y', p: [0, 5, 0], color: 0, parent: 1 }]);
  const holeBot = await L(`(() => { const P = __lloyd.geomCache(1).geo.attributes.position.array; let r = 1e9; for (let k = 0; k < P.length; k += 3) if (Math.abs(P[k + 1]) < 0.01) r = Math.min(r, Math.hypot(P[k], P[k + 2])); return r; })()`);
  check('a hole through the bottom opens out by the chamfer too', Math.abs(holeBot - 3) < 0.08 && (await info(1)).open === 0, String(holeBot));

  // --- bake holes in
  await reset([box(1, [0, 5, 0], [20, 10, 20], { color: 3 }), { id: 2, type: 'cyl', kind: 'hole', d: 6, h: 12, axis: 'y', p: [0, 5, 0], color: 0, parent: 1 }, box(3, [40, 5, 0], [10, 10, 10])]);
  const before = await info(1); await select([1]); await wait(150);
  await page.click('#pBake'); await wait(500);
  ps = await parts(); const baked = ps.find(p => p.id === 1), after = await info(1);
  check('Bake: the part becomes one fixed mesh and its hole folds in', baked.type === 'mesh' && !ps.some(p => p.id === 2) && ps.length === 2 && baked.color === 3 && /Baked/.test(baked.name), JSON.stringify(baked));
  check('same shape: same volume, watertight, same place', Math.abs(after.vol - before.vol) < 0.5 && after.open === 0 && JSON.stringify((await bb(1)).min.map(v => Math.round(v * 1000) / 1000)) === '[-10,0,-10]', JSON.stringify([before.vol, after.vol]));
  await L('__lloyd.ops.undo()'); await wait(300);
  check('one undo step brings back the box and its hole', (await parts()).length === 3 && (await parts()).find(p => p.id === 1).type === 'box');
  await L("__lloyd.setView('fly')"); await reset();
};
