// drill tool: drills a hole into the face you aim at, through or to a set depth: a plain round hole (with the printer
// fit when ticked), a screw hole (clearance, counterbore, countersink, heat-set insert, self-tap) or a nut trap
// (pocket, drop-in or side slot; R turns the slot). Screw holes and nut traps go in square to the face, entered at
// their own +y end. Kind Light puck: a round pocket for a puck light (a lamp's light), its Ø plus a little wiggle room
// (st.drill.puck.wig) and as deep as the puck is tall, so it drops in and sits flush.
// On a curved side or a slanted face the hole is turned (rot) to go square into the surface (unless Follow surfaces is
// off), and the tilt setting turns it further, pivoting on the point you aim at.
import { bbox, partById, AX, polyOf, matFromTo, rotOf, matVec, matMul } from '../model.js';
import { screwOf, screwWidest, nutSpan, HEADS } from '../mech.js';
import { st } from '../state.js';
import { axisIdx, snapPt, surfaceAt } from '../grid.js';
import { r3, fmtLen, fmtLenU } from '../units.js';
import { prefs } from '../state.js';
import { geoOf } from '../geom.js';
import { setGhost, ghostSolid } from '../view.js';
import { addPart, delPart, mirroredSpecs } from '../ops.js';
import { cast } from '../aim.js';
import { emit } from '../events.js';
import { HOLE_RED, partName, tiltMat, tiltTip } from './shared.js';

// the round hole being drilled: { d, depth (0 = through), fit }
const roundHole = () => { const D = st.drill; return D.kind === 'puck' ? { d: r3(D.puck.d + D.puck.wig), depth: r3(D.puck.h + D.puck.wig / 2), fit: false } : { d: D.d, depth: D.depth, fit: D.fit }; };
const roundTag = R => st.drill.kind === 'puck' ? `Light puck Ø${fmtLen(st.drill.puck.d)} + ${fmtLen(st.drill.puck.wig)} wiggle` : `Ø${fmtLen(R.d)}${fitTag()}`;
export default {
  id: 'drill', name: 'Drill',
  hint: 'Left click drills into the face you aim at. Right click removes a hole.',
  icon: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
  castOpts: () => ({ holes: false }),
  aim(hit, target) {
    if (!(target && target.kind === 'solid')) { setGhost('', null); return hit ? ['Aim at a part to drill'] : []; }
    if (target.locked) { setGhost('', null); return [partName(target)]; }
    const sf = st.follow ? surfaceAt(hit, target) : null, T = tiltMat();
    if (st.drill.kind !== 'plain' && st.drill.kind !== 'puck') return mechHole(hit, target, sf, T);
    const R = roundHole();
    if (sf || T) { // a turned hole: straight into the surface, then tilted, entering where you aim
      let n, E;
      if (sf) { n = sf.n; E = sf.pt; }
      else { const k = axisIdx(hit.n), sg = Math.sign(hit.n.getComponent(k)), bb = bbox(target); n = [0, 0, 0]; n[k] = sg; E = snapPt(hit.point, hit.n); E[k] = sg > 0 ? bb.max[k] : bb.min[k]; }
      const d = T ? matVec(T, n) : n, inward = w => -((w[0] - E[0]) * d[0] + (w[1] - E[1]) * d[1] + (w[2] - E[2]) * d[2]);
      const P = polyOf(target), bb = bbox(target), pts = P ? P.v.map(w => w.map((x, i) => x + target.p[i])) : [0, 1, 2, 3, 4, 5, 6, 7].map(i => [i & 1 ? bb.max[0] : bb.min[0], i & 2 ? bb.max[1] : bb.min[1], i & 4 ? bb.max[2] : bb.min[2]]);
      const through = sf && !T && target.type === 'cyl' ? target.d : Math.max(1, ...pts.map(inward));
      const len = r3(R.depth > 0 ? R.depth : through);
      const spec = { type: 'cyl', kind: 'hole', d: R.d, h: len, axis: 'y', rot: rotOf(matFromTo([0, 1, 0], d)), p: E.map((v, i) => r3(v - d[i] * len / 2)), color: 0, parent: target.id, ...(R.fit ? { fit: true } : {}) };
      st.aim = spec;
      const all = [spec, ...mirroredSpecs(spec)];
      setGhost(JSON.stringify(all), g => all.forEach(s => ghostSolid(g, geoOf(s), HOLE_RED, 0.45)));
      return [`${roundTag(R)} ${R.depth > 0 ? fmtLenU(len) + ' deep' : 'through ' + fmtLenU(len)}`, sf ? 'square to the surface' : '', tiltTip()];
    }
    const k = axisIdx(hit.n), sg = Math.sign(hit.n.getComponent(k)), bb = bbox(target);
    const face = sg > 0 ? bb.max[k] : bb.min[k], through = Math.abs(face - (sg > 0 ? bb.min[k] : bb.max[k]));
    const len = R.depth > 0 ? R.depth : through;
    const q = snapPt(hit.point, hit.n); q[k] = r3(face - sg * len / 2);
    const spec = { type: 'cyl', kind: 'hole', d: R.d, h: r3(len), axis: AX[k], p: q, color: 0, parent: target.id, ...(R.fit ? { fit: true } : {}) };
    st.aim = spec;
    const all = [spec, ...mirroredSpecs(spec)];
    setGhost(JSON.stringify(all), g => all.forEach(s => ghostSolid(g, geoOf(s), HOLE_RED, 0.45)));
    return [`${roundTag(R)} ${R.depth > 0 ? fmtLenU(len) + ' deep' : 'through ' + fmtLenU(len)}`];
  },
  primary() { if (st.aim) addPart(st.aim); else emit('toast', 'Aim at a solid part'); },
  secondary() { const h = cast({ holes: true }); const p = h && h.pid && partById(h.pid); if (p && p.kind === 'hole') delPart(p.id); }
};

