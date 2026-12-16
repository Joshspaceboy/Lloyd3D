// Build plates: up to 9, laid out round the first; + adds one (and goes to it, the camera with it); parts go to a
// plate from the part panel (New plate adds one); Only this hides the others and their parts; export and weight take
// the plate worked on, back in the middle of the bed; all plates share the bed size (a new size carries the parts);
// the last plate comes off only when empty; saved with the project.
export default async ({ page, L, wait, addPart, select, check }) => {
  const P = () => L('JSON.stringify({ n: __lloyd.doc().plates, at: __lloyd.st.plate, chips: document.querySelectorAll("#plChips button").length, shown: __lloyd.platesShown() })').then(JSON.parse);
  const ids = await L('JSON.stringify(__lloyd.doc().parts.filter(p => p.parent == null).map(p => p.id))').then(JSON.parse);
  let s = await P();
  check('one plate to start: chip 1, no Only this', s.n === 1 && s.at === 0 && s.chips === 1 && await L("document.getElementById('plOnly').parentElement.hidden"), JSON.stringify(s));
  const cam0 = await L('__lloyd.fly.pos.x'), sym0 = await L('JSON.stringify(__lloyd.st.sym.c)');
  await page.click('#plAdd'); await wait(200); s = await P();
  const pitch = Math.ceil(256 * 1.25 / 10) * 10;
  check('+ adds plate 2 to the right and works on it: both drawn, 2 lit', s.n === 2 && s.at === 1 && s.chips === 2 && s.shown.join() === '0,1' && await L("document.querySelector('#plChips button[data-i=\"1\"]').classList.contains('on')"), JSON.stringify(s));
  check('…the camera and the symmetry plane come along', Math.abs(await L('__lloyd.fly.pos.x') - cam0 - pitch) < 1e-6 && (await L('__lloyd.st.sym.c[0]')) === JSON.parse(sym0)[0] + pitch);
  const box = await addPart({ type: 'box', kind: 'solid', p: [pitch, 5, 0], s: [20, 10, 20], color: 2 }); await wait(200);
  check('a part placed there is on plate 2', (await L(`(() => { const p = __lloyd.doc().parts.find(q => q.id === ${box}); return p.p[0]; })()`)) === pitch);
  // send the sample to plate 2, then to a new plate
  await page.click('#plChips button[data-i="0"]'); await wait(150);
  const before = await L(`JSON.stringify(__lloyd.doc().parts.map(p => [p.id, p.p[0], p.p[2]]))`).then(JSON.parse);
  await select(ids); await wait(150);
  check('the part panel says which plate the selection is on, with New plate', (await L("document.getElementById('pPlate').value")) === '0' && /New plate/.test(await L("document.getElementById('pPlate').textContent")));
  await page.selectOption('#pPlate', '1'); await wait(200);
  const after = await L(`JSON.stringify(__lloyd.doc().parts.map(p => [p.id, p.p[0], p.p[2]]))`).then(JSON.parse);
  check('On plate 2 moves the sample (holes and all) across by one plate', before.every(([id, x, z]) => { const a = after.find(q => q[0] === id); return id === box || (Math.abs(a[1] - x - pitch) < 1e-6 && a[2] === z); }), JSON.stringify([before.slice(0, 3), after.slice(0, 3)]));
  await page.selectOption('#pPlate', 'new'); await wait(200); s = await P();
  check('New plate adds plate 3 behind plate 2 and sends them there', s.n === 3 && (await L(`(() => { const p = __lloyd.doc().parts.find(q => q.id === ${ids[0]}); return Math.round(p.p[2]); })()`)) < -pitch / 2);
  // only this plate
  await page.click('#plChips button[data-i="1"]'); await wait(150); await page.check('#plOnly'); await wait(300); s = await P();
  const aim = await L('JSON.stringify(__lloyd.aimableIds())').then(JSON.parse);
  check('Only this: just plate 2 and its box are drawn and aimable', s.shown.join() === '1' && aim.length === 1 && aim[0] === box, JSON.stringify([s, aim]));
  await page.uncheck('#plOnly'); await wait(300);
  check('…and off again: all three plates and everything', (await P()).shown.length === 3 && (await L('__lloyd.aimableIds().length')) > 2);
  // export and weight take the plate worked on, centred on the bed
  const obj = await L('(() => { const b = __lloyd.makeObj(null); return typeof b === "string" ? b : new TextDecoder().decode(b); })()'), xs = obj.split('\n').filter(l => l.startsWith('v ')).map(l => +l.split(' ')[1]);
  check('Export takes plate 2 only (the box), back in the middle of the bed', xs.length > 0 && xs.every(x => Math.abs(x) <= 10.001), `${xs.length} corners, x ${Math.min(...xs)}…${Math.max(...xs)}`);
  await page.click('#fileBtn'); await page.click('#wtBtn'); await page.waitForFunction(() => !/Working/.test(document.getElementById('wtOut').textContent));
  check('Weight and cost weighs Plate 2', (await L("document.querySelector('#wtOf button[data-v=all]').textContent")) === 'Plate 2' && Math.abs(parseFloat(await L("document.getElementById('wtOut').textContent.match(/Volume ([\\d.]+)/)[1]")) - 4) < 0.01);
  await page.click('#wtClose');
  // the bed size is every plate's; the parts keep their places on their plates
  const rel = async () => L(`(() => { const p = __lloyd.doc().parts.find(q => q.id === ${ids[0]}); return p.p[0] + ',' + p.p[2]; })()`);
  const r0 = (await rel()).split(',').map(Number);
  await L('__lloyd.ops.setBed(200, 200, 200)'); await wait(200);
  const p2 = Math.ceil(200 * 1.25 / 10) * 10, r1 = (await rel()).split(',').map(Number);
  check('a new bed size changes every plate, and parts stay put on theirs', Math.abs((r1[0] - p2) - (r0[0] - pitch)) < 1e-6 && Math.abs((r1[1] + p2) - (r0[1] + pitch)) < 1e-6 && (await L('__lloyd.doc().plates')) === 3, JSON.stringify([r0, r1]));
  // the last plate comes off only when it is empty
  await page.click('#plChips button[data-i="2"]', { button: 'right' }); await wait(150);
  check('the last plate stays while it has parts', (await L('__lloyd.doc().plates')) === 3);
  check('plates are saved with the project', JSON.parse(await L('__lloyd.projectJson()')).doc.plates === 3);
  await select(ids); await page.selectOption('#pPlate', '0'); await wait(150);
  await page.click('#plChips button[data-i="2"]', { button: 'right' }); await wait(150); s = await P();
  check('emptied, it comes off', s.n === 2, JSON.stringify(s));
  for (let i = 0; i < 7; i++) await page.click('#plAdd');
  check('nine at most', (await L('__lloyd.doc().plates')) === 9 && await L("document.getElementById('plAdd').disabled") && (await L('JSON.stringify(__lloyd.platesShown())')) === JSON.stringify([0, 1, 2, 3, 4, 5, 6, 7, 8]));
  await L('__lloyd.ops.setBed(256, 256, 256); __lloyd.ops.setPlate(0)');
};
