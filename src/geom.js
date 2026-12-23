// geom: pure geometry. Part -> three.js geometry, hole cutting, export unions, overhang detection.
// Takes parts as arguments; never reads the model directly and keeps only a cache.
// Engine: Manifold (WebAssembly, always-watertight booleans). three-bvh-csg is kept only as a fallback
// if Manifold fails to load or rejects a shape.
import * as THREE from 'three';
import { Brush, Evaluator, SUBTRACTION } from 'three-bvh-csg';
import ManifoldModule from 'manifold-3d/manifold.js';
import manifoldWasm from 'manifold-3d/manifold.wasm';
import { mergeVertices, mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';
import { MeshBVH } from 'three-mesh-bvh';
import { bbox, overlap, polyOf, polyOfSquare, rotMat, rotP, axisRot, AXIAL, meshes, extSquare, greys, faceNormal, ROUNDABLE, hiGreys, lithoDims, trimmed, openSides, AX } from './model.js';
import { layoutText } from './text.js';
import { sampleLine, isClosed, vec, threadCords } from './curves.js';
import { buildModel } from './surfaces.js';
import { outline2d, sweepRings, onRing, sweepMesh, sweepProblem, revolveFrame } from './sweep.js';
import { applyTexture } from './texture.js';
import { emit } from './events.js';
import { creased } from './crease.js';
import { joinerOutline, pinProfile } from './mech.js';
import { gearOutline, boreOutline, screwProfile, nutPieces, nutSpan, jointDims, jointSpan, chainRings, bevelDims, gt2Dims, rackDims, rackOutline, threadSlice } from './mech.js';

const V3 = THREE.Vector3;
const segs = d => Math.max(24, Math.min(96, Math.round(d * 0.75) * 4));
/* the printer fit (prefs.fit, set by main.js): screw holes, nut traps and gear bores grow by it when built, and so does
   a hole carrying fit (a plain hole drilled with Printer fit on) */
let FIT = 0.2;
export const setFit = v => { const f = Math.max(0, +v || 0), changed = f !== FIT; FIT = f; return changed; }; // true when it changed
const MECH = ['gear', 'screw', 'nut', 'thread'];

// geometry of one primitive part, in world space; grow enlarges it slightly (used for cutters)
export function geoOf(p, grow = 0) {
  let g;
  if (p.type === 'mesh') g = meshGeo(p, grow);
  else if (p.type === 'text') g = textGeo(p, grow);
  else if (p.type === 'line') g = lineGeo(p, grow);
  else if (p.type === 'model') g = modelGeo(p, grow);
  else if (p.type === 'extrude') g = sweepGeo(p, grow);
  else if (p.type === 'revolve') g = revolveGeo(p, grow);
  else if (p.type === 'litho') g = lithoGeo(p, grow);
  else if (p.type === 'joiner') { g = joinerGeo(p); if (grow) { g.computeBoundingBox(); const e = g.boundingBox.getSize(new THREE.Vector3()); g.scale(...e.toArray().map(v => (v + grow) / Math.max(v, 1e-6))); } }
  else if (p.type === 'poly') g = polyGeo(p.v, p.f, grow);
  else if (p.type === 'box' && p.rr > 0) g = roundedBox(p.s.map(v => v + grow), p.rr);
  else if (p.type === 'box') g = new THREE.BoxGeometry(p.s[0] + grow, p.s[1] + grow, p.s[2] + grow);
  else if (!['cyl', 'prism'].includes(p.type)) {
    g = shapeGeo(p);
    if (grow) { g.computeBoundingBox(); const e = g.boundingBox.getSize(new THREE.Vector3()); g.scale(...e.toArray().map(v => (v + grow) / Math.max(v, 1e-6))); }
    if (AXIAL.includes(p.type)) { if (p.axis === 'x') g.rotateZ(Math.PI / 2); else if (p.axis === 'z') g.rotateX(Math.PI / 2); }
    if (p.sc) g.scale(...p.sc); // stretched (model.js)
  } else {
    // prisms: an n-sided cylinder with flat faces; cylinders: smooth with enough segments for printing
    const fd = p.kind === 'hole' && p.fit ? FIT : 0; // a hole with fit is wider by the fit all round
    g = new THREE.CylinderGeometry(p.d / 2 + grow / 2 + fd, p.d / 2 + grow / 2 + fd, p.h + grow, p.type === 'prism' ? p.sides : segs(p.d));
    if (p.type === 'prism') { g = g.toNonIndexed(); g.computeVertexNormals(); }
    if (p.axis === 'x') g.rotateZ(Math.PI / 2); else if (p.axis === 'z') g.rotateX(Math.PI / 2);
    if (p.sc) g.scale(...p.sc); // only a hollow part's inside cutter, opened at a side
  }
  if (p.rnd && p.rnd.length) g = roundOn(g, p);
  if (trimmed(p) && M) g = trimOn(g, p, grow);
  turn(g, p); g.translate(p.p[0], p.p[1], p.p[2]); return g;
}

/* rounded and bevelled edges (p.rnd: [{ e: [a, b] corner indices | c: 0 low cap rim / 1 high cap rim, r, b: bevel }]),
   in the part's own frame before it turns. A cylinder's or cone's rims are rounded in its outline, which is then
   turned (no cutting). A flat-faced part's edge has a piece cut from it (or, at an inside corner, added): in the
   plane across the edge, the corner between the two faces less the round (or the bevel's triangle), pulled along the
   edge; outside corners run on past the ends by 2r so neighbouring rounds meet in a mitre, and the cut only ever
   removes the corner itself. Built once per shape and kept (the newest 48). */
// the points that replace corner C (2D) whose sides run along unit u1 and u2: from the tangent point on u1 round to u2
export function filletCorner(C, u1, u2, r, bevel) {
  const cos = Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1])), phi = Math.acos(cos); if (phi < 1e-3 || phi > Math.PI - 1e-3) return [C];
  const t = r / Math.tan(phi / 2), T1 = [C[0] + u1[0] * t, C[1] + u1[1] * t], T2 = [C[0] + u2[0] * t, C[1] + u2[1] * t];
  if (bevel) return [T1, T2];
  const bx = u1[0] + u2[0], by = u1[1] + u2[1], bl = Math.hypot(bx, by), dO = r / Math.sin(phi / 2), O = [C[0] + bx / bl * dO, C[1] + by / bl * dO];
  const a1 = Math.atan2(T1[1] - O[1], T1[0] - O[0]); let da = Math.atan2(T2[1] - O[1], T2[0] - O[0]) - a1; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
  const n = Math.max(2, Math.min(32, Math.ceil(Math.max(Math.abs(da) * r / 0.35, Math.abs(da) / (Math.PI / 12)))));
  return Array.from({ length: n + 1 }, (_, k) => { const a = a1 + da * k / n; return [O[0] + r * Math.cos(a), O[1] + r * Math.sin(a)]; });
}
// trim: the part cut back from the sides of its own box (model.trimmed), then moved so what is left sits round the middle
const trimBase = new Map();
function trimOn(g, p, grow) {
  const key = JSON.stringify([{ ...p, p: 0, id: 0, color: 0, name: 0, parent: 0, rot: 0, hidden: 0, locked: 0, paint: 0, tex: 0, lat: 0 }, grow]);
  let base = trimBase.get(key);
  if (!base) {
    g.computeBoundingBox(); const mn = g.boundingBox.min.toArray(), mx = g.boundingBox.max.toArray(), keep = []; const track = o => (keep.push(o), o);
    try {
      let m = track(toManifold(g)); const lo = [], hi = [];
      for (let i = 0; i < 3; i++) {
        const sz = mx[i] - mn[i], a = p.trim[2 * i] || 0, b = p.trim[2 * i + 1] || 0; lo[i] = mn[i] + a * sz; hi[i] = mx[i] - b * sz;
        const n = [0, 0, 0]; if (a > 0) { n[i] = 1; m = track(m.trimByPlane(n, lo[i])); } if (b > 0) { const q = [0, 0, 0]; q[i] = -1; m = track(m.trimByPlane(q, -hi[i])); }
      }
      if (m.isEmpty()) return g;
      base = fromManifold(m); base.translate(...lo.map((v, i) => -(v + hi[i]) / 2));
    } catch (e) { console.warn('Trimming failed', e); return g; } finally { keep.forEach(o => o.delete()); }
    trimBase.set(key, base); if (trimBase.size > 48) { const old = trimBase.keys().next().value; trimBase.get(old).dispose(); trimBase.delete(old); }
  }
  g.dispose(); return base.clone();
}
const edgeBase = new Map();
function roundOn(g, p) {
  if (!ROUNDABLE.includes(p.type) || (p.type === 'box' && p.rr > 0)) return g;
  const key = JSON.stringify([p.type, p.s, p.d, p.d2, p.h, p.sides, p.axis, p.v, p.f, p.sc, p.kind === 'hole' && p.fit ? FIT : 0, p.rnd]);
  let base = edgeBase.get(key);
  if (!base) {
    base = CAPPED_R.includes(p.type) ? roundRims(p) : M ? roundPoly(g, p) : null; if (!base) return g;
    edgeBase.set(key, base); if (edgeBase.size > 48) { const old = edgeBase.keys().next().value; edgeBase.get(old).dispose(); edgeBase.delete(old); }
  }
  g.dispose(); return base.clone();
}
const CAPPED_R = ['cyl', 'cone'];
// a cylinder or cone: its outline [r, y] with the chosen rims rounded, turned about its axis
function roundRims(p) {
  const fd = p.kind === 'hole' && p.fit ? FIT : 0, h = p.h / 2, r1 = p.d / 2 + fd, r2 = (p.type === 'cyl' ? p.d / 2 : (p.d2 || 0) / 2) + fd;
  const prof = [[0, -h], [r1, -h], [r2, h], [0, h]], out = [prof[0]];
  for (const i of [1, 2]) {
    const R = p.rnd.find(q => q.c === i - 1), C = prof[i];
    if (!R || C[0] < 1e-6) { if (C[0] > 1e-6) out.push(C); continue; }
    const P = prof[i - 1], N = prof[i + 1], u = (A, B) => { const dx = B[0] - A[0], dy = B[1] - A[1], l = Math.hypot(dx, dy); return [dx / l, dy / l]; };
    const lim = Math.min(Math.hypot(P[0] - C[0], P[1] - C[1]), Math.hypot(N[0] - C[0], N[1] - C[1]) / 2) * 0.98, u1 = u(C, P), u2 = u(C, N);
    const phi = Math.acos(Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1]))), r = Math.min(R.r, lim * Math.tan(phi / 2)); // never past half the side or the whole cap
    out.push(...filletCorner(C, u1, u2, r, R.b));
  }
  out.push(prof[3]);
  const g = revolve(out, segs(Math.max(p.d, p.d2 || 0)));
  if (p.axis === 'x') g.rotateZ(Math.PI / 2); else if (p.axis === 'z') g.rotateX(Math.PI / 2);
  if (p.sc) g.scale(...p.sc);
  const c = toCreasedNormals(g, Math.PI / 6); g.dispose(); return c;
}
// a flat-faced part: each chosen edge's corner piece cut away (outside corners) or added (inside corners)
function roundPoly(g, p) {
  const P = polyOfSquare(p); if (!P) return null;
  const keep = []; const track = o => (keep.push(o), o);
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const facesOf = (a, b) => P.f.map((f, i) => ({ f, i })).filter(({ f }) => f.some((x, j) => (x === a && f[(j + 1) % f.length] === b) || (x === b && f[(j + 1) % f.length] === a)));
  try {
    let man = track(toManifold(g)); const eps = 0.02;
    for (const R of p.rnd) {
      if (!Array.isArray(R.e) || !(R.r > 0)) continue; const [a, b] = R.e, A = P.v[a], B = P.v[b]; if (!A || !B) continue;
      const F = facesOf(a, b); if (F.length !== 2) continue;
      const d = unit(sub(B, A)), L = Math.hypot(...sub(B, A));
      const inward = f => { const n = faceNormal(P.v, f), c = [0, 1, 2].map(k => f.reduce((s, x) => s + P.v[x][k], 0) / f.length); let u = unit(cross(n, d)); if (dot(u, sub(c, A)) < 0) u = u.map(x => -x); return { n, u }; };
      const f1 = inward(F[0].f), f2 = inward(F[1].f), convex = dot(f1.n, f2.u) < 0;
      const e1 = f1.u, e2 = unit(sub(f2.u, e1.map(x => x * dot(f2.u, e1)))), u2 = [dot(f2.u, e1), dot(f2.u, e2)];
      const pts = filletCorner([0, 0], [1, 0], u2, R.r, R.b); if (pts.length < 2) continue;
      const o1 = [0, -1], o2 = [-u2[1], u2[0]], T1 = pts[0], T2 = pts.at(-1);
      let poly = [[T1[0] + o1[0] * eps, T1[1] + o1[1] * eps], ...pts, [T2[0] + o2[0] * eps, T2[1] + o2[1] * eps], [(o1[0] + o2[0]) * eps * 2, (o1[1] + o2[1]) * eps * 2]];
      let ar = 0; poly.forEach((q, i) => { const w = poly[(i + 1) % poly.length]; ar += q[0] * w[1] - w[0] * q[1]; }); if (ar < 0) poly = poly.reverse();
      const ext = convex ? 2 * R.r + eps : 0.001, cs = track(new M.CrossSection([poly], 'Positive')), pr = track(cs.extrude(L + 2 * ext));
      const o = sub(A, d.map(x => x * ext)), piece = track(pr.transform([e1[0], e1[1], e1[2], 0, e2[0], e2[1], e2[2], 0, d[0], d[1], d[2], 0, o[0], o[1], o[2], 1]));
      man = track(convex ? man.subtract(piece) : man.add(piece));
    }
    return fromManifold(man);
  } catch (e) { console.warn('Rounding the edges failed', e); return null; }
  finally { keep.forEach(o => o.delete()); }
}
/* a lithophane (model.lithoDims): a grid over the picture (every px mm, at most about 150 000 points), a flat back and
   a front lifted by the thickness each point's darkness asks for (the border as thick as the darkest), closed with
   walls round the edge; bent round a circle for arc and cyl (a cylinder joins up, so it has no side walls). Until the
   picture is decoded it is a plain plate. Built once per setting (the newest 8), centred on its box. */
