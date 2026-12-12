// E means the same everywhere: it lifts the point being placed off the surface (Shift+E lowers it, never below), one
// lift shared by the Line, Modeling and Sketch tools; in the Sketch tool it raises the outline's plane or the next path
// point; with the Select tool, E lifts picked points and Insert adds a point after one
export default async ({ page, L, wait, click, select, check }) => {
  const near = (a, b, e = 0.05) => Math.abs(a - b) < e;
  const last = () => L('JSON.stringify(__lloyd.doc().parts.at(-1))').then(JSON.parse);
  const bb = id => L(`__lloyd.bbox(${id})`);
  await L("(() => { const d = __lloyd.doc(); d.parts = []; d.nextId = 1; })()");
  await L("__lloyd.setView('top'); __lloyd.st.snap = true; __lloyd.st.snapParts = false; __lloyd.st.lift = 0; __lloyd.setTool('line'); __lloyd.redraw()"); await wait(300);
  await page.keyboard.press('e'); await page.keyboard.press('e'); await wait(100);
  const lift = await L('__lloyd.st.lift');
  check('E in the Line tool lifts without anything drawn (no point added)', lift > 0 && (await L('__lloyd.st.lineDraft')) == null);
  check('the tool label shows the lift', /up$/.test(await L("document.getElementById('hTool') ? document.getElementById('hTool').textContent : ''")) || /mm up/.test(await L('document.body.innerText')));
  await L("__lloyd.setTool('modeling')"); await wait(100);
  check('one lift for every tool: the Modeling tool has it too', (await L('__lloyd.st.lift')) === lift && /up/.test(await L('document.body.innerText')));
  // Sketch: the first corner sets the plane, lifted off the plate; E while drawing raises the whole outline
  await L("__lloyd.setTool('sketch'); __lloyd.st.sketch.mode = 'pull'; __lloyd.st.sketch.h = 10"); await wait(100);
  await click([-10, 0, -10]); await wait(100);
  let d = await L('JSON.stringify(__lloyd.st.sketchDraft)').then(JSON.parse);
  check('the Sketch tool\'s outline starts lifted off the plate', near(d.o[1], lift) && near(d.at[1], 0), JSON.stringify(d));
  await page.keyboard.press('e'); await wait(100); d = await L('JSON.stringify(__lloyd.st.sketchDraft)').then(JSON.parse);
  const lift2 = await L('__lloyd.st.lift');
  check('E while drawing the outline raises its plane', lift2 > lift && near(d.o[1], lift2) && d.pts.length === 1, JSON.stringify(d));
  for (const w of [[10, 0, -10], [10, 0, 10], [-10, 0, 10]]) await click(w);
  await page.keyboard.press('Enter'); await page.keyboard.press('Enter'); await wait(500);
  const sk = await last(), sb = await bb(sk.id);
  check('the pulled solid starts at the lifted plane', sk.type === 'extrude' && near(sb.min[1], lift2) && near(sb.max[1], lift2 + 10), JSON.stringify(sb));
  for (let k = 0; k < 6; k++) await page.keyboard.press('Shift+E');
  check('Shift+E lowers it, never below the surface', (await L('__lloyd.st.lift')) === 0);
  // Select tool: E lifts picked points, Shift+E lowers them, Insert adds a point after one
  await L("__lloyd.setTool('line')"); await click([-20, 0, 20]); await click([20, 0, 20]); await page.keyboard.press('Enter'); await wait(300);
  const ln = await last(); const y0 = ln.pts[1][1] + ln.p[1];
  await L(`__lloyd.setTool('select'); __lloyd.st.selSet.clear(); __lloyd.st.comps = [{ pid: ${ln.id}, k: 'v', i: 1 }]; __lloyd.redraw()`); await wait(150);
  await page.keyboard.press('e'); await wait(200);
  let q = await last(); const y1 = q.pts[1][1] + q.p[1];
  check('E with the Select tool lifts a picked point and adds none', q.pts.length === 2 && y1 > y0 && near(q.pts[0][1] + q.p[1], ln.pts[0][1] + ln.p[1]), JSON.stringify([y0, y1]));
  await page.keyboard.press('Shift+E'); await wait(200); q = await last();
  check('Shift+E lowers it again', near(q.pts[1][1] + q.p[1], y0));
  check('the panel offers Add point after', await L("!document.getElementById('ptAddF').hidden"));
  await page.keyboard.press('Insert'); await wait(200); q = await last();
  check('Insert adds a point after the picked one', q.pts.length === 3);
  await page.click('#ptAdd'); await wait(200);
  check('so does the Add point after button', (await last()).pts.length === 4);
  await select([]);
};
