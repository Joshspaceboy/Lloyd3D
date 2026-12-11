// Modeling tool fixes: nothing is left half-drawn when switching tools (the model is finished, or dropped when it
// can't make a surface; the Line tool likewise); drawn models and lines delete easily with the Select tool (Delete on a
// face or edge removes the part; deleting points that leave too few removes the part); E lifts the point being placed
// off the surface (Shift+E lowers it) and adds no point
export default async ({ page, L, wait, click, parts, check }) => {
  const st = k => L(`JSON.stringify(__lloyd.st.${k})`).then(v => v === undefined ? undefined : JSON.parse(v));
  const last = () => L('JSON.stringify(__lloyd.doc().parts.at(-1))').then(JSON.parse);
  const toast = () => L("document.getElementById('toast').textContent");
  await L("(() => { const d = __lloyd.doc(); d.parts = []; d.nextId = 1; })()");
  await L("__lloyd.setView('top'); __lloyd.st.snap = true; __lloyd.st.snapParts = false; __lloyd.setTool('modeling'); __lloyd.redraw()"); await wait(300);
  // two connected lines (one row of 3 points), Enter, Enter: it can't finish yet, and says Esc drops it
  const n0 = await parts();
  for (const p of [[-30, 0, 0], [0, 0, -15], [30, 0, 0]]) await click(p);
  await page.keyboard.press('Enter'); await page.keyboard.press('Enter'); await wait(150);
  check('a single row can\'t be finished, and the message says Esc drops it', (await parts()) === n0 && /Esc drops it/.test(await toast()));
  await page.keyboard.press('Digit1'); await wait(300);
  check('switching tools drops a model that can\'t make a surface: no draft, nothing left on screen', (await st('modelDraft')) === null && (await L('__lloyd.ghostShown()')) === 0 && (await parts()) === n0 && /Unfinished model dropped/.test(await toast()));
  // a model that can make a surface is finished when you switch tools
  await L("__lloyd.setTool('modeling')"); await wait(100);
  for (const p of [[-30, 0, 0], [30, 0, 0]]) await click(p); await page.keyboard.press('Enter');
  for (const p of [[-30, 0, -20], [30, 0, -20]]) await click(p);
  await page.keyboard.press('Digit1'); await wait(500);
  const m = await last();
  check('switching tools finishes a model that can make a surface', (await parts()) === n0 + 1 && m.type === 'model' && m.rows.length === 2 && (await st('modelDraft')) === null, JSON.stringify([n0, await parts(), m, await toast(), await st('modelDraft')]).slice(0, 400));
  // the Line tool too: one point is dropped, two or more are finished
  await L("__lloyd.setTool('line')"); await wait(100); await click([-30, 0, 20]); await page.keyboard.press('Digit1'); await wait(300);
  check('switching away from the Line tool drops a single point', (await st('lineDraft')) === null && (await parts()) === n0 + 1 && (await L('__lloyd.ghostShown()')) === 0);
  await L("__lloyd.setTool('line')"); await wait(100); await click([-30, 0, 20]); await click([30, 0, 20]); await page.keyboard.press('Digit1'); await wait(400);
  check('…and finishes a line of two points', (await parts()) === n0 + 2 && (await last()).type === 'line' && (await st('lineDraft')) === null);
  // Delete with the Select tool: a face of the model picked → the model goes
  await L(`__lloyd.setTool('select'); __lloyd.st.comps = [{ pid: ${m.id}, k: 'f', i: 0 }]; __lloyd.st.selSet.clear()`); await wait(100);
  await page.keyboard.press('Delete'); await wait(300);
  check('Delete on a picked face removes the whole model', (await parts()) === n0 + 1 && !(await L(`!!__lloyd.doc().parts.find(p => p.id === ${m.id})`)));
  await page.keyboard.press('z'); await wait(300);
  check('undo brings it back', (await L(`!!__lloyd.doc().parts.find(p => p.id === ${m.id})`)));
  // deleting a corner point of a 2 × 2 model leaves a row of one point: the model is removed instead of refusing
  await L(`__lloyd.st.comps = [{ pid: ${m.id}, k: 'v', i: 0 }]; __lloyd.st.selSet.clear()`); await wait(100);
  await page.keyboard.press('Delete'); await wait(300);
  check('deleting a point that leaves too few removes the model (and says undo brings it back)', !(await L(`!!__lloyd.doc().parts.find(p => p.id === ${m.id})`)) && /removed.*undo/.test(await toast()), await toast());
  await page.keyboard.press('z'); await wait(300);
  // E in the Modeling tool: lifts the point being placed, adds nothing
  await L("__lloyd.setTool('modeling')"); await wait(100);
  await page.keyboard.press('e'); await page.keyboard.press('e'); await wait(100);
  const lift = await L('__lloyd.st.modeling.lift');
  check('E lifts the point before anything is drawn, without adding a point', lift > 0 && (await st('modelDraft')) === null);
  check('the tool shows how high', /up/.test(await L("document.getElementById('hTool') ? document.getElementById('hTool').textContent : document.body.textContent")));
  await click([-20, 0, 30]);
  check('the point goes that far off the surface under it', JSON.stringify(await L('__lloyd.st.modelDraft.rows[0][0]')) === JSON.stringify([-20, lift, 30]), JSON.stringify([lift, await L('__lloyd.st.modelDraft.rows[0][0]')]));
  check('the ghost shows a stem down to the surface', (await L('__lloyd.ghostShown()')) > 0);
  await page.keyboard.press('Shift+E'); await wait(100);
  check('Shift+E lowers it', (await L('__lloyd.st.modeling.lift')) < lift && (await L('__lloyd.st.modelDraft.rows[0].length')) === 1);
  await page.keyboard.press('Escape'); await L('__lloyd.st.modeling.lift = 0');
};
