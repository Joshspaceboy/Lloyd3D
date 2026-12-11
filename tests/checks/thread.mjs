// Thread option on lines: 2 to 6 cords twisted round the line's path, overlapping so the rope is one watertight
// piece, through knots and loops too; set in the Line tool's panel and a selected line's
export default async ({ page, L, wait, click, part, select, check }) => {
  const info = id => L(`JSON.stringify(__lloyd.solidInfo(${id}))`).then(JSON.parse);
  const last = () => L('JSON.stringify(__lloyd.doc().parts.at(-1))').then(JSON.parse);
  const add = spec => L(`(() => { __lloyd.ops.addPart(__lloyd.ops.lineSpec(${JSON.stringify({ kind: 'solid', color: 2, parent: null, curve: 'catmull', prof: 'round', ...spec })})); return __lloyd.doc().parts.at(-1).id; })()`);
  await L("__lloyd.setView('top'); __lloyd.setTool('line'); __lloyd.st.line.curve = 'straight'; __lloyd.st.line.th = 4; __lloyd.st.snapParts = false; __lloyd.redraw()"); await wait(200);
  check('the Line panel has a Thread option, off to start', await L("!document.getElementById('lnThr').checked && document.getElementById('lnThrF').hidden"));
  await page.check('#lnThr'); await wait(150);
  const t0 = await L('JSON.stringify(__lloyd.st.line.thread)').then(JSON.parse);
  check('ticking Thread sets 3 cords, Ø 2.2 for a 4 mm rope, 1 twist a cm', t0 && t0.n === 3 && t0.cd === 2.2 && t0.tw === 1 && await L("!document.getElementById('lnThrF').hidden"), JSON.stringify(t0));
  // a 40 mm rope across the plate
  await click([-20, 5, 8]); await click([20, 5, 8]); await page.keyboard.press('Enter'); await wait(800);
  const r = await last(), ri = await info(r.id), rod = Math.PI * 4 * 40;
  check('drawing with Thread on makes a rope', r.type === 'line' && r.thread && r.thread.n === 3, JSON.stringify(r).slice(0, 200));
  check('the rope is one watertight piece', ri.open === 0 && ri.shells === 1, JSON.stringify(ri));
  check('it has grooves between its cords (less than a plain 4 mm rod)', ri.vol < rod * 0.95 && ri.vol > rod * 0.45, `${ri.vol} vs rod ${rod.toFixed(0)}`);
  // the part panel: 5 cords, 2 twists a cm
  await L("__lloyd.setTool('select')"); await select([r.id]); await wait(200);
  check('a selected rope shows its thread settings', await L("document.getElementById('plnThr').checked && document.getElementById('plnThrN').value === '3'"));
  await page.fill('#plnThrN', '5'); await page.press('#plnThrN', 'Enter'); await wait(800);
  await page.fill('#plnThrTw', '2'); await page.press('#plnThrTw', 'Enter'); await wait(800);
  const r5 = await part(r.id), r5i = await info(r.id);
  check('the panel changes the cords and twists, still one watertight piece', r5.thread.n === 5 && r5.thread.tw === 2 && r5i.open === 0 && r5i.shells === 1, JSON.stringify([r5.thread, r5i]));
  // very thin cords: a core joins them
  const thin = await add({ pts: [[-20, 20, 30], [20, 20, 30]], curve: 'straight', th: 4, thread: { n: 6, cd: 0.8, tw: 1 } }); await wait(600);
  check('cords too thin to touch are held together by a core (one piece)', (await info(thin)).shells === 1 && (await info(thin)).open === 0, JSON.stringify(await info(thin)));
  // a knot: the line passes through itself; and a closed loop
  const knot = await add({ pts: [[0, 40, 0], [20, 40, 0], [10, 40, 12], [10, 40, -8], [0, 43, 6], [-10, 40, 6]], th: 3, thread: { n: 3, cd: 1.7, tw: 1 } }); await wait(800);
  check('a rope drawn through itself (a knot) is one watertight piece', (await info(knot)).open === 0 && (await info(knot)).shells === 1, JSON.stringify(await info(knot)));
  const loop = await add({ pts: [[30, 40, 0], [50, 40, 0], [50, 40, 20], [30, 40, 20]], loop: true, th: 3, thread: { n: 2, cd: 1.8, tw: 1.3 } }); await wait(800);
  check('a closed rope loop is one watertight piece', (await info(loop)).open === 0 && (await info(loop)).shells === 1, JSON.stringify(await info(loop)));
  // unticking makes it a plain line again
  await select([r.id]); await wait(150); await page.uncheck('#plnThr'); await wait(500);
  check('unticking Thread makes it a plain line again', !(await part(r.id)).thread && Math.abs((await info(r.id)).vol - rod) / rod < 0.12, JSON.stringify(await info(r.id)));
  check('undo brings the rope back', await (async () => { await page.keyboard.press('z'); await wait(500); return !!(await part(r.id)).thread; })());
};
