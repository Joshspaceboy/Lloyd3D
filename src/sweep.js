// sweep: an outline carried along a path (pure maths: no three.js, no model). An extrusion part (Sketch tool; or a
// part's face extruded along a drawn path) has an outline prof (2D points [u, v], mm, a closed loop, smoothed by its
// curve type pc) placed at the path's first point in the plane with normal fn and in-plane axis fu, then carried
// along the path (points relative to the part, curve type pcurve). Twist tw (degrees over the whole path) and end
// scale sct shape it on the way. The outline turns with the path (rotation-minimising), the first ring stays flat on
// the plane it was drawn on, and rings at a bend are mitred (the pieces either side meet exactly).
import { sampleLine, vec } from './curves.js';
import { earClip } from './surfaces.js';
const { sub, add, mul, dot, cross, len, unit } = vec;

// the outline as a closed 2D polygon (anticlockwise; a smooth outline sampled about every 0.5 mm)
export function outline2d(q) {
  const P = q.prof || [];
  let O = P.length < 3 ? P.map(w => w.slice(0, 2)) : (q.pc && q.pc !== 'straight' ? sampleLine({ pts: P.map(w => [w[0], w[1], 0]), curve: q.pc, loop: true, th: 1 }).map(s => [s.p[0], s.p[1]]) : P.map(w => w.slice(0, 2)));
  let a = 0; for (let i = 0; i < O.length; i++) { const p = O[i], r = O[(i + 1) % O.length]; a += p[0] * r[1] - r[0] * p[1]; }
  if (a < 0) O = O.slice().reverse();
  return O;
}
// the path as samples (a smooth path about every 1 mm); repeated points dropped
export function pathPts(q) {
  const P = q.path || []; if (P.length < 2) return P.map(w => w.slice());
  return q.pcurve && q.pcurve !== 'straight' ? sampleLine({ pts: P, curve: q.pcurve, loop: false, th: 2 }).map(s => s.p) : P.filter((w, i) => i === 0 || len(sub(w, P[i - 1])) > 1e-6).map(w => w.slice());
}
// turn v about unit axis a by angle t
const rotAbout = (v, a, t) => { const c = Math.cos(t), s = Math.sin(t), d = dot(a, v); return add(add(mul(v, c), mul(cross(a, v), s)), mul(a, d * (1 - c))); };
const carry = (v, a, b) => { const ax = cross(a, b), s = len(ax), c = dot(a, b); if (s < 1e-12) return c > 0 ? v : mul(v, -1); return rotAbout(v, mul(ax, 1 / s), Math.atan2(s, c)); };

