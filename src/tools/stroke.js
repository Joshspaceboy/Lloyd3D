// stroke: what Brush and Spray share. Press and drag across parts to paint (one undo step per stroke); Alt+scroll sizes
// the brush; right click picks up a colour. layer() returns the paint layer template for a new stroke (paint.js).
// In Texture mode a stroke puts the chosen 3D texture down instead (texLayer(), texture.js), with the Softness and
// Strength set in the panel; with Erase ticked, or Shift held, the Brush smooths texture away. The textured surface is
// built when you let go; a see-through trail shows the stroke meanwhile.
import { doc, partById, localOf } from '../model.js';
import { st } from '../state.js';
import { r3, fmtLen, unitLabel } from '../units.js';
import { setGhost, ghostRing, ghostSolid, invalidateGhost } from '../view.js';
import { linePreview } from '../geom.js';
import { beginStroke, strokeTo, endStroke } from '../ops.js';
import { cast } from '../aim.js';
import { emit } from '../events.js';
import { pickSlot, texLayer, texName, texReady, ACCENT } from './shared.js';

const trail = []; // a texture stroke's points so far (world), for its see-through ghost
export function makeStrokeTool({ id, name, hint, icon, layer }) {
  const dab = () => {
    const h = cast({ holes: false }), p = h && h.pid ? partById(h.pid) : null; if (!p || p.locked) return;
    strokeTo(p.id, localOf(p, h.point.toArray()));
    if (st.stroke && st.stroke.template.tex) { const w = h.point.toArray(), l = trail[trail.length - 1]; if (!l || Math.hypot(w[0] - l[0], w[1] - l[1], w[2] - l[2]) > st.paint.r / 4) trail.push(w); }
  };
  // a texture stroke: Brush puts the texture along the stroke, Spray in scattered patches; the eraser smooths it away
  const texTemplate = erase => {
    const x = st.texture, base = { tex: true, r: st.paint.r, soft: x.soft };
    if (erase) return { ...base, t: 'erase' };
    if (id === 'brush' && x.comb) return { ...base, t: 'comb' }; // the Comb: textures under it lie the way you drag
    return { ...texLayer(id === 'spray' ? 'spray' : 'stroke'), ...base, str: x.str, ...(id === 'spray' ? { density: st.paint.density, seed: Math.floor(Math.random() * 1e6) } : {}) };
  };
  const start = e => {
    const erase = id === 'brush' && (st.texture.erase || (e && e.shiftKey));
    if (st.texture.on && !erase && !(id === 'brush' && st.texture.comb) && !texReady()) return;
    trail.length = 0; beginStroke(st.texture.on ? texTemplate(erase) : layer()); dab();
  };
  return {
    id, name, hint, icon,
    castOpts: () => ({ holes: false }),
    aim(hit, target) {
      if (st.texture.on) { // a ring, and the stroke so far as a see-through trail
        const live = st.stroke && st.stroke.template.tex && trail.length, ring = hit && !hit.floor && target;
        if (!live && !ring) { setGhost('', null); return []; }
        const n = ring ? (hit.nn || hit.n).toArray() : [0, 1, 0], at = ring ? hit.point.toArray().map((v, i) => v + n[i] * 0.02) : null;
        setGhost('tring' + (at ? at.map(v => v.toFixed(2)) : '') + st.paint.r + trail.length, g => {
          if (at) ghostRing(g, at, n, st.paint.r, ACCENT);
          if (live) ghostSolid(g, linePreview({ pts: trail.slice(), curve: 'straight', th: st.paint.r * 2, prof: 'round' }), ACCENT, 0.25);
        });
        const erase = id === 'brush' && st.texture.erase, combing = id === 'brush' && st.texture.comb && !erase;
        if (combing) return [`Comb Ø${fmtLen(st.paint.r * 2)} ${unitLabel()}: drag the way scales, feathers, fur, grain and bark should lie`, 'Alt+scroll sizes it'];
        return [erase ? `Eraser Ø${fmtLen(st.paint.r * 2)} ${unitLabel()}: smooths texture away` : `${texName(st.texture.type)} ${id === 'spray' ? 'patches' : 'stroke'} Ø${fmtLen(st.paint.r * 2)} ${unitLabel()}`, target && target.locked ? 'locked' : id === 'brush' && !erase ? 'hold Shift to erase · Alt+scroll sizes it' : 'Alt+scroll sizes it'];
      }
      if (!hit || hit.floor || !target) { setGhost('', null); return []; }
      const n = (hit.nn || hit.n).toArray(), at = hit.point.toArray().map((v, i) => v + n[i] * 0.02);
      setGhost('ring' + at.map(v => v.toFixed(2)) + st.paint.r + doc.palette[st.active], g => ghostRing(g, at, n, st.paint.r, doc.palette[st.active]));
      return [`${name} Ø${fmtLen(st.paint.r * 2)} ${unitLabel()} · slot ${st.active + 1}`, target.locked ? 'locked' : 'Alt+scroll sizes it'];
    },
    down(e) { start(e); return {}; },
    drag() { dab(); },
    up() { endStroke(); trail.length = 0; invalidateGhost(); },
    primary() { start(); endStroke(); trail.length = 0; }, // a tap without press/release tracking (touch)
    secondary() { if (!st.texture.on) pickSlot(); },
    scroll(dir) { st.paint.r = r3(Math.min(50, Math.max(0.2, st.paint.r * (dir > 0 ? 1.15 : 1 / 1.15)))); invalidateGhost(); emit('ui'); }
  };
}
