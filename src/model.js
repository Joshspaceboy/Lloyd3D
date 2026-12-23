// model: the document. Plain JSON parts, palette and version. The single source of truth.
// Only ops.js changes it (through commit). Other modules read it.
import { HEADS, screwWidest, nutSpan, jointSpan, jointDims, JOINTS, chainRings, rackDims } from './mech.js';
export const AX = 'xyz';
import { outlinePoint } from './sweep.js';
export const SAVE_VERSION = 1;
export const DEFAULT_BED = [256, 256, 256]; // printer width X, depth Y, height Z in mm
// 16 filament slots (Orca's colour limit). Older models saved with 8 get the last 8 defaults added.
export const SLOTS = 16;
export const DEF_PAL = ['#ff7a1a', '#1d1d20', '#f4f1ea', '#e23b2e', '#1f6fe0', '#2fa35a', '#f5c518', '#8c9096',
  '#7b3fc4', '#f28cb8', '#7a4a2a', '#c9a227', '#a7d8f0', '#3a5a40', '#00a3a3', '#d9d0bd'];
export const hexOk = h => /^#[0-9a-f]{6}$/i.test(h);

// patterns: saved texture-creator patterns { type, slots, size, angle, px?, img?, dither? } (see paint.js)
// texPresets: saved 3D texture presets { name, type, ...its settings, optional cols } (see texture.js TEX_PRESETS)
/* refs: reference images, pictures pinned in the world to trace over (never printed). Each { id, img (key in the
   image library), name, face 'top' | 'front' | 'side' (which view it faces: lying on the plate, or upright facing
   the front or the right side), c (centre, world mm), w (width mm), a (height / width), turn (degrees about its own
   facing), op (opacity 0.1–1), optional hidden, over (drawn through parts), flip (mirrored) } */
export let doc = { version: SAVE_VERSION, parts: [], nextId: 1, palette: DEF_PAL.slice(), bed: DEFAULT_BED.slice(), plates: 1, patterns: [], refs: [], texPresets: [] };

// a loaded document with defaults filled in for anything older saves lack
export function normalizeDoc(d) {
  return { version: SAVE_VERSION, parts: d.parts, nextId: d.nextId, palette: Array.isArray(d.palette) && d.palette.length >= 8 ? [...d.palette.slice(0, SLOTS), ...DEF_PAL.slice(d.palette.length)].slice(0, SLOTS) : DEF_PAL.slice(),
    bed: Array.isArray(d.bed) && d.bed.length === 3 && d.bed.every(v => v > 0) ? d.bed : DEFAULT_BED.slice(),
    plates: Number.isInteger(d.plates) && d.plates >= 1 && d.plates <= MAX_PLATES ? d.plates : 1,
    patterns: Array.isArray(d.patterns) ? d.patterns : [],
    texPresets: Array.isArray(d.texPresets) ? d.texPresets.filter(q => q && typeof q.type === 'string' && typeof q.name === 'string') : [],
    refs: Array.isArray(d.refs) ? d.refs.filter(r => r && typeof r.img === 'string' && Array.isArray(r.c) && r.w > 0 && r.a > 0) : [] };
}
export function replaceDoc(d) { doc = normalizeDoc(d); }

/* build plates (doc.plates, 1–9): all the size of doc.bed, laid out on the floor around the first, which stays in the
   middle; each new one goes on round it (right, then round the back, the left and the front). A part is on the plate
   nearest its middle, so moving it across moves it to that plate; nothing in a part records it. The pitch is the bed
   with a gap, rounded up to 10 mm so grids line up from plate to plate. */
export const MAX_PLATES = 9;
export const PLATE_GRID = [[0, 0], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1], [1, 1]]; // [x, z] steps; -z is the back
export const platePitch = (bed = doc.bed) => [Math.ceil(bed[0] * 1.25 / 10) * 10, Math.ceil(bed[1] * 1.25 / 10) * 10];
export function plateOffset(i, bed = doc.bed) { const g = PLATE_GRID[i] || PLATE_GRID[0], P = platePitch(bed); return [g[0] * P[0], 0, g[1] * P[1]]; }
export function plateAt(x, z) {
  let best = 0, bd = Infinity;
  for (let i = 0; i < doc.plates; i++) { const o = plateOffset(i), d = Math.max(Math.abs(x - o[0]) / doc.bed[0], Math.abs(z - o[2]) / doc.bed[1]); if (d < bd) { bd = d; best = i; } }
  return best;
}
// the plate a part is on: its parent's for a hole or line stuck to a part, else the one nearest its middle
export function plateOf(p) {
  for (let k = 0, q = p; k < 50 && q; k++) { if (q.parent == null) { const b = bbox(q); return plateAt((b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2); } q = partById(q.parent); }
  return 0;
}

/* mesh library: the triangles of imported meshes, kept beside the document (not in it), so undo steps stay small.
   Entries never change once added; parts point at them by key (a hash of the triangles), so copies share one.
   { v: Float32Array (x, y, z per corner, centred, mm), i: Uint32Array (3 per triangle), c: Uint8Array (a colour per
   triangle, index into cols, 255 = none) or null, cols: the file's colours ['#rrggbb'] or null, name, tris, open } */
export const meshes = new Map();
const hashOf = (...arrs) => { let h = 0x811c9dc5; for (const a of arrs) { const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); for (let k = 0; k < u.length; k++) { h ^= u[k]; h = Math.imul(h, 16777619); } } return (h >>> 0).toString(36); };
export function addMesh(m) { const key = 'm' + hashOf(m.v, m.i, ...(m.c ? [m.c] : [])) + m.tris.toString(36); if (!meshes.has(key)) meshes.set(key, { v: m.v, i: m.i, c: m.c || null, cols: m.cols || null, name: m.name, tris: m.tris, open: m.open }); return key; }
// the slot whose colour is nearest a file colour (weighted RGB distance, close to how eyes judge it)
export function nearestSlot(hex, palette) {
  const rgb = h => [1, 3, 5].map(i => parseInt((h || '#999999').slice(i, i + 2), 16)), a = rgb(hex);
  let best = 0, bd = Infinity;
  palette.forEach((h, s) => { const b = rgb(h), r = (a[0] + b[0]) / 2, d = (2 + r / 256) * (a[0] - b[0]) ** 2 + 4 * (a[1] - b[1]) ** 2 + (2 + (255 - r) / 256) * (a[2] - b[2]) ** 2; if (d < bd) { bd = d; best = s; } });
  return best;
}
// keys of the meshes the parts use
export const meshKeys = parts => [...new Set(parts.filter(p => p.type === 'mesh').map(p => p.mesh))];
// meshes as plain JSON for a project file (base64 numbers), and back
const b64 = a => { const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ''; for (let k = 0; k < u.length; k += 0x8000) s += String.fromCharCode.apply(null, u.subarray(k, k + 0x8000)); return btoa(s); };
const unb64 = (s, T) => { const b = atob(s), u = new Uint8Array(b.length); for (let k = 0; k < b.length; k++) u[k] = b.charCodeAt(k); return new T(u.buffer); };
/* font library: TTF, OTF or WOFF fonts the person imported for text parts, kept beside the document like meshes.
   key -> { name, bytes: Uint8Array } (bundled fonts are not in here; text.js has them) */