const lithoBase = new Map();
export const lithoKey = q => JSON.stringify([q.img, q.w, q.a, q.t0, q.t1, q.form, q.deg, q.f, q.inv, q.px, hiGreys.has(q.img) || greys.has(q.img)]);
function lithoGeo(p, grow) {
  const key = lithoKey(p); let base = lithoBase.get(key);
  if (!base) {
    const D = lithoDims(p), pic = hiGreys.get(p.img) || greys.get(p.img), f = p.f || 0, cyl = p.form === 'cyl';
    let px = Math.max(0.1, p.px || 0.25); while ((D.Wt / px) * (D.Ht / px) > 150000) px *= 1.1;
    const nx = Math.max(2, Math.ceil(D.Wt / px)), ny = Math.max(2, Math.ceil(D.Ht / px)), cols = cyl ? nx : nx + 1, rows = ny + 1;
    const grey = (u, v) => { // bilinear, u across and v up the picture, 0–1
      if (!pic) return 0; const x = Math.min(pic.w - 1, Math.max(0, u * (pic.w - 1))), y = Math.min(pic.h - 1, Math.max(0, (1 - v) * (pic.h - 1))), x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(pic.w - 1, x0 + 1), y1 = Math.min(pic.h - 1, y0 + 1), fx = x - x0, fy = y - y0, G = pic.g;
      return (G[y0 * pic.w + x0] * (1 - fx) + G[y0 * pic.w + x1] * fx) * (1 - fy) + (G[y1 * pic.w + x0] * (1 - fx) + G[y1 * pic.w + x1] * fx) * fy;
    };
    const thick = (s, y) => { // s along the width, y up, mm
      const u = cyl ? s / D.Wt : (s - f) / p.w, v = (y - f) / D.h;
      if (u < 0 || u > 1 || v < 0 || v > 1 || !pic) return p.t1;
      const g = grey(u, v), dark = p.inv ? g : 1 - g; return p.t0 + dark * (p.t1 - p.t0);
    };
    const at = (s, y, r) => { // a point at width s, height y, r out from the back
      if (p.form === 'flat') return [s, y, r];
      const a = s / D.R - D.th / 2, rr = D.R + r; return [rr * Math.sin(a), y, rr * Math.cos(a)];
    };
    const pos = new Float32Array(cols * rows * 2 * 3), N = cols * rows;
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const s = Math.min(D.Wt, i * D.Wt / nx), y = Math.min(D.Ht, j * D.Ht / ny), k = j * cols + i;
      pos.set(at(s, y, thick(s, y)), k * 3); pos.set(at(s, y, 0), (N + k) * 3);
    }
    const idx = [], V = (i, j) => j * cols + (cyl ? i % cols : i);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const a = V(i, j), b = V(i + 1, j), c = V(i + 1, j + 1), d = V(i, j + 1);
      idx.push(a, b, c, a, c, d, N + a, N + c, N + b, N + a, N + d, N + c);
    }
    const wall = (a, b) => idx.push(a, N + a, N + b, a, N + b, b); // front a→b joined to the back
    for (let i = 0; i < nx; i++) { wall(V(i, 0), V(i + 1, 0)); wall(V(i + 1, ny), V(i, ny)); }
    if (!cyl) for (let j = 0; j < ny; j++) { wall(V(0, j + 1), V(0, j)); wall(V(nx, j), V(nx, j + 1)); }
    let vol = 0; for (let t = 0; t < idx.length; t += 3) { const A = idx[t] * 3, B = idx[t + 1] * 3, C = idx[t + 2] * 3; vol += pos[A] * (pos[B + 1] * pos[C + 2] - pos[B + 2] * pos[C + 1]) - pos[A + 1] * (pos[B] * pos[C + 2] - pos[B + 2] * pos[C]) + pos[A + 2] * (pos[B] * pos[C + 1] - pos[B + 1] * pos[C]); }
    if (vol < 0) for (let t = 0; t < idx.length; t += 3) { const x = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = x; }
    const Ro = D.R + p.t1, ctr = p.form === 'flat' ? [D.Wt / 2, D.Ht / 2, p.t1 / 2] : [0, D.Ht / 2, Ro - D.ms[2] / 2]; // the middle of lithoDims' box
    for (let k = 0; k < pos.length; k += 3) for (let c = 0; c < 3; c++) pos[k + c] -= ctr[c];
    base = creasedMesh(pos, Uint32Array.from(idx), Math.PI / 4);
    lithoBase.set(key, base); if (lithoBase.size > 8) { const old = lithoBase.keys().next().value; lithoBase.get(old).dispose(); lithoBase.delete(old); }
  }
  return placeBase(p, base, grow);
}
/* joiners (mech.js): a dovetail pulled along z from its trapezoid, a snap hook or living hinge pulled along x from
   its side outline, a pin turned from its profile. As holes they grow by the printer fit (a pin's hole by a quarter of
   it, for a press fit). Centred in their own frame. */
function joinerGeo(p) {
  const s = p.s, hole = p.kind === 'hole', fit = hole ? FIT : 0;
  if (p.jk === 'pin') { const g = revolve(pinProfile(Math.min(s[0], s[2]), s[1], FIT, hole), segs(s[0])); g.scale(s[0] / Math.min(s[0], s[2]), 1, s[2] / Math.min(s[0], s[2])); const c = toCreasedNormals(g, Math.PI / 6); g.dispose(); return c; }
  if (!M) return new THREE.BoxGeometry(...s);
  const keep = []; const track = o => (keep.push(o), o);
  try {
    let cs = track(new M.CrossSection([joinerOutline(p.jk, s, p.t, hole).map(([u, v]) => p.jk === 'dove' ? [u, v] : [-u, v])], 'NonZero')); // snap / hinge: u is z, laid as -u so x comes out right-handed
    if (fit) cs = track(cs.offset(fit, 'Miter'));
    const L = p.jk === 'dove' ? s[2] : s[0] + 2 * fit, ex = track(cs.extrude(L));
    const T = p.jk === 'dove' ? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -L / 2, 1] : [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, -L / 2, 0, 0, 1];
    return fromManifold(track(ex.transform(T)));
  } finally { keep.forEach(o => o.delete()); }
}
// an imported mesh around the origin, scaled by its sc (a mirrored scale turns the triangles round so they still face
// out); a box of its size stands in while its triangles are missing from the library
const meshBase = new Map(); // key -> its surface with shading worked out (around the origin, unscaled), built once
function meshGeo(p, grow) {
  const m = meshes.get(p.mesh); if (!m) return new THREE.BoxGeometry(...p.ms.map((v, i) => v * Math.abs(p.sc ? p.sc[i] : 1) + grow));
  let base = meshBase.get(p.mesh); if (!base) { base = creasedMesh(m.v, m.i); meshBase.set(p.mesh, base); }
  return placeBase(p, base, grow);
}
// a text part's letters: the outline (text.js) as a Manifold cross-section (non-zero fill, so overlapping strokes
// merge and letter holes stay open), extruded h tall, standing on its x-z plane; a box of its size stands in while
// the engine or the font isn't there
const textBase = new Map(); // layout key -> surface, built once (kept small: the newest 64)
function textGeo(p, grow) {
  const key = JSON.stringify([p.txt, p.font, p.fs, p.h, p.al]); let base = textBase.get(key);
  if (!base) {
    const L = M ? layoutText(p) : null; if (!L || !L.contours.length) return new THREE.BoxGeometry(...p.ms.map((v, i) => v * Math.abs(p.sc ? p.sc[i] : 1) + grow));
    const keep = []; const track = o => (keep.push(o), o);
    try {
      const cs = track(new M.CrossSection(L.contours, 'NonZero')), solid = track(cs.extrude(p.h)), out = solid.getMesh(), np = out.numProp, vp = out.vertProperties, n = vp.length / np, v = new Float32Array(n * 3);
      for (let k = 0; k < n; k++) { v[k * 3] = vp[k * np]; v[k * 3 + 1] = vp[k * np + 2] - p.h / 2; v[k * 3 + 2] = -vp[k * np + 1]; } // page (x, y) up z -> world (x, z - h/2, -y)
      base = creasedMesh(v, out.triVerts);
    } finally { keep.forEach(o => o.delete()); }
    textBase.set(key, base); if (textBase.size > 64) { const old = textBase.keys().next().value; textBase.get(old).dispose(); textBase.delete(old); }
  }
  return placeBase(p, base, grow);
}
/* Line parts (Line tool): the curve (curves.js) sampled into a path, a cross-section (profile) ring at each sample
   turned with the path (rotation-minimising frames, so a flat ribbon doesn't twist), and each pair of neighbouring
   rings joined as one convex piece (their hull). Where the path bends sharply the pieces meet at a joint (a ball for a
   round line), and round lines get round ends. All the pieces are joined in Manifold, so a line that crosses itself
   (a knot) is still one watertight solid. */
// ring corners in the profile's own plane (u along the frame's normal, v along its binormal), for radius r
function profile2d(q, r, rMax) {
  if (q.prof === 'square') return [[-r, -r], [r, -r], [r, r], [-r, r]];
  if (q.prof === 'flat') { const t = (q.ft || 1) / 2; return [[-t, -r], [t, -r], [t, r], [-t, r]]; }
  if (q.prof === 'tri') return [0, 1, 2].map(k => { const a = k * 2 * Math.PI / 3; return [r * Math.cos(a), r * Math.sin(a)]; }); // point up (along the normal), flat side down
  const n = Math.max(12, Math.min(48, Math.ceil(2 * Math.PI * rMax / 0.5 / 4) * 4)), out = [];
  for (let k = 0; k < n; k++) { const a = 2 * Math.PI * k / n; out.push([r * Math.cos(a), r * Math.sin(a)]); }
  return out;
}
// turn v about unit axis a by angle t (Rodrigues)
const rotAbout = (v, a, t) => { const c = Math.cos(t), s = Math.sin(t), d = vec.dot(a, v); return vec.add(vec.add(vec.mul(v, c), vec.mul(vec.cross(a, v), s)), vec.mul(a, d * (1 - c))); };
// carry normal n from direction a to direction b (the smallest turn)
function transport(n, a, b) { const ax = vec.cross(a, b), s = vec.len(ax), c = vec.dot(a, b); if (s < 1e-9) return c > 0 ? n : vec.mul(n, -1); return rotAbout(n, vec.mul(ax, 1 / s), Math.atan2(s, c)); }
// the convex pieces of a line as lists of points (around the part's origin); grow thickens it (cutters)
export function linePieces(q, grow = 0) {
  if (q.thread) return threadCords(q).flatMap(c => linePieces(c, grow)); // a rope: each cord is a line of its own
  const S = sampleLine(q).map(s => ({ ...s, r: s.r + grow / 2 })), closed = isClosed(q), m = S.length, rMax = Math.max(...S.map(s => s.r));
  const round = !q.prof || q.prof === 'round', ball = (c, r, n0, t0) => { // a ball of radius r at c (its rings lined up with frame n0, t0)
    const out = [], b0 = vec.cross(t0, n0), lat = 8, P = profile2d(q, 1, r);
    for (let i = 1; i < lat; i++) { const a = Math.PI * i / lat - Math.PI / 2, cr = Math.cos(a) * r, h = Math.sin(a) * r; for (const [u, v] of P) out.push(vec.add(c, vec.add(vec.mul(t0, h), vec.add(vec.mul(n0, u * cr), vec.mul(b0, v * cr))))); }
    out.push(vec.add(c, vec.mul(t0, r)), vec.add(c, vec.mul(t0, -r))); return out;
  };
  if (m === 1) return [ball(S[0].p, S[0].r, [0, 1, 0], [1, 0, 0])];
  const segs = closed ? m : m - 1, dir = k => vec.unit(vec.sub(S[(k + 1) % m].p, S[k].p)), D = []; for (let k = 0; k < segs; k++) D.push(dir(k));
  // a normal per segment, carried along the path; a loop spreads the left-over twist evenly so it closes cleanly
  const up = Math.abs(D[0][1]) < 0.95 ? [0, 1, 0] : [1, 0, 0], N = [vec.unit(vec.sub(up, vec.mul(D[0], vec.dot(up, D[0]))))];
  for (let k = 1; k < segs; k++) N.push(vec.unit(transport(N[k - 1], D[k - 1], D[k])));
  if (closed && segs > 2) {
    const back = vec.unit(transport(N[segs - 1], D[segs - 1], D[0])), tw = Math.atan2(vec.dot(vec.cross(back, N[0]), D[0]), vec.dot(back, N[0]));
    for (let k = 1; k < segs; k++) N[k] = rotAbout(N[k], D[k], tw * k / segs);
  }
  const ringAt = (c, r, t, n) => { const nn = vec.unit(vec.sub(n, vec.mul(t, vec.dot(n, t)))), b = vec.cross(t, nn); return profile2d(q, r, rMax).map(([u, v]) => vec.add(c, vec.add(vec.mul(nn, u), vec.mul(b, v)))); };
  // the ring a segment uses at sample k: square to the segment at a sharp bend, else square to the averaged direction
  const bend = k => { const kin = (k - 1 + segs) % segs; return (closed || (k > 0 && k < m - 1)) && vec.dot(D[kin], D[k % segs]) < Math.cos(Math.PI / 60) && (S[k].sharp || vec.dot(D[kin], D[k % segs]) < Math.cos(Math.PI / 6)); };
  const ringFor = (k, seg) => {
    const kk = k % m, inside = closed || (kk > 0 && kk < m - 1);
    if (!inside || bend(kk)) return ringAt(S[kk].p, S[kk].r, D[seg], N[seg]);
    const kin = (kk - 1 + segs) % segs, t = vec.unit(vec.add(D[kin], D[kk % segs])); return ringAt(S[kk].p, S[kk].r, t, vec.add(N[kin], N[kk % segs]));
  };
  const pieces = [];
  for (let k = 0; k < segs; k++) pieces.push([...ringFor(k, k), ...ringFor(k + 1, k)]);
  for (let k = 0; k < m; k++) if ((closed || (k > 0 && k < m - 1)) && bend(k)) { // a joint fills the outside of the bend
    const kin = (k - 1 + segs) % segs, a = ringAt(S[k].p, S[k].r, D[kin], N[kin]), b = ringAt(S[k].p, S[k].r, D[k % segs], N[k % segs]);
    pieces.push(round ? [...a, ...b, ...ball(S[k].p, S[k].r, N[kin], D[kin])] : [...a, ...b]);
  }
  if (!closed && round && q.ends !== 'flat') { // round ends: half a ball on each end, lined up with the end ring
    const cap = (k, seg, sgn) => { const c = S[k].p, r = S[k].r, t = vec.mul(D[seg], sgn); return [...ringAt(c, r, D[seg], N[seg]), ...ball(c, r, N[seg], t).filter(w => vec.dot(vec.sub(w, c), t) >= -1e-9)]; };
    pieces.push(cap(0, 0, -1), cap(m - 1, segs - 1, 1));
  }
  return pieces;
}
const lineBase = new Map(); // shape key -> surface, built once (kept small: the newest 64)
export const lineKey = (q, grow = 0) => JSON.stringify([q.pts, q.curve, q.th, q.pth, q.loop, q.sag, q.prof, q.ft, q.ends, q.thread, grow]);
function lineGeo(p, grow) {
  const key = lineKey(p, grow); let base = lineBase.get(key);
  if (!base) {
    if (!M) return linePreview(p, grow); // no engine: the quick tube (fine to look at; holes may not cut it cleanly)
    const keep = []; const track = o => (keep.push(o), o);
    try {
      let u = track(M.Manifold.union(linePieces(p, grow).map(pts => track(M.Manifold.hull(pts)))));
      if (p.thread) { // where a rope's rounded cord ends meet they can leave sealed air pockets and empty slivers: keep only real material
        const shells = u.decompose(); shells.forEach(track); const solid = shells.filter(x => x.volume() > 1e-3);
        if (solid.length < shells.length) u = track(M.Manifold.union(solid));
      }
      const out = u.getMesh(), np = out.numProp, vp = out.vertProperties, n = vp.length / np, v = new Float32Array(n * 3);
      for (let k = 0; k < n; k++) { v[k * 3] = vp[k * np]; v[k * 3 + 1] = vp[k * np + 1]; v[k * 3 + 2] = vp[k * np + 2]; }
      base = creasedMesh(v, out.triVerts, Math.PI / 4);
    } finally { keep.forEach(o => o.delete()); }
    lineBase.set(key, base); if (lineBase.size > 64) { const old = lineBase.keys().next().value; lineBase.get(old).dispose(); lineBase.delete(old); }
  }
  return placeBase(p, base, 0);
}
// a quick look at a line while it is being drawn: each piece drawn as its own convex hull (three.js), around the origin
export function linePreview(q, grow = 0) {
  const geos = linePieces(q, grow).map(pts => new ConvexGeometry(pts.map(w => new V3(...w))));
  const g = mergeGeometries(geos.map(x => x.toNonIndexed ? (x.index ? x.toNonIndexed() : x) : x).map(x => { x.deleteAttribute('uv'); return x; }), false); geos.forEach(x => x.dispose());
  return g || new THREE.BufferGeometry();
}
/* Model parts (Modeling tool): surfaces.js makes the rows into a closed mesh (open surfaces thickened, edges sewn);
   the engine checks it and gives it its creases. A convex hull is wrapped by the engine directly. */
