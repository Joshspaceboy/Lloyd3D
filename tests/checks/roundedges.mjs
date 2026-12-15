// Round / Bevel / Sharp edges: picked edges, every edge round a picked face, a cylinder's rim, or every edge of a
// part; outside corners lose a piece, inside corners gain one; watertight; Sharp puts it back.
export default async ({ page, L, wait, addPart, select, check }) => {
  await L("(() => { const d = __lloyd.doc(); d.parts = []; d.nextId = 1; __lloyd.redraw(); })()");
  const info = async id => { await wait(350); return L(`JSON.stringify(__lloyd.solidInfo(${id}))`).then(JSON.parse); };
  const comps = async cs => { await L(`(() => { __lloyd.st.selSet = new Set(); __lloyd.st.sel = null; __lloyd.st.comps = ${JSON.stringify(cs)}; __lloyd.redraw(); })()`); await wait(100); };
  const size = async v => { await page.fill('#rndCR', String(v)); await page.dispatchEvent('#rndCR', 'change'); };
  const spandrel = r => r * r * (1 - Math.PI / 4), cen = r => r * (10 - 3 * Math.PI) / (3 * (4 - Math.PI)); // a round's corner piece and its centre
  const box = await addPart({ type: 'box', kind: 'solid', p: [0, 10, 0], s: [20, 20, 20], color: 0 });
  await comps([{ pid: box, k: 'e', i: [6, 7] }]); // the top front edge
  check('picking an edge shows Round, Bevel and Sharp', await L("!document.getElementById('rndCF').hidden"));
  await size(3); await page.click('#rndCRound'); let r = await info(box);
  check('Round: one 20 mm edge, r3, loses its corner piece; watertight', Math.abs(r.vol - (8000 - spandrel(3) * 20)) < 0.6 && r.open === 0, JSON.stringify(r));
  await page.click('#rndCBevel'); r = await info(box);
  check('Bevel the same edge: a 3 mm triangle off it', Math.abs(r.vol - (8000 - 4.5 * 20)) < 0.1 && r.open === 0, JSON.stringify(r));
  await page.click('#rndCSharp'); r = await info(box);
  check('Sharp: back to the plain box', Math.abs(r.vol - 8000) < 0.01 && !(await L(`'rnd' in __lloyd.doc().parts[0]`)));
  await comps([{ pid: box, k: 'f', i: 3 }]); await size(2); await page.click('#rndCRound'); r = await info(box);
  const rim = spandrel(2) * 4 * (20 - 2 * cen(2)); // the four rounds meet in mitres at the corners
  check('a picked top face rounds all four of its edges, meeting in mitres', Math.abs(r.vol - (8000 - rim)) < 1.6 && r.open === 0 && (await L('__lloyd.doc().parts[0].rnd.length')) === 4, `${r.vol} vs ${8000 - rim}`);
  await L('__lloyd.ops.undo ? __lloyd.ops.undo() : null');
  // a cylinder's top rim
  const cyl = await addPart({ type: 'cyl', kind: 'solid', p: [40, 5, 0], d: 20, h: 10, axis: 'y', color: 1 }), k = (await info(cyl)).vol / (Math.PI * 1000); // the drawn cylinder has flat sides
  await comps([{ pid: cyl, k: 'f', i: 1 }]); await size(2); await page.click('#rndCRound'); r = await info(cyl);
  const ring = 2 * Math.PI * (10 - cen(2)) * spandrel(2) * k, cylV = Math.PI * 100 * 10 * k;
  check('a cylinder\'s top rim rounds as a turned outline (no cut)', Math.abs(r.vol - (cylV - ring)) < 2 && r.open === 0, `${r.vol} vs ${cylV - ring}`);
  await comps([{ pid: cyl, k: 'f', i: 2 }]); await page.click('#rndCBevel'); r = await info(cyl);
  const bev = 2 * Math.PI * (10 - 2 / 3) * 2 * k; // both rims: a 2 mm triangle turned at its centre
  check('its side picks both rims: bevelled top and bottom', Math.abs(r.vol - (cylV - 2 * bev)) < 2 && r.open === 0, `${r.vol} vs ${cylV - 2 * bev}`);
  // every edge of a hexagon prism from the part panel
  const hex = await addPart({ type: 'prism', kind: 'solid', p: [-40, 5, 0], d: 20, h: 10, sides: 6, axis: 'y', color: 2 }); const h0 = (await info(hex)).vol;
  await select([hex]); await wait(150);
  check('a whole part shows Round all in its panel', await L("!document.getElementById('rndPF').hidden"));
  await page.fill('#rndPR', '1.5'); await page.dispatchEvent('#rndPR', 'change'); await page.click('#rndPRound'); r = await info(hex);
  check('Round every edge of a hexagon: smaller, watertight, 18 edges', r.vol < h0 - 10 && r.vol > h0 - 80 && r.open === 0 && (await L(`__lloyd.doc().parts.find(p => p.id === ${hex}).rnd.length`)) === 18, JSON.stringify([h0, r]));
  // an inside corner gains a round: an L-shaped flat-faced part
  const prof = [[0, 0], [20, 0], [20, 5], [5, 5], [5, 20], [0, 20], [0, 5]], n = prof.length, v = [...prof.map(([x, y]) => [x - 10, y - 10, -5]), ...prof.map(([x, y]) => [x - 10, y - 10, 5])];
  const A = [0, 1, 2, 3, 6], B = [6, 3, 4, 5]; // the L's ends as two flat faces that are each convex
  const f = [A.slice().reverse(), B.slice().reverse(), A.map(i => i + n), B.map(i => i + n), ...prof.map((_, i) => [i, (i + 1) % n, (i + 1) % n + n, i + n])];
  const ell = await addPart({ type: 'poly', kind: 'solid', p: [0, 10, 40], v, f, color: 3 }); const e0 = (await info(ell)).vol;
  await comps([{ pid: ell, k: 'e', i: [3, 10] }]); await size(2); await page.click('#rndCRound'); r = await info(ell);
  check('an inside corner gains its round (filled, not cut)', Math.abs(r.vol - (e0 + spandrel(2) * 10)) < 0.3 && r.open === 0, `${e0} → ${r.vol}`);
  check('the radius is remembered between edges', (await L('__lloyd.st.rnd.r')) === 2);
  await L("__lloyd.st.comps = []; __lloyd.st.rnd.r = 1");
};
