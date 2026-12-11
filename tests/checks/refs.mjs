// reference images: a picture pinned in the world at a set size to trace over (doc.refs + the image library); faces,
// typed size and position, aim lands on it, show / over / mirror / opacity, Scale by two points, undo, delete, saved in
// the project file, dropped or imported pictures; never a part
import { deflateSync, crc32 } from 'node:zlib';
// a 200 × 100 PNG: white with a black bar across the middle
function png(w = 200, h = 100) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.fill(y > 40 && y < 60 ? 0 : 255, y * (w * 3 + 1) + 1 + x * 3, y * (w * 3 + 1) + 4 + x * 3);
  const chunk = (t, d) => { const l = Buffer.alloc(4), c = Buffer.alloc(4), td = Buffer.concat([Buffer.from(t), d]); l.writeUInt32BE(d.length); c.writeUInt32BE(crc32(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
export default async ({ page, L, wait, click, parts, check }) => {
  const refs = () => L('JSON.stringify(__lloyd.doc().refs)').then(JSON.parse);
  const last = () => L('JSON.stringify(__lloyd.doc().parts.at(-1))').then(JSON.parse);
  const bb = id => L(`__lloyd.bbox(${id})`);
  const near = (a, b, e = 0.05) => Math.abs(a - b) < e;
  const card = sel => `#refList .refCard ${sel}`;
  const field = async (k, v) => { await page.fill(card(`[data-k="${k}"]`), String(v)); await page.press(card(`[data-k="${k}"]`), 'Enter'); await wait(150); };
  const bed = await L('__lloyd.doc().bed'), n0 = await parts();
  await L("__lloyd.st.snapParts = false; __lloyd.setView('top')"); await wait(200);
  await page.setInputFiles('#refFile', { name: 'bracket.png', mimeType: 'image/png', buffer: png() }); await wait(800);
  let R = await refs(), r = R[0];
  check('Add picture pins it as a reference image lying on the plate, half as tall as wide, sized to fit the bed', R.length === 1 && r.face === 'top' && r.a === 0.5 && near(r.w, Math.min(bed[0] * 0.8, bed[1] * 0.8 / 0.5)) && r.c.every(v => v === 0) && r.name === 'bracket', JSON.stringify(r));
  check('it is drawn, has a card with its picture, and is not a part', (await L('__lloyd.refsShown()')) === 1 && await L("!!document.querySelector('#refList .refCard img')") && (await parts()) === n0);
  // standing up, facing the front: at the back of the bed, bottom on the plate; a typed width keeps it standing there
  await page.click(card('[data-act="face"][data-v="front"]')); await wait(150);
  await field('w', 100); r = (await refs())[0];
  check('Front stands it upright at the back of the bed; a typed width keeps its bottom on the plate', r.face === 'front' && r.w === 100 && near(r.c[1], 25) && near(r.c[2], -bed[1] / 2) && (await L(`document.querySelector('${card('[data-k="h"]')}').value`)) === '50', JSON.stringify(r));
  await field('x', 20); await field('y', 60); r = (await refs())[0];
  check('its centre can be typed in printer coordinates (Y 60 = world z -60)', r.c[0] === 20 && r.c[2] === -60);
  // a shape clicked onto the picture sits against it, like on a build wall
  await L("__lloyd.setView('front'); __lloyd.setTool('shape'); __lloyd.st.shape = 'box'; __lloyd.st.dims.box = [10, 10, 10]; __lloyd.st.pivot = 'base'; __lloyd.st.hole = false; __lloyd.redraw()"); await wait(300);
  await click([30, 30, -60]); await wait(300);
  let b = await bb((await last()).id);
  check('clicks land on the picture: a shape put on it sits against it', (await parts()) === n0 + 1 && near(b.min[2], -60) && b.max[2] > -55, JSON.stringify(b));
  // hidden: not drawn, not aimed at
  await page.uncheck(card('[data-k="show"]')); await wait(200);
  await click([30, 30, -60]); await wait(300); b = await bb((await last()).id);
  check('unticking Show hides it and clicks go through it', (await refs())[0].hidden === true && (await L('__lloyd.refsShown()')) === 0 && b.min[2] > -59, JSON.stringify(b));
  await page.check(card('[data-k="show"]')); await page.check(card('[data-k="over"]')); await page.check(card('[data-k="flip"]')); await field('turn', 90); await wait(150); r = (await refs())[0];
  check('Over parts, Mirror and Turn are kept on it', !r.hidden && r.over === true && r.flip === true && r.turn === 90);
  const u0 = await L('__lloyd.undoCount ? __lloyd.undoCount() : -1');
  await page.$eval(card('[data-k="op"]'), el => { for (const v of [0.5, 0.4, 0.3]) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); } }); await wait(150);
  check('the opacity slider sets it (a slide is one undo step)', (await refs())[0].op === 0.3 && (u0 < 0 || (await L('__lloyd.undoCount()')) === u0 + 1));
  await page.uncheck(card('[data-k="over"]')); await page.uncheck(card('[data-k="flip"]')); await field('turn', 0);
  // Scale by two points: two points 40 mm apart on the picture are really 80 mm apart → twice the size, first point fixed
  await page.click(card('[data-act="scale"]')); await wait(300);
  check('Scale by two points switches to the Scale picture step, looking at the picture', (await L('__lloyd.st.tool')) === 'refscale' && (await L('__lloyd.st.view')) === 'front' && await L("!document.getElementById('refScaleF').hidden"));
  await click([0, 30, -60]); await wait(150); await click([40, 30, -60]); await wait(300);
  const S = await L('JSON.stringify(__lloyd.st.refScale)').then(JSON.parse);
  check('two clicks on it measure the distance between them', S && S.pts.length === 2 && near(S.len, 40, 0.5) && (await L("document.getElementById('rsNow').value")) !== '', JSON.stringify(S));
  const before = (await refs())[0]; await page.fill('#rsLen', '80'); await page.press('#rsLen', 'Enter'); await wait(300); r = (await refs())[0];
  const fixed = S.pts[0].map((v, i) => v + (before.c[i] - v) * (80 / S.len));
  check('typing the real distance scales it about the first point and goes back to the tool before', near(r.w, before.w * 80 / S.len, 0.01) && r.c.every((v, i) => near(v, fixed[i], 0.01)) && (await L('__lloyd.st.tool')) === 'shape' && (await L('__lloyd.st.refScale')) === null, JSON.stringify([before, r]));
  // a picture raised off the plate, lying flat: shapes land on it
  await page.click(card('[data-act="face"][data-v="top"]')); await field('z', 12); await L("__lloyd.setView('top')"); await wait(300);
  await click([0, 12, 0]); await wait(300); b = await bb((await last()).id);
  check('a flat picture raised off the plate is aimed at too (a shape lands on it)', near(b.min[1], 12), JSON.stringify(b));
  // saved in the project file with its picture
  const pj = JSON.parse(await L('__lloyd.projectJson()')), key = pj.doc.refs[0].img;
  check('the project file keeps the reference and its picture', pj.doc.refs.length === 1 && pj.images && pj.images[key] && pj.images[key].url.startsWith('data:image/png') && pj.images[key].pw === 200);
  // undo, delete
  await page.keyboard.press('Escape'); await L("__lloyd.setTool('select')"); await page.click(card('[data-act="del"]')); await wait(200);
  check('✕ removes it', (await refs()).length === 0 && (await L('__lloyd.refsShown()')) === 0 && !(await L("document.querySelector('#refList .refCard')")));
  await page.keyboard.press('z'); await wait(300);
  check('undo brings it back', (await refs()).length === 1 && (await L('__lloyd.refsShown()')) === 1);
  // pictures picked in Import (or dropped) on their own become reference images too
  await page.setInputFiles('#importFile', { name: 'sketch.png', mimeType: 'image/png', buffer: png(100, 100) }); await wait(800);
  R = await refs();
  check('a picture imported on its own is pinned as a reference image', R.length === 2 && R[1].name === 'sketch' && R[1].a === 1 && (await parts()) === n0 + 3);
};
