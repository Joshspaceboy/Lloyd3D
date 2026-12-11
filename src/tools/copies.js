// copies (Modify slot): copies of the selection along a line (click where the last copy goes) or round a circle
// (click the centre: the axis runs up from the surface you click). Count, the angle round, a rise per copy (a
// spiral, like a staircase) and turning the copies to face the centre are in the panel.
import { groupBox, bbox } from '../model.js';
import { st, selIds } from '../state.js';
import { snapPt } from '../grid.js';
import { r3, fmtLen, unitLabel } from '../units.js';
import { setGhost, ghostBox } from '../view.js';
import { copyParts, axisTurn } from '../ops.js';
import { cast } from '../aim.js';
import { emit } from '../events.js';
import { ACCENT } from './shared.js';

const centreOf = b => b.min.map((v, i) => (v + b.max[i]) / 2);
// the copies the aim would make, as transforms for ops.copyParts
function xformsAt(hit, ids) {
  if (!hit) return null;
  const n = hit.n.toArray(), pt = snapPt(hit.point, hit.n).map(r3), C = centreOf(groupBox(ids)), o = st.copies, N = Math.max(2, Math.round(o.n)), out = [];
  if (o.mode === 'line') {
    let d = pt.map((v, i) => v - C[i]); const along = d[0] * n[0] + d[1] * n[1] + d[2] * n[2]; d = d.map((v, i) => v - n[i] * along); // stays at the same height
    if (Math.hypot(...d) < 1e-6) return null;
    for (let k = 1; k < N; k++) out.push({ d: d.map(v => r3(v * k / (N - 1))) });
  } else {
    const full = o.deg >= 360, step = o.deg * Math.PI / 180 / (full ? N : N - 1);
    for (let k = 1; k < N; k++) {
      const M = axisTurn(n, step * k), rise = n.map(v => r3(v * o.rise * k));
      if (o.turn) out.push({ M, pivot: pt, d: rise });
      else { const rel = C.map((v, i) => v - pt[i]), m = [0, 1, 2].map(i => M[i * 3] * rel[0] + M[i * 3 + 1] * rel[1] + M[i * 3 + 2] * rel[2]); out.push({ d: m.map((v, i) => r3(v + pt[i] - C[i] + rise[i])) }); }
    }
  }
  return out;
}
// where a transform puts the selection's box (its corners moved, then boxed again)
function movedBox(b, x) {
  const cs = []; for (const a of [0, 1]) for (const bb of [0, 1]) for (const c of [0, 1]) cs.push([a ? b.max[0] : b.min[0], bb ? b.max[1] : b.min[1], c ? b.max[2] : b.min[2]]);
  const ps = cs.map(w => { let v = w; if (x.M) { const r = v.map((q, i) => q - x.pivot[i]); v = [0, 1, 2].map(i => x.M[i * 3] * r[0] + x.M[i * 3 + 1] * r[1] + x.M[i * 3 + 2] * r[2] + x.pivot[i]); } return x.d ? v.map((q, i) => q + x.d[i]) : v; });
  return { min: [0, 1, 2].map(i => Math.min(...ps.map(p => p[i]))), max: [0, 1, 2].map(i => Math.max(...ps.map(p => p[i]))) };
}
export default {
  id: 'copies', name: 'Copies',
  get sub() { return `${st.copies.n} · ${st.copies.mode === 'line' ? 'line' : st.copies.rise ? 'spiral' : 'circle'}`; },
  hint: 'Select parts first (Select tool), then: Line mode, click where the last copy goes and the copies are spaced evenly up to it; Circle mode, click the centre and the copies go round it (the axis runs up from the surface you click). Count, angle, rise per copy (a spiral) and turning the copies are in the panel. The copies are ordinary parts.',
  icon: '<rect x="3" y="14" width="5" height="5" rx="1"/><rect x="10" y="9" width="5" height="5" rx="1" opacity=".7"/><rect x="16" y="4" width="5" height="5" rx="1" opacity=".45"/>',
  castOpts: () => ({ holes: false, exclude: new Set(selIds()) }),
  aim(hit) {
    const ids = selIds(); if (!ids.length) { setGhost(null); return ['Select the parts to copy first (Select tool)']; }
    const xs = xformsAt(hit, ids), b = groupBox(ids);
    setGhost(xs ? 'cp' + JSON.stringify(xs) : null, xs ? g => xs.forEach(x => ghostBox(g, movedBox(b, x), ACCENT)) : null);
    if (!xs) return [st.copies.mode === 'line' ? 'Click where the last copy goes' : 'Click the centre of the circle'];
    return [`Click for ${xs.length} cop${xs.length === 1 ? 'y' : 'ies'} ${st.copies.mode === 'line' ? 'along the line' : st.copies.rise ? `round a spiral, rising ${fmtLen(st.copies.rise)} ${unitLabel()} each` : 'round the circle'}`];
  },
  primary() {
    const ids = selIds(); if (!ids.length) return emit('toast', 'Select the parts to copy first (Select tool)');
    const xs = xformsAt(cast(this.castOpts()), ids); if (xs) copyParts(ids, xs);
  },
  secondary() {},
  scroll(dir) { st.copies.n = Math.max(2, Math.min(200, st.copies.n + dir)); emit('ui'); }
};
