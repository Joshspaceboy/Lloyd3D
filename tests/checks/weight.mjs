// Weight and cost (File menu): grams, metres of filament and cost of the whole model or the selection, joined so
// overlaps count once and holes are cut, with a slicer-like infill and wall guess; per colour when there are several.
export default async ({ page, L, wait, addPart, select, check }) => {
  await L("(() => { const d = __lloyd.doc(); d.parts = []; d.nextId = 1; __lloyd.redraw(); })()");
  const a = await addPart({ type: 'box', kind: 'solid', p: [0, 10, 0], s: [20, 20, 20], color: 0 });
  await wait(300);
  const open = async () => { await page.click('#fileBtn'); await page.click('#wtBtn'); await page.waitForFunction(() => !/Working/.test(document.getElementById('wtOut').textContent)); };
  const num = id => L(`parseFloat(document.getElementById('${id}').textContent)`);
  await open();
  // 20 mm cube, PLA 1.24, 15 % infill, 2 lines of 0.4: skin 0.8 × 2400 mm² = 1920 mm³, + 15 % of 6080 = 2832 mm³ printed
  check('a 20 mm PLA cube: 9.9 g solid, 3.5 g at 15 % infill, 1.18 m of filament, 0.07 at 20 per kg',
    Math.abs(await num('wtS') - 9.92) < 0.06 && Math.abs(await num('wtG') - 3.51) < 0.06 && Math.abs(await num('wtM') - 1.18) < 0.01 && Math.abs(await num('wtC') - 0.07) < 0.006,
    await L("document.getElementById('wtOut').textContent"));
  await page.fill('#wtInfill', '100'); await page.dispatchEvent('#wtInfill', 'input'); await wait(50);
  check('100 % infill weighs the same as solid', Math.abs(await num('wtG') - await num('wtS')) < 0.06);
  await page.selectOption('#wtMat', 'PETG'); await wait(50);
  check('PETG sets its own density (1.27)', (await L("document.getElementById('wtDens').value")) === '1.27' && Math.abs(await num('wtG') - 10.16) < 0.06);
  await page.fill('#wtKg', '30'); await page.dispatchEvent('#wtKg', 'input'); await wait(50);
  check('the spool price sets the cost', Math.abs(await num('wtC') - 0.30) < 0.01);
  await page.click('#wtClose');
  // overlaps count once; a hole is taken away
  await addPart({ type: 'box', kind: 'solid', p: [10, 10, 0], s: [20, 20, 20], color: 0 });
  await addPart({ type: 'cyl', kind: 'hole', p: [-5, 10, 0], d: 6, h: 20, axis: 1 }); await wait(400);
  await open();
  const vol = await L("parseFloat(document.getElementById('wtOut').textContent.match(/Volume ([\\d.]+)/)[1])");
  const want = (8000 + 4000 - Math.PI * 9 * 20) / 1000; // the second box adds half a cube; the hole takes a Ø6 × 20 rod
  check('two overlapping boxes count once and the hole is taken away', Math.abs(vol - want) < 0.15, `${vol} vs ${want.toFixed(2)}`);
  await page.click('#wtClose');
  // colours and the selection
  const c = await addPart({ type: 'box', kind: 'solid', p: [60, 5, 0], s: [10, 10, 10], color: 3 }); await wait(300);
  await open();
  check('two colours: a row for each and a total', (await L("document.querySelectorAll('#wtOut tr').length")) === 4 && /Slot 4/.test(await L("document.getElementById('wtOut').textContent")));
  await page.click('#wtClose');
  await select([c]); await open();
  check('with parts selected it weighs the selection (a 10 mm cube, solid PETG 1.27 g)', (await L("document.querySelector('#wtOf button[data-v=sel]').getAttribute('aria-pressed')")) === 'true' && Math.abs(await num('wtS') - 1.27) < 0.06);
  await page.click('#wtOf button[data-v="all"]'); await page.waitForFunction(() => !/Working/.test(document.getElementById('wtOut').textContent));
  check('Whole model weighs everything again', await num('wtS') > 15);
  await page.click('#wtClose');
  check('the filament settings are kept for next time', await L("(() => { const f = JSON.parse(localStorage.getItem('lloyd3d.prefs')).fil; return f.mat === 'PETG' && f.kg === 30 && f.infill === 100; })()"));
  await L("Object.assign(__lloyd.prefs.fil, { mat: 'PLA', dens: 1.24, dia: 1.75, kg: 20, infill: 15, walls: 2 })");
};