const modelBase = new Map(); // shape key -> surface (the newest 64)
export const modelKey = (q, grow = 0) => JSON.stringify([q.rows, q.surf, q.loop, q.caps, q.th, grow]);
const solidModel = (q, grow) => { const m = buildModel(grow ? { ...q, th: (q.th || 1.6) + grow } : q); return m; };
function modelGeo(p, grow) {
  const key = modelKey(p, grow); let base = modelBase.get(key);
  if (!base) {
    const m = solidModel(p, grow); if (!m) return emptyGeo(); // not makeable yet (too few points)
    const crease = p.surf === 'flat' || p.surf === 'fan' || p.surf === 'strip' || p.surf === 'hull' ? Math.PI / 6 : Math.PI / 4;
    if (!M) base = modelPreview(p, grow);
    else {
      const keep = []; const track = o => (keep.push(o), o);
      try {
        const u = m.hull ? track(M.Manifold.hull(m.hull)) : track(new M.Manifold(new M.Mesh({ numProp: 3, vertProperties: Float32Array.from(m.pos.flat()), triVerts: Uint32Array.from(m.tri) })));
        const out = u.getMesh(), np = out.numProp, vp = out.vertProperties, n = vp.length / np, v = new Float32Array(n * 3);
        for (let k = 0; k < n; k++) { v[k * 3] = vp[k * np]; v[k * 3 + 1] = vp[k * np + 1]; v[k * 3 + 2] = vp[k * np + 2]; }
        base = creasedMesh(v, out.triVerts, crease);
      } catch (e) { console.warn('The engine refused a model surface; drawing it as it is', e); base = modelPreview(p, grow); }
      finally { keep.forEach(o => o.delete()); }
    }
    modelBase.set(key, base); if (modelBase.size > 64) { const old = modelBase.keys().next().value; modelBase.get(old).dispose(); modelBase.delete(old); }
  }
  return placeBase(p, base, 0);
}
// the model's surface straight from surfaces.js (three.js only): the preview while it is drawn, and the fallback
export function modelPreview(q, grow = 0) {
  const m = solidModel(q, grow); if (!m) return emptyGeo();
  if (m.hull) { const g = new ConvexGeometry(m.hull.map(w => new V3(...w))); g.deleteAttribute('uv'); return g; }
  return creasedMesh(Float32Array.from(m.pos.flat()), Uint32Array.from(m.tri), Math.PI / 4);
}
// nothing to show yet (a model or extrusion that can't be made): empty, but with a position list, so the view and
// the engine can read it like any other surface
export function emptyGeo() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([], 3)); return g; }
/* Extrusion parts (Sketch tool, and faces extruded along a path): the outline (sweep.js) as a Manifold cross-section
   (so an outline that crosses itself is still filled cleanly), extruded one unit per stretch of path and warped onto
   the rings either side of it; the pieces share their rings exactly and are joined, so a path that folds back on
   itself still makes one solid. */
const sweepBase = new Map(); // shape key -> surface (the newest 64)
export const sweepKey = (q, grow = 0) => JSON.stringify([q.prof, q.pc, q.path, q.pcurve, q.fn, q.fu, q.tw, q.sct, grow]);
function sweepGeo(p, grow) {
  const key = sweepKey(p, grow); let base = sweepBase.get(key);
  if (!base) {
    if (sweepProblem(p)) return emptyGeo();
    if (!M) base = sweepPreview(p);
    else {
      const keep = []; const track = o => (keep.push(o), o);
      try {
        const { rings, mir } = sweepRings(p), O = outline2d(p).map(([u, v]) => [u, mir ? -v : v]);
        let cs = track(new M.CrossSection([O], 'NonZero')); if (grow) cs = track(cs.offset(grow / 2, 'Round'));
        const pieces = [];
        for (let k = 0; k < rings.length - 1; k++) {
          const a = rings[k], b = rings[k + 1];
          pieces.push(track(track(cs.extrude(1)).warp(w => { const v = mir ? -w[1] : w[1], P = onRing(a, w[0], v), Q = onRing(b, w[0], v), t = w[2]; w[0] = P[0] + (Q[0] - P[0]) * t; w[1] = P[1] + (Q[1] - P[1]) * t; w[2] = P[2] + (Q[2] - P[2]) * t; })));
        }
        const u = pieces.length === 1 ? pieces[0] : track(M.Manifold.union(pieces)), out = u.getMesh(), np = out.numProp, vp = out.vertProperties, n = vp.length / np, v = new Float32Array(n * 3);
        for (let k = 0; k < n; k++) { v[k * 3] = vp[k * np]; v[k * 3 + 1] = vp[k * np + 1]; v[k * 3 + 2] = vp[k * np + 2]; }
        base = creasedMesh(v, out.triVerts, p.pc && p.pc !== 'straight' || p.pcurve && p.pcurve !== 'straight' ? Math.PI / 4 : Math.PI / 6);
      } catch (e) { console.warn('The engine refused an extrusion; drawing it as it is', e); base = sweepPreview(p); }
      finally { keep.forEach(o => o.delete()); }
    }
    sweepBase.set(key, base); if (sweepBase.size > 64) { const old = sweepBase.keys().next().value; sweepBase.get(old).dispose(); sweepBase.delete(old); }
  }
  return placeBase(p, base, 0);
}
// the swept shape straight from sweep.js (three.js only): the preview while drawing, and the fallback
export function sweepPreview(q) {
  const m = sweepMesh(q); if (!m) return emptyGeo();
  return creasedMesh(Float32Array.from(m.pos.flat()), Uint32Array.from(m.tri), Math.PI / 6);
}
// a base surface (around the origin) scaled by the part's sc (or grown for a pocket); a mirrored scale turns the
// triangles round so they still face out
function placeBase(p, base, grow) {
  const sc = p.sc || [1, 1, 1], g = base.clone();
  if (grow) { const e = p.ms.map((v, i) => Math.max(1e-6, v * Math.abs(sc[i]))); g.scale(...sc.map((s, i) => s * (e[i] + grow) / e[i])); } else if (sc.some(v => v !== 1)) g.scale(...sc);
  if (sc[0] * sc[1] * sc[2] < 0) for (const a of [g.attributes.position.array, g.attributes.normal.array]) for (let k = 0; k < a.length; k += 9) for (let j = 3; j < 6; j++) { const t = a[k + j]; a[k + j] = a[k + j + 3]; a[k + j + 3] = t; } // mirrored: turn the triangles round
  return g;
}
// an indexed mesh as separate triangles with smooth corner normals that stay sharp across creases (crease.js)
function creasedMesh(v, ix, crease = Math.PI / 6) { const { pos, nor } = creased(v, ix, crease); return shadedGeo(pos, nor); }
const shadedGeo = (pos, nor) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); return g; };

/* the newer shapes, built around the origin (round ones along y). Smooth shapes are rings of points closed with a point
   at each end, so they are watertight with no slivers. */
// rings: lists of corners (all the same length); bottom and top: end points or null; loop: the last ring joins the first
function ringsGeo(rings, bottom, top, loop = false) {
  const n = rings[0].length, pos = [], idx = [], R = (i, j) => i * n + (j % n);
  rings.forEach(r => r.forEach(q => pos.push(q[0], q[1], q[2])));
  for (let i = 0; i < rings.length - (loop ? 0 : 1); i++) { const a = i, b = (i + 1) % rings.length; for (let j = 0; j < n; j++) idx.push(R(a, j), R(b, j), R(b, j + 1), R(a, j), R(b, j + 1), R(a, j + 1)); }
  if (bottom) { const c = pos.length / 3; pos.push(...bottom); for (let j = 0; j < n; j++) idx.push(c, R(0, j), R(0, j + 1)); }
  if (top) { const c = pos.length / 3, L = rings.length - 1; pos.push(...top); for (let j = 0; j < n; j++) idx.push(c, R(L, j + 1), R(L, j)); }
  // face outward: flip every triangle if the enclosed volume comes out negative
  let vol = 0; for (let i = 0; i < idx.length; i += 3) { const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]].map(k => pos.slice(k * 3, k * 3 + 3)); vol += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]); }
  if (vol < 0) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
// a profile of [r, y] points turned about the y axis; points with r = 0 become the end points
function revolve(profile, n, loop = false) {
  const ends = loop ? [] : [profile[0][0] < 1e-9 ? profile[0] : null, profile.at(-1)[0] < 1e-9 ? profile.at(-1) : null];
  const mid = loop ? profile : profile.filter((q, i) => !((i === 0 && ends[0]) || (i === profile.length - 1 && ends[1])));
  const rings = mid.map(([r, y]) => Array.from({ length: n }, (_, j) => { const a = 2 * Math.PI * j / n; return [r * Math.cos(a), y, r * Math.sin(a)]; }));
  return ringsGeo(rings, ends[0] && [0, ends[0][1], 0], ends[1] && [0, ends[1][1], 0], loop);
}
const spow = (w, e) => Math.sign(w) * Math.abs(w) ** e; // signed power, for the super shapes
function shapeGeo(p) {
  const n = segs(Math.max(...(p.s || [p.d, p.d2 || 0]))), k = Math.max(6, n / 4 | 0);
  if (p.type === 'wedge' || p.type === 'pyramid') { const P = polyOfSquare(p); return polyGeo(P.v, P.f); }
  if (p.type === 'sphere') { const g = revolve(Array.from({ length: 2 * k + 1 }, (_, i) => { const a = -Math.PI / 2 + Math.PI * i / (2 * k); return [Math.max(0, Math.cos(a)) * (i === 0 || i === 2 * k ? 0 : 0.5), Math.sin(a) * 0.5]; }), n); g.scale(...p.s); return g; }
  if (p.type === 'supersphere') {
    const e = p.e || 0.5, [x, y, z] = p.s.map(v => v / 2), rings = [];
    for (let i = 1; i < 2 * k; i++) { const u = -Math.PI / 2 + Math.PI * i / (2 * k); rings.push(Array.from({ length: n }, (_, j) => { const v = 2 * Math.PI * j / n; return [x * spow(Math.cos(u), e) * spow(Math.cos(v), e), y * spow(Math.sin(u), e), z * spow(Math.cos(u), e) * spow(Math.sin(v), e)]; })); }
    return ringsGeo(rings, [0, -y, 0], [0, y, 0]);
  }
  if (p.type === 'superellipse') {
    const e = p.e || 0.5, [x, y, z] = p.s.map(v => v / 2), ring = h => Array.from({ length: n }, (_, j) => { const v = 2 * Math.PI * j / n; return [x * spow(Math.cos(v), e), h, z * spow(Math.sin(v), e)]; });
    return ringsGeo([ring(-y), ring(y)], [0, -y, 0], [0, y, 0]);
  }
  if (p.type === 'cone') { const h = p.h / 2, r1 = p.d / 2, r2 = (p.d2 || 0) / 2; return revolve([[0, -h], ...(r1 > 1e-6 ? [[r1, -h]] : []), ...(r2 > 1e-6 ? [[r2, h]] : []), [0, h]], n); }
  if (p.type === 'capsule') {
    const r = p.d / 2, L = Math.max(0, p.h - p.d) / 2, prof = [];
    for (let i = 0; i <= k; i++) { const a = -Math.PI / 2 + Math.PI / 2 * i / k; prof.push([i === 0 ? 0 : r * Math.cos(a), -L + r * Math.sin(a)]); }
    for (let i = 0; i <= k; i++) { const a = Math.PI / 2 * i / k; prof.push([i === k ? 0 : r * Math.cos(a), L + r * Math.sin(a)]); }
    return revolve(L > 1e-6 ? prof : prof.filter((_, i) => i !== k + 1), n);
  }
  if (p.type === 'torus') { const R = (p.d - p.t) / 2, rt = p.t / 2; return revolve(Array.from({ length: 2 * k }, (_, i) => { const a = 2 * Math.PI * i / (2 * k); return [R + rt * Math.cos(a), rt * Math.sin(a)]; }), n, true); }
  if (p.type === 'screw') return revolve(screwProfile(p.m, p.head, p.h, FIT), segs(p.d || 6));
  if (p.type === 'gear' || p.type === 'nut' || p.type === 'thread' || p.type === 'joint' || p.type === 'jointcut') return mechGeo(p);
  throw new Error('unknown part type ' + p.type);
}
/* gears and nut traps: their pieces (mech.js) joined in the engine, around the origin along y; built once per shape
   (the newest 64 kept). Without the engine, a gear shows as a plain disc and a nut trap as its pieces overlapping. */
const mechBase = new Map();
function mechGeo(p) {
  const key = JSON.stringify([p.type, p.n, p.d, p.h, p.bore, p.ph, p.m, p.style, p.at, p.sl, p.jt, p.g, p.side, p.pts, p.gk, p.n2, p.bw, p.mo, p.rb, p.pt, p.type === 'thread' && p.kind, FIT]); let base = mechBase.get(key);
  if (!base) {
    base = M ? mechManifold(p) : null;
    if (!base) { // no engine yet: something of the right size
      if (p.type === 'gear' && p.gk === 'rack') { const r = rackDims(p.n, p.mo, p.rb); base = new THREE.BoxGeometry(r.L, p.h, r.depth).toNonIndexed(); }
      else if (p.type === 'gear' || p.type === 'thread') base = new THREE.CylinderGeometry(p.d / 2, p.d / 2, p.h, segs(p.d)).toNonIndexed();
      else if (p.type === 'joint' || p.type === 'jointcut') base = new THREE.BoxGeometry(...(p.type === 'joint' ? jointSpan(p) : [1, 1, 1])).toNonIndexed();
      else { const { e } = nutSpan(p); base = new THREE.BoxGeometry(...e).toNonIndexed(); }
    }
    mechBase.set(key, base); if (mechBase.size > 64) { const old = mechBase.keys().next().value; mechBase.get(old).dispose(); mechBase.delete(old); }
  }
  return base.clone();
}
/* bevel gears and GT2 pulleys, along y around the origin. Bevel: the spur outline pulled up while it narrows toward the
   apex (big end at the bottom). GT2: a disc with a round groove for each belt tooth, between two flanges. The bore
   (grown by the fit) goes straight through. */
function wheelManifold(p, track) {
  const b = boreOutline(p.bore, FIT), bore = b.length ? track(new M.CrossSection([b], 'Positive')) : null, h = p.h;
  let u;
  if (p.gk === 'bevel') {
    const B = bevelDims(p.n, p.d, p.n2, h), cs = track(new M.CrossSection([gearOutline(p.n, p.d, p.ph || 0)], 'Positive'));
    u = track(track(track(cs.extrude(h, 1, 0, [B.top, B.top])).rotate([-90, 0, 0])).translate([0, -h / 2, 0]));
  } else {
    const G = gt2Dims(p.n, p.bw || 6), R = G.od / 2, ring = (r, k) => Array.from({ length: k }, (_, i) => { const a = 2 * Math.PI * i / k; return [r * Math.cos(a), r * Math.sin(a)]; });
    const grooves = Array.from({ length: p.n }, (_, i) => { const a = 2 * Math.PI * i / p.n + (p.ph || 0) * Math.PI / 180, c = R - G.gc + 0; return ring(G.gr + FIT / 2, 20).map(([x, y]) => [x + c * Math.cos(a), y + c * Math.sin(a)]); });
    const core = track(track(new M.CrossSection([ring(R, Math.max(96, p.n * 8))], 'Positive')).subtract(track(new M.CrossSection(grooves, 'Positive'))));
    const fl = Math.min(1, h / 5), flange = track(new M.CrossSection([ring(p.d / 2, 96)], 'Positive'));
    const pieces = [track(pulled(core.toPolygons(), -h / 2 + fl - 0.01, h / 2 - fl + 0.01)), track(pulled(flange.toPolygons(), -h / 2, -h / 2 + fl)), track(pulled(flange.toPolygons(), h / 2 - fl, h / 2))];
    u = track(M.Manifold.union(pieces));
  }
  if (bore) u = track(u.subtract(track(pulled(bore.toPolygons(), -h, h))));
  return u;
}
// a 2D outline (points [x, y], the second along the part's own -z; or a list of outlines) pulled along y from y0 to
// y1, as a Manifold
function pulled(pts, y0, y1) {
  const cs = new M.CrossSection(Array.isArray(pts[0][0]) ? pts : [pts], 'Positive'), ex = cs.extrude(y1 - y0); cs.delete();
  const r = ex.rotate([-90, 0, 0]); ex.delete(); const t = r.translate([0, y0, 0]); r.delete(); return t;
}
function mechManifold(p) {
  const keep = []; const track = o => (keep.push(o), o);
  try {
    let u;
    if (p.type === 'joint' || p.type === 'jointcut') u = jointManifold(p, track);
    else if (p.type === 'gear' && p.gk === 'rack') u = track(pulled(rackOutline(p.n, p.mo, p.rb), -p.h / 2, p.h / 2));
    else if (p.type === 'gear' && (p.gk === 'bevel' || p.gk === 'gt2')) u = wheelManifold(p, track);
    else if (p.type === 'thread') { // the slice turned 360° per pitch as it is pulled: a right-handed helix
      const cs = track(new M.CrossSection([threadSlice(p.d, p.pt, p.kind === 'hole' ? FIT : 0)], 'Positive'));
      const ex = track(cs.extrude(p.h, Math.max(1, Math.ceil(p.h / p.pt * 24)), 360 * p.h / p.pt)); u = track(track(ex.rotate([-90, 0, 0])).translate([0, -p.h / 2, 0]));
    }
    else if (p.type === 'gear') {
      let cs = track(new M.CrossSection([gearOutline(p.n, p.d, p.ph || 0)], 'Positive'));
      const b = boreOutline(p.bore, FIT); if (b.length) cs = track(cs.subtract(track(new M.CrossSection([b], 'Positive'))));
      const ex = track(cs.extrude(p.h)); u = track(track(ex.rotate([-90, 0, 0])).translate([0, -p.h / 2, 0]));
    } else { // nut trap: the pieces joined, then centred on its box along x
      const { pieces, x0, x1 } = nutPieces(p, FIT), ring = (r, n, a0 = 0) => Array.from({ length: n }, (_, i) => { const a = a0 + 2 * Math.PI * i / n; return [r * Math.cos(a), r * Math.sin(a)]; });
      const parts = pieces.map(q => track(q.k === 'cyl' ? pulled(ring(q.r, 32), q.y0, q.y1) : q.k === 'hex' ? pulled(ring(q.ac / 2, 6, Math.PI / 2), q.y0, q.y1) : pulled([[q.x0, -q.w / 2], [q.x1, -q.w / 2], [q.x1, q.w / 2], [q.x0, q.w / 2]], q.y0, q.y1)));
      u = track(track(M.Manifold.union(parts)).translate([-(x0 + x1) / 2, 0, 0]));
    }
    const out = u.getMesh(), np = out.numProp, vp = out.vertProperties, n = vp.length / np, v = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) { v[k * 3] = vp[k * np]; v[k * 3 + 1] = vp[k * np + 1]; v[k * 3 + 2] = vp[k * np + 2]; }
    return creasedMesh(v, out.triVerts, Math.PI / 6);
  } catch (e) { console.warn('Could not build the ' + p.type, e); return null; }
  finally { keep.forEach(o => o.delete()); }
}
/* print-in-place joints (mech.js), in their own frame: the two bodies (or a chain's rings) with the print gap between
   them; and a jointcut, what a solid on one side may not fill: the other side's body grown by the gap, and a slab from
   the seam (the gap's middle) outward through the other side, d either side of the joint's middle along y */
