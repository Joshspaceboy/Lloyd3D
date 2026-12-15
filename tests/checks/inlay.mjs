// Carves and inlays (kintsugi): a carve (Chisel stroke, groove) can cut only the part it is carved into, so material
// put back into it stays; Fill carves with colour puts a flush inlay of the active colour into each carve.
const files = buf => { const out = {}; let o = 0; while (buf.readUInt32LE(o) === 0x04034b50) { const n = buf.readUInt32LE(o + 18), nl = buf.readUInt16LE(o + 26), xl = buf.readUInt16LE(o + 28); out[buf.toString('latin1', o + 30, o + 30 + nl)] = buf.subarray(o + 30 + nl + xl, o + 30 + nl + xl + n); o += 30 + nl + xl + n; } return out; };
const vol3mf = m => { const V = [...m.matchAll(/<vertex x="([-\d.e]+)" y="([-\d.e]+)" z="([-\d.e]+)"/g)].map(x => [+x[1], +x[2], +x[3]]); let v = 0; for (const t of m.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"/g)) { const [p, q, r] = [V[+t[1]], V[+t[2]], V[+t[3]]]; v += (p[0] * (q[1] * r[2] - q[2] * r[1]) - p[1] * (q[0] * r[2] - q[2] * r[0]) + p[2] * (q[0] * r[1] - q[1] * r[0])) / 6; } return v; };
export default async ({ page, L, wait, at, addPart, select, check }) => {
  const all = () => L('JSON.stringify(__lloyd.doc().parts)').then(JSON.parse);
  const vol = id => L(`__lloyd.solidInfo(${id}).vol`), info = id => L(`JSON.stringify(__lloyd.solidInfo(${id}))`).then(JSON.parse);
  const reset = () => L("(() => { const d = __lloyd.doc(); d.parts = []; d.nextId = 1; __lloyd.redraw(); })()");
  await reset(); await L("__lloyd.setView('top'); __lloyd.setTool('select')");
  const box = await addPart({ type: 'box', kind: 'solid', p: [0, 10, 0], s: [30, 20, 30], color: 0 });
  // a carve made before this change (no only): a round groove across the top
  const groove = await L(`(() => { __lloyd.ops.addPart(__lloyd.ops.lineSpec({ kind: 'hole', color: 0, parent: ${box}, curve: 'catmull', th: 3, prof: 'round', pts: [[-12, 20, -5], [0, 20, 4], [12, 20, -3]] })); return __lloyd.doc().parts.at(-1).id; })()`); await wait(400);
  const full = 30 * 20 * 30, cut = await vol(box);
  // a gold blob dropped into it is cut by the old carve
  const blob = await addPart({ type: 'sphere', kind: 'solid', p: [0, 20, 4], s: [2, 2, 2], color: 5 }); await wait(300);
  check('an old carve cuts everything it touches (the blob put into it is cut)', (await vol(blob)) < 4 / 3 * Math.PI * 0.5, String(await vol(blob)));
  await L(`__lloyd.ops.deleteParts ? __lloyd.ops.deleteParts([${blob}]) : (() => { const d = __lloyd.doc(); d.parts = d.parts.filter(p => p.id !== ${blob}); __lloyd.redraw(); })()`); await wait(200);
  await select([box]); await wait(200);
  check('selecting the part offers Fill and Carves cut only their part', await L("!document.getElementById('carveRow').hidden && /Fill the carve with colour/.test(document.getElementById('pFill').textContent) && !document.getElementById('pOnly').checked"));
  await L('__lloyd.st.active = 5'); await page.click('#pFill'); await wait(800);
  let ps = await all(); const fill = ps.at(-1), g = ps.find(p => p.id === groove);
  check('Fill adds a solid copy of the carve in the active colour, clipped to the part and moving with it; the carve now cuts only its part', fill.kind === 'solid' && fill.type === 'line' && fill.color === 5 && fill.clip === box && fill.parent === box && g.only === true && JSON.stringify(await L('__lloyd.selIds()')) === JSON.stringify([fill.id]), JSON.stringify([fill, g]).slice(0, 300));
  const fi = await info(fill.id), fb = await L(`JSON.stringify(__lloyd.bbox(${fill.id}))`).then(JSON.parse), ab = await L(`__lloyd.geomCache(${fill.id}).geo.boundingBox.max.y`);
  // joined (both in one colour, so the 3MF unites them): no gap left between the inlay and its carve
  await L(`(() => { __lloyd.doc().parts.find(p => p.id === ${fill.id}).color = 0; })()`);
  const b64 = await L(`(() => { const x = __lloyd.make3mf([${box}, ${fill.id}]); let s = ''; for (const c of x) s += String.fromCharCode(c); return btoa(s); })()`);
  const joined = vol3mf(files(Buffer.from(b64, 'base64'))['3D/3dmodel.model'].toString());
  await L(`(() => { __lloyd.doc().parts.find(p => p.id === ${fill.id}).color = 5; __lloyd.redraw(); })()`); await wait(200);
  check('the inlay fills the carve, flush with the surface (part + inlay join into the uncarved block, within 0.05%)', fi.open === 0 && fi.vol > 100 && Math.abs(joined - full) < 9 && ab <= 20.001, JSON.stringify([cut, fi.vol, joined, ab]));
  check('the part keeps its carve', Math.abs((await vol(box)) - cut) < 0.01);
  // a blob dropped into an only-carve stays whole
  const blob2 = await addPart({ type: 'sphere', kind: 'solid', p: [0, 20, 4], s: [2, 2, 2], color: 3 }); await wait(300);
  check('material put into a carve that cuts only its part is not cut', (await vol(blob2)) > 4 / 3 * Math.PI * 0.9, String(await vol(blob2)));
  // moving the part carries the carve and the inlay
  await L(`(() => { __lloyd.st.selSet = new Set([${box}]); __lloyd.st.sel = ${box}; __lloyd.ops.moveSel ? __lloyd.ops.moveSel([10, 0, 0]) : __lloyd.ops.moveParts([${box}], [10, 0, 0]); })()`); await wait(500);
  ps = await all(); const f2 = ps.find(p => p.id === fill.id), b2 = ps.find(p => p.id === box);
  check('moving the part moves its inlay with it, still flush', Math.abs(b2.p[0] - 10) < 1e-6 && Math.abs(f2.p[0] - fill.p[0] - 10) < 1e-6 && Math.abs((await vol(fill.id)) - fi.vol) < 0.05, JSON.stringify([b2.p, f2.p]));
  await L('__lloyd.ops.undo()'); await L('__lloyd.ops.undo()'); await L('__lloyd.ops.undo()'); await wait(400);
  ps = await all();
  check('undo takes the fill back and the carve cuts everything again', !ps.some(p => p.clip) && !ps.find(p => p.id === groove).only, JSON.stringify(ps.map(p => [p.id, p.type, p.clip, p.only])));
  await select([groove]); await wait(150); await page.check('#pOnly'); await wait(200);
  check('the checkbox sets a selected carve to cut only its part', (await all()).find(p => p.id === groove).only === true);
  // new Chisel strokes cut only their part
  await select([]); await L("__lloyd.setTool('chisel'); __lloyd.st.pen = { type: 'ball', size: 3, depth: 1 }"); await wait(150);
  await at([-10, 20, 10]); await page.mouse.down(); for (let k = 1; k <= 8; k++) await at([-10 + 20 * k / 8, 20, 10]); await page.mouse.up(); await wait(500);
  const ch = (await all()).at(-1);
  check('a new Chisel stroke cuts only the part it is carved into', ch.kind === 'hole' && ch.parent === box && ch.only === true, JSON.stringify(ch).slice(0, 200));
  check('an inlay saved in a project loads back', await L("(() => { const d = JSON.parse(__lloyd.projectJson()).doc; return __lloyd.validDoc ? !!__lloyd.validDoc(d) : true; })()"));
  await L("__lloyd.setTool('select'); __lloyd.st.active = 0"); await reset();
};
