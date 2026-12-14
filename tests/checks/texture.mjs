// 3D texture painting, step 1: the Colour / Texture switch in the Paint slot; Bucket puts a texture on the whole part,
// Face on one face, right click takes it off or smooths a face; the textured surface stays one watertight piece, the
// bottom stays flat, sharp edges stay put, holes stay smooth; Raise / Sink; Light preview; printer checks; saved with
// the model; undo
export default async ({ page, L, wait, click, select, check }) => {
  const near = (a, b, e = 0.02) => Math.abs(a - b) < e;
  const info = () => L('JSON.stringify(__lloyd.solidInfo(1))').then(JSON.parse);
  const tinfo = () => L('JSON.stringify((__lloyd.geomCache(1) || {}).texInfo || null)').then(JSON.parse);
  const part = () => L('JSON.stringify(__lloyd.doc().parts.find(p => p.id === 1))').then(JSON.parse);
  // the drawn surface's points (world)
  const pts = () => L('JSON.stringify(Array.from(__lloyd.geomCache(1).geo.attributes.position.array).map(v => Math.round(v * 1000) / 1000))').then(JSON.parse);
  await L(`(() => { const d = __lloyd.doc(); d.parts = [{ id: 1, type: 'box', kind: 'solid', p: [0, 10, 0], s: [30, 20, 30], color: 0, parent: null }, { id: 2, type: 'cyl', kind: 'hole', p: [0, 10, 0], d: 6, h: 20, axis: 'y', parent: 1 }]; d.nextId = 3; __lloyd.st.snapParts = false; __lloyd.st.texLight = false; __lloyd.redraw(); })()`);
  await L("__lloyd.setTool('paint'); __lloyd.setView('top')"); await wait(300);
  const plain = await info();
  check('the Paint slot has a Colour / Texture switch, on Colour at first', await L("!document.getElementById('pmRow').hidden && document.getElementById('pmColour').classList.contains('on') && document.getElementById('texF').hidden"));
  await page.click('#pmTex'); await wait(150);
  check('Texture shows the texture panel and hides the colour fill settings', await L("!document.getElementById('texF').hidden && document.getElementById('fillRow').hidden && document.querySelectorAll('#texPick button').length === 13"));
  await page.click('#texPick button[data-t="stone"]'); await wait(100);
  check('picking Stone shows its sizes and Sink', (await L("document.getElementById('texSize').value")) === '7' && await L("document.querySelector('#texDir button[data-v=\"sink\"]').classList.contains('on')") && (await L("document.querySelectorAll('#texOpts input').length")) === 3);
  // Bucket: the whole part
  await click([8, 20, 8]); await wait(1500);
  let p = await part(), i = await info(), t = await tinfo();
  check('Bucket puts the texture on the whole part', p.tex && p.tex.length === 1 && p.tex[0].t === 'whole' && p.tex[0].type === 'stone' && p.tex[0].size === 7 && p.tex[0].dir === 'sink', JSON.stringify(p.tex));
  check('the textured surface is one watertight piece, finely split', i.open === 0 && i.shells === 1 && t && t.tris > 10000 && i.tris === t.tris, JSON.stringify([i, t]));
  check('Sink cuts in: the part loses a little volume', i.vol < plain.vol - 50 && i.vol > plain.vol * 0.8, `${plain.vol} -> ${i.vol}`);
  let P = await pts(), ys = [], holeR = [], sideX = [], ymin = Infinity, ymax = -Infinity, corner = false;
  for (let k = 0; k < P.length; k += 3) {
    const x = P[k], y = P[k + 1], z = P[k + 2], r = Math.hypot(x, z); ymin = Math.min(ymin, y); ymax = Math.max(ymax, y);
    if (y < 0.5 && Math.abs(x) < 13 && Math.abs(z) < 13) ys.push(y); if (r < 4.5 && y > 3 && y < 17) holeR.push(r); if (near(x, 15, 0.001) && near(y, 20, 0.001) && near(z, 15, 0.001)) corner = true;
  }
  check('the bottom stays flat on the bed (faces turned down are left smooth)', ymin > -1e-3 && ys.every(y => Math.abs(y) < 1e-3), `${ymin} ${ys.length}`);
  check('the sharp edges stay put: corners where they were, nothing above the top', corner && ymax < 20 + 1e-3);
  check('the hole stays smooth (no texture on its wall)', holeR.length > 20 && holeR.every(r => near(r, holeR[0], 0.03)), JSON.stringify([Math.min(...holeR), Math.max(...holeR)]));
  // Raise
  await page.click('#texDir button[data-v="raise"]'); await click([8, 20, 8]); await wait(1500);
  i = await info(); P = await pts(); let top = -Infinity; for (let k = 1; k < P.length; k += 3) top = Math.max(top, P[k]);
  check('Raise stands it out: the part grows', (await part()).tex[0].dir === 'raise' && i.vol > plain.vol + 50 && top > 20.3 && i.open === 0, JSON.stringify([i, top]));
  // Face: a different texture on one side face
  await L("__lloyd.setTool('face'); __lloyd.setView('right')"); await wait(300);
  await page.click('#texPick button[data-t="indent"]'); await click([15, 10, -6]); await wait(1500);
  p = await part(); i = await info();
  check('Face puts a texture on one face, over the whole-part one', p.tex.length === 2 && p.tex[1].t === 'face' && p.tex[1].type === 'indent' && Array.isArray(p.tex[1].at) && i.open === 0, JSON.stringify(p.tex[1]));
  // right click: that face smoothed
  await click([15, 10, -6], 'right'); await wait(1500);
  P = await pts(); let flat = true;
  for (let k = 0; k < P.length; k += 3) { const x = P[k], y = P[k + 1], z = P[k + 2]; if (x > 14 && y > 4 && y < 16 && Math.abs(z) < 11) flat = flat && near(x, 15, 1e-3); }
  check('right click with Face smooths that face', (await part()).tex.at(-1).type === 'none' && flat && (await info()).open === 0);
  // Light preview: coarser while working
  const full = (await tinfo()).detail; await page.check('#texLight'); await wait(1500);
  check('Light preview draws it coarser (about 0.6 mm)', full === 0.4 && (await tinfo()).detail >= 0.6 && (await info()).open === 0, JSON.stringify([full, await tinfo()]));
  await page.uncheck('#texLight'); await wait(800);
  // the part panel
  await L("__lloyd.setTool('select')"); await select([1]); await wait(300);
  check('the part panel names its textures and the triangle count', await L("!document.getElementById('pTexF').hidden && /Stone \\(whole part\\).*Indent \\(one face\\).*triangles/.test(document.getElementById('pTexT').textContent)"), await L("document.getElementById('pTexT').textContent"));
  // saved with the model
  const pj = JSON.parse(await L('__lloyd.projectJson()'));
  check('textures are saved with the model (settings only, no mesh)', pj.doc.parts.find(q => q.id === 1).tex.length === 3 && JSON.stringify(pj.doc.parts.find(q => q.id === 1).tex).length < 1000);
  // Remove texture, undo
  await page.click('#pTexOff'); await wait(800);
  check('Remove texture takes it all off', !(await part()).tex && near((await info()).vol, plain.vol, 1) && (await info()).tris === plain.tris);
  await page.keyboard.press('z'); await wait(1500);
  check('undo puts it back', (await part()).tex.length === 3 && (await info()).open === 0);
  // Bucket right click takes the texture off
  await select([]); await L("__lloyd.setTool('paint'); __lloyd.setView('top')"); await wait(300); await click([8, 20, 8], 'right'); await wait(800);
  check('right click with Bucket takes the texture off', !(await part()).tex);
  // printer checks
  await page.fill('#prLayer', '0.3'); await page.press('#prLayer', 'Enter'); await page.fill('#texDepth', '0.2'); await page.press('#texDepth', 'Enter'); await wait(150);
  check('the panel warns when the depth is under one layer', await L("!document.getElementById('texWarn').hidden && /under one layer/.test(document.getElementById('texWarn').textContent)"));
  await page.fill('#prLayer', '0.2'); await page.press('#prLayer', 'Enter');
  // Brush in Texture mode puts texture down, not colour (strokes are checked in texbrush.mjs)
  await L("__lloyd.setTool('brush')"); await wait(200); await click([8, 20, 8]); await wait(1500);
  check('Brush in Texture mode puts down texture, not colour', !(await part()).paint && (await part()).tex && (await part()).tex[0].t === 'stroke');
  await page.click('#pmColour'); await L("__lloyd.setTool('select')");
};
