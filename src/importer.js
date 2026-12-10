// importer: reads STL (binary and text), OBJ (with its MTL colours) and 3MF (with Orca, Bambu and PrusaSlicer paint
// and 3MF colours) into one repaired triangle mesh. Pure arrays in, pure arrays out: no three.js, no model. The
// result is in world coordinates (Y up, mm), centred on its bounding box: { v: Float32Array (x, y, z per corner),
// i: Uint32Array (3 per triangle), c: Uint8Array (a colour per triangle: index into cols, 255 = none) or null,
// cols: ['#rrggbb', …] or null, size: [x, y, z], tris, open (edges still not closed), fixed: { welded, dropped, flipped, filled } }.

/* reading. Every reader returns { pos: corners in printer coordinates (Z up) in the file's own units, idx: 3 corner
   numbers per triangle, tc: a colour per triangle (index into cols, 255 = none) or null, cols, unit: mm per file unit
   (3MF says; STL and OBJ don't, so 1) }. */
const soupOf = pos => ({ pos, idx: Uint32Array.from({ length: pos.length / 3 }, (_, k) => k), tc: null, cols: null, unit: 1 });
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
/* OBJ: v and f lines (polygons fanned into triangles, negative indices counted from the end). Colours come from the
   MTL file when it came along: usemtl picks the material of the faces after it; a material with a texture picture
   (map_Kd) that came along too (as Mineways exports Minecraft blocks: one picture per block, or one sheet of them)
   gives each triangle the average colour of the patch of picture it shows, see-through pixels left out; otherwise the
   material's plain colour (Kd). images: lower-case file name -> { w, h, data (RGBA bytes) }.
   Also says what was missing: mtllib (the MTL file it names, when none came along) and missingTex (pictures it uses
   that didn't come along). */
