// walk: walking mode for the fly view, like Minecraft creative. Gravity, jumping and collision with the model;
// double-tap Space to fly (Space up, Shift down) and again to drop; double-tap W to sprint; Shift sneaks.
// The player is a capsule sized by the player scale (st.scale) and the eye is the fly camera (fly.pos).
// Collision uses the drawn solids (holes already cut, hidden parts left out) and the floor at height 0.
// Reads the model's meshes from view.js; never changes the model.
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { st, fly, walker } from './state.js';
import { pickables, modelVersion } from './view.js';
import { twinIds, kids } from './model.js';
import { setScale, setView } from './camera.js';
import { emit } from './events.js';

const V3 = THREE.Vector3;
// sizes in blocks; one block is B mm at player scale 1 (so at scale 1 the player is 18 mm tall)
const B = 10, H = 1.8, R = 0.3, EYE = 1.62, STEP = 0.6;
const SPEED = { walk: 4.3, sprint: 5.6, sneak: 1.3, fly: 10.9, flySprint: 21.8 }, G = 32, JUMP = 8.4, TERMINAL = 78;
const shiftDown = keys => keys.has('ShiftLeft') || keys.has('ShiftRight');

/* collider: one BVH of every drawn solid, rebuilt when the model changes. A carried part (and its twins and holes)
   is left out so it doesn't shove you around. */
