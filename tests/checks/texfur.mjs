// 3D texture painting, step 4: fur printed three ways. Tufts (relief); Loops (flat tabs two lines wide and just under a
// layer tall, level, on layer middles, buried 1 mm, sticking straight out, on slopes from 50° down to 30° up: the
// penguin's recipe); Bridges (strands out to a wall standing on the bed). Sized from the Printer setting; one piece.
export default async ({ page, L, wait, at, click, select, check }) => {
  const near = (a, b, e = 0.02) => Math.abs(a - b) < e;
  const info = () => L('JSON.stringify(__lloyd.solidInfo(1))').then(JSON.parse);
  const tinfo = () => L('JSON.stringify((__lloyd.geomCache(1) || {}).texInfo || null)').then(JSON.parse);
  const part = () => L('JSON.stringify(__lloyd.doc().parts.find(p => p.id === 1))').then(JSON.parse);
  const pts = () => L('JSON.stringify(Array.from(__lloyd.geomCache(1).geo.attributes.position.array).map(v => Math.round(v * 1000) / 1000))').then(JSON.parse);
  const reset = async () => { await L(`(() => { const d = __lloyd.doc(); d.parts = [{ id: 1, type: 'box', kind: 'solid', p: [0, 10, 0], s: [30, 20, 30], color: 0, parent: null }]; d.nextId = 2; __lloyd.redraw(); })()`); await wait(200); };
  await L("__lloyd.st.snapParts = false; __lloyd.st.texLight = false; __lloyd.prefs.line = 0.4; __lloyd.prefs.layer = 0.2"); await reset();
  const plain = await info();
  await L("__lloyd.setTool('paint'); __lloyd.setView('top')"); await wait(200);
  await page.click('#pmTex'); await page.click('#texPick button[data-t="fur"]'); await wait(100);
  check('Fur offers Tufts, Loops and Bridges, starting on Tufts with Curl', (await L("document.querySelector('#texOpts select[data-o=\"method\"]').value")) === 'tufts' && await L("!!document.querySelector('#texOpts [data-o=\"curl\"]') && !document.getElementById('texSize').closest('.f2').hidden"));
  // Tufts: relief, raised, one piece
  await click([5, 20, 5]); await wait(1500);
  let i = await info();
  check('Tufts are relief: the part grows and stays one watertight piece', i.open === 0 && i.shells === 1 && i.vol > plain.vol + 50 && !(await tinfo()).strands, JSON.stringify(i));
  // Loops
  await page.selectOption('#texOpts select[data-o="method"]', 'loops'); await wait(100);
  check('Loops hide the relief settings and show length, spacing and slopes', await L("document.getElementById('texSize').closest('.f2').hidden && document.getElementById('texDir').hidden && ['len','gap','up','down'].every(k => document.querySelector('#texOpts [data-o=\"' + k + '\"]')) && !document.querySelector('#texOpts [data-o=\"curl\"]') && /loop of plastic/.test(document.getElementById('texNote').textContent)"));
  await click([5, 20, 5]); await wait(2000);
  let p = await part(); i = await info(); let t = await tinfo();
  check('Loops keep the Printer setting they were made for', p.tex[0].method === 'loops' && p.tex[0].lw === 0.4 && p.tex[0].lh === 0.2, JSON.stringify(p.tex[0]));
  check('Loops add hundreds of strands, all joined into one watertight piece', t && t.strands > 500 && i.open === 0 && i.shells === 1 && i.vol > plain.vol, JSON.stringify([t, i]));
  let P = await pts(), out = [], top = 0, below = 0;
  for (let k = 0; k < P.length; k += 3) { const x = P[k], y = P[k + 1], z = P[k + 2]; if (y > 20 + 1e-3) top++; if (y < -1e-3) below++; if (Math.abs(x) > 15.3 && Math.abs(z) < 14) out.push([x, y]); }
  const hs = out.map(([, y]) => +(y / 0.2 % 1).toFixed(3)), onLayers = hs.every(f => near(f, 0.05, 0.002) || near(f, 0.95, 0.002) || near(f, 0, 0.002) || near(f, 1, 0.002));
  check('the strands stick out the sides, nothing on top or under the bed', out.length > 100 && top === 0 && below === 0 && Math.max(...out.map(([x]) => Math.abs(x))) > 17.5 && Math.max(...out.map(([x]) => Math.abs(x))) < 20.5, JSON.stringify([out.length, top, below]));
  check('each strand is just under a layer tall, on the layer\'s middle (0.01 mm in from each layer line)', onLayers, JSON.stringify(hs.slice(0, 12)));
  // the Printer setting sizes new fur
  await page.fill('#prLayer', '0.3'); await page.press('#prLayer', 'Enter'); await click([5, 20, 5]); await wait(2000);
  check('a new fur layer takes the Printer setting of the time', (await part()).tex[0].lh === 0.3 && (await info()).open === 0);
  await page.fill('#prLayer', '0.2'); await page.press('#prLayer', 'Enter');
  // Bridges: strands out to a wall that stands on the bed
  await page.selectOption('#texOpts select[data-o="method"]', 'bridges'); await wait(100);
  check('Bridges show the wall distance', await L("!!document.querySelector('#texOpts [data-o=\"wall\"]') && /take the wall off/.test(document.getElementById('texNote').textContent)"));
  await click([5, 20, 5]); await wait(2500);
  i = await info(); P = await pts(); let wallFoot = 0, far = 0;
  for (let k = 0; k < P.length; k += 3) { const x = P[k], y = P[k + 1]; if (x > 20.5 && x < 22.5 && y < 1e-3) wallFoot++; if (Math.abs(x) > 22.6 || Math.abs(P[k + 2]) > 22.6) far++; }
  check('Bridges: one piece, with a wall 6 mm out standing on the bed and the strands reaching it', i.open === 0 && i.shells === 1 && wallFoot > 0 && far === 0 && (await tinfo()).strands > 500, JSON.stringify([i, wallFoot, far]));
  // brushed loops: only where brushed; the eraser takes strands away
  await reset(); await L("__lloyd.setTool('brush'); __lloyd.setView('front'); __lloyd.st.paint.r = 3"); await wait(200);
  await page.selectOption('#texOpts select[data-o="method"]', 'loops'); await wait(50);
  await at([-10, 10, 15]); await page.mouse.down(); for (let k = 1; k <= 8; k++) await at([-10 + k * 2.5, 10, 15]); await page.mouse.up(); await wait(2000);
  t = await tinfo(); P = await pts(); let off = 0;
  for (let k = 0; k < P.length; k += 3) if (P[k + 2] > 15.3 && Math.abs(P[k + 1] - 10) > 4.5) off++;
  check('brushed loops grow only along the stroke', t && t.strands > 10 && t.strands < 200 && off === 0 && (await info()).open === 0, JSON.stringify([t, off]));
  const before = t.strands; await page.check('#texErase');
  await at([-10, 10, 15]); await page.mouse.down(); for (let k = 1; k <= 4; k++) await at([-10 + k * 2.5, 10, 15]); await page.mouse.up(); await wait(2000);
  check('the eraser takes strands away', (await tinfo()).strands < before, `${before} -> ${(await tinfo()).strands}`);
  await page.uncheck('#texErase');
  // warning
  await page.fill('#texOpts [data-o="gap"]', '0.6'); await page.dispatchEvent('#texOpts [data-o="gap"]', 'change'); await wait(100);
  check('the panel warns when strands are too close', await L("/run into each other/.test(document.getElementById('texWarn').textContent)"));
  await page.fill('#texOpts [data-o="gap"]', '1.1'); await page.dispatchEvent('#texOpts [data-o="gap"]', 'change');
  await page.click('#pmColour'); await L("__lloyd.setTool('select'); __lloyd.st.texture.on = false");
};
