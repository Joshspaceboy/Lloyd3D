// place: placement logic shared by shape tools. spec() returns a fresh part spec for the active shape.
import { doc, ext, AX, matFromTo, rotOf, rotMat, matMul, matVec } from '../model.js';
import { st } from '../state.js';
import { axisIdx, placeCenter, surfaceAt } from '../grid.js';
import { r3, fmtLen, unitLabel, sizePrinter, axisName } from '../units.js';
import { geoOf } from '../geom.js';
import { setGhost, ghostSolid } from '../view.js';
import { addPart, delPart, mirroredSpecs } from '../ops.js';
import { cast } from '../aim.js';
import { HOLE_RED, tiltMat, tiltTip } from './shared.js';

// the readout for a spec: sizes (printer order) for sized shapes, diameters and length for round ones
function sizeText(spec, sz) {
  const u = unitLabel(), ax = spec.axis ? `, axis ${axisName(spec.axis)}` : '';
  if (Array.isArray(spec.s)) return `${fmtLen(sz[0])} × ${fmtLen(sz[1])} × ${fmtLen(sz[2])} ${u}` + (spec.e ? `, roundness ${spec.e}` : '');
  if (spec.type === 'torus') return `Ø${fmtLen(spec.d)}, ring ${fmtLen(spec.t)} ${u}${ax}`;
  if (spec.type === 'cone') return `Ø${fmtLen(spec.d)} to Ø${fmtLen(spec.d2 || 0)} × ${fmtLen(spec.h)} ${u}${ax}`;
  return `${spec.type === 'prism' ? spec.sides + ' sides, ' : ''}Ø${fmtLen(spec.d)} × ${fmtLen(spec.h)} ${u}${ax}`;
}
export function makePlaceTool({ id, name, hint, icon, spec: makeSpec }) {
  return {
    id, name, hint, icon,
    castOpts: () => ({ holes: false }),
    aim(hit, target) {
      const spec = makeSpec();
      // round shapes placed on a wall point out of the wall
      if (hit && spec.axis === 'y' && !hit.floor) spec.axis = AX[axisIdx(hit.n)];
      if (!hit) { setGhost('', null); return []; }
      const sink = st.hole && !hit.floor, sf = st.follow ? surfaceAt(hit, target) : null, T = tiltMat();
      // the shape's own turn (a wedge turned with R) comes first, then the surface and the tilt; pivot 'centre' puts
      // the shape's centre where you aim instead of resting it on the face
      const own = spec.rot ? rotMat(spec.rot) : null, mid = st.pivot === 'centre';
      if (sf) { // a curved side or slanted face: the shape stands square to it (its height along the surface normal), then tilts
        spec.axis = spec.axis && 'y'; let R = T ? matMul(T, matFromTo([0, 1, 0], sf.n)) : matFromTo([0, 1, 0], sf.n);
        const h = ext({ ...spec, rot: undefined })[1], up = matVec(R, [0, 1, 0]); if (own) R = matMul(R, own); spec.rot = rotOf(R);
        spec.p = sf.pt.map((v, i) => r3(v + (mid ? 0 : up[i] * (sink ? -h : h) / 2)));
      } else { // tilted: its bounding box rests on the face
        const R = T && own ? matMul(T, own) : T || own; if (R) spec.rot = rotOf(R); else delete spec.rot;
        spec.p = placeCenter(hit, mid ? [0, 0, 0] : ext(spec), sink);
      }
      spec.kind = st.hole ? 'hole' : 'solid'; spec.color = st.active; spec.parent = st.hole && target && target.kind === 'solid' ? target.id : null;
      st.aim = spec;
      const all = [spec, ...mirroredSpecs(spec)]; // the shape and, with symmetry on, its twins
      setGhost(JSON.stringify(all), g => all.forEach(s => ghostSolid(g, geoOf(s), st.hole ? HOLE_RED : doc.palette[st.active])));
      const sz = sizePrinter(ext(spec));
      return [sizeText(spec, sz), st.hole ? 'carves' : spec.wall ? `hollow, ${fmtLen(spec.wall)} ${unitLabel()} wall` : '', tiltTip()];
    },
    primary() { if (st.aim) addPart(st.aim); },
    secondary() { const h = cast({ holes: true }); if (h && h.pid) delPart(h.pid); }
  };
}
