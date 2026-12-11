// aim: pointer state and the aim ray. cast() returns the hit the active tool works on.
import * as THREE from 'three';
import { st } from './state.js';
import { canvas, pickables, gizmoPickables, handles, wallHit, refHit } from './view.js';
import { cam, reach } from './camera.js';
import { axisN } from './grid.js';
import { partById, polyOf, CAPPED, compPts, POINTED, pointsOf } from './model.js';
import { pickGeo } from './geom.js';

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
// hit = { point, n (axis-aligned normal), nn (the true surface normal), pid (part id or null), floor (true when it hit the work plane) }
export function cast(opts = {}) {
  if (!aimNDC()) return null;
  ray.setFromCamera(ndc, cam());
  ray.far = st.view === 'fly' ? reach() : Infinity;
  const list = pickables.filter(m => (opts.holes || !m.userData.hole) && !(opts.exclude && opts.exclude.has(m.userData.pid)));
  const hits = ray.intersectObjects(list, false), wall = wallHit(ray.ray), pic = refHit(ray.ray);
  // a build wall in front of every part: build against it (it is a surface, not a part)
  if (wall && wall.distance <= ray.far && (!hits.length || wall.distance < hits[0].distance) && (!pic || wall.distance <= pic.distance)) return { point: wall.point, n: wall.n, nn: wall.n.clone(), pid: null, floor: false, wall: true };
  // a reference image in front of every part: trace on it the same way
  if (pic && pic.distance <= ray.far && (!hits.length || pic.distance < hits[0].distance)) return { point: pic.point, n: pic.n, nn: pic.n.clone(), pid: null, floor: false, wall: true, ref: pic.ref };
  if (hits.length) { const h = hits[0]; return { point: h.point.clone(), n: axisN(h.face.normal), nn: h.face.normal.clone().normalize(), fi: h.faceIndex, pid: h.object.userData.pid, floor: false }; }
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
// the Scale tool handle under the aim (view.handles), or null: its userData { key, k, sg, corner }
export function castHandle() {
  if (!handles.visible || !aimNDC()) return null;
  ray.setFromCamera(ndc, cam());
  const hits = ray.intersectObjects(handles.children, false); return hits.length ? hits[0].object.userData : null;
}
// position along a line (origin, unit dir) closest to the aim ray; null when they are parallel
export function aimAlong(origin, dir) {
  if (!aimNDC()) return null;
  ray.setFromCamera(ndc, cam());
  const R = ray.ray, w0 = origin.clone().sub(R.origin), b = dir.dot(R.direction), d = dir.dot(w0), e = R.direction.dot(w0), den = 1 - b * b;
  if (Math.abs(den) < 1e-6) return null;
  return (b * e - d) / den;
}

// where the aim ray crosses the plane through point o with normal n (arrays), as [x, y, z]; null when it runs along it
// or the plane is behind
export function aimOnPlane(o, n) {
  if (!aimNDC()) return null;
  ray.setFromCamera(ndc, cam());
  const N = new V3(...n), p = new V3(), pl = new THREE.Plane().setFromNormalAndCoplanarPoint(N, new V3(...o));
  return ray.ray.intersectPlane(pl, p) ? p.toArray() : null;
}
// canvas pixel position [x, y, depth] of a world point (depth > 1 = behind the camera), and of the aim (the cursor, or the centre in mouse-look)
export function toScreen(w) { const v = new THREE.Vector3(...w).project(cam()); return [(v.x + 1) / 2 * canvas.clientWidth, (1 - v.y) / 2 * canvas.clientHeight, v.z]; }
export const aimPx = () => pointer.locked ? [canvas.clientWidth / 2, canvas.clientHeight / 2] : pointer.mouse ? [pointer.mouse.x, pointer.mouse.y] : null;
// distance from screen point m to the segment a-b
function segDist(m, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((m[0] - a[0]) * dx + (m[1] - a[1]) * dy) / L)) : 0; return Math.hypot(m[0] - a[0] - t * dx, m[1] - a[1] - t * dy); }
// the component under the aim: { hit, comp } (comp null when the aim isn't on a part). The face under the aim wins
// unless one of its corners (10 px) or edges (7 px) is right under the cursor (facesOnly: always the face).
const pickMesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
let pickKey = '', pickFaces = [];
export function castComp(opts = {}, facesOnly = false) {
  const hit = cast(opts), p = hit && hit.pid ? partById(hit.pid) : null; if (!p) return { hit, comp: null };
  if (POINTED.includes(p.type)) { // a line's or model's points (within 12 px of the cursor); elsewhere on it, the whole part
    const m = aimPx(); let best = null, bd = 12;
    if (m) pointsOf(p).forEach((w, i) => { const q = compPts(p, { k: 'v', i }), s = toScreen(q.pts[0]), d = Math.hypot(s[0] - m[0], s[1] - m[1]); if (s[2] < 1 && d < bd) { bd = d; best = { pid: p.id, k: 'v', i }; } });
    return { hit, comp: best };
  }
  const key = JSON.stringify(p, (k, v) => k === 'paint' ? undefined : v); // paint doesn't change faces (and can be large)
  if (key !== pickKey) { pickKey = key; pickMesh.geometry.dispose(); const g = pickGeo(p); pickMesh.geometry = g ? g.geo : new THREE.BufferGeometry(); pickFaces = g ? g.faceOf : null; }
  if (!pickFaces) return { hit, comp: null }; // a smooth shape: no faces, edges or corners to pick
  const h = ray.intersectObject(pickMesh, false)[0]; if (!h) return { hit, comp: null };
  const fi = pickFaces[h.faceIndex], m = aimPx();
  if (!CAPPED.includes(p.type) && m && !facesOnly) {
    const P = polyOf(p), loop = P.f[fi], scr = loop.map(i => toScreen(P.v[i].map((x, j) => x + p.p[j])));
    let best = null, bd = 10;
    loop.forEach((vi, j) => { const d = Math.hypot(scr[j][0] - m[0], scr[j][1] - m[1]); if (d < bd) { bd = d; best = { pid: p.id, k: 'v', i: vi }; } });
    if (!best) { bd = 7; loop.forEach((vi, j) => { const j2 = (j + 1) % loop.length, d = segDist(m, scr[j], scr[j2]); if (d < bd) { bd = d; best = { pid: p.id, k: 'e', i: [vi, loop[j2]].sort((a, b) => a - b) }; } }); }
    if (best) return { hit, comp: best };
  }
  return { hit, comp: { pid: p.id, k: 'f', i: fi } };
}
