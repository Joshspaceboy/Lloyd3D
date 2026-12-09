// grid: grid step, snapping and placement helpers.
import * as THREE from 'three';
import { st, oc } from './state.js';
import { r3 } from './units.js';

export function curGrid() {
  if (!st.autoGrid) return st.grid;
  if (st.view === 'fly') { const s = st.scale; return s < 0.15 ? 0.1 : s < 0.4 ? 0.5 : s < 2 ? 1 : s < 5 ? 2 : s < 12 ? 5 : 10; }
  const m = oc.mpp; return m < 0.03 ? 0.1 : m < 0.08 ? 0.5 : m < 0.3 ? 1 : m < 0.6 ? 2 : m < 1.5 ? 5 : 10;
}
export const sn = v => st.snap ? r3(Math.round(v / curGrid()) * curGrid()) : Math.round(v * 100) / 100;
export const axisIdx = n => { const a = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)]; return a[0] >= a[1] && a[0] >= a[2] ? 0 : a[1] >= a[2] ? 1 : 2; };
export function axisN(n) { const k = axisIdx(n), v = new THREE.Vector3(); v.setComponent(k, Math.sign(n.getComponent(k)) || 1); return v; }
export function snapPt(p, n) { const k = axisIdx(n); return p.toArray().map((v, i) => i === k ? r3(v) : sn(v)); }
// centre for a part of extent e placed against the hit face (sink = push it into the face, for holes)
export function placeCenter(hit, e, sink) {
  const q = snapPt(hit.point, hit.n), k = axisIdx(hit.n), sg = Math.sign(hit.n.getComponent(k)) || 1;
  q[k] = r3(q[k] + sg * (sink ? -e[k] / 2 : e[k] / 2)); return q;
}
