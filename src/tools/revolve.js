// revolve (Modify slot): turn a part about an axis, like a lathe. Pick the part (or have it selected), then click
// beside it: the axis runs up from the clicked surface through that point, and the part's cross-section through the
// axis is turned round it (st.revolve.deg degrees). The part becomes the revolved shape (Keep the original leaves it).
import { doc, partById } from '../model.js';
import { st, selIds, selectOnly } from '../state.js';
import { snapPt } from '../grid.js';
import { r3 } from '../units.js';
import { geoOf, sectionOf, cachedGeo, linePreview } from '../geom.js';
import { setGhost, ghostSolid, ghostBox } from '../view.js';
import { revolvePart, lineSpec } from '../ops.js';
import { cast } from '../aim.js';
import { emit } from '../events.js';
import { ACCENT, HOLE_RED, partName } from './shared.js';
import { bbox } from '../model.js';

const target = () => { const ids = selIds(); return ids.length === 1 ? partById(ids[0]) : null; };
// the revolve the aim would make: { o, ax, ar, sec } or null
function revolveAt(hit, p) {
  if (!hit || hit.pid === p.id) return null;
  const n = hit.n.toArray(), o = snapPt(hit.point, hit.n).map(r3), b = bbox(p), c = b.min.map((v, i) => (v + b.max[i]) / 2);
  const d = c.map((v, i) => v - o[i]), along = d[0] * n[0] + d[1] * n[1] + d[2] * n[2], ar = d.map((v, i) => v - n[i] * along), L = Math.hypot(...ar);
  if (L < 1e-6) return null;
  const g = cachedGeo(p.id); if (!g) return null;
  return { o, ax: n, ar: ar.map(v => v / L), sec: sectionOf(g.geo, o, n, ar.map(v => v / L)) };
}
let last = { key: null, v: null };
export default {
  id: 'revolve', name: 'Revolve',
  get sub() { return `${st.revolve.deg}°`; },
  hint: 'Select a part (or click one here), then click beside it: the axis runs up from the surface you click, and the part is turned round it like on a lathe. Draw a profile (a half-outline with the Sketch tool) standing next to where the middle should be, then revolve it into a vase, bowl or ring. The angle is in the panel; Keep the original leaves the profile where it was.',
  icon: '<ellipse cx="12" cy="6" rx="8" ry="2.6"/><path d="M4 6v11c0 1.5 3.6 2.6 8 2.6s8-1.1 8-2.6V6"/><path d="M12 2v20" stroke-dasharray="2 2"/>',
  castOpts: () => ({ holes: false }),
  aim(hit) {
    const p = target();
    if (!p) { const q = hit && hit.pid ? partById(hit.pid) : null; setGhost(q ? 'rvp' + q.id : null, q ? g => ghostBox(g, bbox(q), ACCENT) : null); return q ? ['Click to pick ' + partName(q) + ' to revolve'] : ['Pick the part to revolve']; }
    const key = hit ? JSON.stringify([p.id, snapPt(hit.point, hit.n).map(r3), hit.n.toArray(), st.revolve.deg, doc.parts.length]) : null;
    if (key !== last.key) last = { key, v: revolveAt(hit, p) };
    const v = last.v;
    if (!v) { setGhost('rvb' + p.id, g => ghostBox(g, bbox(p), ACCENT)); return [partName(p), 'click beside it to place the axis']; }
    if (!v.sec.length) { setGhost('rvn' + key, null); return ['The axis plane misses the part', 'click so the part is beside the axis']; }
    setGhost('rv' + key, g => {
      const spec = lineSpec({ sec: v.sec, deg: st.revolve.deg, ax: v.ax, ar: v.ar, o: v.o, kind: 'solid', color: p.color });
      ghostSolid(g, geoOf(spec), p.kind === 'hole' ? HOLE_RED : doc.palette[p.color]);
      const b = bbox(p), h = Math.max(...b.max.map((x, i) => x - b.min[i])) + 10;
      ghostSolid(g, linePreview({ pts: [v.o.map((x, i) => x - v.ax[i] * 5), v.o.map((x, i) => x + v.ax[i] * h)], curve: 'straight', th: 0.5, prof: 'round' }), ACCENT);
    });
    return [`Click to revolve ${partName(p)} ${st.revolve.deg}° about this axis`, st.revolve.keep ? 'the original stays' : 'the part becomes the revolved shape'];
  },
  primary() {
    const p = target(), hit = cast({ holes: false });
    if (!p) { if (hit && hit.pid) { selectOnly(hit.pid); emit('ui'); } return; }
    if (hit && hit.pid === p.id) return emit('toast', 'Click beside the part: the axis goes where you click');
    const v = revolveAt(hit, p); if (!v) return;
    revolvePart(p.id, { ...v, deg: st.revolve.deg }, st.revolve.keep); last = { key: null, v: null };
  },
  secondary() { selectOnly(null); emit('ui'); },
  scroll(dir) { st.revolve.deg = Math.max(15, Math.min(360, st.revolve.deg + 15 * dir)); emit('ui'); }
};
