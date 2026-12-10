// File > Import of STL, OBJ and 3MF: repaired, placed on the bed, cut by holes, scaled, saved and brought back
import { deflateRawSync } from 'node:zlib';

const C = [[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0], [0, 0, 10], [10, 0, 10], [10, 10, 10], [0, 10, 10]];
const F = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
function stl(faces, size = [1, 1, 1]) {
  const b = Buffer.alloc(84 + faces.length * 50); b.writeUInt32LE(faces.length, 80);
  faces.forEach((f, t) => f.forEach((k, j) => C[k].forEach((x, a) => b.writeFloatLE(x * size[a], 84 + t * 50 + 12 + (j * 3 + a) * 4))));
  return b;
}
// a zip of [name, bytes] with every file deflated (as slicers write 3MF)
function zip(files) {
  const parts = [], cen = []; let off = 0;
  for (const [name, raw] of files) {
    const nm = Buffer.from(name), data = deflateRawSync(raw), h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(nm.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(8, 10); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(nm.length, 28); c.writeUInt32LE(off, 42);
    parts.push(h, nm, data); cen.push(c, nm); off += 30 + nm.length + data.length;
  }
  const cd = Buffer.concat(cen), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, e]);
}

export default async ({ page, L, wait, part, parts, addPart, select, check }) => {
  const last = () => L('JSON.stringify(__lloyd.doc().parts.at(-1))').then(JSON.parse);
  const imp = async (name, buffer) => { await page.setInputFiles('#importFile', { name, mimeType: 'application/octet-stream', buffer }); await wait(500); return last(); };
  const toastText = () => L("document.getElementById('toast').textContent");

  const n0 = await parts(), cube = await imp('cube.stl', stl(F));
  check('a binary STL comes in as an imported mesh, resting in the middle of the bed', (await parts()) === n0 + 1 && cube.type === 'mesh' && JSON.stringify(cube.ms) === '[10,10,10]' && JSON.stringify(cube.p) === '[0,5,0]' && (await L('__lloyd.st.sel')) === cube.id, JSON.stringify(cube));
  check('it reports watertight', /Watertight/.test(await toastText()), await toastText());
  check('it exports', await L(`!!__lloyd.makeBundle([${cube.id}])`));

  const broken = await imp('broken.stl', stl([...F.slice(0, 10), [3, 4, 0], [0, 2, 1]]));
  check('a broken STL is repaired: duplicate dropped, flipped face turned, gap filled', broken.type === 'mesh' && /dropped 1 broken triangle/.test(await toastText()) && /filled 1 gap/.test(await toastText()) && /Watertight/.test(await toastText()), await toastText());
  await page.keyboard.press('z'); await wait(150);

  // OBJ is Y up: a 10 x 20 x 30 (X, Y, Z) box written Y up must come in 30 tall
  const box = C.map(c => [c[0] * 1, c[1] * 2, c[2] * 3]), obj = box.map(c => `v ${c[0]} ${c[2]} ${-c[1]}`).join('\n') + '\n' + [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]].map(f => 'f ' + f.map(k => k + 1).join(' ')).join('\n');
  const ob = await imp('box.obj', Buffer.from(obj));
  check('an OBJ (Y up) comes in standing the right way', JSON.stringify(ob.ms) === '[10,30,20]' && /Watertight/.test(await toastText()), JSON.stringify(ob.ms) + ' ' + await toastText());
  await page.keyboard.press('z'); await wait(150);

  // 3MF written in inches, deflated, with a build transform
  const verts = C.map(c => `<vertex x="${c[0] / 10}" y="${c[1] / 10}" z="${c[2] / 10}"/>`).join(''), tris = F.map(f => `<triangle v1="${f[0]}" v2="${f[1]}" v3="${f[2]}"/>`).join('');
  const model = `<?xml version="1.0"?><model unit="inch" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><object id="1" type="model"><mesh><vertices>${verts}</vertices><triangles>${tris}</triangles></mesh></object></resources><build><item objectid="1" transform="2 0 0 0 1 0 0 0 1 5 5 0"/></build></model>`;
  const rels = '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>';
  const tm = await imp('part.3mf', zip([['_rels/.rels', Buffer.from(rels)], ['3D/3dmodel.model', Buffer.from(model)]]));
  check('a compressed 3MF in inches comes in at the right size, with its transform', tm.type === 'mesh' && Math.abs(tm.ms[0] - 50.8) < 1e-3 && Math.abs(tm.ms[1] - 25.4) < 1e-3 && Math.abs(tm.ms[2] - 25.4) < 1e-3, JSON.stringify(tm.ms) + ' ' + await toastText());
  await page.keyboard.press('z'); await wait(150);

  // holes cut it, the Scale tool stretches it, the inch fix scales it
  await addPart({ type: 'cyl', kind: 'hole', p: [0, 5, 0], d: 4, h: 12, axis: 'y', parent: cube.id });
  const cut = await L(`__lloyd.makeBundle([${cube.id}]).length`), uncut = await L(`(() => { const d = __lloyd.doc(), h = d.parts.pop(); __lloyd.redraw(); const n = __lloyd.makeBundle([${cube.id}]).length; d.parts.push(h); __lloyd.redraw(); return n; })()`);
  check('a hole cuts the imported mesh', cut > uncut, `${cut} vs ${uncut}`);
  await select([cube.id]); await L("__lloyd.setTool('scale')"); await wait(150);
  await page.fill('#scX', '25'); await page.press('#scX', 'Enter'); await wait(250);
  const st1 = await part(cube.id);
  check('the Scale tool stretches an imported mesh', JSON.stringify(st1.sc) === '[2.5,1,1]' && st1.ms[0] === 10, JSON.stringify(st1));
  await page.keyboard.press('z'); await wait(150);
  await L("__lloyd.setTool('move')"); await select([cube.id]); await wait(150);
  check('the part panel names the file and says it is watertight', /cube\.stl: 12 triangles, watertight/.test(await L("document.getElementById('pMeshT').textContent")), await L("document.getElementById('pMeshT').textContent"));
  await page.click('#pInch'); await wait(250);
  const inch = await part(cube.id);
  check('Was in inches scales it 25.4 times, still on the bed', inch.sc && Math.abs(inch.sc[0] - 25.4) < 1e-6 && Math.abs(inch.p[1] - 127) < 1e-3, JSON.stringify(inch));
  await page.keyboard.press('z'); await wait(150);

  // saving: the project file carries the triangles; autosave brings them back after a reload
  const pj = JSON.parse(await L('__lloyd.projectJson()'));
  check('a saved project carries the mesh triangles', pj.meshes && pj.meshes[cube.mesh] && pj.meshes[cube.mesh].tris === 12);
  await wait(400); await page.reload(); await wait(2000); await L("document.getElementById('intro').hidden = true; __lloyd.st.cursorMode = true");
  await L("__lloyd.setTool('move')"); await select([cube.id]); await wait(200);
  check('after a reload the imported mesh is back with its triangles', (await part(cube.id)).type === 'mesh' && /12 triangles/.test(await L("document.getElementById('pMeshT').textContent")), await L("document.getElementById('pMeshT').textContent"));
};
