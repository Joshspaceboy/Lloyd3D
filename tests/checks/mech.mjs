// Phase 4, mechanical kit: printer fit, test-fit card, rounded box, spur gears with the mesh helper, standoffs, screw
// holes (clearance, counterbore, countersink, heat-set insert, self-tap) and nut traps (pocket, drop-in, side slot).
import { gearOutline, screwOf, gearModule } from '../../src/mech.js';

export default async ({ page, L, wait, click, select, check }) => {
  const info = id => L(`JSON.stringify(__lloyd.solidInfo(${id}))`).then(JSON.parse);
  const parts = () => L('JSON.stringify(__lloyd.doc().parts)').then(JSON.parse);
  const reset = async (list = []) => { await L(`(() => { const d = __lloyd.doc(); d.parts = ${JSON.stringify(list)}; d.nextId = ${list.length + 1}; __lloyd.redraw(); })()`); await wait(200); };
  // the largest and smallest distance from the axis (world y) of a part's points between two heights
  const radii = (id, y0, y1, cx = 0, cz = 0) => L(`(() => { const P = __lloyd.geomCache(${id}).geo.attributes.position.array; let lo = 1e9, hi = 0; for (let k = 0; k < P.length; k += 3) { if (P[k + 1] < ${y0} || P[k + 1] > ${y1}) continue; const r = Math.hypot(P[k] - ${cx}, P[k + 2] - ${cz}); lo = Math.min(lo, r); hi = Math.max(hi, r); } return [lo, hi]; })()`);
  await L("__lloyd.st.snapParts = false; __lloyd.prefs.fit = 0.2; __lloyd.setView('top')"); await reset();

  // --- printer fit and the test-fit card
  check('Printer fit sits in the World panel at 0.2 mm', await L("document.getElementById('prFit').value") === '0.2');
  await page.click('#testFit'); await wait(1500);
  let ps = await parts();
  const plate = ps.find(p => p.type === 'box'), peg = ps.find(p => p.type === 'cyl' && p.kind === 'solid'), holes = ps.filter(p => p.kind === 'hole' && p.type === 'cyl'), labels = ps.filter(p => p.type === 'text');
  check('the test-fit card: a plate with five holes at five fits, labelled, and a 6 mm peg', plate && peg && peg.d === 6 && holes.length === 5 && labels.length === 5 && holes.map(h => h.d).join() === '6.2,6.3,6.4,6.5,6.6' && labels.map(t => t.txt).join() === '0.10,0.15,0.20,0.25,0.30' && holes.every(h => h.parent === plate.id && !h.fit), JSON.stringify(holes.map(h => h.d)));
  const pi = await info(plate.id);
  check('the card prints as one watertight piece', pi.open === 0 && pi.shells === 1, JSON.stringify(pi));

  // --- rounded box
  await reset(); await L("__lloyd.setTool('shape'); __lloyd.st.shape = 'box'; __lloyd.st.box = [30, 10, 20]"); await wait(100);
  await page.fill('#bR', '3'); await page.dispatchEvent('#bR', 'change'); await wait(100);
  await click([0, 0, 0]); await wait(400);
  let b = (await parts())[0], bi = await info(b.id);
  check('Rounded edges: the box keeps its size with every edge rounded, watertight', b.rr === 3 && JSON.stringify(b.s) === '[30,10,20]' && bi.open === 0 && bi.vol < 6000 - 100 && bi.vol > 6000 - 600, JSON.stringify([b, bi.vol]));
  await select([b.id]); await wait(100);
  check('the part panel shows the rounded edges', await L("!document.getElementById('pMechF').hidden && document.getElementById('prr').value") === '3');
  await page.fill('#prr', '0'); await page.dispatchEvent('#prr', 'change'); await wait(300);
  check('setting 0 makes it sharp again', !(await parts())[0].rr && Math.abs((await info(b.id)).vol - 6000) < 1);
  await L("__lloyd.st.boxR = 0");

  // --- gears and the mesh helper
  await reset(); await L("__lloyd.st.shape = 'gear'; __lloyd.setTool('shape'); Object.assign(__lloyd.st.dims.gear, { n: 20, m: 1, h: 6, axis: 'y', bore: { k: 'round', d: 5 } })"); await wait(100);
  check('the Gear shape has teeth, module, thickness, bore and axis', await L("!document.getElementById('gearShapeF').hidden && document.getElementById('geN').value === '20' && /Tip Ø 22/.test(document.getElementById('geNote').textContent)"));
  await click([0, 0, 0]); await wait(600);
  const g1 = (await parts())[0], g1i = await info(g1.id);
  check('a 20-tooth module-1 gear: tip Ø 22, 6 thick, watertight', g1.type === 'gear' && g1.n === 20 && g1.d === 22 && g1.h === 6 && g1i.open === 0 && g1i.shells === 1, JSON.stringify([g1, g1i]));
  const area = (o => { let A = 0; for (let i = 0; i < o.length; i++) { const [x1, y1] = o[i], [x2, y2] = o[(i + 1) % o.length]; A += x1 * y2 - x2 * y1; } return A / 2; })(gearOutline(20, 22, 0));
  check('its volume is the tooth outline times its thickness, less the bore', Math.abs(g1i.vol - (area - Math.PI * 2.7 * 2.7) * 6) < 15, JSON.stringify([g1i.vol, (area - Math.PI * 2.7 * 2.7) * 6]));
  const bore = await radii(g1.id, -1, 99);
  check('the bore is Ø5 plus the printer fit all round (Ø5.4)', Math.abs(bore[0] - 2.7) < 0.05, JSON.stringify(bore));
  // a 10-tooth gear aimed near where it should mesh snaps in
  await L("__lloyd.st.dims.gear.n = 10; __lloyd.st.dims.gear.bore = { k: 'none', d: 5 }"); await wait(50);
  await page.mouse.move(0, 0); await click([17.5, 0, 3]); await wait(600);
  ps = await parts(); const g2 = ps.find(p => p.id !== g1.id && p.type === 'gear');
  const dist = g2 && Math.hypot(g2.p[0] - g1.p[0], g2.p[2] - g1.p[2]);
  check('the mesh helper puts it at m × (20 + 10) / 2 + fit = 15.2 from the first', g2 && Math.abs(dist - 15.2) < 0.01 && Math.abs(g2.p[1] - g1.p[1]) < 0.01 && typeof g2.ph === 'number', JSON.stringify([g2, dist]));
  // the teeth fall in each other's gaps: the two outlines (as placed) never overlap
  const out = (g, ph) => gearOutline(g.n, g.d, ph).map(([x, y]) => [g.p[0] + x, g.p[2] - y]);
  const inside = (pt, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) c = !c; } return c; };
  const overlap = (A, B) => { let n = 0; const cx = (g1.p[0] + g2.p[0]) / 2, cz = (g1.p[2] + g2.p[2]) / 2; for (let i = -40; i <= 40; i++) for (let j = -40; j <= 40; j++) { const q = [cx + i * 0.1, cz + j * 0.1]; if (inside(q, A) && inside(q, B)) n++; } return n; };
  const A = out(g1, g1.ph || 0), Bm = out(g2, g2.ph), Bbad = out(g2, g2.ph + 180 / g2.n);
  check('their teeth mesh: no overlap as placed (but half a tooth off, they would clash)', overlap(A, Bm) === 0 && overlap(A, Bbad) > 20, JSON.stringify([overlap(A, Bm), overlap(A, Bbad)]));
  // the part panel: teeth and module
  await select([g1.id]); await wait(100);
  check('the part panel shows teeth, module and bore', await L("!document.getElementById('pGearF').hidden && document.getElementById('pgN').value === '20' && document.getElementById('pgM').value === '1' && document.getElementById('pgBk').value === 'round'"));
  await page.fill('#pgN', '30'); await page.dispatchEvent('#pgN', 'change'); await wait(300);
  const g1b = (await parts()).find(p => p.id === g1.id);
  check('more teeth keep the module: tip Ø becomes 32', g1b.n === 30 && g1b.d === 32, JSON.stringify(g1b));

  // --- standoff: a boss and its screw hole in one click
  await reset(); await L("__lloyd.setTool('shape'); __lloyd.st.shape = 'standoff'; Object.assign(__lloyd.st.dims.standoff, { m: 3, head: 'insert', d: 8, h: 8, axis: 'y' })"); await wait(100);
  await click([0, 0, 0]); await wait(500);
  ps = await parts(); const boss = ps.find(p => p.type === 'cyl'), sh = ps.find(p => p.type === 'screw');
  check('a standoff is a boss with an M3 heat-set insert hole in it', ps.length === 2 && boss && sh && sh.parent === boss.id && sh.head === 'insert' && sh.m === 3 && sh.h === 8 && Math.abs(sh.p[1] - boss.p[1]) < 1e-6, JSON.stringify(ps));
  const sr = await radii(boss.id, -1, 99);
  check('the hole is the insert Ø (4) plus the fit', Math.abs(sr[0] - 2.2) < 0.05, JSON.stringify(sr));
  await L('__lloyd.ops.undo()'); await wait(200);
  check('one undo step removes both', (await parts()).length === 0);

  // --- drill: screw holes
  const box = [{ id: 1, type: 'box', kind: 'solid', s: [30, 12, 30], p: [0, 6, 0], color: 0, parent: null }];
  const drill = async (set, at = [0, 12, 0]) => { await reset(box); await L(`__lloyd.setTool('drill'); Object.assign(__lloyd.st.drill, ${JSON.stringify(set)})`); await wait(100); await click(at); await wait(500); return parts(); };
  ps = await drill({ kind: 'screw', m: 3, head: 'bore', depth: 0 });
  const cb = ps.find(p => p.type === 'screw');
  check('Drill, Screw, Counterbore: an M3 screw hole through the box, entered from the top', cb && cb.head === 'bore' && cb.h === 12 && Math.abs(cb.p[1] - 6) < 1e-6 && cb.parent === 1 && !cb.rot, JSON.stringify(cb));
  const bv = (await info(1)).vol, S3 = screwOf(3), want = 30 * 12 * 30 - Math.PI * (1.9 ** 2) * (12 - 3.2) - Math.PI * (2.95 ** 2) * 3.2;
  check('it cuts the 3.4 clearance plus a 5.5 × 3 counterbore at the top (each with the fit)', Math.abs(bv - want) < 3 && (await info(1)).open === 0, JSON.stringify([bv, want]));
  const topR = await radii(1, 11.5, 12), lowR = await radii(1, -1, 0.5);
  check('wide at the top, narrow below', Math.abs(topR[0] - 2.95) < 0.05 && Math.abs(lowR[0] - 1.9) < 0.05, JSON.stringify([topR, lowR]));
  ps = await drill({ kind: 'screw', m: 4, head: 'sink' }); const sk = ps.find(p => p.type === 'screw'), skTop = await radii(1, 11.9, 12);
  check('Countersink: M4, 90° cone to the head Ø at the face', sk.head === 'sink' && Math.abs(skTop[0] - (9 / 2 + 0.2)) < 0.1, JSON.stringify(skTop));
  ps = await drill({ kind: 'screw', m: 3, head: 'tap' }); const tp = await radii(1, -1, 99);
  check('Self-tap: a 2.5 pilot with no fit', Math.abs(tp[0] - 1.25) < 0.05, JSON.stringify(tp));
  await page.click('#dHead'); await page.selectOption('#dHead', 'insert'); await wait(100);
  check('choosing Heat-set insert sets the depth to the insert length plus 1', await L('__lloyd.st.drill.depth') === 6.7);
  await reset(box); await click([0, 12, 0]); await wait(500);
  const ins = (await parts()).find(p => p.type === 'screw');
  check('a blind insert hole 6.7 deep from the top', ins && ins.head === 'insert' && ins.h === 6.7 && Math.abs(ins.p[1] - (12 - 6.7 / 2)) < 1e-6, JSON.stringify(ins));
  await L("__lloyd.st.drill.depth = 0");
  // depth changed in the part panel: the entry stays at the face
  await select([ins.id]); await wait(100);
  check('the part panel shows the screw hole\'s settings', await L("!document.getElementById('pScrewF').hidden && document.getElementById('pCylF').hidden && document.getElementById('psHead').value === 'insert'"));
  await page.fill('#psH', '4'); await page.dispatchEvent('#psH', 'change'); await wait(200);
  const ins2 = (await parts()).find(p => p.type === 'screw');
  check('a new depth keeps the hole entered at the face', ins2.h === 4 && Math.abs(ins2.p[1] - 10) < 1e-6, JSON.stringify(ins2));

  // --- nut traps
  ps = await drill({ kind: 'nut', m: 3, style: 'pocket', depth: 0, turn: 0 });
  const nt = ps.find(p => p.type === 'nut'), ni = await info(1);
  const hexA = (af => af * af * Math.sqrt(3) / 2)(S3.af + 0.4), nwant = 30 * 12 * 30 - hexA * (S3.nutH + 0.2) - Math.PI * 1.9 ** 2 * (12 - S3.nutH - 0.2);
  check('Nut trap, Pocket: an M3 hex sunk in from the face with the clearance hole through', nt && nt.style === 'pocket' && Math.abs(ni.vol - nwant) < 3 && ni.open === 0, JSON.stringify([nt, ni.vol, nwant]));
  ps = await drill({ kind: 'nut', m: 3, style: 'slot', at: 4, sl: 20, turn: 0 });
  const ns = ps.find(p => p.type === 'nut'), sbb = await L(`JSON.stringify(__lloyd.bbox(${ns.id}))`).then(JSON.parse);
  check('Side slot: the nut sits 4 below the face and the slot runs 20 out along x', ns.style === 'slot' && ns.at === 4 && Math.abs(sbb.max[0] - 20) < 0.01 && Math.abs(sbb.min[0] + S3.af / 2) < 0.01 && (await info(1)).open === 0, JSON.stringify(sbb));
  await L("__lloyd.setTool('drill')"); await page.keyboard.press('r'); await wait(100);
  check('R turns the slot a quarter', await L('__lloyd.st.drill.turn') === 1);
  await reset(box); await click([0, 12, 0]); await wait(500);
  const nr = (await parts()).find(p => p.type === 'nut'), rbb = await L(`JSON.stringify(__lloyd.bbox(${nr.id}))`).then(JSON.parse);
  check('turned, the slot runs along the other way', Math.abs(rbb.max[0] - rbb.min[0] - (S3.af * 2 / Math.sqrt(3))) < 0.05 && (rbb.max[2] - rbb.min[2]) > 19, JSON.stringify(rbb));
  await L("__lloyd.st.drill.turn = 0");
  ps = await drill({ kind: 'nut', m: 3, style: 'drop', at: 5 }); const dv = (await info(1)).vol;
  check('Drop-in: a hex shaft from the face down to the nut', Math.abs((30 * 12 * 30 - dv) - (hexA * (5 + S3.nutH + 0.2) + Math.PI * 1.9 ** 2 * (12 - 5 - S3.nutH - 0.2))) < 3, String(dv));

  // --- plain holes take the printer fit; changing the fit regrows them
  ps = await drill({ kind: 'plain', d: 5, depth: 0, fit: true, i: 7 });
  const ph = ps.find(p => p.kind === 'hole');
  check('a plain hole drilled with Printer fit on carries fit and is Ø5.4', ph.fit === true && ph.d === 5 && Math.abs((await radii(1, -1, 99))[0] - 2.7) < 0.05);
  await L("__lloyd.setTool('select')"); await wait(50);
  await page.fill('#prFit', '0.3'); await page.dispatchEvent('#prFit', 'change'); await wait(500);
  check('a new printer fit regrows it (Ø5.6)', await L('__lloyd.prefs.fit') === 0.3 && Math.abs((await radii(1, -1, 99))[0] - 2.8) < 0.05, JSON.stringify(await radii(1, -1, 99)));
  await page.fill('#prFit', '0.2'); await page.dispatchEvent('#prFit', 'change'); await wait(300);

  // --- an old save without any of this still loads
  check('an old save loads (no new fields)', await L(`(() => { __lloyd.ops.loadDoc({ parts: [{ id: 1, type: 'box', kind: 'solid', s: [10, 10, 10], p: [0, 5, 0], color: 0, parent: null }], nextId: 2, palette: __lloyd.doc().palette, bed: [256, 256, 256] }); return __lloyd.doc().parts.length === 1; })()`));
  await L("__lloyd.setTool('select'); __lloyd.setView('fly')"); await reset();
};