function jointManifold(p, track) {
  const J = jointDims(p), g = J.g, S = 48, BIG = 300;
  const cylZ = (r, z0, z1) => track(track(M.Manifold.cylinder(z1 - z0, r, r, S)).translate([0, 0, z0]));
  const cylX = (r, x0, x1) => track(track(track(M.Manifold.cylinder(x1 - x0, r, r, S)).rotate([0, 90, 0])).translate([x0, 0, 0]));
  const ring = (R, r) => track(track(M.CrossSection.circle(r, 24)).translate([R, 0])); // a ring's section, turned about y
  const torus = (R, r) => { const cs = ring(R, r), t = track(cs.revolve(S)); return t; }; // lies flat in x-y, axis z
  const ball = r => track(M.Manifold.sphere(r, S));
  const U = list => track(M.Manifold.union(list)); // the pieces are tracked already
  let A, B; const grow = p.type === 'jointcut' ? g : 0;
  if (p.jt === 'hinge') {
    const h = J.h, k1 = [-h / 2, -h / 2 + J.kl], k3 = [h / 2 - J.kl, h / 2], k2 = [-h / 2 + J.kl + g, h / 2 - J.kl - g];
    const tube = (z) => track(cylZ(J.d / 2 + grow, z[0] - grow, z[1] + grow).subtract(cylZ(J.pin / 2 + g, z[0] - 1, z[1] + 1)));
    A = grow ? U([cylZ(J.d / 2 + g, k1[0] - g, k1[1] + g), cylZ(J.d / 2 + g, k3[0] - g, k3[1] + g)]) : U([tube(k1), tube(k3)]);
    const pinEnd = Math.min(J.kl - 0.6, J.kl * 0.75);
    B = U([cylZ(J.d / 2 + grow, k2[0] - grow, k2[1] + grow), cylZ(J.pin / 2 + grow, k1[1] - pinEnd - grow, k3[0] + pinEnd + grow)]);
  } else if (p.jt === 'ball') {
    const r = J.d / 2, cone = track(track(M.Manifold.cylinder(J.ro * 2, 0, J.ro * 2, S)).rotate([0, 90, 0])); // opening toward +x, 45°
    A = grow ? ball(J.ro + g) : track(track(ball(J.ro).subtract(ball(r + g))).subtract(cone));
    B = U([ball(r + grow), cylX(J.neck / 2 + grow, 0, J.reach + grow)]);
  } else if (p.jt === 'link') {
    const r = J.t / 2;
    // both tilted 45° about x, opposite ways (their planes at right angles), so both stand on the bed
    A = track(track(torus(J.R, r + grow).rotate([-45, 0, 0])).translate([-J.pitch / 2, 0, 0]));
    B = track(track(torus(J.R, r + grow).rotate([45, 0, 0])).translate([J.pitch / 2, 0, 0]));
  } else { // chain: every ring on its own
    const r = J.t / 2, rings = chainRings(p).map(({ c, T, tilt }) => {
      // a ring whose plane holds the path direction T and an up-direction turned by tilt about T
      const t0 = Math.hypot(...T) ? T.map(v => v / Math.hypot(...T)) : [1, 0, 0], up0 = Math.abs(t0[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
      const side = [t0[1] * up0[2] - t0[2] * up0[1], t0[2] * up0[0] - t0[0] * up0[2], t0[0] * up0[1] - t0[1] * up0[0]], sl = Math.hypot(...side), s1 = side.map(v => v / sl), u1 = [s1[1] * t0[2] - s1[2] * t0[1], s1[2] * t0[0] - s1[0] * t0[2], s1[0] * t0[1] - s1[1] * t0[0]];
      const a = tilt * Math.PI / 180, uu = u1.map((v, i) => v * Math.cos(a) + s1[i] * Math.sin(a)), nn = [t0[1] * uu[2] - t0[2] * uu[1], t0[2] * uu[0] - t0[0] * uu[2], t0[0] * uu[1] - t0[1] * uu[0]];
      // the ring's x along T, its y along uu, its axis (z) along nn, centred at c (a column-major 4 × 4)
      return track(torus(J.R, r).transform([...t0, 0, ...uu, 0, ...nn, 0, ...c, 1]));
    });
    return track(M.Manifold.union(rings));
  }
  if (p.type === 'joint') return track(M.Manifold.union([A, B]));
  const Y = J.d, slab = p.side === 'a' ? track(track(M.Manifold.cube([BIG, 2 * Y, 2 * BIG])).translate([-g / 2, -Y, -BIG])) : track(track(M.Manifold.cube([BIG, 2 * Y, 2 * BIG])).translate([g / 2 - BIG, -Y, -BIG]));
  return track(M.Manifold.union([slab, p.side === 'a' ? B : A]));
}
/* a box with rounded edges and corners (rr mm): the hull of a ball at each corner, shaded smooth over the rounds */
const roundBase = new Map();
function roundedBox(s, rr) {
  const r = Math.max(0.01, Math.min(rr, ...s.map(v => v / 2 - 0.005))), key = JSON.stringify([s, r]); let base = roundBase.get(key);
  if (!base) {
    const k = Math.max(3, Math.min(10, Math.round(r * 1.5))), pts = []; // segments per quarter round
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      const c = [sx * (s[0] / 2 - r), sy * (s[1] / 2 - r), sz * (s[2] / 2 - r)];
      for (let i = 0; i <= k; i++) { const a = Math.PI / 2 * i / k; for (let j = 0; j <= k; j++) { const b = Math.PI / 2 * j / k; pts.push([c[0] + sx * r * Math.cos(a) * Math.cos(b), c[1] + sy * r * Math.sin(a), c[2] + sz * r * Math.cos(a) * Math.sin(b)]); } }
    }
    if (M) {
      const h = M.Manifold.hull(pts);
      try { const out = h.getMesh(), np = out.numProp, vp = out.vertProperties, n = vp.length / np, v = new Float32Array(n * 3); for (let q = 0; q < n; q++) { v[q * 3] = vp[q * np]; v[q * 3 + 1] = vp[q * np + 1]; v[q * 3 + 2] = vp[q * np + 2]; } base = creasedMesh(v, out.triVerts, Math.PI / 5); }
      finally { h.delete(); }
    } else { base = new ConvexGeometry(pts.map(w => new V3(...w))); base.deleteAttribute('uv'); }
    roundBase.set(key, base); if (roundBase.size > 64) { const old = roundBase.keys().next().value; roundBase.get(old).dispose(); roundBase.delete(old); }
  }
  return base.clone();
}
// the inside of a hollow part (p.wall mm thick): a cutter of the same shape, wall smaller all round, poking out of the
// open end ('top' = the part's up or axis end, 'both' = through). Null when the part isn't hollow or the wall is too thick.
export function innerOf(p) {
  const w = p.wall; if (!(w > 0) || p.kind !== 'solid' || ['poly', 'mesh', 'text', 'line', 'model', 'extrude', 'revolve', 'litho', ...MECH].includes(p.type)) return null;
  const q = JSON.parse(JSON.stringify(p)); ['wall', 'open', 'paint', 'sym', 'mir', 'symc'].forEach(k => delete q[k]); q.kind = 'hole';
  if (Array.isArray(q.s)) { q.s = q.s.map(v => v - 2 * w); if (q.rr) q.rr = Math.max(0, q.rr - w); }
  else if (p.type === 'torus') { q.t -= 2 * w; return q.t > 0.1 ? q : null; }
  else { q.d -= 2 * w; q.h -= 2 * w; if (p.type === 'cone') q.d2 = Math.max(0, (p.d2 || 0) - 2 * w); }
  if ((q.s && q.s.some(v => v <= 0.1)) || q.d <= 0.1 || q.h <= 0.1) return null;
  // each open side: the cutter reaches w + 1 past the wall there. Along an axial part's axis its height grows; across
  // it (or any side of a sized part) it is stretched, so a round part opens in a slot as tall as its inside
  const sides = openSides(p), a = AXIAL.includes(p.type) ? AX.indexOf(p.axis) : -1, E = q.s ? q.s.slice() : (() => { const e = [q.d, q.d, q.d]; e[a] = q.h; return e; })();
  const shift = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const lo = sides.includes(2 * k), hi = sides.includes(2 * k + 1), g = (lo + hi) * (w + 1); if (!g) continue;
    shift[k] = (hi - lo) * (w + 1) / 2;
    if (q.s) q.s[k] += g; else if (k === a) q.h += g; else { q.sc = (q.sc || [1, 1, 1]).slice(); q.sc[k] *= (E[k] + g) / E[k]; }
  }
  const off = rotP(p, shift); q.p = q.p.map((v, i) => v + off[i]); return q;
}
// an editable solid's faces as flat-shaded triangles (each face fanned from its first corner), around the origin;
// grow enlarges it slightly about its centre
function polyGeo(v, f, grow = 0) {
  const m = Math.max(1e-6, ...v.flat().map(Math.abs)), s = 1 + grow / (2 * m), pos = [];
  for (const loop of f) for (let i = 1; i + 1 < loop.length; i++) for (const j of [loop[0], loop[i], loop[i + 1]]) pos.push(v[j][0] * s, v[j][1] * s, v[j][2] * s);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g;
}
// geometry for picking components: the uncut part's triangles, and faceOf[triangle] = the face it belongs to
// (cylinders and cones: 0 low cap, 1 high cap, 2 side; null for other smooth shapes)
export function pickGeo(p) {
  if (p.type === 'cyl' || p.type === 'cone') {
    const g = new THREE.CylinderGeometry(p.type === 'cone' ? (p.d2 || 0) / 2 : p.d / 2, p.d / 2, p.h, segs(p.d)), faceOf = new Int32Array(g.index.count / 3);
    for (const gr of g.groups) for (let t = gr.start / 3; t < (gr.start + gr.count) / 3; t++) faceOf[t] = [2, 1, 0][gr.materialIndex];
    if (p.axis === 'x') g.rotateZ(Math.PI / 2); else if (p.axis === 'z') g.rotateX(Math.PI / 2);
    if (p.sc) g.scale(...p.sc);
    turn(g, p); g.translate(p.p[0], p.p[1], p.p[2]); return { geo: g, faceOf };
  }
  const P = polyOf(p); if (!P) return null; // smooth shapes have no faces to pick
  const g = polyGeo(P.v, P.f), faceOf = [];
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
// a clip (keepIn: an inlay keeps only what lies inside that part's shape), then the holes
function clipIn(a, ins, track) { return ins.length ? track(a.intersect(track(M.Manifold.union(ins.map(h => track(toManifold(geoOf(h)))))))) : a; }
const splitCut = hs => [hs.filter(h => !h.keepIn), hs.filter(h => h.keepIn)];
function cutWithManifold(p, hs0) {
  const keep = []; const track = o => (keep.push(o), o), [hs, ins] = splitCut(hs0);
  try {
    let a = clipIn(track(toManifold(geoOf(p, ins.length ? 0.02 : 0))), ins, track); // an inlay is built as big as the carve's cutter, so it fills exactly what was cut
    if (hs.length) { const cutters = M.Manifold.union(hs.map(h => track(toManifold(geoOf(h, 0.02))))); track(cutters); a = track(a.subtract(cutters)); }
    if (a.status && a.status() !== 'NoError' && a.status().value !== 0) throw new Error('Manifold status ' + a.status());
    return fromManifold(a);
  } finally { keep.forEach(o => o.delete()); }
}
// an imported mesh's slot per triangle (its colours through cmap; no colour = the part's own slot), or null
function triSlots(p) {
  const m = p.type === 'mesh' ? meshes.get(p.mesh) : null; if (!m || !m.c) return null;
  const map = p.cmap || [], own = p.color || 0, out = new Uint8Array(m.c.length);
  for (let t = 0; t < m.c.length; t++) { const k = m.c[t]; out[t] = k === 255 ? own : map[k] ?? Math.min(k, 15); }
  return out;
}
// cut a coloured mesh with Manifold, keeping each triangle's slot: Manifold says which input triangle every output
// triangle came from (faceID), and walls cut by holes take the part's own slot. { geo, slots }
function cutColoured(p, hs0, tri) {
  const keep = []; const track = o => (keep.push(o), o), [hs, ins] = splitCut(hs0);
  try {
    // the library's shared corners, placed like the part (scale, turn, move); no corner joining needed
    const lib = meshes.get(p.mesh), sc = p.sc || [1, 1, 1], R = p.rot ? rotMat(p.rot) : null, nv = lib.v.length / 3, wp = new Float32Array(lib.v.length);
    for (let k = 0; k < nv; k++) {
      const x = lib.v[k * 3] * sc[0], y = lib.v[k * 3 + 1] * sc[1], z = lib.v[k * 3 + 2] * sc[2];
      wp[k * 3] = (R ? R[0] * x + R[1] * y + R[2] * z : x) + p.p[0]; wp[k * 3 + 1] = (R ? R[3] * x + R[4] * y + R[5] * z : y) + p.p[1]; wp[k * 3 + 2] = (R ? R[6] * x + R[7] * y + R[8] * z : z) + p.p[2];
    }
    let tv = lib.i; if (sc[0] * sc[1] * sc[2] < 0) { tv = lib.i.slice(); for (let k = 0; k < tv.length; k += 3) { const t = tv[k + 1]; tv[k + 1] = tv[k + 2]; tv[k + 2] = t; } }
    const nt = tv.length / 3, id = M.Manifold.reserveIDs(1);
    const mesh = new M.Mesh({ numProp: 3, vertProperties: wp, triVerts: new Uint32Array(tv), runIndex: new Uint32Array([0, nt * 3]), runOriginalID: new Uint32Array([id]), faceID: Uint32Array.from({ length: nt }, (_, k) => k) });
    let a = track(new M.Manifold(mesh));
    if (a.status && a.status() !== 'NoError' && a.status().value !== 0) throw new Error('Manifold status ' + a.status());
    a = clipIn(a, ins, track);
    if (hs.length) { const cutters = track(M.Manifold.union(hs.map(h => track(toManifold(geoOf(h, 0.02)))))); a = track(a.subtract(cutters)); }
    const out = a.getMesh(), n = out.triVerts.length / 3, slots = new Uint8Array(n).fill(p.color || 0);
    for (let r = 0; r < out.runOriginalID.length; r++) if (out.runOriginalID[r] === id) for (let t = out.runIndex[r] / 3; t < out.runIndex[r + 1] / 3; t++) slots[t] = tri[out.faceID[t]] ?? (p.color || 0);
    const vp = out.vertProperties, np = out.numProp, pa = new Float32Array(vp.length / np * 3); for (let k = 0; k < vp.length / np; k++) { pa[k * 3] = vp[k * np]; pa[k * 3 + 1] = vp[k * np + 1]; pa[k * 3 + 2] = vp[k * np + 2]; }
    return { geo: creasedMesh(pa, out.triVerts), slots }; // keeps the triangle order
  } finally { keep.forEach(o => o.delete()); }
}
function cutWithFallback(p, hs) {
  hs = hs.filter(h => !h.keepIn); // no clipping without the engine
  let a = new Brush(geoOf(p)); a.updateMatrixWorld();
  if (!hs.length) return a.geometry.toNonIndexed();
  for (const h of hs) { const b = new Brush(geoOf(h, 0.02)); b.updateMatrixWorld(); try { a = ev.evaluate(a, b, SUBTRACTION); } catch (e) { console.warn('CSG failed', e); } }
  return a.geometry;
}
/* an SVG drawing (svg.js readSvg items, mm, y up) as one solid h thick, k = scale: each colour keeps only what shows
   (later shapes cover earlier ones), strokes become their outline (round joins and ends), each colour is extruded and
   all are joined, a colour per triangle. Returns what importer.repairMesh reads (printer x, y, z); null if empty. */
export function svgSolid(items, h, k = 1) {
  if (!M) throw new Error('The geometry engine is still loading; try again in a moment');
  const keep = []; const track = o => (keep.push(o), o);
  const ccw = P => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return a < 0 ? P.slice().reverse() : P; };
  const sc = P => P.map(([x, y]) => [x * k, y * k]);
  const strokeOf = it => { // each segment a rectangle and each corner a disc, all wound the same way, filled as one
    const r = it.stroke * k / 2, n = Math.max(8, Math.min(32, Math.ceil(r * 8))), polys = [];
    const disc = ([x, y]) => Array.from({ length: n }, (_, j) => [x + r * Math.cos(2 * Math.PI * j / n), y + r * Math.sin(2 * Math.PI * j / n)]);
    for (const L of it.lines) {
      const P = sc(L.pts); if (L.closed) P.push(P[0]);
      for (let i = 0; i + 1 < P.length; i++) {
        const [a, b] = [P[i], P[i + 1]], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); if (l < 1e-9) continue;
        const nx = -dy / l * r, ny = dx / l * r; polys.push(ccw([[a[0] + nx, a[1] + ny], [a[0] - nx, a[1] - ny], [b[0] - nx, b[1] - ny], [b[0] + nx, b[1] + ny]]));
      }
      for (const q of P) polys.push(disc(q));
    }
    return polys.length ? track(new M.CrossSection(polys, 'Positive')) : null;
  };
  try {
    const cols = [], regions = []; let covered = null;
    for (let i = items.length - 1; i >= 0; i--) { // top first: each shape keeps what nothing above it covers
      const it = items[i], cs = it.stroke ? strokeOf(it) : track(new M.CrossSection(it.polys.map(sc), it.rule)); if (!cs || cs.area() < 1e-6) continue;
      const vis = covered ? track(cs.subtract(covered)) : cs; covered = covered ? track(covered.add(cs)) : cs;
      if (vis.area() < 1e-4) continue;
      let c = cols.indexOf(it.col); if (c < 0) { c = cols.length; cols.push(it.col); regions.push([]); } regions[c].push(vis);
    }
    const ids = new Map(), solids = [];
    regions.forEach((list, c) => { const u = track(M.CrossSection.union(list)); if (u.area() < 1e-4) return; const m = track(track(u.extrude(h)).asOriginal()); ids.set(m.originalID(), c); solids.push(m); });
    if (!solids.length) return null;
    const u = track(M.Manifold.union(solids)), out = u.getMesh(), np = out.numProp, vp = out.vertProperties, nv = vp.length / np, nt = out.triVerts.length / 3;
    const pos = new Float32Array(nv * 3); for (let v = 0; v < nv; v++) { pos[v * 3] = vp[v * np]; pos[v * 3 + 1] = vp[v * np + 1]; pos[v * 3 + 2] = vp[v * np + 2]; }
    const tc = new Uint8Array(nt); for (let r = 0; r < out.runOriginalID.length; r++) for (let t = out.runIndex[r] / 3; t < out.runIndex[r + 1] / 3; t++) tc[t] = ids.get(out.runOriginalID[r]) ?? 0;
    return { pos, idx: new Uint32Array(out.triVerts), tc: cols.length > 1 ? tc : null, cols: cols.length > 1 ? cols : null, unit: 1, colour: cols[0] };
  } finally { keep.forEach(o => o.delete()); }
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

