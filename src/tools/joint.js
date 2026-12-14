// joint tool (slot 6, with Drill): print-in-place joints. Hinge, Ball joint or Link: click where two parts meet and
// the joint lines up with their seam (its sides toward each part; a hinge's pin runs along the seam), sunk in so it
// sits flush with the face you aim at; on its own it rests on the surface (R turns it). The parts are cut clear of the
// other side's body with the print gap (model.jointCutsFor), so each side moves as its own body. Chain: drag a path to
// lay interlocking rings along it. The gap check (World panel) warns when anything would fuse a joint.
import { doc, bbox, partById, rotOf } from '../model.js';
import { st } from '../state.js';
import { axisIdx } from '../grid.js';
import { r3, fmtLen, unitLabel } from '../units.js';
import { geoOf } from '../geom.js';
import { setGhost, ghostSolid } from '../view.js';
import { addPart, delPart } from '../ops.js';
import { cast } from '../aim.js';
import { emit } from '../events.js';
import { jointDims, jointRest, JOINTS } from '../mech.js';
import { ACCENT } from './shared.js';

const unit = k => { const v = [0, 0, 0]; v[Math.abs(k) - 1] = Math.sign(k); return v; }; // ±(axis index + 1) -> vector
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const specOf = () => { const J = st.joint; return { type: 'joint', kind: 'solid', jt: J.jt, d: J.d, g: J.g, ...(J.jt === 'hinge' ? { h: J.h } : {}), color: st.active, parent: null }; };
// the joint at the aim: its frame (sides along x, a hinge's pin along z) from the two parts meeting there, else from R
function placed(hit) {
  const q = specOf(), at = hit.point.toArray(), n = hit.floor ? [0, 1, 0] : hit.n.toArray();
  const near = doc.parts.filter(p => p.kind === 'solid' && p.type !== 'joint' && !p.hidden && (b => [0, 1, 2].every(i => at[i] > b.min[i] - 0.6 && at[i] < b.max[i] + 0.6))(bbox(p)));
  let X, Z, pair = null;
  if (near.length >= 2) {
    const c = near.map(p => { const b = bbox(p); return b.min.map((v, i) => (v + b.max[i]) / 2); });
    let best = -1; for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length; j++) { const d = Math.hypot(...c[i].map((v, k) => v - c[j][k])); if (d > best) { best = d; pair = [i, j]; } }
    const s = c[pair[1]].map((v, k) => v - c[pair[0]][k]), k = [0, 1, 2].reduce((a, b) => (Math.abs(s[b]) > Math.abs(s[a]) ? b : a), 0), nk = axisIdx(hit.n);
    X = unit((k + 1) * Math.sign(s[k] || 1)); const zk = [0, 1, 2].find(i => i !== k && i !== nk) ?? [0, 1, 2].find(i => i !== k); Z = unit(zk + 1);
    pair = [near[pair[0]], near[pair[1]]];
  } else { const t = st.joint.turn * Math.PI / 2; X = [Math.cos(t), 0, -Math.sin(t)].map(v => Math.round(v)); Z = [Math.sin(t), 0, Math.cos(t)].map(v => Math.round(v)); }
  let Y = cross(Z, X); if (Y.every(v => Math.abs(v) < 1e-9)) Y = [0, 1, 0];
  const R = [X[0], Y[0], Z[0], X[1], Y[1], Z[1], X[2], Y[2], Z[2]], r = rotOf(R); if (r.some(v => Math.abs(v) > 1e-9)) q.rot = r;
  const down = jointRest(q); // flush with the face aimed at (sunk in), or resting on the floor
  q.p = at.map((v, i) => r3(hit.floor ? v + (i === 1 ? down : 0) : v - n[i] * down));
  return { q, pair };
}
// a chain point: on the surface aimed at, lifted so the tilted rings stand on it
const chainPoint = h => { const J = jointDims({ d: st.joint.d, g: st.joint.g }), lift = J.R * Math.SQRT1_2 + J.t / 2, n = h.floor ? [0, 1, 0] : h.n.toArray(); return h.point.toArray().map((v, i) => v + n[i] * lift); };
function chainSpec(pts) {
  const lo = [0, 1, 2].map(i => Math.min(...pts.map(w => w[i]))), hi = [0, 1, 2].map(i => Math.max(...pts.map(w => w[i]))), c = lo.map((v, i) => r3((v + hi[i]) / 2));
  return { ...specOf(), jt: 'chain', p: c, pts: pts.map(w => w.map((v, i) => r3(v - c[i]))) };
}
export default {
  id: 'joint', name: 'Joint',
  get sub() { return JOINTS[st.joint.jt]; },
  get hint() { return st.joint.jt === 'chain' ? 'Drag a path over the bed or a part to lay a chain of interlocking rings along it; each ring stands at 45°, so it prints without supports.' : 'Click where two parts meet: the joint lines up with their seam and each part joins its own side, cut clear of the other with the print gap. On its own it rests where you click (R turns it). Right click removes a joint.'; },
  icon: '<circle cx="7" cy="12" r="4"/><circle cx="17" cy="12" r="4"/><path d="M11 12h2"/>',
  castOpts: () => ({ holes: false }),
  aim(hit) {
    if (st.joint.jt === 'chain') {
      const pts = st.chainDraft ? st.chainDraft.slice() : [];
      if (hit) pts.push(chainPoint(hit)); // where the next ring would go
      if (!pts.length) { setGhost('', null); return []; }
      const q = pts.length > 1 ? chainSpec(pts) : { ...specOf(), jt: 'link', p: pts[0] }; st.aim = null;
      setGhost('chain' + JSON.stringify(q), g => ghostSolid(g, geoOf(q), ACCENT, 0.4));
      return [st.chainDraft ? `Chain: ${Math.max(2, Math.floor(pathLen(pts) / jointDims(q).pitch) + 1)} rings` : 'Press and drag to lay a chain', `rings Ø${fmtLen(st.joint.d)} ${unitLabel()}, gap ${fmtLen(st.joint.g)}`];
    }
    if (!hit) { setGhost('', null); st.aim = null; return []; }
    const { q, pair } = placed(hit); st.aim = q;
    setGhost('joint' + JSON.stringify(q), g => ghostSolid(g, geoOf(q), ACCENT, 0.5));
    return [`${JOINTS[q.jt][0].toUpperCase() + JOINTS[q.jt].slice(1)} Ø${fmtLen(q.d)}${q.h ? ' × ' + fmtLen(q.h) : ''} ${unitLabel()}, gap ${fmtLen(q.g)}`, pair ? 'joins the two parts here (each to its own side)' : 'R turns it'];
  },
  down() { if (st.joint.jt !== 'chain') return { click: true }; const h = cast(); if (!h) return null; st.chainDraft = [chainPoint(h)]; return { chain: true }; },
  drag(g) { if (!g || !g.chain || !st.chainDraft) return; const h = cast(); if (!h) return; const q = chainPoint(h), last = st.chainDraft.at(-1); if (Math.hypot(...q.map((v, i) => v - last[i])) > 1) st.chainDraft.push(q); },
  up(g) {
    if (!g) return; if (g.click) return this.primary();
    const pts = st.chainDraft || []; st.chainDraft = null;
    if (pts.length < 2 || pathLen(pts) < jointDims({ d: st.joint.d, g: st.joint.g }).pitch) return emit('toast', 'Drag farther to lay a chain');
    addPart(chainSpec(pts));
  },
  primary() { if (st.aim && st.aim.type === 'joint') addPart(st.aim); },
  secondary() { const h = cast({ holes: false }); const p = h && h.pid && partById(h.pid); if (p && p.type === 'joint') delPart(p.id); },
  leave() { st.chainDraft = null; }
};
const pathLen = pts => pts.slice(1).reduce((s, w, i) => s + Math.hypot(...w.map((v, k) => v - pts[i][k])), 0);
