// Phase 5, image textures: a picture painted on in filament colours (the Pattern tool's Image type): each pixel the
// nearest chosen slot colour, centred where you click and reading the right way up, see-through left unpainted,
// Alt+click on every side, dithering, colours from the picture, saved and exported in colour.
export default async ({ page, L, wait, click, check }) => {
  const part = () => L('JSON.stringify(__lloyd.doc().parts.find(p => p.id === 1))').then(JSON.parse);
  const at = w => L(`__lloyd.paintedSlotNear(1, ${JSON.stringify(w)})`);
  const reset = async () => { await L(`(() => { const d = __lloyd.doc(); d.parts = [{ id: 1, type: 'box', kind: 'solid', p: [0, 10, 0], s: [40, 20, 40], color: 0, parent: null }]; d.nextId = 2; __lloyd.redraw(); })()`); await wait(200); };
  await L("__lloyd.st.snapParts = false; __lloyd.st.paint.over = false"); await reset();
  await L("__lloyd.setTool('pattern'); __lloyd.setView('top')"); await wait(200);
  await page.selectOption('#ptType', 'image'); await wait(100);
  check('Image is a pattern type and shows the picture chooser', await L("!document.getElementById('ptPicF').hidden && !document.getElementById('ptPxRow').hidden"));
  await click([0, 20, 0]); await wait(200);
  check('with no picture, the aim asks for one and a click puts nothing down', /Pick or add a picture/.test(await L('__lloyd.toolReadout()')) && !(await part()).paint, await L('__lloyd.toolReadout()'));
  // a 40 × 20 picture in slot colours 4 and 6 (palette 3 and 5): left half colour A, right half B below and see-through above
  const [A, B] = await L('JSON.stringify([__lloyd.doc().palette[3], __lloyd.doc().palette[5]])').then(JSON.parse);
  const png = await L(`(() => { const c = document.createElement('canvas'); c.width = 40; c.height = 20; const x = c.getContext('2d'); x.fillStyle = '${A}'; x.fillRect(0, 0, 20, 20); x.fillStyle = '${B}'; x.fillRect(20, 10, 20, 10); return c.toDataURL('image/png').split(',')[1]; })()`);
  await page.setInputFiles('#ptPicFile', { name: 'flag.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') }); await wait(600);
  const key = await L('__lloyd.st.pattern.img');
  check('Add picture puts it in the chooser, picked, 40 mm wide to start', !!key && await L(`document.querySelector('#ptPics button[data-k="${key}"]').classList.contains('on')`) && (await L('__lloyd.st.pattern.size')) === 40);
  await page.selectOption('#ptN', '2'); await page.click('#ptPicCols'); await wait(150);
  check('Colours from picture picks the slots nearest its main colours, most used first', JSON.stringify(await L('__lloyd.st.pattern.slots')) === '[3,5]', JSON.stringify(await L('__lloyd.st.pattern.slots')));
  await page.fill('#ptSize', '20'); await page.dispatchEvent('#ptSize', 'change'); await page.fill('#ptPx', '1'); await page.dispatchEvent('#ptPx', 'change'); await wait(150);
  check('size is the printed width, Detail the pixel size', (await L('__lloyd.st.pattern.size')) === 20 && Math.abs((await L('__lloyd.st.pattern.px')) - 1) < 1e-9);
  check('the preview shows the picture in slot colours', await L(`(() => { const g = document.getElementById('ptPrev').getContext('2d'), W = 270, H = 64, s = Math.min(W / 20, H / 10), ox = (W - 20 * s) / 2, oy = (H - 10 * s) / 2, px = (x, y) => [...g.getImageData(Math.round(ox + (x + 0.5) * s), Math.round(oy + (y + 0.5) * s), 1, 1).data.slice(0, 3)].map(v => v.toString(16).padStart(2, '0')).join(''); return '#' + px(3, 7) === '${A}'.toLowerCase() && '#' + px(15, 7) === '${B}'.toLowerCase(); })()`));
  await click([0, 20, 0]); await wait(400);
  let p = await part();
  check('a click puts the picture on that face as an image pattern layer', p.paint && p.paint[0].t === 'pattern' && p.paint[0].pat.type === 'image' && p.paint[0].pat.img === key && !p.paint[0].whole, JSON.stringify(p.paint));
  // on top: right is +x, up is printer +Y (world −z); centred where clicked, so x −10…10, z −5…5
  const top = [await at([-5, 20, 2]), await at([5, 20, 2]), await at([5, 20, -2]), await at([-5, 20, -2]), await at([15, 20, 0]), await at([0, 20, 8])];
  check('each pixel is its slot colour, reading the right way up; see-through and outside stay the part colour', JSON.stringify(top) === '[3,5,0,3,0,0]', JSON.stringify(top));
  check('the picture is saved with the project', await L(`(() => { const j = JSON.parse(__lloyd.projectJson()); return !!(j.images && j.images['${key}']); })()`));
  const ex = await L(`(() => { const s = new TextDecoder('latin1').decode(__lloyd.makeBundle()); return s.includes('usemtl slot4') && s.includes('usemtl slot6') && s.includes('usemtl slot1'); })()`);
  check('it exports in colour (OBJ materials for each slot used)', ex);
  // Alt+click: on every side
  await L('__lloyd.ops.undo()'); await wait(200);
  await page.keyboard.down('Alt'); await click([0, 20, 0]); await page.keyboard.up('Alt'); await wait(500);
  p = await part();
  const side = [await at([20, 8, 5]), await at([20, 8, -5]), await at([20, 12, -5]), await at([-20, 8, -5]), await at([0, 20, 2])];
  check('Alt+click puts it on every side, centred, the right way round from outside', p.paint[0].whole === true && JSON.stringify(side) === '[3,5,0,3,3]', JSON.stringify(side));
  // dithering: a mid grey between black and white becomes a mix of both
  await L('__lloyd.ops.undo()'); await wait(200);
  const grey = await L(`(() => { const c = document.createElement('canvas'); c.width = 20; c.height = 20; const x = c.getContext('2d'); x.fillStyle = '#808080'; x.fillRect(0, 0, 20, 20); return c.toDataURL('image/png').split(',')[1]; })()`);
  await page.setInputFiles('#ptPicFile', { name: 'grey.png', mimeType: 'image/png', buffer: Buffer.from(grey, 'base64') }); await wait(600);
  await L("__lloyd.st.pattern = { ...__lloyd.st.pattern, slots: [1, 2], size: 20, px: 1 }; __lloyd.redraw()"); await wait(100);
  await click([0, 20, 0]); await wait(400);
  const plain = await L('JSON.stringify(__lloyd.paintedSlots(1))');
  await L('__lloyd.ops.undo()'); await page.check('#ptDither'); await wait(100); await click([0, 20, 0]); await wait(400);
  const dith = await L('JSON.stringify(__lloyd.paintedSlots(1))'), p2 = await part();
  check('without dithering a grey goes to one colour; with it, to a mix of both', plain.split(',').length === 2 && dith === '[0,1,2]' && p2.paint[0].pat.dither === true, plain + ' ' + dith);
  await page.click('#ptSave'); await wait(100);
  check('an image pattern can be saved with the model, picture included', await L(`(() => { const j = JSON.parse(__lloyd.projectJson()); const q = j.doc.patterns.at(-1); return q.type === 'image' && !!j.images[q.img]; })()`));
  check('an old save without image patterns still loads', await L("(() => { const d = JSON.parse(__lloyd.projectJson()).doc; d.patterns = []; d.parts.forEach(q => delete q.paint); __lloyd.ops.loadDoc(d); return __lloyd.doc().parts.length === 1; })()"));
  await L("__lloyd.st.pattern = { type: 'stripes', slots: [0, 1], size: 4, angle: 0 }; __lloyd.setTool('select')"); await reset();
};
