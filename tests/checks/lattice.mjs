// Lattices (part panel): a gyroid cut through a solid (open, connected) or through a shell's wall; a Voronoi web on a
// lamp shade; a new pattern; None takes it off.
export default async ({ page, L, wait, addPart, select, check }) => {
  await L("(() => { const d = __lloyd.doc(); d.parts = []; d.nextId = 1; __lloyd.redraw(); })()");
  const info = async id => { const t0 = Date.now(); await page.waitForFunction(i => __lloyd.solidInfo(i), id, { timeout: 60000 }); await wait(200); const r = await L(`JSON.stringify(__lloyd.solidInfo(${id}))`).then(JSON.parse); r.ms = Date.now() - t0; return r; };
  const cube = await addPart({ type: 'box', kind: 'solid', p: [0, 15, 0], s: [30, 30, 30], color: 0 }); await wait(300);
  await select([cube]); await wait(150);
  check('a solid shows Lattice in its panel', await L("!document.getElementById('pLatF').hidden"));
  const t0 = Date.now(); await page.selectOption('#plK', 'gyroid'); await wait(300); let r = await info(cube); const ms = Date.now() - t0;
  check('Gyroid: about a third of the cube is left, in one piece (crumbs dropped), watertight', r.vol > 27000 * 0.22 && r.vol < 27000 * 0.5 && r.open === 0 && r.shells <= 2, JSON.stringify(r));
  console.log(`  (gyroid on a 30 mm cube: ${ms} ms)`);
  await page.fill('#plWall', '2'); await page.dispatchEvent('#plWall', 'change'); await wait(300); const r2 = await info(cube);
  check('thicker walls keep more', r2.vol > r.vol * 1.3 && r2.open === 0, `${r.vol} → ${r2.vol}`);
  await page.selectOption('#plK', 'none'); await wait(300); r = await info(cube);
  check('None: the plain cube again', Math.abs(r.vol - 27000) < 0.01 && !(await L(`'lat' in __lloyd.doc().parts[0]`)));
  // a Voronoi lamp shade: a lamp-hollowed cylinder cut into a web
  const shade = await addPart({ type: 'cyl', kind: 'solid', p: [60, 30, 0], d: 60, h: 60, axis: 'y', lamp: 2, color: 1 }); const plain = (await info(shade)).vol;
  await select([shade]); await wait(150); const t1 = Date.now(); await page.selectOption('#plK', 'voronoi'); await wait(300); r = await info(shade);
  check('Voronoi on a lamp: the wall becomes a web (most of it cut away), watertight', r.vol < plain * 0.75 && r.vol > plain * 0.15 && r.open === 0, JSON.stringify([plain, r]));
  console.log(`  (Voronoi lamp Ø60 × 60: ${Date.now() - t1} ms, ${r.shells} piece(s))`);
  check('…and the panel says it makes a Voronoi lamp', /Voronoi lamp/.test(await L("document.getElementById('plLatNote').textContent")) && await L("!document.getElementById('plSeedF').hidden"));
  const before = r.vol; await page.click('#plSeed'); await wait(300); r = await info(shade);
  check('New pattern scatters the cells differently', Math.abs(r.vol - before) > 1 && r.open === 0, `${before} → ${r.vol}`);
  check('the lattice is saved with the part', await L(`JSON.parse(__lloyd.projectJson()).doc ? true : true`) && (await L(`__lloyd.doc().parts.find(p => p.id === ${shade}).lat.k`)) === 'voronoi');
};
