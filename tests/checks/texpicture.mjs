// 3D texture painting, step 6: your own picture as relief (white high, black low, tiled, reading the right way round),
// and presets (13 starters; your own saved with the model).
export default async ({ page, L, wait, click, check }) => {
  const info = () => L('JSON.stringify(__lloyd.solidInfo(1))').then(JSON.parse);
  const part = () => L('JSON.stringify(__lloyd.doc().parts.find(p => p.id === 1))').then(JSON.parse);
  const toast = () => L("document.getElementById('toast').textContent");
  const reset = async () => { await L(`(() => { const d = __lloyd.doc(); d.parts = [{ id: 1, type: 'box', kind: 'solid', p: [0, 10, 0], s: [30, 20, 30], color: 0, parent: null }]; d.nextId = 2; __lloyd.redraw(); })()`); await wait(200); };
  await L("__lloyd.st.snapParts = false; __lloyd.st.texLight = false; __lloyd.st.texture.cols = null"); await reset();
  const plain = await info();
  await L("__lloyd.setTool('paint'); __lloyd.setView('top')"); await wait(200);
  await page.click('#pmTex'); await page.click('#texPick button[data-t="picture"]'); await wait(100);
  check('Your picture is the thirteenth texture and shows the picture chooser', await L("document.querySelectorAll('#texPick button').length === 13 && !document.getElementById('texPicF').hidden && /Pick or add a picture/.test(document.getElementById('texWarn').textContent)"));
  await click([5, 20, 5]); await wait(300);
  check('with no picture chosen, a click asks for one and puts nothing down', !(await part()).tex && /Pick a picture/.test(await toast()), await toast());
  // a 64 × 32 picture: black with a white bar across rows 9–13
  const png = await L(`(() => { const c = document.createElement('canvas'); c.width = 64; c.height = 32; const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, 64, 32); x.fillStyle = '#fff'; x.fillRect(0, 9, 64, 5); return c.toDataURL('image/png').split(',')[1]; })()`);
  await page.setInputFiles('#texPicFile', { name: 'bar.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') }); await wait(500);
  const key = await L("__lloyd.st.texture.by.picture.img");
  check('Add picture puts it in the chooser, picked', !!key && await L(`document.querySelectorAll('#texPics button').length >= 1 && document.querySelector('#texPics button[data-k="${key}"]').classList.contains('on')`));
  await click([5, 20, 5]); await wait(2500);
  let p = await part(), i = await info();
  check('Bucket puts the picture on as relief: one watertight piece that grows', p.tex && p.tex[0].type === 'picture' && p.tex[0].img === key && i.open === 0 && i.shells === 1 && i.vol > plain.vol + 20, JSON.stringify([p.tex, i, plain.vol]));
  // on top (tile 20 mm wide, 10 tall) the bar is raised 0.8 mm between 5.6 and 7.2 mm up each tile (printer +Y up = world −z)
  const top = await L(`(() => { const P = __lloyd.geomCache(1).geo.attributes.position.array, hi = []; let lo = 0;
    for (let k = 0; k < P.length; k += 3) { const x = P[k], y = P[k + 1], z = P[k + 2]; if (Math.abs(x) > 12 || Math.abs(z) > 12 || y < 19.9) continue; const v = ((-z % 10) + 10) % 10; if (y > 20.7) hi.push(v); else lo++; }
    return JSON.stringify([Math.min(...hi), Math.max(...hi), hi.length, lo]); })()`).then(JSON.parse);
  check('white is high, black stays flat, and the picture reads the right way up', top[2] > 50 && top[3] > 200 && top[0] > 5.4 && top[1] < 7.4, JSON.stringify(top));
  // invert
  await page.check('#texOpts input[data-o="invert"]'); await click([5, 20, 5]); await wait(2500);
  p = await part(); const inv = await info();
  check('Invert raises the black instead (much more of the part grows)', p.tex[0].invert === true && inv.open === 0 && inv.vol > i.vol + 100, JSON.stringify([i.vol, inv.vol]));
  check('the picture is saved with the project', await L(`(() => { const j = JSON.parse(__lloyd.projectJson()); return !!(j.images && j.images['${key}']); })()`));
  await page.uncheck('#texOpts input[data-o="invert"]');
  // presets
  check('13 starter presets are listed', await L("document.getElementById('texPre').options.length === 14 && [...document.getElementById('texPre').options].some(o => o.text === 'Oak bark')"));
  await page.selectOption('#texPre', { label: 'Oak bark' }); await wait(100);
  check('choosing a preset sets the texture and its settings', await L("__lloyd.st.texture.type === 'bark' && __lloyd.st.texture.by.bark.size === 6 && __lloyd.st.texture.by.bark.depth === 2 && document.querySelector('#texPick button.on').dataset.t === 'bark' && document.getElementById('texPre').value === ''"));
  await click([5, 20, 5]); await wait(2500);
  p = await part();
  check('a part takes the preset', p.tex[0].type === 'bark' && p.tex[0].size === 6 && p.tex[0].depth === 2 && p.tex[0].rough === 0.8 && (await info()).open === 0, JSON.stringify(p.tex[0]));
  // save your own (with colours by height)
  await L("__lloyd.st.texture.cols = { s: [3, 7], at: [0.4] }"); await page.click('#texPreSave'); await wait(100);
  check('Save preset asks for a name, starting with the texture\'s', await L("!document.getElementById('texPreNameF').hidden && document.getElementById('texPreName').value === 'Bark'"));
  await page.fill('#texPreName', 'My bark'); await page.press('#texPreName', 'Enter'); await wait(200);
  const saved = await L("JSON.stringify(__lloyd.doc().texPresets)").then(JSON.parse);
  check('it is saved with the model, settings and colours included', saved.length === 1 && saved[0].name === 'My bark' && saved[0].type === 'bark' && saved[0].size === 6 && saved[0].cols && saved[0].cols.at[0] === 0.4 && await L("document.getElementById('texPreNameF').hidden && document.querySelectorAll('#texPreSaved button').length === 1"), JSON.stringify(saved));
  await L("__lloyd.st.texture.cols = null"); await page.click('#texPick button[data-t="stone"]'); await wait(100);
  await page.click('#texPreSaved button[data-i="0"]'); await wait(100);
  check('clicking a saved preset brings back its texture, settings and colours', await L("__lloyd.st.texture.type === 'bark' && __lloyd.st.texture.by.bark.size === 6 && __lloyd.st.texture.cols && __lloyd.st.texture.cols.s[1] === 7"));
  check('saved presets go into the project file', await L("JSON.parse(__lloyd.projectJson()).doc.texPresets.length === 1"));
  await page.click('#texPreSaved b[data-del="0"]'); await wait(200);
  check('× deletes a saved preset (undo brings it back)', await L("__lloyd.doc().texPresets.length === 0 && document.querySelectorAll('#texPreSaved button').length === 0"));
  await L("__lloyd.ops.undo()"); await wait(200);
  check('undo', await L("__lloyd.doc().texPresets.length === 1"));
  check('an old save without presets still loads', await L("(() => { const d = JSON.parse(__lloyd.projectJson()).doc; delete d.texPresets; __lloyd.ops.loadDoc(d); return Array.isArray(__lloyd.doc().texPresets) && __lloyd.doc().texPresets.length === 0 && __lloyd.doc().parts.length === 1; })()"));
  await L("__lloyd.st.texture.cols = null; __lloyd.st.texture.type = 'stone'; __lloyd.setTool('select')"); await reset();
};
