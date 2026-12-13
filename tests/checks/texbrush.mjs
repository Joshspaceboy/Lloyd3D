// 3D texture painting, step 2: Brush and Spray put texture down along a stroke (Softness, Strength; one undo step per
// stroke, built when you let go, a trail meanwhile); Spray in scattered patches; the eraser (Erase ticked, or Shift)
// smooths texture away; strokes stay put on the part when it moves; the surface stays one watertight piece
export default async ({ page, L, wait, at, click, select, check }) => {
  const near = (a, b, e = 0.02) => Math.abs(a - b) < e;
  const info = () => L('JSON.stringify(__lloyd.solidInfo(1))').then(JSON.parse);
  const part = () => L('JSON.stringify(__lloyd.doc().parts.find(p => p.id === 1))').then(JSON.parse);
  const pts = () => L('JSON.stringify(Array.from(__lloyd.geomCache(1).geo.attributes.position.array).map(v => Math.round(v * 1000) / 1000))').then(JSON.parse);
  // how many points of the top face are moved, near the stroke line (z ≈ zl) and far from it
  const moved = async (zl, cx = 0) => { const P = await pts(); let n = 0, f = 0; for (let k = 0; k < P.length; k += 3) { const x = P[k] - cx, y = P[k + 1], z = P[k + 2]; if (Math.abs(x) < 16 && Math.abs(P[k + 2]) < 16 && y > 17 && Math.abs(y - 20) > 1e-3) { if (Math.abs(z - zl) < 2) n++; else if (Math.abs(z - zl) > 8) f++; } } return [n, f]; };
  const stroke = async (a, b, n = 10, shift = false) => { if (shift) await page.keyboard.down('Shift'); await at(a); await page.mouse.down(); for (let k = 1; k <= n; k++) await at(a.map((v, i) => v + (b[i] - v) * k / n)); await page.mouse.up(); if (shift) await page.keyboard.up('Shift'); await wait(1500); };
  await L(`(() => { const d = __lloyd.doc(); d.parts = [{ id: 1, type: 'box', kind: 'solid', p: [0, 10, 0], s: [40, 20, 40], color: 0, parent: null }]; d.nextId = 2; __lloyd.st.snapParts = false; __lloyd.st.texLight = false; __lloyd.st.paint.r = 3; __lloyd.redraw(); })()`);
  await L("__lloyd.setTool('brush'); __lloyd.setView('top')"); await wait(300);
  await page.click('#pmTex'); await page.click('#texPick button[data-t="skin"]'); await wait(100);
  check('Brush in Texture mode shows Softness, Strength and Erase, and the brush size', await L("!document.getElementById('texBrushF').hidden && !document.getElementById('texEraseL').hidden && !document.getElementById('brD').closest('[data-for]').hidden && document.getElementById('fillRow').hidden"));
  const plain = await info();
  await stroke([-12, 20, -8], [12, 20, -8]);
  let p = await part(), i = await info(), [n, f] = await moved(-8);
  check('a Brush stroke is one texture layer along the stroke', p.tex && p.tex.length === 1 && p.tex[0].t === 'stroke' && p.tex[0].type === 'skin' && p.tex[0].pts.length >= 6 && p.tex[0].r === 3 && p.tex[0].soft === 0.5 && p.tex[0].str === 1, JSON.stringify(p.tex).slice(0, 200));
  check('the surface moves along the stroke and nowhere far from it', n > 200 && f === 0, `${n} ${f}`);
  check('only round the stroke is split finely; still one watertight piece', i.open === 0 && i.shells === 1 && i.tris > plain.tris && i.tris < 120000, JSON.stringify(i));
  // Strength: half
  await page.fill('#texStr', '50'); await page.press('#texStr', 'Enter'); await stroke([-12, 20, 8], [12, 20, 8]);
  p = await part();
  check('Strength and Softness are kept on the stroke', p.tex.length === 2 && p.tex[1].str === 0.5);
  // undo: one step per stroke
  await page.keyboard.press('z'); await wait(1500);
  check('undo takes back one stroke', (await part()).tex.length === 1);
  // the eraser (Shift) smooths the first stroke's middle
  await page.fill('#texStr', '100'); await page.press('#texStr', 'Enter');
  await stroke([0, 20, -14], [0, 20, -2], 6, true);
  p = await part(); const P = await pts(); let mid = 0;
  for (let k = 0; k < P.length; k += 3) if (Math.abs(P[k]) < 1 && Math.abs(P[k + 2] + 8) < 1.5 && P[k + 1] > 17 && Math.abs(P[k + 1] - 20) > 1e-3) mid++;
  check('Shift-drag erases: the middle of the stroke is smooth again', p.tex.length === 2 && p.tex[1].t === 'erase' && !p.tex[1].type && mid === 0 && (await info()).open === 0, `${mid}`);
  // Erase ticked does the same without Shift
  await page.check('#texErase'); await stroke([-12, 20, -8], [-6, 20, -8], 4);
  check('Erase ticked erases too', (await part()).tex.at(-1).t === 'erase');
  await page.uncheck('#texErase');
  // Spray: patches
  await L("__lloyd.setTool('spray')"); await wait(200); await page.click('#texPick button[data-t="stone"]');
  await stroke([-12, 20, 12], [12, 20, 12], 8);
  p = await part(); const sp = p.tex.at(-1);
  check('Spray puts down a texture layer of scattered patches', sp.t === 'spray' && sp.type === 'stone' && sp.density > 0 && typeof sp.seed === 'number' && (await info()).open === 0, JSON.stringify(sp).slice(0, 160));
  check('Spray in Texture mode hides the colour dot size, keeps density', await L("document.getElementById('spDot').closest('label').hidden && !document.getElementById('spDen').closest('label').hidden && document.getElementById('texEraseL').hidden"));
  // strokes stay put on the part when it moves (own frame)
  const before = await moved(-8); await L('__lloyd.ops.movePartMin(1, 10, -20, 0)'); await wait(1500);
  const after = await moved(-8, 30);
  check('the strokes move with the part', near(after[0], before[0], 40) && after[0] > 200, JSON.stringify([before, after]));
  // the part panel names them
  await L("__lloyd.setTool('select')"); await select([1]); await wait(200);
  check('the part panel names brushed, erased and sprayed layers', await L("/Skin \\(brushed\\).*an erased stroke.*Stone \\(sprayed\\)/.test(document.getElementById('pTexT').textContent)"), await L("document.getElementById('pTexT').textContent"));
  await select([]); await page.click('#pmColour').catch(() => {}); await L("__lloyd.setTool('select'); __lloyd.st.texture.on = false");
};
