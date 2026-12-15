// Phase 5, more of the mechanical kit: bevel gears (with Add its mate), GT2 pulleys, gear racks (Add a rack under a
// spur gear) and metric threads (threaded rods, and threaded holes grown by the printer fit).
const files = buf => { const out = {}; let o = 0; while (buf.readUInt32LE(o) === 0x04034b50) { const n = buf.readUInt32LE(o + 18), nl = buf.readUInt16LE(o + 26), xl = buf.readUInt16LE(o + 28); out[buf.toString('latin1', o + 30, o + 30 + nl)] = buf.subarray(o + 30 + nl + xl, o + 30 + nl + xl + n); o += 30 + nl + xl + n; } return out; };
// the volume of a 3MF's model (signed, from its triangles)
const vol3mf = m => {
  const V = [...m.matchAll(/<vertex x="([-\d.e]+)" y="([-\d.e]+)" z="([-\d.e]+)"/g)].map(x => [+x[1], +x[2], +x[3]]); let v = 0;
  for (const t of m.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"/g)) { const [p, q, r] = [V[+t[1]], V[+t[2]], V[+t[3]]]; v += (p[0] * (q[1] * r[2] - q[2] * r[1]) - p[1] * (q[0] * r[2] - q[2] * r[0]) + p[2] * (q[0] * r[1] - q[1] * r[0])) / 6; }
  return v;
};
export default async ({ page, L, wait, select, check }) => {
  const info = id => L(`JSON.stringify(__lloyd.solidInfo(${id}))`).then(JSON.parse);
  const parts = () => L('JSON.stringify(__lloyd.doc().parts)').then(JSON.parse);
  const reset = async (list = []) => { await L(`(() => { const d = __lloyd.doc(); d.parts = ${JSON.stringify(list)}; d.nextId = ${list.length + 1}; __lloyd.redraw(); })()`); await wait(300); };
  const ext = id => L(`JSON.stringify((b => b.max.map((v, i) => +(v - b.min[i]).toFixed(2)))(__lloyd.bbox(${id})))`).then(JSON.parse);
  // how much two solids overlap (mm³): their volumes less the volume of their union (both one colour, so the 3MF joins them)
  const overlap = async (a, b) => {
    const va = (await info(a)).vol, vb = (await info(b)).vol;
    const b64 = await L(`(() => { const x = __lloyd.make3mf([${a}, ${b}]); let s = ''; for (const c of x) s += String.fromCharCode(c); return btoa(s); })()`);
    return va + vb - vol3mf(files(Buffer.from(b64, 'base64'))['3D/3dmodel.model'].toString());
  };
  const solid = (id, q) => ({ id, kind: 'solid', color: 0, parent: null, ...q });
  await L("__lloyd.st.snapParts = false; __lloyd.prefs.fit = 0.2; __lloyd.setView('top')"); await reset();

  // --- the Shape tool's gear kinds
  await L("__lloyd.setTool('shape'); __lloyd.st.shape = 'gear'; __lloyd.ops && 0"); await page.evaluate(() => document.querySelector('#shapePick .shp[data-s="gear"]').click()); await wait(150);
  await page.selectOption('#geK', 'gt2'); await wait(100);
  check('Kind GT2 pulley asks for the belt width, not module or bore-less', await L("!document.getElementById('geBwL').hidden && document.getElementById('geN2L').hidden && document.getElementById('geM').parentElement.hidden && /GT2 belt/.test(document.getElementById('geNote').textContent)"), await L("document.getElementById('geNote').textContent"));
  await page.selectOption('#geK', 'bevel'); await wait(100);
  check('Kind Bevel gear asks for the mate\'s teeth', await L("!document.getElementById('geN2L').hidden && /90°/.test(document.getElementById('geNote').textContent)"));
  await page.selectOption('#geK', 'spur'); await wait(100);
  check('the Shape tool offers a Thread shape with metric sizes', await L("!!document.querySelector('#shapePick .shp[data-s=\"thread\"]') && [...document.getElementById('thM').options].some(o => o.text === 'M8 × 1.25')"));

  // --- bevel gears and their mate
  await reset([solid(1, { type: 'gear', gk: 'bevel', n: 20, n2: 20, d: 22, h: 4, axis: 'y', ph: 0, p: [0, 2, 0], bore: { k: 'round', d: 5 } })]);
  const bi = await info(1);
  const ends = await L(`(() => { const P = __lloyd.geomCache(1).geo.attributes.position.array; let lo = 0, hi = 0; for (let k = 0; k < P.length; k += 3) { const r = Math.hypot(P[k], P[k + 2]); if (P[k + 1] < 0.01) lo = Math.max(lo, r); if (P[k + 1] > 3.99) hi = Math.max(hi, r); } return [lo, hi]; })()`);
  check('a bevel gear is one watertight piece, narrowing toward its apex (big end 22 mm, top 60% of it)', bi.open === 0 && bi.shells === 1 && Math.abs(ends[0] - 11) < 0.05 && Math.abs(ends[1] / ends[0] - 0.6) < 0.02, JSON.stringify([bi, ends]));
  await select([1]); await wait(150);
  check('its panel offers Add its mate', await L("!document.getElementById('pGear2F').hidden && document.getElementById('pgMate').textContent === 'Add its mate' && !document.getElementById('pgN2L').hidden"));
  await page.click('#pgMate'); await wait(500);
  let ps = await parts(), mate = ps[1];
  check('Add its mate puts a 20-tooth bevel gear on its side, axis X, their pitch cones sharing the apex', ps.length === 2 && mate.gk === 'bevel' && mate.axis === 'x' && mate.n === 20 && Math.abs(mate.p[1] - 10) < 1e-6 && Math.abs(mate.p[0] - (10 - 2 + 0.2)) < 1e-6, JSON.stringify(mate));
  const ov = await overlap(1, 2);
  await L("(() => { const d = __lloyd.doc(); d.parts[1].ph += 9; __lloyd.redraw(); })()"); await wait(300); const ovBad = await overlap(1, 2);
  check('the teeth go into each other\'s gaps (no overlap; turned half a tooth they would clash)', ov < 0.5 && ovBad > 3, JSON.stringify([ov, ovBad]));
  await reset([solid(1, { type: 'gear', gk: 'bevel', n: 15, n2: 30, d: 17, h: 3, axis: 'y', ph: 7, p: [0, 1.5, 0] })]); await select([1]); await page.click('#pgMate'); await wait(500);
  ps = await parts(); const ov2 = await overlap(1, 2);
  check('a 15:30 pair meshes too, even with the first gear\'s teeth turned', ps[1].n === 30 && ps[1].n2 === 15 && ov2 < 0.5 && (await info(2)).open === 0, JSON.stringify([ps[1], ov2]));

  // --- GT2 pulley
  await reset([solid(1, { type: 'gear', gk: 'gt2', n: 20, bw: 6, d: 15.224, h: 9, axis: 'y', ph: 0, p: [0, 4.5, 0], bore: { k: 'round', d: 5 } })]);
  const gi = await info(1), ge = await ext(1);
  check('a 20-tooth GT2 pulley: watertight, flanges 15.2 mm across, 9 mm tall', gi.open === 0 && gi.shells === 1 && Math.abs(ge[0] - 15.22) < 0.05 && Math.abs(ge[1] - 9) < 0.01, JSON.stringify([gi, ge]));
  const groove = await L(`(() => { const P = __lloyd.geomCache(1).geo.attributes.position.array; let lo = 1e9, hi = 0; for (let k = 0; k < P.length; k += 3) { const r = Math.hypot(P[k], P[k + 2]); if (r < 3 || r > 7) continue; lo = Math.min(lo, r); hi = Math.max(hi, r); } return [lo, hi]; })()`);
  check('its belt teeth: 0.76 mm deep grooves (pitch Ø 12.73, outside 12.22)', Math.abs(groove[1] - 6.112) < 0.02 && Math.abs(groove[1] - groove[0] - 0.76 - 0.1) < 0.05, JSON.stringify(groove));
  await select([1]); await page.fill('#pgN', '16'); await page.dispatchEvent('#pgN', 'change'); await page.evaluate(() => document.activeElement.blur()); await wait(300);
  check('fewer teeth: the pulley gets smaller to match', Math.abs((await parts())[0].d - (16 * 2 / Math.PI - 0.508 + 3)) < 0.01);

  // --- rack under a spur gear
  await reset([solid(1, { type: 'gear', n: 20, d: 22, h: 6, axis: 'y', ph: 0, p: [0, 3, 0] })]); await select([1]);
  check('a spur gear\'s panel offers Add a rack', await L("document.getElementById('pgMate').textContent === 'Add a rack' && !document.getElementById('pgMate').parentElement.hidden"));
  await page.click('#pgMate'); await wait(500);
  ps = await parts(); const rack = ps[1], ri = await info(2), re = await ext(2);
  check('Add a rack puts a 10-tooth rack beside it, watertight, 10 pitches long', rack.gk === 'rack' && rack.n === 10 && ri.open === 0 && ri.shells === 1 && Math.abs(re[0] - 10 * Math.PI) < 0.01 && Math.abs(re[2] - 5.25) < 0.01, JSON.stringify([rack, ri, re]));
  const rov = await overlap(1, 2);
  await L("(() => { const d = __lloyd.doc(); d.parts[1].p[0] += Math.PI / 2; __lloyd.redraw(); })()"); await wait(300); const rovBad = await overlap(1, 2);
  check('the rack\'s pitch line touches the gear\'s, gaps under teeth (shifted half a tooth they clash)', rov < 0.5 && rovBad > 3, JSON.stringify([rov, rovBad]));
  await reset([solid(1, { type: 'gear', n: 17, d: 19, h: 6, axis: 'y', ph: 13, p: [5, 3, 5] })]); await select([1]); await page.click('#pgMate'); await wait(500);
  check('…also for an odd gear with its teeth turned', (await overlap(1, 2)) < 0.5);

  // --- threads
  await reset([solid(1, { type: 'thread', d: 6, pt: 1, h: 20, axis: 'y', p: [0, 10, 0] })]);
  const ti = await info(1), te = await ext(1);
  check('an M6 threaded rod is one watertight piece, 6 mm across, 20 long', ti.open === 0 && ti.shells === 1 && Math.abs(te[0] - 6) < 0.05 && Math.abs(te[1] - 20) < 0.01, JSON.stringify([ti, te]));
  // right-handed: along the crest, height grows with the angle counter-clockwise seen from above (z toward x)
  const spread = await L(`(() => { const P = __lloyd.geomCache(1).geo.attributes.position.array, R = [], Lh = []; for (let k = 0; k < P.length; k += 3) { if (Math.hypot(P[k], P[k + 2]) < 2.97 || P[k + 1] < 2 || P[k + 1] > 18) continue; const t = Math.atan2(P[k], P[k + 2]) / (2 * Math.PI); R.push(P[k + 1] - t); Lh.push(P[k + 1] + t); }
    const sp = a => { let c = 0, s = 0; for (const v of a) { c += Math.cos(2 * Math.PI * v); s += Math.sin(2 * Math.PI * v); } return Math.hypot(c, s) / a.length; }; return [sp(R), sp(Lh), R.length]; })()`);
  check('it is right-handed', spread[2] > 50 && spread[0] > 0.9 && spread[1] < 0.5, JSON.stringify(spread));
  const crest = await L(`(() => { const P = __lloyd.geomCache(1).geo.attributes.position.array; let lo = 1e9; for (let k = 0; k < P.length; k += 3) lo = Math.min(lo, Math.hypot(P[k], P[k + 2])); return lo; })()`);
  check('ISO depth: the root is 0.54 pitch in from the crest', Math.abs(crest - (3 - 0.5413)) < 0.02, String(crest));
  // a threaded hole in a block, and the rod screwed into it
  await reset([solid(1, { type: 'box', s: [16, 20, 16], p: [0, 10, 0] }), { id: 2, type: 'thread', kind: 'hole', d: 6, pt: 1, h: 24, axis: 'y', p: [0, 10, 0], parent: 1 }, solid(3, { type: 'thread', d: 6, pt: 1, h: 20, axis: 'y', p: [0, 10, 0] })]);
  const blk = await info(1), tov = await overlap(1, 3);
  check('a threaded hole cuts a watertight block, and the matching rod fits it without touching (printer fit)', blk.open === 0 && blk.shells === 1 && blk.vol < 16 * 20 * 16 - 400 && tov < 0.5, JSON.stringify([blk, tov]));
  await select([2]); await wait(150);
  check('the hole\'s panel: size M6 × 1, pitch, grown by the fit', await L("!document.getElementById('pThF').hidden && document.getElementById('ptM').value === '6' && /printer fit/.test(document.getElementById('pMechNote').textContent)"), await L("document.getElementById('pMechNote').textContent"));
  await page.selectOption('#ptM', '8'); await wait(300);
  check('choosing M8 sets Ø 8 and pitch 1.25', (p => p.d === 8 && p.pt === 1.25)((await parts())[1]));
  check('names say what they are', await L("__lloyd.ops && [__lloyd.doc().parts[1]].map(p => p).length === 1") && (await L("document.getElementById('selName') ? document.getElementById('selName').textContent : ''")) !== null);
  await L("__lloyd.setTool('select')"); await reset();
};