export const fonts = new Map();
export function addFont(name, bytes) { const key = 'f' + hashOf(bytes) + bytes.length.toString(36); if (!fonts.has(key)) fonts.set(key, { name, bytes }); return key; }
export const fontKeys = parts => [...new Set(parts.filter(p => p.type === 'text' && fonts.has(p.font)).map(p => p.font))];
export function fontsJson(keys) { const o = {}; keys.forEach(k => { const f = fonts.get(k); if (f) o[k] = { name: f.name, bytes: b64(f.bytes) }; }); return o; }
export function loadFontsJson(o) { for (const [k, f] of Object.entries(o || {})) if (!fonts.has(k) && f && f.bytes) fonts.set(k, { name: f.name, bytes: unb64(f.bytes, Uint8Array) }); }
export function meshesJson(keys) { const o = {}; keys.forEach(k => { const m = meshes.get(k); if (m) o[k] = { name: m.name, tris: m.tris, open: m.open, v: b64(m.v), i: b64(m.i), ...(m.c ? { c: b64(m.c), cols: m.cols } : {}) }; }); return o; }
export function loadMeshesJson(o) { for (const [k, m] of Object.entries(o || {})) if (!meshes.has(k) && m && m.v && m.i) meshes.set(k, { v: unb64(m.v, Float32Array), i: unb64(m.i, Uint32Array), c: m.c ? unb64(m.c, Uint8Array) : null, cols: m.cols || null, name: m.name, tris: m.tris, open: m.open }); }
/* image library: the pictures reference images show, kept beside the document like meshes (undo steps stay small).
   key -> { name, url (data URL), pw, ph (pixels) } */