const ENGINE_BUILT = ['line', 'model', 'extrude', 'revolve', 'text'];
// cut a part by its holes: { geo, slots } (slots = a slot per triangle for an imported mesh with colours, else null)
function cutPart(p, hs, tri) {
  let geo = null, slots = null;
  // nothing cuts it: an imported mesh, or a shape the engine already built (a line, model, extrusion, revolve or text),
  // is drawn as it is; another round trip would only cost time (and can split off empty slivers)
  if ((p.type === 'mesh' || (M && ENGINE_BUILT.includes(p.type))) && !hs.length) { geo = geoOf(p); slots = tri; }
  else if (M) { try { if (tri) ({ geo, slots } = cutColoured(p, hs, tri)); else geo = cutWithManifold(p, hs); } catch (e) { console.warn('Manifold rejected a shape; using the fallback engine for it', e); } }
  if (!geo) { geo = cutWithFallback(p, hs); if (tri && !hs.length) slots = tri; } // the fallback keeps triangle order only when nothing cuts it
  return { geo, slots };
}
const holesOn = (p, holes) => { const bb = bbox(p), inner = innerOf(p); return holes.filter(h => overlap(bb, bbox(h))).concat(inner ? [inner] : []); };
const shapeKey = q => [q.type, q.p, q.s, q.d, q.d2, q.h, q.t, q.e, q.axis, q.sides, q.v, q.f, q.rot, q.wall, q.open, q.sc, q.mesh, q.ms, q.mesh && meshes.has(q.mesh), q.txt, q.font, q.fs, q.al, q.type === 'line' ? lineKey(q) : q.type === 'model' ? modelKey(q) : q.type === 'extrude' ? sweepKey(q) : q.type === 'revolve' ? JSON.stringify([q.sec, q.deg, q.ax, q.ar, q.o]) : 0, q.twist,
  q.type === 'joint' || q.type === 'jointcut' ? [q.jt, q.g, q.side, q.pts] : 0, q.rr, q.rnd, q.trim, q.lat, q.type === 'litho' ? lithoKey(q) : 0, q.type === 'joiner' ? [q.jk, q.kind, q.kind === 'hole' ? FIT : 0] : 0, q.chamf ? [q.chamf, bbox(q).min[1] < 0.02] : 0, q.shell || q.lamp ? [q.shell, q.lamp, q.drain] : 0, MECH.includes(q.type) ? [q.n, q.bore, q.ph, q.m, q.head, q.style, q.at, q.sl, q.gk, q.n2, q.bw, q.mo, q.rb, q.pt, q.kind, FIT] : q.fit ? FIT : 0];

/* Smooth blend: a rounded seam (radius p.blend mm) where a solid meets each partner, a solid it touches.
   Built from signed distances to the two cut surfaces: their circular smooth-min (radius r) is the blended shape,
   and only the fillet is kept (the part outside both, plus a skin that sinks into them so the union is sound).
   Manifold.levelSet samples it on a grid; the fillet minus the partner is added to the part. */
const BLEND_CREASE = Math.PI / 4; // shading and outlines on a blended part: smooth across bends under 45°
const BLEND_RAYS = [[0.5376, 0.6213, 0.5704], [-0.7071, 0.3162, 0.6325], [0.2673, -0.8018, 0.5345]].map(d => new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(...d).normalize()));
// signed distance to a closed surface (positive inside, as levelSet wants), or null when farther than far;
// the nearest surface point is left in .at and its face's outward normal in .n
function sdfOf(geo) {
  const bvh = new MeshBVH(geo, { indirect: true }), pos = geo.attributes.position, ix = geo.index;
  const q = new THREE.Vector3(), hit = { point: new THREE.Vector3() }, tri = new THREE.Triangle(), bc = new THREE.Vector3(), n = new THREE.Vector3();
  const corner = (t, j, v) => v.fromBufferAttribute(pos, ix ? ix.getX(t * 3 + j) : t * 3 + j);
  const f = (x, y, z, far) => {
    q.set(x, y, z); if (!bvh.closestPointToPoint(q, hit, 0, far)) return null;
    const t = hit.faceIndex, d = hit.distance;
    corner(t, 0, tri.a); corner(t, 1, tri.b); corner(t, 2, tri.c); tri.getBarycoord(hit.point, bc); tri.getNormal(n); if (d < 1e-7) return 0;
    // nearest point inside a face: that face says which side; on an edge or corner, three rays vote (inside = odd crossings)
    if (Math.min(bc.x, bc.y, bc.z) > 1e-3) return n.dot(q.sub(hit.point)) < 0 ? d : -d;
    let odd = 0; for (const r of BLEND_RAYS) { r.origin.set(x, y, z); odd += bvh.raycast(r, THREE.DoubleSide).length & 1; }
    return odd >= 2 ? d : -d;
  };
  f.at = hit.point; f.n = n; return f;
}
// the fillet between surfaces gA (this part) and gB (a partner) as a Manifold (caller deletes), outside B, or null
function filletPiece(gA, gB, da, r, edge, A) {
  gA.computeBoundingBox(); gB.computeBoundingBox();
  const a = gA.boundingBox, b = gB.boundingBox, pad = 1.3 * r + 3 * edge, min = [], max = [];
  for (let i = 0; i < 3; i++) { min.push(Math.max(a.min.getComponent(i), b.min.getComponent(i)) - pad); max.push(Math.min(a.max.getComponent(i), b.max.getComponent(i)) + pad); if (min[i] >= max[i]) return null; }
  // the fillet's surface sits `sink` below the true seam, so where it thins out it dips into the shapes at an angle and
  // the boolean traces a clean line there (a sliver too thin for the grid would come out ragged); it ends where the
  // blend zone does, out of sight, inside them (sink deep, below the grid's zigzag along that crease). The seam is worked out with a slightly bigger radius R so that, sunk, it still reaches as far
  // into the corner as a radius-r round would (for flat faces it is exactly that round, lowered)
  const db = sdfOf(gB), skin = 2 * edge, sink = edge / 2, R = r + sink * Math.SQRT2 / (Math.SQRT2 - 1), far = 1.3 * R + skin + edge;
  const ca = new THREE.Vector3(), cb = new THREE.Vector3(), na = new THREE.Vector3(), nb = new THREE.Vector3(), c = new THREE.Vector3(), out = new THREE.Vector3();
  // > 0 inside the fillet: inside the smooth union, at most `skin` deep in either shape, where the seam bulges
  const f = ([x, y, z]) => {
    const p = da(x, y, z, far); if (p === null) return -far; // far from this part's surface: no fillet here
    ca.copy(da.at); na.copy(da.n); const q = db(x, y, z, far); if (q === null) return -far; cb.copy(db.at); nb.copy(db.n);
    const mx = Math.max(p, q), h = Math.max(R - Math.abs(p - q), 0) / R; if (h <= 0) return Math.min(mx - sink, skin - mx, R - Math.abs(p - q));
    // the rolling-ball test, so only inside corners fill: the ball of radius r touching the nearest surface just behind
    // this point; if it fits clear of both shapes (faces running flush, an outside corner, the far side of a thin
    // plate) the point stays open and the bulge fades away
    let w = 1;
    if (p <= 0 || q <= 0) {
      const onA = p > 0 ? true : q > 0 ? false : -p <= -q, d = Math.abs(onA ? p : q);
      c.copy(onA ? ca : cb); out.set(x, y, z).sub(c); if (d > 1e-5) out.multiplyScalar((p > 0 || q > 0 ? -1 : 1) / d); else out.copy(onA ? na : nb);
      out.multiplyScalar(r).add(c); const ab = da(out.x, out.y, out.z, 2 * r), bb = db(out.x, out.y, out.z, 2 * r);
      const clear = Math.min(ab === null ? 2 * r : -ab, bb === null ? 2 * r : -bb), k = Math.min(1, Math.max(0, (r - clear - 0.02 * r) / (0.08 * r)));
      w = k * k * (3 - 2 * k);
    }
    const bulge = w * R * 0.5 * (1 + h - Math.sqrt(1 - h * (h - 2)));
    return Math.min(mx + bulge - sink, skin - mx, R - Math.abs(p - q));
  };
  const keep = []; const track = o => (keep.push(o), o);
  try {
    const L = track(M.Manifold.levelSet(f, { min, max }, edge, 0, edge / 40)), B = track(toManifold(gB)), out = track(L.subtract(B));
    // keep only the pieces that really join this part (a thin partner can bulge on its far side too)
    const good = out.decompose().filter(piece => { track(piece); const i = track(piece.intersect(A)); return i.volume() > skin * skin * edge; });
    return good.length ? M.Manifold.union(good) : null;
  } finally { keep.forEach(o => o.delete()); }
}
// the part's cut surface with its fillets added and its holes cut again; { geo, slots }
function blendOn(p, base, slots, partnerGeos, hs) {
  const r = p.blend, edge = Math.min(1, Math.max(0.2, r / 3)), keep = []; const track = o => (keep.push(o), o);
  try {
    // the part keeps each triangle's slot through the union (its own mesh ID and face IDs); fillets take the part's slot
    const w = base.clone(); for (const k of Object.keys(w.attributes)) if (k !== 'position') w.deleteAttribute(k);
    const m = mergeVertices(w); w.dispose(); const nt = m.index.count / 3, id = M.Manifold.reserveIDs(1);
    let A = track(new M.Manifold(new M.Mesh({ numProp: 3, vertProperties: new Float32Array(m.attributes.position.array), triVerts: new Uint32Array(m.index.array),
      runIndex: new Uint32Array([0, nt * 3]), runOriginalID: new Uint32Array([id]), faceID: Uint32Array.from({ length: nt }, (_, k) => k) }))); m.dispose();
    const da = sdfOf(base), pieces = [];
    for (const g of partnerGeos) { const f = filletPiece(base, g, da, r, edge, A); if (f) pieces.push(track(f)); }
    if (!pieces.length) return null;
    let u = track(M.Manifold.union([A, ...pieces]));
    if (hs.length) u = track(u.subtract(track(M.Manifold.union(hs.map(h => track(toManifold(geoOf(h, 0.02))))))));
    // tiny sealed bubbles the grid can leave at the seam are separate inside-out shells: drop them
    const shells = u.decompose(); shells.forEach(track); const solid = shells.filter(s => s.volume() > 0);
    if (solid.length < shells.length) u = track(M.Manifold.union(solid));
    const out = u.getMesh(), n = out.triVerts.length / 3, own = p.color || 0, sl = slots ? new Uint8Array(n).fill(own) : null;
    if (sl) for (let k = 0; k < out.runOriginalID.length; k++) if (out.runOriginalID[k] === id) for (let t = out.runIndex[k] / 3; t < out.runIndex[k + 1] / 3; t++) sl[t] = slots[out.faceID[t]] ?? own;
    const vp = out.vertProperties, np = out.numProp, pa = new Float32Array(vp.length / np * 3); for (let k = 0; k < vp.length / np; k++) { pa[k * 3] = vp[k * np]; pa[k * 3 + 1] = vp[k * np + 1]; pa[k * 3 + 2] = vp[k * np + 2]; }
    // a fillet meets the faces at up to about 30°: shaded smooth across that, so the seam reads as one surface
    return { geo: creasedMesh(pa, out.triVerts, BLEND_CREASE), slots: sl };
  } catch (e) { console.warn('Smooth blend failed; showing the part without it', e); return null; }
  finally { keep.forEach(o => o.delete()); }
}
/* Twist (Modify slot): a part turned more and more along one of its own axes, by twist.a degrees from one end to the
   other (twist.ax: 0 x, 1 y, 2 z of the part before its rot). Applied to the cut surface, so its holes twist with it;
   the surface is first split into short edges so it bends smoothly. */
