// Revolve, more: every selected part revolved about one axis at once (Shift+click picks more), and Axis at Centre (the
// axis through the middle of the selection, up, X or Y; click anywhere or Enter).
export default async ({ page, L, wait, click, addPart, select, check }) => {
  const all = () => L('JSON.stringify(__lloyd.doc().parts)').then(JSON.parse);
  const ext = ids => L(`JSON.stringify((b => b.max.map((v, i) => +(v - b.min[i]).toFixed(1)))(__lloyd.groupBox(${JSON.stringify(ids)})))`).then(JSON.parse);
  const reset = () => L("(() => { const d = __lloyd.doc(); d.parts = []; d.nextId = 1; __lloyd.redraw(); })()");
  const box = (p, s, color = 2) => addPart({ type: 'box', kind: 'solid', p, s, color });
  await reset(); await L("__lloyd.setView('top'); __lloyd.st.snap = true; __lloyd.st.snapParts = false; __lloyd.setTool('revolve'); __lloyd.st.revolve = { deg: 360, keep: false, at: 'click', ax: 'y' }; __lloyd.redraw()"); await wait(200);
  check('the panel has Axis at (Where I click / Centre / Plate centre), its direction only for those two', await L("document.getElementById('rvAt').options.length === 3 && document.getElementById('rvAxL').hidden"));
  // two profiles side by side, picked with a click and a Shift+click, revolved about one clicked axis
  const a = await box([23, 5, 0], [6, 10, 2], 2), b = await box([23, 15, 6], [4, 10, 2], 4); await wait(300);
  await select([]); await click([23, 10, 0]); await page.keyboard.down('Shift'); await click([23, 20, 6]); await page.keyboard.up('Shift'); await wait(150);
  check('a click picks a part, Shift+click adds another', JSON.stringify(await L('__lloyd.selIds()')) === JSON.stringify([a, b]));
  await click([10, 0, 0]); await wait(600);
  let ps = await all();
  check('clicking beside them revolves both about that one axis, each in its colour', ps.length === 2 && ps.every(p => p.type === 'revolve') && ps[0].color === 2 && ps[1].color === 4 && JSON.stringify(await L('__lloyd.selIds()')) === JSON.stringify(ps.map(p => p.id)), JSON.stringify(ps.map(p => [p.type, p.color])));
  const e = await ext(ps.map(p => p.id));
  check('…as rings round the same axis (20 tall together; the outer one reaches the far corner of its profile, r 16.5)', Math.abs(e[0] - 33.1) < 0.6 && Math.abs(e[1] - 20) < 0.1 && Math.abs(e[2] - 33.1) < 0.6, JSON.stringify(e));
  await L('__lloyd.ops.undo()'); await wait(300);
  check('one undo brings both profiles back', (await all()).map(p => p.id).join() === [a, b].join());
  // Axis at Centre: a box on the axis becomes a cylinder of its half-width
  await reset(); const c = await box([0, 10, 0], [10, 20, 10], 1); await wait(300); await select([c]);
  await page.selectOption('#rvAt', 'centre'); await wait(150);
  check('Centre shows the axis direction and says click or Enter', await L("!document.getElementById('rvAxL').hidden") && (await (async () => { await page.mouse.move(400, 300); await wait(150); return /\(or Enter\) to revolve .* about their centre/.test(await L('__lloyd.toolReadout()')); })()), await L('__lloyd.toolReadout()'));
  await page.keyboard.press('Enter'); await wait(600);
  ps = await all(); let ci = await L(`JSON.stringify(__lloyd.solidInfo(${ps[0].id}))`).then(JSON.parse);
  check('Enter revolves a part on the axis about its own middle: a 10 mm box becomes a Ø10 cylinder', ps.length === 1 && ps[0].type === 'revolve' && JSON.stringify(await ext([ps[0].id])) === '[10,20,10]' && Math.abs(ci.vol - Math.PI * 25 * 20) < 40 && ci.open === 0, JSON.stringify([await ext([ps[0].id]), ci]));
  // Centre with two parts: each turns its own side about the selection's middle
  await reset(); const d1 = await box([10, 5, 0], [6, 10, 6], 2), d2 = await box([-10, 15, 0], [6, 10, 6], 3); await wait(300); await select([d1, d2]);
  await click([40, 0, 40]); await wait(600);
  ps = await all();
  check('two parts revolve about the middle between them, each from its own side (rings r 7 to 13, stacked)', ps.length === 2 && JSON.stringify(await ext(ps.map(p => p.id))) === '[26,20,26]', JSON.stringify(await ext(ps.map(p => p.id))));
  // Centre along X: a bar lying along X becomes a round rod along X
  await reset(); const r = await box([0, 5, 0], [20, 10, 10], 5); await wait(300); await select([r]); await page.selectOption('#rvAx', 'x'); await wait(100);
  await page.keyboard.press('Enter'); await wait(600);
  ps = await all();
  check('Axis X turns a bar along X into a rod', ps.length === 1 && JSON.stringify(await ext([ps[0].id])) === '[20,10,10]' && (await L(`__lloyd.solidInfo(${ps[0].id}).open`)) === 0, JSON.stringify(await ext([ps[0].id])));
  // Plate centre: a profile off to the side turns about the middle of the build plate (a ring round it)
  await reset(); const pr = await box([30, 5, 20], [6, 10, 2], 6); await wait(300); await select([pr]);
  await page.selectOption('#rvAt', 'plate'); await page.selectOption('#rvAx', 'y'); await wait(150);
  await page.mouse.move(400, 300); await wait(150);
  check('Plate centre says so', /about the plate's centre/.test(await L('__lloyd.toolReadout()')), await L('__lloyd.toolReadout()'));
  await page.keyboard.press('Enter'); await wait(600);
  ps = await all(); const pb = await L(`JSON.stringify(__lloyd.groupBox([${ps[0].id}]))`).then(JSON.parse);
  check('…and makes a ring centred on the plate', ps.length === 1 && ps[0].type === 'revolve' && Math.abs(pb.min[0] + pb.max[0]) < 0.5 && Math.abs(pb.min[2] + pb.max[2]) < 0.5 && pb.max[0] > 36, JSON.stringify(pb));
  await L("__lloyd.st.revolve = { deg: 360, keep: false, at: 'click', ax: 'y' }; __lloyd.setTool('select')"); await reset();
};