export const images = new Map();
const strHash = s => { let h = 0x811c9dc5; for (let k = 0; k < s.length; k++) { h ^= s.charCodeAt(k); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
export function addImage(name, url, pw, ph) { const key = 'i' + strHash(url) + url.length.toString(36); if (!images.has(key)) images.set(key, { name, url, pw, ph }); return key; }
// the pictures in use: reference images', picture textures' (parts' tex layers with img), saved presets', image
// patterns' (paint layers with pat.img) and saved patterns'
export const imageKeys = (refs, parts = [], presets = [], patterns = []) => [...new Set([...(refs || []).map(r => r.img), ...parts.flatMap(p => (p.tex || []).map(L => L.img)), ...(presets || []).map(q => q.img),
  ...parts.flatMap(p => (p.paint || []).map(L => L.pat && L.pat.img)), ...parts.map(p => p.type === 'litho' && p.img), ...(patterns || []).map(q => q.img)].filter(k => k && images.has(k)))];
// picture textures' pictures decoded to grey (key -> { w, h, g: 0–1 per pixel, rows from the top }), made by view.js
export const greys = new Map();
export const hiGreys = new Map(); // the same pictures in grey up to 1200 pixels across, for lithophanes (view.js decodes them)
/* lithophanes (type litho): a picture as a thin plate whose thickness follows its darkness, for light to shine
   through. img = key in the image library, a = its height / width, w = picture width mm (on the back), t0 / t1 =
   thinnest (white) / thickest (black) mm, f = border mm (as thick as t1), form flat / arc (bent deg°) / cyl (a closed
   lampshade, w round), inv = light is thick, px = detail mm. Stands upright: picture across x and up y, depth z. */
export const LITHO_FORMS = ['flat', 'arc', 'cyl'];
export function lithoDims(p) {
  const h = p.w * p.a, f = p.f || 0, Wt = p.form === 'cyl' ? p.w : p.w + 2 * f, Ht = h + 2 * f;
  if (p.form === 'flat') return { h, Wt, Ht, R: 0, th: 0, ms: [Wt, Ht, p.t1] };
  const th = p.form === 'cyl' ? 2 * Math.PI : Math.min(2 * Math.PI - 0.05, Math.max(0.05, (p.deg || 120) * Math.PI / 180)), R = Wt / th, Ro = R + p.t1;
  if (p.form === 'cyl') return { h, Wt, Ht, R, th, ms: [2 * Ro, Ht, 2 * Ro] };
  const half = th / 2, x = half >= Math.PI / 2 ? Ro : Ro * Math.sin(half), zmin = half >= Math.PI / 2 ? Ro * Math.cos(half) : R * Math.cos(half);
  return { h, Wt, Ht, R, th, ms: [2 * x, Ht, Ro - zmin] };
}
// image patterns' pictures decoded to colour (key -> { w, h, rgba: 4 bytes per pixel, rows from the top }), made by view.js
export const pics = new Map();
export function imagesJson(keys) { const o = {}; keys.forEach(k => { const m = images.get(k); if (m) o[k] = m; }); return o; }
export function loadImagesJson(o) { for (const [k, m] of Object.entries(o || {})) if (!images.has(k) && m && typeof m.url === 'string' && m.url.startsWith('data:image/')) images.set(k, { name: m.name, url: m.url, pw: m.pw, ph: m.ph }); }
// a reference image's frame in the world: centre c, unit vectors right (u), up (v) and facing (n) as arrays
export function refFrame(r) {
  const base = r.face === 'front' ? [[1, 0, 0], [0, 1, 0], [0, 0, 1]] : r.face === 'side' ? [[0, 0, -1], [0, 1, 0], [1, 0, 0]] : [[1, 0, 0], [0, 0, -1], [0, 1, 0]];
  const t = (r.turn || 0) * Math.PI / 180, cs = Math.cos(t), sn = Math.sin(t), [u0, v0, n] = base;
  return { c: r.c, u: u0.map((x, i) => x * cs + v0[i] * sn), v: v0.map((x, i) => -u0[i] * sn + x * cs), n };
}
export const snapshot = () => JSON.stringify(doc);

export function validDoc(d) {
  return d && Array.isArray(d.parts) && typeof d.nextId === 'number' && d.parts.every(p => p && Array.isArray(p.p) && TYPES.includes(p.type) && (SIZED.includes(p.type) ? Array.isArray(p.s) : p.type === 'poly' ? Array.isArray(p.v) && Array.isArray(p.f) : p.type === 'mesh' ? typeof p.mesh === 'string' && Array.isArray(p.ms) : p.type === 'text' ? typeof p.txt === 'string' && Array.isArray(p.ms) : p.type === 'line' ? Array.isArray(p.pts) && p.pts.length >= 1 && Array.isArray(p.ms) : p.type === 'model' ? Array.isArray(p.rows) && p.rows.every(Array.isArray) && Array.isArray(p.ms) : p.type === 'extrude' ? Array.isArray(p.prof) && Array.isArray(p.path) && p.path.length >= 1 && Array.isArray(p.ms) : p.type === 'revolve' ? Array.isArray(p.sec) && Array.isArray(p.ms) : p.type === 'litho' ? typeof p.img === 'string' && Array.isArray(p.ms) : true));
}

// bed boundary in world coordinates: x within ±w/2, z within ±d/2, y from 0 to h
export const bedWorld = () => ({ w: doc.bed[0], d: doc.bed[1], h: doc.bed[2] });
export const partById = id => doc.parts.find(p => p.id === id);
// mirror twins: parts linked by symmetry share p.sym; p.mir = [sx, sz] (1 or -1) says how each is mirrored
export const twinIds = id => { const p = partById(id); return p && p.sym ? doc.parts.filter(q => q.sym === p.sym && q.id !== id).map(q => q.id) : []; };
export const kids = id => doc.parts.filter(p => p.parent === id);

// extent of a part along x, y, z (world), in mm
// part types with a diameter d, height h and axis (cylinder, and n-sided prism with sides)
export const ROUND = ['cyl', 'prism'];
// every part type. SIZED types have sizes s = [x, y, z]; AXIAL types have an axis letter (x, y or z) they point along:
// cone (d bottom, d2 top, h), torus (d across, t ring thickness), capsule (d, h end to end). Supersphere and
// superellipse have a roundness e (1 round, smaller is boxier). Wedges and pyramids have corners and faces like a box.
// Optional on any solid but an editable solid: wall (mm, hollow) and open (open sides, see openSides; otherwise closed).
// An imported mesh (type mesh) is fixed triangles from the mesh library below: mesh = its key, ms = its size before
// sc, name = the file it came from; sc is its scale along its own axes (negative = mirrored), and it can be turned.
// A text part (type text) is lettering in a font (text.js): txt (lines split by \n), font (a bundled font id or an
// imported font's key in the font library below), fs = capital letter height (mm), h = thickness (mm), al = 'l', 'c'
// or 'r' alignment, ms = its laid-out size [width, thickness, height] before sc. The letters lie in its x-z plane
// (reading along x from above, up the page along -z) and stand up along y; a hole of it debosses. sc stretches or
// mirrors it as for a mesh.
// A mesh that came with colours has cmap: the slot each of the file's colours prints in (index = the library entry's
// colour number); triangles without a colour use the part's own slot.
// Optional on a cone, torus or capsule: sc = [sx, sy, sz], a stretch along the part's own x, y, z (before rot), so an
// oval ring or a flattened cone is exact. Sizes (d, d2, h, t) are before the stretch.
// The mechanical kit (mech.js): a gear (type gear, a spur gear with involute teeth) has n teeth, d = its tip Ø (its
// module is d / (n + 2), so scaling it keeps it a proper gear), h thick along its axis, optional bore { k: 'round' |
// 'd' | 'hex' | 'none', d } (Ø, or across the flats of a hex) and ph = degrees its teeth are turned about its axis.
// A screw hole (type screw, a hole) is for a metric screw m (mech.SCREWS): head 'clear', 'bore' (counterbore), 'sink'
// (countersink), 'insert' (heat-set insert) or 'tap' (self-tapping), h deep, entered at its own +y end (d = its widest
// Ø, for show). A nut trap (type nut, a hole) holds a hex nut m: style 'pocket', 'drop' or 'slot' (at = mm below the
// face for drop and slot, sl = slot length out along its own +x), with the screw's clearance hole through, h deep,
// entered at its own +y end. Screw holes (but self-tapping ones), nut traps and gear bores grow by the printer fit when
// built; any other hole does too when it carries fit (true). A box may carry rr: rounded edges, radius mm.
// Any solid may carry shell (wall mm: hollowed inside, closed, with an optional drain hole Ø drain up through the middle
// of its bottom) or lamp (wall mm: hollowed with the bottom open and a roof that never overhangs past 45°).
// A gear may carry gk (mech.GEAR_KINDS; none = spur): 'bevel' (n2 = its mate's teeth; big end at its own -y), 'gt2' (a
// GT2 pulley: bw = belt width; d and h follow from n and bw) or 'rack' (mo = module, rb = bar under the teeth; length
// along its own x, teeth toward its own -z, h = face width along its axis; d = its length). A thread (type thread)
// is a threaded rod, or as a hole a threaded hole (grown by the printer fit): d = major Ø, pt = pitch, h long.
export const SIZED = ['box', 'sphere', 'supersphere', 'superellipse', 'wedge', 'pyramid', 'joiner'];
export const AXIAL = ['cyl', 'prism', 'cone', 'torus', 'capsule', 'gear', 'screw', 'nut', 'thread'];
// A joint (type joint, mech.js) is a print-in-place joint: jt 'hinge' (d barrel Ø, h long), 'ball' (d ball Ø), 'link'
// (two rings Ø d) or 'chain' (rings Ø d along pts, relative to p); g = its print gap. Its own frame (turned by rot):
// side A toward -x, side B toward +x. Solids touching a two-sided joint are cut clear of the other side (cuttersOf).
export const TYPES = [...SIZED, ...AXIAL, 'poly', 'mesh', 'text', 'line', 'model', 'extrude', 'revolve', 'joint', 'litho'];
export const typeName = p => ({ box: 'Box', cyl: p.wall && p.open === 'both' ? 'Tube' : 'Cylinder', prism: p.sides === 6 ? 'Hexagon' : `${p.sides}-sided prism`, poly: 'Editable solid',
  joint: JOINTS[p.jt] ? JOINTS[p.jt][0].toUpperCase() + JOINTS[p.jt].slice(1) : 'Joint', gear: p.gk === 'rack' ? `${p.n}-tooth rack` : p.gk === 'gt2' ? `${p.n}-tooth GT2 pulley` : p.gk === 'bevel' ? `${p.n}-tooth bevel gear` : `${p.n}-tooth gear`, thread: `${p.kind === 'hole' ? 'Threaded hole' : 'Threaded rod'} Ø${+(+p.d).toFixed(2)}×${p.pt}`, screw: `M${p.m} ${HEADS[p.head] || 'screw'} hole`, nut: `M${p.m} nut trap`,
  mesh: 'Imported mesh', text: 'Text', line: 'Line', model: 'Model', extrude: 'Extrusion', revolve: 'Revolved shape', litho: 'Lithophane', joiner: { dove: 'Dovetail', pin: 'Pin', snap: 'Snap-fit hook', hinge: 'Living hinge' }[p.jk] || 'Joiner', sphere: 'Sphere', supersphere: 'Supersphere', superellipse: 'Superellipse', wedge: 'Wedge', pyramid: 'Pyramid', cone: 'Cone', torus: 'Torus', capsule: 'Capsule' })[p.type] || 'Part';
// width of an n-sided polygon (first corner at +z) across x and across z, for circumscribed diameter d
function polyWidths(n, d) { const xs = [], zs = []; for (let i = 0; i < n; i++) { const t = 2 * Math.PI * i / n; xs.push(Math.sin(t)); zs.push(Math.cos(t)); } return [(Math.max(...xs) - Math.min(...xs)) * d / 2, (Math.max(...zs) - Math.min(...zs)) * d / 2]; }
/* rotation. A part may carry rot = [rx, ry, rz]: degrees about world x, y, z (three.js Euler order 'XYZ'), turning
   it about its centre p. Parts without rot sit square to the axes. Editable solids never carry rot (it is baked
   into their corners). Matrices are row-major 3x3 arrays of 9 numbers. */
const DEG = Math.PI / 180;
export function rotMat(rot) {
  const [a, b, c, d, e, f] = [Math.cos(rot[0] * DEG), Math.sin(rot[0] * DEG), Math.cos(rot[1] * DEG), Math.sin(rot[1] * DEG), Math.cos(rot[2] * DEG), Math.sin(rot[2] * DEG)];
  return [c * e, -c * f, d, a * f + b * e * d, a * e - b * f * d, -b * c, b * f - a * e * d, b * e + a * f * d, a * c];
}
export function rotOf(m) {
  const y = Math.asin(Math.max(-1, Math.min(1, m[2]))), r = v => Math.round(v / DEG * 1000) / 1000;
  return Math.abs(m[2]) < 0.9999999 ? [r(Math.atan2(-m[5], m[8])), r(y), r(Math.atan2(-m[1], m[0]))] : [r(Math.atan2(m[7], m[4])), r(y), 0];
}
export const matMul = (A, B) => [0, 1, 2].flatMap(i => [0, 1, 2].map(j => A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j]));
export const matVec = (m, w) => [0, 1, 2].map(i => m[i * 3] * w[0] + m[i * 3 + 1] * w[1] + m[i * 3 + 2] * w[2]);
// the rotation turning unit vector a onto unit vector b (about their cross product)
export function matFromTo(a, b) {
  const c = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  if (c < -0.999999) { const ax = Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1]; const u = [a[1] * ax[2] - a[2] * ax[1], a[2] * ax[0] - a[0] * ax[2], a[0] * ax[1] - a[1] * ax[0]], L = Math.hypot(...u); return rodrigues(u.map(x => x / L), -1, 0); }
  const u = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], s = Math.hypot(...u);
  return s < 1e-9 ? [1, 0, 0, 0, 1, 0, 0, 0, 1] : rodrigues(u.map(x => x / s), c, s);
}
function rodrigues(k, c, s) { const t = 1 - c, [x, y, z] = k; return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c]; }
// a world point in the part's own frame (relative to p.p, before rot): where paint layers keep their points
export function localOf(p, w) { const d = w.map((v, i) => v - p.p[i]); if (!p.rot) return d; const m = rotMat(p.rot); return [0, 1, 2].map(j => m[j] * d[0] + m[3 + j] * d[1] + m[6 + j] * d[2]); }
// a direction or offset in the part's own frame, turned by its rot
export const rotP = (p, w) => p.rot ? matVec(rotMat(p.rot), w) : w;
export function ext(p) {
  if (p.rot) { const e = extSquare(p), m = rotMat(p.rot); return [0, 1, 2].map(i => Math.abs(m[i * 3]) * e[0] + Math.abs(m[i * 3 + 1]) * e[1] + Math.abs(m[i * 3 + 2]) * e[2]); }
  return extSquare(p);
}
// a point or size in a part's own frame, stretched by its sc (if any)
export const scl = (p, w) => p.sc ? w.map((v, i) => v * p.sc[i]) : w;
const sclAbs = (p, w) => p.sc ? w.map((v, i) => v * Math.abs(p.sc[i])) : w;
// extents before rot is applied
// a twisted part (twist, Modify slot) reaches further sideways: its corners swing round as it turns
/* trim (optional on a part: [x-, x+, y-, y+, z-, z+], the share of its own box cut away from each side, 0–0.95, in its
   own frame before rot): a dome is a ball with half its bottom trimmed. p stays the middle of what is left, so its box
   is the trimmed one (geom.js trimOn; ops.setTrim keeps the rest in place, or on the plate) */
