// measure tool: distance between two snapped points.
import * as THREE from 'three';
import { st } from '../state.js';
import { snapPt } from '../grid.js';
import { fmtLen, fmtLenU, toPrinter } from '../units.js';
import { setGhost, setMeasLine, measLine } from '../view.js';
import { cast } from '../aim.js';

const V3 = THREE.Vector3;

export default {
  id: 'measure', name: 'Measure',
  hint: 'Left click two points. Right click clears. Points snap to the grid.',
  icon: '<path d="M3 16 16 3l5 5L8 21z M7 12l2 2 M10 9l2 2 M13 6l2 2"/>',
  castOpts: () => ({ holes: false }),
  aim(hit) {
    setGhost('', null);
    const pts = st.measure.slice(); if (hit && pts.length < 2) pts.push(snapPt(hit.point, hit.n));
    if (pts.length === 2) {
      const a = new V3(...pts[0]), b = new V3(...pts[1]), d = toPrinter(b.clone().sub(a).toArray());
      setMeasLine(a, b);
      return [fmtLenU(a.distanceTo(b)), `ΔX ${fmtLen(d[0])} ΔY ${fmtLen(d[1])} ΔZ ${fmtLen(d[2])}`];
    }
    measLine.visible = false;
    return hit ? [pts.length ? 'Click the second point' : 'Click the first point'] : [];
  },
  primary() { const h = cast(); if (!h) return; if (st.measure.length >= 2) st.measure = []; st.measure.push(snapPt(h.point, h.n)); },
  secondary() { st.measure = []; }
};
