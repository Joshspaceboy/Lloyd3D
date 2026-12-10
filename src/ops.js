// ops: the only code that changes the model. Every change is one commit (one undo step),
// except moving a held part, which is recorded as a single step when it is dropped.
import { doc, replaceDoc, normalizeDoc, snapshot, partById, kids, ext, bbox, groupBox, sample, AX } from './model.js';
import { st, selectOnly } from './state.js';
import { curGrid } from './grid.js';
import { r3 } from './units.js';
import { emit } from './events.js';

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
const SHAPE_FIELDS = ['type', 's', 'd', 'h', 'axis', 'sides', 'kind', 'color', 'hidden', 'locked'];
const mirrorP = (p, f, c) => [f[0] < 0 ? r3(2 * c[0] - p[0]) : p[0], p[1], f[1] < 0 ? r3(2 * c[1] - p[2]) : p[2]];
function copyShape(t, s, f, c) {
  for (const k of SHAPE_FIELDS) { if (s[k] === undefined) delete t[k]; else t[k] = JSON.parse(JSON.stringify(s[k])); }
  t.p = mirrorP(s.p, f, c);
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
export function addPart(spec) {
  commit(() => {
    const p = JSON.parse(JSON.stringify(spec)); p.id = doc.nextId++; doc.parts.push(p); selectOnly(p.id);
    const c = st.sym.c.slice(), copies = activeFlips().map(f => ({ f, q: mirrorP(p.p, f, c) })).filter(({ q }) => q.some((v, i) => v !== p.p[i]));
    if (!copies.length) return;
    p.sym = p.id; p.mir = [1, 1]; p.symc = c;
    copies.forEach(({ f }) => {
      const q = { id: doc.nextId++, parent: p.parent != null ? twinOf(p.parent, f, c) : null, sym: p.id, mir: f, symc: c };
      copyShape(q, p, f, c); doc.parts.push(q);
    });
  });
}
// where the twins of a part about to be placed would go (for the ghost preview); excludes copies on the plane
export function mirroredSpecs(spec) {
  const c = st.sym.c; return activeFlips().map(f => mirrorP(spec.p, f, c)).filter(q => q.some((v, i) => v !== spec.p[i])).map(q => ({ ...spec, p: q }));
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
  if (p.type === 'box') { const s = p.s.slice(); [s[u], s[v]] = [s[v], s[u]]; p.s = s; }
  else { const ai = AX.indexOf(p.axis); if (ai === u) p.axis = AX[v]; else if (ai === v) p.axis = AX[u]; }
}
// R key: quarter turn about the vertical axis
function rotatePart(p, about) { rotate90(p, 1, about, -1); }
function rotateWithKids(p) { rotatePart(p); kids(p.id).forEach(k => rotatePart(k, p.p)); }
export function rotateSelected() { const p = partById(st.sel); if (p) commit(() => rotateWithKids(p)); }
// rotate plates: quarter turn of the selection (and its holes) about world axis a, around the selection's centre
export function rotateParts(ids, a) {
  const m = moveSet(ids); if (!m.length) return emit('toast', 'That part is locked');
  const bb = groupBox(m), c = bb.min.map((v, i) => (v + bb.max[i]) / 2);
  commit(() => m.forEach(id => rotate90(partById(id), a, c, 1)));
}
export function rotateHeld() { const p = partById(st.held.id); rotateWithKids(p); syncFrom([p.id, ...kids(p.id).map(k => k.id)]); changed(); }

export function pushPull(aim, dir) {
  const p = partById(aim.pid); if (!p) return; if (p.locked) return emit('toast', 'That part is locked');
  const step = st.snap ? curGrid() : 1, { k, sg } = aim;
  commit(() => {
    if (p.type === 'box' || p.axis === AX[k]) {
      const cur = p.type === 'box' ? p.s[k] : p.h, nv = r3(cur + dir * step); if (nv < 0.1) return;
      if (p.type === 'box') p.s[k] = nv; else p.h = nv; p.p[k] = r3(p.p[k] + sg * dir * step / 2);
    } else { const nd = r3(p.d + dir * 2 * step); if (nd >= 0.1) p.d = nd; }
  });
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
// box: { w, d, h } printer size; cylinder: { dia, h, axis }. Keeps the minimum corner in place.
export function resizePart(id, v) {
  const p = partById(id); if (!p) return; const bb = bbox(p);
  if (p.type === 'box') commit(() => { p.s = [v.w, v.h, v.d]; p.p = [r3(bb.min[0] + v.w / 2), r3(bb.min[1] + v.h / 2), r3(bb.max[2] - v.d / 2)]; });
  else commit(() => { p.d = v.dia; p.h = v.h; p.axis = v.axis; if (p.type === 'prism' && v.sides >= 3) p.sides = Math.round(v.sides); const e = ext(p); p.p = [r3(bb.min[0] + e[0] / 2), r3(bb.min[1] + e[1] / 2), r3(bb.max[2] - e[2] / 2)]; });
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
export function setBed(w, d, h) { if ([w, d, h].every(v => v > 0)) commit(() => { doc.bed = [w, d, h]; }); }
// open a project file's document (one undo step back to what was there)
export function openDoc(d) {
  const n = normalizeDoc(d); selectOnly(null);
  commit(() => { doc.parts = n.parts; doc.nextId = n.nextId; doc.palette = n.palette; doc.bed = n.bed; }); emit('loaded');
}
export function loadSample() { commit(() => { const s = sample(); doc.parts = s.parts; doc.nextId = s.nextId; }); }
export function clearAll() { commit(() => { doc.parts = []; }); }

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

// resizing: scale parts (and their holes) by f about a pivot; sizes never go below 0.1 mm
function scalePart(p, f, pivot) {
  p.p = p.p.map((v, i) => r3(pivot[i] + (v - pivot[i]) * f));
  if (p.type === 'box') p.s = p.s.map(v => r3(Math.max(0.1, v * f)));
  else { p.d = r3(Math.max(0.1, p.d * f)); p.h = r3(Math.max(0.1, p.h * f)); }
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