export const TRIM_SIDES = ['x-', 'x+', 'y-', 'y+', 'z-', 'z+'];
/* open sides of a hollow part (p.open): 'top' (its up end, or an axial part's axis end), 'both' (through along it),
   or a list of sides in its own frame before rot, numbered like trim (0 x-, 1 x+, 2 y-, 3 y+, 4 z-, 5 z+).
   openSides gives the list; openOf stores sides the short way when they mean 'top' or 'both', none when empty */
export function openSides(p) {
  if (Array.isArray(p.open)) return p.open.filter(k => k >= 0 && k < 6);
  const a = AXIAL.includes(p.type) ? AX.indexOf(p.axis || 'y') : 1;
  return p.open === 'top' ? [2 * a + 1] : p.open === 'both' ? [2 * a, 2 * a + 1] : [];
}
export function openOf(p, sides) {
  const s = [...new Set(sides)].filter(k => k >= 0 && k < 6).sort(), a = AXIAL.includes(p.type) ? AX.indexOf(p.axis || 'y') : 1;
  return !s.length ? null : s.join() === String(2 * a + 1) ? 'top' : s.join() === `${2 * a},${2 * a + 1}` ? 'both' : s;
}
export const trimmed = p => Array.isArray(p.trim) && p.trim.some(v => v > 0);
export function extSquare(p) {
  const e = trimmed(p) ? extBase(p).map((v, i) => v * (1 - p.trim[2 * i] - p.trim[2 * i + 1])) : extBase(p); if (!(p.twist && p.twist.a)) return e;
  const ax = p.twist.ax ?? 1, [i, j] = [[1, 2], [2, 0], [0, 1]][ax], a = p.twist.a * Math.PI / 180, out = e.slice(); let mi = 0, mj = 0;
  for (let k = 0; k <= 24; k++) { const t = a * k / 24, c = Math.cos(t), s = Math.sin(t); for (const [u, v] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const x = u * e[i] / 2, y = v * e[j] / 2; mi = Math.max(mi, Math.abs(x * c - y * s)); mj = Math.max(mj, Math.abs(x * s + y * c)); } }
  out[i] = 2 * mi; out[j] = 2 * mj; return out;
}
function extBase(p) {
  if (Array.isArray(p.s)) return p.s.slice();
  if (['mesh', 'text', 'line', 'model', 'extrude', 'revolve', 'litho'].includes(p.type)) return sclAbs(p, p.ms);
  if (p.type === 'cone' || p.type === 'torus' || p.type === 'capsule') { const D = p.type === 'cone' ? Math.max(p.d, p.d2 || 0) : p.d, e = [D, D, D]; e[AX.indexOf(p.axis)] = p.type === 'torus' ? p.t : p.type === 'capsule' ? Math.max(p.h, p.d) : p.h; return scl(p, e); }
  if (p.type === 'poly') return [0, 1, 2].map(i => Math.max(...p.v.map(w => w[i])) - Math.min(...p.v.map(w => w[i])));
  if (p.type === 'joint') return jointSpan(p);
  if (p.type === 'jointcut') return [600, 2 * p.d, 600];
  if (p.type === 'screw') { const D = screwWidest(p.m, p.head); return axisRot(p.axis, [D, p.h, D]).map(Math.abs); }
  if (p.type === 'nut') return axisRot(p.axis, nutSpan(p).e).map(Math.abs);
  if (p.type === 'gear' && p.gk === 'rack') { const r = rackDims(p.n, p.mo, p.rb); return axisRot(p.axis, [r.L, p.h, r.depth]).map(Math.abs); }
  if (p.type === 'prism') { const [wx, wz] = polyWidths(p.sides, p.d); return p.axis === 'x' ? [p.h, wx, wz] : p.axis === 'z' ? [wx, wz, p.h] : [wx, p.h, wz]; }
  const e = [p.d, p.d, p.d]; e[AX.indexOf(p.axis)] = p.h; return e;
}
// the box the Scale tool's handles sit on: { c (centre), R (3x3 turn, row-major), e (half sizes along R's axes) }.
// One turned part gets its own turned box; anything else gets the bounding box, square to the axes. null if none.
export function boxFrame(ids) {
  const ps = ids.map(partById).filter(Boolean); if (!ps.length) return null;
  if (ps.length === 1 && ps[0].rot && ps[0].type !== 'poly') return { c: ps[0].p.slice(), R: rotMat(ps[0].rot), e: extSquare(ps[0]).map(v => v / 2) };
  const b = groupBox(ps.map(p => p.id)); return { c: b.min.map((v, i) => (v + b.max[i]) / 2), R: [1, 0, 0, 0, 1, 0, 0, 0, 1], e: b.min.map((v, i) => (b.max[i] - v) / 2) };
}
export function bbox(p) { const e = ext(p); return { min: p.p.map((v, i) => v - e[i] / 2), max: p.p.map((v, i) => v + e[i] / 2) }; }
// bounding box around several parts (ids), or null
export function groupBox(ids) {
  const bs = ids.map(partById).filter(Boolean).map(bbox); if (!bs.length) return null;
  return { min: [0, 1, 2].map(i => Math.min(...bs.map(b => b.min[i]))), max: [0, 1, 2].map(i => Math.max(...bs.map(b => b.max[i]))) };
}

