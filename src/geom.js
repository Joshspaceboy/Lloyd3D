// geom: pure geometry. Part -> three.js geometry, hole cutting, export unions, overhang detection.
// Takes parts as arguments; never reads the model directly and keeps only a cache.
// Engine: Manifold (WebAssembly, always-watertight booleans). three-bvh-csg is kept only as a fallback
// if Manifold fails to load or rejects a shape.
import * as THREE from 'three';
import { Brush, Evaluator, SUBTRACTION } from 'three-bvh-csg';
import ManifoldModule from 'manifold-3d/manifold.js';
import manifoldWasm from 'manifold-3d/manifold.wasm';
import { mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bbox, overlap, polyOf, rotMat } from './model.js';

const V3 = THREE.Vector3;
const segs = d => Math.max(24, Math.min(96, Math.round(d * 0.75) * 4));

// geometry of one primitive part, in world space; grow enlarges it slightly (used for cutters)
export function geoOf(p, grow = 0) {
  let g;
  if (p.type === 'poly') g = polyGeo(p.v, p.f, grow);
  else if (p.type === 'box') g = new THREE.BoxGeometry(p.s[0] + grow, p.s[1] + grow, p.s[2] + grow);
  else {
    // prisms: an n-sided cylinder with flat faces; cylinders: smooth with enough segments for printing
    g = new THREE.CylinderGeometry(p.d / 2 + grow / 2, p.d / 2 + grow / 2, p.h + grow, p.type === 'prism' ? p.sides : segs(p.d));
    if (p.type === 'prism') { g = g.toNonIndexed(); g.computeVertexNormals(); }
    if (p.axis === 'x') g.rotateZ(Math.PI / 2); else if (p.axis === 'z') g.rotateX(Math.PI / 2);
  }
  turn(g, p); g.translate(p.p[0], p.p[1], p.p[2]); return g;
}

// an editable solid's faces as flat-shaded triangles (each face fanned from its first corner), around the origin;
// grow enlarges it slightly about its centre
function polyGeo(v, f, grow = 0) {
  const m = Math.max(1e-6, ...v.flat().map(Math.abs)), s = 1 + grow / (2 * m), pos = [];
  for (const loop of f) for (let i = 1; i + 1 < loop.length; i++) for (const j of [loop[0], loop[i], loop[i + 1]]) pos.push(v[j][0] * s, v[j][1] * s, v[j][2] * s);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g;
}
// geometry for picking components: the uncut part's triangles, and faceOf[triangle] = the face it belongs to
// (cylinders: 0 low cap, 1 high cap, 2 side)
export function pickGeo(p) {
  if (p.type === 'cyl') {
    const g = new THREE.CylinderGeometry(p.d / 2, p.d / 2, p.h, segs(p.d)), faceOf = new Int32Array(g.index.count / 3);
    for (const gr of g.groups) for (let t = gr.start / 3; t < (gr.start + gr.count) / 3; t++) faceOf[t] = [2, 1, 0][gr.materialIndex];
    if (p.axis === 'x') g.rotateZ(Math.PI / 2); else if (p.axis === 'z') g.rotateX(Math.PI / 2);
    turn(g, p); g.translate(p.p[0], p.p[1], p.p[2]); return { geo: g, faceOf };
  }
  const P = polyOf(p), g = polyGeo(P.v, P.f), faceOf = [];
  P.f.forEach((loop, fi) => { for (let i = 1; i + 1 < loop.length; i++) faceOf.push(fi); });
  g.translate(p.p[0], p.p[1], p.p[2]); return { geo: g, faceOf };
}

// apply a part's rot (model.js) to geometry built around the origin
function turn(g, p) { if (!p.rot) return; const m = rotMat(p.rot); g.applyMatrix4(new THREE.Matrix4().set(m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, 0, 0, 0, 1)); }

const ev = new Evaluator(); ev.useGroups = false;
const cache = new Map(); // part id -> { key, geo, edges }

/* Manifold engine. Every Manifold and Mesh object lives in WebAssembly memory and must be .delete()d. */
let M = null; // the loaded Manifold module, or null (fallback engine in use)
export async function initEngine() {
  try { const mod = await ManifoldModule({ wasmBinary: manifoldWasm, locateFile: () => 'manifold.wasm' }); mod.setup(); M = mod; }
  catch (e) { console.warn('Manifold failed to load; using the fallback engine', e); M = null; }
  return !!M;
}
export const engineName = () => M ? 'Manifold' : 'fallback';
// three.js geometry -> Manifold (vertices welded so the mesh is closed)
function toManifold(g) {
  const w = g.clone(); w.deleteAttribute('normal'); w.deleteAttribute('uv');
  const m = mergeVertices(w); w.dispose();
  const mesh = new M.Mesh({ numProp: 3, vertProperties: new Float32Array(m.attributes.position.array), triVerts: new Uint32Array(m.index.array) });
  m.dispose(); return new M.Manifold(mesh);
}
// Manifold -> non-indexed three.js geometry; normals smooth on curves, sharp on edges over 30°
function fromManifold(man) {
  const mesh = man.getMesh(), g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(mesh.vertProperties), 3)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(mesh.triVerts), 1));
  const out = toCreasedNormals(g, Math.PI / 6); g.dispose(); return out;
}
function cutWithManifold(p, hs) {
  const keep = []; const track = o => (keep.push(o), o);
  try {
    let a = track(toManifold(geoOf(p)));
    if (hs.length) { const cutters = M.Manifold.union(hs.map(h => track(toManifold(geoOf(h, 0.02))))); track(cutters); a = track(a.subtract(cutters)); }
    if (a.status && a.status() !== 'NoError' && a.status().value !== 0) throw new Error('Manifold status ' + a.status());
    return fromManifold(a);
  } finally { keep.forEach(o => o.delete()); }
}
function cutWithFallback(p, hs) {
  let a = new Brush(geoOf(p)); a.updateMatrixWorld();
  if (!hs.length) return a.geometry.toNonIndexed();
  for (const h of hs) { const b = new Brush(geoOf(h, 0.02)); b.updateMatrixWorld(); try { a = ev.evaluate(a, b, SUBTRACTION); } catch (e) { console.warn('CSG failed', e); } }
  return a.geometry;
}
// merge several solid geometries into one watertight shell (for export); falls back to plain concatenation
export function unionGeometries(geos) {
  if (!M || geos.length < 2) return null;
  const keep = []; const track = o => (keep.push(o), o);
  try { return fromManifold(track(M.Manifold.union(geos.map(g => track(toManifold(g)))))); }
  catch (e) { console.warn('Union failed; exporting separate shells', e); return null; }
  finally { keep.forEach(o => o.delete()); }
}