const fitTag = () => st.drill.fit && prefs.fit > 0 ? ` + ${fmtLen(prefs.fit)} fit` : '';
/* a screw hole or nut trap: square into the face (or the surface, with Follow surfaces), entered at its own +y end;
   through the part unless Depth is set */
function mechHole(hit, target, sf, T) {
  let E, d;
  if (sf) { E = sf.pt; d = sf.n; }
  else { const k = axisIdx(hit.n), sg = Math.sign(hit.n.getComponent(k)), bb = bbox(target); d = [0, 0, 0]; d[k] = sg; E = snapPt(hit.point, hit.n); E[k] = sg > 0 ? bb.max[k] : bb.min[k]; }
  if (T) d = matVec(T, d);
  const P = polyOf(target), bb = bbox(target), pts = P ? P.v.map(w => w.map((x, i) => x + target.p[i])) : [0, 1, 2, 3, 4, 5, 6, 7].map(i => [i & 1 ? bb.max[0] : bb.min[0], i & 2 ? bb.max[1] : bb.min[1], i & 4 ? bb.max[2] : bb.min[2]]);
  const through = Math.max(1, ...pts.map(w => -((w[0] - E[0]) * d[0] + (w[1] - E[1]) * d[1] + (w[2] - E[2]) * d[2])));
  const D = st.drill, len = r3(D.depth > 0 ? D.depth : through), nut = D.kind === 'nut';
  const spec = nut ? { type: 'nut', kind: 'hole', m: D.m, style: D.style, h: len, axis: 'y', color: 0, parent: target.id, ...(D.style !== 'pocket' ? { at: D.at } : {}), ...(D.style === 'slot' ? { sl: D.sl } : {}) }
    : { type: 'screw', kind: 'hole', m: D.m, head: D.head, h: len, d: screwWidest(D.m, D.head), axis: 'y', color: 0, parent: target.id };
  let R = matFromTo([0, 1, 0], d);
  if (nut && D.turn) { const a = D.turn * Math.PI / 2, c = Math.cos(a), s = Math.sin(a); R = matMul(R, [c, 0, s, 0, 1, 0, -s, 0, c]); } // the slot's way round the hole
  if (!(R[0] === 1 && R[4] === 1 && R[8] === 1)) spec.rot = rotOf(R);
  const local = [nut ? -nutSpan(spec).cx : 0, len / 2, 0], off = matVec(R, local); // the entry point, from its centre
  spec.p = E.map((v, i) => r3(v - off[i]));
  st.aim = spec;
  const all = [spec, ...mirroredSpecs(spec)];
  setGhost(JSON.stringify(all), g => all.forEach(s => ghostSolid(g, geoOf(s), HOLE_RED, 0.45)));
  const S = screwOf(D.m), what = nut ? `M${D.m} nut trap (${{ pocket: 'pocket', drop: 'drop-in', slot: 'side slot' }[D.style]})` : `M${D.m} ${HEADS[D.head]}`;
  return [`${what}, ${D.depth > 0 ? fmtLenU(len) + ' deep' : 'through ' + fmtLenU(len)}`, nut ? `nut ${fmtLen(S.af)} across the flats${D.style === 'slot' ? ', R turns the slot' : ''}` : D.head === 'tap' ? 'no fit: the screw cuts its own thread' : `+ ${fmtLen(prefs.fit)} printer fit`, tiltTip()];
}