/* editable solids and components. An editable solid (type poly) has corners v (each [x, y, z] relative to p.p,
   which stays the centre of their bounding box) and faces f (corner index loops, counter-clockwise seen from outside).
   A component is a face, edge or corner of a part: { pid, k: 'f' | 'e' | 'v', i } where i is a face index,
   a sorted corner pair [a, b], or a corner index. Boxes and prisms use the same numbering as the solid they become. */
// box corner i = -/+x (bit 1), -/+y (bit 2), -/+z (bit 4); faces -x, +x, -y, +y, -z, +z (face 2k + 1 is the + side of axis k)
const BOX_FACES = [[0, 4, 6, 2], [1, 3, 7, 5], [0, 1, 5, 4], [2, 6, 7, 3], [0, 2, 3, 1], [4, 5, 7, 6]];
// a round part's local frame has its axis along y; this turns a local point to the part's axis
export const axisRot = (axis, w) => axis === 'x' ? [-w[1], w[0], w[2]] : axis === 'z' ? [w[0], -w[2], w[1]] : w.slice();
// corners and faces of a box, prism or editable solid; null for a cylinder.
// Prism: corners 0..n-1 at the low end, n..2n-1 at the high end; face 0 = low cap, 1 = high cap, then the sides.
// how low a part reaches: its lowest corner when it has corners (a turned box's bounding box reaches lower than it does)
export function lowestY(p) { const P = polyOf(p); return P ? p.p[1] + Math.min(...P.v.map(w => w[1])) : bbox(p).min[1]; }
export function polyOf(p) {
  const P = polyOfSquare(p); return P && p.rot ? { v: P.v.map(w => rotP(p, w)), f: P.f } : P;
}
export function polyOfSquare(p) {
  if (p.type === 'poly') return { v: p.v, f: p.f };
  if (p.type === 'box') {
    const v = []; for (let i = 0; i < 8; i++) v.push([(i & 1 ? 1 : -1) * p.s[0] / 2, (i & 2 ? 1 : -1) * p.s[1] / 2, (i & 4 ? 1 : -1) * p.s[2] / 2]);
    return { v, f: BOX_FACES.map(f => f.slice()) };
  }
  if (p.type === 'wedge' || p.type === 'pyramid') {
    // wedge: full height at -x, sloping down to the bottom at +x; pyramid: square base, point on top
    const [x, y, z] = p.s.map(v => v / 2), v = [[-x, -y, -z], [x, -y, -z], [x, -y, z], [-x, -y, z]];
    if (p.type === 'wedge') { v.push([-x, y, -z], [-x, y, z]); return { v, f: [[0, 1, 2, 3], [0, 3, 5, 4], [1, 4, 5, 2], [0, 4, 1], [3, 2, 5]] }; }
    v.push([0, y, 0]); return { v, f: [[0, 1, 2, 3], [0, 4, 1], [1, 4, 2], [2, 4, 3], [3, 4, 0]] };
  }
  if (p.type === 'prism') {
    const n = p.sides, r = p.d / 2, v = [];
    for (const y of [-p.h / 2, p.h / 2]) for (let i = 0; i < n; i++) { const t = 2 * Math.PI * i / n; v.push(axisRot(p.axis, [r * Math.sin(t), y, r * Math.cos(t)])); }
    const ring = [...Array(n).keys()], f = [ring.slice().reverse(), ring.map(i => n + i)];
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; f.push([i, j, n + j, n + i]); }
    return { v, f };
  }
  return null;
}
// outward unit normal of a face loop (Newell's method, so it also works for faces that are not quite flat)
export function faceNormal(v, loop) {
  let x = 0, y = 0, z = 0;
  loop.forEach((ai, j) => { const a = v[ai], b = v[loop[(j + 1) % loop.length]]; x += (a[1] - b[1]) * (a[2] + b[2]); y += (a[2] - b[2]) * (a[0] + b[0]); z += (a[0] - b[0]) * (a[1] + b[1]); });
  const L = Math.hypot(x, y, z) || 1; return [x / L, y / L, z / L];
}
// world points of a component: { pts, n (face normal or null), loop (pts form a face outline), idx (corner indices), side }
// Cylinders and cones have faces only: 0 = low cap, 1 = high cap, 2 = the curved side (a cone's low cap is Ø d, its
// high cap Ø d2). Other smooth shapes have no components. Returns null when c doesn't exist on p.
export const CAPPED = ['cyl', 'cone'];
// parts made of points (Line and Modeling tools): their points as one list (a model's rows one after another); a
// point's place in that list is its corner component's i
// (an extrusion's: its path, then its outline's corners where the path starts)
export const POINTED = ['line', 'model', 'extrude'];
export const pointsOf = p => p.type === 'line' ? p.pts : p.type === 'model' ? p.rows.flat() : p.type === 'extrude' ? [...p.path, ...p.prof.map(w => outlinePoint(p, w))] : [];
// a model point's [row, place in row] (a line's: [0, i])
export function rowOf(p, i) {
  if (p.type !== 'model') return [0, i];
  let k = i; for (let r = 0; r < p.rows.length; r++) { if (k < p.rows[r].length) return [r, k]; k -= p.rows[r].length; } return null;
}
/* rounded and bevelled edges (p.rnd, built in geom.js): which parts can have them, and the edges a selection names:
   an edge itself, every edge round a face, a cylinder's or cone's cap rim (its side: both rims); a whole part: all */
