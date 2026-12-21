// Trim (part panel sliders): a ball trimmed 50% from the bottom is a dome on the plate; several sides at once; a part
// off the plate keeps the rest where it was; undo. Corners: Delete on a box's corner rounds the edge through it that
// runs the way you look (from the top, the upright edge; from the front, the one running away).
export default async ({ page, L, wait, addPart, select, check }) => {
  await L("(() => { const d = __lloyd.doc(); d.parts = []; d.nextId = 1; __lloyd.redraw(); })()");
  const info = async id => { await wait(300); return L(`JSON.stringify(__lloyd.solidInfo(${id}))`).then(JSON.parse); };
  const get = id => L(`JSON.stringify(__lloyd.doc().parts.find(p => p.id === ${id}))`).then(JSON.parse), box = id => L(`JSON.stringify(__lloyd.bbox(${id}))`).then(JSON.parse);
  const slide = async (k, v) => { await L(`(() => { const e = document.getElementById('tr${k}'); e.value = ${v}; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); })()`); await wait(250); };
  const ball = await addPart({ type: 'sphere', kind: 'solid', p: [0, 20, 0], s: [40, 40, 40], color: 0 }); const full = (await info(ball)).vol;
  await select([ball]); await wait(150);
  check('a part shows the Trim sliders', await L("!document.getElementById('pTrimF').hidden"));
  await slide(2, 50); let p = await get(ball), b = await box(ball), r = await info(ball);
  check('Bottom 50% makes a dome, still on the plate, watertight', p.trim[2] === 0.5 && Math.abs(b.min[1]) < 1e-3 && Math.abs(b.max[1] - 20) < 1e-3 && Math.abs(r.vol - full / 2) < full * 0.01 && r.open === 0, JSON.stringify([p, b, r, full]));
  check('…the slider reads 50%', (await L("document.getElementById('trV2').textContent")) === '50%');
  await slide(3, 25); b = await box(ball); r = await info(ball);
  check('several sides: Top 25% as well leaves a 10 mm band, on the plate', Math.abs(b.max[1] - b.min[1] - 10) < 1e-3 && Math.abs(b.min[1]) < 1e-3 && r.open === 0, JSON.stringify(b));
  await L('__lloyd.ops.undo()'); await wait(200); b = await box(ball);
  check('undo takes one step back (the dome again)', Math.abs(b.max[1] - 20) < 1e-3);
  const cube = await addPart({ type: 'box', kind: 'solid', p: [60, 30, 0], s: [20, 20, 20], color: 1 }); await select([cube]); await wait(150);
  await slide(0, 30); b = await box(cube); r = await info(cube);
  check('Left 30% on a part off the plate: the rest stays where it was', Math.abs(b.max[0] - 70) < 1e-3 && Math.abs(b.min[0] - 56) < 1e-3 && Math.abs(b.min[1] - 20) < 1e-3 && Math.abs(r.vol - 14 * 400) < 0.5, JSON.stringify([b, r.vol]));
  // corners
  const c2 = await addPart({ type: 'box', kind: 'solid', p: [0, 10, 60], s: [20, 20, 20], color: 2 }); await wait(200);
  const comps = cs => L(`(() => { __lloyd.st.selSet = new Set(); __lloyd.st.sel = null; __lloyd.st.comps = ${JSON.stringify(cs)}; __lloyd.redraw(); })()`);
  await L("__lloyd.setView('top'); __lloyd.st.rnd.r = 3"); await comps([{ pid: c2, k: 'v', i: 7 }]); await wait(100);
  check('a picked corner offers Round, Bevel and Sharp', await L("!document.getElementById('rndCF').hidden"));
  await page.keyboard.press('Delete'); await wait(250); p = await get(c2); r = await info(c2);
  check('from the top, Delete on a corner rounds its upright edge', JSON.stringify(p.rnd) === JSON.stringify([{ e: [5, 7], r: 3 }]) && Math.abs(r.vol - (8000 - 9 * (1 - Math.PI / 4) * 20)) < 0.6 && r.open === 0, JSON.stringify([p.rnd, r.vol]));
  await L("__lloyd.setView('front')"); await comps([{ pid: c2, k: 'v', i: 6 }]); await page.click('#rndCRound'); await wait(250); p = await get(c2);
  check('from the front, a corner rounds the edge running away from you', p.rnd.some(t => JSON.stringify(t.e) === '[2,6]'), JSON.stringify(p.rnd));
  await L("__lloyd.st.comps = []; __lloyd.st.rnd.r = 1; __lloyd.setTool('select')");
};
