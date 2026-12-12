// Line tool: drawing lines point by point on the model, closing loops, taking points back, carving grooves; the curve
// types and profiles; watertight solids even when a line crosses itself; editing a finished line's points with the
// Select tool (move, E for a new point, Delete, own thickness); scaling, export and saving
export default async ({ page, L, wait, click, part, parts, select, check }) => {
  const info = id => L(`JSON.stringify(__lloyd.solidInfo(${id}))`).then(JSON.parse);
  const last = () => L('JSON.stringify(__lloyd.doc().parts.at(-1))').then(JSON.parse);
  const bb = id => L(`__lloyd.bbox(${id})`);
  const add = spec => L(`(() => { __lloyd.ops.addPart(__lloyd.ops.lineSpec(${JSON.stringify({ kind: 'solid', color: 2, parent: null, ...spec })})); return __lloyd.doc().parts.at(-1).id; })()`);
  check('the Line tool is in hotbar slot 3', (await L('__lloyd.prefs.hotbar[2]')) === 'line');
  await L("__lloyd.setView('top'); __lloyd.setTool('line'); __lloyd.st.line.curve = 'straight'; __lloyd.redraw()"); await wait(300);
  check('its panel shows the line settings', await L("!document.getElementById('lineToolF').hidden && document.getElementById('lnCurve').options.length === 5"));

  // a straight line 30 mm long across the top of the base plate (part 1, top at y = 5), 2 mm thick, resting on it
  const n0 = await parts();
  await click([-15, 5, 5]); await click([15, 5, 5]); await page.keyboard.press('Enter'); await wait(400);
  const a = await last(), ab = await bb(a.id), ai = await info(a.id);
  check('two clicks and Enter make a line part', (await parts()) === n0 + 1 && a.type === 'line' && a.pts.length === 2 && a.kind === 'solid', JSON.stringify(a));
  check('it rests on the surface it was drawn on', Math.abs(ab.min[1] - 5) < 0.05 && Math.abs(ab.max[1] - 7) < 0.05, JSON.stringify(ab));
  // a 2 mm rod 30 mm long with round ends: π × 1² × 30 + a 2 mm ball ≈ 98 mm³ (a little less for its flat sides)
  check('it is a watertight solid of the right size', ai.open === 0 && ai.vol > 90 && ai.vol < 100, JSON.stringify(ai));

  // a smooth line through 4 points, closed by clicking the first point again
  await L("__lloyd.st.line.curve = 'catmull'"); const n1 = await parts();
  for (const w of [[-20, 5, -5], [0, 5, -10], [20, 5, -5], [0, 5, 10]]) await click(w);
  await click([-20, 5, -5]); await wait(400);
  const lp = await last();
  check('clicking the first point closes a loop and finishes it', (await parts()) === n1 + 1 && lp.loop === true && lp.pts.length === 4 && lp.curve === 'catmull', JSON.stringify(lp));
  check('the loop is watertight', (await info(lp.id)).open === 0);

  // right click takes the last point back; Esc drops the line
  await click([-20, 5, 12]); await click([-10, 5, 12]); await click([0, 5, 12]); await click([0, 5, 12], 'right');
  check('right click takes the last point back', (await L('__lloyd.st.lineDraft.pts.length')) === 2);
  await page.keyboard.press('Escape'); await wait(100);
  check('Esc drops the line being drawn', (await L('__lloyd.st.lineDraft')) === null && (await parts()) === n1 + 1);

  // E: lifts the points being placed off the surface (here off the plate), so lines can leave the surface; adds none
  await page.keyboard.press('e'); await page.keyboard.press('e'); const lift = await L('__lloyd.st.lift');
  await click([20, 5, 12]); await click([26, 5, 12]); await page.keyboard.press('Enter'); await wait(300);
  const up = await last();
  check('E lifts the points being placed off the surface and adds none', lift > 0 && up.pts.length === 2 && Math.abs((await bb(up.id)).min[1] - (5 + lift)) < 0.05, JSON.stringify([lift, await bb(up.id)]));
  await page.keyboard.press('Shift+E'); await page.keyboard.press('Shift+E');
  check('Shift+E lowers them back onto the surface', (await L('__lloyd.st.lift')) === 0);

  // carve mode: a groove cut into the plate
  const v1 = (await info(1)).vol; await L("__lloyd.st.hole = true; __lloyd.st.line.curve = 'straight'; __lloyd.redraw()");
  await click([-25, 5, 13.5]); await click([10, 5, 13.5]); await page.keyboard.press('Enter'); await wait(500);
  const gr = await last(), v2 = (await info(1)).vol;
  check('in Carve mode the line cuts a groove into the part', gr.kind === 'hole' && gr.parent === 1 && v1 - v2 > 25 && (await info(1)).open === 0, `${gr.kind} ${gr.parent} ${(v1 - v2).toFixed(1)}`);
  await L("__lloyd.st.hole = false; __lloyd.redraw()");

  // a line that crosses itself (a knot-like loop over the same spot) is still one watertight solid
  const k = await add({ pts: [[0, 30, 0], [20, 30, 0], [10, 30, 10], [10, 30, -10], [0, 32, 5]], curve: 'catmull', th: 3, prof: 'round' });
  check('a line crossing itself is one watertight solid', (await info(k)).open === 0 && (await info(k)).vol > 0, JSON.stringify(await info(k)));
  // a hanging line sags below its ends
  const h = await add({ pts: [[-30, 40, 30], [30, 40, 30]], curve: 'catenary', sag: 1.2, th: 2 });
  check('a hanging line sags below its ends', (await bb(h)).min[1] < 40 - 15, JSON.stringify(await bb(h)));
  // every profile and curve type is watertight
  for (const prof of ['square', 'flat', 'tri']) for (const curve of ['straight', 'bezier', 'arc']) {
    const id = await add({ pts: [[-10, 60, 0], [0, 60, 8], [10, 60, 0], [10, 66, -6]], curve, prof, th: 3, ft: 1 });
    const s = await info(id); if (s.open !== 0 || !(s.vol > 0)) check(`a ${prof} ${curve} line is watertight`, false, JSON.stringify(s));
    await L(`__lloyd.ops.deleteParts([${id}])`);
  }
  check('square, flat and triangle lines are watertight with every curve type', true);

  // the panel edits a selected line
  await L("__lloyd.setTool('select')"); await select([a.id]); await wait(200);
  check('a selected line shows its settings in the part panel', await L("!document.getElementById('pLineF').hidden") && (await L("document.getElementById('plnCurve').value")) === 'straight');
  await page.fill('#plnTh', '4'); await page.press('#plnTh', 'Enter'); await wait(300);
  check('changing its thickness rebuilds it', (await part(a.id)).th === 4 && Math.abs((await bb(a.id)).max[1] - (await bb(a.id)).min[1] - 4) < 0.05);

  // Select tool: a line's points are picked like corners and moved with the arrows or the coordinate box
  const pa = await L(`__lloyd.ops && (() => { const p = __lloyd.doc().parts.find(q => q.id === ${a.id}); return p.pts[0].map((v, i) => v + p.p[i]); })()`);
  await select([]); await click(pa); await wait(200);
  const comps = await L('JSON.stringify(__lloyd.st.comps)').then(JSON.parse);
  check('clicking a line\'s point picks that point', comps.length === 1 && comps[0].k === 'v' && comps[0].pid === a.id, JSON.stringify(comps));
  await L(`__lloyd.ops.moveComps(__lloyd.st.comps, [0, 0, 6])`); await wait(200);
  const moved = await part(a.id), w0 = moved.pts[0].map((v, i) => v + moved.p[i]);
  check('moving the point moves only that end of the line', Math.abs(w0[2] - pa[2] - 6) < 1e-3 && Math.abs(w0[0] - pa[0]) < 1e-3, JSON.stringify([pa, w0]));
  const yBefore = (await part(a.id)).pts[0][1] + (await part(a.id)).p[1];
  await page.keyboard.press('e'); await wait(200);
  check('E on a picked point lifts it a grid step and adds none', (await part(a.id)).pts.length === 2 && (await part(a.id)).pts[0][1] + (await part(a.id)).p[1] > yBefore);
  await page.keyboard.press('Shift+E'); await wait(200);
  await page.keyboard.press('Insert'); await wait(200);
  check('Insert on a point adds a new point after it', (await part(a.id)).pts.length === 3 && (await L('__lloyd.st.comps[0].i')) === 1);
  await page.fill('#ptTh', '6'); await page.press('#ptTh', 'Enter'); await wait(250);
  check('a point gets its own thickness', Array.isArray((await part(a.id)).pth) && (await part(a.id)).pth[1] === 6 && (await info(a.id)).open === 0, JSON.stringify(await part(a.id)));
  await page.keyboard.press('Delete'); await wait(200);
  check('Delete removes the point', (await part(a.id)).pts.length === 2);

  // scaling grows the line and its thickness; export and saving carry lines
  await L(`__lloyd.ops.scaleParts([${a.id}], 2)`); await wait(200);
  check('scaling a line doubles its thickness too', (await part(a.id)).th === 8);
  check('a model with lines exports', await L('!!__lloyd.makeBundle()'));
  const pj = JSON.parse(await L('__lloyd.projectJson()'));
  check('project files keep lines', pj.doc.parts.filter(p => p.type === 'line').length >= 5);
  await page.keyboard.press('z'); await wait(150);
  check('undo works on lines', (await part(a.id)).th === 4);
};