export const ROUNDABLE = ['box', 'wedge', 'pyramid', 'prism', 'poly', 'cyl', 'cone'];
export const roundable = p => !!p && ROUNDABLE.includes(p.type) && !(p.type === 'box' && p.rr > 0);
const edgeKey = t => t.e ? 'e' + Math.min(...t.e) + '-' + Math.max(...t.e) : 'c' + t.c;
export const sameEdge = (a, b) => edgeKey(a) === edgeKey(b);
/* a picked corner (k 'v') rounds the one edge through it that runs most nearly along dir (world, the way you look:
   from the top, a box's upright edge; from the front, the one running away from you), like rounding a corner in a drawing */
export function edgesOfComp(p, c, dir = [0, -1, 0]) {
  if (!roundable(p)) return [];
  if (CAPPED.includes(p.type)) return c.k !== 'f' ? [] : c.i === 2 ? [{ c: 0 }, { c: 1 }] : [{ c: c.i }];
  const P = polyOfSquare(p); if (!P) return [];
  if (c.k === 'e' && Array.isArray(c.i)) return [{ e: [Math.min(...c.i), Math.max(...c.i)] }];
  if (c.k === 'v' && Number.isInteger(c.i) && P.v[c.i]) {
    const R = p.rot ? rotMat(p.rot) : null, d = R ? [0, 1, 2].map(j => R[j] * dir[0] + R[3 + j] * dir[1] + R[6 + j] * dir[2]) : dir; // into the part's own frame
    let best = null, bd = -1;
    for (const t of allEdges(p)) { if (!t.e.includes(c.i)) continue; const a = P.v[t.e[0]], b = P.v[t.e[1]], u = [0, 1, 2].map(k => b[k] - a[k]), L = Math.hypot(...u) || 1, v = Math.abs(u[0] * d[0] + u[1] * d[1] + u[2] * d[2]) / L; if (v > bd) { bd = v; best = t; } }
    return best ? [best] : [];
  }
  if (c.k === 'f' && P.f[c.i]) { const f = P.f[c.i]; return f.map((a, j) => ({ e: [Math.min(a, f[(j + 1) % f.length]), Math.max(a, f[(j + 1) % f.length])] })); }
  return [];
}
export function allEdges(p) {
  if (!roundable(p)) return [];
  if (CAPPED.includes(p.type)) return [{ c: 0 }, { c: 1 }].filter(t => t.c === 0 ? p.d > 0 : (p.type === 'cyl' ? p.d : p.d2) > 0);
  const P = polyOfSquare(p), seen = new Map(); if (!P) return [];
  P.f.forEach(f => f.forEach((a, j) => { const t = { e: [Math.min(a, f[(j + 1) % f.length]), Math.max(a, f[(j + 1) % f.length])] }; seen.set(edgeKey(t), t); }));
  return [...seen.values()];
}
export function compPts(p, c) {
  if (!p) return null;
  const W = w => w.map((x, j) => x + p.p[j]);
  if (POINTED.includes(p.type)) { const w = c.k === 'v' && pointsOf(p)[c.i]; return w ? { pts: [W(rotP(p, scl(p, w)))], n: null, idx: [c.i] } : null; } // a line's or model's points
  if (CAPPED.includes(p.type)) {
    if (c.k !== 'f' || !(c.i >= 0 && c.i <= 2)) return null;
    const rOf = y => (y < 0 || p.type === 'cyl' ? p.d : p.d2 || 0) / 2;
    const ring = y => { const r = rOf(y), out = []; for (let s = 0; s < 48; s++) { const t = 2 * Math.PI * s / 48; out.push(W(rotP(p, scl(p, axisRot(p.axis, [r * Math.sin(t), y, r * Math.cos(t)]))))); } return out; };
    if (c.i === 2) return { pts: [...ring(-p.h / 2), ...ring(p.h / 2)], n: null, side: true };
    return { pts: ring(c.i ? p.h / 2 : -p.h / 2), n: rotP(p, axisRot(p.axis, [0, c.i ? 1 : -1, 0])), loop: true };
  }
  const P = polyOf(p); if (!P) return null;
  if (c.k === 'f') { const f = P.f[c.i]; return f ? { pts: f.map(i => W(P.v[i])), n: faceNormal(P.v, f), loop: true, idx: f.slice() } : null; }
  const idx = c.k === 'e' ? c.i : [c.i]; if (!Array.isArray(idx) || !idx.every(i => P.v[i])) return null;
  return { pts: idx.map(i => W(P.v[i])), n: null, idx };
}
// centre of several components (a cylinder side counts as the part's centre)
export function compsCentre(comps) {
  const pts = comps.flatMap(c => { const p = partById(c.pid), q = compPts(p, c); return !q ? [] : q.side ? [p.p] : q.pts; });
  return pts.length ? [0, 1, 2].map(i => pts.reduce((s, w) => s + w[i], 0) / pts.length) : null;
}
export const compName = c => { const p = partById(c.pid), n = p ? (p.kind === 'hole' ? 'hole' : typeName(p).toLowerCase()) + ' ' + p.id : '?';
  return (c.k === 'v' ? (p && p.type === 'line' ? `Point ${c.i + 1}` : p && p.type === 'extrude' ? (c.i < p.path.length ? `Path point ${c.i + 1}` : `Outline point ${c.i - p.path.length + 1}`) : p && p.type === 'model' ? (r => `Point ${r[1] + 1} of row ${r[0] + 1}`)(rowOf(p, c.i) || [0, c.i]) : 'Corner') : c.k === 'e' ? 'Edge' : p && CAPPED.includes(p.type) ? ['Bottom cap', 'Top cap', 'Side'][c.i] : 'Face') + ' of ' + n; };
