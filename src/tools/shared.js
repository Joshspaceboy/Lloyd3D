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
//   cancel(), back(), extrude(), path() -> optional: Esc, Backspace, E and P; return true when the tool used the key
import { st } from '../state.js';
import { curGrid, placeCenter } from '../grid.js';
import { partById, ext, bbox, compPts } from '../model.js';
import { fmtLen, unitLabel, toPrinter, printerTurn } from '../units.js';
import { setGhost, ghostBox, highlightGizmo } from '../view.js';
import { moveHeld } from '../ops.js';
import { castGizmo, cast } from '../aim.js';
import { slotAt } from '../view.js';
import { emit } from '../events.js';

import { typeName } from '../model.js';
export const partName = p => (p.kind === 'hole' ? 'Hole' : typeName(p)) + ' ' + p.id + (p.locked ? ' (locked)' : '');
export const HOLE_RED = 0xff5a4e;
// resize factor that changes the largest dimension L by one grid step (keeps proportions)
export function scaleFactor(L, dir) { const step = st.snap ? curGrid() : 1; return Math.max(step, L + dir * step) / L; }
export const ACCENT = 0xff7a1a;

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
