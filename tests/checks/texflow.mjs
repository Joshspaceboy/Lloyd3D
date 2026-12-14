// 3D texture painting, step 3: the textures that lie along a flow (Scales, Feathers, Wood grain, Bark, Knurling) and
// Brick; Flow (an axis of the part, or out from the clicked point); the Comb; their settings and printer checks
export default async ({ page, L, wait, at, click, select, check }) => {
  const near = (a, b, e = 0.05) => Math.abs(a - b) < e;
  // textures build in the background: wait until the part's texture is back
  const waitBuilt = async () => { const t = Date.now(); while (Date.now() - t < 10000) { if (!(await L('__lloyd.texBusy() || (__lloyd.geomCache(1) || {}).pending'))) return; await wait(50); } };
  const setTex = async (tex, shape = "type: 'box', s: [30, 20, 30]") => { await L(`(() => { const d = __lloyd.doc(); d.parts = [{ id: 1, ${shape}, kind: 'solid', p: [0, 10, 0], color: 0, parent: null, tex: ${JSON.stringify(tex)} }]; d.nextId = 2; __lloyd.redraw(); })()`); await waitBuilt(); };
  const info = () => L('JSON.stringify(__lloyd.solidInfo(1))').then(JSON.parse);
  const pts = () => L('JSON.stringify(Array.from(__lloyd.geomCache(1).geo.attributes.position.array).map(v => Math.round(v * 1000) / 1000))').then(JSON.parse);
  const sig = P => { let s = 0; for (let k = 0; k < P.length; k++) s += P[k] * ((k % 7) + 1); return s; }; // a fingerprint of the surface
  await L("__lloyd.st.snapParts = false; __lloyd.st.texLight = false");
  // every new texture builds one watertight piece and changes the surface
  await setTex([]); const plain = await info();
  for (const [type, o] of [['scales', { size: 4, depth: 0.8, dir: 'raise' }], ['feathers', { size: 5, depth: 0.8, dir: 'raise', len: 2.5, barbs: 0.8 }], ['wood', { size: 1.6, depth: 0.35, dir: 'sink' }], ['bark', { size: 5, depth: 1.5, dir: 'raise' }], ['brick', { size: 12, depth: 0.8, dir: 'sink', bh: 5, mortar: 1 }], ['knurl', { size: 1.6, depth: 0.5, dir: 'sink', kind: 'diamond', angle: 30 }]]) {
    await setTex([{ t: 'whole', type, seed: 0, detail: 0.4, flow: 'down', ...o }]); const i = await info();
    check(`${type}: one watertight textured piece`, i.open === 0 && i.shells === 1 && i.tris > 50000 && Math.abs(i.vol - plain.vol) > 20, JSON.stringify(i));
  }
  // flow: the same scales lying down and lying up differ
  const sc = { t: 'whole', type: 'scales', size: 4, depth: 0.8, dir: 'raise', seed: 0, detail: 0.4 };
  await setTex([{ ...sc, flow: 'down' }]); const down = sig(await pts());
  await setTex([{ ...sc, flow: 'up' }]); const up = sig(await pts());
  await setTex([{ ...sc, flow: 'point', fat: [0, 10, 0] }]); const pt = sig(await pts());
  check('Flow changes which way scales lie (down, up, out from a point)', Math.abs(down - up) > 1 && Math.abs(down - pt) > 1 && (await info()).open === 0);
  // brick: mortar lines level with the part, every brick height; bricks flush between them (on the +X side)
  await setTex([{ t: 'whole', type: 'brick', size: 12, depth: 0.8, dir: 'sink', bh: 5, mortar: 1, bond: 'running', rough: 0, seed: 0, detail: 0.3 }]);
  let P = await pts(), mortar = [], brick = [];
  for (let k = 0; k < P.length; k += 3) { const x = P[k], y = P[k + 1], z = P[k + 2]; if (x < 14 || Math.abs(z) > 12) continue; if (Math.abs(y - 15) < 0.15) mortar.push(x); if (Math.abs(y - 12.5) < 0.3 && Math.abs(z - 6) < 1) brick.push(x); }
  check('brick: mortar sunk along each course line, bricks flush between', mortar.length > 20 && mortar.every(x => x < 15 - 0.6) && brick.length > 3 && brick.every(x => near(x, 15, 0.02)), JSON.stringify([mortar.length, Math.max(...mortar), brick.length, Math.min(...brick)]));
  // knurling on a cylinder: diamond and straight differ, both closed
  const cyl = "type: 'cyl', d: 20, h: 24, axis: 'y'";
  await setTex([{ t: 'whole', type: 'knurl', size: 1.6, depth: 0.5, dir: 'sink', kind: 'diamond', angle: 30, flow: 'down', seed: 0, detail: 0.35 }], cyl); const kd = sig(await pts()), ki = await info();
  await setTex([{ t: 'whole', type: 'knurl', size: 1.6, depth: 0.5, dir: 'sink', kind: 'straight', angle: 30, flow: 'down', seed: 0, detail: 0.35 }], cyl);
  check('knurling: diamond and straight both print as one piece and differ', ki.open === 0 && (await info()).open === 0 && Math.abs(kd - sig(await pts())) > 1);
  // the panel: eleven textures; Flow for those that lie along one; settings with choices
  await setTex([]); await L("__lloyd.setTool('paint'); __lloyd.setView('top')"); await wait(200);
  await page.click('#pmTex'); await page.click('#texPick button[data-t="scales"]'); await wait(100);
  check('thirteen textures to pick; Scales shows Flow and a Shape choice', (await L("document.querySelectorAll('#texPick button').length")) === 13 && await L("!document.getElementById('texFlowF').hidden && document.querySelector('#texOpts select[data-o=\"shape\"]') !== null"));
  await page.click('#texPick button[data-t="brick"]'); await wait(100);
  check('Brick has no Flow (courses stay level) and offers a bond', await L("document.getElementById('texFlowF').hidden && document.querySelector('#texOpts select[data-o=\"bond\"]') !== null"));
  await page.click('#texPick button[data-t="knurl"]'); await wait(100);
  check('Knurling winds round an axis, so "out from a point" is off for it', await L("!document.getElementById('texFlowF').hidden && document.querySelector('#texFlow option[value=\"point\"]').disabled"));
  await page.fill('#texSize', '0.6'); await page.press('#texSize', 'Enter'); await wait(100);
  check('the panel warns when knurl lines are closer than two printed lines', await L("/merge/.test(document.getElementById('texWarn').textContent)"));
  // Bucket with flow out from the click: the click is recorded as the flow's start
  await page.click('#texPick button[data-t="scales"]'); await page.selectOption('#texFlow', 'point'); await click([5, 20, 5]); await wait(1500);
  let p = await L('JSON.stringify(__lloyd.doc().parts[0].tex)').then(JSON.parse);
  check('Bucket with "out from where you click" keeps the click as the flow start', p[0].type === 'scales' && p[0].flow === 'point' && near(p[0].fat[0], 5, 0.5) && near(p[0].fat[2], 5, 0.5), JSON.stringify(p[0]).slice(0, 200));
  // the Comb: a comb stroke turns the scales under it, and only there
  await page.selectOption('#texFlow', 'down'); await click([0, 20, 0]); await wait(1500);
  const before = await pts();
  await L("__lloyd.setTool('brush'); __lloyd.st.paint.r = 3"); await wait(100); await page.check('#texComb'); await wait(50);
  // (on the top face 'down' lies along the normal, so the scales run along +X there: comb them across, along +Z)
  await at([-8, 20, -12]); await page.mouse.down(); for (let k = 1; k <= 8; k++) await at([-8, 20, -12 + k * 2.5]); await page.mouse.up(); await wait(1500);
  p = await L('JSON.stringify(__lloyd.doc().parts[0].tex)').then(JSON.parse); const after = await pts();
  let nearCh = 0, farCh = 0; if (before.length === after.length) for (let k = 0; k < after.length; k += 3) { if (Math.abs(after[k + 1] - before[k + 1]) > 1e-3 && after[k + 1] > 17) { if (Math.abs(after[k] + 8) < 2 && after[k + 2] > -10 && after[k + 2] < 6) nearCh++; else if (Math.abs(after[k] + 8) > 7) farCh++; } }
  check('the Comb adds a comb stroke that turns the texture under it, and only there', p.at(-1).t === 'comb' && !p.at(-1).type && nearCh > 50 && farCh === 0 && (await info()).open === 0, JSON.stringify([before.length, after.length, nearCh, farCh]));
  await page.uncheck('#texComb'); await page.click('#pmColour'); await L("__lloyd.setTool('select'); __lloyd.st.texture.on = false");
};