// copies of parts for the clipboard: the parts plus the holes attached to them. Mirror links are kept only when
// the whole mirror group is copied.
export function clipboardOf(ids) {
  const set = new Set(); ids.forEach(id => { if (partById(id)) { set.add(id); kids(id).forEach(k => set.add(k.id)); } });
  const list = doc.parts.filter(p => set.has(p.id)).map(p => JSON.parse(JSON.stringify(p)));
  list.forEach(p => { if (p.sym != null && doc.parts.some(q => q.sym === p.sym && !set.has(q.id))) { delete p.sym; delete p.mir; delete p.symc; } });
  return list;
}
// the holes that cut part p: a hole made by Make pocket spares the part it was shaped from (h.spare = that id); a hole
// with only set (a carve: Chisel strokes, grooves) cuts only its parent. A solid with clip (an inlay: Fill on a
// carve) keeps only what lies inside that part's own shape: a virtual cutter { keepIn: true } (geom.js intersects).
export const cuttersOf = (p, holes) => {
  const hs = holes.filter(h => h.spare !== p.id && !(h.only && h.parent != null && h.parent !== p.id));
  const c = p.kind === 'solid' && p.clip != null ? partById(p.clip) : null;
  const clip = c && c.kind === 'solid' && c !== p ? [{ ...c, id: 'clip' + c.id, kind: 'clip', keepIn: true, tex: undefined, paint: undefined, shell: undefined, lamp: undefined }] : [];
  return (p.kind === 'solid' && p.type !== 'joint' ? hs.concat(jointCutsFor(p)) : hs).concat(clip);
};
/* print-in-place joints keep the two sides apart: a solid touching a hinge, ball joint or link is cut clear of the
   other side's body and of a thin slab across the seam (a virtual cutter, type jointcut, built by geom.js). Its side
   is where its middle lies in the joint's own frame (-x: side A). */
