// Modeling tool: rows of points joined into surfaces and solids. Drawing rows and rings, Enter to end a row and
// finish, E to lift the points of the next row, taking points back; every surface type watertight; caps; carving; the part panel;
// editing a finished model's points with the Select tool; export, saving and undo
export default async ({ page, L, wait, click, part, parts, select, check }) => {
  const info = id => L(`JSON.stringify(__lloyd.solidInfo(${id}))`).then(JSON.parse);
  const last = () => L('JSON.stringify(__lloyd.doc().parts.at(-1))').then(JSON.parse);
  const bb = id => L(`__lloyd.bbox(${id})`);
  const add = spec => L(`(() => { __lloyd.ops.addPart(__lloyd.ops.modelSpec(${JSON.stringify({ kind: 'solid', color: 3, parent: null, surf: 'catmull', th: 1.6, ...spec })})); return __lloyd.doc().parts.at(-1).id; })()`);
  const ring = (r, y, n = 8, cx = 0, cz = 0) => Array.from({ length: n }, (_, i) => [cx + r * Math.cos(2 * Math.PI * i / n), y, cz + r * Math.sin(2 * Math.PI * i / n)]);
  check('the Modeling tool is in hotbar slot 4', (await L('__lloyd.prefs.hotbar[3]')) === 'modeling');
  await L("__lloyd.setView('top'); __lloyd.setTool('modeling'); __lloyd.st.snap = true; __lloyd.redraw()"); await wait(300);
  check('its panel shows the surface settings', await L("!document.getElementById('modelToolF').hidden && document.getElementById('mdSurf').options.length === 7"));

  // an open row on the base plate, then the same row lifted three grid steps with E: a curved wall 1.6 mm thick
  const n0 = await parts();
  for (const w of [[-20, 5, 8], [0, 5, 12], [20, 5, 8]]) await click(w);
  await page.keyboard.press('Enter'); await wait(100);
  check('Enter ends the row and starts the next', (await L('__lloyd.st.modelDraft.rows.length')) === 2);
  await page.keyboard.press('Enter'); await wait(100);
  check('a single open row can\'t be finished yet (it says why)', (await parts()) === n0 && (await L('!!__lloyd.st.modelDraft')));
  for (let k = 0; k < 3; k++) await page.keyboard.press('e');
  const lift = await L('__lloyd.st.modeling.lift');
  check('E lifts the point being placed and adds no point', lift > 0 && (await L('__lloyd.st.modelDraft.rows.length')) === 2 && (await L('__lloyd.st.modelDraft.rows[1].length')) === 0);
  for (const w of [[-20, 5, 8], [0, 5, 12], [20, 5, 8]]) await click(w);
  check('the next row\'s points go that far off the plate', (await L('JSON.stringify(__lloyd.st.modelDraft.rows[1].map(p => p[1]))')) === JSON.stringify([5 + lift, 5 + lift, 5 + lift]));
  await page.keyboard.press('Enter'); await page.keyboard.press('Enter'); await wait(500);
  const w = await last(), wb = await bb(w.id), wi = await info(w.id), hgt = wb.max[1] - wb.min[1];
  check('Enter on an empty row finishes the model', (await parts()) === n0 + 1 && w.type === 'model' && w.rows.length === 2 && !w.loop, JSON.stringify(w).slice(0, 300));
  check('the wall rises straight up from the plate', hgt > 2 && Math.abs(wb.min[1] - 5) < 0.01, JSON.stringify(wb));
  // a curved wall ≈ 41 mm long (two 20.4 mm legs) × its height × 1.6 mm thick
  const wallVol = 2 * Math.hypot(20, 4) * hgt * 1.6;
  check('an open surface becomes a watertight solid of its thickness', wi.open === 0 && wi.vol > wallVol * 0.93 && wi.vol < wallVol * 1.07, `${wi.vol} vs ~${wallVol.toFixed(0)} ${JSON.stringify(wi)}`);

  // a ring: 4 points, then clicking the first closes it; a second ring lifted with E; both ends capped → a closed solid
  for (let k = 0; k < 5; k++) await page.keyboard.press('Shift+E');
  check('Shift+E lowers the lift back to the surface (never below it)', (await L('__lloyd.st.modeling.lift')) === 0);
  const n1 = await parts();
  for (const w2 of [[-15, 5, -2], [-5, 5, -2], [-5, 5, -10], [-15, 5, -10]]) await click(w2);
  await click([-15, 5, -2]); await wait(100);
  check('clicking a row\'s first point closes it into a ring', (await L('__lloyd.st.modeling.loop')) === true && (await L('__lloyd.st.modelDraft.rows.length')) === 2);
  await page.keyboard.press('e'); await page.keyboard.press('e');
  for (const w2 of [[-15, 5, -2], [-5, 5, -2], [-5, 5, -10], [-15, 5, -10]]) await click(w2);
  await click([-15, 5, -2]); await wait(100);
  // right click takes back: first the empty row (back into the last), then a point
  await page.keyboard.press('Backspace'); await wait(50);
  check('Backspace on an empty row goes back into the row before', (await L('__lloyd.st.modelDraft.rows.length')) === 2);
  await page.keyboard.press('Enter'); await page.keyboard.press('Enter'); await wait(500);
  const rg = await last(), ri = await info(rg.id);
  check('closed rings with both caps make a closed solid', (await parts()) === n1 + 1 && rg.loop === true && rg.rows.length === 2 && ri.open === 0 && ri.vol > 50, JSON.stringify(ri));
  await L("__lloyd.st.modeling.loop = false; __lloyd.st.modeling.lift = 0");

  // Select tool: a model's points are picked and moved; E adds a point in its row; Delete removes it
  await select([]); const p0 = await L(`(() => { const p = __lloyd.doc().parts.find(q => q.id === ${w.id}); return p.rows[0][1].map((v, i) => v + p.p[i]); })()`);
  await L("__lloyd.setTool('select'); __lloyd.setView('top')"); await wait(200); await click(p0); await wait(200);
  const comps = await L('JSON.stringify(__lloyd.st.comps)').then(JSON.parse);
  check('clicking a model\'s point picks it', comps.length === 1 && comps[0].pid === w.id && comps[0].i === 1, JSON.stringify(comps));
  check('the panel names it by row', /Point 2 of row 1/.test(await L("document.getElementById('compInfo').textContent")));
  await L('__lloyd.ops.moveComps(__lloyd.st.comps, [0, 0, 5])'); await wait(200);
  const mv = await part(w.id), q1 = mv.rows[0][1].map((v, i) => v + mv.p[i]);
  check('moving the point moves just that point', Math.abs(q1[2] - p0[2] - 5) < 1e-3 && (await info(w.id)).open === 0, JSON.stringify([p0, q1]));
  await page.keyboard.press('e'); await wait(200);
  check('E adds a point after it in its row', (await part(w.id)).rows[0].length === 4 && (await L('__lloyd.st.comps[0].i')) === 2);
  await page.keyboard.press('Delete'); await wait(200);
  check('Delete removes the point', (await part(w.id)).rows[0].length === 3);

  await L("__lloyd.setTool('modeling')"); await wait(100);

  // Esc drops what is being drawn
  await click([10, 5, -12]); await click([20, 5, -12]); await page.keyboard.press('Escape'); await wait(100);
  check('Esc drops the model being drawn', (await L('__lloyd.st.modelDraft')) === null);

  // every surface type is watertight, cylinder-like lofts have the right volume
  const cyl = await add({ rows: [ring(10, 40, 12), ring(10, 50, 12), ring(10, 60, 12)], loop: true, caps: 'both' });
  const ci = await info(cyl);
  check('smooth rings make a cylinder of the right volume', ci.open === 0 && Math.abs(ci.vol - Math.PI * 100 * 20) / (Math.PI * 100 * 20) < 0.03, JSON.stringify(ci));
  const kinds = [
    ['a Bezier vase (bottom capped)', { surf: 'bezier', loop: true, caps: 'first', rows: [ring(8, 40, 8, 40), ring(13, 50, 8, 40), ring(5, 62, 8, 40), ring(7, 70, 8, 40)] }],
    ['a flat tube (no caps)', { surf: 'flat', loop: true, caps: 'none', rows: [ring(8, 40, 6, -40), ring(8, 60, 6, -40)] }],
    ['a smooth open sheet', { surf: 'catmull', rows: [[[-20, 70, 20], [0, 75, 20], [20, 70, 20]], [[-20, 72, 40], [0, 66, 40], [20, 72, 40]]] }],
    ['a smart surface through scattered points', { surf: 'smart', rows: [[[0, 80, 0], [20, 82, 0], [0, 81, 20], [20, 85, 20], [10, 88, 10], [5, 83, 15]]] }],
    ['a convex hull', { surf: 'hull', rows: [ring(10, 90, 6), [[0, 105, 0]]] }],
    ['a triangle fan', { surf: 'fan', rows: [[[0, 120, 0], ...ring(10, 110, 6)]] }],
    ['a triangle strip', { surf: 'strip', rows: [[[0, 130, 0], [0, 130, 10], [10, 130, 0], [10, 132, 10], [20, 130, 0], [20, 130, 10]]] }],
    ['one closed ring (a plate)', { surf: 'flat', loop: true, rows: [ring(10, 140, 5)] }]];
  for (const [name, spec] of kinds) { const id = await add(spec), s = await info(id); check(name + ' is watertight', s.open === 0 && s.vol > 0, JSON.stringify(s)); }

  // carving: a closed model as a hole cuts the plate
  const v1 = (await info(1)).vol;
  await add({ kind: 'hole', parent: 1, surf: 'flat', loop: true, caps: 'both', rows: [ring(4, 3, 4, 10, -12), ring(4, 7, 4, 10, -12)] }); await wait(300);
  check('a model in Carve mode cuts the part', v1 - (await info(1)).vol > 20 && (await info(1)).open === 0);

  // the part panel changes a model; a change that can't be made is refused and says why
  await L("__lloyd.setTool('select')"); await select([cyl]); await wait(200);
  check('a selected model shows its settings', await L("!document.getElementById('pModelF').hidden") && (await L("document.getElementById('pmdSurf').value")) === 'catmull');
  await page.selectOption('#pmdSurf', 'flat'); await wait(300);
  const flatVol = (await info(cyl)).vol;
  check('changing its surface rebuilds it (flat 12-sided prism)', (await part(cyl)).surf === 'flat' && Math.abs(flatVol - 6 * 100 * Math.sin(Math.PI / 6) * 20) < 5, flatVol);
  await page.selectOption('#pmdCaps', 'none'); await wait(300);
  check('opening the caps makes a tube with the set thickness', (await part(cyl)).caps === 'none' && (await info(cyl)).vol < flatVol * 0.5 && (await info(cyl)).open === 0);
  const plate = (await parts()) && await L("__lloyd.doc().parts.find(p => p.type === 'model' && p.rows.length === 1 && p.loop).id");
  await select([plate]); await wait(150); await page.click('#pmdLoop'); await wait(200);
  check('turning a single ring into an open row is refused', (await part(plate)).loop === true);

  // export, saving, undo
  check('a model with models exports', await L('!!__lloyd.makeBundle()'));
  const pj = JSON.parse(await L('__lloyd.projectJson()'));
  check('project files keep models', pj.doc.parts.filter(p => p.type === 'model').length >= 10);
  await page.keyboard.press('z'); await wait(150);
  check('undo works on models (the caps come back)', (await part(cyl)).caps === 'both' && (await info(cyl)).vol > flatVol * 0.95);
};
