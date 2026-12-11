// the coordinate box beside the move arrows: position, plus size and rotation for selected parts, all editable
export default async ({ page, L, wait, part, select, check }) => {
  const shown = id => L(`!document.getElementById('${id}').hidden`), val = id => L(`document.getElementById('${id}').value`);
  await L("__lloyd.setView('top'); __lloyd.setTool('move')"); await select([6]); await wait(200);
  check('the coordinate box is smaller than before', (await L("document.getElementById('coord').offsetWidth")) <= 230, String(await L("document.getElementById('coord').offsetWidth")));
  check('it shows the part\'s size in printer order', (await shown('coordSize')) && [await val('csx'), await val('csy'), await val('csz')].join() === '20,20,8', [await val('csx'), await val('csy'), await val('csz')].join());
  check('and its rotation', (await shown('coordTurn')) && [await val('crx'), await val('cry'), await val('crz')].join() === '0,0,0');
  await page.fill('#csx', '30'); await page.press('#csx', 'Enter'); await wait(250);
  const a = await part(6);
  check('typing a size stretches the part, keeping its min corner', a.s[0] === 30 && a.p[0] - 15 === 45, JSON.stringify(a));
  await page.fill('#crz', '45'); await page.press('#crz', 'Enter'); await wait(250);
  check('typing a rotation turns it', Array.isArray((await part(6)).rot) && (await val('crz')) === '45', JSON.stringify(await part(6)) + ' ' + await val('crz'));
  await select([6, 1]); await wait(200);
  check('several parts: size of them all, no rotation row', (await shown('coordSize')) && !(await shown('coordTurn')));
  await L("__lloyd.setTool('select'); __lloyd.st.selSet = new Set(); __lloyd.st.sel = null; __lloyd.st.comps = [{ pid: 1, k: 'f', i: 3 }]; __lloyd.redraw()"); await wait(200);
  check('a selected face: position only', (await shown('coord')) && !(await shown('coordSize')) && !(await shown('coordTurn')));
};
