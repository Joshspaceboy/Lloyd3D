// ops: the only code that changes the model. Every change is one commit (one undo step),
// except moving a held part, which is recorded as a single step when it is dropped.
import { doc, overlap, matFromTo, lowestY, replaceDoc, normalizeDoc, snapshot, partById, kids, ext, bbox, groupBox, sample, AX, polyOf, faceNormal, axisRot, rotP, rotMat, rotOf, matMul, matVec, AXIAL, CAPPED, boxFrame, typeName, POINTED, rowOf, addMesh, meshes, nearestSlot, SLOTS, addFont } from './model.js';
import { textSize, readFont } from './text.js';
import { lineBounds } from './curves.js';
import { modelBounds, modelProblem } from './surfaces.js';
import { sweepBounds, sweepProblem, revolveBounds } from './sweep.js';
import { st, selectOnly, toggleSelect, selIds } from './state.js';
import { roundable, edgesOfComp, allEdges, sameEdge, lithoDims, LITHO_FORMS, plateOf, plateOffset, MAX_PLATES, extSquare, openOf } from './model.js';
import { curGrid, placeCenter } from './grid.js';
import { r3, fmtLenU } from './units.js';
import { emit } from './events.js';
import { SCREWS, HEADS, screwWidest, nutSpan, bevelDims, gt2Dims, rackDims } from './mech.js';

const undoS = [], redoS = [];
const changed = () => emit('changed');

let mergeKey = null, mergeAt = 0;
export function commit(fn) { mergeKey = null; const before = snapshot(); undoS.push(before); if (undoS.length > 200) undoS.shift(); redoS.length = 0; fn(); syncAfter(before); changed(); }
// like commit, but repeated calls with the same key within 800 ms join one undo step (scroll-resizing)
export function commitMerged(key, fn) {
  const now = performance.now();
  if (key === mergeKey && now - mergeAt < 800) { mergeAt = now; const before = snapshot(); fn(); syncAfter(before); changed(); return; }
  commit(fn); mergeKey = key; mergeAt = now;
}
export function loadDoc(json) { mergeKey = null; const d = typeof json === 'string' ? JSON.parse(json) : json; replaceDoc(d); emit('loaded'); changed(); }
export function undo() { if (st.held) return; if (!undoS.length) return emit('toast', 'Nothing to undo'); redoS.push(snapshot()); loadDoc(undoS.pop()); }
export function redo() { if (st.held) return; if (!redoS.length) return emit('toast', 'Nothing to redo'); undoS.push(snapshot()); loadDoc(redoS.pop()); }

/* symmetry. Parts placed while symmetry is on get mirrored twins linked by p.sym (group id), p.mir ([sx, sz]) and
   p.symc (plane centre). After every change, twins are rewritten as exact mirrors of the edited part (syncFrom). */
