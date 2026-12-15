// shared helpers for tools.
// Tool interface (every file in tools/ exports one object like this):
//   id, name, hint, icon (SVG inner markup)
//   castOpts()        -> options for cast(): which things the aim ray may hit
//   aim(hit, target)  -> list of tooltip lines; sets st.aim and the ghost for the pending action
//   primary()         -> left click
//   secondary()       -> right click
//   scroll(dir)       -> optional: Alt+scroll, dir = +1 grow or -1 shrink
//   gizmo             -> optional: true shows the move arrows and rotate plates on the selection
//   down(e)           -> optional: left press; returns a gesture object, and then input.js calls
//   drag(g, dist)        as the mouse moves (dist = pixels moved so far) and
//   up(g, moved, e)      on release, instead of primary()
//   finish()          -> optional: Enter; finish what the tool has in progress (a drawn line or surface) and return
//                        true, or return false to let Enter drop a carried part or clear the selection
//   cancel(), back(), extrude(shift), path() -> optional: Esc, Backspace, E (Shift+E) and P; return true when the tool used the key
//   leave() -> optional: the tool is being switched away from; finish or drop what it has in progress (nothing is left half-drawn)
import { st, prefs } from '../state.js';
import { curGrid, placeCenter, surfaceAt } from '../grid.js';
import { doc, partById, ext, bbox, compPts, images } from '../model.js';
import { r3, fmtLen, unitLabel, toPrinter, printerTurn } from '../units.js';
import { TEXTURES, textureOf } from '../texture.js';
import { setGhost, ghostBox, ghostSolid, highlightGizmo } from '../view.js';
import { moveHeld, addPart, delPart, lineSpec } from '../ops.js';
import { linePreview } from '../geom.js';
import { castGizmo, cast } from '../aim.js';
import { slotAt } from '../view.js';
import { emit } from '../events.js';

import { typeName } from '../model.js';
export const partName = p => (p.kind === 'hole' ? 'Hole' : typeName(p)) + ' ' + p.id + (p.locked ? ' (locked)' : '');
export const HOLE_RED = 0xff5a4e;
// resize factor that changes the largest dimension L by one grid step (keeps proportions)
export function scaleFactor(L, dir) { const step = st.snap ? curGrid() : 1; return Math.max(step, L + dir * step) / L; }
export const ACCENT = 0xff7a1a;
export const JOIN_BLUE = 0x4fb4ff; // the ends a new line can join (Line tool)

// the Shape tool's and Drill's tilt as a world rotation matrix, or null when it is 0, 0, 0
export const tiltMat = () => st.tilt.some(v => v) ? printerTurn(st.tilt) : null;
export const tiltTip = () => st.tilt.some(v => v) ? `tilted ${st.tilt.map((v, i) => v ? 'XYZ'[i] + ' ' + v + '°' : '').filter(Boolean).join(' ')}` : '';
// paint tools' right click: make the slot under the aim (painted or not) the active one
export function pickSlot() {
  const h = cast({ holes: false }), s = h && h.pid ? slotAt(h.pid, h.fi, h.point.toArray()) : null; if (s == null) return;
  st.active = s; emit('ui'); emit('toast', `Picked slot ${s + 1}`);
}
// for tools with the gizmo: the tooltip while dragging an arrow, or when hovering an arrow or plate (else null)
export function gizmoTip() {
  if (st.drag) { const P = toPrinter(st.drag.delta); setGhost('', null); return [`Moving ΔX ${fmtLen(P[0])} ΔY ${fmtLen(P[1])} ΔZ ${fmtLen(P[2])} ${unitLabel()}`]; }
  const g = !st.held && (st.selSet.size || st.comps.length) ? castGizmo() : null; highlightGizmo(g && g.key);
  if (!g) return null; setGhost('', null);
  return [g.kind === 'rot' ? `Click to turn 90° about ${g.key.slice(1).toUpperCase()}` : `Drag to move along ${g.key.toUpperCase()}`];
}
// carrying a part (st.held): it follows the aim; returns the tooltip
export function carryAim(hit, drop) {
  const hp = partById(st.held.id);
  if (hit && hp) moveHeld(placeCenter(hit, ext(hp), hp.kind === 'hole' && !hit.floor), hit.pid);
  setGhost('held' + st.held.id + (hp ? hp.p.join() : ''), hp ? g => ghostBox(g, bbox(hp), 0xffffff) : null);
  return [drop, 'R rotates · right click cancels'];
}

