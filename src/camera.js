// camera: fly camera, ortho views, player scale, framing and resizing.
import * as THREE from 'three';
import { doc, bbox, plateOf, plateOffset } from './model.js';
import { st, fly, oc, walker } from './state.js';
import { canvas, renderer, persp, ortho, invalidateGhost, invalidateGrid } from './view.js';
import { emit } from './events.js';

const V3 = THREE.Vector3;
export const cam = () => st.view === 'fly' ? persp : ortho;
export const reach = () => 900 * st.scale;

// working on another build plate: the camera goes along with it (by the plates' distance apart)
export function shiftCamera(d) { fly.pos.add(new V3(...d)); oc.c.add(new V3(...d)); }
export function lookAtFly(t) {
  const d = t.clone().sub(fly.pos);
  fly.yaw = Math.atan2(-d.x, -d.z);
  fly.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
}
lookAtFly(new V3(0, 15, 0));

export function applyFlyCam() {
  persp.position.copy(fly.pos); persp.rotation.set(fly.pitch, fly.yaw, 0);
  const near = Math.max(0.002, 0.05 * st.scale), far = Math.max(4000, 60000 * st.scale);
  if (persp.near !== near || persp.far !== far) { persp.near = near; persp.far = far; persp.updateProjectionMatrix(); }
}
const VDIR = { top: [0, 1, 0], front: [0, 0, 1], right: [1, 0, 0] }, VUP = { top: [0, 0, -1], front: [0, 1, 0], right: [0, 1, 0] };
export function applyOrtho() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  ortho.left = -w / 2 * oc.mpp; ortho.right = w / 2 * oc.mpp; ortho.top = h / 2 * oc.mpp; ortho.bottom = -h / 2 * oc.mpp;
  ortho.position.copy(oc.c).addScaledVector(new V3(...VDIR[st.view]), 5000);
  ortho.up.set(...VUP[st.view]); ortho.lookAt(oc.c); ortho.updateProjectionMatrix(); ortho.updateMatrixWorld();
}
function modelBox() {
  const b = new THREE.Box3();
  for (const p of doc.parts) { if (doc.plates > 1 && plateOf(p) !== st.plate) continue; const bb = bbox(p); b.expandByPoint(new V3(...bb.min)); b.expandByPoint(new V3(...bb.max)); } // the plate being worked on
  const o = plateOffset(st.plate); if (b.isEmpty()) b.set(new V3(o[0] - 30, 0, o[2] - 30), new V3(o[0] + 30, 20, o[2] + 30)); return b;
}
export function frame() {
  const b = modelBox(), c = b.getCenter(new V3()), sz = Math.max(20, b.getSize(new V3()).length());
  if (st.view === 'fly') { fly.pos.copy(c).addScaledVector(new V3(0.62, 0.48, 0.78).normalize(), sz * 1.25); lookAtFly(c); setScale(Math.min(40, Math.max(0.05, sz / 90)), null); }
  else { oc.c.copy(c); oc.mpp = sz * 1.3 / Math.min(canvas.clientWidth, canvas.clientHeight); }
}
// change player scale; pivot = world point to zoom toward (or null)
export function setScale(s, pivot) {
  s = Math.min(40, Math.max(0.02, s)); const f = s / st.scale;
  if (pivot && st.view === 'fly') fly.pos.sub(pivot).multiplyScalar(f).add(pivot);
  st.scale = s; invalidateGhost(); invalidateGrid();
}
export function setView(v) {
  if (v === st.view) return;
  emit('beforeview');
  const was = st.view; st.view = v;
  if (v !== 'fly' && was === 'fly') frame();
  invalidateGhost(); invalidateGrid(); st.measure = [];
  emit('view');
}
const right = () => new V3().setFromMatrixColumn(ortho.matrixWorld, 0), up = () => new V3().setFromMatrixColumn(ortho.matrixWorld, 1);
export function panOrtho(dx, dy) { oc.c.addScaledVector(right(), -dx * oc.mpp).addScaledVector(up(), dy * oc.mpp); }
// zoom by factor f, keeping the point under the mouse fixed
export function zoomOrtho(f, mouse) {
  const old = oc.mpp, nw = Math.min(20, Math.max(0.004, old * f)); oc.mpp = nw;
  if (mouse) { const sx = mouse.x - canvas.clientWidth / 2, sy = mouse.y - canvas.clientHeight / 2; oc.c.addScaledVector(right(), sx * (old - nw)).addScaledVector(up(), -sy * (old - nw)); }
  invalidateGhost(); invalidateGrid();
}
export function stepOrtho(f) { oc.mpp = Math.min(20, Math.max(0.004, oc.mpp * f)); }
export function look(dx, dy, sens) { fly.yaw -= dx * sens; fly.pitch = Math.max(-1.55, Math.min(1.55, fly.pitch - dy * sens)); }

// move the camera from held keys (a Set of KeyboardEvent.code); in walk mode walk.js moves it instead
export function moveCamera(dt, keys) {
  if (st.view === 'fly' && walker.on) applyFlyCam();
  else if (st.view === 'fly') {
    const sp = 90 * st.scale * dt, f = new V3(-Math.sin(fly.yaw), 0, -Math.cos(fly.yaw)), r = new V3(Math.cos(fly.yaw), 0, -Math.sin(fly.yaw)), m = new V3();
    if (keys.has('KeyW')) m.add(f); if (keys.has('KeyS')) m.sub(f); if (keys.has('KeyD')) m.add(r); if (keys.has('KeyA')) m.sub(r);
    if (keys.has('Space')) m.y += 1; if (keys.has('ShiftLeft') || keys.has('ShiftRight')) m.y -= 1;
    if (m.lengthSq()) fly.pos.addScaledVector(m.normalize(), sp);
    applyFlyCam();
  } else {
    const sp = 500 * oc.mpp * dt;
    if (keys.has('KeyW')) oc.c.addScaledVector(up(), sp); if (keys.has('KeyS')) oc.c.addScaledVector(up(), -sp);
    if (keys.has('KeyD')) oc.c.addScaledVector(right(), sp); if (keys.has('KeyA')) oc.c.addScaledVector(right(), -sp);
    applyOrtho();
  }
}
export function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight; renderer.setSize(w, h, false);
  persp.aspect = w / Math.max(1, h); persp.updateProjectionMatrix(); if (st.view !== 'fly') applyOrtho();
}
