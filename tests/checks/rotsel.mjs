// Rotating several selected parts: R, the Rotate button and the Rotate fields turn them together about their middle,
// keeping their holes with them; one part still turns on its own.
export default async ({ page, L, wait, addPart, select, check }) => {
  await L("(() => { const d = __lloyd.doc(); d.parts = []; d.nextId = 1; __lloyd.setTool('select'); __lloyd.redraw(); })()");
  const a = await addPart({ type: 'box', kind: 'solid', p: [-20, 5, 0], s: [10, 10, 4], color: 0 });
  const b = await addPart({ type: 'box', kind: 'solid', p: [20, 5, 0], s: [10, 10, 4], color: 1 });
  const h = await addPart({ type: 'cyl', kind: 'hole', p: [20, 5, 0], d: 3, h: 12, axis: 'y', parent: b, color: 0 });
  const parts = () => L('JSON.stringify(__lloyd.doc().parts)').then(JSON.parse), near = (u, v) => u.every((x, i) => Math.abs(x - v[i]) < 0.01);
  await select([a, b]); await wait(200);
  check('the Rotate button and fields show for several parts', await L("!document.getElementById('pRot').hidden && !document.getElementById('pRotF').hidden"));
  await page.mouse.move(5, 300); await page.keyboard.press('r'); await wait(200);
  let ps = await parts();
  check('R turns both a quarter about their middle (they swap from x to z)', near(ps[0].p, [0, 5, -20]) || near(ps[0].p, [0, 5, 20]), JSON.stringify(ps.map(q => q.p)));
  check('…each box turned too, and the hole went with its part', near(ps[0].s, [4, 10, 10]) && near(ps[2].p, ps[1].p), JSON.stringify(ps));
  await L('__lloyd.ops.undo()'); await select([a, b]); await wait(150);
  await L("(() => { const e = document.getElementById('prz'); e.value = 45; e.dispatchEvent(new Event('change')); })()"); await wait(200);
  ps = await parts(); const r = Math.hypot(ps[1].p[0], ps[1].p[2]);
  check('typing 45° turns both about their middle by 45°', Math.abs(r - 20) < 0.02 && Math.abs(Math.abs(ps[1].p[0]) - 14.142) < 0.02 && ps[0].rot && ps[1].rot, JSON.stringify(ps.map(q => [q.p, q.rot])));
  check('…and the field goes back to 0 for the next turn', await L("document.getElementById('prz').value") === '0');
  const before = ps[0].p; await select([a]); await L('__lloyd.ops.rotateSelected()'); await wait(150); ps = await parts();
  check('one part alone still turns in place', near(ps[0].p, before), JSON.stringify([before, ps[0].p]));
};
