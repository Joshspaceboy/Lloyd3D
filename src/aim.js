// aim: pointer state and the aim ray. cast() returns the hit the active tool works on.
import * as THREE from 'three';
import { st } from './state.js';
import { canvas, pickables, gizmoPickables } from './view.js';
import { cam, reach } from './camera.js';
import { axisN } from './grid.js';

const V3 = THREE.Vector3;
// locked = mouse-look active; lockOk = browser allows it; mouse = cursor position on the canvas, or null
export const pointer = { locked: false, lockOk: true, mouse: null };
const ndc = new THREE.Vector2(), ray = new THREE.Raycaster();

function aimNDC() {
  if (pointer.locked) { ndc.set(0, 0); return true; }
  const m = pointer.mouse; if (!m) return false;
  ndc.set(m.x / canvas.clientWidth * 2 - 1, -(m.y / canvas.clientHeight) * 2 + 1); return true;
}
// opts.holes: include hole ghosts; opts.exclude: Set of part ids to ignore
// hit = { point, n (axis-aligned normal), pid (part id or null), floor (true when it hit the work plane) }
export function cast(opts = {}) {
  if (!aimNDC()) return null;
  ray.setFromCamera(ndc, cam());
  ray.far = st.view === 'fly' ? reach() : Infinity;
  const list = pickables.filter(m => (opts.holes || !m.userData.hole) && !(opts.exclude && opts.exclude.has(m.userData.pid)));
  const hits = ray.intersectObjects(list, false);
  if (hits.length) { const h = hits[0]; return { point: h.point.clone(), n: axisN(h.face.normal), pid: h.object.userData.pid, floor: false }; }
  const nrm = st.view === 'front' ? new V3(0, 0, 1) : st.view === 'right' ? new V3(1, 0, 0) : new V3(0, 1, 0);
  const p = new V3();
  if (ray.ray.intersectPlane(new THREE.Plane(nrm, 0), p) && p.distanceTo(ray.ray.origin) <= ray.far) return { point: p, n: nrm, pid: null, floor: true };
  return null;
}

// the gizmo handle under the aim: { key: 'x'|'y'|'z' (printer axis), dir: world direction } or null
export function castGizmo() {
  const list = gizmoPickables(); if (!list.length || !aimNDC()) return null;
  ray.setFromCamera(ndc, cam());
  const hits = ray.intersectObjects(list, false); if (!hits.length) return null;
  const h = hits[0].object.userData.gizmo; return { key: h.userData.key, dir: h.userData.dir.clone(), kind: h.userData.kind || 'move', axis: h.userData.axis };
}
// position along a line (origin, unit dir) closest to the aim ray; null when they are parallel
export function aimAlong(origin, dir) {
  if (!aimNDC()) return null;
  ray.setFromCamera(ndc, cam());
  const R = ray.ray, w0 = origin.clone().sub(R.origin), b = dir.dot(R.direction), d = dir.dot(w0), e = R.direction.dot(w0), den = 1 - b * b;
  if (Math.abs(den) < 1e-6) return null;
  return (b * e - d) / den;
}
