// The Smooth tool (slot 5, with Push / pull, Mold and Chisel): drag over a part to round off rough and sharp edges
// where the brush passes; strength sets how much; the bed face stays flat; where a stroke crosses from one part onto
// another (a Mold stroke on its part) the seam is rounded too; right click takes the last stroke off.
export default async ({ page, L, wait, at, check }) => {
  const parts = () => L('JSON.stringify(__lloyd.doc().parts)').then(JSON.parse);
  const reset = async list => { await L(`(() => { const d = __lloyd.doc(); d.parts = ${JSON.stringify(list)}; d.nextId = ${list.length + 1}; __lloyd.redraw(); })()`); await wait(300); };
  const settle = () => L("(async () => { for (let i = 0; i < 200 && __lloyd.texBusy(); i++) await new Promise(r => setTimeout(r, 100)); })()").then(() => wait(300));
  // the furthest the top front edge reaches toward its corner (max y + z over points near x = 0), and the back one's
  const corners = id => L(`(() => { const P = __lloyd.geomCache(${id}).geo.attributes.position.array; let f = -1e9, b = -1e9, lo = 1e9; for (let k = 0; k < P.length; k += 3) { lo = Math.min(lo, P[k + 1]); if (Math.abs(P[k]) > 3) continue; f = Math.max(f, P[k + 1] + P[k + 2]); b = Math.max(b, P[k + 1] - P[k + 2]); } return JSON.stringify([f, b, lo]); })()`).then(JSON.parse);
  const drag = async (a, b, n = 12) => { await at(a); await page.mouse.down(); for (let k = 1; k <= n; k++) await at(a.map((v, i) => v + (b[i] - v) * k / n)); await page.mouse.up(); await wait(200); await settle(); };
  const box = { id: 1, type: 'box', kind: 'solid', color: 0, parent: null, p: [0, 5, 0], s: [24, 10, 20] };
  await reset([box]); await L("__lloyd.setView('top'); __lloyd.setTool('smooth'); __lloyd.st.smooth = { r: 3, str: 1 }; __lloyd.redraw()"); await wait(300);
  check('Smooth shares slot 5 with Push / pull, Mold and Chisel, with its size and strength', await L("!document.getElementById('smoothToolF').hidden && document.getElementById('smSize').value === '6'"));
  await at([0, 10, 8]); await wait(150);
  check('it aims a ring and says what it does', /Smooth Ø6 mm, strength 100%/.test(await L('__lloyd.toolReadout()')), await L('__lloyd.toolReadout()'));
  await drag([-8, 10, 8.5], [8, 10, 8.5]);
  let ps = await parts(), c1 = await corners(1), i1 = await L('JSON.stringify(__lloyd.solidInfo(1))').then(JSON.parse);
  check('a stroke along the top front edge is a Smooth layer on the part', ps[0].tex && ps[0].tex.length === 1 && ps[0].tex[0].t === 'smooth' && ps[0].tex[0].pts.length >= 3, JSON.stringify(ps[0].tex));
  check('…which rounds that edge over and leaves the back edge sharp', c1[0] < 19.3 && Math.abs(c1[1] - 20) < 1e-3, JSON.stringify(c1));
  check('the part stays one watertight piece, flat on the bed, losing only a sliver', i1.open === 0 && i1.shells === 1 && Math.abs(c1[2]) < 1e-6 && i1.vol > 24 * 10 * 20 * 0.97, JSON.stringify(i1));
  await L('__lloyd.ops.undo()'); await settle(); await L("__lloyd.st.smooth.str = 0.25"); await drag([-8, 10, 8.5], [8, 10, 8.5]);
  const cw = await corners(1);
  check('less strength rounds less', cw[0] < 19.95 && cw[0] > c1[0] + 0.1, JSON.stringify([cw, c1]));
  await at([0, 10, 5]); await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' }); await wait(300); await settle();
  check('right click takes the last Smooth stroke off the part', !(await parts())[0].tex && (await L('__lloyd.solidInfo(1).vol')) > 4799.9);
  // a Chisel groove's sharp edges round over too
  await reset([box]); await L(`__lloyd.ops.addPart(__lloyd.ops.lineSpec({ kind: 'hole', color: 0, parent: 1, curve: 'straight', th: 3, prof: 'square', pts: [[-14, 10, 0], [14, 10, 0]] }))`); await wait(300);
  const lip = () => L(`(() => { const P = __lloyd.geomCache(1).geo.attributes.position.array; let m = 1e9; for (let k = 0; k < P.length; k += 3) if (Math.abs(P[k]) < 3 && P[k + 1] > 9.97) m = Math.min(m, Math.abs(P[k + 2])); return m; })()`);
  const lip0 = await lip(); await L("__lloyd.st.smooth = { r: 3, str: 1 }"); await drag([-8, 10, 0], [8, 10, 0]);
  const lip1 = await lip();
  check('smoothing along a Chisel groove rounds its edges back from the groove', lip0 >= 1.5 && lip1 > 1.9 && lip1 < 100 && (await L('__lloyd.solidInfo(1).open')) === 0, JSON.stringify([lip0, lip1]));
  // a Mold stroke on the box: smoothing across it rounds its seam
  await reset([box]); await L(`__lloyd.ops.addPart(__lloyd.ops.lineSpec({ kind: 'solid', color: 2, parent: null, curve: 'straight', th: 3, prof: 'round', pts: [[-8, 11, 0], [8, 11, 0]] }))`); await wait(300);
  await L("__lloyd.st.smooth = { r: 2.5, str: 0.6 }"); await drag([0, 10, 6], [0, 10, -6], 10);
  ps = await parts();
  check('a stroke across a Mold stroke smooths both and rounds the seam (the smaller part gets a 2.5 mm blend)', ps[0].tex && ps[1].tex && ps[1].blend === 2.5 && !ps[0].blend, JSON.stringify(ps.map(p => [p.id, !!p.tex, p.blend])));
  check('both stay watertight', (await L('__lloyd.solidInfo(1).open')) === 0 && (await L('__lloyd.solidInfo(2).open')) === 0);
  await L('__lloyd.ops.undo()'); await wait(200);
  check('one undo takes the whole stroke back, seam and all', (p => !p[0].tex && !p[1].tex && !p[1].blend)(await parts()));
  await L("__lloyd.setTool('select')");
};
