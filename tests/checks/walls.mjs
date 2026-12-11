// build walls: X and Y helper walls (checkboxes, a position field once ticked), aimed at like a surface so parts can
// be built against them; never part of the model or the export
export default async ({ page, L, wait, click, parts, check }) => {
  const last = () => L('JSON.stringify(__lloyd.doc().parts.at(-1))').then(JSON.parse);
  const bb = id => L(`__lloyd.bbox(${id})`);
  const near = (a, b, e = 0.05) => Math.abs(a - b) < e;
  check('the walls start off, with their position fields hidden', !(await L('__lloyd.st.walls.x')) && await L("document.getElementById('wallXF').hidden && document.getElementById('wallYF').hidden"));
  await page.check('#wallX'); await wait(150);
  const gl = await L('__lloyd.wallLines()');
  check('the wall has a square centimetre grid (upright and level lines every 10 mm: 25 across a 256 mm bed, 26 up it)', gl.length === 1 && gl[0].vertical === 25 && gl[0].horizontal === 26, JSON.stringify(gl));
  check('ticking X wall puts it up, centred, and shows where it stands', (await L('__lloyd.st.walls.x')) === true && (await L('__lloyd.st.walls.xAt')) === 0 && await L("!document.getElementById('wallXF').hidden") && (await L("document.getElementById('wallXAt').value")) === '0');
  await page.fill('#wallXAt', '-40'); await page.press('#wallXAt', 'Enter'); await wait(150);
  check('its position can be typed (printer Y -40 = world z 40)', (await L('__lloyd.st.walls.xAt')) === -40);
  // a 10 mm cube placed against the wall from the front (the side facing +z): it rests on the wall, in front of it
  await L("__lloyd.setView('front'); __lloyd.setTool('shape'); __lloyd.st.shape = 'box'; __lloyd.st.dims.box = [10, 10, 10]; __lloyd.st.pivot = 'base'; __lloyd.st.hole = false; __lloyd.st.snapParts = false; __lloyd.redraw()"); await wait(300);
  const n0 = await parts(); await click([-70, 30, 40]); await wait(300);
  const c = await last(), cb = await bb(c.id);
  check('a shape clicked onto the wall sits against it', (await parts()) === n0 + 1 && near(cb.min[2], 40) && cb.max[2] > 45, JSON.stringify(cb));
  // the Y wall too; both at once
  await page.check('#wallY'); await page.fill('#wallYAt', '70'); await page.press('#wallYAt', 'Enter'); await wait(150);
  check('the Y wall can be up at the same time, at its own position', (await L('__lloyd.st.walls.y')) && (await L('__lloyd.st.walls.yAt')) === 70);
  await L("__lloyd.setView('right')"); await wait(300);
  const n1 = await parts(); await click([70, 30, 0]); await wait(300);
  const c2 = await last(), c2b = await bb(c2.id);
  check('a shape clicked onto the Y wall sits against its near side', (await parts()) === n1 + 1 && near(c2b.min[0], 70) && c2b.max[0] > 75, JSON.stringify(c2b));
  // the walls are not part of the model
  const pj = JSON.parse(await L('__lloyd.projectJson()'));
  check('the walls are not in the model or the project file', !JSON.stringify(pj.doc).includes('walls') && pj.doc.parts.every(p => p.type !== 'wall'));
  await page.uncheck('#wallX'); await page.uncheck('#wallY'); await wait(150);
  check('unticking takes them down and hides the fields', !(await L('__lloyd.st.walls.x')) && !(await L('__lloyd.st.walls.y')) && await L("document.getElementById('wallXF').hidden && document.getElementById('wallYF').hidden"));
  const n2 = await parts(); await L("__lloyd.setView('front')"); await wait(200); await click([-70, 30, 40]); await wait(300);
  check('with the wall down, the same click no longer lands on it', (await parts()) === n2 || !near((await bb((await last()).id)).min[2], 40));
};