function twistOn(p, geo, slots) {
  const keep = []; const track = o => (keep.push(o), o);
  try {
    const R = p.rot ? rotMat(p.rot) : [1, 0, 0, 0, 1, 0, 0, 0, 1], ax = p.twist.ax ?? 1, e = extSquare(p), len = e[ax] || 1, a = p.twist.a * Math.PI / 180;
    const w = geo.clone(); for (const k of Object.keys(w.attributes)) if (k !== 'position') w.deleteAttribute(k);
    const m = mergeVertices(w); w.dispose(); const nt = m.index.count / 3, id = M.Manifold.reserveIDs(1);
    const A = track(new M.Manifold(new M.Mesh({ numProp: 3, vertProperties: new Float32Array(m.attributes.position.array), triVerts: new Uint32Array(m.index.array),
      runIndex: new Uint32Array([0, nt * 3]), runOriginalID: new Uint32Array([id]), faceID: Uint32Array.from({ length: nt }, (_, k) => k) }))); m.dispose();
    const fine = track(A.refineToLength(Math.max(0.4, Math.max(...e) / 60)));
    const [i, j] = [[1, 2], [2, 0], [0, 1]][ax], c = p.p;
    const out = track(fine.warp(v => {
      const d = [v[0] - c[0], v[1] - c[1], v[2] - c[2]], L = [R[0] * d[0] + R[3] * d[1] + R[6] * d[2], R[1] * d[0] + R[4] * d[1] + R[7] * d[2], R[2] * d[0] + R[5] * d[1] + R[8] * d[2]]; // into the part's own frame
      const t = a * Math.min(1, Math.max(0, (L[ax] + len / 2) / len)), cs = Math.cos(t), sn = Math.sin(t), u = L[i], w2 = L[j];
      L[i] = u * cs - w2 * sn; L[j] = u * sn + w2 * cs;
      v[0] = c[0] + R[0] * L[0] + R[1] * L[1] + R[2] * L[2]; v[1] = c[1] + R[3] * L[0] + R[4] * L[1] + R[5] * L[2]; v[2] = c[2] + R[6] * L[0] + R[7] * L[1] + R[8] * L[2];
    })).getMesh();
    const n = out.triVerts.length / 3, own = p.color || 0, sl = slots ? new Uint8Array(n).fill(own) : null;
    if (sl) for (let k = 0; k < out.runOriginalID.length; k++) if (out.runOriginalID[k] === id) for (let t = out.runIndex[k] / 3; t < out.runIndex[k + 1] / 3; t++) sl[t] = slots[out.faceID[t]] ?? own;
    const vp = out.vertProperties, np = out.numProp, pa = new Float32Array(vp.length / np * 3); for (let k = 0; k < vp.length / np; k++) { pa[k * 3] = vp[k * np]; pa[k * 3 + 1] = vp[k * np + 1]; pa[k * 3 + 2] = vp[k * np + 2]; }
    return { geo: creasedMesh(pa, out.triVerts, BLEND_CREASE), slots: sl };
  } catch (e) { console.warn('Twist failed; showing the part without it', e); return null; }
  finally { keep.forEach(o => o.delete()); }
}
/* Revolve parts (Modify slot): a cross-section sec (polygons of [r, y]: r out from the axis, y along it) turned deg
   degrees about the axis through o (ax along it, ar = where 0° points). */
const revolveBase = new Map();
function revolveGeo(p, grow) {
  const key = JSON.stringify([p.sec, p.deg, p.ax, p.ar, p.o, grow]); let base = revolveBase.get(key);
  if (!base) {
    if (!M || !p.sec || !p.sec.length) return emptyGeo();
    const keep = []; const track = o => (keep.push(o), o);
    try {
      let cs = track(new M.CrossSection(p.sec, 'NonZero')); if (grow) cs = track(cs.offset(grow / 2, 'Round'));
      const R = Math.max(1, ...p.sec.flat().map(w => w[0])), segs = Math.max(24, Math.min(160, Math.ceil(2 * Math.PI * R / 0.8)));
      const m = track(cs.revolve(segs, Math.min(360, Math.max(1, p.deg || 360)))), { X, Y, Z } = revolveFrame(p), o = p.o || [0, 0, 0];
      // engine frame: x out along ar, y = ax × ar, z along ax
      const out = track(m.warp(v => { const x = v[0], y = v[1], z = v[2]; for (let k = 0; k < 3; k++) v[k] = o[k] + X[k] * x + Y[k] * y + Z[k] * z; })).getMesh();
      const np = out.numProp, vp = out.vertProperties, n = vp.length / np, vv = new Float32Array(n * 3);
      for (let k = 0; k < n; k++) { vv[k * 3] = vp[k * np]; vv[k * 3 + 1] = vp[k * np + 1]; vv[k * 3 + 2] = vp[k * np + 2]; }
      base = creasedMesh(vv, out.triVerts, Math.PI / 6);
    } catch (e) { console.warn('Revolve failed', e); base = emptyGeo(); }
    finally { keep.forEach(o => o.delete()); }
    revolveBase.set(key, base); if (revolveBase.size > 32) { const old = revolveBase.keys().next().value; revolveBase.get(old).dispose(); revolveBase.delete(old); }
  }
  return placeBase(p, base, 0);
}
// the cross-section of a cut surface (world) through the plane holding the axis (point o, direction ax) and pointing
// out along ar: polygons of [r, y] on the ar side (what the Revolve tool turns); [] when the plane misses it
export function sectionOf(geo, o, ax, ar) {
  if (!M) return [];
  const keep = []; const track = o2 => (keep.push(o2), o2);
  try {
    const { X, Y, Z } = revolveFrame({ ax, ar }), w = geo.clone(); for (const k of Object.keys(w.attributes)) if (k !== 'position') w.deleteAttribute(k);
    const m = mergeVertices(w); w.dispose();
    const A = track(new M.Manifold(new M.Mesh({ numProp: 3, vertProperties: new Float32Array(m.attributes.position.array), triVerts: new Uint32Array(m.index.array) }))); m.dispose();
    // into a frame where the section plane is z = 0: x along ar, y along ax, z = across
    const F = track(A.warp(v => { const d = [v[0] - o[0], v[1] - o[1], v[2] - o[2]]; v[0] = d[0] * X[0] + d[1] * X[1] + d[2] * X[2]; v[1] = d[0] * Z[0] + d[1] * Z[1] + d[2] * Z[2]; v[2] = -(d[0] * Y[0] + d[1] * Y[1] + d[2] * Y[2]); }));
    const cs = track(F.slice(0)), right = track(track(M.CrossSection.square([1e5, 1e5])).translate([0, -5e4])), half = track(cs.intersect(right));
    return half.toPolygons().map(poly => poly.map(([x, y]) => [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4])).filter(poly => poly.length >= 3);
  } catch (e) { console.warn('Section failed', e); return []; }
  finally { keep.forEach(o2 => o2.delete()); }
}
/* 3D texture painting (texture.js): the cut surface welded, split finer where textured and moved out or in by each
   texture's height. Hole walls are found by testing just outside each triangle against the holes that cut the part.
   Returns { geo, slots, info } or null (nothing textured). */
function inHoleTest(hs) {
  if (!hs.length) return null;
  const items = hs.map(h => { const g = geoOf(h, 0.02); g.computeBoundingBox(); return { g, bb: g.boundingBox, bvh: new MeshBVH(g) }; });
  const rays = BLEND_RAYS.map(r => r.clone()), q = new THREE.Vector3();
  const test = (x, y, z) => {
    q.set(x, y, z);
    for (const it of items) {
      if (!it.bb.containsPoint(q)) continue;
      let odd = 0; for (const r of rays) { r.origin.copy(q); odd += it.bvh.raycast(r, THREE.DoubleSide).length & 1; }
      if (odd >= 2) return true;
    }
    return false;
  };
  test.dispose = () => items.forEach(it => it.g.dispose());
  return test;
}
/* fur printed as strands (texture.js): the tabs (8 corners each) and any bridge walls joined to the surface in one
   union. The surface keeps each triangle's slot (its own mesh ID and face IDs); strands and walls take the part's slot. */
function furOn(p, r) {
  const keep = []; const track = o => (keep.push(o), o);
  try {
    const nt = r.idx.length / 3, id = M.Manifold.reserveIDs(1), own = p.color || 0;
    const body = track(new M.Manifold(new M.Mesh({ numProp: 3, vertProperties: r.pos, triVerts: r.idx, runIndex: new Uint32Array([0, nt * 3]), runOriginalID: new Uint32Array([id]), faceID: Uint32Array.from({ length: nt }, (_, k) => k) })));
    const parts = [body], T = r.extra.tabs;
    for (let k = 0; k < T.length; k += 24) { const pts = []; for (let i = 0; i < 8; i++) pts.push([T[k + i * 3], T[k + i * 3 + 1], T[k + i * 3 + 2]]); parts.push(track(M.Manifold.hull(pts))); }
    for (const w of r.extra.walls) { // a ring round the roots' outline, standing on the bed: the bridges' far end
      const ring = [w.hull.map(([x, z]) => [x, -z])]; // plan: x and printer y (= −z)
      const outer = track(track(new M.CrossSection(ring, 'NonZero')).offset(w.off + w.t, 'Miter')), inner = track(track(new M.CrossSection(ring, 'NonZero')).offset(w.off, 'Miter'));
      const band = track(outer.subtract(inner)), solid = track(band.extrude(Math.max(0.4, w.y1)));
      parts.push(track(solid.rotate([-90, 0, 0]))); // extrude runs along +Z; turned so it stands up from the bed (world Y up)
    }
    const u = track(M.Manifold.union(parts)), out = u.getMesh(), n = out.triVerts.length / 3, sl = new Uint8Array(n).fill(own);
    for (let k = 0; k < out.runOriginalID.length; k++) if (out.runOriginalID[k] === id) for (let t = out.runIndex[k] / 3; t < out.runIndex[k + 1] / 3; t++) sl[t] = r.slots ? r.slots[out.faceID[t]] ?? own : own;
    const vp = out.vertProperties, np = out.numProp, pa = new Float32Array(vp.length / np * 3); for (let k = 0; k < vp.length / np; k++) { pa[k * 3] = vp[k * np]; pa[k * 3 + 1] = vp[k * np + 1]; pa[k * 3 + 2] = vp[k * np + 2]; }
    return { geo: creasedMesh(pa, out.triVerts, BLEND_CREASE), slots: r.slots ? sl : null, info: { ...r.info, tris: n } };
  } catch (e) { console.warn('Fur strands failed; showing the part without them', e); return null; }
  finally { keep.forEach(o => o.delete()); }
}
/* hollowing any part from slices (the part turned so world y is the engine's z): layer k's cavity is the part's
   cross-section there pulled in by the wall w, and kept w below the part's top (the cross-section w higher, pulled in).
   Shell (closed): also w above its bottom, so the cavity is sealed; a drain hole (Ø drain) goes up through the middle
   of the bottom into it. Lamp: worked out from the top down, each layer's cavity at most one step wider than the one
   above, so its roof never overhangs past 45° (it steps in like an attic), and open through the bottom.
   Returns the hollowed surface with the outside's slots kept (new faces take the part's own) and inner = 1 per
   triangle that faces the cavity (textures leave those alone). */
/* lattices (p.lat { k, cell, w, seed }), cut from the part as it ends up (holes, blend, hollow):
   gyroid: the part kept only where it lies in a gyroid sheet w thick repeating every cell mm (one connected, open
   lattice in a solid; a pattern of openings through a shell's or lamp's wall), built with Manifold.levelSet over the
   part's box; voronoi: Voronoi cells round seeds scattered about every cell mm (seeded, so the pattern stays put),
   each shrunk by w / 2 from its neighbours and cut away, leaving webs w thick between them (on a shell or lamp the
   classic Voronoi lamp; in a solid, closed foam). */
