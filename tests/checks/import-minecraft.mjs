// Minecraft builds (Mineways OBJ exports): colours from the MTL file and its texture pictures; hints when they're missing
import { deflateSync } from 'node:zlib';
import { C } from './_files.mjs';

// a PNG of w x h from a pixel function (RGBA)
function png(w, h, px) {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(px(x, y), y * (w * 4 + 1) + 1 + x * 4);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
// a block (Y up, as Mineways writes): top face uses the left tile of a 32 x 16 sheet, the other faces the right tile
const quads = { top: [3, 2, 6, 7], rest: [[0, 3, 2, 1], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]] }; // indices into C (printer Z up)
const vs = C.map(c => `v ${c[0]} ${c[2]} ${-c[1]}`).join('\n');
const uv = 'vt 0 0\nvt 0.5 0\nvt 0.5 1\nvt 0 1\nvt 0.5 0\nvt 1 0\nvt 1 1\nvt 0.5 1';
const face = (q, t0) => 'f ' + q.map((k, j) => `${k + 1}/${t0 + j}`).join(' ');
const obj = (mtl = true) => `${mtl ? 'mtllib world.mtl\n' : ''}${vs}\n${uv}\nusemtl Grass\n${face([4, 5, 6, 7], 1)}\nusemtl Lapis\n${quads.rest.map(q => face(q, 5)).join('\n')}`;
const sheet = png(32, 16, (x, y) => x < 16 ? [220, 30, 30, 255] : (x > 28 && y < 3 ? [255, 255, 255, 0] : [40, 90, 230, 255])); // red | blue with a see-through corner
const file = (name, text) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.isBuffer(text) ? text : Buffer.from(text) });

export default async ({ page, L, wait, parts, check }) => {
  const toastText = () => L("document.getElementById('toast').textContent");
  const imp = async files => { const n0 = await parts(); await page.setInputFiles('#importFile', files); await page.waitForFunction(n => window.__lloyd.doc().parts.length > n, n0, { timeout: 20000 }).catch(() => {}); await wait(200); return L('JSON.stringify(__lloyd.doc().parts.at(-1))').then(JSON.parse); };
  const undo = async () => { await page.keyboard.press('z'); await wait(150); };

  const a = await imp([file('world.obj', obj())]);
  check('an OBJ on its own says where its colours are', a.type === 'mesh' && !a.cmap && /No colours: they are in world\.mtl/.test(await toastText()), await toastText()); await undo();

  const b = await imp([file('world.obj', obj()), file('world.mtl', 'newmtl Grass\nKd 0.86 0.12 0.12\nnewmtl Lapis\nKd 0.16 0.35 0.9\n')]);
  check('with its MTL file the blocks get their plain colours', Array.isArray(b.cmap) && b.cmap.length === 2 && b.cmap[0] === 3 && b.cmap[1] === 4, JSON.stringify(b.cmap) + ' ' + await toastText()); await undo();

  const texMtl = 'newmtl Grass\nKd 1 1 1\nmap_Kd tex/terrain.png\nnewmtl Lapis\nKd 1 1 1\nmap_Kd tex/terrain.png\n';
  const c = await imp([file('world.obj', obj()), file('world.mtl', texMtl), file('terrain.png', sheet)]);
  check('with its texture picture each block takes the colour of its tile', Array.isArray(c.cmap) && c.cmap.length === 2 && c.cmap[0] === 3 && c.cmap[1] === 4, JSON.stringify(c.cmap) + ' ' + await toastText()); await undo();

  const d = await imp([file('world.obj', obj()), file('world.mtl', texMtl)]);
  check('a missing texture picture is named, and the plain MTL colour stands in', /texture picture it uses didn't come along \(terrain\.png\)/.test(await toastText()) && Array.isArray(d.cmap), await toastText()); await undo();

  // dropping the files on the window imports the same way
  const n0 = await parts();
  await page.evaluate(([o, m, p]) => {
    const dt = new DataTransfer(), u8 = b64 => Uint8Array.from(atob(b64), ch => ch.charCodeAt(0));
    dt.items.add(new File([o], 'world.obj')); dt.items.add(new File([m], 'world.mtl')); dt.items.add(new File([u8(p)], 'terrain.png', { type: 'image/png' }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, cancelable: true }));
  }, [obj(), texMtl, sheet.toString('base64')]);
  await page.waitForFunction(n => window.__lloyd.doc().parts.length > n, n0, { timeout: 20000 }).catch(() => {}); await wait(200);
  const e = await L('JSON.stringify(__lloyd.doc().parts.at(-1))').then(JSON.parse);
  check('dropping the OBJ, MTL and picture together brings the colours', e.type === 'mesh' && Array.isArray(e.cmap) && e.cmap[0] === 3 && e.cmap[1] === 4, JSON.stringify(e) + ' ' + await toastText());
};
