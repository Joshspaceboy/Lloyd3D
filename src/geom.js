// geom: pure geometry. Part -> three.js geometry, hole cutting (CSG), overhang detection.
// Takes parts as arguments; never reads the model directly and keeps only a cache.
import * as THREE from 'three';
import { Brush, Evaluator, SUBTRACTION } from 'three-bvh-csg';
import { bbox, overlap } from './model.js';

const V3 = THREE.Vector3;
const segs = d => Math.max(24, Math.min(96, Math.round(d * 0.75) * 4));

// geometry of one primitive part, in world space; grow enlarges it slightly (used for cutters)
export function geoOf(p, grow = 0) {
  let g;
  if (p.type === 'box') g = new THREE.BoxGeometry(p.s[0] + grow, p.s[1] + grow, p.s[2] + grow);
  else {
    // prisms: an n-sided cylinder with flat faces; cylinders: smooth with enough segments for printing
    g = new THREE.CylinderGeometry(p.d / 2 + grow / 2, p.d / 2 + grow / 2, p.h + grow, p.type === 'prism' ? p.sides : segs(p.d));
    if (p.type === 'prism') { g = g.toNonIndexed(); g.computeVertexNormals(); }
    if (p.axis === 'x') g.rotateZ(Math.PI / 2); else if (p.axis === 'z') g.rotateX(Math.PI / 2);
  }
  g.translate(p.p[0], p.p[1], p.p[2]); return g;
}

const ev = new Evaluator(); ev.useGroups = false;
const cache = new Map(); // part id -> { key, geo, edges }

// a solid part with every overlapping hole cut out; cached until the part or its holes change
export function solidGeo(p, holes) {
  const bb = bbox(p), hs = holes.filter(h => overlap(bb, bbox(h)));
  const key = JSON.stringify([p.type, p.p, p.s, p.d, p.h, p.axis, hs.map(h => [h.type, h.p, h.s, h.d, h.h, h.axis])]);
  const c = cache.get(p.id); if (c && c.key === key) return c;
  let a = new Brush(geoOf(p)); a.updateMatrixWorld();
  let geo;
  if (!hs.length) geo = a.geometry.toNonIndexed();
  else {
    for (const h of hs) { const b = new Brush(geoOf(h, 0.02)); b.updateMatrixWorld(); try { a = ev.evaluate(a, b, SUBTRACTION); } catch (e) { console.warn('CSG failed', e); } }
    geo = a.geometry;
  }
  geo.computeBoundingBox(); geo.computeBoundingSphere();
  if (c) { c.geo.dispose(); c.edges.dispose(); }
  const pg = geoOf(p), entry = { key, geo, edges: new THREE.EdgesGeometry(pg, 25) }; pg.dispose();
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