export const LATTICES = { gyroid: 'Gyroid', voronoi: 'Voronoi web' };
function latticeOn(p, geo) {
  const L = p.lat, cell = Math.max(2, L.cell || 10), w = Math.max(0.4, L.w || 1.2), keep = []; const track = o => (keep.push(o), o);
  geo.computeBoundingBox(); const bb = geo.boundingBox, min = bb.min.toArray(), max = bb.max.toArray(), size = max.map((v, i) => v - min[i]);
  try {
    const A = track(toManifold(geo)); let out;
    if (L.k === 'gyroid') {
      const k = 2 * Math.PI / cell, toD = 1 / (1.2 * k), lo = min.map(v => v - w), hi = max.map(v => v + w);
      const vol = (hi[0] - lo[0]) * (hi[1] - lo[1]) * (hi[2] - lo[2]), edge = Math.max(w * 0.6, cell / 12, Math.sqrt(vol * 6.2 / cell / 4.3e4)); // keeps it to about 250 000 triangles
      const sdf = ([x, y, z]) => { const a = x * k, b = y * k, c = z * k; return w / 2 - Math.abs(Math.sin(a) * Math.cos(b) + Math.sin(b) * Math.cos(c) + Math.sin(c) * Math.cos(a)) * toD; };
      const G = track(track(M.Manifold.levelSet(sdf, { min: lo, max: hi }, edge, 0, -1)).simplify(Math.min(0.04, w / 20))); // fewer triangles where it is nearly flat
      out = track(A.intersect(G));
    } else {
      // seeds: one in each cell of a grid over the box (and a cell beyond it), jittered by a seeded random
      let s = (L.seed || 1) >>> 0; const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      const n = size.map(v => Math.max(1, Math.round(v / cell)) + 2), step = size.map((v, i) => (v + 2 * cell) / n[i]), seeds = [];
      if (n[0] * n[1] * n[2] > 6000) return null; // too many cells: the panel says to make them bigger
      for (let i = 0; i < n[0]; i++) for (let j = 0; j < n[1]; j++) for (let q = 0; q < n[2]; q++) seeds.push([min[0] - cell + (i + 0.15 + 0.7 * rnd()) * step[0], min[1] - cell + (j + 0.15 + 0.7 * rnd()) * step[1], min[2] - cell + (q + 0.15 + 0.7 * rnd()) * step[2]]);
      const reach = 2.2 * Math.max(...step), cells = [];
      for (const a of seeds) {
        if (a.some((v, i) => v < min[i] - step[i] / 2 || v > max[i] + step[i] / 2)) continue; // only cells that can meet the part
        let c = track(track(M.Manifold.cube(step.map(v => 3 * v), true)).translate(a));
        for (const b of seeds) {
          if (b === a) continue; const d = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], l = Math.hypot(...d); if (l > reach) continue;
          const nrm = d.map(v => v / l), mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
          c = track(c.trimByPlane(nrm, nrm[0] * mid[0] + nrm[1] * mid[1] + nrm[2] * mid[2] + w / 2));
        }
        if (!c.isEmpty()) cells.push(c);
      }
      if (!cells.length) return null;
      out = track(A.subtract(track(M.Manifold.compose(cells))));
    }
    if (out.isEmpty()) return null;
    // loose crumbs the cut leaves at the edges (they would print as loose bits) go: pieces found by joining the
    // corners triangles share (Manifold's decompose is slow on big meshes), each piece's volume, the small ones dropped
    const mesh = out.getMesh(), tv = mesh.triVerts, vp = mesh.vertProperties, np = mesh.numProp, nv = vp.length / np, nt = tv.length / 3, up = new Int32Array(nv);
    for (let i = 0; i < nv; i++) up[i] = i;
    const find = i => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
    for (let t = 0; t < nt; t++) { const a = find(tv[t * 3]); up[find(tv[t * 3 + 1])] = a; up[find(tv[t * 3 + 2])] = a; }
    const vol = new Map(), V = k => [vp[k * np], vp[k * np + 1], vp[k * np + 2]];
    for (let t = 0; t < nt; t++) { const [a, b, c] = [0, 1, 2].map(j => V(tv[t * 3 + j])), r = find(tv[t * 3]); vol.set(r, (vol.get(r) || 0) + (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6); }
    const big = Math.max(...vol.values()), keepT = []; for (let t = 0; t < nt; t++) if (vol.get(find(tv[t * 3])) > big * 0.02) keepT.push(tv[t * 3], tv[t * 3 + 1], tv[t * 3 + 2]);
    const pos = new Float32Array(nv * 3); for (let k = 0; k < nv; k++) { pos[k * 3] = vp[k * np]; pos[k * 3 + 1] = vp[k * np + 1]; pos[k * 3 + 2] = vp[k * np + 2]; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(new THREE.BufferAttribute(Uint32Array.from(keepT), 1));
    const R = toCreasedNormals(g, Math.PI / 6); g.dispose(); return R;
  } catch (e) { console.warn('The lattice failed', e); return null; }
  finally { keep.forEach(o => o.delete()); }
}
function hollowOn(p, geo, slots, lamp, w, drain) {
  geo.computeBoundingBox(); const bb = geo.boundingBox, H = bb.max.y - bb.min.y; if (!(w > 0) || H <= 2 * w + 0.2) return null;
  const keep = []; const track = o => (keep.push(o), o);
  try {
    const body0 = bodyWithIds(geo, track), body = body0.man, up = track(body.rotate([90, 0, 0]));
    const z0 = bb.min.y, dz = lamp ? 0.4 : Math.min(1, Math.max(0.3, w / 2)), K = Math.max(1, Math.ceil(H / dz)), j = Math.max(1, Math.round(w / dz));
    const raw = Array.from({ length: K }, (_, k) => { const cs = track(up.slice(z0 + (k + 0.5) * dz)); return cs.isEmpty() ? null : cs; });
    const P = raw.map(cs => cs ? track(cs.offset(-w, 'Miter')) : null);
    const at = k => (k >= 0 && k < K ? P[k] : null), A = new Array(K).fill(null), meet = (a, b) => (a && b ? track(a.intersect(b)) : null);
    /* the lamp's rule, from the top down: the solid in each layer must rest on the layer below within 45°, so a layer's
       cavity reaches at most one step past the cavity above, the air beside the part above, or a ridge: the strip
       BRIDGE mm wide along the middle of each pocket (where the roof is thickest), which a printer bridges. From
       there the cavity widens one step per layer going down, like an attic. */
    const BRIDGE = 3, pad = 4 * Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z) + 10, cx = (bb.min.x + bb.max.x) / 2, cy = -(bb.min.z + bb.max.z) / 2;
    const all = lamp ? track(track(M.CrossSection.square([pad, pad], true)).translate([cx, cy])) : null;
    const ridge = (a, allow) => { // per pocket nothing above reaches yet: pulled in until BRIDGE/2 short of vanishing
      const out = []; for (const part of a.decompose()) { track(part); const met = part.intersect(allow), none = met.isEmpty(); met.delete(); if (!none) continue;
        const bx = part.bounds(); let lo = 0, hi = Math.max(bx.max[0] - bx.min[0], bx.max[1] - bx.min[1]) / 2;
        for (let i = 0; i < 10; i++) { const mid = (lo + hi) / 2, t = part.offset(-mid, 'Miter'), gone = t.isEmpty(); t.delete(); if (gone) hi = mid; else lo = mid; }
        out.push(track(part.offset(-Math.max(0, lo - BRIDGE / 2), 'Miter'))); }
      return out.length ? out.reduce((x, y) => track(x.add(y))) : null;
    };
    for (let k = K - 1; k >= 0; k--) {
      let a = meet(at(k), at(k + j)); // w of material above
      if (!lamp) a = meet(a, at(k - j)); // and below (a shell is closed)
      else if (a && !a.isEmpty()) {
        let open = k < K - 1 && raw[k + 1] ? track(all.subtract(raw[k + 1])) : all; // air beside the layer above
        if (A[k + 1]) open = track(open.add(A[k + 1]));
        let allow = track(open.offset(dz, 'Miter')); const r = ridge(a, allow); if (r) allow = track(allow.add(r));
        a = meet(a, allow);
      }
      A[k] = a && !a.isEmpty() ? track(a.simplify(0.02)) : null; // stops the outline gaining points layer after layer
    }
    const slabs = [];
    // each layer overlaps the next a hair: layers that only touch would leave a sheet of nothing between them
    A.forEach((a, k) => { if (!a) return; const lo = lamp && k === 0 ? z0 - 1 : z0 + k * dz, hi = z0 + (k + 1) * dz + 0.002; slabs.push(track(track(a.extrude(hi - lo)).translate([0, 0, lo]))); });
    if (!slabs.length) return null;
    const cuts = [track(M.Manifold.union(slabs))];
    if (!lamp && drain > 0) { // up through the middle of the bottom into the cavity
      const cx = (bb.min.x + bb.max.x) / 2, cy = -(bb.min.z + bb.max.z) / 2;
      cuts.push(track(track(M.Manifold.cylinder(w + 2, drain / 2, drain / 2, 32)).translate([cx, cy, z0 - 1])));
    }
    const u = track(track(up.subtract(track(M.Manifold.union(cuts)))).rotate([-90, 0, 0]));
    return meshWithIds(u, body0.id, slots, p.color || 0);
  } catch (e) { console.warn('Hollowing failed; showing the part solid', e); return null; }
  finally { keep.forEach(o => o.delete()); }
}
// a surface as an engine body whose triangles remember where they came from (faceID = the triangle's index)
function bodyWithIds(geo, track) {
  const w = geo.clone(); for (const k of Object.keys(w.attributes)) if (k !== 'position') w.deleteAttribute(k);
  const m = mergeVertices(w, 1e-5); w.dispose();
  const nt = m.index.count / 3, id = M.Manifold.reserveIDs(1);
  const man = track(new M.Manifold(new M.Mesh({ numProp: 3, vertProperties: new Float32Array(m.attributes.position.array), triVerts: new Uint32Array(m.index.array), runIndex: new Uint32Array([0, nt * 3]), runOriginalID: new Uint32Array([id]), faceID: Uint32Array.from({ length: nt }, (_, k) => k) })));
  m.dispose(); return { man, id };
}
// an engine result back as a shaded surface: triangles from the original keep their slots, new ones take own (and are inner)
function meshWithIds(u, id, slots, own) {
  const out = u.getMesh(), n = out.triVerts.length / 3, sl = new Uint8Array(n).fill(own), inner = new Uint8Array(n).fill(1);
  for (let k = 0; k < out.runOriginalID.length; k++) if (out.runOriginalID[k] === id) for (let t = out.runIndex[k] / 3; t < out.runIndex[k + 1] / 3; t++) { inner[t] = 0; if (slots) sl[t] = slots[out.faceID[t]] ?? own; }
  const vp = out.vertProperties, np = out.numProp, pa = new Float32Array(vp.length / np * 3); for (let k = 0; k < vp.length / np; k++) { pa[k * 3] = vp[k * np]; pa[k * 3 + 1] = vp[k * np + 1]; pa[k * 3 + 2] = vp[k * np + 2]; }
  return { geo: creasedMesh(pa, out.triVerts, Math.PI / 6), slots: slots ? sl : null, inner, pos: pa, tri: out.triVerts };
}
/* split a baked mesh (io.bakedMesh) along a plane square to world axis a (0 x, 1 y, 2 z) at world coordinate at, with
   pegs: n pegs Ø d, len long (half in each side), on the low side, and holes for them (the fit added all round, 0.4
   deeper) in the high side, as far apart as the cut face allows. Returns { low, high } meshes like bakedMesh's, or null. */
export function splitMeshData(m, a, at, pegs, fit) {
  if (!M) return null;
  const keep = []; const track = o => (keep.push(o), o);
  try {
    const nt = m.i.length / 3, id = M.Manifold.reserveIDs(1), V = Float32Array.from(m.v, (v, k) => v + m.centre[k % 3]);
    const body = track(new M.Manifold(new M.Mesh({ numProp: 3, vertProperties: V, triVerts: Uint32Array.from(m.i), runIndex: new Uint32Array([0, nt * 3]), runOriginalID: new Uint32Array([id]), faceID: Uint32Array.from({ length: nt }, (_, k) => k) })));
    // turn it so the cut is square to the engine's z: world x -> z, world z stays, world y -> z
    const R = [[0, -90, 0], [90, 0, 0], [0, 0, 0]][a], back = [[0, 90, 0], [-90, 0, 0], [0, 0, 0]][a], zc = a === 1 ? at : a === 0 ? at : at;
    const up = track(body.rotate(R)), [lo, hi] = (() => { const r = up.splitByPlane([0, 0, 1], zc); r.forEach(track); return [r[1], r[0]]; })();
    if (lo.isEmpty() || hi.isEmpty()) return null;
    let L = lo, Hh = hi; const placed = [];
    if (pegs && pegs.n > 0) {
      const r = pegs.d / 2, cs = track(up.slice(zc)), room = track(cs.offset(-(r + 1.5), 'Miter')), pts = [];
      if (!room.isEmpty()) room.toPolygons().forEach(poly => poly.forEach(q => pts.push(q)));
      if (pts.length) {
        let best = [pts[0], pts[0]], bd = -1; const S = pts.length > 400 ? pts.filter((_, k) => k % Math.ceil(pts.length / 400) === 0) : pts;
        for (let x = 0; x < S.length; x++) for (let y = x + 1; y < S.length; y++) { const d = Math.hypot(S[x][0] - S[y][0], S[x][1] - S[y][1]); if (d > bd) { bd = d; best = [S[x], S[y]]; } }
        const where = pegs.n === 1 || bd < 3 * pegs.d ? [best[0]] : best;
        const sticks = where.map(([x, y]) => track(track(M.Manifold.cylinder(pegs.len, r, r, 32)).translate([x, y, zc - pegs.len / 2])));
        const bores = where.map(([x, y]) => track(track(M.Manifold.cylinder(pegs.len / 2 + 0.4 + 0.01, r + fit, r + fit, 32)).translate([x, y, zc - 0.01])));
        L = track(M.Manifold.union([lo, ...sticks])); Hh = track(hi.subtract(track(M.Manifold.union(bores)))); placed.push(...where);
      }
    }
    const asData = man => {
      const t = track(man.rotate(back)), out = t.getMesh(), n = out.triVerts.length / 3, vp = out.vertProperties, np = out.numProp, nv = vp.length / np, v = new Float32Array(nv * 3);
      for (let k = 0; k < nv; k++) { v[k * 3] = vp[k * np]; v[k * 3 + 1] = vp[k * np + 1]; v[k * 3 + 2] = vp[k * np + 2]; }
      let c = null; if (m.c) { c = new Uint8Array(n).fill(0); for (let k = 0; k < out.runOriginalID.length; k++) if (out.runOriginalID[k] === id) for (let q = out.runIndex[k] / 3; q < out.runIndex[k + 1] / 3; q++) c[q] = m.c[out.faceID[q]]; }
      const lo3 = [0, 1, 2].map(i => { let x = Infinity; for (let k = i; k < v.length; k += 3) x = Math.min(x, v[k]); return x; }), hi3 = [0, 1, 2].map(i => { let x = -Infinity; for (let k = i; k < v.length; k += 3) x = Math.max(x, v[k]); return x; }), centre = lo3.map((x, i) => (x + hi3[i]) / 2);
      for (let k = 0; k < v.length; k++) v[k] -= centre[k % 3];
      return { v, i: new Uint32Array(out.triVerts), c, cols: m.c ? m.cols : null, slots: m.c ? m.slots : null, tris: n, open: 0, size: hi3.map((x, i) => x - lo3[i]), centre };
    };
    return { low: asData(L), high: asData(Hh), pegs: placed.length };
  } catch (e) { console.warn('Split failed', e); return null; }
  finally { keep.forEach(o => o.delete()); }
}
/* bottom chamfer (p.chamf mm, against elephant's foot): where the part sits on the bed, the bottom c mm is rebuilt from
   thin slices of the part, each pulled in by how far below c it is (45°), in steps of about 0.1 mm (finer than a print
   layer). Holes through the bottom open out the same way. The rest of the surface keeps its slots; the new faces take
   the part's own. Null when the part isn't on the bed. */
function chamferOn(p, geo, slots, c) {
  geo.computeBoundingBox(); const bb = geo.boundingBox; if (bb.min.y > 0.02 || bb.max.y - bb.min.y <= c + 0.05) return null;
  const keep = []; const track = o => (keep.push(o), o);
  try {
    const w = geo.clone(); for (const k of Object.keys(w.attributes)) if (k !== 'position') w.deleteAttribute(k);
    const m = mergeVertices(w, 1e-5); w.dispose();
    const nt = m.index.count / 3, id = M.Manifold.reserveIDs(1), own = p.color || 0;
    const body = track(new M.Manifold(new M.Mesh({ numProp: 3, vertProperties: new Float32Array(m.attributes.position.array), triVerts: new Uint32Array(m.index.array), runIndex: new Uint32Array([0, nt * 3]), runOriginalID: new Uint32Array([id]), faceID: Uint32Array.from({ length: nt }, (_, k) => k) })));
    m.dispose();
    const up = track(body.rotate([90, 0, 0])), y0 = bb.min.y, N = Math.max(2, Math.ceil(c / 0.1)), big = 4 * Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z) + 10; // world y is z here
    const slab = track(track(M.Manifold.cube([big, big, c], true)).translate([(bb.min.x + bb.max.x) / 2, -(bb.min.z + bb.max.z) / 2, y0 + c / 2]));
    const pieces = [track(up.subtract(slab))];
    for (let i = 0; i < N; i++) {
      const ya = y0 + c * i / N, yb = y0 + c * (i + 1) / N, cs = track(up.slice((ya + yb) / 2)), inset = c - (ya + yb) / 2 + y0;
      const smaller = track(cs.offset(-inset, 'Miter')); if (smaller.isEmpty()) continue;
      pieces.push(track(track(smaller.extrude(yb - ya)).translate([0, 0, ya])));
    }
    const u = track(track(M.Manifold.union(pieces)).rotate([-90, 0, 0])), out = u.getMesh(), n = out.triVerts.length / 3, sl = new Uint8Array(n).fill(own);
    if (slots) for (let k = 0; k < out.runOriginalID.length; k++) if (out.runOriginalID[k] === id) for (let t = out.runIndex[k] / 3; t < out.runIndex[k + 1] / 3; t++) sl[t] = slots[out.faceID[t]] ?? own;
    const vp = out.vertProperties, np = out.numProp, pa = new Float32Array(vp.length / np * 3); for (let k = 0; k < vp.length / np; k++) { pa[k * 3] = vp[k * np]; pa[k * 3 + 1] = vp[k * np + 1]; pa[k * 3 + 2] = vp[k * np + 2]; }
    return { geo: creasedMesh(pa, out.triVerts, Math.PI / 6), slots: slots ? sl : null };
  } catch (e) { console.warn('Bottom chamfer failed; showing the part without it', e); return null; }
  finally { keep.forEach(o => o.delete()); }
}
// a texture built now (export, and when workers can't run): the inputs, applyTexture, the finished surface
function textureOn(p, geo, slots, hs, light, inner) {
  const job = texJob(p, geo, slots, hs, light, inner);
  try { return finishTexture(p, applyTexture(job)); }
  catch (e) { console.warn('Texture failed; showing the part without it', e); return null; }
}
/* what applyTexture needs, as plain arrays (so it can go to the background worker): the welded surface in world and
   own-frame points, the slots, the layers (a picture texture with its decoded grey picture; one not decoded yet is
   left out until view.js has made it) and a flag per triangle for hole walls (worked out here, where the holes are) */