const SHAPE_FIELDS = ['type', 's', 'd', 'd2', 'h', 't', 'e', 'axis', 'sides', 'v', 'f', 'rot', 'sc', 'mesh', 'ms', 'name', 'cmap', 'txt', 'font', 'fs', 'al', 'pts', 'curve', 'th', 'pth', 'loop', 'sag', 'prof', 'ft', 'ends', 'rows', 'surf', 'caps', 'prof', 'pc', 'path', 'pcurve', 'fn', 'fu', 'tw', 'sct', 'sec', 'deg', 'ax', 'ar', 'o', 'twist', 'wall', 'open', 'blend', 'paint', 'tex', 'kind', 'color', 'hidden', 'locked', 'rr', 'n', 'bore', 'ph', 'm', 'head', 'style', 'at', 'sl', 'fit', 'chamf', 'shell', 'lamp', 'drain', 'gk', 'n2', 'bw', 'mo', 'rb', 'pt'];
// paint layer points (paint.js) live in the part's own frame and follow it: fn maps a point, k scales the sizes
function mapPaint(p, fn, k = 1) {
  if (p.tex) p.tex = p.tex.map(L => { const n = { ...L }; if (n.at) n.at = fn(n.at).map(r3); if (n.pts) n.pts = n.pts.map(q => fn(q).map(r3)); if (k !== 1) { if (n.size) n.size = r3(n.size * k); if (n.r) n.r = r3(n.r * k); } return n; }); // texture layers (texture.js) follow the same way
  if (!p.paint) return;
  p.paint = p.paint.map(L => {
    const n = { ...L }; if (n.at) n.at = fn(n.at).map(r3); if (n.pts) n.pts = n.pts.map(w => fn(w).map(r3));
    if (k !== 1) { if (n.r) n.r = r3(n.r * k); if (n.dot) n.dot = r3(n.dot * k); if (n.pat) n.pat = { ...n.pat, size: r3(n.pat.size * k) }; }
    return n;
  });
}
// a part's rot seen in a mirror with flips f = [sx, sz] (the shapes are symmetric, so M·R·M turns the twin right)
const mirrorRot = (rot, f) => { const M = [f[0], 0, 0, 0, 1, 0, 0, 0, f[1]]; return rotOf(matMul(matMul(M, rotMat(rot)), M)); };
// shapes that a mirror turns end for end (a wedge's slope, a cone's narrow end, a hollow part's open end): the twin
// gets the turn T = M·A·L·A⁻¹ (A = rot × axis turn, L = a flip the shape doesn't notice), and its paint is mapped by
// Tᵀ·M·R. Other shapes keep the simpler M·R·M with paint mirrored by M.
const oneWay = p => p.type === 'wedge' || (p.type === 'cone' && p.d !== p.d2) || (p.wall > 0 && !!p.open && p.open !== 'both');
const axisMat = axis => { const c = [0, 1, 2].map(j => axisRot(axis, [0, 1, 2].map(i => +(i === j)))); return [0, 1, 2].flatMap(i => c.map(col => col[i])); };
function mirrorTurn(p, f) {
  const M = [f[0], 0, 0, 0, 1, 0, 0, 0, f[1]], R = p.rot ? rotMat(p.rot) : [1, 0, 0, 0, 1, 0, 0, 0, 1], Ax = AXIAL.includes(p.type) ? axisMat(p.axis) : [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const L = p.type === 'wedge' ? [1, 0, 0, 0, 1, 0, 0, 0, -1] : [-1, 0, 0, 0, 1, 0, 0, 0, 1], AxT = [0, 3, 6, 1, 4, 7, 2, 5, 8].map(i => Ax[i]);
  const T = matMul(matMul(matMul(M, R), matMul(Ax, L)), AxT), Tt = [0, 3, 6, 1, 4, 7, 2, 5, 8].map(i => T[i]);
  return { T, paint: matMul(matMul(Tt, M), R) };
}
const mirrorP = (p, f, c) => [f[0] < 0 ? r3(2 * c[0] - p[0]) : p[0], p[1], f[1] < 0 ? r3(2 * c[1] - p[2]) : p[2]];
function copyShape(t, s, f, c) {
  for (const k of SHAPE_FIELDS) { if (s[k] === undefined) delete t[k]; else t[k] = JSON.parse(JSON.stringify(s[k])); }
  t.p = mirrorP(s.p, f, c);
  if (oneWay(s)) { const m = mirrorTurn(s, f), r = rotOf(m.T); if (r.every(v => Math.abs(v) < 1e-6)) delete t.rot; else t.rot = r; mapPaint(t, w => matVec(m.paint, w)); return; }
  if (t.rot) t.rot = mirrorRot(t.rot, f);
  if (['mesh', 'text', 'line', 'model', 'extrude', 'revolve', 'litho'].includes(t.type)) { const c = t.sc || [1, 1, 1]; t.sc = [c[0] * f[0], c[1], c[2] * f[1]]; if (t.sc.every(v => v === 1)) delete t.sc; } // a mesh has no symmetry: its twin is its mirror image
  mapPaint(t, w => [w[0] * f[0], w[1], w[2] * f[1]]);
  // an editable solid's corners mirror too; one flip turns it inside out, so its faces are wound the other way
  if (t.type === 'poly') { t.v = t.v.map(w => [r3(w[0] * f[0]), w[1], r3(w[2] * f[1])]); if (f[0] * f[1] < 0) t.f = t.f.map(l => l.slice().reverse()); }
}
// the active mirror flips other than [1, 1]: one for each plane, plus both together
function activeFlips() { const f = []; if (st.sym.x) f.push([-1, 1]); if (st.sym.y) f.push([1, -1]); if (st.sym.x && st.sym.y) f.push([-1, -1]); return f; }
// the twin of part id under flip f (a part sitting on the plane is its own twin)
function twinOf(id, f, c) {
  const P = partById(id); if (!P) return null;
  if (P.sym) { const m = [P.mir[0] * f[0], P.mir[1] * f[1]], q = doc.parts.find(x => x.sym === P.sym && x.mir[0] === m[0] && x.mir[1] === m[1]); return q ? q.id : null; }
  return mirrorP(P.p, f, c).every((v, i) => v === P.p[i]) ? P.id : null;
}
// rewrite the twins of each source part as its mirror; earlier ids win (put the edited part first)
function syncFrom(ids) {
  const done = new Set();
  for (const id of ids) {
    const s = partById(id); if (!s || !s.sym || done.has(id)) continue; done.add(id);
    for (const t of doc.parts) if (t.sym === s.sym && t.id !== s.id && !done.has(t.id)) { copyShape(t, s, [t.mir[0] * s.mir[0], t.mir[1] * s.mir[1]], s.symc); done.add(t.id); }
  }
}
// after a commit: deleting a twin deletes its whole group; any changed twin updates the others
function syncAfter(beforeJson) {
  if (!doc.parts.some(p => p.sym)) return;
  const prev = new Map(JSON.parse(beforeJson).parts.map(p => [p.id, p])), now = new Set(doc.parts.map(p => p.id));
  const goneGroups = new Set([...prev.values()].filter(p => p.sym && !now.has(p.id)).map(p => p.sym));
  if (goneGroups.size) { const gone = new Set(doc.parts.filter(p => goneGroups.has(p.sym)).map(p => p.id)); doc.parts = doc.parts.filter(p => !gone.has(p.id) && !gone.has(p.parent)); }
  const changedIds = doc.parts.filter(p => p.sym && prev.has(p.id) && JSON.stringify(prev.get(p.id)) !== JSON.stringify(p)).map(p => p.id);
  syncFrom(changedIds.sort((a, b) => (b === st.sel) - (a === st.sel)));
}
// adds a part (and its mirror twins); kids are holes placed with it (a standoff's screw hole), attached to it
export function addPart(spec, kids = []) {
  commit(() => {
    const put = (spec, parent) => {
      const p = JSON.parse(JSON.stringify(spec)); p.id = doc.nextId++; if (parent != null) p.parent = parent; doc.parts.push(p);
      const c = st.sym.c.slice(), copies = activeFlips().map(f => ({ f, q: mirrorP(p.p, f, c) })).filter(({ q }) => q.some((v, i) => v !== p.p[i]));
      if (!copies.length) return p;
      p.sym = p.id; p.mir = [1, 1]; p.symc = c;
      copies.forEach(({ f }) => {
        const q = { id: doc.nextId++, parent: p.parent != null ? twinOf(p.parent, f, c) : null, sym: p.id, mir: f, symc: c };
        copyShape(q, p, f, c); doc.parts.push(q);
      });
      return p;
    };
    const p = put(spec); selectOnly(p.id); kids.forEach(k => put(k, p.id));
  });
}
// where the twins of a part about to be placed would go (for the ghost preview); excludes copies on the plane
export function mirroredSpecs(spec) {
  const c = st.sym.c;
  return activeFlips().map(f => ({ f, q: mirrorP(spec.p, f, c) })).filter(({ q }) => q.some((v, i) => v !== spec.p[i])).map(({ f, q }) => ({ ...spec, p: q, ...(spec.rot ? { rot: mirrorRot(spec.rot, f) } : {}) }));
}
// remove the mirror link from the groups of these parts (they stay where they are)
export function unlinkSym(ids) {
  const groups = new Set(ids.map(partById).filter(p => p && p.sym).map(p => p.sym)); if (!groups.size) return;
  commit(() => doc.parts.forEach(p => { if (groups.has(p.sym)) { delete p.sym; delete p.mir; delete p.symc; } }));
}
export function delPart(id) { deleteParts([id]); }
// deletes parts and the holes attached to them; locked parts are skipped
export function deleteParts(ids) {
  const del = new Set(ids.filter(id => { const p = partById(id); return p && !p.locked; }));
  if (ids.length && !del.size) return emit('toast', 'That part is locked');
  if (!del.size) return;
  commit(() => { doc.parts = doc.parts.filter(q => !del.has(q.id) && !del.has(q.parent)); });
}

// quarter turn of a part about world axis a (0 x, 1 y, 2 z), around pivot (or in place); dir = +1 or -1
const UV = [[1, 2], [2, 0], [0, 1]];
function rotate90(p, a, pivot, dir = 1) {
  const [u, v] = UV[a];
  if (pivot) { const du = p.p[u] - pivot[u], dv = p.p[v] - pivot[v], np = p.p.slice(); np[u] = r3(pivot[u] - dir * dv); np[v] = r3(pivot[v] + dir * du); p.p = np; }
  // shapes that look the same with their sizes swapped turn by swapping; the rest (and turned parts) turn by rot
  const swaps = p.type === 'poly' || ((!p.wall || !p.open || p.open === 'both') && ['box', 'sphere', 'supersphere', 'cyl', 'prism', 'torus', 'capsule'].includes(p.type));
  if (!p.rot && swaps) mapPaint(p, w => { const n = w.slice(); n[u] = -dir * w[v]; n[v] = dir * w[u]; return n; });
  if (p.rot || !swaps) { const Q = [0, 0, 0, 0, 0, 0, 0, 0, 0]; Q[a * 4] = 1; Q[u * 3 + v] = -dir; Q[v * 3 + u] = dir; p.rot = rotOf(matMul(Q, rotMat(p.rot))); }
  else if (Array.isArray(p.s)) { const s = p.s.slice(); [s[u], s[v]] = [s[v], s[u]]; p.s = s; }
  else if (p.type === 'poly') p.v = p.v.map(w => { const n = w.slice(); n[u] = r3(-dir * w[v]); n[v] = r3(dir * w[u]); return n; });
  else { const ai = AX.indexOf(p.axis); if (ai === u) p.axis = AX[v]; else if (ai === v) p.axis = AX[u]; if (p.sc) { const c = p.sc.slice(); [c[u], c[v]] = [c[v], c[u]]; p.sc = c; } }
}
// R key: quarter turn about the vertical axis
function rotatePart(p, about) { rotate90(p, 1, about, -1); }
function rotateWithKids(p) { rotatePart(p); kids(p.id).forEach(k => rotatePart(k, p.p)); }
// R key and the Rotate button: several selected parts turn together about their middle, like one part
export function rotateSelected() {
  const ids = selIds(); if (ids.length > 1) return rotateParts(ids, 1, -1);
  const p = partById(st.sel); if (p) commit(() => rotateWithKids(p));
}
// rotate plates: quarter turn of the selection (and its holes) about world axis a, around the selection's centre
export function rotateParts(ids, a, dir = 1) {
  const m = moveSet(ids); if (!m.length) return emit('toast', 'That part is locked');
  const bb = groupBox(m), c = bb.min.map((v, i) => (v + bb.max[i]) / 2);
  commit(() => m.forEach(id => rotate90(partById(id), a, c, dir)));
}
export function rotateHeld() { const p = partById(st.held.id); rotateWithKids(p); syncFrom([p.id, ...kids(p.id).map(k => k.id)]); changed(); }

export function pushPull(aim, dir) {
  const p = partById(aim.pid); if (!p) return; if (p.locked) return emit('toast', 'That part is locked');
  const step = st.snap ? curGrid() : 1, { k, sg } = aim;
  if (aim.comp) { // an editable solid or a turned part: the face moves along its own normal (a cylinder side: the radius)
    if (CAPPED.includes(p.type) && aim.comp.i === 2) return commit(() => { widen(p, dir * 2 * step); });
    return moveComps([aim.comp], aim.n.map(x => r3(x * dir * step)));
  }
  commit(() => {
    if (['mesh', 'text', 'line', 'model', 'extrude', 'revolve', 'litho'].includes(p.type)) { const e = ext(p)[k], ne = r3(e + dir * step); if (ne < 0.1) return; stretchShape(p, AX.map((_, i) => +(i === k)), ne / e); p.p[k] = r3(p.p[k] + sg * dir * step / 2); return; }
    if (Array.isArray(p.s) || p.axis === AX[k]) {
      const lk = Array.isArray(p.s) ? 's' : p.type === 'torus' ? 't' : 'h', cur = lk === 's' ? p.s[k] : p[lk], nv = r3(cur + dir * step); if (nv < 0.1) return;
      if (lk === 's') p.s[k] = nv; else p[lk] = nv; p.p[k] = r3(p.p[k] + sg * dir * step / 2);
    } else widen(p, dir * 2 * step);
  });
}
// a round part's diameter grows by dd (a cone's two ends together, a torus keeps its ring thickness)
function widen(p, dd) {
  const nd = r3(p.d + dd); if (nd < 0.1 || (p.type === 'torus' && nd <= 2 * p.t)) return;
  p.d = nd; if (p.type === 'cone') p.d2 = r3(Math.max(0, (p.d2 || 0) + dd));
}

// holding: pick a part up, move it with the aim, drop it (one undo step) or cancel
export function pickUp(id) { st.held = { id, before: snapshot() }; selectOnly(id); }
export function moveHeld(c, over) {
  const hp = partById(st.held.id); st.held.over = over;
  if (c.some((v, i) => v !== hp.p[i])) { const d = c.map((v, i) => v - hp.p[i]); hp.p = c; kids(hp.id).forEach(ch => { ch.p = ch.p.map((v, i) => r3(v + d[i])); }); syncFrom([hp.id, ...kids(hp.id).map(k => k.id)]); changed(); }
}
export function drop() {
  const hp = partById(st.held.id);
  if (hp && hp.kind === 'hole') { const o = st.held.over ? partById(st.held.over) : null; hp.parent = o && o.kind === 'solid' ? o.id : null; }
  undoS.push(st.held.before); redoS.length = 0; st.held = null; changed();
}
export function cancelHold() { const b = st.held.before; st.held = null; loadDoc(b); }

// inspector edits
export function setColors(ids, slot) {
  const ps = ids.map(partById).filter(p => p && p.kind === 'solid' && !p.locked && p.color !== slot);
  if (ps.length) commit(() => ps.forEach(p => { p.color = slot; }));
}
export function setColor(id, slot) { const p = partById(id); if (p && p.locked) return emit('toast', 'That part is locked'); if (p && p.color !== slot) commit(() => { p.color = slot; }); }
/* carves: holes cut into a part (a parent). only = cut just that part (model.cuttersOf), so material put back into
   the carve isn't cut away again. carvesOf: the selection's carves; a selected solid stands for its line and text
   carves (Chisel strokes, grooves, debossed lettering), not its screw holes and the like. */
export const carvesOf = ids => {
  const out = new Map();
  for (const id of ids) { const p = partById(id); if (!p) continue;
    if (p.kind === 'hole' && p.parent != null && partById(p.parent)) out.set(p.id, p);
    else if (p.kind === 'solid') for (const k of kids(p.id)) if (k.kind === 'hole' && (k.type === 'line' || k.type === 'text')) out.set(k.id, k); }
  return [...out.values()];
};
export function setOnly(ids, on) {
  const hs = carvesOf(ids).filter(h => !h.locked); if (!hs.length) return;
  commit(() => hs.forEach(h => { if (on) h.only = true; else delete h.only; }));
}
/* Fill: each carve gets a solid copy in slot that keeps only what lies inside the part it was carved into (clip), so
   it fills the carve flush with the surface: an inlay (kintsugi seams, coloured lettering). The carve then cuts only
   its part, so it doesn't cut the fill. The fills move with the part and become the selection. */
export function fillCarves(ids, slot) {
  const hs = carvesOf(ids).filter(h => !h.locked); if (!hs.length) return emit('toast', 'Select a part with carves (Chisel strokes, grooves, debossed lettering), or the carves themselves');
  const made = [];
  commit(() => {
    for (const h of hs) {
      const q = JSON.parse(JSON.stringify(h)); for (const k of ['only', 'spare', 'locked', 'hidden', 'fit', 'sym', 'mir', 'symc']) delete q[k];
      Object.assign(q, { id: doc.nextId++, kind: 'solid', color: slot, parent: h.parent, clip: h.parent }); h.only = true;
      doc.parts.push(q); made.push(q.id);
    }
    st.selSet = new Set(made); st.sel = made[made.length - 1]; st.comps = [];
  });
  emit('toast', `Filled ${hs.length} carve${hs.length === 1 ? '' : 's'} with slot ${slot + 1}`);
}
export function setKind(id, kind) {
  const p = partById(id); if (!p || p.kind === kind) return;
  commit(() => { p.kind = kind; if (kind === 'hole') kids(p.id).forEach(k => { k.parent = null; }); });
}
// x, y, z = printer-coordinate minimum corner
export function movePartMin(id, x, y, z) {
  const p = partById(id); if (!p) return;
  const e = ext(p), np = [r3(x + e[0] / 2), r3(z + e[1] / 2), r3(-y - e[2] / 2)], d = np.map((v, i) => v - p.p[i]);
  commit(() => { p.p = np; kids(p.id).forEach(k => { k.p = k.p.map((v, i) => r3(v + d[i])); }); });
}
// File > Import of an STL, OBJ or 3MF: the repaired mesh (importer.js) goes into the mesh library and a part for it
// is placed in the middle of the bed, resting on the plate, and selected (one undo step). Its colours print in the
// slots nearest them (pick your print colours in the slots first), so cmap starts as that. Returns the part's id.
export function importMesh(m, name) {
  const key = addMesh({ ...m, name }); let id = null;
  commit(() => {
    id = doc.nextId++; const p = { id, type: 'mesh', mesh: key, ms: m.size.slice(), name, kind: 'solid', p: [plateHome()[0], r3(m.size[1] / 2), plateHome()[2]], color: st.active, parent: null };
    if (m.c && m.cols) { p.cmap = m.cols.map(h => nearestSlot(h, doc.palette)); p.color = p.cmap[0]; }
    doc.parts.push(p); selectOnly(id);
  });
  return id;
}
// an imported mesh's colours, the other way round: put the file's own colours in slots (first, the slots its colours
// already print in when none of them share one; else slots 1, 2, 3 …) so it prints exactly as the file was painted
export function useFileColours(id) {
  const p = partById(id), m = p && meshes.get(p.mesh); if (!p || !m || !m.cols) return;
  const cur = p.cmap || [], distinct = new Set(cur).size === m.cols.length && cur.length === m.cols.length, slots = distinct ? cur.slice() : m.cols.map((_, k) => Math.min(k, SLOTS - 1));
  commit(() => { slots.forEach((s, k) => { doc.palette[s] = m.cols[k]; }); p.cmap = slots; p.color = slots[0]; });
}
// a font file the person picked goes into the font library (model.fonts); returns its key, or null if unreadable
export function importFont(bytes, fileName) { const name = readFont(bytes); return name ? addFont(name, bytes) : null; }
// a text part's words, font, letter height (fs), thickness (h) or alignment (al): laid out again, keeping the middle
// of its base where it is (so embossed text stays on its face and debossed text keeps its depth into it)
export function setText(id, fields) {
  const p = partById(id); if (!p || p.type !== 'text') return; if (p.locked) return emit('toast', 'That part is locked');
  const next = { ...p, ...fields }; if (!String(next.txt).trim()) return emit('toast', 'Type some text first');
  const ms = textSize(next); if (!ms) return emit('toast', 'That font isn\'t available');
  commit(() => {
    const dh = (next.h - p.h) / 2, up = rotP(p, [0, 1, 0]), sy = p.sc ? p.sc[1] : 1;
    Object.assign(p, fields); p.ms = ms; p.p = p.p.map((v, i) => r3(v + up[i] * dh * sy));
  });
}
// the inch fix for an imported mesh: 25.4 times bigger about its own bottom centre, with the holes attached to it
export function fixInches(id) {
  const p = partById(id); if (!p) return; if (p.locked) return emit('toast', 'That part is locked');
  const pivot = bottomCentre(bbox(p)); commit(() => [p, ...kids(p.id)].forEach(q => scalePart(q, 25.4, pivot)));
}
// sized parts: { w, d, h } printer size (and e, roundness); round parts: { dia, h, axis } (and d2, a cone's top Ø;
// a torus takes h as its ring thickness). Keeps the minimum corner in place; a turned part keeps its centre.
function setSize(p, v) {
  if (['mesh', 'line', 'model', 'extrude', 'revolve'].includes(p.type)) { const c = p.sc || [1, 1, 1], want = [v.w, v.h, v.d]; p.sc = c.map((s, i) => Math.sign(s || 1) * want[i] / p.ms[i]); return; }
  if (Array.isArray(p.s)) p.s = [v.w, v.h, v.d];
  else { p.d = v.dia; if (p.type === 'torus') p.t = Math.min(v.h, r3(v.dia / 2 - 0.05)); else p.h = v.h; if (v.axis) p.axis = v.axis; }
  if (p.type === 'prism' && v.sides >= 3) p.sides = Math.round(v.sides);
  if (p.type === 'cone' && v.d2 >= 0) p.d2 = v.d2;
  if (v.e > 0 && (p.type === 'supersphere' || p.type === 'superellipse')) p.e = v.e;
}
export function resizePart(id, v) {
  const p = partById(id); if (!p || p.type === 'poly') return; const bb = bbox(p);
  if (p.rot) return commit(() => { delete v.axis; setSize(p, v); });
  commit(() => { setSize(p, v); const e = ext(p); p.p = [r3(bb.min[0] + e[0] / 2), r3(bb.min[1] + e[1] / 2), r3(bb.max[2] - e[2] / 2)]; });
}
/* the mechanical kit's settings on parts: a gear's teeth, module (its tip Ø follows), bore and teeth turn; a screw
   hole's or nut trap's size, head or style, nut depth, slot length and depth (its entry stays where it is); a box's
   rounded edges; whether a plain hole takes the printer fit */
/* the gear that meshes with gear id, added in place: a bevel gear's mate (its axis along X, the two pitch cones sharing
   their apex, teeth into gaps), or a rack under a spur gear (along X on its +Y side in printer terms, a gap under the
   tooth nearest it). fit opens the mesh by that much. Only for a gear standing flat (axis Z, not turned). */
const mod360 = a => ((a % 360) + 360) % 360;
export function addMate(id, fit = 0) {
  const a = partById(id); if (!a || a.type !== 'gear' || (a.gk && a.gk !== 'bevel')) return;
  if (a.axis !== 'y' || a.rot) return emit('toast', 'Stand the gear flat (axis Z, not turned) first, then add its mate');
  const m = a.d / (a.n + 2), rp = m * a.n / 2, ph = a.ph || 0;
  let q;
  if (a.gk === 'bevel') {
    const nB = a.n2 || a.n, dB = r3(m * (nB + 2)), hB = r3(Math.min(a.h, bevelDims(nB, dB, a.n, a.h).hMax)), rpB = m * nB / 2;
    q = { type: 'gear', gk: 'bevel', n: nB, n2: a.n, d: dB, h: hB, axis: 'x', ph: r3(mod360(180 + 180 / nB - ph * a.n / nB)), p: [r3(a.p[0] + rp - hB / 2 + fit), r3(a.p[1] - a.h / 2 + rpB), a.p[2]] };
  } else {
    const nR = Math.max(6, Math.round(a.n / 2)), R = rackDims(nR, m), T = 360 / a.n, D = mod360(ph + 90 + T / 2) % T - T / 2; // the tooth nearest the rack, degrees off
    const xt = a.p[0] + rp * D * Math.PI / 180, pitch = Math.PI * m;
    q = { type: 'gear', gk: 'rack', n: nR, mo: r3(m), h: a.h, axis: 'y', d: r3(R.L), p: [r3(xt + R.L / 2 - Math.round(nR / 2) * pitch), a.p[1], r3(a.p[2] + rp + R.pitch + fit)] };
  }
  q.kind = 'solid'; q.color = a.color; q.parent = null;
  commit(() => { q.id = doc.nextId++; doc.parts.push(q); selectOnly(q.id); });
  emit('toast', a.gk === 'bevel' ? `Added the ${q.n}-tooth bevel gear it meshes with` : `Added a ${q.n}-tooth rack under it`);
}
const entryOff = q => { const w = axisRot(q.axis, [q.type === 'nut' ? -nutSpan(q).cx : 0, q.h / 2, 0]); return q.rot ? matVec(rotMat(q.rot), w) : w; };
export function setMech(ids, v) {
  const ps = ids.map(partById).filter(p => p && !p.locked); if (!ps.length) return emit('toast', 'That part is locked');
  commit(() => ps.forEach(p => {
    if (p.type === 'gear' && p.gk === 'rack') { // a rack: teeth and module; its length follows
      if (v.n >= 2 && v.n <= 300) p.n = Math.round(v.n); if (v.module >= 0.3) p.mo = r3(v.module); p.d = r3(rackDims(p.n, p.mo, p.rb).L);
    } else if (p.type === 'gear') {
      const m = v.module > 0 && p.gk !== 'gt2' ? v.module : p.d / (p.n + 2);
      if (v.n >= 6 && v.n <= 300) p.n = Math.round(v.n);
      if (p.gk === 'gt2') { if (v.bw >= 3) p.bw = r3(v.bw); const G = gt2Dims(p.n, p.bw || 6); p.d = G.d; p.h = G.h; } // a pulley's size follows its teeth and belt
      else if (v.module > 0 || v.n) p.d = r3(m * (p.n + 2));
      if (p.gk === 'bevel') { if (v.n2 >= 6 && v.n2 <= 300) p.n2 = Math.round(v.n2); p.h = r3(Math.min(p.h, bevelDims(p.n, p.d, p.n2, p.h).hMax)); }
      if (v.ph !== undefined && isFinite(v.ph)) p.ph = r3(v.ph);
      if (v.bore) { if (v.bore.k === 'none' || !(v.bore.d > 0)) delete p.bore; else p.bore = { k: v.bore.k, d: r3(v.bore.d) }; }
    }
    if (p.type === 'screw' || p.type === 'nut') {
      const E = p.p.map((x, i) => x + entryOff(p)[i]);
      if (SCREWS[v.m]) p.m = v.m;
      if (p.type === 'screw' && HEADS[v.head]) p.head = v.head;
      if (p.type === 'nut' && ['pocket', 'drop', 'slot'].includes(v.style)) p.style = v.style;
      if (p.type === 'nut' && v.at >= 0) p.at = r3(v.at);
      if (p.type === 'nut' && v.sl > 0) p.sl = r3(v.sl);
      if (v.h > 0) p.h = r3(v.h);
      if (p.type === 'screw') p.d = screwWidest(p.m, p.head);
      p.p = E.map((x, i) => r3(x - entryOff(p)[i]));
    }
    if (p.type === 'thread') { if (v.d >= 1) p.d = r3(v.d); if (v.pt >= 0.25) p.pt = r3(Math.min(v.pt, p.d / 2)); }
    if (p.type === 'joint') { if (v.jd >= 3) p.d = r3(v.jd); if (v.jh >= 4 && p.jt === 'hinge') p.h = r3(v.jh); if (v.jg >= 0.1 && v.jg <= 1.5) p.g = r3(v.jg); }
    if (p.type === 'box' && v.rr !== undefined) { if (v.rr > 0) p.rr = r3(Math.min(v.rr, ...p.s.map(x => x / 2))); else delete p.rr; }
    if (p.kind === 'hole' && (p.type === 'cyl' || p.type === 'prism') && v.fit !== undefined) { if (v.fit) p.fit = true; else delete p.fit; }
  }));
}
/* lattices (p.lat, geom.js latticeOn): k none / gyroid / voronoi, cell mm, w mm (sheet or web thickness), seed (a
   new Voronoi pattern); on solids only */
export const LAT_DEFAULT = { gyroid: { cell: 10, w: 1.2 }, voronoi: { cell: 15, w: 2 } };
export function setLattice(ids, v) {
  const ps = ids.map(partById).filter(p => p && p.kind === 'solid' && !p.locked); if (!ps.length) return;
  commit(() => ps.forEach(p => {
    if (v.k === 'none') { delete p.lat; return; }
    const k = v.k || (p.lat && p.lat.k); if (!LAT_DEFAULT[k]) return;
    const L = p.lat && p.lat.k === k ? { ...p.lat } : { k, ...LAT_DEFAULT[k], seed: 1 };
    if (v.cell >= 2) L.cell = r3(v.cell); if (v.w >= 0.4) L.w = r3(Math.min(v.w, L.cell * 0.8)); if (v.seed) L.seed = v.seed;
    p.lat = L;
  }));
}
/* lithophanes: a new one from a picture (img, a = height / width), standing in the middle of the plate; its
   settings (any of w, t0, t1, form, deg, f, inv, px), its bottom staying where it was */
export const LITHO_DEFAULT = { w: 100, t0: 0.8, t1: 3, form: 'flat', deg: 120, f: 3, inv: false, px: 0.25 };
export function addLitho(img, a, name) {
  let id = null;
  commit(() => {
    id = doc.nextId++; const p = { id, type: 'litho', kind: 'solid', img, a: +a.toFixed(5), name, ...LITHO_DEFAULT, color: st.active, parent: null };
    p.ms = lithoDims(p).ms.map(v => +v.toFixed(4)); p.p = [plateHome()[0], r3(p.ms[1] / 2), plateHome()[2]]; doc.parts.push(p); selectOnly(id);
  });
  return id;
}
export function setLitho(ids, v) {
  const ps = ids.map(partById).filter(p => p && p.type === 'litho' && !p.locked); if (!ps.length) return;
  commit(() => ps.forEach(p => {
    const bottom = p.p[1] - ext(p)[1] / 2;
    if (v.w >= 5) p.w = r3(v.w); if (v.t0 > 0) p.t0 = r3(v.t0); if (v.t1 > 0) p.t1 = r3(v.t1); if (p.t1 < p.t0 + 0.2) p.t1 = r3(p.t0 + 0.2);
    if (LITHO_FORMS.includes(v.form)) p.form = v.form; if (v.deg >= 10 && v.deg <= 350) p.deg = r3(v.deg); if (v.f >= 0) p.f = r3(v.f);
    if (typeof v.inv === 'boolean') p.inv = v.inv; if (v.px >= 0.1 && v.px <= 2) p.px = r3(v.px);
    p.ms = lithoDims(p).ms.map(x => +x.toFixed(4)); p.p[1] = r3(bottom + ext(p)[1] / 2);
  }));
}
/* trim parts back from their sides (t: { side index: share 0–0.95 } into model.TRIM_SIDES): what is left stays where
   it was, or stays on the plate if the part stood on it (a ball trimmed by half from below becomes a dome on the plate) */
export function setTrim(ids, t) {
  const ps = ids.map(partById).filter(p => p && !p.locked && !['joint', 'jointcut'].includes(p.type)); if (!ps.length) return;
  commit(() => ps.forEach(p => {
    const was = (p.trim || [0, 0, 0, 0, 0, 0]).slice(), now = was.slice(); for (const [k, v] of Object.entries(t)) now[+k] = Math.max(0, Math.min(0.95, +v || 0));
    for (let i = 0; i < 3; i++) if (now[2 * i] + now[2 * i + 1] > 0.95) { const k = t[2 * i] !== undefined ? 2 * i + 1 : 2 * i; now[k] = Math.max(0, 0.95 - now[k ^ 1]); } // something is always left
    const onPlate = Math.abs(bbox(p).min[1]) < 0.01, full = extBase0(p), R = p.rot ? rotMat(p.rot) : null;
    const mid = tr => [0, 1, 2].map(i => full[i] * (tr[2 * i] - tr[2 * i + 1]) / 2), d = mid(now).map((v, i) => v - mid(was)[i]), w = R ? [0, 1, 2].map(i => R[3 * i] * d[0] + R[3 * i + 1] * d[1] + R[3 * i + 2] * d[2]) : d;
    if (now.some(v => v > 0)) p.trim = now.map(v => +v.toFixed(4)); else delete p.trim;
    p.p = p.p.map((v, i) => r3(v + w[i]));
    if (onPlate) p.p[1] = r3(p.p[1] - bbox(p).min[1]);
  }));
}
const extBase0 = p => { const q = { ...p }; delete q.trim; delete q.twist; return extSquare(q); }; // the box before the trim
/* round or bevel edges (r mm; r = 0 makes them sharp again): the edges of the selected faces, edges and cap rims
   (comps), or every edge of whole parts (ids). One undo step. */
export function roundEdges({ comps = [], ids = [], dir }, r, bevel = false) {
  const want = new Map(); // part id -> edges
  for (const c of comps) { const p = partById(c.pid); if (roundable(p)) want.set(p.id, [...(want.get(p.id) || []), ...edgesOfComp(p, c, dir)]); }
  for (const id of ids) { const p = partById(id); if (roundable(p)) want.set(id, allEdges(p)); }
  const ps = [...want.keys()].map(partById).filter(p => p && !p.locked && want.get(p.id).length);
  if (!ps.length) return emit('toast', 'Pick edges or faces of a box, wedge, pyramid, prism, cylinder, cone or flat-faced part');
  commit(() => ps.forEach(p => {
    const list = (p.rnd || []).filter(t => !want.get(p.id).some(w => sameEdge(t, w)));
    if (r > 0) for (const w of want.get(p.id)) list.push({ ...w, r: r3(r), ...(bevel ? { b: true } : {}) });
    if (list.length) p.rnd = list; else delete p.rnd;
  }));
}
/* bake holes into a part: the part becomes a fixed mesh of its finished surface (m from io.bakedMesh) and its own
   holes that cut nothing else go. Its colours carry over (a slot per colour); paint and textures are in the mesh now */
export function bakePart(id, m) {
  const p = partById(id); if (!p || !m) return; if (p.locked) return emit('toast', 'That part is locked');
  const key = addMesh({ ...m, name: 'Baked ' + typeName(p).toLowerCase() });
  const others = doc.parts.filter(q => q.kind === 'solid' && q.id !== id), gone = new Set(kids(id).filter(h => !others.some(q => overlap(bbox(h), bbox(q)))).map(h => h.id));
  commit(() => {
    const keep = { id: p.id, kind: 'solid', color: p.color, parent: p.parent, ...(p.hidden ? { hidden: true } : {}), ...(p.sym ? { sym: p.sym, mir: p.mir, symc: p.symc } : {}) };
    Object.keys(p).forEach(k => delete p[k]); Object.assign(p, keep, { type: 'mesh', mesh: key, ms: m.size.map(v => r3(v)), name: 'Baked part', p: m.centre.map(v => r3(v)) });
    if (m.slots) { p.cmap = m.slots.slice(); p.color = m.slots[0]; }
    doc.parts = doc.parts.filter(q => !gone.has(q.id));
  });
  emit('toast', `Baked into one fixed part${gone.size ? `; ${gone.size} hole${gone.size === 1 ? '' : 's'} folded in` : ''}`);
}
// hollow inside (any solid): mode 'shell' (closed, optional drain hole Ø) or 'lamp' (open bottom, roof ≤ 45°), wall mm; 'none' takes it out
export function setInside(ids, mode, w, drain = 0) {
  const ps = ids.map(partById).filter(p => p && p.kind === 'solid' && !p.locked); if (!ps.length) return;
  commit(() => ps.forEach(p => { delete p.shell; delete p.lamp; delete p.drain; if (mode === 'none' || !(w > 0)) return; if (mode === 'lamp') p.lamp = r3(w); else { p.shell = r3(w); if (drain > 0) p.drain = r3(drain); } }));
}
/* split with pegs: the part becomes the low half (with the pegs) and a new part the high half (with holes for them,
   the fit added), both fixed meshes from geom.splitMeshData; the high half moves gap mm away along the cut's axis */
export function splitPart(id, halves, a, gap = 6) {
  const p = partById(id); if (!p || !halves) return; if (p.locked) return emit('toast', 'That part is locked');
  const mk = m => addMesh({ ...m, name: 'Split ' + typeName(p).toLowerCase() }), ka = mk(halves.low), kb = mk(halves.high);
  commit(() => {
    const base = { kind: 'solid', color: p.color, parent: null, type: 'mesh', name: 'Split part' };
    const lo = { ...base, id: p.id, mesh: ka, ms: halves.low.size.map(v => r3(v)), p: halves.low.centre.map(v => r3(v)), ...(halves.low.slots ? { cmap: halves.low.slots.slice() } : {}) };
    const hiP = halves.high.centre.map(v => r3(v)); hiP[a] = r3(hiP[a] + gap);
    const hi = { ...base, id: doc.nextId++, mesh: kb, ms: halves.high.size.map(v => r3(v)), p: hiP, ...(halves.high.slots ? { cmap: halves.high.slots.slice() } : {}) };
    doc.parts = doc.parts.filter(q => q.parent !== p.id && q.id !== p.id); doc.parts.push(lo, hi);
    st.selSet = new Set([lo.id, hi.id]); st.sel = hi.id; st.comps = [];
  });
  emit('toast', `Split in two${halves.pegs ? ` with ${halves.pegs} peg${halves.pegs === 1 ? '' : 's'}` : ' (no room for pegs)'}; the top half moved ${gap} mm away`);
}
// bottom chamfer on solids (mm, 0 = none), against elephant's foot
export function setChamfer(ids, c) {
  const ps = ids.map(partById).filter(p => p && p.kind === 'solid' && !p.locked); if (!ps.length) return;
  commit(() => ps.forEach(p => { if (c > 0) p.chamf = r3(c); else delete p.chamf; }));
}
/* lay flat: the part turns (about its centre, with its holes) so the face whose outward normal is n rests on the bed */
export function layFlat(id, n) {
  const p = partById(id); if (!p) return; if (p.locked) return emit('toast', 'That part is locked');
  const D = matFromTo(n.map(v => v / (Math.hypot(...n) || 1)), [0, -1, 0]), c = p.p.slice();
  commit(() => {
    turnBy(p, D, c); kids(p.id).forEach(k => turnBy(k, D, c));
    const d = r3(-lowestY(p)); shiftWithKids(p, 1, d);
  });
}
/* align and distribute: selected parts (each with its holes) lined up against the selection's box along world axis a
   (0 x, 1 y, 2 z) at its 'min', 'mid' or 'max'; or spread so the gaps between them are equal (three or more) */
const movable = ids => { const s = new Set(ids); return ids.map(partById).filter(p => p && !p.locked && !(p.parent != null && s.has(p.parent))); };
const shiftWithKids = (p, a, d) => { if (!d) return; p.p[a] = r3(p.p[a] + d); kids(p.id).forEach(k => { k.p[a] = r3(k.p[a] + d); }); };
export function alignParts(ids, a, where) {
  const ps = movable(ids); if (ps.length < 2) return emit('toast', 'Select two or more parts to line them up');
  const G = groupBox(ps.map(p => p.id)), at = b => where === 'min' ? b.min[a] : where === 'max' ? b.max[a] : (b.min[a] + b.max[a]) / 2, t = at(G);
  commit(() => ps.forEach(p => shiftWithKids(p, a, r3(t - at(bbox(p))))));
}
export function distributeParts(ids, a) {
  const ps = movable(ids); if (ps.length < 3) return emit('toast', 'Select three or more parts to space them evenly');
  const G = groupBox(ps.map(p => p.id)), bs = new Map(ps.map(p => [p.id, bbox(p)])), order = ps.slice().sort((p, q) => (bs.get(p.id).min[a] + bs.get(p.id).max[a]) - (bs.get(q.id).min[a] + bs.get(q.id).max[a]));
  const total = order.reduce((s, p) => s + bs.get(p.id).max[a] - bs.get(p.id).min[a], 0), gap = (G.max[a] - G.min[a] - total) / (order.length - 1);
  commit(() => { let x = G.min[a]; order.forEach(p => { const b = bs.get(p.id); shiftWithKids(p, a, r3(x - b.min[a])); x += b.max[a] - b.min[a] + gap; }); });
}
/* a test-fit card: a plate with holes for a 6 mm peg at five fits (labelled), and the peg. Print it, push the peg into
   each hole, and set Printer fit to the snuggest one it still slides into. */
export const TEST_FITS = [0.1, 0.15, 0.2, 0.25, 0.3];
export function addTestFit() {
  commit(() => {
    const id = () => doc.nextId++, plate = { id: id(), type: 'box', kind: 'solid', s: [68, 4, 24], rr: 1, p: [0, 2, 0], color: st.active, parent: null };
    doc.parts.push(plate);
    TEST_FITS.forEach((f, i) => {
      const x = -26 + 13 * i;
      doc.parts.push({ id: id(), type: 'cyl', kind: 'hole', d: r3(6 + 2 * f), h: 6, axis: 'y', p: [x, 2, -3], color: 0, parent: plate.id });
      const t = { type: 'text', kind: 'hole', txt: f.toFixed(2), font: 'montserrat', fs: 3, h: 1.2, al: 'c', color: 0, parent: plate.id };
      t.ms = textSize(t) || [8, 1.2, 3]; t.p = [x, 4, 6.5]; t.id = id(); doc.parts.push(t);
    });
    const peg = { id: id(), type: 'cyl', kind: 'solid', d: 6, h: 12, axis: 'y', p: [44, 6, 0], color: st.active, parent: null };
    doc.parts.push(peg);
    st.selSet = new Set([plate.id, peg.id]); st.sel = plate.id; st.comps = [];
  });
  emit('toast', 'Test-fit card added: print it, push the peg into each hole, and set Printer fit to the snuggest one it still slides into');
}
// take a part's stretch off (model.js sc): it goes back to the round shape its sizes describe
export function clearStretch(id) {
  const p = partById(id); if (!p || !p.sc) return; if (p.locked) return emit('toast', 'That part is locked');
  commit(() => { const c = p.sc; mapPaint(p, w => w.map((v, i) => v / c[i])); delete p.sc; });
}
// hollow: wall thickness in mm (0 = solid) and the open sides (a list of own-frame sides, model.openSides; or the old
// 'top' / 'both' / 'none')
export function setHollow(ids, wall, open) {
  const ps = ids.map(partById).filter(p => p && !['poly', 'mesh', 'text', 'line', 'model', 'extrude', 'revolve', 'litho'].includes(p.type) && !p.locked); if (!ps.length) return;
  commit(() => ps.forEach(p => { if (wall > 0) { p.wall = r3(wall); const o = Array.isArray(open) ? openOf(p, open) : open === 'top' || open === 'both' ? open : null; if (o) p.open = o; else delete p.open; } else { delete p.wall; delete p.open; } }));
}
// smooth blend radius in mm on solids (0 removes it)
export function setBlend(ids, r) {
  const ps = ids.map(partById).filter(p => p && p.kind === 'solid' && !p.locked); if (!ps.length) return;
  commit(() => ps.forEach(p => { if (r > 0) p.blend = r3(r); else delete p.blend; }));
}
export function duplicatePart(id) {
  const p = partById(id); if (!p) return;
  commit(() => {
    const off = Math.max(5, Math.round(ext(p)[0] + 5)); const np = JSON.parse(JSON.stringify(p)); np.id = doc.nextId++; np.p[0] = r3(np.p[0] + off); np.parent = p.kind === 'hole' ? p.parent : null; doc.parts.push(np);
    if (p.kind === 'solid') kids(p.id).forEach(k => { const nk = JSON.parse(JSON.stringify(k)); nk.id = doc.nextId++; nk.parent = np.id; nk.p[0] = r3(nk.p[0] + off); doc.parts.push(nk); });
    selectOnly(np.id);
  });
}
export function dropToBed(id) { const p = partById(id); if (!p) return; const d = -bbox(p).min[1]; commit(() => { p.p[1] = r3(p.p[1] + d); kids(p.id).forEach(k => { k.p[1] = r3(k.p[1] + d); }); }); }
export function setPaletteColor(i, hex) { commit(() => { doc.palette[i] = hex.toLowerCase(); }); emit('loaded'); }
// every plate is the bed's size, so a new size moves the other plates' parts with their plates
export function setBed(w, d, h) {
  if (![w, d, h].every(v => v > 0)) return;
  commit(() => {
    const was = doc.parts.filter(p => p.parent == null).map(p => [p, plateOf(p)]), old = doc.bed.slice(); doc.bed = [w, d, h];
    for (const [p, i] of was) { if (!i) continue; const a = plateOffset(i, old), b = plateOffset(i); familyOf(p.id).forEach(q => { q.p = q.p.map((v, k) => r3(v + b[k] - a[k])); }); }
  });
  if (st.plate >= doc.plates) st.plate = 0;
}
/* build plates (model.js): add one (it becomes the one worked on), take the last away when it is empty, work on
   another (the camera, symmetry plane, build walls and section move with it), send parts to one ('new' adds it) */
export function addPlate() {
  if (doc.plates >= MAX_PLATES) { emit('toast', `${MAX_PLATES} plates is the most`); return -1; }
  commit(() => { doc.plates++; }); setPlate(doc.plates - 1); return doc.plates - 1;
}
export function removePlate() {
  if (doc.plates <= 1) return; const last = doc.plates - 1;
  if (doc.parts.some(p => plateOf(p) === last)) return emit('toast', `Plate ${last + 1} still has parts on it: send them to another plate or delete them first`);
  commit(() => { doc.plates--; }); if (st.plate >= doc.plates) setPlate(doc.plates - 1);
}
export function setPlate(i) {
  if (!(i >= 0 && i < doc.plates) || i === st.plate) { changed(); return; }
  const a = plateOffset(st.plate), b = plateOffset(i), dx = b[0] - a[0], dz = b[2] - a[2]; st.plate = i;
  st.sym.c = [r3(st.sym.c[0] + dx), r3(st.sym.c[1] + dz)]; // the plane's printer x and world z
  st.walls.yAt = r3(st.walls.yAt + dx); st.walls.xAt = r3(st.walls.xAt - dz);
  if (st.section.ax === 'x') st.section.at = r3(st.section.at + dx); else if (st.section.ax === 'y') st.section.at = r3(st.section.at - dz);
  emit('plateMoved', [dx, 0, dz]); changed();
}
export function sendToPlate(ids, k) {
  const tops = [...new Set(ids.map(partById).filter(Boolean).map(p => { let q = p; while (q.parent != null && partById(q.parent)) q = partById(q.parent); return q.id; }))];
  if (!tops.length) return;
  if (k === 'new') { if (doc.plates >= MAX_PLATES) return emit('toast', `${MAX_PLATES} plates is the most`); k = doc.plates; }
  commit(() => {
    if (k >= doc.plates) doc.plates = k + 1;
    for (const id of tops) { const p = partById(id), a = plateOffset(plateOf(p)), b = plateOffset(k); if (a[0] === b[0] && a[2] === b[2]) continue; familyOf(id).forEach(q => { q.p = q.p.map((v, j) => r3(v + b[j] - a[j])); }); }
  });
  emit('toast', `Sent to plate ${k + 1}`);
}
// a part and everything that hangs from it (holes, lines stuck to it, theirs in turn)
function familyOf(id) { const out = [], todo = [id]; while (todo.length) { const p = partById(todo.pop()); if (!p || out.includes(p)) continue; out.push(p); kids(p.id).forEach(k => todo.push(k.id)); } return out; }
// where new things go: the middle of the plate being worked on
export const plateHome = () => plateOffset(st.plate);
// open a project file's document (one undo step back to what was there)
export function openDoc(d) {
  const n = normalizeDoc(d); selectOnly(null);
  commit(() => { doc.parts = n.parts; doc.nextId = n.nextId; doc.palette = n.palette; doc.bed = n.bed; doc.plates = n.plates; doc.patterns = n.patterns; doc.refs = n.refs; doc.texPresets = n.texPresets; }); emit('loaded');
}
// Ctrl+V: paste copies of clipboard parts (from clipboardOf) as one step. With a hit they sit on the aimed face,
// centred on the aim; otherwise beside the originals. Holes stay with their copied part, whole mirror groups stay
// linked, and the pasted parts become the selection.
// paste copies of parts at the aim (hit), or beside the originals; keep = where they were (File > Import)
export function pasteParts(list, hit, keep = false) {
  if (!list.length) return emit('toast', keep ? 'That project has no parts' : 'Nothing copied yet: select parts and press Ctrl+C');
  const bs = list.map(bbox), mn = [0, 1, 2].map(i => Math.min(...bs.map(b => b.min[i]))), mx = [0, 1, 2].map(i => Math.max(...bs.map(b => b.max[i])));
  const size = mx.map((v, i) => v - mn[i]), c = mn.map((v, i) => (v + mx[i]) / 2);
  const at = hit ? placeCenter(hit, size, false) : [c[0] + Math.max(5, Math.round(size[0] + 5)), c[1], c[2]];
  const delta = keep ? [0, 0, 0] : at.map((v, i) => r3(v - c[i]));
  commit(() => {
    const ids = new Map(list.map(p => [p.id, doc.nextId++])), top = [];
    for (const src of list) {
      const p = JSON.parse(JSON.stringify(src)); p.id = ids.get(src.id); delete p.locked; delete p.hidden;
      p.p = p.p.map((v, i) => r3(v + delta[i]));
      p.parent = ids.has(src.parent) ? ids.get(src.parent) : null;
      if (p.spare != null) { if (ids.has(src.spare)) p.spare = ids.get(src.spare); else delete p.spare; }
      if (p.clip != null) { if (ids.has(src.clip)) p.clip = ids.get(src.clip); else delete p.clip; } // an inlay copied without its part is a plain solid
      if (p.sym != null) { p.sym = ids.get(src.sym); p.symc = [r3(p.symc[0] + delta[0]), r3(p.symc[1] + delta[2])]; }
      doc.parts.push(p); if (p.parent === null) top.push(p.id);
    }
    selectOnly(null); top.forEach(toggleSelect);
  });
  emit('toast', `${keep ? 'Added' : 'Pasted'} ${list.length} part${list.length === 1 ? '' : 's'}`);
}
// Make pocket: for each selected solid, a hole of the same shape, fit mm bigger all round, cut into the solids it
// overlaps (attached to the one it overlaps most). The part itself stays and isn't cut (the hole spares it), so you
// can see the fit, then hide or delete it.
function grownBy(p, fit) {
  const q = JSON.parse(JSON.stringify(p)); delete q.wall; delete q.open; // the pocket is the whole outside shape
  if (Array.isArray(q.s)) q.s = q.s.map(v => r3(v + 2 * fit));
  else if (q.type === 'line') { q.th = r3(q.th + 2 * fit); if (q.pth) q.pth = q.pth.map(v => r3(v + 2 * fit)); if (q.ft) q.ft = r3(q.ft + 2 * fit); tidyLine(q); }
  else if (['mesh', 'text', 'model', 'extrude', 'revolve', 'litho'].includes(q.type)) { const sc = q.sc || [1, 1, 1]; q.sc = sc.map((v, i) => v * (q.ms[i] * Math.abs(v) + 2 * fit) / Math.max(1e-6, q.ms[i] * Math.abs(v))); }
  else if (q.type === 'poly') { const e = ext(p); q.v = q.v.map(w => w.map((x, i) => r3(x * (e[i] + 2 * fit) / (e[i] || 1)))); }
  else if (q.type === 'torus') { q.d = r3(q.d + 2 * fit); q.t = r3(q.t + 2 * fit); }
  else { q.d = r3(q.d + 2 * fit); q.h = r3(q.h + 2 * fit); if (q.type === 'cone') q.d2 = r3((q.d2 || 0) + 2 * fit); }
  return q;
}
const overlapVol = (a, b) => [0, 1, 2].reduce((v, i) => v * Math.max(0, Math.min(a.max[i], b.max[i]) - Math.max(a.min[i], b.min[i])), 1);
export function makePockets(ids, fit) {
  const plan = ids.map(partById).filter(p => p && p.kind === 'solid').map(p => {
    const q = grownBy(p, fit), qb = bbox(q);
    const hosts = doc.parts.filter(h => h.kind === 'solid' && h.id !== p.id && !h.hidden).map(h => ({ h, v: overlapVol(qb, bbox(h)) })).filter(o => o.v > 0).sort((a, b) => b.v - a.v);
    return hosts.length ? { p, q, host: hosts[0].h.id } : null;
  }).filter(Boolean);
  if (!plan.length) return emit('toast', 'Move the part into the build first: the pocket is cut wherever it overlaps');
  commit(() => plan.forEach(({ p, q, host }) => {
    q.id = doc.nextId++; q.kind = 'hole'; q.color = 0; q.parent = host; q.spare = p.id;
    ['sym', 'mir', 'symc', 'locked', 'hidden', 'paint'].forEach(k => delete q[k]); doc.parts.push(q);
  }));
  emit('toast', `Pocket made with ${fmtLenU(fit)} clearance. Hide the part (J) to see it.`);
}
/* 3D texture painting (layers in texture.js, p.tex). Points are in the part's own frame (model.localOf). */
// Bucket: the whole part, replacing every texture on it
export function setTexture(id, layer) { const p = partById(id); if (!p || p.kind !== 'solid') return; commit(() => { p.tex = [JSON.parse(JSON.stringify(layer))]; }); st.texLast = id; }
// Face (and, type 'none', smoothing a face): added over what is there
export function addTexture(id, layer) {
  const p = partById(id); if (!p || p.kind !== 'solid') return false;
  if (layer.type === 'none' && !(p.tex && p.tex.length)) return false; // nothing to smooth
  commit(() => { p.tex = [...(p.tex || []), JSON.parse(JSON.stringify(layer))]; }); st.texLast = id; return true;
}
// the last texture layer of kind t (a Smooth stroke, say) taken off part id; false when it has none
export function dropLastTex(id, t) {
  const p = partById(id), i = p && p.tex ? p.tex.map(L => L.t).lastIndexOf(t) : -1; if (i < 0) return false;
  commit(() => { p.tex = p.tex.filter((_, j) => j !== i); if (!p.tex.length) delete p.tex; }); return true;
}
// Turn 90° (part panel): bricks' courses move to the part's next axis (Z, X, Y) and textures lying along an axis turn
// their flow to the next one (down, +X, +Y); strokes keep the way they were dragged, and a flow out from a point stays
const UP_NEXT = { z: 'x', x: 'y', y: 'z' }, FLOW_NEXT = { down: '+x', '+x': '+y', '+y': 'down', up: '-x', '-x': '-y', '-y': 'up' };
export const turnable = L => L.type === 'brick' || (!['stroke', 'spray', 'erase', 'comb', 'smooth'].includes(L.t) && (L.flow || 'down') in FLOW_NEXT && ['scales', 'feathers', 'wood', 'bark', 'fur', 'knurl'].includes(L.type));
export function turnTexture(ids) {
  const ps = ids.map(partById).filter(p => p && p.tex && p.tex.some(turnable)); if (!ps.length) return;
  commit(() => ps.forEach(p => p.tex.forEach(L => { if (!turnable(L)) return; if (L.type === 'brick') L.up = UP_NEXT[L.up || 'z']; else L.flow = FLOW_NEXT[L.flow || 'down']; })));
}
export function clearTexture(id) { const p = partById(id); if (p && p.tex) commit(() => { delete p.tex; }); }

/* paint (layers in paint.js). Points are in the part's own frame (model.localOf). */
// Bucket: over = cover everything (the part's colour, paint cleared); otherwise fill the connected area of the colour at `at`
export function paintBucket(id, slot, over, at) {
  const p = partById(id); if (!p || p.kind !== 'solid') return; if (p.locked) return emit('toast', 'That part is locked');
  if (over || !(p.paint && p.paint.length)) { if (p.color !== slot || p.paint) commit(() => { p.color = slot; delete p.paint; }); return; }
  commit(() => { p.paint = [...p.paint, { t: 'fill', at: at.map(r3), slot }]; });
}
export function addPaint(id, layer) {
  const p = partById(id); if (!p || p.kind !== 'solid') return; if (p.locked) return emit('toast', 'That part is locked');
  commit(() => { p.paint = [...(p.paint || []), JSON.parse(JSON.stringify(layer))]; });
}
// brush and spray strokes: beginStroke(layer template), strokeTo(part id, point in its frame) as the aim moves, then
// endStroke: one undo step, even when the stroke crosses several parts (each gets its own layer)
// a template with tex: true is a texture stroke (Brush, Spray or the eraser in Texture mode): it goes into p.tex, and
// the textured surface is built once when the stroke ends (the tool shows a trail meanwhile)
export function beginStroke(template) { st.stroke = { before: snapshot(), template, layers: new Map() }; }
export function strokeTo(pid, q) {
  const s = st.stroke, p = partById(pid); if (!s || !p || p.kind !== 'solid') return; if (p.locked) return;
  const tex = !!s.template.tex, key = tex ? 'tex' : 'paint';
  let L = s.layers.get(pid);
  if (!L) { L = { ...JSON.parse(JSON.stringify(s.template)), pts: [] }; delete L.tex; p[key] = [...(p[key] || []), L]; s.layers.set(pid, L); }
  const last = L.pts.at(-1); if (last && Math.hypot(q[0] - last[0], q[1] - last[1], q[2] - last[2]) < L.r / 4) return;
  L.pts.push(q.map(r3)); if (!tex) emit('paint:live', pid); // the view repaints near the new point; the full update waits for endStroke
}
export function endStroke() {
  const s = st.stroke; st.stroke = null;
  if (s && s.layers.size) { if (s.template.t === 'smooth') smoothSeams(s); syncFrom([...s.layers.keys()]); undoS.push(s.before); redoS.length = 0; }
  changed();
}
/* a Smooth stroke that crossed from one part onto others (a Mold stroke on its part, two pieces pushed together): the
   seam between them is rounded too, by giving every part it crossed but the biggest a smooth blend of the brush's
   radius (or keeping a bigger one it has) */
function smoothSeams(s) {
  const ps = [...s.layers.keys()].map(partById).filter(Boolean); if (ps.length < 2) return;
  const size = p => { const b = bbox(p); return (b.max[0] - b.min[0]) * (b.max[1] - b.min[1]) * (b.max[2] - b.min[2]); };
  const big = ps.reduce((a, b) => size(b) > size(a) ? b : a), r = r3(s.template.r);
  for (const p of ps) if (p !== big && !(p.blend >= r)) p.blend = r;
}
// texture creator: keep a pattern with the model
export function savePattern(pat) { commit(() => { doc.patterns = [...(doc.patterns || []), JSON.parse(JSON.stringify(pat))]; }); }
export function deletePattern(i) { commit(() => { doc.patterns = doc.patterns.filter((_, j) => j !== i); }); }
// saved 3D texture presets (doc.texPresets)
export function saveTexPreset(q) { commit(() => { doc.texPresets = [...(doc.texPresets || []), JSON.parse(JSON.stringify(q))]; }); }
export function deleteTexPreset(i) { commit(() => { doc.texPresets = (doc.texPresets || []).filter((_, j) => j !== i); }); }
export function loadSample() { commit(() => { const s = sample(); doc.parts = s.parts; doc.nextId = s.nextId; }); }
export function clearAll() { commit(() => { doc.parts = []; doc.refs = []; }); }

/* reference images (doc.refs, see model.js): pictures pinned in the world to trace over, never printed */
// where a reference picture of this face goes at first: lying on the plate, or standing at the back or far side of the
// bed (behind the model from the front and right views), its bottom on the plate
function refHome(face, w, a) {
  const [bw, bd] = doc.bed, h = w * a;
  return face === 'front' ? [0, r3(h / 2), r3(-bd / 2)] : face === 'side' ? [r3(-bw / 2), r3(h / 2), 0] : [0, 0, 0];
}
// add a picture (a key in the image library, pixel size pw × ph) as a reference image facing `face`, sized to sit on the
// bed; returns its id
export function addRef(img, name, pw, ph, face = 'top') {
  const [bw, bd, bh] = doc.bed, a = ph / pw, room = face === 'top' ? [bw, bd] : face === 'front' ? [bw, bh] : [bd, bh];
  const w = r3(Math.min(room[0] * 0.8, room[1] * 0.8 / a)), id = doc.nextId;
  commit(() => { doc.nextId++; doc.refs = [...(doc.refs || []), { id, img, name, face, c: refHome(face, w, a), w, a: +a.toFixed(6), turn: 0, op: 0.6 }]; });
  return id;
}
// change a reference image's fields; a new face moves it to that face's home spot. Slider moves join one undo step.
export function setRef(id, f) {
  const r = (doc.refs || []).find(x => x.id === id); if (!r) return;
  const go = () => {
    const q = doc.refs.find(x => x.id === id), onPlate = q.face !== 'top' && Math.abs(q.c[1] - q.w * q.a / 2) < 1e-3; // an upright picture standing on the plate keeps standing on it when resized
    Object.assign(q, f);
    if (f.face && !f.c) q.c = refHome(q.face, q.w, q.a); else if (f.w && !f.c && onPlate) q.c = [q.c[0], r3(q.w * q.a / 2), q.c[2]];
    ['hidden', 'over', 'flip'].forEach(k => { if (q[k] === false) delete q[k]; });
  };
  if ('op' in f && Object.keys(f).length === 1) commitMerged('refop' + id, go); else commit(go);
}
// detach a part from the part it is attached to (a stuck line: it stops moving with it)
export function unstick(id) { const p = partById(id); if (p && p.parent != null) commit(() => { p.parent = null; }); }
export function delRef(id) { commit(() => { doc.refs = (doc.refs || []).filter(r => r.id !== id); }); }
// scale a reference image by k about a point on it (that point stays put): two points measured on the picture, then
// their real distance
export function scaleRef(id, k, about) {
  if (!(k > 0) || !isFinite(k)) return;
  commit(() => { const q = doc.refs.find(x => x.id === id); if (!q) return; q.w = r3(q.w * k); q.c = q.c.map((v, i) => r3(about[i] + (v - about[i]) * k)); });
}

// exact rotation: turn a part (and the holes attached to it) about its centre so its rot becomes `rot` (world Euler,
// model.js). An editable solid keeps no rot, so for one `rot` is a turn from where it is now.
function turnBy(q, D, c) {
  q.p = matVec(D, q.p.map((v, i) => v - c[i])).map((v, i) => r3(v + c[i]));
  if (q.type === 'poly') { q.v = q.v.map(w => matVec(D, w)); mapPaint(q, w => matVec(D, w)); tidyPoly(q); return; }
  const M = matMul(D, q.rot ? rotMat(q.rot) : [1, 0, 0, 0, 1, 0, 0, 0, 1]), r = rotOf(M);
  if (r.every(v => Math.abs(v) < 1e-6)) delete q.rot; else q.rot = r;
}
export function turnPart(id, rot) {
  const p = partById(id); if (!p) return; if (p.locked) return emit('toast', 'That part is locked');
  const old = p.type !== 'poly' && p.rot ? rotMat(p.rot) : [1, 0, 0, 0, 1, 0, 0, 0, 1], T = [0, 3, 6, 1, 4, 7, 2, 5, 8].map(i => old[i]);
  const D = matMul(rotMat(rot), T), c = p.p.slice();
  commit(() => { turnBy(p, D, c); kids(p.id).forEach(k => turnBy(k, D, c)); });
}
// several parts (and their holes) turned together by rot (degrees, any angle) about the middle of their bounding box
export function turnParts(ids, rot) {
  const m = moveSet(ids); if (!m.length) return emit('toast', 'That part is locked');
  if (rot.every(v => !v)) return;
  const bb = groupBox(m), c = bb.min.map((v, i) => (v + bb.max[i]) / 2), D = rotMat(rot);
  commit(() => m.forEach(id => turnBy(partById(id), D, c)));
}

// hide and lock (additive part fields: hidden, locked)
export function setHidden(ids, v) { commit(() => ids.forEach(id => { const p = partById(id); if (!p) return; if (v) p.hidden = true; else delete p.hidden; })); }
export function showAll() { if (doc.parts.some(p => p.hidden)) commit(() => doc.parts.forEach(p => { delete p.hidden; })); }
export function setLocked(ids, v) { commit(() => ids.forEach(id => { const p = partById(id); if (!p) return; if (v) p.locked = true; else delete p.locked; })); }

// group moves: the parts and the holes attached to them, skipping locked parts
function moveSet(ids) {
  const s = new Set(); ids.forEach(id => { const p = partById(id); if (p && !p.locked) { s.add(id); kids(id).forEach(k => s.add(k.id)); } });
  return [...s];
}
// delta = world-space [dx, dy, dz] in mm
export function moveParts(ids, delta) {
  const m = moveSet(ids); if (!m.length) return;
  commit(() => m.forEach(id => { const p = partById(id); p.p = p.p.map((v, i) => r3(v + delta[i])); }));
}
// gizmo drag: beginDrag, any number of dragTo calls, then endDrag (one undo step) or cancelDrag
export function beginDrag(ids) {
  const m = moveSet(ids); if (!m.length) return false;
  st.drag = { ids: m, before: snapshot(), orig: Object.fromEntries(m.map(id => [id, partById(id).p.slice()])), delta: [0, 0, 0] };
  return true;
}
export function dragTo(delta) {
  if (!st.drag || delta.every((v, i) => v === st.drag.delta[i])) return;
  st.drag.delta = delta; st.drag.ids.forEach(id => { const p = partById(id); if (p) p.p = st.drag.orig[id].map((v, i) => r3(v + delta[i])); });
  syncFrom(st.drag.ids.slice().sort((a, b) => (b === st.sel) - (a === st.sel))); changed();
}
export function endDrag() { const d = st.drag; st.drag = null; if (d && d.delta.some(v => v)) { undoS.push(d.before); redoS.length = 0; } changed(); }
export function cancelDrag() { const d = st.drag; st.drag = null; if (d) loadDoc(d.before); }

/* Scale tool: stretch the selection along one axis of a frame R (model.boxFrame), or scale it evenly, about a pivot
   that stays put. Positions follow the stretch; holes attached to the parts keep their size unless st.scaleHoles.
   A drag is beginScale, any number of scaleTo calls (each starts again from the originals), then endScale (one undo
   step) or cancelScale. */
const T3 = m => [0, 3, 6, 1, 4, 7, 2, 5, 8].map(i => m[i]);
const ID3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
// stretch point w (in a part's own frame) by f along unit direction u of that frame
const along3 = (w, u, f) => { const d = (f - 1) * (w[0] * u[0] + w[1] * u[1] + w[2] * u[2]); return w.map((x, i) => x + d * u[i]); };
// change a part's own shape for a stretch by f along world direction u; false when the shape can't take it (a turned
// part in a group, stretched across its own sides). A torus, cone or capsule that no size can describe keeps a stretch
// factor (sc, model.js): an oval ring, an oval cone, a flattened capsule.
function stretchShape(p, u, f) {
  const Rp = p.rot ? rotMat(p.rot) : ID3, d = matVec(T3(Rp), u), j = d.findIndex(x => Math.abs(Math.abs(x) - 1) < 1e-6);
  if (p.type === 'poly') { p.v = p.v.map(w => along3(w, d, f).map(r3)); mapPaint(p, w => along3(w, d, f)); tidyPoly(p); return true; }
  if (j < 0) return false; // not along one of the part's own axes (a turned part in a group)
  const pj = w => { const n = w.slice(); n[j] *= f; return n; };
  if (Array.isArray(p.s)) { p.s[j] = r3(Math.max(0.1, p.s[j] * f)); mapPaint(p, pj); return true; }
  if (['mesh', 'text', 'line', 'model', 'extrude', 'revolve', 'litho'].includes(p.type)) { const c = (p.sc || [1, 1, 1]).slice(); c[j] = r3(c[j] * f); if (c.every(v => v === 1)) delete p.sc; else p.sc = c; mapPaint(p, pj); return true; }
  const ax = AX.indexOf(p.axis), stretchBy = () => { const c = (p.sc || [1, 1, 1]).slice(); c[j] = r3(c[j] * f); if (c.every(v => Math.abs(v - 1) < 1e-6)) delete p.sc; else p.sc = c; mapPaint(p, pj); return true; };
  // along the axis: a ring's tube goes oval, and so does a capsule pushed shorter than it is wide (or already squashed)
  if (j === ax && (p.type === 'torus' || (p.type === 'capsule' && ((p.sc && p.sc[j] !== 1) || Math.max(p.h, p.d) * f < p.d)))) return stretchBy();
  if (j === ax) { p.h = r3(p.type === 'capsule' ? Math.max(p.h, p.d) * f : Math.max(0.1, p.h * f)); mapPaint(p, pj); return true; }
  if (p.type === 'prism') { toPoly(p); return stretchShape(p, u, f); }
  if (p.type !== 'cyl') return stretchBy();
  // a cylinder pulled sideways becomes an oval: a superellipse of roundness 1, standing along the cylinder's axis
  const A = axisMat(p.axis), R = matMul(Rp, A), jj = [0, 1, 2].find(i => Math.abs(Math.abs(matVec(A, [0, 1, 2].map(x => +(x === i)))[j]) - 1) < 1e-6);
  mapPaint(p, w => matVec(T3(A), w));
  p.type = 'superellipse'; p.e = 1; p.s = [p.d, p.h, p.d]; delete p.d; delete p.h; delete p.axis;
  const r = rotOf(R); if (r.every(v => Math.abs(v) < 1e-6)) delete p.rot; else p.rot = r;
  p.s[jj] = r3(Math.max(0.1, p.s[jj] * f)); mapPaint(p, w => { const n = w.slice(); n[jj] *= f; return n; }); return true;
}
// one part's share of a scale: k = axis of frame R to stretch along, or null for evenly; resize = change its size too
function scaleOne(p, f, k, pivot, R, resize) {
  const rel = matVec(T3(R), p.p.map((v, i) => v - pivot[i])); if (k === null) rel.forEach((v, i) => { rel[i] = v * f; }); else rel[k] *= f;
  const np = matVec(R, rel).map((v, i) => r3(v + pivot[i]));
  if (!resize) { p.p = np; return true; }
  if (k === null) { scalePart(p, f, p.p); p.p = np; return true; }
  const ok = stretchShape(p, [R[k], R[3 + k], R[6 + k]], f); p.p = np; return ok;
}
// can every part in the set take a stretch along axis k of R? Returns the first part that can't, or null
export function cantStretch(ids, k, R) {
  for (const id of moveSet(ids)) { const p = JSON.parse(JSON.stringify(partById(id))); if ((ids.includes(id) || st.scaleHoles) && !stretchShape(p, [R[k], R[3 + k], R[6 + k]], 1.25)) return partById(id); }
  return null;
}
export function beginScale(ids) {
  const m = moveSet(ids); if (!m.length) return false;
  st.scaling = { ids: m, own: new Set(ids), before: snapshot(), orig: m.map(id => JSON.parse(JSON.stringify(partById(id)))), label: '' };
  return true;
}
export function scaleTo(f, k, pivot, R) {
  const S = st.scaling; if (!S) return;
  for (const o of S.orig) { const i = doc.parts.findIndex(q => q.id === o.id); if (i >= 0) doc.parts[i] = JSON.parse(JSON.stringify(o)); }
  for (const id of S.ids) scaleOne(partById(id), f, k, pivot, R, S.own.has(id) || st.scaleHoles);
  syncFrom(S.ids); changed();
}
export function endScale() { const S = st.scaling; st.scaling = null; if (S && snapshot() !== S.before) { mergeKey = null; undoS.push(S.before); redoS.length = 0; } changed(); }
export function cancelScale() { const S = st.scaling; st.scaling = null; if (S) loadDoc(S.before); }
// typed size: make the selection's box `len` mm along axis k of its frame (or every side in proportion when even),
// keeping its minimum corner where it is
export function scaleSelTo(ids, k, len, even) {
  const F = boxFrame(ids); if (!F || !(len > 0)) return;
  if (!even) { const bad = cantStretch(ids, k, F.R); if (bad) return emit('toast', stretchRefusal(bad)); }
  const f = len / (2 * F.e[k]); if (Math.abs(f - 1) < 1e-9) return;
  const pivot = matVec(F.R, F.e.map(v => -v)).map((v, i) => v + F.c[i]);
  if (!beginScale(ids)) return emit('toast', 'That part is locked');
  scaleTo(f, even ? null : k, pivot, F.R); endScale();
}
export const stretchRefusal = p => p.rot && p.type !== 'poly' ? 'A turned part only stretches along its own sides: select it on its own'
  : `A ${typeName(p).toLowerCase()} can't stretch that way; drag a white corner to scale it evenly`;

// resizing: scale parts (and their holes) by f about a pivot; sizes never go below 0.1 mm
function scalePart(p, f, pivot) {
  p.p = p.p.map((v, i) => r3(pivot[i] + (v - pivot[i]) * f));
  mapPaint(p, w => w.map(x => x * f), f);
  if (Array.isArray(p.s)) p.s = p.s.map(v => r3(Math.max(0.1, v * f)));
  else if (p.type === 'poly') p.v = p.v.map(w => w.map(x => r3(x * f)));
  else if (p.type === 'mesh') { p.sc = (p.sc || [1, 1, 1]).map(v => +(v * f).toFixed(6)); if (p.sc.every(v => v === 1)) delete p.sc; }
  else if (p.type === 'litho') { p.w = r3(Math.max(5, p.w * f)); p.ms = lithoDims(p).ms.map(v => +v.toFixed(4)); } // wider; the thicknesses stay what the light needs
  else if (p.type === 'revolve') { p.sec = p.sec.map(poly => poly.map(w => w.map(x => r3(x * f)))); p.o = (p.o || [0, 0, 0]).map(x => r3(x * f)); p.ms = p.ms.map(v => +(v * f).toFixed(4)); }
  else if (p.type === 'extrude') { p.path = p.path.map(w => w.map(x => r3(x * f))); p.prof = p.prof.map(w => w.map(x => r3(x * f))); p.ms = p.ms.map(v => +(v * f).toFixed(4)); }
  else if (p.type === 'model') { p.rows = p.rows.map(r => r.map(w => w.map(x => r3(x * f)))); if (p.th) p.th = r3(Math.max(0.1, p.th * f)); p.ms = p.ms.map(v => +(v * f).toFixed(4)); }
  else if (p.type === 'line') { p.pts = p.pts.map(w => w.map(x => r3(x * f))); p.th = r3(Math.max(0.1, p.th * f)); if (p.pth) p.pth = p.pth.map(v => r3(Math.max(0.1, v * f))); if (p.ft) p.ft = r3(Math.max(0.1, p.ft * f)); p.ms = p.ms.map(v => +(v * f).toFixed(4)); } // the line itself grows, so its thickness stays true
  else if (p.type === 'text') { p.fs = r3(Math.max(0.1, p.fs * f)); p.h = r3(Math.max(0.1, p.h * f)); p.ms = p.ms.map(v => +(v * f).toFixed(4)); } // the letters themselves grow, so their sizes stay true
  else { p.d = r3(Math.max(0.1, p.d * f)); ['h', 't'].forEach(k => { if (p[k] !== undefined) p[k] = r3(Math.max(0.1, p[k] * f)); }); if (p.d2) p.d2 = r3(p.d2 * f); }
}
const bottomCentre = bb => [(bb.min[0] + bb.max[0]) / 2, bb.min[1], (bb.min[2] + bb.max[2]) / 2];
// scale the selection about the bottom centre of its bounding box, so it stays on the bed
export function scaleParts(ids, f) {
  const m = moveSet(ids); if (!m.length) return emit('toast', 'That part is locked');
  const pivot = bottomCentre(groupBox(m));
  commitMerged('scale:' + [...ids].sort().join(','), () => m.forEach(id => scalePart(partById(id), f, pivot)));
}
// scale the part being carried (recorded with the move when it is dropped)
export function scaleHeld(f) {
  const hp = partById(st.held.id); if (!hp) return; const pivot = bottomCentre(bbox(hp));
  [hp, ...kids(hp.id)].forEach(p => scalePart(p, f, pivot)); syncFrom([hp.id, ...kids(hp.id).map(k => k.id)]); changed();
}

/* lines (Line tool): points pts relative to p, which stays at the centre of the line's bounding box; ms = that box's
   size before sc (like text), so moving, scaling, mirroring and pockets treat a line like any sized part */
const scl1 = (p, w) => p.sc ? w.map((x, i) => x / p.sc[i]) : w; // undo a part's stretch on a vector
function tidyLine(p) {
  const b = p.type === 'model' ? modelBounds(p) : p.type === 'extrude' ? sweepBounds(p) : p.type === 'revolve' ? revolveBounds(p) : lineBounds(p), c = b.min.map((v, i) => (v + b.max[i]) / 2), wc = matVec(p.rot ? rotMat(p.rot) : ID3, p.sc ? c.map((v, i) => v * p.sc[i]) : c);
  const shift = w => w.map((x, j) => r3(x - c[j]));
  if (p.type === 'model') p.rows = p.rows.map(r => r.map(shift)); else if (p.type === 'extrude') p.path = p.path.map(shift); else if (p.type === 'revolve') p.o = shift(p.o || [0, 0, 0]); else p.pts = p.pts.map(shift);
  p.p = p.p.map((v, j) => r3(v + wc[j]));
  p.ms = b.max.map((v, i) => +Math.max(0.01, v - b.min[i]).toFixed(4)); mapPaint(p, w => w.map((x, j) => x - c[j]));
}
// a new line (or model: Modeling tool) from world points (spec: its settings with pts or rows in world mm); returns
// the spec ready for addPart
export function lineSpec(spec) {
  // a line's prof is its profile's name; an extrusion's is its outline (points)
  const q = JSON.parse(JSON.stringify(spec)); q.type = q.rows ? 'model' : Array.isArray(q.prof) ? 'extrude' : q.sec ? 'revolve' : 'line'; q.p = [0, 0, 0]; tidyLine(q); return q;
}
/* Modify slot: revolve, copies along a line or circle, twist, mirror */
// rotation matrix for angle t (radians) about unit axis a (world)
export function axisTurn(a, t) {
  const [x, y, z] = a, c = Math.cos(t), s = Math.sin(t), C = 1 - c;
  return [c + x * x * C, x * y * C - z * s, x * z * C + y * s, y * x * C + z * s, c + y * y * C, y * z * C - x * s, z * x * C - y * s, z * y * C + x * s, c + z * z * C];
}
// copies of the parts ids (and the holes on them): one copy per transform { M (rotation), pivot, d (move after) };
// the copies are plain parts (no mirror links) and become the selection
export function copyParts(ids, xforms) {
  const set = moveSet(ids); if (!set.length) return emit('toast', 'Select the parts to copy first');
  if (!xforms.length) return;
  commit(() => {
    const made = [];
    for (const x of xforms) {
      const map = new Map(set.map(id => [id, doc.nextId++]));
      for (const id of set) {
        const src = partById(id), p = JSON.parse(JSON.stringify(src)); p.id = map.get(id); delete p.locked; delete p.hidden; delete p.sym; delete p.mir; delete p.symc;
        p.parent = map.has(src.parent) ? map.get(src.parent) : src.kind === 'hole' ? src.parent : null;
        if (p.spare != null) { if (map.has(src.spare)) p.spare = map.get(src.spare); else delete p.spare; } if (p.clip != null) { if (map.has(src.clip)) p.clip = map.get(src.clip); else delete p.clip; }
        if (x.M) turnBy(p, x.M, x.pivot); if (x.d) p.p = p.p.map((v, i) => r3(v + x.d[i]));
        doc.parts.push(p); if (!map.has(src.parent)) made.push(p.id);
      }
    }
    selectOnly(null); made.forEach(toggleSelect);
  });
  emit('toast', `${xforms.length} cop${xforms.length === 1 ? 'y' : 'ies'} made`);
}
// mirror parts across the plane square to world axis k (0 x, 1 y, 2 z) at coordinate at; copy = mirrored copies
// (else the parts flip over to the other side). A flip upside down is a half turn about x and a flip in z.
export function mirrorParts(ids, k, at, copy) {
  const set = moveSet(ids); if (!set.length) return emit('toast', 'Select the parts to mirror first');
  const flip = (t, s) => {
    if (k === 1) { turnBy(t, [1, 0, 0, 0, -1, 0, 0, 0, -1], [0, at, 0]); const s2 = JSON.parse(JSON.stringify(t)); copyShape(t, s2, [1, -1], [0, 0]); }
    else copyShape(t, s, k === 0 ? [-1, 1] : [1, -1], k === 0 ? [at, 0] : [0, at]);
  };
  commit(() => {
    if (!copy) { set.forEach(id => { const p = partById(id); flip(p, JSON.parse(JSON.stringify(p))); }); return; }
    const map = new Map(set.map(id => [id, doc.nextId++])), made = [];
    for (const id of set) {
      const src = partById(id), p = JSON.parse(JSON.stringify(src)); p.id = map.get(id); delete p.locked; delete p.hidden; delete p.sym; delete p.mir; delete p.symc;
      p.parent = map.has(src.parent) ? map.get(src.parent) : src.kind === 'hole' ? src.parent : null;
      if (p.spare != null) { if (map.has(src.spare)) p.spare = map.get(src.spare); else delete p.spare; } if (p.clip != null) { if (map.has(src.clip)) p.clip = map.get(src.clip); else delete p.clip; }
      flip(p, src); doc.parts.push(p); if (!map.has(src.parent)) made.push(p.id);
    }
    selectOnly(null); made.forEach(toggleSelect);
  });
  emit('toast', copy ? 'Mirrored copy made' : 'Mirrored');
}
// twist (degrees from end to end about the part's own axis ax: 0 x, 1 y, 2 z); 0 removes it. merge: Alt+scroll steps
export function setTwist(ids, a, ax, merge) {
  const ps = ids.map(partById).filter(p => p && !p.locked); if (!ps.length) return emit('toast', 'That part is locked');
  const go = () => ps.forEach(p => { const t = r3(a(p)); if (!t) delete p.twist; else p.twist = { a: t, ax: ax ?? (p.twist ? p.twist.ax : 1) }; });
  if (merge) commitMerged('twist:' + ids.join(), go); else commit(go);
}
// revolve: a new revolved part from a cross-section (Revolve tool; sec from geom.sectionOf) about the axis through
// world point o (ax up it, ar out toward the part); the source part and its holes go unless keep
export function revolvePart(id, v, keep) { revolveParts([{ id, ...v }], v.deg, keep); }
/* several parts revolved at once, one undo step: list = [{ id, o, ax, ar, sec }] (each part's own section about the
   shared axis); each becomes a revolve part of its own kind and colour (the sources and their holes go unless keep);
   parts the axis plane misses stay as they are. The new parts become the selection. */
export function revolveParts(list, deg, keep) {
  const ok = list.filter(v => { const p = partById(v.id); return p && !p.locked && v.sec.length; });
  if (!ok.length) return emit('toast', list.length > 1 ? 'The axis doesn\'t pass beside those parts: click beside them (they are turned about that line)' : 'The axis doesn\'t pass beside the part: click beside it (the part is turned about that line)');
  const specs = ok.map(v => { const src = partById(v.id); return lineSpec({ sec: v.sec, deg, ax: v.ax, ar: v.ar, o: v.o, kind: src.kind, color: src.color, parent: src.kind === 'hole' && !ok.some(w => w.id === src.parent) ? src.parent : null }); });
  commit(() => {
    if (!keep) { const gone = new Set(ok.flatMap(v => [v.id, ...kids(v.id).map(k => k.id)])); doc.parts = doc.parts.filter(q => !gone.has(q.id)); }
    for (const s of specs) { s.id = doc.nextId++; doc.parts.push(s); if (s.parent && !partById(s.parent)) s.parent = null; }
    st.selSet = new Set(specs.map(s => s.id)); st.sel = specs.at(-1).id; st.comps = [];
  });
  const miss = list.length - ok.length;
  emit('toast', `Revolved ${ok.length > 1 ? ok.length + ' parts ' : ''}${Math.round(deg)}°${miss ? ` (${miss} the axis missed left as ${miss === 1 ? 'it was' : 'they were'})` : ''}`);
}
export function setRevolve(ids, deg) {
  const ps = ids.map(partById).filter(p => p && p.type === 'revolve' && !p.locked); if (!ps.length || !(deg > 0)) return;
  commit(() => ps.forEach(p => { p.deg = Math.min(360, r3(deg)); tidyLine(p); }));
}

// the settings of extrusions: outline curve pc, path curve pcurve, twist tw (degrees), end scale sct, and height h
// (a straight pull: the path's end moves along it)
export function setExtrude(ids, v) {
  const ps = ids.map(partById).filter(p => p && p.type === 'extrude' && !p.locked); if (!ps.length) return;
  commit(() => ps.forEach(p => {
    if (v.pc) p.pc = v.pc; if (v.pcurve) p.pcurve = v.pcurve;
    if (v.tw !== null && v.tw !== undefined && isFinite(v.tw)) { if (v.tw) p.tw = r3(v.tw); else delete p.tw; }
    if (v.sct > 0) { if (v.sct !== 1) p.sct = r3(v.sct); else delete p.sct; }
    if (v.h && p.path.length === 2) { const a = p.path[0], b = p.path[1], L = Math.hypot(...b.map((x, i) => x - a[i])) || 1, s = Math.sign(v.h); p.path[1] = a.map((x, i) => r3(x + (b[i] - a[i]) / L * Math.abs(v.h) * (s || 1))); }
    tidyLine(p);
  }));
}
export const modelSpec = lineSpec;
// the Line settings of a line part (curve, prof, th, loop, sag, ft, ends); a new thickness scales every point's own
export function setLine(ids, v) {
  const ps = ids.map(partById).filter(p => p && p.type === 'line' && !p.locked); if (!ps.length) return;
  commit(() => ps.forEach(p => {
    if (v.th > 0 && v.th !== p.th) { if (p.pth) p.pth = p.pth.map(x => r3(x * v.th / p.th)); p.th = r3(v.th); }
    for (const k of ['curve', 'prof', 'ends']) if (v[k]) p[k] = v[k];
    if (v.loop !== undefined) { if (v.loop) p.loop = true; else delete p.loop; }
    if (v.thread !== undefined) { if (v.thread) p.thread = { n: Math.max(2, Math.min(6, Math.round(v.thread.n))), cd: r3(Math.min(p.th, v.thread.cd)), tw: r3(v.thread.tw) }; else delete p.thread; } // twisted cords (curves.threadCords)
    if (v.sag > 1) p.sag = r3(v.sag); if (v.ft > 0) p.ft = r3(v.ft);
    tidyLine(p);
  }));
}
// the Modeling settings of model parts (surf, loop, caps, th); refused with a toast when a model couldn't be made so
export function setModel(ids, v) {
  const ps = ids.map(partById).filter(p => p && p.type === 'model' && !p.locked); if (!ps.length) return;
  const next = p => { const q = { ...p, ...Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null && x !== undefined)) }; if (!q.loop) delete q.loop; return q; };
  const why = ps.map(p => modelProblem(next(p))).find(Boolean); if (why) { emit('toast', why); emit('ui'); return; }
  commit(() => ps.forEach(p => {
    if (v.surf) p.surf = v.surf; if (v.caps) p.caps = v.caps; if (v.th > 0) p.th = r3(v.th);
    if (v.loop !== undefined) { if (v.loop) p.loop = true; else delete p.loop; }
    tidyLine(p);
  }));
}
// an extrusion's outline axes [u, v] (unit, in the part's frame)
function outlineAxes(p) {
  const n = p.fn, L = Math.hypot(...n), nn = n.map(x => x / L), fu = p.fu, d = fu[0] * nn[0] + fu[1] * nn[1] + fu[2] * nn[2], u0 = fu.map((x, i) => x - nn[i] * d), Lu = Math.hypot(...u0), u = u0.map(x => x / Lu);
  return [u, [nn[1] * u[2] - nn[2] * u[1], nn[2] * u[0] - nn[0] * u[2], nn[0] * u[1] - nn[1] * u[0]]];
}
// where point i of a line or model lives: its list (the line's points, or the model's row) and its place in it
function slotOfPoint(p, i) { if (p.type === 'line') return { list: p.pts, j: i }; if (p.type === 'extrude') return i < p.path.length ? { list: p.path, j: i } : { list: p.prof, j: i - p.path.length, flat: true }; const r = rowOf(p, i); return r && { list: p.rows[r[0]], j: r[1] }; }
// E on a point of a line or model: a new point right after it (in its row), one step further along (past the end
// it carries on); returns the new point's component so it can be selected and moved
export function extrudeLinePoint(c, dist) {
  const p = partById(c.pid); if (!p || !POINTED.includes(p.type)) return null; if (p.locked) { emit('toast', 'That part is locked'); return null; }
  const { list: P, j: i } = slotOfPoint(p, c.i), last = i === P.length - 1, o = last ? P[i - 1] : P[i + 1];
  const d = o ? P[i].map((x, k) => last ? x - o[k] : o[k] - x) : [1, 0, 0], L = Math.hypot(...d) || 1;
  const step = last ? dist : Math.min(dist, L / 2), w = P[i].map((x, k) => x + d[k] / L * step);
  commit(() => { P.splice(i + 1, 0, w); if (p.pth) p.pth.splice(i + 1, 0, p.pth[i]); tidyLine(p); });
  return { pid: p.id, k: 'v', i: c.i + 1 };
}
// remove points from lines and models (a line keeps at least 2; a model must still be makeable; an emptied row goes)
export function deleteLinePoints(comps) {
  const ps = [...new Set(comps.map(c => c.pid))].map(partById).filter(p => p && POINTED.includes(p.type));
  if (ps.some(p => p.locked)) return emit('toast', 'That part is locked');
  const without = p => { const gone = new Set(comps.filter(c => c.pid === p.id).map(c => c.i)); let k = 0; const keep = () => !gone.has(k++);
    return p.type === 'line' ? { pts: p.pts.filter(keep), pth: p.pth && p.pth.filter((_, i) => !gone.has(i)) } : p.type === 'extrude' ? { path: p.path.filter(keep), prof: p.prof.filter(keep) } : { rows: p.rows.map(r => r.filter(keep)).filter(r => r.length) }; };
  // a part left with too few points to make its shape is removed whole (with its holes), in the same undo step
  const gone = new Set(ps.filter(p => { const n = without(p); return p.type === 'line' ? n.pts.length < 2 : p.type === 'model' ? !n.rows.length || modelProblem({ ...p, ...n }) : n.path.length < 2 || sweepProblem({ ...p, ...n }); }).map(p => p.id));
  commit(() => { ps.filter(p => !gone.has(p.id)).forEach(p => { Object.assign(p, without(p)); if (!p.pth) delete p.pth; tidyLine(p); }); if (gone.size) doc.parts = doc.parts.filter(q => !gone.has(q.id) && !gone.has(q.parent)); });
  if (gone.size) emit('toast', `${gone.size === 1 ? typeName(ps.find(p => gone.has(p.id))) + ' removed' : gone.size + ' parts removed'}: too few points were left to make it (undo brings it back)`);
}
// one point's own thickness (Ø mm); f scales it instead when given (Alt+scroll)
export function setPointThickness(comps, d, f) {
  const ps = [...new Set(comps.map(c => c.pid))].map(partById).filter(p => p && p.type === 'line' && !p.locked); if (!ps.length) return;
  commitMerged('pth:' + comps.map(c => c.pid + ':' + c.i).join(), () => ps.forEach(p => {
    const t = p.pth ? p.pth.slice() : p.pts.map(() => p.th);
    comps.filter(c => c.pid === p.id).forEach(c => { t[c.i] = r3(Math.max(0.1, f ? t[c.i] * f : d)); });
    if (t.every(v => v === p.th)) delete p.pth; else p.pth = t; tidyLine(p);
  }));
}

