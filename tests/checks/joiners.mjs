// Joiners (Shape tool > Joiner): a dovetail tail and its slot, a press-fit pin and its hole, a snap-fit hook and its
// slot, a living hinge; holes grow by the printer fit (a pin's by a quarter of it); the narrow neck always at the face.
export default async ({ page, L, wait, click, addPart, check }) => {
  await L("(() => { const d = __lloyd.doc(); d.parts = []; d.nextId = 1; __lloyd.redraw(); })()");
  const A = await addPart({ type: 'box', kind: 'solid', p: [-30, 5, 0], s: [40, 10, 40], color: 0 }), B = await addPart({ type: 'box', kind: 'solid', p: [30, 5, 0], s: [40, 10, 40], color: 1 });
  await wait(300); await L("__lloyd.setView('top'); __lloyd.setTool('shape'); __lloyd.st.snap = false; __lloyd.st.hole = false"); await L("__lloyd.ops.selectNone ? 0 : 0");
  await page.click('#shapePick .shp[data-s="joiner"]'); await wait(100);
  check('the Shape tool has Joiner with four kinds', (await L("document.getElementById('joK').options.length")) === 4 && !(await L("document.getElementById('joShapeF').hidden")));
  const last = () => L('JSON.stringify(__lloyd.doc().parts.at(-1))').then(JSON.parse), info = async id => { await wait(350); return L(`JSON.stringify(__lloyd.solidInfo(${id}))`).then(JSON.parse); };
  const widthAt = (id, top) => L(`(() => { const a = __lloyd.partGeo(${id}).attributes.position; let y0 = Infinity, y1 = -Infinity; for (let i = 0; i < a.count; i++) { y0 = Math.min(y0, a.getY(i)); y1 = Math.max(y1, a.getY(i)); } const y = ${top} ? y1 : y0; let x0 = Infinity, x1 = -Infinity; for (let i = 0; i < a.count; i++) if (Math.abs(a.getY(i) - y) < 1e-3) { x0 = Math.min(x0, a.getX(i)); x1 = Math.max(x1, a.getX(i)); } return x1 - x0; })()`);
  const c15 = Math.cos(Math.PI / 12), t15 = Math.tan(Math.PI / 12); // the slot's sides move out by the fit square to themselves
  const neck = 12 - 2 * 6 * Math.tan(Math.PI / 12), trap = (neck + 12) / 2 * 6;
  await click([-30, 10, 0]); await wait(300); let p = await last(); let r = await info(p.id);
  check('a dovetail tail stands on the face: 12 × 6 × 20, 15° sides', p.type === 'joiner' && p.jk === 'dove' && p.kind === 'solid' && Math.abs(p.p[1] - 13) < 1e-3 && Math.abs(r.vol - trap * 20) < 0.5 && r.open === 0, JSON.stringify([p, r]));
  check('…its narrow neck on the face, the wide end out', Math.abs(await widthAt(p.id, false) - neck) < 0.01 && Math.abs(await widthAt(p.id, true) - 12) < 0.01);
  await L("__lloyd.st.hole = true"); await click([30, 10, 0]); await wait(300); p = await last(); const fit = await L('__lloyd.prefs.fit');
  check('in Carve mode its slot: a hole with the neck at the face, wider by the fit', p.kind === 'hole' && Math.abs(p.p[1] + p.s[1] / 2 - 10) < 1e-3 && Math.abs(await widthAt(p.id, true) - (neck + 2 * fit * (1 / c15 - t15))) < 0.03 && Math.abs(await widthAt(p.id, false) - (12 + 2 * fit * (1 / c15 + t15))) < 0.03, JSON.stringify([p, await widthAt(p.id, true), await widthAt(p.id, false)]));
  r = await info(B); check('…cut into the other part', r.vol < 16000 - trap * 20 && r.vol > 16000 - (trap + 12) * 21 && r.open === 0, String(r.vol));
  // a press-fit pin and its hole
  await L("__lloyd.st.hole = false"); await page.selectOption('#joK', 'pin'); await wait(100);
  await click([-40, 10, 10]); await wait(300); p = await last(); r = await info(p.id);
  check('a pin Ø5 × 10 with chamfered ends', p.jk === 'pin' && p.s[0] === 5 && r.vol < Math.PI * 6.25 * 10 && r.vol > Math.PI * 6.25 * 10 * 0.95 && r.open === 0, JSON.stringify([p.s, r.vol]));
  await L("__lloyd.st.hole = true"); await click([40, 10, 10]); await wait(300); p = await last();
  check('its hole is a quarter of the fit wider: a press fit', Math.abs((await widthAt(p.id, false)) - (5 + fit / 2)) < 0.05, String(await widthAt(p.id, false)));
  // snap hook and living hinge
  await L("__lloyd.st.hole = false"); await page.selectOption('#joK', 'snap'); await wait(100);
  check('the snap hook has a beam setting', !(await L("document.getElementById('joTL').hidden")) && (await L("document.getElementById('joTT').textContent")).startsWith('Beam'));
  await click([-20, 10, -10]); await wait(300); p = await last(); r = await info(p.id);
  check('a snap hook: a 1.6 mm beam with a lip and lead-in', p.jk === 'snap' && p.t === 1.6 && Math.abs(r.vol - (1.6 * 12 + 1) * 6) < 0.3 && r.open === 0, JSON.stringify([p, r]));
  await page.selectOption('#joK', 'hinge'); await wait(100); await click([-45, 10, -12]); await wait(300); p = await last(); r = await info(p.id);
  check('a living hinge: two pads and a 0.5 mm web', p.jk === 'hinge' && p.t === 0.5 && Math.abs(r.vol - (16 - 6) * 20) < 0.3 && r.open === 0, JSON.stringify([p, r]));
  check('it is named for its kind', /Living hinge/.test(await L("document.getElementById('partTitle').textContent")));
  await L("__lloyd.st.hole = false; __lloyd.st.dims.joiner = { jk: 'dove', s: [12, 6, 20], t: 1.6, turn: 0 }; __lloyd.setTool('select')");
};
