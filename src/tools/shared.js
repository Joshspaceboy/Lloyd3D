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
import { st } from '../state.js';
import { curGrid, placeCenter } from '../grid.js';
import { partById, ext, bbox } from '../model.js';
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