export function jointCutsFor(p) {
  const out = [], b = bbox(p), c = b.min.map((v, i) => (v + b.max[i]) / 2);
  for (const j of doc.parts) {
    if (j.type !== 'joint' || j.kind !== 'solid' || j.jt === 'chain' || j.hidden) continue;
    const jb = bbox(j), near = { min: jb.min.map(v => v - 0.5), max: jb.max.map(v => v + 0.5) }; if (!overlap(near, b)) continue;
    const d = c.map((v, i) => v - j.p[i]), x = j.rot ? (m => m[0] * d[0] + m[3] * d[1] + m[6] * d[2])(rotMat(j.rot)) : d[0];
    out.push({ type: 'jointcut', kind: 'hole', jt: j.jt, d: j.d, h: j.h, g: j.g, p: j.p, ...(j.rot ? { rot: j.rot } : {}), side: x < 0 ? 'a' : 'b', id: 'j' + j.id + (x < 0 ? 'a' : 'b'), color: 0 });
  }
  return out;
}
/* the gap check: joints that something would fuse. A part on one side touching a part on the other side outside the
   slab cut across the seam (which reaches d either side of the joint's middle, along its own y), or one part spanning
   the joint from side to side, joins the two sides. Chains: a part touching two of its rings. Returns joint ids. */
export function jointProblems() {
  const out = [], solids = doc.parts.filter(q => q.kind === 'solid' && q.type !== 'joint' && !q.hidden);
  const local = (j, q) => { const b = bbox(q), R = j.rot ? rotMat(j.rot) : [1, 0, 0, 0, 1, 0, 0, 0, 1], lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let k = 0; k < 8; k++) { const w = [k & 1 ? b.max[0] : b.min[0], k & 2 ? b.max[1] : b.min[1], k & 4 ? b.max[2] : b.min[2]].map((v, i) => v - j.p[i]); for (let a = 0; a < 3; a++) { const x = R[a] * w[0] + R[3 + a] * w[1] + R[6 + a] * w[2]; lo[a] = Math.min(lo[a], x); hi[a] = Math.max(hi[a], x); } }
    return { min: lo, max: hi }; };
  for (const j of doc.parts.filter(q => q.type === 'joint' && q.kind === 'solid' && !q.hidden)) {
    if (j.jt === 'chain') { // a part touching two rings
      const J = jointDims(j), rings = chainRingsWorld(j); if (solids.some(q => { const b = bbox(q); return rings.filter(c => [0, 1, 2].every(i => c[i] + J.d / 2 > b.min[i] && c[i] - J.d / 2 < b.max[i])).length > 1; })) out.push(j.id); continue;
    }
    const A = [], B = [];
    for (const q of solids) { const cut = jointCutsFor(q).find(h => h.id === 'j' + j.id + h.side); if (cut) (cut.side === 'a' ? A : B).push(local(j, q)); }
    const fused = A.some(a => B.some(b => overlap(a, b) && (Math.min(a.max[1], b.max[1]) > j.d + 0.01 || Math.max(a.min[1], b.min[1]) < -j.d - 0.01)));
    const spans = [...A, ...B].some(l => l.min[0] < -jointSpan(j)[0] / 2 - 0.5 && l.max[0] > jointSpan(j)[0] / 2 + 0.5);
    if (fused || spans) out.push(j.id);
  }
  return out;
}
// a chain's ring centres in the world
export const chainRingsWorld = j => chainRings(j).map(r => { const w = j.rot ? matVec(rotMat(j.rot), r.c) : r.c; return w.map((v, i) => v + j.p[i]); });
// the solids a smooth-blended part melts into (every other shown solid within its blend radius), each with its holes
export function blendPartners(p, holes) {
  if (!(p.blend > 0) || p.kind !== 'solid') return [];
  const b = bbox(p), r = p.blend, near = { min: b.min.map(v => v - r), max: b.max.map(v => v + r) };
  return doc.parts.filter(q => q !== p && q.kind === 'solid' && !q.hidden && overlap(near, bbox(q))).map(q => ({ part: q, holes: cuttersOf(q, holes) }));
}
export function overlap(a, b) { for (let i = 0; i < 3; i++) if (a.max[i] < b.min[i] || a.min[i] > b.max[i]) return false; return true; }

export function sample() {
  return {
    nextId: 7, palette: DEF_PAL.slice(), parts: [
      { id: 1, type: 'box', kind: 'solid', p: [0, 2.5, 0], s: [60, 5, 30], color: 0, parent: null },
      { id: 2, type: 'box', kind: 'solid', p: [0, 22.5, -12.5], s: [60, 35, 5], color: 0, parent: null },
      { id: 3, type: 'cyl', kind: 'hole', p: [-20, 2.5, 3], d: 4.5, h: 5, axis: 'y', color: 0, parent: 1 },
      { id: 4, type: 'cyl', kind: 'hole', p: [20, 2.5, 3], d: 4.5, h: 5, axis: 'y', color: 0, parent: 1 },
      { id: 5, type: 'cyl', kind: 'hole', p: [0, 30, -12.5], d: 5.5, h: 5, axis: 'z', color: 0, parent: 2 },
      { id: 6, type: 'box', kind: 'solid', p: [55, 4, 25], s: [20, 8, 20], color: 1, parent: null }
    ]
  };
}
