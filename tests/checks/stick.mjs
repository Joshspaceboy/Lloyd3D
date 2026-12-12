// Stick to part (Line tool): a line drawn on a part sinks half into its surface (so they print as one piece) and is
// attached to it (parent): it moves and deletes with the part; a selected line's panel can free it; off, lines rest on
// the surface and stand alone
export default async ({ page, L, wait, click, select, check }) => {
  const near = (a, b, e = 0.05) => Math.abs(a - b) < e;
  const last = () => L('JSON.stringify(__lloyd.doc().parts.at(-1))').then(JSON.parse);
  const bb = id => L(`__lloyd.bbox(${id})`);
  const has = id => L(`!!__lloyd.doc().parts.find(p => p.id === ${id})`);
  await L("(() => { const d = __lloyd.doc(); d.parts = [{ id: 1, type: 'box', kind: 'solid', p: [0, 10, 0], s: [40, 20, 40], color: 0, parent: null }]; d.nextId = 2; __lloyd.redraw(); })()");
  await L("__lloyd.setView('top'); __lloyd.st.snap = true; __lloyd.st.snapParts = false; __lloyd.st.lift = 0; __lloyd.st.pivot = 'base'; __lloyd.st.hole = false; __lloyd.setTool('line'); __lloyd.st.line.th = 2; __lloyd.st.line.curve = 'straight'; __lloyd.redraw()"); await wait(300);
  check('the Line tool has a Stick to part box, off at first', await L("!document.getElementById('lnStick').closest('[data-for]').hidden && !document.getElementById('lnStick').checked"));
  // off: rests on the top, stands alone
  await click([-10, 20, -10]); await click([10, 20, -10]); await page.keyboard.press('Enter'); await wait(300);
  const free = await last(), fb = await bb(free.id);
  check('without it, a line rests on the part and is not attached', free.parent === null && near(fb.min[1], 20), JSON.stringify([free.parent, fb]));
  // on: sunk half in, attached
  await page.check('#lnStick'); await wait(100);
  await click([-10, 20, 10]); await click([10, 20, 10]); await page.keyboard.press('Enter'); await wait(300);
  const s = await last(), sbb = await bb(s.id);
  check('with Stick to part, the line is attached to the part it is drawn on', s.type === 'line' && s.kind === 'solid' && s.parent === 1, JSON.stringify(s));
  check('and sinks half into its surface, so they print as one piece', near(sbb.min[1], 19) && near(sbb.max[1], 21), JSON.stringify(sbb));
  // it moves with the part (and the free line doesn't)
  const b1 = await bb(1); await L('__lloyd.ops.movePartMin(1, -20 + 30, -20, 0)'); await wait(200);
  const dx = (await bb(1)).min[0] - b1.min[0], s2 = await bb(s.id), f2 = await bb(free.id);
  check('moving the part moves the stuck line with it', near(dx, 30) && near(s2.min[0] - sbb.min[0], 30) && near(f2.min[0], fb.min[0]), JSON.stringify([dx, s2, f2]));
  // the panel: attached shows ticked; unticking frees it
  await L(`__lloyd.setTool('select')`); await select([s.id]); await wait(200);
  check('a stuck line\'s panel shows it attached', await L("!document.getElementById('pLineF').hidden && document.getElementById('plnStick').checked && !document.getElementById('plnStick').disabled"));
  await page.uncheck('#plnStick'); await wait(200);
  check('unticking frees it', (await last()).parent === null);
  await page.keyboard.press('z'); await wait(200);
  check('undo attaches it again', (await last()).parent === 1);
  await select([free.id]); await wait(200);
  check('a free line\'s box is off and can\'t be ticked (draw with Stick to part to attach)', await L("!document.getElementById('plnStick').checked && document.getElementById('plnStick').disabled"));
  // deleting the part deletes the stuck line, not the free one
  await select([1]); await page.keyboard.press('Delete'); await wait(200);
  check('deleting the part deletes the line stuck to it', !(await has(1)) && !(await has(s.id)) && (await has(free.id)));
  await page.keyboard.press('z'); await wait(200);
  check('undo brings both back', (await has(1)) && (await has(s.id)));
  await select([]); await L('__lloyd.st.line.stick = false');
};
