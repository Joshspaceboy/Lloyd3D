// place: placement logic shared by shape tools. type() returns the part type to place ('box' or 'cyl').
import { doc, ext, AX } from '../model.js';
import { st } from '../state.js';
import { axisIdx, placeCenter } from '../grid.js';
import { fmtLen, unitLabel, sizePrinter, axisName } from '../units.js';
import { geoOf } from '../geom.js';
import { setGhost, ghostSolid } from '../view.js';
import { addPart, delPart } from '../ops.js';
import { cast } from '../aim.js';
import { HOLE_RED } from './shared.js';

export function makePlaceTool({ id, name, hint, icon, type }) {
  return {
    id, name, hint, icon,
    castOpts: () => ({ holes: false }),
    aim(hit, target) {
      const t = type();
      const spec = t === 'box' ? { type: 'box', s: st.box.slice() } : { type: 'cyl', d: st.cyl.d, h: st.cyl.h, axis: st.cyl.axis };
      if (hit && t === 'cyl' && !hit.floor && st.cyl.axis === 'y') spec.axis = AX[axisIdx(hit.n)];
      if (!hit) { setGhost('', null); return []; }
      const sink = st.hole && !hit.floor;
      spec.p = placeCenter(hit, ext(spec), sink); spec.kind = st.hole ? 'hole' : 'solid'; spec.color = st.active; spec.parent = st.hole && target && target.kind === 'solid' ? target.id : null;
      st.aim = spec;
      setGhost(JSON.stringify(spec), g => ghostSolid(g, geoOf(spec), st.hole ? HOLE_RED : doc.palette[st.active]));
      const sz = sizePrinter(ext(spec));
      return [t === 'box' ? `${fmtLen(sz[0])} × ${fmtLen(sz[1])} × ${fmtLen(sz[2])} ${unitLabel()}` : `Ø${fmtLen(spec.d)} × ${fmtLen(spec.h)} ${unitLabel()}, axis ${axisName(spec.axis)}`, st.hole ? 'hole' : ''];
    },
    primary() { if (st.aim) addPart(st.aim); },
    secondary() { const h = cast({ holes: st.showHoles }); if (h && h.pid) delPart(h.pid); }
  };
}
