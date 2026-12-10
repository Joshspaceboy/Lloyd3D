// place: placement logic shared by shape tools. spec() returns a fresh part spec for the active shape.
import { doc, ext, AX } from '../model.js';
import { st } from '../state.js';
import { axisIdx, placeCenter } from '../grid.js';
import { fmtLen, unitLabel, sizePrinter, axisName } from '../units.js';
import { geoOf } from '../geom.js';
import { setGhost, ghostSolid } from '../view.js';
import { addPart, delPart } from '../ops.js';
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
      const sink = st.hole && !hit.floor;
      spec.p = placeCenter(hit, ext(spec), sink); spec.kind = st.hole ? 'hole' : 'solid'; spec.color = st.active; spec.parent = st.hole && target && target.kind === 'solid' ? target.id : null;
      st.aim = spec;
      setGhost(JSON.stringify(spec), g => ghostSolid(g, geoOf(spec), st.hole ? HOLE_RED : doc.palette[st.active]));
      const sz = sizePrinter(ext(spec));
      return [spec.type === 'box' ? `${fmtLen(sz[0])} × ${fmtLen(sz[1])} × ${fmtLen(sz[2])} ${unitLabel()}` : `${spec.type === 'prism' ? spec.sides + ' sides, ' : ''}Ø${fmtLen(spec.d)} × ${fmtLen(spec.h)} ${unitLabel()}, axis ${axisName(spec.axis)}`, st.hole ? 'hole' : ''];
    },
    primary() { if (st.aim) addPart(st.aim); },
    secondary() { const h = cast({ holes: true }); if (h && h.pid) delPart(h.pid); }
  };
}
