// revolve (Modify slot): turn a part about an axis, like a lathe. Pick the part (or have it selected), then click
// beside it: the axis runs up from the clicked surface through that point, and the part's cross-section through the
// axis is turned round it (st.revolve.deg degrees). The part becomes the revolved shape (Keep the original leaves it).
// Every selected part is revolved about the same axis at once (Shift+click adds a part). Axis at Centre
// (st.revolve.at 'centre'): the axis runs through the middle of the selection, along st.revolve.ax (world y = printer
// Z), and a click anywhere (or Enter) revolves; Axis at Plate centre ('plate') is the same through the middle of the
// build plate (at the selection's middle height, for an X or Y axis); each part turns the side of it facing away from the axis, or, sitting
// on the axis, the half toward printer +X (+Y for an X axis).
import { doc, partById, groupBox, plateOffset } from '../model.js';
import { st, selIds, selectOnly } from '../state.js';
import { snapPt } from '../grid.js';
import { r3 } from '../units.js';
import { geoOf, sectionOf, cachedGeo, linePreview } from '../geom.js';
import { setGhost, ghostSolid, ghostBox } from '../view.js';
import { revolveParts, lineSpec } from '../ops.js';
import { cast } from '../aim.js';
import { emit } from '../events.js';
import { ACCENT, HOLE_RED, partName } from './shared.js';
import { bbox } from '../model.js';

