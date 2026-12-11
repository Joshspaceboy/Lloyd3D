// smooth blend: a part melts into the solids it touches with a rounded seam (the sample's wall on its base plate)
export default async ({ page, L, wait, part, select, addPart, check }) => {
  const info = id => L(`JSON.stringify(__lloyd.solidInfo(${id}))`).then(JSON.parse);
  const before = await info(2), base = await info(1);
  await L("__lloyd.setTool('select')"); await select([2]); await wait(200);
  check('the part panel has a Smooth blend field, 0 to start', (await L("!document.getElementById('pBlendF').hidden")) && (await L("document.getElementById('pbl').value")) === '0');
  const t0 = Date.now(); await page.fill('#pbl', '3'); await page.press('#pbl', 'Enter'); await wait(300); const ms = Date.now() - t0;
  const w = await part(2), after = await info(2);
  check('typing a radius sets it on the part', w.blend === 3, JSON.stringify(w));
  // a 3 mm round seam along the wall's 60 mm front: 60 × 3² × (1 − π/4) ≈ 116 mm³ (its feathered ends trimmed a little)
  const gain = after.vol - before.vol;
  check('the wall gains a rounded seam where it meets the base plate', after.blended && gain > 95 && gain < 125, `${gain.toFixed(1)} mm³ in ${ms} ms`);
  check('the blended wall is watertight', after.open === 0, JSON.stringify(after));
  check('the base plate is unchanged (the seam belongs to the wall)', (await info(1)).vol === base.vol);
  check('the seam is quick', ms < 4000, ms + ' ms');
  check('the hint stays hidden: the wall touches something', await L("document.getElementById('pBlendT').hidden"));
  check('the blended model exports', await L('!!__lloyd.makeBundle()'));
  // moving the plate along with... the seam follows the plate when the plate is moved
  await page.keyboard.press('z'); await wait(250);
  check('undo takes the blend away', !(await part(2)).blend && Math.abs((await info(2)).vol - before.vol) < 0.01);
  await page.keyboard.press('y'); await wait(250);
  check('redo brings it back', (await part(2)).blend === 3 && (await info(2)).blended);
  // a part that touches nothing: no seam, and the panel says so
  await select([6]); await wait(150); await page.fill('#pbl', '2'); await page.press('#pbl', 'Enter'); await wait(250);
  check('a blend on a part touching nothing changes nothing and the panel says why', (await part(6)).blend === 2 && !(await info(6)).blended && !(await L("document.getElementById('pBlendT').hidden")));
  // a cylinder standing on the plate, blended: a round fillet, watertight
  await L(`(() => { const d = __lloyd.doc(); d.parts.push({ id: 40, type: 'cyl', kind: 'solid', p: [0, 10, 5], d: 10, h: 10, axis: 'y', color: 2, parent: null }); d.nextId = 41; __lloyd.redraw(); })()`); await wait(300);
  const bare = await info(40); await L("__lloyd.doc().parts.at(-1).blend = 2; __lloyd.redraw()"); await wait(400);
  const cy = await info(40), ring = 2 * Math.PI * (5 + 2 * 0.2234) * 4 * (1 - Math.PI / 4);
  check('a blended cylinder standing on the plate gets a round fillet, watertight', cy.blended && cy.open === 0 && cy.vol - bare.vol > ring * 0.8 && cy.vol - bare.vol < ring * 1.1, (cy.vol - bare.vol).toFixed(1) + ' mm³ vs ring ' + ring.toFixed(1) + ' ' + JSON.stringify(cy));
  // dragging waits: sharp while the drag is live, round again on release
  await L("__lloyd.ops.beginDrag([40]); __lloyd.ops.dragTo([3, 0, 0])"); await wait(200);
  const mid = await info(40); await L("__lloyd.ops.endDrag()"); await wait(400); const end = await info(40);
  check('while dragged the seam waits; on release it is round again', !mid.blended && end.blended && end.open === 0, JSON.stringify([mid, end]));
  // harder cases on a plate of their own, radius 2.5: each watertight with a seam of about the right size; a wall
  // flush with the plate's back edge rounds only its front and ends (no ridge along the flush back)
  await addPart({ type: 'box', p: [200, 2, 0], s: [140, 4, 100] });
  const round = (len) => len * 2.5 * 2.5 * (1 - Math.PI / 4);
  for (const [name, spec, lo, hi] of [
    ['a tilted box', { type: 'box', p: [155, 9, -25], s: [14, 12, 14], rot: [0, 30, 12] }, 50, 130],
    ['a sphere just touching the plate', { type: 'sphere', p: [185, 12, -25], s: [16, 16, 16] }, 30, 110],
    ['a torus lying on the plate', { type: 'torus', p: [215, 6, -25], d: 22, t: 6, axis: 'y' }, 90, 200],
    ['a wall flush with the plate\'s back edge', { type: 'box', p: [200, 14, 45], s: [40, 20, 10] }, round(60) * 0.8, round(60) * 1.12]]) {
    const id = await addPart(spec); await wait(150); const a = await info(id);
    await L(`__lloyd.doc().parts.find(p => p.id === ${id}).blend = 2.5; __lloyd.redraw()`); await wait(200); const b = await info(id);
    check(name + ' blends watertight, with a seam of the right size', b.blended && b.open === 0 && b.vol - a.vol > lo && b.vol - a.vol < hi, (b.vol - a.vol).toFixed(1) + ' mm³ ' + JSON.stringify(b));
  }
  // setting 0 removes it
  await select([2]); await wait(150); await page.fill('#pbl', '0'); await page.press('#pbl', 'Enter'); await wait(250);
  check('0 removes the blend', !('blend' in (await part(2))) && !(await info(2)).blended);
};
