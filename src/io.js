// io: autosave, loading saved work, and export (zip holding a 3MF with colours and an STL).
import { zipSync } from 'fflate';
import * as THREE from 'three';
import { plateOf, plateOffset } from './model.js';
import { doc, snapshot, validDoc, hexOk, SAVE_VERSION, cuttersOf, blendPartners, clipboardOf, meshes, meshKeys, meshesJson, loadMeshesJson, fonts, fontKeys, fontsJson, loadFontsJson, images, imageKeys, imagesJson, loadImagesJson, pics } from './model.js';
import { solidGeo, unionGeometries, unionColoured, splitMeshData } from './geom.js';
import { paintMesh } from './paint.js';
import { emit } from './events.js';

import { prefs, DEFAULT_HOTBAR, PREFS_KEY, st, THEMES, SCENES } from './state.js';

const KEY = 'lloyd3d.v1', OLD_KEYS = ['axiomcad.v1'];

// preferences (hotbar layout and, later, view settings) are per browser, not per model
export function savePrefs() { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (e) {} }
export function loadPrefs(knownTools) {
  let p = null; try { p = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null'); } catch (e) {}
  prefs.known = knownTools.slice(); // saved with the hotbar, so a later new tool can be told apart
  if (!p) return;
  if (Array.isArray(p.hotbar) && p.hotbar.length === 9) prefs.hotbar = p.hotbar.map(id => knownTools.includes(id) ? id : null);
  if (!prefs.hotbar.some(Boolean)) prefs.hotbar = DEFAULT_HOTBAR.slice();
  // a tool new since this hotbar was saved goes into its default slot if that slot is empty; tools you already
  // had (and may have taken off on purpose) stay off. Hotbars saved before this list existed knew every tool but Scale.
  const seen = Array.isArray(p.known) ? p.known : knownTools.filter(id => id !== 'scale');
  DEFAULT_HOTBAR.forEach((id, i) => { if (id && !seen.includes(id) && !prefs.hotbar.includes(id) && !prefs.hotbar[i]) prefs.hotbar[i] = id; });
  if (p.units === 'in' || p.units === 'mm') prefs.units = p.units;
  if (p.bg === null || /^#[0-9a-f]{6}$/i.test(p.bg || '')) prefs.bg = p.bg ?? null;
  if (/^#[0-9a-f]{6}$/i.test(p.plateColor || '') && (p.scene || p.plateColor !== '#7a5c30')) prefs.plateColor = p.plateColor; // the old default plate becomes birch, unless it was chosen in Appearance
  if (THEMES[p.theme]) prefs.theme = p.theme;
  if (SCENES[p.scene]) prefs.scene = p.scene; else if (p.bg) prefs.scene = 'colour'; // a colour picked before Appearance existed stays
  if (p.accent === null || /^#[0-9a-f]{6}$/i.test(p.accent || '')) prefs.accent = p.accent ?? null;
  if (typeof p.showPlate === 'boolean') prefs.showPlate = p.showPlate;
  if (typeof p.fit === 'number' && p.fit >= 0 && p.fit <= 2) prefs.fit = p.fit;
  if (typeof p.line === 'number' && p.line >= 0.1 && p.line <= 2) prefs.line = p.line;
  if (typeof p.layer === 'number' && p.layer >= 0.04 && p.layer <= 1) prefs.layer = p.layer;
  if (['auto', 'high', 'low'].includes(p.gpu)) prefs.gpu = p.gpu;
  if (typeof p.aa === 'boolean') prefs.aa = p.aa;
  if (typeof p.res === 'number' && p.res >= 0.5 && p.res <= 1) prefs.res = p.res;
  if (Number.isInteger(p.threads) && p.threads >= 0 && p.threads <= 16) prefs.threads = p.threads;
  if (typeof p.light === 'boolean') prefs.light = p.light;
  const f = p.fil, num = (v, lo, hi) => typeof v === 'number' && v >= lo && v <= hi;
  if (f && typeof f === 'object') {
    if (typeof f.mat === 'string' && f.mat.length < 40) prefs.fil.mat = f.mat;
    if (num(f.dens, 0.5, 3)) prefs.fil.dens = f.dens; if (num(f.dia, 1, 3.5)) prefs.fil.dia = f.dia;
    if (num(f.kg, 0, 10000)) prefs.fil.kg = f.kg; if (num(f.infill, 0, 100)) prefs.fil.infill = f.infill;
    if (Number.isInteger(f.walls) && f.walls >= 1 && f.walls <= 10) prefs.fil.walls = f.walls;
  }
}

export function save() { try { localStorage.setItem(KEY, snapshot()); } catch (e) {} saveMeshes(); }

/* imported meshes (and imported fonts, keyed 'font:' + key, and reference pictures, keyed 'img:' + key) are too big
   for localStorage: autosave keeps them in IndexedDB, one record per key */
const DB = 'lloyd3d', STORE = 'meshes';
const openDb = () => new Promise((ok, no) => { if (!window.indexedDB) return no(new Error('no IndexedDB')); const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(STORE); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const stored = new Set(); let warnedDb = false;
async function saveMeshes() {
  const keys = [...meshKeys(doc.parts), ...fontKeys(doc.parts).map(k => 'font:' + k), ...imageKeys(doc.refs, doc.parts, doc.texPresets, doc.patterns).map(k => 'img:' + k)].filter(k => !stored.has(k) && libOf(k).lib.has(libOf(k).k)); if (!keys.length) return;
  keys.forEach(k => stored.add(k));
  try { const db = await openDb(), tx = db.transaction(STORE, 'readwrite'); keys.forEach(k => tx.objectStore(STORE).put(libOf(k).lib.get(libOf(k).k), k)); await new Promise((ok, no) => { tx.oncomplete = ok; tx.onerror = () => no(tx.error); }); db.close(); }
  catch (e) { keys.forEach(k => stored.delete(k)); if (!warnedDb) { warnedDb = true; emit('toast', 'Imported meshes can\'t be kept in this browser between visits: use File > Save project to keep them'); } }
}
// which library a stored record belongs to, and its key there
const libOf = key => { const s = String(key); return s.startsWith('font:') ? { lib: fonts, k: s.slice(5) } : s.startsWith('img:') ? { lib: images, k: s.slice(4) } : { lib: meshes, k: s }; };
// boot: bring back the meshes the saved model uses, and drop any the model no longer uses
export async function loadSavedMeshes(d) {
  const want = new Set([...meshKeys(d.parts), ...d.parts.filter(p => p.type === 'text' && /^f/.test(p.font || '')).map(p => 'font:' + p.font), ...(Array.isArray(d.refs) ? d.refs : []).map(r => 'img:' + r.img), ...d.parts.flatMap(p => (Array.isArray(p.tex) ? p.tex : []).map(L => L && L.img).filter(Boolean)).map(k => 'img:' + k), ...(Array.isArray(d.texPresets) ? d.texPresets : []).map(q => q && q.img).filter(Boolean).map(k => 'img:' + k)]); if (!window.indexedDB) return;
  try {
    const db = await openDb(), tx = db.transaction(STORE, 'readwrite'), st = tx.objectStore(STORE);
    await new Promise(ok => { const r = st.openCursor(); r.onsuccess = () => { const c = r.result; if (!c) return ok(); if (want.has(c.key)) { const { lib, k } = libOf(c.key); if (!lib.has(k)) lib.set(k, c.value); stored.add(c.key); } else c.delete(); c.continue(); }; r.onerror = () => ok(); });
    db.close();
  } catch (e) {}
}
export function loadSaved() {
  for (const k of [KEY, ...OLD_KEYS]) { try { const s = JSON.parse(localStorage.getItem(k) || 'null'); if (validDoc(s)) return s; } catch (e) {} }
  return null;
}

// every solid with its holes cut; painted parts carry a slot per triangle (slots)
// the solids to print (all of them, or only those in ids), each cut by every hole in the model
/* with several build plates, "everything" means the plate being worked on, and each part comes back to the middle of
   its own plate (so it lands on the printer's bed where it sits on its plate) */
function solidsForExport(ids) {
  const holes = doc.parts.filter(p => p.kind === 'hole'), only = ids ? new Set(ids) : null, many = doc.plates > 1;
  return doc.parts.filter(p => p.kind === 'solid' && (only ? only.has(p.id) : !many || plateOf(p) === st.plate)).map(p => {
    const c = solidGeo(p, cuttersOf(p, holes), blendPartners(p, holes)), o = many ? plateOffset(plateOf(p)) : [0, 0, 0], home = g => o[0] || o[2] ? g.clone().translate(-o[0], 0, -o[2]) : g;
    if (p.paint && p.paint.length) { const r = paintMesh(c.geo, p, c.slots, { pics, palette: doc.palette }); return { slot: p.color, geo: home(r.geo), slots: r.slots }; }
    if (c.slots) return { slot: p.color, geo: home(c.geo), slots: c.slots }; // an imported mesh's own colours
    return { slot: p.color, geo: home(c.geo) };
  });
}
/* bake holes into a part: its finished surface (holes cut, blend, texture, twist, bottom chamfer, paint) as a mesh for
   the mesh library: corners welded and centred on its box, a colour per triangle when it has more than one slot */
export function bakedMesh(id) {
  const p = doc.parts.find(q => q.id === id); if (!p || p.kind !== 'solid') return null;
  const [s] = solidsForExport([id]); if (!s) return null;
  const pos = s.geo.attributes.position, map = new Map(), v = [], i = [];
  for (let k = 0; k < pos.count; k++) { const x = pos.getX(k), y = pos.getY(k), z = pos.getZ(k), key = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`; let n = map.get(key); if (n === undefined) { n = v.length / 3; map.set(key, n); v.push(x, y, z); } i.push(n); }
  const lo = [0, 1, 2].map(a => Math.min(...v.filter((_, k) => k % 3 === a))), hi = [0, 1, 2].map(a => Math.max(...v.filter((_, k) => k % 3 === a))), c = lo.map((m, a) => (m + hi[a]) / 2);
  const V = Float32Array.from(v.map((x, k) => x - c[k % 3])), I = Uint32Array.from(i), tris = I.length / 3;
  let C = null, cols = null;
  if (s.slots && new Set(s.slots).size > 1) { const used = [...new Set(s.slots)]; cols = used.map(sl => doc.palette[sl]); C = Uint8Array.from(s.slots, sl => used.indexOf(sl)); }
  return { v: V, i: I, c: C, cols, slots: C ? [...new Set(s.slots)] : null, tris, open: 0, size: hi.map((m, a) => m - lo[a]), centre: c };
}
// split with pegs: the part's finished surface cut in two at world coordinate at along world axis a
export function splitHalves(id, a, at, pegs) { const m = bakedMesh(id); return m ? splitMeshData(m, a, at, pegs, prefs.fit) : null; }
// merge duplicate vertices and convert to printer coordinates (Z up)
function weld(geo) {
  const pos = geo.attributes.position, map = new Map(), verts = [], tris = [], idx = [];
  for (let i = 0; i < pos.count; i++) {
    const X = pos.getX(i), Y = -pos.getZ(i), Z = pos.getY(i), key = Math.round(X * 1e4) + ',' + Math.round(Y * 1e4) + ',' + Math.round(Z * 1e4);
    let id = map.get(key); if (id === undefined) { id = verts.length / 3; map.set(key, id); verts.push(X, Y, Z); } idx.push(id);
  }
  const kept = []; // the source triangle of each kept triangle
  for (let i = 0; i + 2 < idx.length; i += 3) { const a = idx[i], b = idx[i + 1], c = idx[i + 2]; if (a !== b && b !== c && a !== c) { tris.push(a, b, c); kept.push(i / 3); } }
  return { verts, tris, kept };
}
const ff = v => String(+v.toFixed(4));
// Bambu/Orca (paint_color) and PrusaSlicer (slic3rpe:mmu_segmentation) mark a painted triangle with its extruder:
// 1 -> "4", 2 -> "8", 3 -> "0C", 4 -> "1C" … (slot s is extruder s + 1)
const paintCode = s => { const e = s + 1; return e < 3 ? (e << 2).toString(16).toUpperCase() : (e - 3).toString(16).toUpperCase() + 'C'; };
/* the 3MF: one object holding everything, placed in the middle of the bed (doc.bed), so the slicer opens it ready to
   print with its colours together. Every triangle carries its slot as standard 3MF colour (basematerials; Bambu Studio,
   Cura and others match these to the loaded filaments), painted triangles also the paint marks Bambu/Orca (paint_color)
   and PrusaSlicer (slic3rpe:mmu_segmentation) read; the slots' triangles are grouped into volumes, one per slot (or one
   per painted shell), each set to its extruder in Metadata/Slic3r_PE_model.config, which PrusaSlicer and Orca read. */
function build3mf(items, pack = 0) {
  const slots = [...new Set(items.flatMap(i => i.slots ? [...new Set(i.slots)] : [i.slot]))].sort((a, b) => a - b);
  const mats = slots.map(s => `<base name="Slot ${s + 1}" displaycolor="${(hexOk(doc.palette[s]) ? doc.palette[s] : '#999999').toUpperCase()}FF"/>`).join('');
  const vs = [], ts = [], vols = [], counts = new Map(); let off = 0;
  const add = (it, slotOf, painted) => {
    const { verts, tris, kept } = weld(it.geo), first = ts.length;
    for (let i = 0; i < verts.length; i += 3) vs.push(`<vertex x="${ff(verts[i])}" y="${ff(verts[i + 1])}" z="${ff(verts[i + 2])}"/>`);
    for (let i = 0; i < tris.length; i += 3) {
      const s = slotOf(kept[i / 3]), code = paintCode(s); counts.set(s, (counts.get(s) || 0) + 1);
      ts.push(`<triangle v1="${tris[i] + off}" v2="${tris[i + 1] + off}" v3="${tris[i + 2] + off}" pid="1" p1="${slots.indexOf(s)}"${painted ? ` paint_color="${code}" slic3rpe:mmu_segmentation="${code}"` : ''}/>`);
    }
    off += verts.length / 3; return ts.length > first ? { first, last: ts.length - 1 } : null;
  };
  for (const s of slots) { // plain solids: a volume per slot
    let r = null; for (const it of items.filter(i => !i.slots && i.slot === s)) { const q = add(it, () => s, false); if (q) r = r ? { first: r.first, last: q.last } : q; }
    if (r) vols.push({ ...r, slot: s, name: `Slot ${s + 1}` });
  }
  for (const it of items.filter(i => i.slots)) { // painted shells: a volume each, in its most used slot, painted per triangle
    const c = new Map(); for (const x of it.slots) c.set(x, (c.get(x) || 0) + 1);
    const r = add(it, k => it.slots[k], true); if (r) vols.push({ ...r, slot: [...c].sort((a, b) => b[1] - a[1])[0][0], name: 'Painted part' });
  }
  const main = [...counts].sort((a, b) => b[1] - a[1])[0][0], painted = items.some(i => i.slots);
  const [bw, bd] = doc.bed, at = `1 0 0 0 1 0 0 0 1 ${ff(bw / 2)} ${ff(bd / 2)} 0`; // printer coordinates are bed-centred; slicers count from its corner
  const meta = `<metadata name="Application">Lloyd3D</metadata><metadata name="Title">Lloyd3D model</metadata><metadata name="slic3rpe:Version3mf">1</metadata>${painted ? '<metadata name="slic3rpe:MmPaintingVersion">1</metadata>' : ''}`;
  const model = `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:slic3rpe="http://schemas.slic3r.org/3mf/2017/06">${meta}<resources><basematerials id="1">${mats}</basematerials><object id="2" type="model" name="Lloyd3D model" pid="1" pindex="${slots.indexOf(main)}"><mesh><vertices>${vs.join('')}</vertices><triangles>${ts.join('')}</triangles></mesh></object></resources><build><item objectid="2" transform="${at}"/></build></model>`;
  const config = `<?xml version="1.0" encoding="UTF-8"?>\n<config>\n <object id="2" instances_count="1">\n  <metadata type="object" key="name" value="Lloyd3D model"/>\n`
    + vols.map(v => `  <volume firstid="${v.first}" lastid="${v.last}">\n   <metadata type="volume" key="name" value="${v.name}"/>\n   <metadata type="volume" key="volume_type" value="ModelPart"/>\n   <metadata type="volume" key="extruder" value="${v.slot + 1}"/>\n  </volume>\n`).join('') + ' </object>\n</config>\n';
  const types = '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/><Default Extension="config" ContentType="text/xml"/></Types>';
  const rels = '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>';
  const te = new TextEncoder();
  return zip([{ name: '[Content_Types].xml', data: te.encode(types) }, { name: '_rels/.rels', data: te.encode(rels) }, { name: '3D/3dmodel.model', data: te.encode(model) }, { name: 'Metadata/Slic3r_PE_model.config', data: te.encode(config) }], pack);
}
function buildStl(items) {
  let n = 0; for (const it of items) n += Math.floor(it.geo.attributes.position.count / 3);
  const buf = new ArrayBuffer(84 + n * 50), dv = new DataView(buf), hdr = 'Lloyd3D export, mm, Z up';
  for (let i = 0; i < hdr.length; i++) dv.setUint8(i, hdr.charCodeAt(i));
  dv.setUint32(80, n, true); let o = 84; const V3 = THREE.Vector3, a = new V3(), b = new V3(), c = new V3(), nn = new V3(), t = new V3();
  for (const it of items) {
    const pos = it.geo.attributes.position;
    for (let i = 0; i + 2 < pos.count; i += 3) {
      [a, b, c].forEach((v, j) => v.set(pos.getX(i + j), -pos.getZ(i + j), pos.getY(i + j)));
      nn.subVectors(b, a).cross(t.subVectors(c, a)).normalize();
      for (const v of [nn, a, b, c]) { dv.setFloat32(o, v.x, true); dv.setFloat32(o + 4, v.y, true); dv.setFloat32(o + 8, v.z, true); o += 12; }
      dv.setUint16(o, 0, true); o += 2;
    }
  }
  return new Uint8Array(buf);
}
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
// uncompressed (stored) zip
/* a zip: stored as is (pack = 0, what the checks read), or deflated (pack = the level, what export saves: a textured
   model's 3MF shrinks about five times) */
function zip(files, pack = 0) {
  if (pack) return zipSync(Object.fromEntries(files.map(f => [f.name, [f.data, { level: pack }]])));
  const te = new TextEncoder(), parts = [], central = []; let off = 0;
  for (const f of files) {
    const name = te.encode(f.name), crc = crc32(f.data), h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(10, 0, true); h.setUint16(12, 33, true);
    h.setUint32(14, crc, true); h.setUint32(18, f.data.length, true); h.setUint32(22, f.data.length, true); h.setUint16(26, name.length, true);
    parts.push(new Uint8Array(h.buffer), name, f.data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(14, 33, true);
    c.setUint32(16, crc, true); c.setUint32(20, f.data.length, true); c.setUint32(24, f.data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    central.push(new Uint8Array(c.buffer), name); off += 30 + name.length + f.data.length;
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
  const all = [...parts, ...central, new Uint8Array(e.buffer)], out = new Uint8Array(all.reduce((s, p) => s + p.length, 0)); let o = 0;
  for (const p of all) { out.set(p, o); o += p.length; } return out;
}
// colour OBJ: shared corners (watertight) and one material per slot (part.mtl), for slicers' colour import
function buildObj(items) {
  const lines = ['# Lloyd3D export, mm, Z up', 'mtllib part.mtl'], used = new Set(); let off = 1;
  for (const it of items) {
    const { verts, tris, kept } = weld(it.geo);
    for (let i = 0; i < verts.length; i += 3) lines.push(`v ${ff(verts[i])} ${ff(verts[i + 1])} ${ff(verts[i + 2])}`);
    let cur = -1;
    for (let i = 0; i < tris.length; i += 3) {
      const s = it.slots ? it.slots[kept[i / 3]] : it.slot; if (s !== cur) { cur = s; used.add(s); lines.push(`usemtl slot${s + 1}`); }
      lines.push(`f ${tris[i] + off} ${tris[i + 1] + off} ${tris[i + 2] + off}`);
    }
    off += verts.length / 3;
  }
  const lin = c => { const v = parseInt(c, 16) / 255; return +v.toFixed(4); };
  const mtl = [...used].sort((a, b) => a - b).map(s => { const h = hexOk(doc.palette[s]) ? doc.palette[s] : '#999999'; return `newmtl slot${s + 1}\nKd ${lin(h.slice(1, 3))} ${lin(h.slice(3, 5))} ${lin(h.slice(5, 7))}\n`; }).join('\n');
  const te = new TextEncoder(); return { obj: te.encode(lines.join('\n') + '\n'), mtl: te.encode(mtl) };
}
/* the OBJ on its own (one file, nothing beside it): the same watertight model with a group per slot, and each corner's
   colour written after it (v x y z r g b), which Blender, MeshLab and Bambu Studio read; a corner where colours meet
   takes the colour most of its triangles have */
function buildObjSolo(items) {
  const lines = ['# Lloyd3D export, mm, Z up; corner colours are the filament slots'], rgb = s => { const h = hexOk(doc.palette[s]) ? doc.palette[s] : '#999999'; return [1, 3, 5].map(i => +(parseInt(h.slice(i, i + 2), 16) / 255).toFixed(4)).join(' '); };
  let off = 1;
  for (const it of items) {
    const { verts, tris, kept } = weld(it.geo), n = verts.length / 3, slotOf = i => it.slots ? it.slots[kept[i / 3]] : it.slot, votes = new Array(n);
    for (let i = 0; i < tris.length; i += 3) { const s = slotOf(i); for (let j = 0; j < 3; j++) { const v = tris[i + j], m = votes[v] || (votes[v] = new Map()); m.set(s, (m.get(s) || 0) + 1); } }
    for (let k = 0; k < n; k++) { const m = votes[k], s = m ? [...m].sort((a, b) => b[1] - a[1])[0][0] : it.slot; lines.push(`v ${ff(verts[k * 3])} ${ff(verts[k * 3 + 1])} ${ff(verts[k * 3 + 2])} ${rgb(s)}`); }
    let cur = -1;
    for (let i = 0; i < tris.length; i += 3) { const s = slotOf(i); if (s !== cur) { cur = s; lines.push(`g slot${s + 1}`, `usemtl slot${s + 1}`); } lines.push(`f ${tris[i] + off} ${tris[i + 1] + off} ${tris[i + 2] + off}`); }
    off += n;
  }
  return new TextEncoder().encode(lines.join('\n') + '\n');
}
// one watertight shell per filament slot (Manifold union); separate shells if the union isn't possible
function mergeBySlot(items) {
  const slots = [...new Set(items.map(i => i.slot))];
  return slots.flatMap(s => { const geos = items.filter(i => i.slot === s).map(i => i.geo), u = unionGeometries(geos); return u ? [{ slot: s, geo: u }] : geos.map(geo => ({ slot: s, geo })); });
}
// the shells to write: with paint, everything joins into one shell that keeps each triangle's slot; without, one per slot
function exportItems(ids) {
  const all = solidsForExport(ids); if (!all.length) return null;
  const paintedModel = all.some(i => i.slots), items = paintedModel ? (u => u ? [u] : all.map(i => i.slots ? i : { ...i, slots: new Uint8Array(i.geo.attributes.position.count / 3).fill(i.slot) }))(unionColoured(all)) : mergeBySlot(all);
  return { items, paintedModel };
}
/* weight and cost: each slot's solids joined (so overlaps count once, holes cut), then a slicer-like guess at what
   prints: a skin of the wall lines all over the surface (walls, top and bottom alike) plus the infill share of what is
   inside it; solid = every bit filled. Grams from the filament's density, metres from its diameter. */
function volArea(geo) {
  const a = geo.attributes.position, ix = geo.index, n = ix ? ix.count : a.count; let vol = 0, area = 0;
  const P = k => [a.getX(k), a.getY(k), a.getZ(k)];
  for (let t = 0; t < n; t += 3) {
    const [p, q, r] = [0, 1, 2].map(j => P(ix ? ix.getX(t + j) : t + j));
    vol += (p[0] * (q[1] * r[2] - q[2] * r[1]) - p[1] * (q[0] * r[2] - q[2] * r[0]) + p[2] * (q[0] * r[1] - q[1] * r[0])) / 6;
    const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], v = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
    area += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
  }
  return { vol: Math.abs(vol), area };
}
// each slot's joined volume and surface (the slow part: joins and cuts); null with nothing to print
export function printVolumes(ids) {
  const all = solidsForExport(ids); if (!all.length) return null;
  const slots = mergeBySlot(all.map(i => ({ slot: i.slot, geo: i.geo }))).reduce((m, it) => { const r = volArea(it.geo), o = m.get(it.slot) || { vol: 0, area: 0 }; m.set(it.slot, { vol: o.vol + r.vol, area: o.area + r.area }); return m; }, new Map());
  return [...slots].sort((a, b) => a[0] - b[0]).map(([slot, r]) => ({ slot, ...r }));
}
// grams, metres and cost from those volumes and the filament (quick: redone as the settings change)
export function printCost(vols, fil = prefs.fil) {
  const skin = fil.walls * prefs.line, rate = fil.dens / 1000, perM = Math.PI * (fil.dia / 2) ** 2 * 1000; // g per mm³; mm³ per metre
  const rows = vols.map(({ slot, vol, area }) => { const shell = Math.min(vol, area * skin), printed = shell + (vol - shell) * fil.infill / 100, g = printed * rate;
    return { slot, vol, area, solid: vol * rate, grams: g, metres: printed / perM, cost: g / 1000 * fil.kg }; });
  const sum = k => rows.reduce((s, r) => s + r[k], 0);
  return { rows, total: { vol: sum('vol'), area: sum('area'), solid: sum('solid'), grams: sum('grams'), metres: sum('metres'), cost: sum('cost') } };
}
export const printEstimate = (ids, fil = prefs.fil) => { const v = printVolumes(ids); return v ? printCost(v, fil) : null; };
export function makeBundle(ids, pack = 0) {
  const e = exportItems(ids); if (!e) return null; const { items, paintedModel } = e;
  const { obj, mtl } = buildObj(items);
  const readme = (paintedModel ? 'part.3mf is one painted object: every triangle carries its filament slot (standard 3MF colour, plus the paint marks Orca and PrusaSlicer read). '
    : 'part.3mf is one object with a part per filament slot, each in its colour and set to its extruder. ')
    + 'It opens in the middle of the bed. ' 
    + 'part.obj + part.mtl are the same model with a colour per slot, for slicers that import colour OBJ (Bambu Studio, Orca, Creality Print) and match the colours to your filaments. part.stl is all solids in one file, no colour. Units: mm, Z up. Made with Lloyd3D.\n';
  return zip([{ name: 'part.3mf', data: build3mf(items, pack) }, { name: 'part.obj', data: obj }, { name: 'part.mtl', data: mtl }, { name: 'part.stl', data: buildStl(items) }, { name: 'README.txt', data: new TextEncoder().encode(readme) }], pack);
}
// the 3MF on its own (opens straight in the slicer)
export const make3mf = (ids, pack = 0) => { const e = exportItems(ids); return e ? build3mf(e.items, pack) : null; };
export async function export3mf(ids) {
  const bytes = make3mf(ids, 6); if (!bytes) return emit('toast', 'Nothing to export yet');
  return saveFile(!ids && doc.plates > 1 ? `plate-${st.plate + 1}.3mf` : 'part.3mf', new Blob([bytes], { type: 'model/3mf' }));
}
// the OBJ on its own
export const makeObj = ids => { const e = exportItems(ids); return e ? buildObjSolo(e.items) : null; };
export async function exportObj(ids) {
  const bytes = makeObj(ids); if (!bytes) return emit('toast', 'Nothing to export yet');
  return saveFile(ids ? 'selection.obj' : doc.plates > 1 ? `plate-${st.plate + 1}.obj` : 'part.obj', new Blob([bytes], { type: 'model/obj' }));
}
// ids: export only these parts (the selection); otherwise the whole model
export async function exportFiles(ids) {
  const bytes = makeBundle(ids, 6); if (!bytes) return emit('toast', ids ? 'Select solid parts first, then export the selection' : 'Nothing to export yet');
  return saveFile(ids ? 'selection-print-files.zip' : doc.plates > 1 ? `plate-${st.plate + 1}-print-files.zip` : 'part-print-files.zip', new Blob([bytes], { type: 'application/zip' }));
}

/* project files: the whole document as JSON (.lloyd3d.json) */
// a project file: the document plus the triangles of any imported meshes its parts use
const wrapProject = d => JSON.stringify({ app: 'Lloyd3D', version: SAVE_VERSION, doc: d, meshes: meshesJson(meshKeys(d.parts)), fonts: fontsJson(fontKeys(d.parts)), images: imagesJson(imageKeys(d.refs, d.parts, d.texPresets, d.patterns)) }, null, 1);
export const projectJson = () => wrapProject(JSON.parse(snapshot()));
export function saveProject() { return saveFile('model.lloyd3d.json', new Blob([projectJson()], { type: 'application/json' })); }
// a project file holding only the selected parts (with the holes attached to them), the palette, bed and patterns
export function selectionJson(ids) {
  const parts = clipboardOf(ids); if (!parts.length) return null;
  const d = JSON.parse(snapshot()); d.parts = parts; d.nextId = Math.max(...parts.map(p => p.id)) + 1; d.refs = []; return wrapProject(d);
}
export function saveSelection(ids) {
  const j = selectionJson(ids); if (!j) return emit('toast', 'Select parts first, then save the selection');
  saveFile('selection.lloyd3d.json', new Blob([j], { type: 'application/json' }));
}
// the document inside a project file's text, or null when it isn't a valid Lloyd3D project; its meshes join the library
export function parseProject(text) {
  try { const j = JSON.parse(text), d = j && j.app === 'Lloyd3D' ? j.doc : j; if (!validDoc(d)) return null; if (j.meshes) loadMeshesJson(j.meshes); if (j.fonts) loadFontsJson(j.fonts); if (j.images) loadImagesJson(j.images); return d; } catch (e) { return null; }
}

// Saves through the desktop app's Save dialog (desktop/preload.js) or the Claude artifact downloads capability when
// present, otherwise a normal browser download. Resolves true when it was saved (a browser download always counts).
export async function saveFile(name, blob) {
  const desk = window.lloydDesktop;
  if (desk && desk.save) {
    try { const at = await desk.save(name, new Uint8Array(await blob.arrayBuffer())); emit('toast', at ? 'Saved ' + at : 'Save cancelled'); return !!at; }
    catch (e) { emit('toast', 'Couldn’t save ' + name); return false; }
  }
  let dl = null; try { dl = window.claude && window.claude.use ? await window.claude.use('downloads') : null; } catch (e) { dl = null; }
  if (dl) {
    try { await dl.save({ filename: name, data: blob }); emit('toast', 'Saved ' + name); return true; }
    catch (e) { const c = e && e.code; emit('toast', c === 'declined' ? 'Download cancelled' : c === 'host_unavailable' ? 'This app can’t save files. Try a browser on a computer.' : 'Couldn’t save the file'); return false; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000); emit('toast', 'Downloaded ' + name); return true;
}