// in-plane axes for a plane with normal n (unit arrays): u runs along X on a floor or ceiling, level on a wall
export function planeAxes(n) {
  let u = Math.abs(n[1]) > 0.9 ? [1, 0, 0].map((x, i) => x - n[i] * n[0]) : [n[2], 0, -n[0]]; // floor: X; wall: level (up × n)
  const L = Math.hypot(...u); u = u.map(x => x / L);
  return { u, v: [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]] };
}
// a picked face as a Sketch outline ready for its path (st.sketchDraft): the Select tool's P; false when it isn't a
// flat face with corners
export function faceSketch(p, comp) {
  const c = compPts(p, comp); if (!c || !c.n || c.pts.length < 3) return false;
  const n0 = c.n, Ln = Math.hypot(...n0), n = n0.map(x => x / Ln), o = c.pts.reduce((a, w) => a.map((x, i) => x + w[i] / c.pts.length), [0, 0, 0]);
  const { u, v } = planeAxes(n), rel = w => { const d = w.map((x, i) => x - o[i]); return [d[0] * u[0] + d[1] * u[1] + d[2] * u[2], d[0] * v[0] + d[1] * v[1] + d[2] * v[2]].map(x => Math.round(x * 1e4) / 1e4); };
  st.sketchDraft = { stage: 'path', o, n, u, v, pts: c.pts.map(rel), path: [], fromFace: true, kind: p.kind, color: p.color, on: p.kind === 'hole' ? p.parent : null };
  return true;
}

/* Mold and Chisel (slot 5): drag a pen over a part; Mold adds material along the stroke, Chisel cuts it away. Each
   stroke becomes one part: a line (type line, model.js) with the pen's shape as its profile, a solid for Mold and a
   hole for Chisel, so it is one undo step and can be moved, recoloured or deleted like any part. A click without a
   drag leaves a single dab. st.pen: type ball / cube / disc / blade, size (mm), depth (how far the pen sinks in). */