let bvh = null, bvhKey = '';
function collider() {
  const key = st.held ? 'held' + st.held.id : 'v' + modelVersion; if (key === bvhKey) return bvh; bvhKey = key;
  const skip = new Set(); if (st.held) [st.held.id, ...twinIds(st.held.id)].forEach(id => { skip.add(id); kids(id).forEach(k => skip.add(k.id)); });
  const arrays = [];
  for (const m of pickables) {
    if (m.userData.hole || skip.has(m.userData.pid)) continue;
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry; arrays.push(g.attributes.position.array); if (g !== m.geometry) g.dispose();
  }
  if (bvh) bvh.geometry.dispose(); bvh = null;
  const n = arrays.reduce((s, a) => s + a.length, 0); if (!n) return null;
  const pos = new Float32Array(n); let o = 0; for (const a of arrays) { pos.set(a, o); o += a.length; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  bvh = new MeshBVH(g); return bvh;
}

/* capsule tests. f = feet position, s = player scale */
const seg = new THREE.Line3(), box = new THREE.Box3(), tp = new V3(), cp = new V3(), dir = new V3();
function setCapsule(f, s) { const r = R * B * s; seg.start.set(f.x, f.y + r, f.z); seg.end.set(f.x, f.y + H * B * s - r, f.z); return r; }
function capsuleBox(r) { box.makeEmpty(); box.expandByPoint(seg.start); box.expandByPoint(seg.end); box.min.addScalar(-r); box.max.addScalar(r); }
// how far the capsule must move to stop overlapping the model and the floor
function resolve(f, s) {
  const r = setCapsule(f, s), c = collider();
  if (c) for (let it = 0; it < 3; it++) {
    capsuleBox(r); let hit = false;
    c.shapecast({
      intersectsBounds: b => b.intersectsBox(box),
      intersectsTriangle: tri => {
        const d = tri.closestPointToSegment(seg, tp, cp); if (d >= r) return false;
        dir.subVectors(cp, tp); if (dir.lengthSq() < 1e-12) tri.getNormal(dir); else dir.normalize();
        seg.start.addScaledVector(dir, r - d); seg.end.addScaledVector(dir, r - d); hit = true; return false;
      }
    });
    if (!hit) break;
  }
  const out = new V3(seg.start.x - f.x, seg.start.y - r - f.y, seg.start.z - f.z);
  if (f.y + out.y < 0) out.y = -f.y; // the floor
  return out;
}
// true when a player of scale s fits with its feet at f
function fits(f, s) {
  const r = setCapsule(f, s), c = collider(); if (!c) return true; capsuleBox(r);
  return !c.shapecast({ intersectsBounds: b => b.intersectsBox(box), intersectsTriangle: tri => tri.closestPointToSegment(seg, tp, cp) < r * 0.98 });
}
// if the middle of the body is inside a solid (a part landed on you), the height to pop up to, else null.
// Counts surface crossings straight up: an odd count means inside (the solids are watertight).
const up = new THREE.Ray(), UP = new V3(0, 1, 0);
function popHeight(f, s) {
  const c = collider(); if (!c) return null;
  up.origin.set(f.x, f.y + H * B * s / 2, f.z); up.direction.copy(UP);
  const ys = c.raycast(up, THREE.DoubleSide).map(h => h.point.y).sort((a, b) => a - b);
  const crossings = ys.filter((y, i) => i === 0 || y - ys[i - 1] > 1e-5); // a hit on an edge shared by two triangles counts once
  return crossings.length % 2 ? crossings.at(-1) : null;
}

// the height of the surface straight below f, if it is between y0 and f.y (for stepping up onto a ledge)
const down = new THREE.Ray(), DOWN = new V3(0, -1, 0);
function groundBelow(f, y0) {
  const c = collider(); if (!c) return null; down.origin.copy(f); down.direction.copy(DOWN);
  const h = c.raycastFirst(down, THREE.DoubleSide); return h && h.point.y >= y0 - 1e-6 && h.point.y <= f.y ? h.point.y : null;
}
const feetOf = () => new V3(fly.pos.x, fly.pos.y - EYE * B * st.scale, fly.pos.z);
const flat = v => Math.hypot(v.x, v.z);

// one frame of walking (called from the frame loop while walking in the fly view)
export function stepWalk(dt, keys) {
  const s = st.scale, b = B * s, feet = feetOf();
  const pop = popHeight(feet, s); if (pop !== null) { feet.y = pop; walker.vel.set(0, 0, 0); }
  const fw = new V3(-Math.sin(fly.yaw), 0, -Math.cos(fly.yaw)), rt = new V3(Math.cos(fly.yaw), 0, -Math.sin(fly.yaw)), m = new V3();
  if (keys.has('KeyW')) m.add(fw); if (keys.has('KeyS')) m.sub(fw); if (keys.has('KeyD')) m.add(rt); if (keys.has('KeyA')) m.sub(rt);
  if (!keys.has('KeyW')) walker.sprint = false;
  const sneak = !walker.flying && shiftDown(keys);
  const sp = walker.flying ? (walker.sprint ? SPEED.flySprint : SPEED.fly) : sneak ? SPEED.sneak : walker.sprint ? SPEED.sprint : SPEED.walk;
  if (m.lengthSq()) m.normalize().multiplyScalar(sp * b);
  walker.vel.x = m.x; walker.vel.z = m.z;
  if (walker.flying) walker.vel.y = ((keys.has('Space') ? 1 : 0) - (shiftDown(keys) ? 1 : 0)) * SPEED.fly * b;
  else {
    if (walker.grounded && keys.has('Space')) { walker.vel.y = JUMP * b; walker.grounded = false; }
    walker.vel.y = Math.max(-TERMINAL * b, walker.vel.y - G * b * dt);
  }
  // move in small steps so fast moves can't pass through thin walls
  const move = walker.vel.clone().multiplyScalar(dt), n = Math.min(16, Math.max(1, Math.ceil(move.length() / (R * b * 0.5))));
  let grounded = false;
  for (let i = 0; i < n; i++) {
    const want = move.clone().divideScalar(n), start = feet.clone();
    feet.add(want); let out = resolve(feet, s);
    // walking into a ledge up to 0.6 blocks high steps up onto it
    if (!walker.flying && walker.grounded && flat(want) > 0) {
      const gain = p => ((p.x - start.x) * want.x + (p.z - start.z) * want.z) / (want.x * want.x + want.z * want.z);
      const got = gain(feet.clone().add(out));
      if (got < 0.5) {
        const hi = start.clone(); hi.y += STEP * b;
        if (fits(hi, s)) {
          hi.x += want.x; hi.z += want.z; hi.add(resolve(hi, s));
          if (gain(hi) > got + 0.1) { const y = groundBelow(hi, start.y); if (y !== null) hi.y = y; feet.copy(hi); out = resolve(feet, s); }
        }
      }
    }
    feet.add(out);
    if (out.y > 1e-9 && out.y >= 0.5 * out.length()) { grounded = true; if (walker.vel.y < 0) walker.vel.y = 0; }
    if (out.y < -1e-9 && walker.vel.y > 0) walker.vel.y = 0; // bumped your head
    if (feet.y <= 1e-9) { grounded = true; if (walker.vel.y < 0) walker.vel.y = 0; }
  }
  walker.grounded = grounded;
  if (walker.flying && grounded && move.y < 0) { walker.flying = false; emit('ui'); } // flying down onto the ground lands
  fly.pos.set(feet.x, feet.y + EYE * b, feet.z);
}

// walk mode on or off (turning it on switches to the fly view); you start falling from where you are
export function setWalk(on) {
  walker.on = !!on; walker.flying = false; walker.sprint = false; walker.grounded = false; walker.vel.set(0, 0, 0);
  if (on && st.view !== 'fly') setView('fly');
  emit('ui');
}
// Space pressed (not a key repeat): a double tap switches flying
let lastSpace = 0, lastW = 0;
export function walkKey(code) {
  const now = performance.now();
  if (code === 'Space') { if (now - lastSpace < 300) { walker.flying = !walker.flying; walker.vel.y = 0; lastSpace = 0; emit('ui'); } else lastSpace = now; }
  if (code === 'KeyW') { if (now - lastW < 300) walker.sprint = true; lastW = now; }
}
// scroll in walk mode: resize about your feet. Growing is refused when the bigger body wouldn't fit.
let lastNoRoom = 0;
export function walkScale(f) {
  const ns = Math.min(40, Math.max(0.02, st.scale * f)), feet = feetOf();
  if (ns > st.scale && !fits(feet, ns)) {
    if (performance.now() - lastNoRoom > 1500) { lastNoRoom = performance.now(); emit('toast', 'No room to grow here'); }
    return;
  }
  setScale(ns, feet);
}
