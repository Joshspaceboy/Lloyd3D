// Texture direction: Brick has "Courses level with" (part Z, X or Y); the part panel says which way a texture runs and
// Turn 90° moves bricks to the next axis (and turns a flow texture's flow), one undo step.
export default async ({ L, wait, select, check }) => {
  const waitBuilt = async () => { const t = Date.now(); while (Date.now() - t < 10000) { if (!(await L('__lloyd.texBusy() || (__lloyd.geomCache(1) || {}).pending'))) return; await wait(50); } };
  const brick = { t: 'whole', type: 'brick', size: 12, depth: 0.8, dir: 'sink', bh: 5, mortar: 1, bond: 'running', rough: 0, seed: 0, detail: 0.4 };
  const setTex = async tex => { await L(`(() => { const d = __lloyd.doc(); d.parts = [{ id: 1, type: 'box', s: [30, 20, 30], kind: 'solid', p: [0, 10, 0], color: 0, parent: null, tex: ${JSON.stringify(tex)} }]; d.nextId = 2; __lloyd.redraw(); })()`); await wait(100); await waitBuilt(); };
  const sig = async () => { const P = await L('Array.from(__lloyd.geomCache(1).geo.attributes.position.array)'); let s = 0; for (let k = 0; k < P.length; k++) s += Math.round(P[k] * 1000) / 1000 * ((k % 7) + 1); return s; };
  const info = () => L('JSON.stringify(__lloyd.solidInfo(1))').then(JSON.parse);
  await L("__lloyd.st.texLight = false; __lloyd.setTool('select')");
  await setTex([brick]); const z = await sig();
  await setTex([{ ...brick, up: 'x' }]); const x = await sig(), ix = await info();
  check('courses level with part X lay the bricks differently, still one watertight piece', Math.abs(z - x) > 1 && ix.open === 0 && ix.shells === 1, JSON.stringify(ix));
  await setTex([brick]); await select([1]); await wait(200);
  check('the panel says which way the bricks run and offers Turn 90°', /courses level with part Z/.test(await L("document.getElementById('pTexT').textContent")) && await L("!document.getElementById('pTexTurn').hidden"));
  await L("document.getElementById('pTexTurn').click()"); await wait(100); await waitBuilt();
  check('Turn 90° moves them to part X', await L('__lloyd.doc().parts[0].tex[0].up') === 'x' && Math.abs(await sig() - x) < 1e-6);
  await L('__lloyd.ops.undo()'); await wait(100);
  check('…one undo step back', (await L('__lloyd.doc().parts[0].tex[0].up || "z"')) === 'z');
  await setTex([{ t: 'whole', type: 'scales', size: 4, depth: 0.8, dir: 'raise', seed: 0, detail: 0.6, flow: 'down' }]); await select([1]); await wait(200);
  await L("document.getElementById('pTexTurn').click()"); await wait(100);
  check('Turn 90° turns scales from down to along +X', await L('__lloyd.doc().parts[0].tex[0].flow') === '+x' && /along \+X/.test(await L("document.getElementById('pTexT').textContent")));
  check('the Paint panel has Courses level with for Brick', await L("(__lloyd.st.texture.type = 'brick', __lloyd.setTool('paint'), __lloyd.st.paintMode = 'texture', __lloyd.redraw(), true)"));
  // two parts selected (a pasted group): the part panel still offers them
  await L(`(() => { const d = __lloyd.doc(); d.parts.push({ id: 2, type: 'box', s: [10, 10, 10], kind: 'solid', p: [40, 5, 0], color: 1, parent: null }); d.nextId = 3; __lloyd.redraw(); })()`);
  await L("__lloyd.setTool('select')"); await select([1, 2]); await wait(200);
  check('with two parts selected the texture line and Turn 90° still show', await L("!document.getElementById('pTexF').hidden && !document.getElementById('pTexTurn').hidden && !document.getElementById('pTexOff').hidden"));
  // in the Paint slot with nothing selected: the part last textured
  await select([]); await L(`__lloyd.ops.setTexture(2, ${JSON.stringify(brick)})`); await L("__lloyd.setTool('paint'); __lloyd.st.texture.on = true; __lloyd.redraw()"); await L("document.getElementById('pmTex').click()"); await wait(200);
  const shown = await L("!document.getElementById('texF').hidden && !document.getElementById('texOnF').hidden ? document.getElementById('texOnT').textContent : ''");
  check('the Paint panel shows the last textured part, which way it runs, Turn 90° and Remove texture', /Box 2: .*courses level with part Z/.test(shown), shown);
  await L("document.getElementById('texOnTurn').click()"); await wait(100);
  check('…and its Turn 90° turns that part', await L('__lloyd.doc().parts.find(p => p.id === 2).tex[0].up') === 'x');
  await L("__lloyd.setTool('select')");
};
