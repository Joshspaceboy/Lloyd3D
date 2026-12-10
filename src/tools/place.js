// place: placement logic shared by shape tools. spec() returns a fresh part spec for the active shape.
import { doc, ext, AX, matFromTo, rotOf } from '../model.js';
import { st } from '../state.js';
import { axisIdx, placeCenter, surfaceAt } from '../grid.js';
import { r3, fmtLen, unitLabel, sizePrinter, axisName } from '../units.js';
import { geoOf } from '../geom.js';
import { setGhost, ghostSolid } from '../view.js';
import { addPart, delPart, mirroredSpecs } from '../ops.js';
import { cast } from '../aim.js';
import { HOLE_RED } from './shared.js';

export function makePlaceTool({ id, name, hint, icon, spec: makeSpec }) {
  return {
    id, name, hint, icon,
    castOpts: () => ({ holes: false }),
    aim(hit, target) {
      const spec = makeSpec();
      // round shapes placed on a wall point out of the wall
      if (hit && spec.axis === 'y' && !hit.floor) spec.axis = AX[axisIdx(hit.n)];
      if (!hit) { setGhost('', null); return []; }
      const sink = st.hole && !hit.floor, sf = surfaceAt(hit, target);
      if (sf) { // a curved side or slanted face: the shape stands square to it (its height along the surface normal)
        spec.axis = spec.axis && 'y'; spec.rot = rotOf(matFromTo([0, 1, 0], sf.n));
        const h = spec.type === 'box' ? spec.s[1] : spec.h; spec.p = sf.pt.map((v, i) => r3(v + sf.n[i] * (sink ? -h : h) / 2));
      } else spec.p = placeCenter(hit, ext(spec), sink); spec.kind = st.hole ? 'hole' : 'solid'; spec.color = st.active; spec.parent = st.hole && target && target.kind === 'solid' ? target.id : null;
      st.aim = spec;
      const all = [spec, ...mirroredSpecs(spec)]; // the shape and, with symmetry on, its twins
      setGhost(JSON.stringify(all), g => all.forEach(s => ghostSolid(g, geoOf(s), st.hole ? HOLE_RED : doc.palette[st.active])));
      const sz = sizePrinter(ext(spec));
      return [spec.type === 'box' ? `${fmtLen(sz[0])} × ${fmtLen(sz[1])} × ${fmtLen(sz[2])} ${unitLabel()}` : `${spec.type === 'prism' ? spec.sides + ' sides, ' : ''}Ø${fmtLen(spec.d)} × ${fmtLen(spec.h)} ${unitLabel()}, axis ${axisName(spec.axis)}`, st.hole ? 'carves' : ''];
    },
    primary() { if (st.aim) addPart(st.aim); },
    secondary() { const h = cast({ holes: true }); if (h && h.pid) delPart(h.pid); }
  };
}
