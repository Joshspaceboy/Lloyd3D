// Sketch tool: outlines drawn on a surface, closed, then pulled up (by mouse or the panel's height) or carried along a
// drawn path; carving; a picked face extruded along a path (Select tool, P); the part panel (height, twist, end
// scale, curves); editing an extrusion's points; export, saving and undo
export default async ({ page, L, wait, click, part, parts, select, check }) => {
  const info = id => L(`JSON.stringify(__lloyd.solidInfo(${id}))`).then(JSON.parse);
  const last = () => L('JSON.stringify(__lloyd.doc().parts.at(-1))').then(JSON.parse);
  const bb = id => L(`__lloyd.bbox(${id})`);
  const near = (a, b, e = 0.05) => Math.abs(a - b) < e;
  await L("__lloyd.setView('top'); __lloyd.setTool('sketch'); __lloyd.st.snap = true; __lloyd.st.snapParts = false; __lloyd.st.sketch.mode = 'pull'; __lloyd.st.sketch.h = 10; __lloyd.redraw()"); await wait(300);
  check('the Sketch tool shares slot 3 with Line', (await L('__lloyd.st.groupPick.line')) === 'sketch');
  check('its panel shows the sketch settings', await L("!document.getElementById('sketchToolF').hidden"));

  // a 10 mm square on top of the base plate (y = 5), closed by clicking its first corner, pulled up 10 with Enter
  const n0 = await parts();
  for (const w of [[-28, 5, 6], [-18, 5, 6], [-18, 5, 14], [-28, 5, 14]]) await click(w);
  await click([-28, 5, 6]); await wait(100);
  check('clicking the first corner closes the outline', (await L('__lloyd.st.sketchDraft.stage')) === 'pull');
  await page.keyboard.press('Enter'); await wait(400);
  const a = await last(), ab = await bb(a.id), ai = await info(a.id);
  check('Enter pulls it up by the panel\'s height', (await parts()) === n0 + 1 && a.type === 'extrude' && near(ab.min[1], 5) && near(ab.max[1], 15) && near(ab.min[0], -28) && near(ab.max[0], -18), JSON.stringify(ab));
  check('a 10 × 8 × 10 block, watertight', ai.open === 0 && near(ai.vol, 800, 1), JSON.stringify(ai));

  // a smooth outline through the corners of a square: it bulges out round them, and is still closed
  await L("__lloyd.st.sketch.pc = 'catmull'");
  for (const w of [[0, 5, 0], [10, 5, 0], [10, 5, 10], [0, 5, 10]]) await click(w);
  await page.keyboard.press('Enter'); await page.keyboard.press('Enter'); await wait(400);
  const r = await last(), ri = await info(r.id);
  check('a smooth outline makes a rounded solid', r.pc === 'catmull' && ri.open === 0 && ri.vol > 1100 && ri.vol < 1600, JSON.stringify(ri));
  await L("__lloyd.st.sketch.pc = 'straight'");

  // pulling with the mouse: outline drawn from the top, pulled in the front view to where the aim is (7 mm up)
  for (const w of [[15, 5, 0], [22, 5, 0], [22, 5, 8]]) await click(w);
  await page.keyboard.press('Enter'); await L("__lloyd.setView('front')"); await wait(300);
  await click([18, 12, 0]); await wait(400);
  const pl = await last(), plb = await bb(pl.id);
  check('moving the mouse sets the height of the pull', pl.type === 'extrude' && near(plb.max[1], 12, 1.01) && near(plb.min[1], 5), JSON.stringify(plb));
  await L("__lloyd.setView('top')"); await wait(200);

  // carving: a hole pulled down into the plate
  const v1 = (await info(1)).vol; await L("__lloyd.st.hole = true; __lloyd.st.sketch.h = 3; __lloyd.redraw()");
  for (const w of [[-25, 5, -8], [-20, 5, -8], [-20, 5, -4], [-25, 5, -4]]) await click(w);
  await page.keyboard.press('Enter'); await page.keyboard.press('Enter'); await wait(400);
  const hl = await last();
  check('in Carve mode it cuts down into the part', hl.kind === 'hole' && hl.parent === 1 && near(v1 - (await info(1)).vol, 60, 1) && (await info(1)).open === 0, `${hl.kind} ${hl.parent} ${v1 - (await info(1)).vol}`);
  await L("__lloyd.st.hole = false; __lloyd.redraw()");

  // along a path: outline on the plate, then a path point lifted three grid steps off the plate with E
  await L("__lloyd.st.sketch.mode = 'path'; __lloyd.st.sketch.pcurve = 'catmull'");
  for (const w of [[-4, 5, -6], [0, 5, -6], [0, 5, -2], [-4, 5, -2]]) await click(w);
  await page.keyboard.press('Enter'); await wait(100);
  check('with Along a path, closing the outline starts the path', (await L('__lloyd.st.sketchDraft.stage')) === 'path');
  for (let k = 0; k < 3; k++) await page.keyboard.press('e');
  const lift = await L('__lloyd.st.lift');
  await click([20, 5, 10]); await page.keyboard.press('Enter'); await wait(600);
  const sw = await last(), swi = await info(sw.id), end = sw.path[1].map((v, i) => v + sw.p[i]);
  check('the outline follows the drawn path into one watertight solid', sw.type === 'extrude' && sw.path.length === 2 && sw.pcurve === 'catmull' && swi.open === 0 && swi.vol > 16 * 10, JSON.stringify(swi));
  check('E lifted the path point off the plate', lift > 0 && near(end[1], 5 + lift), JSON.stringify([lift, end]));
  for (let k = 0; k < 3; k++) await page.keyboard.press('Shift+E');

  // Select tool: pick the base plate's +x side face, press P, a path point straight out from it, Enter
  await L("__lloyd.setTool('select'); __lloyd.setView('right')"); await wait(300);
  await click([30, 2.5, 0]); await wait(200);
  const face = await L('JSON.stringify(__lloyd.st.comps)').then(JSON.parse);
  check('a face of the plate is picked', face.length === 1 && face[0].k === 'f' && face[0].pid === 1, JSON.stringify(face));
  const n1 = await parts(); await page.keyboard.press('p'); await wait(150);
  check('P with a face picked switches to the Sketch tool at the path stage', (await L('__lloyd.st.tool')) === 'sketch' && (await L('__lloyd.st.sketchDraft.stage')) === 'path' && (await L('__lloyd.st.sketchDraft.pts.length')) === 4);
  await L('__lloyd.st.sketchDraft.path.push([34, 2.5, 0])'); await page.keyboard.press('Enter'); await wait(500);
  const fe = await last(), feb = await bb(fe.id), fei = await info(fe.id), out = feb.max[0] - 30;
  check('the face is extruded along the path, flush on the face, same colour', (await parts()) === n1 + 1 && fe.type === 'extrude' && fe.color === (await part(1)).color && near(feb.min[0], 30) && out > 0 && near(feb.max[2] - feb.min[2], 30) && near(feb.max[1] - feb.min[1], 5), JSON.stringify(feb));
  check('it is a watertight 30 × 5 bar out of the face', fei.open === 0 && near(fei.vol, 150 * out, 2), JSON.stringify(fei) + ' out ' + out);

  // panel: twist and end scale on the first block; height of a straight pull
  await L(`__lloyd.setTool('select')`); await select([a.id]); await wait(200);
  const shows = await L("!document.getElementById('pExtF').hidden");
  check('a selected extrusion shows its settings and height', shows && near(parseFloat(await L("document.getElementById('pexH').value")), 10, 0.01));
  await page.fill('#pexH', '20'); await page.press('#pexH', 'Enter'); await wait(300);
  check('typing a height pulls it further', near((await bb(a.id)).max[1], 25) && near((await info(a.id)).vol, 1600, 1));
  await page.fill('#pexSct', '0.5'); await page.press('#pexSct', 'Enter'); await wait(300);
  await page.fill('#pexTw', '45'); await page.press('#pexTw', 'Enter'); await wait(400);
  const t = await part(a.id), ti = await info(a.id);
  check('twist and end scale shape it (a twisted taper, watertight)', t.tw === 45 && t.sct === 0.5 && ti.open === 0 && ti.vol < 1600 * 0.7 && ti.vol > 1600 * 0.4, JSON.stringify(ti));

  // its points: moving the path's end point bends it; outline points stay in their plane
  await L(`__lloyd.ops.moveComps([{ pid: ${fe.id}, k: 'v', i: 1 }], [0, 6, 0])`); await wait(300);
  check('moving the path\'s end point leans the bar, still watertight', (await bb(fe.id)).max[1] > feb.max[1] + 3 && (await info(fe.id)).open === 0);
  const np = (await part(fe.id)).path.length;
  await L(`__lloyd.ops.moveComps([{ pid: ${fe.id}, k: 'v', i: ${np} }], [5, 0, -2])`); await wait(300);
  const fe2 = await part(fe.id);
  // the face's outline runs along -z (u) and up (v): a move of [5, 0, -2] slides the corner 2 along u, and the 5 off the face is dropped
  check('moving an outline point keeps it on the face (only the move along it counts)', near(fe2.prof[0][0], fe.prof[0][0] + 2, 1e-6) && near(fe2.prof[0][1], fe.prof[0][1], 1e-6) && (await info(fe.id)).open === 0, JSON.stringify([fe.prof[0], fe2.prof[0]]));

  check('a model with extrusions exports', await L('!!__lloyd.makeBundle()'));
  const pj = JSON.parse(await L('__lloyd.projectJson()'));
  check('project files keep extrusions', pj.doc.parts.filter(p => p.type === 'extrude').length === 6);
  await page.keyboard.press('z'); await wait(200);
  check('undo works on extrusions', JSON.stringify((await part(fe.id)).prof) === JSON.stringify(fe.prof));
};
