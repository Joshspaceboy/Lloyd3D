// stroke: what Brush and Spray share. Press and drag across parts to paint (one undo step per stroke); Alt+scroll sizes
// the brush; right click picks up a colour. layer() returns the paint layer template for a new stroke (paint.js).
import { doc, partById, localOf } from '../model.js';
import { st } from '../state.js';
import { r3, fmtLen, unitLabel } from '../units.js';
import { setGhost, ghostRing, invalidateGhost } from '../view.js';
import { beginStroke, strokeTo, endStroke } from '../ops.js';
import { cast } from '../aim.js';
import { emit } from '../events.js';
import { pickSlot } from './shared.js';

export function makeStrokeTool({ id, name, hint, icon, layer }) {
  const dab = () => { const h = cast({ holes: false }), p = h && h.pid ? partById(h.pid) : null; if (p && !p.locked) strokeTo(p.id, localOf(p, h.point.toArray())); };
  return {
    id, name, hint, icon,
    castOpts: () => ({ holes: false }),
    aim(hit, target) {
      if (st.texture.on) { setGhost('', null); return target ? [`${name} textures come in the next step`, 'use Bucket or Face, or switch to Colour'] : []; } // texture strokes: step 2 of the texture plan
      if (!hit || hit.floor || !target) { setGhost('', null); return []; }
      const n = (hit.nn || hit.n).toArray(), at = hit.point.toArray().map((v, i) => v + n[i] * 0.02);
      setGhost('ring' + at.map(v => v.toFixed(2)) + st.paint.r + doc.palette[st.active], g => ghostRing(g, at, n, st.paint.r, doc.palette[st.active]));
      return [`${name} Ø${fmtLen(st.paint.r * 2)} ${unitLabel()} · slot ${st.active + 1}`, target.locked ? 'locked' : 'Alt+scroll sizes it'];
    },
    down() { if (st.texture.on) return null; beginStroke(layer()); dab(); return {}; },
    drag(g) { if (g) dab(); },
    up(g) { if (g) endStroke(); },
    primary() { if (st.texture.on) return; beginStroke(layer()); dab(); endStroke(); }, // a tap without press/release tracking (touch)
    secondary() { pickSlot(); },
    scroll(dir) { st.paint.r = r3(Math.min(50, Math.max(0.2, st.paint.r * (dir > 0 ? 1.15 : 1 / 1.15)))); invalidateGhost(); emit('ui'); }
  };
}
