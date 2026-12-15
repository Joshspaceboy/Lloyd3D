// Lithophanes (File > Lithophane from a picture…): a thin plate as thick as the picture is dark, with a border,
// flat, curved or a closed lampshade; inverted; watertight; the picture saved with the project; scaling keeps the
// thicknesses.
export default async ({ page, L, wait, check }) => {
  await L("(() => { const d = __lloyd.doc(); d.parts = []; d.nextId = 1; __lloyd.redraw(); })()");
  // a 200 × 100 picture: the left three quarters black, the rest white
  const b64 = await L("(() => { const c = document.createElement('canvas'); c.width = 200; c.height = 100; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 200, 100); x.fillStyle = '#000'; x.fillRect(0, 0, 150, 100); return c.toDataURL('image/png').split(',')[1]; })()");
  await page.click('#fileBtn'); await page.click('#lithoBtn').catch(() => {});
  await page.setInputFiles('#lithoFile', { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
  await page.waitForFunction(() => __lloyd.doc().parts.some(p => p.type === 'litho'), null, { timeout: 10000 });
  const id = await L("__lloyd.doc().parts.find(p => p.type === 'litho').id");
  const get = () => L(`JSON.stringify(__lloyd.doc().parts.find(p => p.id === ${id}))`).then(JSON.parse);
  const info = async () => { await wait(900); return L(`JSON.stringify(__lloyd.solidInfo(${id}))`).then(JSON.parse); };
  let p = await get(), r = await info();
  check('it comes in standing on the plate: 100 mm picture + 3 mm border, 3 mm at its thickest', p.form === 'flat' && Math.abs(p.ms[0] - 106) < 1e-3 && Math.abs(p.ms[1] - 56) < 1e-3 && p.ms[2] === 3 && Math.abs(p.p[1] - 28) < 1e-3 && !(await L(`document.getElementById('pLithoF').hidden`)), JSON.stringify(p));
  const frame = (106 * 56 - 5000) * 3, want = 3750 * 3 + 1250 * 0.8 + frame; // black thick, white thin, the border full
  check('black prints 3 mm thick, white 0.8 mm; watertight', Math.abs(r.vol - want) < 40 && r.open === 0 && r.shells === 1, `${r.vol} vs ${want}`);
  await page.check('#plInv'); r = await info();
  check('Invert: light is thick, dark thin', Math.abs(r.vol - (3750 * 0.8 + 1250 * 3 + frame)) < 90, String(r.vol));
  await page.uncheck('#plInv');
  await page.click('#plForm button[data-v="cyl"]'); p = await get(); r = await info();
  const R = 100 / (2 * Math.PI);
  check('Lampshade: a closed ring, 100 mm round, Ø of the outside in the note', Math.abs(p.ms[0] - 2 * (R + 3)) < 1e-3 && Math.abs(p.ms[2] - 2 * (R + 3)) < 1e-3 && r.open === 0 && r.shells === 1 && /lampshade Ø37\.8/.test(await L("document.getElementById('plNote').textContent")), JSON.stringify([p.ms, r]));
  check('…still standing on the plate', Math.abs(p.p[1] - 28) < 1e-3, JSON.stringify(p.p));
  await page.click('#plForm button[data-v="arc"]'); await page.fill('#plDeg', '120'); await page.dispatchEvent('#plDeg', 'change'); p = await get(); r = await info();
  const Ra = 106 / (2 * Math.PI / 3);
  check('Curved 120°: bent round a circle, watertight', Math.abs(p.ms[0] - 2 * (Ra + 3) * Math.sin(Math.PI / 3)) < 1e-3 && r.open === 0, JSON.stringify([p.ms, r]));
  await page.click('#plForm button[data-v="flat"]'); await page.fill('#plT0', '0.6'); await page.dispatchEvent('#plT0', 'change'); await page.fill('#plF', '0'); await page.dispatchEvent('#plF', 'change'); r = await info(); p = await get();
  check('thinnest and border change it (no border: just the picture)', Math.abs(p.ms[0] - 100) < 1e-3 && Math.abs(r.vol - (3750 * 3 + 1250 * 0.6)) < 40, JSON.stringify([p.ms, r.vol]));
  check('the picture is saved with the project', await L(`(() => { const j = JSON.parse(__lloyd.projectJson()); return JSON.stringify(j).includes(${JSON.stringify(p.img)}) && /data:image/.test(JSON.stringify(j.images || j)); })()`));
  await L(`__lloyd.ops.scaleParts([${id}], 2)`); p = await get();
  check('scaling makes the picture bigger but keeps the thicknesses', p.w === 200 && p.t1 === 3 && p.t0 === 0.6 && Math.abs(p.ms[0] - 200) < 1e-3);
};
