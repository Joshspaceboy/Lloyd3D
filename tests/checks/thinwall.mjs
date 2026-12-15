// Phase 5, thin-wall check: Print > Show thin walls marks, in amber, walls thinner than two printed lines (the
// Printer line width), says how thin the thinnest is, and whether it is too thin to print at all.
export default async ({ page, L, wait, check }) => {
  const reset = async list => { await L(`(() => { const d = __lloyd.doc(); d.parts = ${JSON.stringify(list)}; d.nextId = ${list.length + 1}; __lloyd.redraw(); })()`); await wait(300); };
  const box = (id, p, s, extra = {}) => ({ id, type: 'box', kind: 'solid', s, p, color: 0, parent: null, ...extra });
  const thin = () => L('JSON.stringify(__lloyd.thinParts())').then(JSON.parse);
  const warn = () => L("document.getElementById('warn').textContent");
  await L("__lloyd.prefs.line = 0.4; __lloyd.setTool('select')");
  await reset([box(1, [0, 10, 0], [20, 20, 20])]);
  await page.check('#thinCk'); await wait(300);
  check('a solid block has no thin walls', (await thin()).length === 0 && /No walls under 0\.8/.test(await warn()), await warn());
  await reset([box(1, [0, 10, 0], [20, 20, 20]), box(2, [30, 10, 0], [20, 20, 0.6]), box(3, [60, 10, 0], [20, 20, 0.3]), { id: 4, type: 'cyl', kind: 'solid', p: [0, 10, 40], d: 20, h: 20, axis: 'y', wall: 0.5, open: 'both', color: 0, parent: null }]);
  const t = await thin(), by = id => t.find(x => x.id === id);
  check('a 0.6 mm plate, a 0.3 mm plate and a 0.5 mm tube wall are found; the block is not', t.length === 3 && !by(1) && Math.abs(by(2).min - 0.6) < 0.02 && Math.abs(by(3).min - 0.3) < 0.02 && Math.abs(by(4).min - 0.5) < 0.05, JSON.stringify(t));
  check('the plates are marked over both big faces', by(2).count >= 4 && by(3).count >= 4, JSON.stringify(t));
  check('the World panel says how many, the thinnest, and that it is too thin to print at all', /3 parts have walls under 0\.8 mm \(thinnest 0\.3 mm, too thin to print at all\)/.test(await warn()), await warn());
  await L('__lloyd.prefs.line = 0.2; __lloyd.redraw()'); await wait(300);
  const t2 = await thin();
  check('a finer line width (0.2 mm) lowers the limit to 0.4 mm: only the 0.3 mm plate is left', t2.length === 1 && t2[0].id === 3, JSON.stringify(t2) + ' ' + await L('__lloyd.prefs.line'));
  await L('__lloyd.prefs.line = 0.4; __lloyd.redraw()'); await wait(200);
  // a shelled box with 0.6 mm walls
  await reset([box(1, [0, 15, 0], [30, 30, 30], { shell: 0.6 })]);
  check('a shell with 0.6 mm walls is found', (await thin()).length === 1 && Math.abs((await thin())[0].min - 0.6) < 0.05, JSON.stringify(await thin()));
  await reset([box(1, [0, 15, 0], [30, 30, 30], { shell: 2 })]);
  check('a shell with 2 mm walls is fine', (await thin()).length === 0);
  // a textured sphere: how long the check takes
  await reset([{ id: 1, type: 'sphere', kind: 'solid', p: [0, 30, 0], s: [60, 60, 60], color: 0, parent: null, tex: [{ t: 'whole', type: 'concrete', size: 3, depth: 0.6, dir: 'raise' }] }]);
  await page.uncheck('#thinCk'); await L("(async () => { for (let i = 0; i < 100 && __lloyd.texBusy(); i++) await new Promise(r => setTimeout(r, 100)); })()"); await wait(300);
  const ms = await L("(() => { const t0 = performance.now(); document.getElementById('thinCk').checked = true; __lloyd.st.thin = true; __lloyd.redraw(); return Math.round(performance.now() - t0); })()");
  const tris = await L('__lloyd.solidInfo(1).tris');
  check(`a textured 60 mm sphere is checked quickly (${tris} triangles in ${ms} ms) and has no thin walls`, ms < 4000 && (await thin()).length === 0, String(ms));
  await page.uncheck('#thinCk'); await wait(200);
  check('turning it off clears the marks and the message', !/walls under/.test(await warn()) && (await thin()).length === 0);
};