/* components (faces, edges, corners; see model.js). Sliding a box face straight along its normal keeps the box,
   and sliding a prism or cylinder cap along its axis keeps the shape; any other edit turns the part into an
   editable solid (type poly) with the same corner and face numbering. Cylinders can't become editable solids yet. */
function toPoly(p) {
  if (p.type === 'poly') return; const P = polyOf(p);
  if (p.rot) { const m = rotMat(p.rot); mapPaint(p, w => matVec(m, w)); } // the part frame becomes square to the axes
  p.v = P.v.map(w => w.map(r3)); p.f = P.f; p.type = 'poly'; ['s', 'd', 'd2', 'h', 't', 'e', 'axis', 'sides', 'rot', 'wall', 'open'].forEach(k => delete p[k]); // rot is baked into the corners
}
// drop unused corners (renumbering faces) and keep p.p at the centre of the corners' bounding box
function tidyPoly(p) {
  const used = [...new Set(p.f.flat())].sort((a, b) => a - b), map = new Map(used.map((o, i) => [o, i]));
  const W = used.map(i => p.v[i].map((x, j) => r3(x + p.p[j])));
  const c = [0, 1, 2].map(j => r3((Math.min(...W.map(w => w[j])) + Math.max(...W.map(w => w[j]))) / 2));
  const shift = p.p.map((v, j) => v - c[j]); mapPaint(p, w => w.map((x, j) => x + shift[j]));
  p.v = W.map(w => w.map((x, j) => r3(x - c[j]))); p.f = p.f.map(l => l.map(i => map.get(i))); p.p = c;
}
// d, if delta points along unit vector n (d = signed length), else null
const along = (delta, n) => { const L = Math.hypot(...delta), d = delta[0] * n[0] + delta[1] * n[1] + delta[2] * n[2]; return Math.abs(Math.abs(d) - L) < 1e-6 ? d : null; };
// corner indices a component covers
const compIdx = (p, c) => c.k === 'f' ? polyOf(p).f[c.i] : c.k === 'e' ? c.i : [c.i];
// move the components cs of part p by delta (world mm); p is edited in place
function editComps(p, cs, delta) {
  if (POINTED.includes(p.type)) { // a line's or model's points: the move in its own frame (unturned, unstretched)
    const R = p.rot ? rotMat(p.rot) : null, d0 = R ? matVec(T3(R), delta) : delta, d = scl1(p, d0);
    // an extrusion's outline points stay in their plane: only the move along it counts
    const fu = p.type === 'extrude' && outlineAxes(p), dd = s => s.flat ? [d[0] * fu[0][0] + d[1] * fu[0][1] + d[2] * fu[0][2], d[0] * fu[1][0] + d[1] * fu[1][1] + d[2] * fu[1][2]] : d;
    new Set(cs.filter(c => c.k === 'v').map(c => c.i)).forEach(i => { const s = slotOfPoint(p, i); if (s && s.list[s.j]) { const e = dd(s); s.list[s.j] = s.list[s.j].map((x, j) => x + e[j]); } });
    tidyLine(p); return;
  }
  if (cs.length === 1 && cs[0].k === 'f' && ['box', 'prism', 'cyl', 'cone'].includes(p.type)) {
    const c = cs[0], n0 = p.type === 'box' ? [0, 1, 2].map(k => k === c.i >> 1 ? (c.i & 1 ? 1 : -1) : 0) : c.i < 2 ? axisRot(p.axis, [0, c.i ? 1 : -1, 0]) : null, n = n0 && rotP(p, n0);
    const d = n && along(delta, n);
    if (d !== null && d !== undefined) {
      const k = p.type === 'box' ? c.i >> 1 : -1, cur = k >= 0 ? p.s[k] : p.h, nv = r3(cur + d); if (nv < 0.1) return;
      if (k >= 0) p.s[k] = nv; else p.h = nv;
      p.p = p.p.map((v, j) => r3(v + n[j] * d / 2)); return;
    }
  }
  if (!polyOf(p)) return; // smooth shapes have no corners to move
  toPoly(p);
  const idx = new Set(cs.flatMap(c => compIdx(p, c) || []));
  idx.forEach(i => { p.v[i] = p.v[i].map((x, j) => r3(x + delta[j])); });
  tidyPoly(p);
}
const compParts = comps => [...new Set(comps.map(c => c.pid))].filter(id => { const p = partById(id); return p && !p.locked; });
// component drag (the arrows): beginCompDrag, any number of compDragTo calls, then endDrag (one undo step) or cancelDrag
export function beginCompDrag(comps) {
  const ids = compParts(comps); if (!ids.length) { emit('toast', 'That part is locked'); return false; }
  st.drag = { ids, comps: comps.filter(c => ids.includes(c.pid)), before: snapshot(), orig: Object.fromEntries(ids.map(id => [id, JSON.stringify(partById(id))])), delta: [0, 0, 0] };
  return true;
}
export function compDragTo(delta) {
  const d = st.drag; if (!d || !d.comps || delta.every((v, i) => v === d.delta[i])) return;
  d.delta = delta;
  for (const id of d.ids) {
    const i = doc.parts.findIndex(p => p.id === id); if (i < 0) continue;
    const p = JSON.parse(d.orig[id]); if (delta.some(v => v)) editComps(p, d.comps.filter(c => c.pid === id), delta); doc.parts[i] = p;
  }
  syncFrom(d.ids.slice()); changed();
}
// move components by delta in one step (typed coordinates, push/pull on an editable solid)
export function moveComps(comps, delta) { if (beginCompDrag(comps)) { compDragTo(delta); endDrag(); } }

