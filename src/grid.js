// grid: grid step, snapping and placement helpers.
import * as THREE from 'three';
import { st, oc, fly } from './state.js';
import { r3 } from './units.js';
import { doc, bbox, kids, bedWorld, twinIds, AX, plateOffset } from './model.js';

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
export function clearSnap() { lastSnap = null; } // for aims that don't snap (curved or slanted surfaces)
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
  if (k === 1) { const b = bedWorld(), x = b.w / 2, z = b.d / 2, [ox, , oz] = plateOffset(st.plate); consider([ox, 0, oz], 'bed centre'); [[-x, -z], [x, -z], [-x, z], [x, z]].forEach(([a, c]) => consider([ox + a, 0, oz + c], 'bed corner')); } // the plate worked on
  return best;
}
// The surface under a hit when it isn't square to an axis (a cylinder's curved side, a slanted face):
// { pt, n } = point and unit normal, or null for square faces (use snapPt and hit.n there). On the side of an upright
// or lying cylinder the point snaps to 5° steps around it and to the grid along it (snap on), and n points straight
// out from its axis, so holes and shapes aim at the centre.
export function surfaceAt(hit, part) { const sf = surfaceRaw(hit, part); return sf && st.follow90 ? { pt: sf.pt, n: squareOf(sf.n) } : sf; }
/* Follow at 90° only (st.follow90): the normal turned to the nearest of ±X, ±Y, ±Z, so a shape or hole on a ball or a
   slant stands straight out along an axis from the point you aim at: square, flat cuts on curved parts */
export function squareOf(n) { const k = n.map(Math.abs).indexOf(Math.max(...n.map(Math.abs))), q = [0, 0, 0]; q[k] = Math.sign(n[k]) || 1; return q; }
function surfaceRaw(hit, part) {
  if (!hit || hit.floor || !hit.nn) return null;
  if (part && part.type === 'cyl' && !part.rot) {
    const a = AX.indexOf(part.axis), [u, v] = [[1, 2], [2, 0], [0, 1]][a], rel = hit.point.toArray().map((x, i) => x - part.p[i]);
    if (Math.abs(rel[a]) < part.h / 2 - 1e-3 && Math.hypot(rel[u], rel[v]) > part.d / 2 * 0.9) {
      let ang = Math.atan2(rel[v], rel[u]); if (st.snap) ang = Math.round(ang / (Math.PI / 36)) * Math.PI / 36;
      const n = [0, 0, 0]; n[u] = Math.cos(ang); n[v] = Math.sin(ang);
      const pt = part.p.slice(); pt[u] = r3(pt[u] + n[u] * part.d / 2); pt[v] = r3(pt[v] + n[v] * part.d / 2); pt[a] = sn(hit.point.getComponent(a));
      return Math.max(...n.map(Math.abs)) > 0.9999 ? null : { pt, n, angle: Math.round(ang * 180 / Math.PI) };
    }
  }
  if (part && part.type === 'sphere' && part.s.every(v => Math.abs(v - part.s[0]) < 1e-6)) { // a ball: straight out from its centre
    const rel = hit.point.toArray().map((x, i) => x - part.p[i]), L = Math.hypot(...rel) || 1, n = rel.map(x => x / L);
    return Math.max(...n.map(Math.abs)) > 0.9999 ? null : { pt: part.p.map((v, i) => r3(v + n[i] * part.s[0] / 2)), n };
  }
  const n = hit.nn.toArray(); if (Math.max(...n.map(Math.abs)) > 0.9999) return null;
  return { pt: hit.point.toArray().map(r3), n };
}
// centre for a part of extent e placed against the hit face (sink = push it into the face, for holes)
export function placeCenter(hit, e, sink) {
  const q = snapPt(hit.point, hit.n), k = axisIdx(hit.n), sg = Math.sign(hit.n.getComponent(k)) || 1;
  q[k] = r3(q[k] + sg * (sink ? -e[k] / 2 : e[k] / 2)); return q;
}
