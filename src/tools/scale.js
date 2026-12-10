// scale tool: handles on the selection's box. A coloured face handle stretches along that axis, a white corner
// handle scales evenly; the opposite face or corner stays put and sizes snap to the grid. Click selects parts.
// Will head the Modify slot (7) once the other Modify actions arrive.
import * as THREE from 'three';
import { partById, bbox, groupBox, boxFrame } from '../model.js';
import { st, selectOnly, toggleSelect, selIds } from '../state.js';
import { sn, curGrid } from '../grid.js';
import { fmtLen, unitLabel } from '../units.js';
import { setGhost, ghostBox, highlightHandle, handlePoint } from '../view.js';
import { beginScale, scaleTo, endScale, cantStretch, stretchRefusal, scaleParts } from '../ops.js';
import { cast, castHandle, aimAlong } from '../aim.js';
import { emit } from '../events.js';
import { partName, ACCENT, scaleFactor } from './shared.js';

// a box axis's name as the user sees it: world x, y, z are printer X, Z, Y; a turned part's own sides say so
// click: select the aimed part (ctrl adds or removes it), or clear the selection on empty space
function pickAt(ctrl) {
  const hit = cast({ holes: true }), p = hit && hit.pid ? partById(hit.pid) : null;
  if (ctrl) { if (p) toggleSelect(p.id); } else selectOnly(p ? p.id : null);
  emit('ui');
}
const axisLabel = (k, F) => (F.R[0] === 1 && F.R[4] === 1 && F.R[8] === 1 ? '' : 'its own ') + ['X', 'Z', 'Y'][k];

export default {
  id: 'scale', name: 'Scale', handles: true,
  hint: 'Click a part to select it (Ctrl+click adds more). Drag a coloured handle to stretch along that axis, or a white corner to scale evenly; the opposite side stays where it is and sizes snap to the grid. Holes attached to the parts keep their size unless you tick Resize attached holes too. Alt+scroll also resizes evenly.',
  icon: '<path d="M4 20V11h9v9z"/><path d="M13 11l7-7M14 4h6v6"/>',
  castOpts: () => ({ holes: true }),
  aim(hit, target) {
    if (st.scaling) { setGhost('', null); return [st.scaling.label]; }
    const h = st.selSet.size ? castHandle() : null; highlightHandle(h && h.key);
    if (h) { setGhost('', null); const F = boxFrame(selIds()); return [h.corner ? 'Drag to scale evenly' : `Drag to stretch along ${axisLabel(h.k, F)}`]; }
    if (target) { setGhost('scl' + target.id + JSON.stringify(target.p), g => ghostBox(g, bbox(target), ACCENT)); return [partName(target), 'click to select']; }
    setGhost('', null); return [];
  },
  down(e) {
    const h = st.selSet.size ? castHandle() : null;
    if (!h) return { ctrl: e.ctrlKey || e.metaKey };
    const ids = selIds(), F = boxFrame(ids); if (!F) return {};
    const at = handlePoint(F, h), c = F.c, pivot = at.map((v, i) => 2 * c[i] - v); // the opposite face centre or corner
    if (!h.corner) { const bad = cantStretch(ids, h.k, F.R); if (bad) { emit('toast', stretchRefusal(bad)); return {}; } }
    const span = at.map((v, i) => v - pivot[i]), len0 = Math.hypot(...span); if (len0 < 1e-6) return {};
    if (!beginScale(ids)) { emit('toast', 'That part is locked'); return {}; }
    const origin = new THREE.Vector3(...at), dir = new THREE.Vector3(...span).normalize(), t0 = aimAlong(origin, dir);
    // corners snap the box's longest side to the grid, faces snap the side being stretched
    const big = 2 * Math.max(...F.e);
    return { h, F, origin, dir, pivot, len0, t0: t0 === null ? 0 : t0, big };
  },
  drag(g) {
    if (!g.h || !st.scaling) return;
    const t = aimAlong(g.origin, g.dir); if (t === null) return;
    const L = g.len0 + (t - g.t0), min = st.snap ? curGrid() : 0.1;
    let f, label;
    if (g.h.corner) { const nb = Math.max(min, sn(g.big * L / g.len0)); f = nb / g.big; label = `Scale ×${f.toFixed(2)}, longest side ${fmtLen(nb)} ${unitLabel()}`; }
    else { const nl = Math.max(min, sn(L)); f = nl / g.len0; label = `${axisLabel(g.h.k, g.F)} ${fmtLen(nl)} ${unitLabel()} (×${f.toFixed(2)})`; }
    st.scaling.label = label; scaleTo(f, g.h.corner ? null : g.h.k, g.pivot, g.F.R);
  },
  up(g) {
    if (g.h) { if (st.scaling) endScale(); return; }
    if (g.ctrl !== undefined) pickAt(g.ctrl);
  },
  primary(e) { pickAt(e.ctrlKey || e.metaKey); }, // touch: a tap selects
  secondary() { selectOnly(null); emit('ui'); },
  // Alt+scroll: resize the selection evenly about its bottom centre, as in Move
  scroll(dir) {
    const ids = selIds(); if (!ids.length) return emit('toast', 'Select parts first, then Alt+scroll to resize');
    const bb = groupBox(ids); scaleParts(ids, scaleFactor(Math.max(...bb.max.map((v, i) => v - bb.min[i])), dir));
  }
};