const PENS = { ball: { prof: 'round', ends: 'round' }, cube: { prof: 'square', ends: 'flat' }, disc: { prof: 'flat', ends: 'flat', ft: s => Math.max(0.4, s / 3) }, blade: { prof: 'flat', ends: 'flat', ft: s => Math.max(0.4, s / 10) } };
// the line a pen draws through world points pts (centre line)
function penLine(pts) {
  const P = PENS[st.pen.type] || PENS.ball, s = st.pen.size, q = { pts, curve: pts.length > 2 ? 'catmull' : 'straight', th: s, prof: P.prof, ends: P.ends };
  if (P.ft) q.ft = P.ft(s); return q;
}
// how far the pen's centre sits off the surface: half its height, less how deep it sinks
const penLift = () => { const P = PENS[st.pen.type] || PENS.ball, half = P.ft ? P.ft(st.pen.size) / 2 : st.pen.size / 2; return half - Math.min(st.pen.depth, 2 * half); };
// where the pen's centre goes for a hit: on the surface (following curves and slants), lifted along its normal
function penPoint(hit) {
  if (!hit) return null;
  const part = hit.pid ? partById(hit.pid) : null, sf = st.follow ? surfaceAt(hit, part) : null;
  const w = sf ? sf.pt : hit.point.toArray(), n = sf ? sf.n : (hit.nn || hit.n).toArray(), lift = penLift();
  return w.map((v, i) => +(v + n[i] * lift).toFixed(3));
}
// fewer points along a stroke, keeping its shape to within tol (Ramer-Douglas-Peucker)
function simplify(P, tol) {
  if (P.length < 3) return P;
  const keep = new Uint8Array(P.length); keep[0] = keep[P.length - 1] = 1;
  const stack = [[0, P.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(), A = P[a], B = P[b], ab = B.map((v, i) => v - A[i]), L2 = ab.reduce((s, v) => s + v * v, 0) || 1e-12; let best = -1, bd = tol;
    for (let k = a + 1; k < b; k++) { const ap = P[k].map((v, i) => v - A[i]), t = Math.max(0, Math.min(1, ap.reduce((s, v, i) => s + v * ab[i], 0) / L2)), d = Math.hypot(...ap.map((v, i) => v - ab[i] * t)); if (d > bd) { bd = d; best = k; } }
    if (best > 0) { keep[best] = 1; stack.push([a, best], [best, b]); }
  }
  return P.filter((_, i) => keep[i]);
}
export function strokeTool(kind) {
  const carve = kind === 'chisel', colour = () => carve ? HOLE_RED : doc.palette[st.active];
  const show = pts => setGhost('stroke' + pts.length + JSON.stringify(pts[pts.length - 1]) + colour() + JSON.stringify(st.pen), g => ghostSolid(g, linePreview(penLine(pts)), colour()));
  return {
    id: kind, name: carve ? 'Chisel' : 'Mold',
    get sub() { return `${st.pen.type} ${fmtLen(st.pen.size)} ${unitLabel()}`; },
    hint: carve ? 'Drag the pen over a part to cut a groove along the stroke; a click cuts one dab. Pick the pen (ball, cube, disc or blade), its size (Alt+scroll) and how deep it sinks in the panel. Each stroke is a hole of its own: one undo step, and you can move or delete it like any part.'
      : 'Drag the pen over a part to add material along the stroke; a click adds one dab. Pick the pen (ball, cube, disc or blade), its size (Alt+scroll) and how deep it sinks in the panel. Each stroke is a part of its own: one undo step, and you can move, recolour or delete it like any part.',
    icon: carve ? '<path d="M14 3l7 7-9 9H5v-7z"/><path d="M3 21l4-4" />' : '<path d="M4 18c3-1 4-6 8-6s5 5 8 4"/><circle cx="12" cy="12" r="3"/>',
    castOpts: () => ({ holes: false }),
    aim(hit) {
      const p = penPoint(hit); setGhost(p ? 'pen' + JSON.stringify(p) + colour() + JSON.stringify(st.pen) : null, p ? g => ghostSolid(g, linePreview(penLine([p])), colour(), 0.2) : null);
      return p ? [`Drag to ${carve ? 'cut' : 'add'} along a stroke, or click for a dab`, `${st.pen.type} pen, ${fmtLen(st.pen.size)} ${unitLabel()}, ${fmtLen(st.pen.depth)} ${unitLabel()} deep · Alt+scroll resizes`] : [];
    },
    down() { const hit = cast({ holes: false }), p = penPoint(hit); return { pts: p ? [p] : [], on: hit && hit.pid ? hit.pid : null }; },
    drag(g) {
      const p = penPoint(cast({ holes: false })); if (!p) return;
      const last = g.pts[g.pts.length - 1], gap = Math.max(0.3, st.pen.size / 4);
      if (!last) { g.pts.push(p); return; }
      if (Math.hypot(...p.map((v, i) => v - last[i])) >= gap) { g.pts.push(p); show(g.pts); }
    },
    up(g) {
      if (!g.pts.length) return;
      const pts = simplify(g.pts, Math.max(0.05, st.pen.size / 12)), spec = { ...penLine(pts), kind: carve ? 'hole' : 'solid', color: st.active, parent: carve ? g.on : null, ...(carve && g.on != null ? { only: true } : {}) }; // a carve cuts only the part it is carved into
      addPart(lineSpec(spec)); setGhost(null);
    },
    primary() { const g = this.down(); this.up(g); }, // a tap (touch, or no press tracking): one dab
    secondary() { const h = cast({ holes: true }); if (h && h.pid) delPart(h.pid); },
    scroll(dir) { st.pen.size = +Math.max(0.4, st.pen.size * scaleFactor(st.pen.size, dir)).toFixed(3); emit('ui'); }
  };
}

/* E means the same everywhere: lift the point being placed off the surface it lands on, one grid step a press (Shift+E
   lowers it, never below the surface). One lift (st.lift) for every tool that places points (Line, Modeling, Sketch),
   kept until changed; the Select tool's E lifts picked points (input.js). */
export const liftStep = () => st.snap ? curGrid() : 1;
export function changeLift(lower) {
  st.lift = r3(Math.max(0, (st.lift || 0) + (lower ? -liftStep() : liftStep())));
  emit('toast', st.lift ? `Points go ${fmtLen(st.lift)} ${unitLabel()} off the surface` : 'Points go on the surface'); emit('ui'); return true;
}
// a point w on a surface with normal n, lifted
export const lifted = (w, n) => st.lift ? w.map((v, k) => r3(v + n[k] * st.lift)) : w;
// for a tool's label and hints
export const liftTag = () => st.lift ? ` · ${fmtLen(st.lift)} ${unitLabel()} up` : '';
export const liftHint = () => st.lift ? ` · lifted ${fmtLen(st.lift)} ${unitLabel()} (E higher, Shift+E lower)` : ' · E lifts the point';
// the ghost's stem from the surface point to the lifted point above it
export function ghostStem(g, on, w) { if (st.lift && on && w) ghostSolid(g, linePreview({ pts: [on, w], curve: 'straight', th: 0.25, prof: 'round' }), ACCENT); }

/* texture painting (texture.js): the settings of the chosen texture, and a layer for the paint tools to put down */
export function texSettings(type = st.texture.type) {
  const T = textureOf(type) || TEXTURES[0];
  if (!st.texture.by[type]) st.texture.by[type] = { size: T.size, depth: T.depth, dir: T.dir, ...(T.flow ? { flow: 'down' } : {}), ...T.opts };
  return st.texture.by[type];
}
// a layer from the current settings; `at` = a Face layer's point; `from` = where the click landed (own frame), the flow's
// start when it runs out from a point
export function texLayer(t, at, from) {
  const x = st.texture, L = { t, ...(at ? { at: at.map(r3) } : {}), type: x.type, ...texSettings(), seed: x.seed, detail: x.detail };
  if (L.flow === 'point') { const q = from || at; if (q) L.fat = q.map(r3); else L.flow = 'down'; }
  if (L.type === 'fur') { L.lw = prefs.line; L.lh = prefs.layer; } // fur strands are sized for the printer they were made for
  if (x.cols && x.cols.s.length > 1) L.cols = { s: x.cols.s.slice(), at: x.cols.at.slice() }; // colours by height
  ['edges', 'holes', 'down'].forEach(k => { if (!x[k]) L[k] = false; });
  return L;
}
export const texName = type => (textureOf(type) || { name: 'Smooth' }).name;
// a picture texture needs its picture: false (and says so) when none is chosen
export function texReady() {
  if (st.texture.type !== 'picture' || images.has(texSettings('picture').img)) return true;
  emit('toast', 'Pick a picture for the texture first (or Add picture in the texture panel)'); return false;
}
/* presets: a preset's texture and settings become the current ones (cols too when the preset has them) */
export function usePreset(q) {
  const { name, type, cols, ...s } = JSON.parse(JSON.stringify(q)), T = textureOf(type); if (!T) return false;
  st.texture.type = type; st.texture.by[type] = { size: T.size, depth: T.depth, dir: T.dir, ...(T.flow ? { flow: 'down' } : {}), ...T.opts, ...s };
  if (cols !== undefined) st.texture.cols = cols && cols.s && cols.s.length > 1 ? cols : null;
  return true;
}
// the current texture and settings as a preset named `name`
export const presetOf = name => ({ name, type: st.texture.type, ...JSON.parse(JSON.stringify(texSettings())), ...(st.texture.cols ? { cols: JSON.parse(JSON.stringify(st.texture.cols)) } : {}) });
