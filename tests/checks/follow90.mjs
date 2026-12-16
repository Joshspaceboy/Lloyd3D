// Follow surfaces, only at 90°: on a ball (or any slant) a shape or cutter stands out of the point you aim at, but
// straight along X, Y or Z; on a flat side wall it turns to stand out of it too; the Drill goes straight along the axis.
export default async ({ page, L, wait, click, addPart, check }) => {
  await L("(() => { const d = __lloyd.doc(); d.parts = []; d.nextId = 1; __lloyd.redraw(); })()");
  const ball = await addPart({ type: 'sphere', kind: 'solid', p: [0, 20, 0], s: [40, 40, 40], color: 0 }); await wait(400);
  await L("__lloyd.setView('front'); __lloyd.setTool('shape'); __lloyd.setShape ? __lloyd.setShape('box') : (__lloyd.st.shape = 'box'); __lloyd.st.box = [10, 10, 10]; __lloyd.st.snap = false; __lloyd.st.hole = false; __lloyd.st.follow = true; __lloyd.st.follow90 = false; __lloyd.st.pivot = 'base'; __lloyd.redraw()"); await wait(300);
  check('the 90° choice sits under Follow surfaces, shown while it is on', await L("!document.getElementById('follow90L').hidden") && (await L("(document.getElementById('followCk').checked = false, document.getElementById('followCk').dispatchEvent(new Event('change')), document.getElementById('follow90L').hidden)")));
  await L("document.getElementById('followCk').checked = true; document.getElementById('followCk').dispatchEvent(new Event('change'))");
  const hit = [14, 26, Math.sqrt(400 - 14 * 14 - 6 * 6)]; // on the ball, facing mostly +X
  const last = () => L('JSON.stringify(__lloyd.doc().parts.at(-1))').then(JSON.parse), box = id => L(`JSON.stringify(__lloyd.bbox(${id}))`).then(JSON.parse);
  const size = b => b.max.map((v, i) => +(v - b.min[i]).toFixed(3));
  await click(hit); await wait(250); let p = await last(); let b = await box(p.id);
  check('following the ball freely, the box tilts with it', p.rot && size(b).some(v => v > 10.5), JSON.stringify([p.rot, size(b)]));
  await L('__lloyd.ops.delPart ? 0 : 0'); await L(`(() => { const d = __lloyd.doc(); d.parts = d.parts.filter(q => q.id !== ${p.id}); __lloyd.redraw(); })()`);
  await page.check('#follow90Ck'); await wait(150);
  await click(hit); await wait(250); p = await last(); b = await box(p.id);
  check('at 90° it stands straight out along +X from the point: square, its base at the point', size(b).every(v => Math.abs(v - 10) < 1e-3) && Math.abs(b.min[0] - hit[0]) < 0.02 && Math.abs(p.p[1] - hit[1]) < 0.02 && Math.abs(p.p[2] - hit[2]) < 0.02, JSON.stringify([p.p, p.rot, b]));
  await L(`(() => { const d = __lloyd.doc(); d.parts = d.parts.filter(q => q.id !== ${p.id}); __lloyd.redraw(); })()`);
  await L('__lloyd.st.hole = true'); await click(hit); await wait(300); p = await last(); b = await box(p.id);
  check('Carve at 90°: the cutter goes straight in along -X from the point, a flat, square cut', p.kind === 'hole' && p.parent === ball && size(b).every(v => Math.abs(v - 10) < 1e-3) && Math.abs(b.max[0] - hit[0]) < 0.02, JSON.stringify([p.p, b]));
  const r = await L(`JSON.stringify(__lloyd.solidInfo(${ball}))`).then(JSON.parse);
  check('…the ball stays watertight', r.open === 0, JSON.stringify(r));
  await L(`(() => { const d = __lloyd.doc(); d.parts = d.parts.filter(q => q.id !== ${p.id}); __lloyd.redraw(); })()`); await L('__lloyd.st.hole = false');
  // the Drill on the ball goes straight along X
  await L("__lloyd.setTool('drill'); __lloyd.st.drill.kind = 'plain'"); await wait(100); await click(hit); await wait(300); p = await last(); b = await box(p.id);
  check('the Drill at 90° bores straight along X from the point', p.kind === 'hole' && Math.abs(b.max[0] - hit[0]) < 0.02 && Math.abs(p.p[1] - hit[1]) < 0.02 && Math.abs(p.p[2] - hit[2]) < 0.02 && Math.abs((b.max[1] - b.min[1]) - p.d) < 0.05, JSON.stringify([p, b]));
  // a flat side wall: a pyramid turns to point out of it
  await L(`(() => { const d = __lloyd.doc(); d.parts = []; d.nextId = 1; __lloyd.redraw(); })()`);
  const wall = await addPart({ type: 'box', kind: 'solid', p: [0, 15, 0], s: [20, 30, 20], color: 1 }); await wait(300);
  await L("__lloyd.setTool('shape'); __lloyd.st.shape = 'pyramid'; __lloyd.st.dims.pyramid.s = [10, 16, 10]; __lloyd.setView('right'); __lloyd.redraw()"); await wait(200);
  await click([10, 15, 0]); await wait(250); p = await last(); b = await box(p.id);
  check('on a flat side wall a pyramid turns to point straight out of it (+X)', p.type === 'pyramid' && Math.abs(size(b)[0] - 16) < 1e-3 && Math.abs(b.min[0] - 10) < 0.02, JSON.stringify([p, size(b), await L('JSON.stringify([__lloyd.st.follow, __lloyd.st.follow90])')]));
  await L("__lloyd.st.follow90 = false; __lloyd.st.hole = false; __lloyd.setTool('select')");
};
