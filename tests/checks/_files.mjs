// helpers for check files: small test files built in memory (a 10 mm cube as STL and as an Orca-style painted 3MF)
import { deflateRawSync } from 'node:zlib';

export const C = [[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0], [0, 0, 10], [10, 0, 10], [10, 10, 10], [0, 10, 10]];
export const F = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
// a zip of [name, bytes] with every file deflated (as slicers write 3MF)
export function zip(files) {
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
// the cube as an Orca 3MF: the bottom two triangles painted filament 2 (red), the rest the object's own (silver)
export function paintedCube3mf() {
  const tris = F.map((f, k) => `<triangle v1="${f[0]}" v2="${f[1]}" v3="${f[2]}"${k < 2 ? ' paint_color="8"' : ''}/>`).join('');
  const model = `<?xml version="1.0"?><model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><object id="1" type="model"><mesh><vertices>${C.map(c => `<vertex x="${c[0]}" y="${c[1]}" z="${c[2]}"/>`).join('')}</vertices><triangles>${tris}</triangles></mesh></object></resources><build><item objectid="1"/></build></model>`;
  return zip([['3D/3dmodel.model', Buffer.from(model)], ['Metadata/project_settings.config', Buffer.from(JSON.stringify({ filament_colour: ['#BCC2C8', '#E72F1D'] }))]]);
}
