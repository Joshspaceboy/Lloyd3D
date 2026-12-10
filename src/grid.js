// grid: grid step, snapping and placement helpers.
import * as THREE from 'three';
import { st, oc, fly } from './state.js';
import { r3 } from './units.js';
import { doc, bbox, kids, bedWorld, twinIds } from './model.js';

export function curGrid() {
  if (!st.autoGrid) return st.grid;
  if (st.view === 'fly') { const s = st.scale; return s < 0.15 ? 0.1 : s < 0.4 ? 0.5 : s < 2 ? 1 : s < 5 ? 2 : s < 12 ? 5 : 10; }
  const m = oc.mpp; return m < 0.03 ? 0.1 : m < 0.08 ? 0.5 : m < 0.3 ? 1 : m < 0.6 ? 2 : m < 1.5 ? 5 : 10;
}
export const sn = v => st.snap ? r3(Math.round(v / curGrid()) * curGrid()) : Math.round(v * 100) / 100;
export const axisIdx = n => { const a = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)]; return a[0] >= a[1] && a[0] >= a[2] ? 0 : a[1] >= a[2] ? 1 : 2; };
export function axisN(n) { const k = axisIdx(n), v = new THREE.Vector3(); v.setComponent(k, Math.sign(n.getComponent(k)) || 1); return v; }
// snapped point on the aimed plane. Part features (corners, edge midpoints, face and hole centres) within
// about 12 screen pixels win over the grid. lastSnap names the feature the last call landed on, or null.
export let lastSnap = null;
export function snapPt(p, n) {
  const k = axisIdx(n); lastSnap = null;
  if (st.snapParts) { const f = featureNear(p, k); if (f) { lastSnap = f.label; return f.pt.map((v, i) => i === k ? r3(p.getComponent(k)) : r3(v)); } }
  return p.toArray().map((v, i) => i === k ? r3(v) : sn(v));
}
const FEATURE = ['corner', 'edge midpoint', 'face centre'];
function featureNear(p, k) {
  const pa = p.toArray(), perPx = st.view === 'fly' ? fly.pos.distanceTo(p) * 1.4 / Math.max(1, window.innerHeight) : oc.mpp;
  let best = null, bestD = 12 * perPx;
  const consider = (pt, label) => {
    if (Math.abs(pt[k] - pa[k]) > 0.05) return;
    const d = Math.hypot(...pt.map((v, i) => i === k ? 0 : v - pa[i])); if (d < bestD) { bestD = d; best = { pt, label }; }
  };
  const skip = new Set();
  if (st.held) [st.held.id, ...twinIds(st.held.id)].forEach(id => { skip.add(id); kids(id).forEach(c => skip.add(c.id)); });
  if (st.drag) st.drag.ids.forEach(id => skip.add(id));
  for (const part of doc.parts) {
    if (part.hidden || skip.has(part.id)) continue;
    const bb = bbox(part), vals = [0, 1, 2].map(i => [bb.min[i], (bb.min[i] + bb.max[i]) / 2, bb.max[i]]);
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) for (let c = 0; c < 3; c++) {
      const mids = (a === 1) + (b === 1) + (c === 1); if (mids === 3) continue;
      const pt = [vals[0][a], vals[1][b], vals[2][c]];
      const holeMouth = part.kind === 'hole' && part.type !== 'box' && mids === 2 && [a, b, c]['xyz'.indexOf(part.axis)] !== 1;
      consider(pt, holeMouth ? 'hole centre' : FEATURE[mids]);
    }
    if (part.type === 'poly') part.v.forEach(w => consider(w.map((x, i) => x + part.p[i]), 'corner')); // an editable solid's own corners
  }
  if (k === 1) { const b = bedWorld(), x = b.w / 2, z = b.d / 2; consider([0, 0, 0], 'bed centre'); [[-x, -z], [x, -z], [-x, z], [x, z]].forEach(([a, c]) => consider([a, 0, c], 'bed corner')); }
  return best;
}
// centre for a part of extent e placed against the hit face (sink = push it into the face, for holes)
export function placeCenter(hit, e, sink) {
  const q = snapPt(hit.point, hit.n), k = axisIdx(hit.n), sg = Math.sign(hit.n.getComponent(k)) || 1;
  q[k] = r3(q[k] + sg * (sink ? -e[k] / 2 : e[k] / 2)); return q;
}