const baseName = s => s.replace(/\\/g, '/').split('/').pop().toLowerCase();
function readObj(buf, mtlText, images = new Map()) {
  const text = new TextDecoder().decode(buf), lines = text.split(/\r?\n/), v = [], vt = [], idx = [], tuv = [], tmat = [], mats = [], matIx = new Map();
  const kd = {}, tex = {};
  if (mtlText) {
    let cur = null;
    for (const l of mtlText.split(/\r?\n/)) {
      const w = l.trim().split(/\s+/);
      if (w[0] === 'newmtl') cur = w.slice(1).join(' ');
      else if (w[0] === 'Kd' && cur) kd[cur] = w.slice(1, 4).map(x => Math.round(Math.min(1, Math.max(0, +x)) * 255));
      else if (w[0] === 'map_Kd' && cur) tex[cur] = baseName(w[w.length - 1]); // options like -s come before the file name
    }
  }
  let mat = -1;
  for (const line of lines) {
    const w = line.trim().split(/\s+/);
    if (w[0] === 'v') v.push(+w[1], +w[2], +w[3]);
    else if (w[0] === 'vt') vt.push(+w[1], +(w[2] || 0));
    else if (w[0] === 'usemtl') { const name = w.slice(1).join(' '); if (!matIx.has(name)) { matIx.set(name, mats.length); mats.push(name); } mat = matIx.get(name); }
    else if (w[0] === 'f') {
      const cs = w.slice(1).map(s => { const p = s.split('/'), k = parseInt(p[0], 10), t = p[1] ? parseInt(p[1], 10) : NaN; return [k < 0 ? v.length / 3 + k : k - 1, isNaN(t) ? -1 : t < 0 ? vt.length / 2 + t : t - 1]; });
      if (cs.some(c => !(c[0] >= 0 && c[0] < v.length / 3))) throw new Error('This OBJ file points at a corner that is not there');
      for (let j = 1; j + 1 < cs.length; j++) { for (const c of [cs[0], cs[j], cs[j + 1]]) { idx.push(c[0]); tuv.push(c[1]); } tmat.push(mat); }
    }
  }
  if (!idx.length) throw new Error('This OBJ file has no faces');
  // a colour per triangle: the picture patch's average, else the plain colour; near-equal colours share one entry
  const cols = [], colIx = new Map(), patch = new Map(), missing = new Set();
  const colourOf = rgb => {
    const q = rgb.map(x => Math.min(255, Math.round(x / 8) * 8)), h = '#' + q.map(x => x.toString(16).padStart(2, '0')).join('');
    let k = colIx.get(h); if (k !== undefined) return k;
    if (cols.length < 255) { k = cols.length; cols.push(h); colIx.set(h, k); return k; }
    let best = 0, bd = Infinity; cols.forEach((c, i) => { const d = [1, 3, 5].reduce((s, o, j) => s + (parseInt(c.slice(o, o + 2), 16) - q[j]) ** 2, 0); if (d < bd) { bd = d; best = i; } }); return best;
  };
  const average = (img, u0, v0, u1, v1) => { // the patch of the picture between two UV corners (v counts up from the bottom; wraps)
    const fl = x => x - Math.floor(x), x0 = Math.floor(fl(u0) * img.w), y0 = Math.floor((1 - fl(v1 === 1 ? 0.999999 : v1)) * img.h), span = [Math.max(1, Math.round((u1 - u0) * img.w)), Math.max(1, Math.round((v1 - v0) * img.h))];
    const key = img.key + ':' + x0 + ',' + y0 + ',' + span; let a = patch.get(key); if (a) return a;
    let r = 0, g = 0, b = 0, wsum = 0;
    for (let y = 0; y < Math.min(span[1], img.h); y++) for (let x = 0; x < Math.min(span[0], img.w); x++) {
      const px = ((y0 + y) % img.h) * img.w + ((x0 + x) % img.w), al = img.data[px * 4 + 3] / 255; r += img.data[px * 4] * al; g += img.data[px * 4 + 1] * al; b += img.data[px * 4 + 2] * al; wsum += al;
    }
    a = wsum > 0 ? [r / wsum, g / wsum, b / wsum] : null; patch.set(key, a); return a;
  };
  const tc = new Uint8Array(tmat.length).fill(255); let any = false;
  for (let t = 0; t < tmat.length; t++) {
    const name = mats[tmat[t]]; if (name === undefined) continue;
    let rgb = null;
    if (tex[name]) {
      const img = images.get(tex[name]);
      if (!img) missing.add(tex[name]);
      else if (tuv[t * 3] >= 0) { if (!img.key) img.key = tex[name]; const us = [0, 1, 2].map(j => vt[tuv[t * 3 + j] * 2]), vs = [0, 1, 2].map(j => vt[tuv[t * 3 + j] * 2 + 1]), u0 = Math.min(...us), v0 = Math.min(...vs); rgb = average(img, u0, v0, Math.max(...us), Math.max(...vs)); }
    }
    if (!rgb && kd[name]) rgb = kd[name];
    if (rgb) { tc[t] = colourOf(rgb); any = true; }
  }
  // OBJ files are usually Y up (Mineways, Blender's default export): turn them to printer Z up
  const pos = new Float32Array(v.length); for (let i = 0; i < v.length; i += 3) { pos[i] = v[i]; pos[i + 1] = -v[i + 2]; pos[i + 2] = v[i + 1]; }
  const lib = /^\s*mtllib\s+(.+)$/m.exec(text);
  return { pos, idx: Uint32Array.from(idx), tc: any ? tc : null, cols: any ? cols : null, unit: 1, mtllib: !mtlText && lib ? lib[1].trim() : null, missingTex: [...missing] };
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
const attrsOf = s => { const o = {}, re = /([\w:]+)="([^"]*)"/g; let m; while ((m = re.exec(s))) o[m[1]] = m[2]; return o; };
// one attribute's value from a tag's attribute text, quickly (a million triangles)
const attr = (s, name) => { const k = s.indexOf(' ' + name + '="'); if (k < 0) return null; const a = k + name.length + 3; return s.slice(a, s.indexOf('"', a)); };
const hex6 = h => (h || '').replace('#', '').slice(0, 6).toLowerCase().padStart(6, '0');
// 3MF transforms are 12 numbers (3x3 then the move), points are rows: p' = p·M
const mat = s => { const a = (s || '').trim().split(/\s+/).map(Number); return a.length === 12 && a.every(isFinite) ? a : [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]; };
const then = (A, B) => { const r = new Array(12); for (let i = 0; i < 4; i++) for (let k = 0; k < 3; k++) r[i * 3 + k] = (i === 3 ? B[9 + k] : 0) + A[i * 3] * B[k] + A[i * 3 + 1] * B[3 + k] + A[i * 3 + 2] * B[6 + k]; return r; }; // A, then B
/* Orca, Bambu and PrusaSlicer paint (paint_color / slic3rpe:mmu_segmentation): hex digits read from the end, holding a
   tree of triangle splits whose leaves name a filament (0 = the object's own). The triangle takes the filament that
   covers most of it. Returns 0 for the object's own filament, else the filament number. */