function texJob(p, geo, slots, hs, light, inner) {
  const w = geo.clone(); for (const k of Object.keys(w.attributes)) if (k !== 'position') w.deleteAttribute(k);
  const m = mergeVertices(w, 1e-5); w.dispose();
  const pos = m.attributes.position.array, idx = m.index.array, n = pos.length / 3, loc = new Float32Array(pos.length), R = p.rot ? rotMat(p.rot) : null;
  for (let k = 0; k < n; k++) { // into the part's own frame: about its centre, turned back
    const x = pos[k * 3] - p.p[0], y = pos[k * 3 + 1] - p.p[1], z = pos[k * 3 + 2] - p.p[2];
    if (R) { loc[k * 3] = R[0] * x + R[3] * y + R[6] * z; loc[k * 3 + 1] = R[1] * x + R[4] * y + R[7] * z; loc[k * 3 + 2] = R[2] * x + R[5] * y + R[8] * z; }
    else { loc[k * 3] = x; loc[k * 3 + 1] = y; loc[k * 3 + 2] = z; }
  }
  const Rt = R ? [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]] : null;
  const layers = p.tex.flatMap(L => L.type !== 'picture' || L.t === 'erase' || L.t === 'comb' ? [L] : greys.has(L.img) ? [{ ...L, pic: greys.get(L.img) }] : []);
  const nt = idx.length / 3, hole = new Uint8Array(nt), inHole = layers.some(L => L.holes !== false) ? inHoleTest(hs.filter(h => !h.keepIn)) : null;
  if (inHole) {
    try {
      for (let t = 0; t < nt; t++) { // just outside the middle of each triangle
        const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
        const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const L = Math.hypot(nx, ny, nz) || 1; nx /= L; ny /= L; nz /= L;
        if (inHole((pos[a] + pos[b] + pos[c]) / 3 + nx * 0.05, (pos[a + 1] + pos[b + 1] + pos[c + 1]) / 3 + ny * 0.05, (pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3 + nz * 0.05)) hole[t] = 1;
      }
    } finally { inHole.dispose(); }
  }
  if (inner && inner.length === nt) for (let t = 0; t < nt; t++) if (inner[t]) hole[t] = 1; // a hollow's cavity stays smooth
  const job = { pos: Float32Array.from(pos), loc, idx: Uint32Array.from(idx), slots: slots ? Uint8Array.from(slots) : null, layers, light, Rt, hole, own: p.color || 0, crease: BLEND_CREASE };
  m.dispose(); return job;
}
// applyTexture's result as the part's surface: fur strands joined on, or the moved surface shaded smooth
function finishTexture(p, r) {
  if (!r) return null;
  if (r.extra && (r.extra.tabs.length || r.extra.walls.length)) { const s = furOn(p, r); if (s) return s; }
  if (r.shaded) return { geo: shadedGeo(r.shaded.pos, r.shaded.nor), slots: r.slots, info: r.info }; // shaded in the worker
  return { geo: creasedMesh(r.pos, r.idx, BLEND_CREASE), slots: r.slots, info: r.info };
}

/* textures built in background workers (texworker.js, bundled as text by the build), so the page keeps drawing while
   a texture is worked out. view.js asks solidGeo for `later`: the part keeps showing what it had (its old texture, or
   the plain part the first time) until the result is back, then everything redraws. A newer change to the part stops
   its old job. Without workers (none bundled, or the page forbids them) textures build straight away, as before. */
const WORKER_SRC = typeof __TEXWORKER__ === 'string' ? __TEXWORKER__ : null;
let workerUrl = null, noWorkers = !WORKER_SRC || typeof Worker === 'undefined', running = 0;
const jobs = new Map(), queue = []; // part id -> { key, job, w (its worker while running), done, r (the result) }
// warm workers waiting for a job: starting one costs about a quarter of a second, so finished ones are kept for the next
const idle = [];
const newWorker = () => { workerUrl = workerUrl || URL.createObjectURL(new Blob([WORKER_SRC], { type: 'text/javascript' })); return new Worker(workerUrl); };
export function warmWorkers() { try { if (!noWorkers && !idle.length && !running) idle.push(newWorker()); } catch (e) { /* the first job finds out */ } }
const CORES = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 2, AUTO_JOBS = Math.max(1, Math.min(4, CORES - 1));
let MAX_JOBS = AUTO_JOBS;
// Options' background threads for textures: n workers at once (0 = as suits the computer: up to 4, one core kept free)
export function setThreads(n) { MAX_JOBS = n > 0 ? Math.min(16, n) : AUTO_JOBS; while (idle.length > MAX_JOBS) idle.pop().terminate(); pump(); }
export const threadInfo = () => ({ cores: CORES, auto: AUTO_JOBS, now: MAX_JOBS });
function stopJob(id) {
  const j = jobs.get(id); if (!j) return;
  j.stopped = true; if (j.w) { j.w.terminate(); j.w = null; running--; }
  const i = queue.indexOf(j); if (i >= 0) queue.splice(i, 1);
  jobs.delete(id); pump();
}
function workersFailed(why) { // build on the page from now on
  console.warn('Background texture building is unavailable here; textures build on the page', why);
  noWorkers = true; for (const id of [...jobs.keys()]) if (!jobs.get(id).done) stopJob(id); queue.length = 0; emit('redraw');
}
function startJob(id, key, job) {
  stopJob(id);
  const j = { key, job, w: null, done: false, r: null, t0: performance.now() }; jobs.set(id, j); queue.push(j); pump();
}
function pump() {
  while (running < MAX_JOBS && queue.length && !noWorkers) {
    const j = queue.shift();
    try { j.w = idle.pop() || newWorker(); }
    catch (e) { workersFailed(e); return; }
    running++;
    const end = () => { if (j.w) { j.w.terminate(); j.w = null; running--; } };
    const rest = () => { const w = j.w; j.w = null; running--; w.onmessage = w.onerror = null; if (idle.length < MAX_JOBS) idle.push(w); else w.terminate(); }; // back to the warm ones
    j.w.onmessage = e => {
      if (j.stopped) return; rest();
      if (e.data.err) console.warn('Texture failed; showing the part without it', e.data.err);
      j.r = e.data.err ? null : e.data.r; j.done = true; j.ms = performance.now() - j.t0; emit('redraw'); pump();
    };
    j.w.onerror = e => { if (e && e.preventDefault) e.preventDefault(); if (j.stopped) return; end(); workersFailed(e && e.message); };
    const bufs = [j.job.pos.buffer, j.job.loc.buffer, j.job.idx.buffer, j.job.hole.buffer]; if (j.job.slots) bufs.push(j.job.slots.buffer);
    j.w.postMessage({ job: j.job }, bufs); j.job = null;
  }
}
// how many textures are being built in the background (for the HUD and tests)
export const texBusy = () => [...jobs.values()].filter(j => !j.done).length;
// a partner's own cut surface (before any blend of its own, so two blended parts don't wait on each other)
const bases = new Map(); // part id -> { key, geo }
function baseOf(q, qholes) {
  if (!(q.blend > 0)) return solidGeo(q, qholes).geo; // not blended itself: its drawn surface is its base
  const hs = holesOn(q, qholes), tri = triSlots(q), key = JSON.stringify([shapeKey(q), hs.map(shapeKey), !!M]);
  const b = bases.get(q.id); if (b && b.key === key) return b.geo;
  if (b) b.geo.dispose();
  const geo = cutPart(q, hs, tri).geo; bases.set(q.id, { key, geo }); return geo;
}

// a solid part with every overlapping hole cut out, and its smooth blend with its partners ([{ part, holes }], the
// solids it touches, found by the caller: model.blendPartners); cached until any of them change
// light = the Light preview for textured parts (export builds full detail)
// later = a texture may be built in the background (view.js); export and the rest build it straight away
export function solidGeo(p, holes, partners = [], light = false, later = false) {
  const hs = holesOn(p, holes), blend = M && p.blend > 0 && partners.length ? partners : null;
  const pk = blend ? blend.map(({ part: q, holes: qh }) => [q.id, shapeKey(q), holesOn(q, qh).map(shapeKey)]) : 0;
  const tex = p.tex && p.tex.length ? [p.tex, !!light, p.tex.map(L => L.img ? greys.has(L.img) : 0), p.tex.some(L => L.cols) ? p.color : 0] : 0; // a picture's grey once it is ready; the part's colour under colours by height
  const hk = h => h.keepIn ? ['in', shapeKey(h)] : shapeKey(h);
  const tri = triSlots(p), key = JSON.stringify([shapeKey(p), hs.map(hk), !!M, tri ? [p.cmap, p.color] : 0, blend ? p.blend : 0, pk, tex]);
  const c = cache.get(p.id); if (c && c.key === key) return c;
  // only moved (the part and the holes that cut it all by the same amount): shift the cut surface instead of cutting
  // again, which matters for big imported meshes; view.js refits the aim's search tree when it sees `moved`
  const rel = q => { const k = shapeKey(q); k[1] = q.p.map((v, i) => +(v - p.p[i]).toFixed(5)); return q.keepIn ? ['in', k] : k; };
  const relKey = JSON.stringify([rel(p), hs.map(rel), !!M, tri ? [p.cmap, p.color] : 0, blend ? p.blend : 0, blend ? blend.map(({ part: q, holes: qh }) => [rel(q), holesOn(q, qh).map(rel)]) : 0, tex]);
  if (c && c.relKey === relKey) {
    const d = p.p.map((v, i) => v - c.at[i]); c.geo.translate(d[0], d[1], d[2]); c.edges.translate(d[0], d[1], d[2]);
    c.geo.computeBoundingBox(); c.geo.computeBoundingSphere(); c.at = p.p.slice(); c.key = key; c.moved = true; return c;
  }
  const j = tex ? jobs.get(p.id) : null;
  if (later && c && j && j.key === key && !j.done && !noWorkers) return c; // still building: keep showing what it had
  // the surface textures start from: holes cut, blended, hollowed (not needed when a finished texture is waiting)
  let geo = null, slots = null, blended = false, inner = null; // inner: the cavity's faces, which textures leave alone
  const base = () => {
    ({ geo, slots } = cutPart(p, hs, tri));
    if (blend) {
      const b = blendOn(p, geo, slots, blend.map(({ part: q, holes: qh }) => baseOf(q, qh)), hs);
      if (b) { geo.dispose(); ({ geo, slots } = b); blended = true; }
    }
    if (M && (p.shell > 0 || p.lamp > 0)) { const t = hollowOn(p, geo, slots, p.lamp > 0, p.lamp > 0 ? p.lamp : p.shell, p.drain || 0); if (t) { geo.dispose(); ({ geo, slots, inner } = t); } }
    if (M && p.lat && p.kind === 'solid') { const t = latticeOn(p, geo); if (t) { geo.dispose(); geo = t; slots = null; inner = null; blended = true; } } // after the hollow: a shell or lamp becomes an open web
  };
  const ready = tex && j && j.key === key && j.done;
  if (!ready) base();
  let texInfo = null, pending = false;
  if (tex) { // after holes and blend, before twist (a twisted part twists its texture)
    let t = null;
    if (ready) { jobs.delete(p.id); t = finishTexture(p, j.r); if (t && t.info) t.info.ms = Math.round(j.ms); if (!t) base(); }
    else if (later && !noWorkers) {
      startJob(p.id, key, texJob(p, geo, slots, hs, light, inner));
      if (c) { geo.dispose(); c.pending = true; return c; } // the old surface stays until the new one is back
      pending = true; // the first time: the plain part meanwhile
    } else { stopJob(p.id); t = textureOn(p, geo, slots, hs, light, inner); }
    if (t) { if (geo) geo.dispose(); ({ geo, slots } = t); texInfo = t.info; blended = true; }
  }
  if (M && p.twist && p.twist.a) { const t = twistOn(p, geo, slots); if (t) { geo.dispose(); ({ geo, slots } = t); blended = true; } } // shaded smooth like a blend
  if (M && p.chamf > 0) { const t = chamferOn(p, geo, slots, p.chamf); if (t) { geo.dispose(); ({ geo, slots } = t); } } // last: the bottom edge on the bed
  geo.computeBoundingBox(); geo.computeBoundingSphere();
  if (c) { dropGeo(c.geo); c.edges.dispose(); }
  // edges come from the cut surface, so a carved chunk or hole doesn't leave the old outline behind; a big imported
  // mesh (a sculpt) gets none: its many small creases would only draw as noise
  const many = geo.attributes.position.count > 450000 || texInfo || (inner && geo.attributes.position.count > 30000) || (p.type === 'line' && (!p.prof || p.prof === 'round')) || (p.type === 'model' && ['catmull', 'bezier', 'smart', undefined].includes(p.surf)); // ... nor does a round line (like a sphere, it has no edges)
  const entry = { key: pending ? 'building' : key, relKey: pending ? null : relKey, pending, at: p.p.slice(), geo, slots, blended, texInfo, edges: many ? new THREE.BufferGeometry() : new THREE.EdgesGeometry(geo, blended || p.type === 'line' ? BLEND_CREASE * 180 / Math.PI : 25) }; // a line's round sides and a blend's seam draw no outline
  cache.set(p.id, entry); return entry;
}
export const cachedGeo = id => cache.get(id);
// drop cache entries for parts that are gone or are no longer solid
// a part's surface going away, with the thin-wall overlay made from it
const dropGeo = g => { if (g.userData.thin && g.userData.thin.geo) g.userData.thin.geo.dispose(); g.dispose(); };
export function pruneCache(keepIds) {
  for (const id of [...cache.keys()]) if (!keepIds.has(id)) { const c = cache.get(id); dropGeo(c.geo); c.edges.dispose(); cache.delete(id); }
  for (const id of [...jobs.keys()]) if (!keepIds.has(id)) stopJob(id);
  for (const id of [...bases.keys()]) if (!keepIds.has(id)) { bases.get(id).geo.dispose(); bases.delete(id); }
}

function supported(a, b, c, boxes) {
  const x = (a.x + b.x + c.x) / 3, y = (a.y + b.y + c.y) / 3, z = (a.z + b.z + c.z) / 3;
  return boxes.some(bb => Math.abs(bb.max[1] - y) < 0.05 && x >= bb.min[0] && x <= bb.max[0] && z >= bb.min[2] && z <= bb.max[2]);
}
/* thin walls: from the middle of each triangle a ray goes straight in; where it leaves the solid again (the back of
   another face) closer than minW, the wall there is thinner than minW. Returns the thin triangles nudged out a little
   (for drawing) and the thinnest found, kept on the geometry for that minW (a part's surface is redone when it changes) */
export function thinGeo(g, minW) {
  const old = g.userData.thin; if (old && old.w === minW) return old;
  const pos = g.attributes.position, ix = g.index, n3 = ix ? ix.count : pos.count, bvh = g.boundsTree || (g.boundsTree = new MeshBVH(g, { indirect: true }));
  const out = [], a = new V3(), b = new V3(), c = new V3(), n = new V3(), t = new V3(), ray = new THREE.Ray(); let min = Infinity, count = 0;
  for (let i = 0; i + 2 < n3; i += 3) {
    const k = ix ? [ix.getX(i), ix.getX(i + 1), ix.getX(i + 2)] : [i, i + 1, i + 2];
    a.fromBufferAttribute(pos, k[0]); b.fromBufferAttribute(pos, k[1]); c.fromBufferAttribute(pos, k[2]);
    n.subVectors(b, a).cross(t.subVectors(c, a)); if (n.lengthSq() < 1e-12) continue; n.normalize();
    ray.origin.set((a.x + b.x + c.x) / 3 - n.x * 1e-3, (a.y + b.y + c.y) / 3 - n.y * 1e-3, (a.z + b.z + c.z) / 3 - n.z * 1e-3); ray.direction.copy(n).negate();
    const h = bvh.raycastFirst(ray, THREE.DoubleSide);
    if (!h || h.distance + 1e-3 >= minW || h.face.normal.dot(ray.direction) <= 0) continue; // nothing near, or the front of a face (not the far side of this wall)
    min = Math.min(min, h.distance + 1e-3); count++;
    for (const v of [a, b, c]) out.push(v.x + n.x * 0.03, v.y + n.y * 0.03, v.z + n.z * 0.03);
  }
  let geo = null; if (out.length) { geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(out, 3)); }
  if (old && old.geo) old.geo.dispose();
  return (g.userData.thin = { w: minW, geo, count, min });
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
