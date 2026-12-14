// Phase 4, precision: Measure's angle and size modes, align and distribute, and the section view.
export default async ({ page, L, wait, click, at, select, check }) => {
  const parts = () => L('JSON.stringify(__lloyd.doc().parts)').then(JSON.parse);
  const reset = async (list = []) => { await L(`(() => { const d = __lloyd.doc(); d.parts = ${JSON.stringify(list)}; d.nextId = ${list.length + 1}; __lloyd.redraw(); })()`); await wait(200); };
  const readout = () => L("document.getElementById('aimInfo') ? document.getElementById('aimInfo').textContent : document.body.innerText");
  await L("__lloyd.st.snapParts = false; __lloyd.st.snap = true; __lloyd.setView('top')");
  const box = (id, p, s) => ({ id, type: 'box', kind: 'solid', s, p, color: 0, parent: null });
  await reset([box(1, [0, 5, 0], [20, 10, 20])]);

  // --- Measure: three modes
  await L("__lloyd.setTool('measure')"); await wait(100);
  check('Measure has Distance, Angle and Size', await L("!document.querySelector('#measMode').closest('[data-for]').hidden && document.querySelectorAll('#measMode button').length === 3 && document.querySelector('#measMode button.on').dataset.v === 'dist'"));
  await page.click('#measMode button[data-v="angle"]'); await wait(50); await reset(); await L("__lloyd.setTool('measure')");
  await click([30, 0, 0]); await click([0, 0, 0]); await at([0, 0, -30]); await wait(150);
  const ang = await L("__lloyd.toolReadout ? __lloyd.toolReadout() : ''");
  check('Angle: three points give the angle at the middle one (90°)', /90\.0°/.test(ang) || /90\.0°/.test(await readout()), ang);
  await at([-30, 0, -30]); await wait(150);
  check('another third point: 135°', /135\.0°/.test(await L("__lloyd.toolReadout ? __lloyd.toolReadout() : ''")) || /135\.0°/.test(await readout()));
  await page.click('#measMode button[data-v="size"]'); await wait(50); await reset([box(1, [0, 5, 0], [20, 10, 20])]);
  await at([0, 10, 0]); await wait(200);
  const sz = await L("__lloyd.toolReadout ? __lloyd.toolReadout() : ''") || await readout();
  check('Size: the part aimed at, X × Y × Z (20 × 20 × 10)', /20 × 20 × 10/.test(sz), sz);
  check('and a box is drawn round it', (await L('__lloyd.ghostShown()')) === 1);
  await reset([box(1, [0, 5, 0], [20, 10, 20]), box(2, [40, 10, 0], [10, 20, 10])]);
  await select([1, 2]); await at([0, 10, 0]); await wait(200);
  const sz2 = await L("__lloyd.toolReadout ? __lloyd.toolReadout() : ''") || await readout();
  check('aiming at a selected part shows the whole selection (55 × 20 × 20)', /55 × 20 × 20/.test(sz2) && /2 selected parts/.test(sz2), sz2);
  await page.click('#measMode button[data-v="dist"]');

  // --- align and distribute (each part keeps its holes)
  const three = [box(1, [-40, 5, 10], [10, 10, 10]), box(2, [0, 10, -20], [20, 20, 20]), box(3, [30, 3, 5], [6, 6, 6]), { id: 4, type: 'cyl', kind: 'hole', d: 3, h: 12, axis: 'y', p: [30, 3, 5], color: 0, parent: 3 }];
  await reset(three); await L("__lloyd.setTool('select')"); await select([1, 2, 3]); await wait(150);
  check('the selection panel offers Line up and Space evenly for three parts', await L("!document.getElementById('alignF').hidden && !document.getElementById('distBtns').hidden"));
  await page.click('#alignBtns button[data-a="1"][data-w="min"]'); await wait(200);
  let ps = await parts(), bb = id => L(`JSON.stringify(__lloyd.bbox(${id}))`).then(JSON.parse);
  check('Bottom: every part sits on the lowest bottom (the bed)', (await bb(1)).min[1] === 0 && (await bb(2)).min[1] === 0 && (await bb(3)).min[1] === 0);
  check('a part\'s hole moves with it', ps.find(p => p.id === 4).p[1] === ps.find(p => p.id === 3).p[1]);
  await page.click('#alignBtns button[data-a="2"][data-w="mid"]'); await wait(200);
  ps = await parts(); const cz = ps.slice(0, 3).map(p => p.p[2]);
  check('Centre Y: their centres line up across the bed', cz.every(z => Math.abs(z - cz[0]) < 1e-6), JSON.stringify(cz));
  await page.click('#alignBtns button[data-a="0"][data-w="max"]'); await wait(200);
  check('Right: right edges line up', (await bb(1)).max[0] === 33 && (await bb(2)).max[0] === 33 && (await bb(3)).max[0] === 33);
  await L('__lloyd.ops.undo()'); await wait(200);
  await page.click('#distBtns button[data-d="0"]'); await wait(200);
  const xs = [await bb(1), await bb(2), await bb(3)].sort((a, b) => a.min[0] - b.min[0]), g1 = xs[1].min[0] - xs[0].max[0], g2 = xs[2].min[0] - xs[1].max[0];
  check('Space evenly X: equal gaps, the ends stay put', Math.abs(g1 - g2) < 0.01 && xs[0].min[0] === -45 && xs[2].max[0] === 33, JSON.stringify([g1, g2, xs[0].min[0], xs[2].max[0]]));
  await select([1]); await wait(100);
  check('one part selected: no Line up', await L("document.getElementById('alignF').hidden"));

  // --- section view
  await reset([box(1, [0, 10, 0], [30, 20, 30]), { id: 2, type: 'cyl', kind: 'hole', d: 10, h: 22, axis: 'y', p: [0, 10, 0], color: 0, parent: 1 }]);
  check('Section view sits under Print, off', await L("!document.getElementById('secOn').checked && document.getElementById('secF').hidden && __lloyd.sectionShown().caps === 0"));
  await page.check('#secOn'); await wait(300);
  let s = await L('JSON.stringify(__lloyd.sectionShown())').then(JSON.parse);
  check('on: it starts through the middle of the parts, the parts are cut and the cut face shows', await L('__lloyd.st.section.on && __lloyd.st.section.ax === "x" && __lloyd.st.section.at === 0') && s.caps === 1 && s.clipped >= 2, JSON.stringify(s));
  await page.fill('#secAtN', '5'); await page.dispatchEvent('#secAtN', 'change'); await wait(200);
  s = await L('JSON.stringify(__lloyd.sectionShown())').then(JSON.parse);
  check('moving the cut moves the plane (keeps X ≤ 5)', Math.abs(s.constant - 5) < 1e-6 && s.normal[0] === -1, JSON.stringify(s));
  await page.check('#secFlip'); await wait(100);
  s = await L('JSON.stringify(__lloyd.sectionShown())').then(JSON.parse);
  check('Flip shows the other side (keeps X ≥ 5)', s.normal[0] === 1 && Math.abs(s.constant + 5) < 1e-6, JSON.stringify(s));
  await page.click('#secAx button[data-v="z"]'); await wait(100);
  s = await L('JSON.stringify(__lloyd.sectionShown())').then(JSON.parse);
  check('Z cuts a slice at a height (through the middle, 10)', await L('__lloyd.st.section.at') === 10 && s.normal[1] === 1, JSON.stringify(s));
  const pix = await L(`(() => { const c = document.querySelector('canvas'); return c.width > 0; })()`);
  await page.uncheck('#secOn'); await wait(300);
  s = await L('JSON.stringify(__lloyd.sectionShown())').then(JSON.parse);
  check('off: nothing is cut any more', pix && s.caps === 0 && s.clipped === 0, JSON.stringify(s));
  await L("__lloyd.st.section.flip = false; __lloyd.setView('fly')"); await reset();
};
