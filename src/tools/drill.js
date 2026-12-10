// drill tool: drills a cylindrical hole into the face you aim at, through or to a set depth.
// On a curved side or a slanted face the hole is turned (rot) to go square into the surface.
import { bbox, partById, AX, polyOf, matFromTo, rotOf } from '../model.js';
import { st } from '../state.js';
import { axisIdx, snapPt, surfaceAt } from '../grid.js';
import { r3, fmtLen, fmtLenU } from '../units.js';
import { geoOf } from '../geom.js';
import { setGhost, ghostSolid } from '../view.js';
import { addPart, delPart, mirroredSpecs } from '../ops.js';
import { cast } from '../aim.js';
import { emit } from '../events.js';
import { HOLE_RED, partName } from './shared.js';

export default {
  id: 'drill', name: 'Drill',
  hint: 'Left click drills into the face you aim at. Right click removes a hole.',
  icon: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
  castOpts: () => ({ holes: false }),
  aim(hit, target) {
    if (!(target && target.kind === 'solid')) { setGhost('', null); return hit ? ['Aim at a part to drill'] : []; }
    if (target.locked) { setGhost('', null); return [partName(target)]; }
    const sf = surfaceAt(hit, target);
    if (sf) { // a turned hole, straight into the surface
      const n = sf.n, inward = w => -((w[0] - sf.pt[0]) * n[0] + (w[1] - sf.pt[1]) * n[1] + (w[2] - sf.pt[2]) * n[2]);
      const P = polyOf(target), through = target.type === 'cyl' ? target.d : Math.max(...P.v.map(w => inward(w.map((x, i) => x + target.p[i]))));
      const len = r3(st.drill.depth > 0 ? st.drill.depth : through);
      const spec = { type: 'cyl', kind: 'hole', d: st.drill.d, h: len, axis: 'y', rot: rotOf(matFromTo([0, 1, 0], n)), p: sf.pt.map((v, i) => r3(v - n[i] * len / 2)), color: 0, parent: target.id };
      st.aim = spec;
      const all = [spec, ...mirroredSpecs(spec)];
      setGhost(JSON.stringify(all), g => all.forEach(s => ghostSolid(g, geoOf(s), HOLE_RED, 0.45)));
      return [`Ø${fmtLen(st.drill.d)} ${st.drill.depth > 0 ? fmtLenU(len) + ' deep' : 'through ' + fmtLenU(len)}`, 'square to the surface'];
    }
    const k = axisIdx(hit.n), sg = Math.sign(hit.n.getComponent(k)), bb = bbox(target);
    const face = sg > 0 ? bb.max[k] : bb.min[k], through = Math.abs(face - (sg > 0 ? bb.min[k] : bb.max[k]));
    const len = st.drill.depth > 0 ? st.drill.depth : through;
    const q = snapPt(hit.point, hit.n); q[k] = r3(face - sg * len / 2);
    const spec = { type: 'cyl', kind: 'hole', d: st.drill.d, h: r3(len), axis: AX[k], p: q, color: 0, parent: target.id };
    st.aim = spec;
    const all = [spec, ...mirroredSpecs(spec)];
    setGhost(JSON.stringify(all), g => all.forEach(s => ghostSolid(g, geoOf(s), HOLE_RED, 0.45)));
    return [`Ø${fmtLen(st.drill.d)} ${st.drill.depth > 0 ? fmtLenU(len) + ' deep' : 'through ' + fmtLenU(len)}`];
  },
  primary() { if (st.aim) addPart(st.aim); else emit('toast', 'Aim at a solid part'); },
  secondary() { const h = cast({ holes: true }); const p = h && h.pid && partById(h.pid); if (p && p.kind === 'hole') delPart(p.id); }
};
