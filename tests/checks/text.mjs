// text parts: placed with the Shape tool (standing on faces, letters upright), embossed or debossed, edited,
// fonts changed and imported, licences listed, resized; watertight letters
import { readFileSync } from 'node:fs';

export default async ({ page, L, wait, click, at, part, parts, select, check }) => {
  const last = () => L('JSON.stringify(__lloyd.doc().parts.at(-1))').then(JSON.parse);
  const size = async id => { const b = await L(`__lloyd.bbox(${id})`); return b.max.map((v, i) => +(v - b.min[i]).toFixed(2)); };
  check('Text is the 13th of 17 shapes', (await L("document.querySelectorAll('#shapePick .shp').length")) === 17 && (await L("document.querySelectorAll('#shapePick .shp')[12].dataset.s")) === 'text');
  await L("__lloyd.setView('top'); __lloyd.setTool('shape'); __lloyd.st.shape = 'text'; __lloyd.st.hole = false; __lloyd.st.follow = true; __lloyd.redraw()"); await wait(300);
  const n0 = await parts(); await click([-15, 0, 40]); await wait(300); // open floor, clear of the info box
  const t = await last();
  check('text placed on the bed lies on it, letters standing up 2 mm', (await parts()) === n0 + 1 && t.type === 'text' && t.txt === 'Lloyd3D' && t.ms[1] === 2 && Math.abs(t.p[1] - 1) < 1e-6 && t.ms[0] > 40 && t.ms[2] >= 10 && t.ms[2] < 15, JSON.stringify(t)); // capitals 10 mm, the y's tail below
  check('the letters export', await L(`!!__lloyd.makeBundle([${t.id}])`));

  // on the sample's wall (part 2), facing the front: it stands on the wall, reading level
  await L("__lloyd.setView('front')"); await wait(300);
  const w = await part(2), wf = w.p[2] + w.s[2] / 2; await click([w.p[0], w.p[1] + 3, wf]); await wait(300);
  const tw = await last(), sw = await size(tw.id);
  check('text put on a wall stands on it with its letters upright', tw.type === 'text' && Array.isArray(tw.rot) && Math.abs(sw[2] - 2) < 0.05 && Math.abs(sw[0] - tw.ms[0]) < 0.05 && Math.abs(sw[1] - tw.ms[2]) < 0.05, JSON.stringify([tw.rot, sw, tw.ms]));
  await page.keyboard.press('z'); await wait(150);

  // carved: a deboss into the top of the base plate (part 1)
  await L("__lloyd.setView('top'); __lloyd.st.hole = true; __lloyd.st.dims.text.txt = 'AB'; __lloyd.redraw()"); await wait(200);
  const b = await part(1), top = b.p[1] + b.s[1] / 2; await click([0, top, 0]); await wait(300);
  const td = await last();
  check('in Carve mode the text debosses into the face', td.type === 'text' && td.kind === 'hole' && Math.abs(td.p[1] - (top - 1)) < 1e-6, JSON.stringify(td));
  check('the debossed base plate exports', await L('!!__lloyd.makeBundle([1])'));
  await page.keyboard.press('z'); await wait(150); await L("__lloyd.st.hole = false; __lloyd.st.dims.text.txt = 'Lloyd3D'");

  // editing the placed text in the part panel
  await L("__lloyd.setTool('move')"); await select([t.id]); await wait(200);
  await page.fill('#ptxTxt', 'Hi'); await page.dispatchEvent('#ptxTxt', 'change'); await wait(250);
  const t2 = await part(t.id);
  check('editing the words lays it out again', t2.txt === 'Hi' && t2.ms[0] < t.ms[0] / 2 && Math.abs(t2.p[1] - 1) < 1e-6, JSON.stringify(t2));
  await page.fill('#ptxH', '4'); await page.press('#ptxH', 'Enter'); await wait(250);
  const t3 = await part(t.id);
  check('a thicker text keeps its base on the bed', t3.h === 4 && Math.abs(t3.p[1] - 2) < 1e-6, JSON.stringify(t3));
  await page.selectOption('#ptxFont', 'pacifico'); await wait(250);
  check('changing the font lays it out in that font', (await part(t.id)).font === 'pacifico' && JSON.stringify((await part(t.id)).ms) !== JSON.stringify(t3.ms));
  check('the script font exports watertight-enough to cut', await L(`!!__lloyd.makeBundle([${t.id}])`));

  // resize evenly: the letters themselves grow
  await L(`__lloyd.setTool('move'); __lloyd.st.selSet = new Set([${t.id}]); __lloyd.st.sel = ${t.id}; __lloyd.redraw()`); await at([-15, 4, 40]);
  await page.keyboard.down('Alt'); await page.mouse.wheel(0, -100); await page.keyboard.up('Alt'); await wait(250);
  const t4 = await part(t.id);
  check('Alt+scroll makes the letters bigger, not stretched', t4.fs > 10 && !t4.sc, JSON.stringify(t4));

  // licences, and an imported font that saves with the model
  await L("__lloyd.setTool('shape'); __lloyd.st.shape = 'text'; __lloyd.redraw()"); await wait(150);
  await page.click('#fontLicBtn'); await wait(150);
  check('Font licences lists every bundled font with its copyright and the OFL text', (await L("document.querySelectorAll('#fontLicList li').length")) === 10 && /Copyright/.test(await L("document.getElementById('fontLicList').textContent")) && /SIL OPEN FONT LICENSE/.test(await L("document.getElementById('fontLicText').textContent")));
  await page.click('#fontLicClose');
  const ttf = readFileSync(new URL('../../node_modules/@fontsource/oswald/files/oswald-latin-400-normal.woff', import.meta.url));
  await page.setInputFiles('#fontFile', { name: 'oswald-regular.woff', mimeType: 'font/woff', buffer: ttf }); await wait(300);
  const fk = await L('__lloyd.st.dims.text.font');
  check('an imported font becomes the text font', /^f/.test(fk) && (await L(`[...document.getElementById('txFont').options].some(o => o.value === '${fk}')`)), fk);
  await click([45, 0, -40]); await wait(300);
  const ti = await last(), pj = JSON.parse(await L('__lloyd.projectJson()'));
  check('text in an imported font is saved with the font', ti.font === fk && pj.fonts && pj.fonts[fk] && pj.fonts[fk].bytes.length > 1000, JSON.stringify(ti));
};