// merge coloured solids (items { geo, slots (per triangle) or slot }) into one watertight shell that keeps each
// triangle's slot: every input carries its own mesh ID and per-triangle face IDs through the union. Null if impossible.
export function unionColoured(items) {
  if (!M || !items.length) return null;
  const keep = []; const track = o => (keep.push(o), o);
  try {
    const first = M.Manifold.reserveIDs(items.length);
    const mans = items.map((it, i) => {
      const w = it.geo.clone(); w.deleteAttribute('normal'); w.deleteAttribute('uv'); w.deleteAttribute('color');
      const m = mergeVertices(w); w.dispose(); const nt = m.index.count / 3;
      const mesh = new M.Mesh({ numProp: 3, vertProperties: new Float32Array(m.attributes.position.array), triVerts: new Uint32Array(m.index.array),
        runIndex: new Uint32Array([0, nt * 3]), runOriginalID: new Uint32Array([first + i]), faceID: Uint32Array.from({ length: nt }, (_, k) => k) });
      m.dispose(); return track(new M.Manifold(mesh));
    });
    const u = track(M.Manifold.union(mans)), mesh = u.getMesh(), nt = mesh.triVerts.length / 3, slots = new Uint8Array(nt);
    for (let r = 0; r < mesh.runOriginalID.length; r++) {
      const it = items[mesh.runOriginalID[r] - first];
      for (let t = mesh.runIndex[r] / 3; t < mesh.runIndex[r + 1] / 3; t++) slots[t] = !it ? 0 : it.slots ? it.slots[mesh.faceID[t]] ?? it.slot : it.slot;
    }
    const pos = new Float32Array(nt * 9), vp = mesh.vertProperties, np = mesh.numProp;
    for (let t = 0; t < nt; t++) for (let j = 0; j < 3; j++) { const v = mesh.triVerts[t * 3 + j]; pos.set([vp[v * np], vp[v * np + 1], vp[v * np + 2]], t * 9 + j * 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return { geo: g, slots };
  } catch (e) { console.warn('Coloured union failed; exporting parts separately', e); return null; }
  finally { keep.forEach(o => o.delete()); }
}

// a solid part with every overlapping hole cut out; cached until the part or its holes change
export function solidGeo(p, holes) {
  const bb = bbox(p), hs = holes.filter(h => overlap(bb, bbox(h)));
  const shapeKey = q => [q.type, q.p, q.s, q.d, q.h, q.axis, q.sides, q.v, q.f, q.rot];
  const key = JSON.stringify([shapeKey(p), hs.map(shapeKey), !!M]);
  const c = cache.get(p.id); if (c && c.key === key) return c;
  let geo = null;
  if (M) { try { geo = cutWithManifold(p, hs); } catch (e) { console.warn('Manifold rejected a shape; using the fallback engine for it', e); } }
  if (!geo) geo = cutWithFallback(p, hs);
  geo.computeBoundingBox(); geo.computeBoundingSphere();
  if (c) { c.geo.dispose(); c.edges.dispose(); }
  // edges come from the cut surface, so a carved chunk or hole doesn't leave the old outline behind
  const entry = { key, geo, edges: new THREE.EdgesGeometry(geo, 25) };
  cache.set(p.id, entry); return entry;
}
export const cachedGeo = id => cache.get(id);
// drop cache entries for parts that are gone or are no longer solid
export function pruneCache(keepIds) {
  for (const id of [...cache.keys()]) if (!keepIds.has(id)) { const c = cache.get(id); c.geo.dispose(); c.edges.dispose(); cache.delete(id); }
}

function supported(a, b, c, boxes) {
  const x = (a.x + b.x + c.x) / 3, y = (a.y + b.y + c.y) / 3, z = (a.z + b.z + c.z) / 3;
  return boxes.some(bb => Math.abs(bb.max[1] - y) < 0.05 && x >= bb.min[0] && x <= bb.max[0] && z >= bb.min[2] && z <= bb.max[2]);
}
// downward faces steeper than 45° that sit above the bed and rest on nothing
export function overhangGeo(g, boxes) {
  const pos = g.attributes.position, out = [], a = new V3(), b = new V3(), c = new V3(), n = new V3(), t = new V3();
  for (let i = 0; i + 2 < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
    n.subVectors(b, a).cross(t.subVectors(c, a)); if (n.lengthSq() < 1e-12) continue; n.normalize();
    if (n.y < -0.7072 && Math.min(a.y, b.y, c.y) > 0.3 && !supported(a, b, c, boxes)) for (const v of [a, b, c]) out.push(v.x + n.x * 0.03, v.y + n.y * 0.03, v.z + n.z * 0.03);
  }
  if (!out.length) return null;
  const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.Float32BufferAttribute(out, 3)); return g2;
}
