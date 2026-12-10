// importer: reads STL (binary and text), OBJ and 3MF files into one repaired triangle mesh.
// Pure arrays in, pure arrays out: no three.js, no model. The result is in world coordinates (Y up, mm),
// centred on its bounding box: { v: Float32Array (x, y, z per corner), i: Uint32Array (3 per triangle),
// size: [x, y, z], tris, open (edges still not closed after repair), fixed: { welded, dropped, flipped, filled } }.

/* reading. Every reader returns printer coordinates (Z up) in the file's own units as a flat triangle soup
   (9 numbers per triangle), and a scale to mm when the file says its units (3MF does; STL and OBJ don't). */
function readStl(buf) {
  const dv = new DataView(buf), n = buf.byteLength >= 84 ? dv.getUint32(80, true) : 0;
  if (buf.byteLength === 84 + n * 50 && n > 0) { // binary: 80-byte header, count, 50 bytes per triangle
    const out = new Float32Array(n * 9);
    for (let t = 0; t < n; t++) for (let k = 0; k < 9; k++) out[t * 9 + k] = dv.getFloat32(84 + t * 50 + 12 + k * 4, true);
    return out;
  }
  const text = new TextDecoder().decode(buf), out = [], re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/g; let m;
  while ((m = re.exec(text))) out.push(+m[1], +m[2], +m[3]);
  if (!out.length || out.length % 9 || out.some(x => !isFinite(x))) throw new Error('This STL file has no triangles I can read');
  return new Float32Array(out);
}
function readObj(buf) {
  const lines = new TextDecoder().decode(buf).split(/\r?\n/), v = [], out = [];
  for (const line of lines) {
    const w = line.trim().split(/\s+/);
    if (w[0] === 'v') v.push([+w[1], +w[2], +w[3]]);
    else if (w[0] === 'f') { // polygons are fanned into triangles; indices may be negative (counted from the end)
      const ix = w.slice(1).map(s => { const k = parseInt(s, 10); return k < 0 ? v.length + k : k - 1; });
      for (let j = 1; j + 1 < ix.length; j++) for (const k of [ix[0], ix[j], ix[j + 1]]) { const p = v[k]; if (!p) throw new Error('This OBJ file points at a corner that is not there'); out.push(p[0], p[1], p[2]); }
    }
  }
  if (!out.length) throw new Error('This OBJ file has no faces');
  // OBJ files are usually Y up (Mineways, Blender's default export): turn them to printer Z up
  const z = new Float32Array(out.length); for (let i = 0; i < out.length; i += 3) { z[i] = out[i]; z[i + 1] = -out[i + 2]; z[i + 2] = out[i + 1]; }
  return z;
}
// 3MF: a zip holding 3D/3dmodel.model (XML). Every build item is placed with its transform; components are followed.
async function unzip(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf), files = {};
  let e = buf.byteLength - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('This 3MF file is not a readable zip');
  let o = dv.getUint32(e + 16, true); const n = dv.getUint16(e + 10, true);
  for (let k = 0; k < n; k++) {
    const method = dv.getUint16(o + 10, true), csize = dv.getUint32(o + 20, true), nl = dv.getUint16(o + 28, true), xl = dv.getUint16(o + 30, true), cl = dv.getUint16(o + 32, true), lo = dv.getUint32(o + 42, true);
    const name = new TextDecoder().decode(u8.subarray(o + 46, o + 46 + nl)); o += 46 + nl + xl + cl;
    const start = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true), data = u8.subarray(start, start + csize);
    files[name] = { method, data };
  }
  return async name => {
    const f = files[name] || files[Object.keys(files).find(k => k.toLowerCase() === name.toLowerCase())]; if (!f) return null;
    if (f.method === 0) return f.data;
    if (f.method !== 8) throw new Error('This 3MF file uses a zip compression I can\'t read');
    return new Uint8Array(await new Response(new Blob([f.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  };
}
const UNITS = { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 };
async function read3mf(buf) {
  const get = await unzip(buf), rels = await get('_rels/.rels');
  let path = '3D/3dmodel.model';
  if (rels) { const m = /Target="\/?([^"]+\.model)"/i.exec(new TextDecoder().decode(rels)); if (m) path = m[1]; }
  const xml = await get(path); if (!xml) throw new Error('This 3MF file has no model inside');
  const dom = new DOMParser().parseFromString(new TextDecoder().decode(xml), 'application/xml'), model = dom.getElementsByTagName('model')[0];
  const unit = UNITS[(model && model.getAttribute('unit')) || 'millimeter'] || 1, objects = {};
  for (const ob of dom.getElementsByTagName('object')) objects[ob.getAttribute('id')] = ob;
  const mat = s => { const a = (s || '').trim().split(/\s+/).map(Number); return a.length === 12 ? a : [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]; };
  const mul = (A, B) => { const r = []; for (let c = 0; c < 4; c++) for (let k = 0; k < 3; k++) r[c * 3 + k] = (c < 3 ? 0 : A[9 + k]) + [0, 1, 2].reduce((s, j) => s + B[c * 3 + j] * A[j * 3 + k], 0); return r; };
  const out = [];
  const emit = (id, T, depth) => {
    const ob = objects[id]; if (!ob || depth > 8) return;
    const mesh = ob.getElementsByTagName('mesh')[0];
    if (mesh) {
      const vs = [...mesh.getElementsByTagName('vertex')].map(x => { const p = [+x.getAttribute('x'), +x.getAttribute('y'), +x.getAttribute('z')]; return [0, 1, 2].map(k => p[0] * T[k] + p[1] * T[3 + k] + p[2] * T[6 + k] + T[9 + k]); });
      for (const t of mesh.getElementsByTagName('triangle')) for (const a of ['v1', 'v2', 'v3']) { const p = vs[+t.getAttribute(a)]; if (p) out.push(...p); }
    }
    for (const c of ob.getElementsByTagName('component')) emit(c.getAttribute('objectid'), mul(mat(c.getAttribute('transform')), T), depth + 1);
  };
  const items = [...dom.getElementsByTagName('item')];
  if (items.length) items.forEach(it => emit(it.getAttribute('objectid'), mat(it.getAttribute('transform')), 0));
  else Object.keys(objects).forEach(id => emit(id, mat(), 0));
  if (!out.length) throw new Error('This 3MF file has no triangles');
  return { soup: new Float32Array(out), unit };
}
export async function readMeshFile(name, buf) {
  const ext = name.toLowerCase().split('.').pop();
  if (ext === 'stl') return { soup: readStl(buf), unit: 1 };
  if (ext === 'obj') return { soup: readObj(buf), unit: 1 };
  if (ext === '3mf') return read3mf(buf);
  throw new Error(`${name} isn't an STL, OBJ or 3MF file`);
}
export const MESH_EXT = /\.(stl|obj|3mf)$/i;

/* repair: weld corners, drop broken and repeated triangles, face every triangle the same way and outward, fill
   small gaps, then count what is still open. soup = printer coordinates; unit = mm per file unit. */
export function repairMesh(soup, unit = 1) {
  const n = soup.length / 9;
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < soup.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], soup[i + k]); mx[k] = Math.max(mx[k], soup[i + k]); }
  const diag = Math.hypot(...mx.map((v, k) => v - mn[k])) * unit, tol = Math.max(1e-4, diag * 1e-6);
  // weld: corners closer than tol become one (grid hash); printer (x, y, z) -> world (x, z, -y) in mm
  const map = new Map(), pos = [], idx = new Uint32Array(n * 3);
  for (let c = 0; c < n * 3; c++) {
    const X = soup[c * 3] * unit, Y = soup[c * 3 + 2] * unit, Z = -soup[c * 3 + 1] * unit;
    const key = Math.round(X / tol) + ',' + Math.round(Y / tol) + ',' + Math.round(Z / tol);
    let k = map.get(key); if (k === undefined) { k = pos.length / 3; map.set(key, k); pos.push(X, Y, Z); } idx[c] = k;
  }
  const welded = n * 3 - pos.length / 3;
  // drop triangles with a repeated corner, no area, or the same three corners as another
  const P = k => [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]];
  const area2 = (a, b, c) => { const A = P(a), B = P(b), C = P(c), u = [0, 1, 2].map(k => B[k] - A[k]), v = [0, 1, 2].map(k => C[k] - A[k]); return Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]); };
  const seen = new Set(); let T = [];
  for (let t = 0; t < n; t++) {
    const a = idx[t * 3], b = idx[t * 3 + 1], c = idx[t * 3 + 2];
    if (a === b || b === c || a === c || area2(a, b, c) < tol * tol * 1e-3) continue;
    const key = [a, b, c].sort((x, y) => x - y).join(); if (seen.has(key)) continue; seen.add(key); T.push([a, b, c]);
  }
  const dropped = n - T.length;
  // face direction: neighbours across an edge must run that edge opposite ways; walk each connected piece and flip
  // triangles that disagree, then turn the whole piece outward if its volume comes out negative
  const ek = (a, b) => a < b ? a * 4294967296 + b : b * 4294967296 + a;
  const edges = new Map(); T.forEach((t, ti) => { for (let j = 0; j < 3; j++) { const k = ek(t[j], t[(j + 1) % 3]); const l = edges.get(k); if (l) l.push(ti); else edges.set(k, [ti]); } });
  const dirOf = (t, a, b) => { for (let j = 0; j < 3; j++) if (t[j] === a && t[(j + 1) % 3] === b) return 1; return -1; };
  const done = new Uint8Array(T.length); let flipped = 0;
  for (let s = 0; s < T.length; s++) {
    if (done[s]) continue; done[s] = 1; const piece = [s], stack = [s];
    while (stack.length) {
      const ti = stack.pop(), t = T[ti];
      for (let j = 0; j < 3; j++) {
        const a = t[j], b = t[(j + 1) % 3], l = edges.get(ek(a, b)); if (!l || l.length !== 2) continue;
        const o = l[0] === ti ? l[1] : l[0]; if (done[o]) continue;
        if (dirOf(T[o], a, b) === 1) { T[o] = [T[o][0], T[o][2], T[o][1]]; flipped++; } // runs the edge the same way: flip it
        done[o] = 1; piece.push(o); stack.push(o);
      }
    }
    let vol = 0; for (const ti of piece) { const [A, B, C] = T[ti].map(P); vol += A[0] * (B[1] * C[2] - B[2] * C[1]) - A[1] * (B[0] * C[2] - B[2] * C[0]) + A[2] * (B[0] * C[1] - B[1] * C[0]); }
    if (vol < 0) for (const ti of piece) { T[ti] = [T[ti][0], T[ti][2], T[ti][1]]; flipped++; }
  }
  // fill small gaps: follow the open edges round each gap and close it with a fan from a new middle corner
  const open = new Map(); // start corner -> end corner of each open edge, running the way the gap's lid must
  for (const t of T) for (let j = 0; j < 3; j++) { const a = t[j], b = t[(j + 1) % 3]; if (edges.get(ek(a, b)).length === 1) open.set(b, a); }
  let filled = 0;
  for (const start of [...open.keys()]) {
    if (!open.has(start)) continue; const loop = [start]; let cur = open.get(start), ok = false;
    while (loop.length <= 200) { if (cur === start) { ok = true; break; } if (!open.has(cur) || loop.includes(cur)) break; loop.push(cur); cur = open.get(cur); }
    loop.forEach(k => open.delete(k)); if (!ok || loop.length < 3) continue;
    const c = pos.length / 3, m = [0, 1, 2].map(k => loop.reduce((s, q) => s + pos[q * 3 + k], 0) / loop.length); pos.push(...m);
    loop.forEach((a, j) => T.push([a, loop[(j + 1) % loop.length], c])); filled++;
  }
  // what is still open (or has more than two triangles on one edge) after repair
  const count = new Map(); for (const t of T) for (let j = 0; j < 3; j++) { const k = ek(t[j], t[(j + 1) % 3]); count.set(k, (count.get(k) || 0) + 1); }
  let bad = 0; for (const v of count.values()) if (v !== 2) bad++;
  // centre on the bounding box
  mn = [Infinity, Infinity, Infinity]; mx = [-Infinity, -Infinity, -Infinity];
  const used = new Uint8Array(pos.length / 3); T.forEach(t => t.forEach(k => { used[k] = 1; }));
  for (let k = 0; k < used.length; k++) if (used[k]) for (let j = 0; j < 3; j++) { mn[j] = Math.min(mn[j], pos[k * 3 + j]); mx[j] = Math.max(mx[j], pos[k * 3 + j]); }
  // keep only the corners triangles use, renumbered
  const c = mn.map((v, j) => (v + mx[j]) / 2), re = new Int32Array(used.length).fill(-1); let nv = 0;
  for (let k = 0; k < used.length; k++) if (used[k]) re[k] = nv++;
  const v = new Float32Array(nv * 3); for (let k = 0; k < used.length; k++) if (used[k]) for (let j = 0; j < 3; j++) v[re[k] * 3 + j] = pos[k * 3 + j] - c[j];
  const i = new Uint32Array(T.length * 3); T.forEach((t, ti) => { i[ti * 3] = re[t[0]]; i[ti * 3 + 1] = re[t[1]]; i[ti * 3 + 2] = re[t[2]]; });
  return { v, i, size: mx.map((x, j) => +(x - mn[j]).toFixed(4)), tris: T.length, open: bad, fixed: { welded, dropped, flipped, filled } };
}
