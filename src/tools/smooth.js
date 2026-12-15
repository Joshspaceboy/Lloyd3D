// Smooth (slot 5, with Push / pull, Mold and Chisel): drag a soft brush over parts to smooth them where it passes:
// rough edges of Chisel cuts, the seam where a Mold stroke meets its part, bumps and facets. Each stroke is a Smooth
// layer on every part it crosses (p.tex, t 'smooth', texture.js), built when you let go; where it crosses from one part
// onto another the seam is rounded too (ops.endStroke gives the smaller part a blend). Alt+scroll sizes the brush;
// right click takes the last Smooth stroke off the part aimed at.
import { partById, localOf } from '../model.js';
import { st } from '../state.js';
import { r3, fmtLen, unitLabel } from '../units.js';
import { setGhost, ghostRing, ghostSolid, invalidateGhost } from '../view.js';
import { linePreview } from '../geom.js';
import { beginStroke, strokeTo, endStroke, dropLastTex } from '../ops.js';
import { cast } from '../aim.js';
import { emit } from '../events.js';
import { ACCENT } from './shared.js';

const trail = []; // the stroke so far (world), for its see-through ghost
// the layer each crossed part gets: finer triangles under a smaller brush, so it rounds over cleanly
const template = () => ({ tex: true, t: 'smooth', r: st.smooth.r, str: st.smooth.str, soft: 0.6, holes: false, detail: r3(Math.min(1.2, Math.max(0.25, st.smooth.r / 4))) });
function dab() {
  const h = cast({ holes: false }), p = h && h.pid ? partById(h.pid) : null; if (!p || p.locked || p.kind !== 'solid') return;
  strokeTo(p.id, localOf(p, h.point.toArray()));
  const w = h.point.toArray(), l = trail[trail.length - 1]; if (!l || Math.hypot(w[0] - l[0], w[1] - l[1], w[2] - l[2]) > st.smooth.r / 4) trail.push(w);
}

export default {
  id: 'smooth', name: 'Smooth',
  get sub() { return `Ø${fmtLen(st.smooth.r * 2)} ${unitLabel()}`; },
  hint: 'Drag over a part to smooth it where the brush passes: rough Chisel edges, the seam where a Mold stroke meets its part, bumps and facets. Strength sets how much it rounds over. Alt+scroll sizes the brush; right click takes the last Smooth stroke off the part.',
  icon: '<path d="M4 16c2-4 4-4 6 0s4 4 6 0 3-3 4-2"/><path d="M4 10c2-2 4-2 6 0s4 2 6 0 3-2 4-1"/>',
  castOpts: () => ({ holes: false }),
  aim(hit, target) {
    const live = st.stroke && st.stroke.template.t === 'smooth' && trail.length, ring = hit && !hit.floor && target && target.kind === 'solid';
    if (!live && !ring) { setGhost('', null); return []; }
    const n = ring ? (hit.nn || hit.n).toArray() : [0, 1, 0], at = ring ? hit.point.toArray().map((v, i) => v + n[i] * 0.02) : null;
    setGhost('smring' + (at ? at.map(v => v.toFixed(2)) : '') + st.smooth.r + trail.length, g => {
      if (at) ghostRing(g, at, n, st.smooth.r, ACCENT);
      if (live) ghostSolid(g, linePreview({ pts: trail.slice(), curve: 'straight', th: st.smooth.r * 2, prof: 'round' }), ACCENT, 0.25);
    });
    return [`Smooth Ø${fmtLen(st.smooth.r * 2)} ${unitLabel()}, strength ${Math.round(st.smooth.str * 100)}%: drag over rough edges`, target && target.locked ? 'locked' : 'Alt+scroll sizes it · right click takes the last stroke off'];
  },
  down() { trail.length = 0; beginStroke(template()); dab(); return {}; },
  drag() { dab(); },
  up() { endStroke(); trail.length = 0; invalidateGhost(); },
  primary() { this.down(); this.up(); }, // a tap without press tracking (touch): one dab
  secondary() { const h = cast({ holes: false }); if (h && h.pid && !dropLastTex(h.pid, 'smooth')) emit('toast', 'No Smooth stroke on that part'); },
  scroll(dir) { st.smooth.r = r3(Math.min(30, Math.max(0.3, st.smooth.r * (dir > 0 ? 1.15 : 1 / 1.15)))); invalidateGhost(); emit('ui'); }
};
