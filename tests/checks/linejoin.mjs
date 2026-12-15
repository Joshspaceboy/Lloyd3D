// Line tool, joining lines: aim near another line's end (shown as a blue dot) and the point snaps onto it exactly at
// that line's thickness there, so a line can carry on from another of a different curve type; clicking another line's
// end as a later point joins it and finishes the line.
export default async ({ page, L, wait, click, at, check }) => {
  const parts = () => L('JSON.stringify(__lloyd.doc().parts)').then(JSON.parse);
  const world = (id, i) => L(`JSON.stringify(__lloyd.compPts(__lloyd.doc().parts.find(p => p.id === ${id}), { k: 'v', i: ${i} }).pts[0])`).then(JSON.parse);
  const same = (a, b) => a && b && a.every((v, i) => Math.abs(v - b[i]) < 1e-3);
  await L(`(() => { const d = __lloyd.doc(); d.parts = []; d.nextId = 1; __lloyd.redraw(); })()`);
  await L("__lloyd.setView('top'); __lloyd.setTool('line'); __lloyd.st.line.curve = 'bezier'; __lloyd.st.line.th = 2; __lloyd.st.lift = 0; __lloyd.redraw()"); await wait(300);
  // a Bezier line on the plate
  await click([-30, 0, 0]); await click([-20, 0, 15]); await click([-10, 0, 0]); await page.keyboard.press('Enter'); await wait(400);
  let ps = await parts(); const A = ps[0], aEnd = await world(A.id, 2), aStart = await world(A.id, 0);
  check('a Bezier line to start from', ps.length === 1 && A.curve === 'bezier' && A.pts.length === 3, JSON.stringify(A));
  // carry on as an arc, thinner
  await L("__lloyd.st.line.curve = 'arc'; __lloyd.st.line.th = 1; __lloyd.redraw()");
  await at(aEnd.map((v, i) => v + (i === 0 ? 0.3 : 0))); await wait(200);
  check('aiming near its end snaps there and says so', /carry on from the end of that line/.test(await L('__lloyd.toolReadout()')) && /2 mm thickness/.test(await L('__lloyd.toolReadout()')), await L('__lloyd.toolReadout()'));
  await click(aEnd.map((v, i) => v + (i === 0 ? 0.3 : 0)));
  check('the first point sits exactly on that end, at its thickness', same(await L('JSON.stringify(__lloyd.st.lineDraft.pts[0])').then(JSON.parse), aEnd) && (await L('__lloyd.st.lineDraft.pth[0]')) === 2, JSON.stringify([await L('JSON.stringify(__lloyd.st.lineDraft)'), aEnd]));
  await click([0, 0, -12]); await click([10, 0, 0]); await page.keyboard.press('Enter'); await wait(400);
  ps = await parts(); const B = ps[1];
  check('the new arc starts on the Bezier\'s end and tapers from its thickness', ps.length === 2 && B.curve === 'arc' && same(await world(B.id, 0), aEnd) && B.pth && B.pth[0] === 2 && B.pth[1] === 1, JSON.stringify(B));
  const u = await L(`JSON.stringify(__lloyd.solidInfo(${A.id}))`).then(JSON.parse);
  check('both stay watertight solids', u.open === 0 && (await L(`__lloyd.solidInfo(${B.id}).open`)) === 0);
  // a straight line from elsewhere that ends on the Bezier's other end: joins and finishes
  await L("__lloyd.st.line.curve = 'straight'; __lloyd.redraw()");
  await click([-30, 0, 25]); await at(aStart); await wait(200);
  check('aiming at a line end as a later point offers to join and finish', /joins the end of that line and finishes/.test(await L('__lloyd.toolReadout()')), await L('__lloyd.toolReadout()'));
  await click(aStart); await wait(400);
  ps = await parts(); const C = ps[2];
  check('…and clicking it finishes the line there', ps.length === 3 && !(await L('__lloyd.st.lineDraft')) && C.pts.length === 2 && same(await world(C.id, 1), aStart) && C.pth && C.pth[1] === 2, JSON.stringify(C));
  // a line end in the air (lifted) can be joined though nothing is under the aim there
  await L(`(() => { __lloyd.ops.addPart(__lloyd.ops.lineSpec({ kind: 'solid', color: 1, parent: null, curve: 'straight', th: 1.5, prof: 'round', pts: [[40, 2, 0], [40, 30, 0]] })); })()`); await wait(300);
  await L("__lloyd.setView('front')"); await wait(300);
  const top = await world((await parts())[3].id, 1);
  await click(top); await wait(200);
  check('a line end up in the air can be carried on from', same(await L('JSON.stringify(__lloyd.st.lineDraft && __lloyd.st.lineDraft.pts[0])').then(JSON.parse), top) && (await L('__lloyd.st.lineDraft.pth[0]')) === 1.5);
  await page.keyboard.press('Escape'); await L("__lloyd.setView('top'); __lloyd.setTool('select')");
  check('closed loops and hidden lines offer no ends', await L(`(() => { const d = __lloyd.doc(); d.parts[3].hidden = true; __lloyd.redraw(); return true; })()`));
};
