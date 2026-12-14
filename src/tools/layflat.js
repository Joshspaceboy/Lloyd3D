// lay flat (Modify slot): aim at a face of a part and click: the part turns about its centre (with its holes) so that
// face rests on the bed. The ghost shows where it will lie.
import { lowestY, matFromTo, matMul, matVec, rotMat, rotOf } from '../model.js';
import { geoOf } from '../geom.js';
import { setGhost, ghostSolid } from '../view.js';
import { layFlat } from '../ops.js';
import { emit } from '../events.js';
import { st } from '../state.js';
import { ACCENT, partName } from './shared.js';

// the part as it would lie: turned so the face with outward normal n looks straight down, then dropped onto the bed
function laid(p, n) {
  const D = matFromTo(n, [0, -1, 0]), q = JSON.parse(JSON.stringify(p));
  if (q.type === 'poly') q.v = q.v.map(w => matVec(D, w)); else { const r = rotOf(matMul(D, q.rot ? rotMat(q.rot) : [1, 0, 0, 0, 1, 0, 0, 0, 1])); if (r.every(v => Math.abs(v) < 1e-6)) delete q.rot; else q.rot = r; }
  q.p[1] -= lowestY(q); return q;
}
export default {
  id: 'layflat', name: 'Lay flat',
  hint: 'Aim at a face of a part and click: the part turns so that face rests on the bed (its holes turn with it). Handy before printing: the biggest flat face down needs no supports.',
  icon: '<path d="M3 20h18"/><path d="M6 16l6-10 6 10z"/><path d="M12 6v-3M10 4l2-2 2 2" opacity=".7"/>',
  castOpts: () => ({ holes: false }),
  aim(hit, target) {
    if (!target || !hit || hit.floor || target.kind !== 'solid') { setGhost('', null); st.aim = null; return hit ? ['Aim at a face of a part'] : []; }
    if (target.locked) { setGhost('', null); st.aim = null; return [partName(target)]; }
    const n = hit.n.toArray().map(v => Math.round(v * 1e4) / 1e4);
    if (n[1] < -0.9999) { setGhost('', null); st.aim = null; return ['This face already rests downward']; }
    const q = laid(target, n); st.aim = { id: target.id, n };
    setGhost('lay' + JSON.stringify([target, n]), g => ghostSolid(g, geoOf(q), ACCENT, 0.35));
    return ['Click to lay this face on the bed'];
  },
  primary() { if (st.aim && st.aim.n) layFlat(st.aim.id, st.aim.n); else emit('toast', 'Aim at a face of a part'); },
  secondary() {}
};