// E: extrude the selected faces by dist along their normals. Faces that share an edge move out together and
// new side faces join them to the rest; the selection stays on the moved faces. A cylinder cap grows the height,
// its side the radius.
function extrudeRegion(p, sel, dist) {
  const S = [...new Set(sel)], norms = new Map();
  for (const fi of S) { const n = faceNormal(p.v, p.f[fi]); for (const vi of p.f[fi]) { const l = norms.get(vi) || []; if (!l.some(m => m[0] * n[0] + m[1] * n[1] + m[2] * n[2] > 0.999)) l.push(n); norms.set(vi, l); } }
  // each corner moves so every selected face it touches moves dist along its own normal: u / |u|^2 of the average normal u
  const copy = new Map();
  for (const [vi, l] of norms) {
    const u = [0, 1, 2].map(j => l.reduce((s, n) => s + n[j], 0) / l.length), uu = Math.max(0.2, u[0] * u[0] + u[1] * u[1] + u[2] * u[2]);
    copy.set(vi, p.v.length); p.v.push(p.v[vi].map((x, j) => r3(x + u[j] / uu * dist)));
  }
  const dirEdges = new Set(); S.forEach(fi => p.f[fi].forEach((a, j, L) => dirEdges.add(a + ',' + L[(j + 1) % L.length])));
  const walls = [];
  S.forEach(fi => p.f[fi].forEach((a, j, L) => { const b = L[(j + 1) % L.length]; if (!dirEdges.has(b + ',' + a)) walls.push([a, b, copy.get(b), copy.get(a)]); }));
  S.forEach(fi => { p.f[fi] = p.f[fi].map(vi => copy.get(vi)); });
  p.f.push(...walls);
}
export function extrudeFaces(comps, dist) {
  const faces = comps.filter(c => c.k === 'f'); if (!faces.length) return emit('toast', 'Pick a face first, then E extrudes it');
  const ids = compParts(faces); if (!ids.length) return emit('toast', 'That part is locked');
  commit(() => ids.forEach(id => {
    const p = partById(id), sel = faces.filter(c => c.pid === id).map(c => c.i);
    if (CAPPED.includes(p.type)) { sel.forEach(i => { if (i === 2) widen(p, 2 * dist); else { const n = rotP(p, axisRot(p.axis, [0, i ? 1 : -1, 0])); p.h = r3(p.h + dist); p.p = p.p.map((v, j) => r3(v + n[j] * dist / 2)); } }); return; }
    toPoly(p); extrudeRegion(p, sel, dist); tidyPoly(p);
  }));
}
// Alt+scroll on components: taper (scale) their corners about their centre by f; a cylinder side changes the radius
export function taperComps(comps, f) {
  const ids = compParts(comps); if (!ids.length) return emit('toast', 'That part is locked');
  if (comps.every(c => c.k === 'v')) return emit('toast', 'Taper needs a face or an edge');
  commitMerged('taper:' + comps.map(c => c.pid + c.k + c.i).join(), () => ids.forEach(id => {
    const p = partById(id), cs = comps.filter(c => c.pid === id);
    if (CAPPED.includes(p.type)) { // a cap narrows or widens on its own (a cylinder becomes a cone); the side scales both
      if (p.type === 'cyl' && cs.some(c => c.i !== 2)) { p.type = 'cone'; p.d2 = p.d; }
      const lo = cs.some(c => c.i !== 1), hi = cs.some(c => c.i !== 0);
      if (lo) p.d = r3(Math.max(0.1, p.d * f)); if (hi) p.d2 = r3(Math.max(0.1, (p.d2 || 0.1) * f));
      if (p.d2 === p.d) { p.type = 'cyl'; delete p.d2; }
      return;
    }
    toPoly(p); const idx = [...new Set(cs.flatMap(c => compIdx(p, c)))];
    const c = [0, 1, 2].map(j => idx.reduce((s, i) => s + p.v[i][j], 0) / idx.length);
    idx.forEach(i => { p.v[i] = p.v[i].map((x, j) => r3(c[j] + (x - c[j]) * f)); }); tidyPoly(p);
  }));
}
