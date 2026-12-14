// Phase 4, print prep (2): Shell (closed, with a drain hole), Lamp hollow (open bottom, roof never past 45°) and Split
// with pegs.
export default async ({ page, L, wait, select, check }) => {
  const info = id => L(`JSON.stringify(__lloyd.solidInfo(${id}))`).then(JSON.parse);
  const parts = () => L('JSON.stringify(__lloyd.doc().parts)').then(JSON.parse);
  const reset = async (list = []) => { await L(`(() => { const d = __lloyd.doc(); d.parts = ${JSON.stringify(list)}; d.nextId = ${list.length + 1}; __lloyd.redraw(); })()`); await wait(300); };
  const box = (id, p, s, extra = {}) => ({ id, type: 'box', kind: 'solid', s, p, color: 0, parent: null, ...extra });
  // downward-facing triangles above the bed steeper than 45° (the roof of a cavity), as area
  const _unused = id => L(`(() => { const g = __lloyd.geomCache(${id}).geo, P = g.attributes.position.array; let A = 0; for (let k = 0; k < P.length; k += 9) { const a = [P[k], P[k + 1], P[k + 2]], b = [P[k + 3], P[k + 4], P[k + 5]], c = [P[k + 6], P[k + 7], P[k + 8]]; const u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], L = Math.hypot(...n); if (!L) continue; if (n[1] / L < -0.7072 && Math.min(a[1], b[1], c[1]) > 0.3) A += L / 2; } return A; })()`);
  await L("__lloyd.st.snapParts = false; __lloyd.setTool('select')");

  // --- shell
  await reset([box(1, [0, 10, 0], [30, 20, 30])]); await select([1]); await wait(150);
  check('the part panel has Inside: Solid, Shell or Lamp hollow', await L("!document.getElementById('pInsideF').hidden && document.getElementById('pIn').value === 'none'"));
  await page.selectOption('#pIn', 'shell'); await wait(800);
  let p = (await parts())[0], si = await info(1);
  check('Shell (2 mm wall): a closed hollow, an outside and an inside surface', p.shell === 2 && si.open === 0 && si.shells === 2, JSON.stringify([p, si]));
  const flat = async () => L(`(() => { const P = __lloyd.geomCache(1).geo.attributes.position.array; let n = 0; for (let k = 0; k < P.length; k += 9) { const y = P[k + 1]; if (Math.abs(P[k + 4] - y) < 1e-4 && Math.abs(P[k + 7] - y) < 1e-4 && y > 2.5 && y < 17.5) n++; } return n; })()`);
  check('no sheets of nothing left between its layers (no flat faces inside the cavity)', (await flat()) === 0, String(await flat()));
  check('its plastic is about the 2 mm skin (18000 − 26 × 16 × 26 = 7184 mm³)', Math.abs(si.vol - 7184) < 250, String(si.vol));
  await page.fill('#pDrain', '3'); await page.dispatchEvent('#pDrain', 'change'); await wait(800);
  si = await info(1);
  check('a 3 mm drain hole opens the hollow through the bottom: one surface again', (await parts())[0].drain === 3 && si.shells === 1 && si.open === 0, JSON.stringify(si));
  // any part: an imported-style mesh (a baked sphere) shells too
  await reset([{ id: 1, type: 'sphere', kind: 'solid', s: [30, 30, 30], p: [0, 15, 0], color: 0, parent: null, shell: 2 }]);
  si = await info(1);
  check('a sphere shells too: two closed surfaces, much lighter', si.open === 0 && si.shells === 2 && si.vol < 4 / 3 * Math.PI * 15 ** 3 * 0.5, JSON.stringify(si));

  // --- lamp hollow
  await reset([box(1, [0, 10, 0], [30, 20, 30])]); await select([1]); await wait(150);
  await page.selectOption('#pIn', 'lamp'); await page.fill('#pInW', '2'); await page.dispatchEvent('#pInW', 'change'); await wait(1000);
  p = (await parts())[0]; let li = await info(1);
  check('Lamp hollow: open at the bottom (one surface, watertight)', p.lamp === 2 && li.open === 0 && li.shells === 1, JSON.stringify([p, li]));
  const bottomHole = await L(`(() => { const P = __lloyd.geomCache(1).geo.attributes.position.array; let n = 0; for (let k = 0; k < P.length; k += 3) if (Math.abs(P[k + 1]) < 0.01 && Math.abs(P[k]) < 13.1 && Math.abs(P[k + 2]) < 13.1) n++; return n; })()`);
  check('the opening goes through the bottom (points on the bed inside the walls)', bottomHole > 3, String(bottomHole));
  // the cavity's ceiling across the middle (rays straight up from just above the bed): highest in the middle, falling
  // at least 1 mm per mm toward the walls (45°), in 0.4 mm steps
  const tris = await L('Array.from(__lloyd.geomCache(1).geo.attributes.position.array)');
  const ceiling = x => { let best = Infinity; for (let k = 0; k < tris.length; k += 9) { const a = [tris[k], tris[k + 1], tris[k + 2]], b = [tris[k + 3], tris[k + 4], tris[k + 5]], c = [tris[k + 6], tris[k + 7], tris[k + 8]];
    const d = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]), u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]), ny = u[2] * w[0] - u[0] * w[2], nl = Math.hypot(u[1] * w[2] - u[2] * w[1], ny, u[0] * w[1] - u[1] * w[0]); if (!nl || Math.abs(ny) / nl < 0.2) continue; const s = ((x - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (0.01 - a[2])) / d, t = ((b[0] - a[0]) * (0.01 - a[2]) - (x - a[0]) * (b[2] - a[2])) / d;
    if (s < -1e-9 || t < -1e-9 || s + t > 1 + 1e-9) continue; const y = a[1] + s * (b[1] - a[1]) + t * (c[1] - a[1]); if (y > 0.3 && y < best) best = y; } return best; };
  const cs = [0, 2, 4, 6, 8, 10, 12].map(ceiling), falls = cs.every((c, i) => i < 2 || c <= cs[0] - ([0, 2, 4, 6, 8, 10, 12][i] - 2) + 0.45);
  check('its roof never overhangs past 45°: the ceiling falls at least as fast as it goes out', cs[0] > 6 && cs[0] <= 18.01 && falls, JSON.stringify(cs.map(c => Math.round(c * 100) / 100)));
  check('the roof steps in like an attic: hollow (well under the solid 18000), but more plastic than a flat roof would leave', li.vol < 12000 && li.vol > 18000 - 26 * 18 * 26 + 300, String(li.vol));
  await page.selectOption('#pIn', 'none'); await wait(500);
  check('Solid takes it out', !(await parts())[0].lamp && Math.abs((await info(1)).vol - 18000) < 0.5);

  // --- split with pegs
  await reset([box(1, [0, 10, 0], [30, 20, 30], { color: 2 }), { id: 2, type: 'cyl', kind: 'hole', d: 4, h: 22, axis: 'y', p: [-10, 10, -10], color: 0, parent: 1 }]);
  const whole = await info(1); await select([1]); await wait(150);
  check('Split shows only with the section view on', await L("document.getElementById('pSplitF').hidden"));
  await page.check('#secOn'); await wait(200); await page.click('#secAx button[data-v="z"]'); await wait(100);
  await page.fill('#secAtN', '10'); await page.dispatchEvent('#secAtN', 'change'); await wait(200);
  check('with it on, the part panel offers Split (2 pegs, Ø4)', await L("!document.getElementById('pSplitF').hidden && document.getElementById('pPegN').value === '2' && document.getElementById('pPegD').value === '4'"));
  await page.click('#pSplit'); await wait(1200);
  const ps = await parts(), lo = ps.find(q => q.id === 1), hi = ps.find(q => q.id !== 1);
  check('two parts: the bottom half (the old part) and the top half, both fixed meshes, its hole folded in', ps.length === 2 && lo.type === 'mesh' && hi.type === 'mesh' && lo.color === 2 && hi.color === 2, JSON.stringify(ps.map(q => [q.id, q.type, q.ms, q.p])));
  const li2 = await info(lo.id), hi2 = await info(hi.id);
  check('each half is watertight', li2.open === 0 && hi2.open === 0 && li2.shells === 1 && hi2.shells === 1, JSON.stringify([li2, hi2]));
  check('the bottom half has two pegs standing 4 up (it reaches 14 high)', Math.abs(lo.ms[1] - 14) < 0.01 && Math.abs(lo.p[1] - 7) < 0.01, JSON.stringify(lo));
  const pegVol = 2 * Math.PI * 4 * 4, holeVol = 2 * Math.PI * 2.2 * 2.2 * 4.4;
  check('the pegs add their plastic to the bottom; the top has matching holes (with the fit)', Math.abs(li2.vol + hi2.vol - (whole.vol + pegVol - holeVol)) < 4, JSON.stringify([li2.vol, hi2.vol, whole.vol + pegVol - holeVol]));
  check('the top half moved 6 mm up out of the way', Math.abs(hi.p[1] - 21) < 0.01, JSON.stringify(hi.p));
  await L('__lloyd.ops.undo()'); await wait(300);
  check('one undo step puts the whole part back', (await parts()).length === 2 && (await parts()).find(q => q.id === 1).type === 'box');
  await page.uncheck('#secOn'); await reset();
};