const targets = () => selIds().map(partById).filter(p => p && !p.locked);
const AXES = { y: [0, 1, 0], x: [1, 0, 0], z: [0, 0, 1] }, SIDE = { y: [1, 0, 0], x: [0, 0, -1], z: [1, 0, 0] }; // a part on the axis turns its half toward printer +X (+Y for an X axis)
// the axis the aim (or, at Centre, the selection) gives: { o, ax } or null
function axisAt(hit, ps) {
  if (st.revolve.at === 'centre' || st.revolve.at === 'plate') {
    const b = groupBox(ps.map(p => p.id)), c = b.min.map((v, i) => r3((v + b.max[i]) / 2)); // the plate is centred on x = z = 0
    return { o: st.revolve.at === 'plate' ? [plateOffset(st.plate)[0], c[1], plateOffset(st.plate)[2]] : c, ax: AXES[st.revolve.ax] || AXES.y };
  }
  if (!hit || ps.some(p => p.id === hit.pid)) return null;
  return { o: snapPt(hit.point, hit.n).map(r3), ax: hit.n.toArray() };
}
// part p revolved about axis A: { id, o, ax, ar, sec } or null when it has no surface yet
function revolveOf(p, A) {
  const { o, ax } = A, b = bbox(p), c = b.min.map((v, i) => (v + b.max[i]) / 2);
  const d = c.map((v, i) => v - o[i]), along = d[0] * ax[0] + d[1] * ax[1] + d[2] * ax[2]; let ar = d.map((v, i) => v - ax[i] * along), L = Math.hypot(...ar);
  if (L < 1e-3) { if (st.revolve.at === 'click') return null; ar = SIDE[st.revolve.ax] || SIDE.y; L = 1; } // on the axis: its half toward the set side
  const g = cachedGeo(p.id); if (!g) return null; ar = ar.map(v => v / L);
  return { id: p.id, o, ax, ar, sec: sectionOf(g.geo, o, ax, ar) };
}
const revolveAt = (hit, ps) => { const A = axisAt(hit, ps); return A ? { A, list: ps.map(p => revolveOf(p, A)).filter(Boolean) } : null; };
const names = ps => ps.length === 1 ? partName(ps[0]) : `${ps.length} parts`;
let last = { key: null, v: null };
export default {
  id: 'revolve', name: 'Revolve',
  get sub() { return `${st.revolve.deg}°`; },
  hint: 'Select a part or several (click one here, Shift+click for more), then click beside them: the axis runs up from the surface you click, and they are turned round it like on a lathe. With Axis at Centre or Plate centre, the axis runs through the middle of the selection or of the build plate instead: click anywhere or press Enter. Draw a profile (a half-outline with the Sketch tool) standing next to where the middle should be, then revolve it into a vase, bowl or ring. The angle is in the panel; Keep the original leaves the profile where it was.',
  icon: '<ellipse cx="12" cy="6" rx="8" ry="2.6"/><path d="M4 6v11c0 1.5 3.6 2.6 8 2.6s8-1.1 8-2.6V6"/><path d="M12 2v20" stroke-dasharray="2 2"/>',
  castOpts: () => ({ holes: false }),
  aim(hit) {
    const ps = targets();
    if (!ps.length) { const q = hit && hit.pid ? partById(hit.pid) : null; setGhost(q ? 'rvp' + q.id : null, q ? g => ghostBox(g, bbox(q), ACCENT) : null); return q ? ['Click to pick ' + partName(q) + ' to revolve', 'Shift+click picks more'] : ['Pick the parts to revolve']; }
    const centre = st.revolve.at !== 'click', key = JSON.stringify([ps.map(p => p.id), centre ? st.revolve.ax : hit && [snapPt(hit.point, hit.n).map(r3), hit.n.toArray(), hit.pid], st.revolve.deg, doc.parts.length]);
    if (key !== last.key) last = { key, v: revolveAt(hit, ps) };
    const v = last.v, box = () => setGhost('rvb' + ps.map(p => p.id), g => ps.forEach(p => ghostBox(g, bbox(p), ACCENT)));
    if (!v) { box(); return [names(ps), hit && ps.some(p => p.id === hit.pid) ? 'Shift+click picks more; click beside them to place the axis' : 'click beside them to place the axis']; }
    const list = v.list.filter(r => r.sec.length);
    if (!list.length) { setGhost('rvn' + key, null); return ['The axis plane misses ' + (ps.length === 1 ? 'the part' : 'the parts'), centre ? 'try another axis' : 'click so the parts are beside the axis']; }
    setGhost('rv' + key, g => {
      for (const r of list) { const p = partById(r.id); ghostSolid(g, geoOf(lineSpec({ sec: r.sec, deg: st.revolve.deg, ax: r.ax, ar: r.ar, o: r.o, kind: 'solid', color: p.color })), p.kind === 'hole' ? HOLE_RED : doc.palette[p.color]); }
      const b = groupBox(ps.map(p => p.id)), h = Math.max(...b.max.map((x, i) => x - b.min[i])) + 10, o = v.A.o, ax = v.A.ax, back = centre ? h / 2 : 5;
      ghostSolid(g, linePreview({ pts: [o.map((x, i) => x - ax[i] * back), o.map((x, i) => x + ax[i] * (centre ? h / 2 : h))], curve: 'straight', th: 0.5, prof: 'round' }), ACCENT);
    });
    const miss = ps.length - list.length;
    return [`Click${centre ? ' (or Enter)' : ''} to revolve ${names(ps)} ${st.revolve.deg}° about ${st.revolve.at === 'plate' ? 'the plate\'s centre' : centre ? 'their centre' : 'this axis'}`, (miss ? `${miss} the axis plane misses stay as they are · ` : '') + (st.revolve.keep ? 'the originals stay' : (ps.length === 1 ? 'the part becomes' : 'they become') + ' the revolved shape')];
  },
  primary(e) {
    const ps = targets(), hit = cast({ holes: false });
    if (hit && hit.pid && (!ps.length || (e && e.shiftKey))) { // pick: the first part, or Shift+click adds (or takes off) one
      const q = partById(hit.pid); if (q && q.locked) return emit('toast', 'That part is locked');
      if (!ps.length) selectOnly(hit.pid); else { if (st.selSet.has(hit.pid)) st.selSet.delete(hit.pid); else st.selSet.add(hit.pid); st.sel = hit.pid; }
      last = { key: null, v: null }; emit('ui'); return;
    }
    if (!ps.length) return;
    if (st.revolve.at === 'click' && hit && ps.some(p => p.id === hit.pid)) return emit('toast', 'Click beside the parts: the axis goes where you click (Shift+click picks more)');
    const v = revolveAt(hit, ps); if (!v) return;
    revolveParts(v.list, st.revolve.deg, st.revolve.keep); last = { key: null, v: null };
  },
  finish() { if (st.revolve.at === 'click' || !targets().length) return false; const v = revolveAt(null, targets()); if (v) { revolveParts(v.list, st.revolve.deg, st.revolve.keep); last = { key: null, v: null }; } return true; },
  secondary() { selectOnly(null); emit('ui'); },
  scroll(dir) { st.revolve.deg = Math.max(15, Math.min(360, st.revolve.deg + 15 * dir)); emit('ui'); }
};
