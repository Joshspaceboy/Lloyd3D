// Hollow open on any sides: Top / Bottom / Left / Right / Front / Back ticks in the part panel and the Shape tool.
// Old 'top' / 'both' parts still open the same way; a box opens on its front; a cylinder opens in a slot at its side.
export default async ({ L, wait, addPart, select, check }) => {
  await L("(() => { const d = __lloyd.doc(); d.parts = []; d.nextId = 1; __lloyd.setTool('select'); __lloyd.redraw(); })()");
  const info = async id => { await wait(300); return L(`JSON.stringify(__lloyd.solidInfo(${id}))`).then(JSON.parse); };
  const get = id => L(`JSON.stringify(__lloyd.doc().parts.find(p => p.id === ${id}))`).then(JSON.parse);
  const tick = async (k, on) => { await L(`(() => { const e = document.getElementById('phop${k}'); e.checked = ${on}; e.dispatchEvent(new Event('change')); })()`); await wait(250); };
  const old = await addPart({ type: 'box', kind: 'solid', p: [0, 10, 0], s: [20, 20, 20], wall: 2, open: 'top', color: 0 });
  let r = await info(old);
  check("an old 'top' box still opens at the top (8000 − 16×16×18)", Math.abs(r.vol - 3392) < 20 && r.open === 0, JSON.stringify(r));
  await select([old]); await wait(150);
  check('the panel ticks Top for it', await L("document.getElementById('phop3').checked && !document.getElementById('phop5').checked"));
  await tick(3, false); await tick(5, true); let p = await get(old); r = await info(old);
  check('Front instead: open on its own z+ side, same volume, watertight', JSON.stringify(p.open) === '[5]' && Math.abs(r.vol - 3392) < 20 && r.open === 0, JSON.stringify([p.open, r]));
  await tick(3, true); p = await get(old); r = await info(old);
  check('Front and Top together: the two openings meet at the edge (8000 − 16×18×18)', JSON.stringify(p.open) === '[3,5]' && Math.abs(r.vol - (8000 - 16 * 18 * 18)) < 20 && r.open === 0, JSON.stringify([p.open, r]));
  await tick(5, false); p = await get(old);
  check("ticking back to Top alone stores the short 'top'", p.open === 'top', JSON.stringify(p.open));
  const cyl = await addPart({ type: 'cyl', kind: 'solid', p: [40, 10, 0], d: 20, h: 20, axis: 'y', wall: 2, color: 1 });
  const closed = (await info(cyl)).vol; await select([cyl]); await wait(150); await tick(3, false); await tick(1, true); p = await get(cyl); r = await info(cyl);
  check('a cylinder opened on its Right gets a slot there: less than closed, watertight', JSON.stringify(p.open) === '[1]' && r.vol < closed - 50 && r.open === 0, JSON.stringify([p.open, r.vol, closed, r.open]));
  // the Shape tool places with the ticked sides
  await L("__lloyd.setTool('shape'); __lloyd.st.shape = 'box'; __lloyd.st.hollow = { wall: 2, open: [3] }; __lloyd.redraw()"); await wait(150);
  check('the Shape tool shows the same ticks', await L("document.getElementById('hop3').checked && !document.getElementById('hop3').disabled"));
  await L("(() => { const e = document.getElementById('hop0'); e.checked = true; e.dispatchEvent(new Event('change')); })()");
  check('…and keeps the sides ticked', await L("JSON.stringify(__lloyd.st.hollow.open)") === '[0,3]');
  await L("__lloyd.st.hollow = { wall: 0, open: [3] }; __lloyd.setTool('select')");
};
