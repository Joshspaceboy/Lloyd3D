// measure tool: Distance (two snapped points), Angle (three points: the angle at the middle one) or Size (the
// bounding size of the part you aim at, or of the selection when you aim at a selected part), in printer order.
import * as THREE from 'three';
import { st, selIds } from '../state.js';
import { snapPt } from '../grid.js';
import { fmtLen, fmtLenU, toPrinter, sizePrinter, unitLabel } from '../units.js';
import { setGhost, setMeasLine, measLine } from '../view.js';
import { cast } from '../aim.js';
import { partById, bbox, groupBox } from '../model.js';

const V3 = THREE.Vector3;
const sizeMat = new THREE.LineBasicMaterial({ color: 0x7fe3ff, depthTest: false, transparent: true, opacity: 0.9 });
// the angle at b between b→a and b→c, in degrees
export const angleAt = (a, b, c) => { const u = a.clone().sub(b), v = c.clone().sub(b); return u.lengthSq() && v.lengthSq() ? u.angleTo(v) * 180 / Math.PI : 0; };

export default {
  id: 'measure', name: 'Measure',
  get hint() { return st.measMode === 'size' ? 'Aim at a part to see its bounding size (a selected part shows the whole selection\'s). Size is in printer order: X × Y × Z.' : st.measMode === 'angle' ? 'Left click three points: the angle is at the middle one. Right click clears. Points snap to the grid and to parts.' : 'Left click two points. Right click clears. Points snap to the grid and to parts.'; },
  icon: '<path d="M3 16 16 3l5 5L8 21z M7 12l2 2 M10 9l2 2 M13 6l2 2"/>',
  castOpts: () => ({ holes: false }),
  aim(hit, target) {
    if (st.measMode === 'size') return sizeOf(hit, target);
    setGhost('', null);
    const need = st.measMode === 'angle' ? 3 : 2, pts = st.measure.slice(0, need); if (hit && pts.length < need) pts.push(snapPt(hit.point, hit.n));
    const P = pts.map(w => new V3(...w));
    if (need === 3 && P.length === 3) {
      setMeasLine(P[0], P[1], P[2]); const a = angleAt(P[0], P[1], P[2]);
      return [`${a.toFixed(1)}°`, `arms ${fmtLenU(P[0].distanceTo(P[1]))} and ${fmtLenU(P[2].distanceTo(P[1]))}`];
    }
    if (P.length >= 2) {
      const d = toPrinter(P[1].clone().sub(P[0]).toArray()); setMeasLine(P[0], P[1]);
      if (need === 3) return [fmtLenU(P[0].distanceTo(P[1])), 'Click the third point'];
      return [fmtLenU(P[0].distanceTo(P[1])), `ΔX ${fmtLen(d[0])} ΔY ${fmtLen(d[1])} ΔZ ${fmtLen(d[2])}`];
    }
    measLine.visible = false;
    return hit ? [pts.length ? 'Click the next point' : need === 3 ? 'Click the first point (an arm\'s end)' : 'Click the first point'] : [];
  },
  primary() {
    if (st.measMode === 'size') return;
    const need = st.measMode === 'angle' ? 3 : 2, h = cast(); if (!h) return;
    if (st.measure.length >= need) st.measure = []; st.measure.push(snapPt(h.point, h.n));
  },
  secondary() { st.measure = []; }
};
// the bounding size of the part aimed at (or of the selection, when it is one of them), drawn as a box
function sizeOf(hit, target) {
  measLine.visible = false;
  if (!target) { setGhost('', null); return hit ? ['Aim at a part'] : []; }
  const ids = st.selSet.has(target.id) && st.selSet.size > 1 ? selIds().filter(id => partById(id)) : [target.id];
  const b = ids.length > 1 ? groupBox(ids) : bbox(target), e = b.max.map((v, i) => v - b.min[i]), s = sizePrinter(e);
  setGhost('size' + JSON.stringify(b), g => {
    const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(...e)), sizeMat);
    box.position.set(...b.min.map((v, i) => (v + b.max[i]) / 2)); box.renderOrder = 11; g.add(box);
  });
  return [`${fmtLen(s[0])} × ${fmtLen(s[1])} × ${fmtLen(s[2])} ${unitLabel()}`, ids.length > 1 ? `${ids.length} selected parts` : 'X × Y × Z'];
}