// the rings along the path: each maps an outline point (u, v) to 3D. mir = the outline is mirrored in v so a path
// that leaves the plane backwards still makes an outward-facing solid (the shape in 3D is the same)
export function sweepRings(q) {
  const S = pathPts(q); if (S.length < 2) return { rings: [], mir: false };
  let n0 = unit(q.fn || [0, 1, 0]), u0 = unit(sub(q.fu || [1, 0, 0], mul(n0, dot(q.fu || [1, 0, 0], n0)))); if (!isFinite(u0[0])) u0 = [1, 0, 0];
  const v0 = cross(n0, u0), D = []; for (let k = 0; k < S.length - 1; k++) D.push(unit(sub(S[k + 1], S[k])));
  const mir = dot(D[0], n0) < 0, L = []; let tot = 0; L.push(0); for (let k = 1; k < S.length; k++) { tot += len(sub(S[k], S[k - 1])); L.push(tot); }
  // a frame per segment, carried from the plane's normal onto the first segment, then segment to segment
  const ref = mir ? mul(n0, -1) : n0, A = [carry(u0, ref, D[0])], B = [carry(v0, ref, D[0])]; // backwards: carried from the reversed normal (no half turn)
  for (let k = 1; k < D.length; k++) { A.push(unit(carry(A[k - 1], D[k - 1], D[k]))); B.push(unit(carry(B[k - 1], D[k - 1], D[k]))); }
  const tw = (q.tw || 0) * Math.PI / 180, sc = q.sct > 0 ? q.sct : 1, rings = [];
  for (let k = 0; k < S.length; k++) {
    const f = tot > 0 ? L[k] / tot : 0, ring = { c: S[k], twist: tw * f, scale: 1 + (sc - 1) * f };
    if (k === 0) Object.assign(ring, { A: u0, B: v0, D: n0, T: n0 }); // flat on the plane it was drawn on
    else if (k === S.length - 1) Object.assign(ring, { A: A[k - 1], B: B[k - 1], D: D[k - 1], T: D[k - 1] }); // square to the last segment
    else Object.assign(ring, { A: A[k - 1], B: B[k - 1], D: D[k - 1], T: unit(add(D[k - 1], D[k])) }); // the mitre between the two
    rings.push(ring);
  }
  return { rings, mir };
}
// where outline point (u, v) lands on ring R
export function onRing(R, u, v) {
  const c = Math.cos(R.twist), s = Math.sin(R.twist), x = (u * c - v * s) * R.scale, y = (u * s + v * c) * R.scale;
  const w = add(mul(R.A, x), mul(R.B, y)), dt = dot(R.D, R.T), t = Math.abs(dt) > 1e-6 ? -dot(w, R.T) / dt : 0;
  return add(add(R.c, w), mul(R.D, t));
}
// what an extrusion still needs before it can be made; null when fine
export function sweepProblem(q) {
  if (!q.prof || q.prof.length < 3) return 'An outline needs at least 3 points';
  if (pathPts(q).length < 2) return 'Pull the shape up, or draw a path for it to follow';
  return null;
}
// bounding box of the swept shape { min, max }
export function sweepBounds(q) {
  const { rings } = sweepRings(q), O = outline2d(q), min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const P = rings.length ? rings.flatMap(R => O.map(([u, v]) => onRing(R, u, v))) : (q.path || []).slice(0, 1);
  for (const w of P) for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], w[i]); max[i] = Math.max(max[i], w[i]); }
  return P.length ? { min, max } : { min: [0, 0, 0], max: [0, 0, 0] };
}
// the outline's points in 3D at the path's start (its corners, for picking and moving)
export const outlinePoint = (q, w) => { const n = unit(q.fn || [0, 1, 0]), u = unit(sub(q.fu || [1, 0, 0], mul(n, dot(q.fu || [1, 0, 0], n)))), v = cross(n, u), o = q.path[0]; return add(o, add(mul(u, w[0]), mul(v, w[1]))); };
// the swept shape as one closed mesh { pos, tri } (the preview while drawing; the engine builds the real one in
// pieces so a path that folds back on itself still makes one clean solid)
export function sweepMesh(q) {
  const { rings } = sweepRings(q), O = outline2d(q), n = O.length; if (!rings.length || n < 3) return null;
  const pos = rings.flatMap(R => O.map(([u, v]) => onRing(R, u, v))), tri = [], id = (k, i) => k * n + (i % n), K = rings.length;
  for (let k = 0; k < K - 1; k++) for (let i = 0; i < n; i++) tri.push(id(k, i), id(k, i + 1), id(k + 1, i + 1), id(k, i), id(k + 1, i + 1), id(k + 1, i));
  const cap = earClip(O.map(([u, v]) => [u, v, 0]));
  for (let t = 0; t < cap.length; t += 3) { tri.push(id(0, cap[t]), id(0, cap[t + 2]), id(0, cap[t + 1])); tri.push(id(K - 1, cap[t]), id(K - 1, cap[t + 1]), id(K - 1, cap[t + 2])); }
  let vol = 0; for (let t = 0; t < tri.length; t += 3) vol += dot(pos[tri[t]], cross(pos[tri[t + 1]], pos[tri[t + 2]]));
  if (vol < 0) for (let t = 0; t < tri.length; t += 3) { const x = tri[t + 1]; tri[t + 1] = tri[t + 2]; tri[t + 2] = x; }
  return { pos, tri };
}

/* Revolve parts (Modify slot): a cross-section sec (polygons of [r, y]) turned deg degrees about an axis through o
   (ax along the axis, ar = the direction 0° points out along). */
// the axis frame: X out along ar (made square to the axis), Y = ax × ar, Z along ax
export function revolveFrame(q) {
  const Z = unit(q.ax || [0, 1, 0]), ar = q.ar || [1, 0, 0], X0 = sub(ar, mul(Z, dot(ar, Z))), X = len(X0) > 1e-9 ? unit(X0) : unit(cross(Math.abs(Z[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1], Z));
  return { X, Y: cross(Z, X), Z };
}
// bounding box { min, max } of a revolve part (its section's corners swept round, sampled every few degrees)
export function revolveBounds(q) {
  const { X, Y, Z } = revolveFrame(q), o = q.o || [0, 0, 0], deg = Math.min(360, Math.max(1, q.deg || 360)), min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const angles = []; for (let k = 0; k <= 72; k++) angles.push(deg * k / 72); [0, 90, 180, 270].forEach(a => { if (a <= deg) angles.push(a); });
  for (const poly of q.sec || []) for (const [r, y] of poly) for (const a of angles) {
    const t = a * Math.PI / 180, w = add(o, add(add(mul(X, r * Math.cos(t)), mul(Y, r * Math.sin(t))), mul(Z, y)));
    for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], w[i]); max[i] = Math.max(max[i], w[i]); }
  }
  return isFinite(min[0]) ? { min, max } : { min: [0, 0, 0], max: [0, 0, 0] };
}