const paintMemo = new Map();
function paintFilament(s) {
  let r = paintMemo.get(s); if (r !== undefined) return r;
  const bits = []; for (let k = s.length - 1; k >= 0; k--) { const v = parseInt(s[k], 16) || 0; bits.push(v & 1, (v >> 1) & 1, (v >> 2) & 1, (v >> 3) & 1); }
  let at = 0; const take = n => { let v = 0; for (let b = 0; b < n; b++) v |= (bits[at++] || 0) << b; return v; };
  const area = new Map();
  const walk = (w, depth) => {
    const split = take(2);
    if (split && depth < 20) { take(2); for (let c = 0; c <= split; c++) walk(w / (split + 1), depth + 1); return; }
    let st = take(2); if (st === 3) { let more = take(4); st = 3 + more; while (more === 15 && at < bits.length) { more = take(4); st += more; } }
    area.set(st, (area.get(st) || 0) + w);
  };
  walk(1, 0); r = 0; let best = -1; for (const [st, w] of area) if (w > best) { best = w; r = st; }
  paintMemo.set(s, r); return r;
}
// 3MF: a zip holding 3D/3dmodel.model (XML), which may point at more model files (p:path, as Orca and Bambu write).
// Every build item is placed with its transform and components are followed into whichever file holds them.
// Colours: slicer paint with the project's filament colours (Orca and Bambu: Metadata/project_settings.config;
// PrusaSlicer: Metadata/Slic3r_PE.config), else 3MF base materials and colour groups (pid / p1).
async function read3mf(buf) {
  const get = await unzip(buf), dec = new TextDecoder(), text = async p => { const b = await get(p.replace(/^\//, '')); return b ? dec.decode(b) : null; };
  const rels = await text('_rels/.rels'); let root = '3D/3dmodel.model';
  if (rels) { const m = /Target="\/?([^"]+\.model)"/i.exec(rels); if (m) root = m[1]; }
  const files = new Map(); // model file path -> { objects: id -> { mesh text or components }, mats: id -> [hex], unit }
  async function load(path) {
    path = path.replace(/^\//, ''); if (files.has(path)) return files.get(path);
    const x = await text(path); if (!x) throw new Error(`This 3MF file is missing ${path}`);
    const head = /<model\b([^>]*)>/.exec(x), F = { objects: new Map(), mats: new Map(), unit: UNITS[(head && attrsOf(head[1]).unit) || 'millimeter'] || 1, build: [] };
    const re = /<object\b([^>]*)>([\s\S]*?)<\/object>/g; let m;
    while ((m = re.exec(x))) { const a = attrsOf(m[1]); F.objects.set(a.id, { a, body: m[2] }); }
    const mre = /<(?:\w+:)?(basematerials|colorgroup)\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?\1>/g;
    while ((m = mre.exec(x))) { const id = attrsOf(m[2]).id, list = []; const cre = m[1] === 'basematerials' ? /displaycolor="([^"]+)"/g : /\bcolor="([^"]+)"/g; let c; while ((c = cre.exec(m[3]))) list.push('#' + hex6(c[1])); F.mats.set(id, list); }
    const bre = /<item\b([^>]*)\/?>/g; while ((m = bre.exec(x))) F.build.push(attrsOf(m[1]));
    files.set(path, F); return F;
  }
  const R = await load(root);
  // the project's filament colours and each object's own filament (Orca, Bambu, PrusaSlicer)
  let filaments = null; const ownFil = new Map();
  const ps = await text('Metadata/project_settings.config');
  if (ps) { try { const j = JSON.parse(ps); if (Array.isArray(j.filament_colour)) filaments = j.filament_colour.map(h => '#' + hex6(h)); } catch (e) {} }
  if (!filaments) { const pc = await text('Metadata/Slic3r_PE.config'); const m = pc && /;\s*(?:filament|extruder)_colour\s*=\s*(.+)/.exec(pc); if (m) filaments = m[1].split(';').map(h => '#' + hex6(h.trim())); }
  const ms = (await text('Metadata/model_settings.config')) || (await text('Metadata/Slic3r_PE_model.config'));
  if (ms) {
    const ore = /<object\b([^>]*)>([\s\S]*?)<\/object>/g; let m;
    while ((m = ore.exec(ms))) {
      const id = attrsOf(m[1]).id, own = /key="extruder"\s+value="(\d+)"/.exec(m[2].split(/<(?:part|volume)\b/)[0]); if (own) ownFil.set('o' + id, +own[1]);
      const pre = /<(?:part|volume)\b([^>]*)>([\s\S]*?)<\/(?:part|volume)>/g; let q;
      while ((q = pre.exec(m[2]))) { const e = /key="extruder"\s+value="(\d+)"/.exec(q[2]); if (e) ownFil.set('p' + attrsOf(q[1]).id, +e[1]); }
    }
  }
  const pos = [], idx = [], tcs = [], cols = [];
  const colourIndex = h => { let k = cols.indexOf(h); if (k < 0) { if (cols.length >= 255) return 255; k = cols.length; cols.push(h); } return k; };
  const filCol = n => filaments && filaments[n - 1] ? colourIndex(filaments[n - 1]) : 255;
  let anyColour = false;
  function emit(F, id, T, depth, fil) {
    const ob = F.objects.get(id); if (!ob || depth > 8) return;
    const unit = F.unit / R.unit; // corners come out in the root file's unit
    if (ob.body.includes('<mesh')) {
      const base = pos.length / 3, vre = /<vertex\b([^>]*)>/g; let m;
      while ((m = vre.exec(ob.body))) { const s = m[1], x = +attr(s, 'x') * unit, y = +attr(s, 'y') * unit, z = +attr(s, 'z') * unit; pos.push(x * T[0] + y * T[3] + z * T[6] + T[9], x * T[1] + y * T[4] + z * T[7] + T[10], x * T[2] + y * T[5] + z * T[8] + T[11]); }
      const pid0 = ob.a.pid, p0 = ob.a.pindex, tre = /<triangle\b([^>]*)>/g, own = fil || 1;
      while ((m = tre.exec(ob.body))) {
        const s = m[1]; idx.push(base + +attr(s, 'v1'), base + +attr(s, 'v2'), base + +attr(s, 'v3'));
        let c = 255; const pc = attr(s, 'paint_color') ?? attr(s, 'slic3rpe:mmu_segmentation');
        if (filaments) { let fn = pc ? paintFilament(pc) : 0; if (!fn || fn > filaments.length) fn = own; c = filCol(fn); } // a filament the project doesn't have prints as the object's own
        else { const pid = attr(s, 'pid') ?? pid0, k = attr(s, 'p1') ?? p0, list = pid != null ? F.mats.get(pid) || R.mats.get(pid) : null; if (list && list[+k]) c = colourIndex(list[+k]); }
        if (c !== 255) anyColour = true; tcs.push(c);
      }
    }
    const cre = /<component\b([^>]*)\/?>/g; let m;
    while ((m = cre.exec(ob.body))) {
      const a = attrsOf(m[1]), path = a['p:path'], oid = a.objectid;
      const sub = path ? files.get(path.replace(/^\//, '')) : F; if (!sub) continue;
      emit(sub, oid, then(mat(a.transform), T), depth + 1, ownFil.get('p' + oid) || fil);
    }
  }
  // follow every model file the components point at before placing anything
  const queue = [R];
  while (queue.length) { const F = queue.pop(); for (const ob of F.objects.values()) { const re = /p:path="([^"]+)"/g; let m; while ((m = re.exec(ob.body))) if (!files.has(m[1].replace(/^\//, ''))) queue.push(await load(m[1])); } }
  const items = R.build.length ? R.build : [...R.objects.keys()].map(id => ({ objectid: id }));
  for (const it of items) emit(R, it.objectid, mat(it.transform), 0, ownFil.get('o' + it.objectid) || 0);
  if (!idx.length) throw new Error('This 3MF file has no triangles I can read');
  return { pos: new Float32Array(pos), idx: Uint32Array.from(idx), tc: anyColour ? Uint8Array.from(tcs) : null, cols: anyColour ? cols : null, unit: R.unit };
}
// name = the file's name, buf = its bytes; mtl = the text of an OBJ's MTL file and images its texture pictures
// (lower-case file name -> { w, h, data }), when they came along
export async function readMeshFile(name, buf, mtl = null, images) {
  const ext = name.toLowerCase().split('.').pop();
  if (ext === 'stl') return soupOf(readStl(buf));
  if (ext === 'obj') return readObj(buf, mtl, images);
  if (ext === '3mf') return read3mf(buf);
  throw new Error(`${name} isn't an STL, OBJ or 3MF file`);
}
export const MESH_EXT = /\.(stl|obj|3mf)$/i;

/* repair: weld corners, drop broken and repeated triangles, face every triangle the same way and outward, fill
   small gaps, then count what is still open. r = what a reader returned. Hash tables are typed arrays so a million
   triangles stay quick. */
// a table of integer triples (open addressing): find(a, b, c) -> slot or -1; add(a, b, c) -> slot (new or found)
function tripleTable(n) {
  const cap = 1 << Math.ceil(Math.log2(Math.max(16, n * 2))), mask = cap - 1, K = new Int32Array(cap * 3), used = new Uint8Array(cap);
  const slot = (a, b, c) => { let h = (Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(c, 83492791)) & mask; while (used[h] && !(K[h * 3] === a && K[h * 3 + 1] === b && K[h * 3 + 2] === c)) h = (h + 1) & mask; return h; };
  return { find(a, b, c) { const h = slot(a, b, c); return used[h] ? h : -1; }, add(a, b, c) { const h = slot(a, b, c); if (!used[h]) { used[h] = 1; K[h * 3] = a; K[h * 3 + 1] = b; K[h * 3 + 2] = c; this.isNew = true; } else this.isNew = false; return h; }, cap };
}
export function repairMesh(r) {
  const { pos: src, idx, unit = 1 } = r, n = idx.length / 3, tcIn = r.tc;
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < src.length; i += 3) for (let k = 0; k < 3; k++) { const v = src[i + k]; if (v < mn[k]) mn[k] = v; if (v > mx[k]) mx[k] = v; }
  const diag = Math.hypot(...mx.map((v, k) => v - mn[k])) * unit, tol = Math.max(1e-4, diag * 1e-6);
  // weld: corners closer than tol become one; printer (x, y, z) -> world (x, z, -y) in mm
  const nv = src.length / 3, remap = new Int32Array(nv), W = tripleTable(nv), slotV = new Int32Array(W.cap), pos = [];
  for (let k = 0; k < nv; k++) {
    const X = src[k * 3] * unit, Y = src[k * 3 + 2] * unit, Z = -src[k * 3 + 1] * unit;
    const h = W.add(Math.round(X / tol), Math.round(Y / tol), Math.round(Z / tol));
    if (W.isNew) { slotV[h] = pos.length / 3; pos.push(X, Y, Z); } remap[k] = slotV[h];
  }
  const welded = nv - pos.length / 3;
  // drop triangles with a repeated corner, no area, or the same three corners as another
  const P = pos, area2 = (a, b, c) => { const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2]; return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx); };
  const D = tripleTable(n), T = [], TC = [], minA = tol * tol * 1e-3;
  for (let t = 0; t < n; t++) {
    const a = remap[idx[t * 3]], b = remap[idx[t * 3 + 1]], c = remap[idx[t * 3 + 2]];
    if (a === b || b === c || a === c || area2(a, b, c) < minA) continue;
    const lo = Math.min(a, b, c), hi = Math.max(a, b, c); D.add(lo, a + b + c - lo - hi, hi); if (!D.isNew) continue;
    T.push(a, b, c); TC.push(tcIn ? tcIn[t] : 255);
  }
  let nt = T.length / 3; const dropped = n - nt;
  // edges: each unordered corner pair -> the (up to) two triangles on it, and how many there are
  const edgesOf = () => {
    const E = tripleTable(nt * 3), e1 = new Int32Array(E.cap).fill(-1), e2 = new Int32Array(E.cap).fill(-1), ec = new Int32Array(E.cap);
    for (let t = 0; t < nt; t++) for (let j = 0; j < 3; j++) { const a = T[t * 3 + j], b = T[t * 3 + (j + 1) % 3], h = E.add(Math.min(a, b), Math.max(a, b), 0); if (ec[h] === 0) e1[h] = t; else if (ec[h] === 1) e2[h] = t; ec[h]++; }
    return { E, e1, e2, ec, at: (a, b) => E.find(Math.min(a, b), Math.max(a, b), 0) };
  };
  // face direction: neighbours across an edge must run it opposite ways; walk each connected piece flipping
  // triangles that disagree, then turn the whole piece outward if its volume comes out negative
  let G = edgesOf(); const runs = (t, a, b) => { for (let j = 0; j < 3; j++) if (T[t * 3 + j] === a && T[t * 3 + (j + 1) % 3] === b) return true; return false; };
  const flip = t => { const x = T[t * 3 + 1]; T[t * 3 + 1] = T[t * 3 + 2]; T[t * 3 + 2] = x; };
  const done = new Uint8Array(nt), stack = new Int32Array(nt); let flipped = 0;
  for (let s0 = 0; s0 < nt; s0++) {
    if (done[s0]) continue; done[s0] = 1; const piece = [s0]; let sp = 0; stack[sp++] = s0;
    while (sp) {
      const t = stack[--sp];
      for (let j = 0; j < 3; j++) {
        const a = T[t * 3 + j], b = T[t * 3 + (j + 1) % 3], h = G.at(a, b); if (G.ec[h] !== 2) continue;
        const o = G.e1[h] === t ? G.e2[h] : G.e1[h]; if (done[o]) continue;
        if (runs(o, a, b)) { flip(o); flipped++; } // runs the edge the same way: flip it
        done[o] = 1; piece.push(o); stack[sp++] = o;
      }
    }
    let vol = 0; for (const t of piece) { const a = T[t * 3] * 3, b = T[t * 3 + 1] * 3, c = T[t * 3 + 2] * 3; vol += P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) - P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c]); }
    if (vol < 0) for (const t of piece) { flip(t); flipped++; }
  }
  // fill small gaps: follow the open edges round each gap and close it with a fan from a new middle corner,
  // coloured like the triangle beside the gap
  const open = new Map(), side = new Map(); // start corner -> end corner of each open edge (the way the lid runs); its triangle
  for (let t = 0; t < nt; t++) for (let j = 0; j < 3; j++) { const a = T[t * 3 + j], b = T[t * 3 + (j + 1) % 3]; if (G.ec[G.at(a, b)] === 1) { open.set(b, a); side.set(b, t); } }
  let filled = 0;
  for (const start of [...open.keys()]) {
    if (!open.has(start)) continue; const loop = [start], col = TC[side.get(start)]; let cur = open.get(start), ok = false;
    while (loop.length <= 200) { if (cur === start) { ok = true; break; } if (!open.has(cur) || loop.includes(cur)) break; loop.push(cur); cur = open.get(cur); }
    loop.forEach(k => open.delete(k)); if (!ok || loop.length < 3) continue;
    const c = pos.length / 3; for (let k = 0; k < 3; k++) pos.push(loop.reduce((s, q) => s + pos[q * 3 + k], 0) / loop.length);
    loop.forEach((a, j) => { T.push(a, loop[(j + 1) % loop.length], c); TC.push(col); }); filled++;
  }
  nt = T.length / 3;
  // what is still open (or has more than two triangles on one edge) after repair
  G = edgesOf(); let bad = 0; for (let h = 0; h < G.E.cap; h++) if (G.ec[h] && G.ec[h] !== 2) bad++;
  // keep only the corners triangles use, renumbered and centred on their bounding box
  const used = new Uint8Array(pos.length / 3); for (let k = 0; k < T.length; k++) used[T[k]] = 1;
  mn = [Infinity, Infinity, Infinity]; mx = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < used.length; k++) if (used[k]) for (let j = 0; j < 3; j++) { const v = pos[k * 3 + j]; if (v < mn[j]) mn[j] = v; if (v > mx[j]) mx[j] = v; }
  const ctr = mn.map((v, j) => (v + mx[j]) / 2), re = new Int32Array(used.length).fill(-1); let nk = 0;
  for (let k = 0; k < used.length; k++) if (used[k]) re[k] = nk++;
  const v = new Float32Array(nk * 3); for (let k = 0; k < used.length; k++) if (used[k]) for (let j = 0; j < 3; j++) v[re[k] * 3 + j] = pos[k * 3 + j] - ctr[j];
  const i = new Uint32Array(T.length); for (let k = 0; k < T.length; k++) i[k] = re[T[k]];
  const c = tcIn ? Uint8Array.from(TC) : null;
  return { v, i, c, cols: c ? r.cols : null, size: mx.map((x, j) => +(x - mn[j]).toFixed(4)), tris: nt, open: bad, fixed: { welded, dropped, flipped, filled }, mtllib: r.mtllib || null, missingTex: r.missingTex || [] };
}
