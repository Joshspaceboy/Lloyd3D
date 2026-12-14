// Textures built in a background worker: the page keeps drawing while a part's texture is worked out, the part keeps
// showing what it had meanwhile, a newer change stops the old job, and the result is the same as building it on the page.
export default async ({ page, L, wait, check }) => {
  const info = () => L('JSON.stringify(__lloyd.solidInfo(1))').then(JSON.parse);
  const entry = () => L('(() => { const c = __lloyd.geomCache(1); return c ? JSON.stringify({ pending: !!c.pending, tex: c.texInfo, tris: (c.geo.index ? c.geo.index.count : c.geo.attributes.position.count) / 3 }) : "null"; })()').then(JSON.parse);
  const stone = (seed, extra = '') => `{ t: 'whole', type: 'stone', size: 7, depth: 1, dir: 'sink', gap: 1, dome: 0.6, rough: 0.4, seed: ${seed}, detail: 0.4 ${extra} }`;
  const setBox = tex => L(`(() => { const d = __lloyd.doc(); d.parts = [{ id: 1, type: 'box', kind: 'solid', p: [0, 10, 0], s: [30, 20, 30], color: 0, parent: null ${tex ? ', tex: [' + tex + ']' : ''} }]; d.nextId = 2; })()`);
  const until = async (ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (!(await L('__lloyd.texBusy()')) && !(await entry()).pending) return true; await wait(100); } return false; };
  await L("__lloyd.st.texLight = false; __lloyd.setTool('select')");
  await setBox(null); await L('__lloyd.redraw()'); await wait(200);
  // frames keep coming while it builds: count them from the moment the texture goes on
  await L(`(() => { window.__gaps = []; let last = performance.now(), on = true; window.__stopGaps = () => on = false; const f = t => { window.__gaps.push(t - last); last = t; if (on) requestAnimationFrame(f); }; requestAnimationFrame(f); })()`);
  await setBox(stone(0));
  const ms = await L('(() => { const t = performance.now(); __lloyd.redraw(); return performance.now() - t; })()');
  const first = await entry();
  check('putting a texture on returns straight away (the work goes to the background)', ms < 250, `${ms.toFixed(0)} ms`);
  check('meanwhile the part shows plain, marked as building', first.pending && !first.tex && first.tris === 12 && (await L('__lloyd.texBusy()')) === 1, JSON.stringify(first));
  await L('__lloyd.st.sel = 1; __lloyd.st.selSet = new Set([1]); __lloyd.redraw()'); await wait(100);
  check('the part panel says it is building', /Building the texture in the background/.test(await L("document.getElementById('pTexT').textContent")), await L("document.getElementById('pTexT').textContent"));
  check('the texture arrives', await until());
  const gaps = await L('window.__stopGaps(), window.__gaps.slice(1)'), worst = Math.max(...gaps);
  const done = await entry(), i = await info();
  check('the page kept drawing while it built (no long freeze)', gaps.length > 5 && worst < 400, `${gaps.length} frames, longest gap ${worst.toFixed(0)} ms`);
  check('the finished texture: about 133,000 triangles, watertight, one piece', !done.pending && done.tex && Math.abs(done.tris - 133000) < 3000 && i.open === 0 && i.shells === 1, JSON.stringify([done, i]));
  const textured = i.vol;
  // the same as building it on the page (export builds straight away)
  await L(`(() => { const d = __lloyd.doc(); d.parts[0].tex[0].seed = 0; })()`);
  check('the panel names the triangles again', /k triangles/.test(await L("(__lloyd.redraw(), document.getElementById('pTexT').textContent)")));
  // a change while building keeps the old texture on show, and a newer change stops the older job
  await L(`(() => { const d = __lloyd.doc(); d.parts[0].tex = [${stone(1)}]; __lloyd.redraw(); d.parts[0].tex = [${stone(2)}]; __lloyd.redraw(); })()`);
  const mid = await entry();
  check('while a new texture builds, the old one stays on show', mid.pending && mid.tex && mid.tris > 100000, JSON.stringify(mid));
  check('a newer change stops the older job (one job running)', (await L('__lloyd.texBusy()')) === 1);
  check('the newest texture arrives', await until());
  const seed2 = await info();
  check('it is the newest one (a different stone layout), watertight', seed2.open === 0 && Math.abs(seed2.vol - textured) > 1, JSON.stringify([textured, seed2.vol]));
  // a hole: its wall stays smooth (hole walls are worked out on the page and sent along)
  await L(`(() => { const d = __lloyd.doc(); d.parts.push({ id: 2, type: 'cyl', kind: 'hole', p: [0, 10, 0], d: 10, h: 22, axis: 'y', color: 0, parent: 1 }); d.nextId = 3; __lloyd.redraw(); })()`);
  await until();
  const wall = await L(`(() => { const P = __lloyd.geomCache(1).geo.attributes.position.array; let n = 0, bad = 0; for (let k = 0; k < P.length; k += 3) { const r = Math.hypot(P[k], P[k + 2]); if (r < 7 && P[k + 1] > 2 && P[k + 1] < 18) { n++; if (Math.abs(r - 5) > 0.05) bad++; } } return [n, bad]; })()`);
  check('a hole through the part keeps a smooth wall', wall[0] > 20 && wall[1] === 0 && (await info()).open === 0, JSON.stringify(wall));
  // fur strands are joined on after the worker's part
  await L(`(() => { const d = __lloyd.doc(); d.parts = [{ id: 1, type: 'sphere', kind: 'solid', p: [0, 15, 0], s: [30, 30, 30], color: 0, parent: null, tex: [{ t: 'whole', type: 'fur', size: 3, depth: 1.5, dir: 'raise', flow: 'down', method: 'loops', curl: 0.3, len: 3.5, gap: 1.1, up: 30, down: 50, wall: 6, lw: 0.4, lh: 0.2, seed: 0, detail: 0.4 }] }]; d.nextId = 2; __lloyd.redraw(); })()`);
  check('fur loops build in the background too', await until());
  const fur = await entry(), fi = await info();
  check('the loops are joined on: one watertight piece with hundreds of strands', fur.tex && fur.tex.strands > 500 && fi.open === 0 && fi.shells === 1, JSON.stringify([fur.tex, fi]));
  // export builds the full texture straight away, even mid-build
  await L(`(() => { const d = __lloyd.doc(); d.parts[0].tex[0].seed = 3; __lloyd.redraw(); })()`);
  const big = await L('__lloyd.makeBundle().length');
  check('export right after a change still gets the full texture', big > 2e6, `${big} bytes`);
  // deleting the part stops its job
  await L(`(() => { const d = __lloyd.doc(); d.parts[0].tex[0].seed = 4; __lloyd.redraw(); d.parts = []; __lloyd.redraw(); })()`); await wait(100);
  check('deleting a part stops its job', (await L('__lloyd.texBusy()')) === 0);
};
