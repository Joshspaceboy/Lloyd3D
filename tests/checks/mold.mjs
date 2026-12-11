// Mold and Chisel (slot 5): drag a pen over a part to add or cut along the stroke; each stroke is one part (a line
// with the pen as its profile); pens, size, depth; dabs; undo and delete like any part
export default async ({ page, L, wait, at, click, parts, part, check }) => {
  const info = id => L(`JSON.stringify(__lloyd.solidInfo(${id}))`).then(JSON.parse);
  const last = () => L('JSON.stringify(__lloyd.doc().parts.at(-1))').then(JSON.parse);
  const bb = id => L(`__lloyd.bbox(${id})`);
  const near = (a, b, e = 0.05) => Math.abs(a - b) < e;
  const stroke = async pts => { await at(pts[0]); await page.mouse.down(); for (const p of pts.slice(1)) { await at(p); } await page.mouse.up(); await wait(400); };
  const line = (a, b, n) => Array.from({ length: n + 1 }, (_, k) => a.map((v, i) => v + (b[i] - v) * k / n));
  await L("__lloyd.setView('top'); __lloyd.st.snapParts = false"); await page.keyboard.press('Digit5'); await wait(200);
  check('slot 5 starts on Mold (Push / pull and Chisel share it)', (await L('__lloyd.st.tool')) === 'mold' && await L("!document.getElementById('penToolF').hidden"));
  // a ball-pen stroke across the top of the base plate (y = 5): 4 mm ball, 1 mm deep → a ridge 3 mm proud
  await L("__lloyd.st.pen = { type: 'ball', size: 4, depth: 1 }; __lloyd.st.active = 3"); const n0 = await parts();
  await stroke(line([-20, 5, 8], [20, 5, 10], 16));
  const m = await last(), mb = await bb(m.id), mi = await info(m.id);
  check('a Mold stroke becomes one part, a ridge along the stroke', (await parts()) === n0 + 1 && m.type === 'line' && m.kind === 'solid' && m.color === 3 && m.prof === 'round' && m.th === 4, JSON.stringify(m).slice(0, 200));
  check('it sinks 1 mm in and stands 3 mm proud, watertight', near(mb.min[1], 4) && near(mb.max[1], 8) && mb.max[0] - mb.min[0] > 40 && mi.open === 0 && mi.shells === 1, JSON.stringify([mb, mi]));
  check('the stroke is kept light (its points simplified)', m.pts.length <= 6, m.pts.length);
  // a click: one dab
  const n1 = await parts(); await click([-10, 5, -2]); await wait(300);
  const d = await last(), db = await bb(d.id);
  check('a click leaves one dab (a ball)', (await parts()) === n1 + 1 && d.pts.length === 1 && near(db.max[0] - db.min[0], 4) && (await info(d.id)).open === 0, JSON.stringify(db));
  // Chisel: a blade groove cut into the plate, 1.5 mm deep
  await page.keyboard.press('Digit5'); await wait(100);
  if ((await L('__lloyd.st.tool')) !== 'chisel') await L("__lloyd.setTool('chisel')");
  await L("__lloyd.st.pen = { type: 'blade', size: 6, depth: 1.5 }"); const v1 = (await info(1)).vol;
  await stroke(line([-25, 5, -6], [25, 5, -6], 20));
  const c = await last(), cut = v1 - (await info(1)).vol;
  check('pressing 5 again goes to Chisel', (await L('__lloyd.st.tool')) === 'chisel');
  check('a Chisel stroke is a hole on the part it starts on, a flat groove', c.kind === 'hole' && c.parent === 1 && c.prof === 'flat' && cut > 40 && cut < 400 && (await info(1)).open === 0, `${c.kind} ${c.parent} ${c.prof} cut ${cut.toFixed(1)}`);
  // pens and settings
  await page.click('#penType button[data-v="cube"]'); await page.fill('#penSize', '3'); await page.press('#penSize', 'Enter'); await wait(100);
  check('the panel sets the pen and its size', (await L('__lloyd.st.pen.type')) === 'cube' && (await L('__lloyd.st.pen.size')) === 3);
  await at([0, 5, 0]); await page.keyboard.down('Alt'); await page.mouse.wheel(0, -100); await page.keyboard.up('Alt'); await wait(100); // over the model, not the panel
  check('Alt+scroll resizes the pen', (await L('__lloyd.st.pen.size')) > 3);
  // each stroke is its own part: undo takes it back, right click deletes it
  const n2 = await parts(); await page.keyboard.press('z'); await wait(200);
  check('undo takes the last stroke back', (await parts()) === n2 - 1 && (await info(1)).vol > v1 - 1);
  await L("__lloyd.setTool('mold'); __lloyd.setView('top')"); await click([-10, 5, -2], 'right'); await wait(200);
  check('right click deletes a stroke like any part', (await parts()) === n2 - 2);
};
