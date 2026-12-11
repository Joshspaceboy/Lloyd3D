// surfaces: the Modeling tool's surface types as triangle meshes (pure maths: no three.js, no model).
// A model part (rows of points, mm relative to the part; surface type surf; loop = the rows are closed rings; caps on
// closed rows; th = thickness of an open surface) becomes { pos: [x, y, z, ...], tri: [a, b, c, ...] }: a closed,
// outward-facing solid. Open surfaces are thickened (th, centred on the points, edges sewn shut), so what comes out
// always prints. A convex hull comes back as { hull: points } (the engine wraps it).
import { catmull, bspline, bezier, vec } from './curves.js';

export const SURFS = [
  { id: 'catmull', name: 'Smooth', tip: 'A smooth surface through every point, row to row (Catmull-Rom)' },
  { id: 'bezier', name: 'Bezier', tip: 'A smooth surface pulled toward the points (Bezier)' },
  { id: 'flat', name: 'Flat', tip: 'Flat faces straight from point to point' },
  { id: 'smart', name: 'Smart', tip: 'A smooth sheet through all the points, whatever their rows (good for scattered points)' },
  { id: 'hull', name: 'Convex hull', tip: 'The tightest shape wrapped around all the points' },
  { id: 'fan', name: 'Triangle fan', tip: 'Triangles from the first point to each pair of points after it' },
  { id: 'strip', name: 'Triangle strip', tip: 'Triangles along the points in order, zigzagging' }
];
export const CAPS = [{ id: 'both', name: 'Both ends' }, { id: 'first', name: 'First row only' }, { id: 'last', name: 'Last row only' }, { id: 'none', name: 'Open (a tube)' }];
const { sub, add, mul, dot, cross, len, lerp, unit } = vec;
const LOFT = ['catmull', 'bezier', 'flat'];
export const isLoft = q => LOFT.includes(q.surf || 'catmull');
export const allPoints = q => q.rows.flat();

// what a model needs before it can be made; null when it is fine, else why not (shown to the person)
export function modelProblem(q) {
  const rows = q.rows.filter(r => r.length), n = rows.reduce((a, r) => a + r.length, 0), s = q.surf || 'catmull';
  if (s === 'hull') return n < 4 ? 'A convex hull needs at least 4 points' : null;
  if (s === 'smart') return n < 3 ? 'A smart surface needs at least 3 points' : null;
  if (s === 'fan' || s === 'strip') return n < 3 ? 'Triangles need at least 3 points' : null;
  if (q.loop) return rows.some(r => r.length < 3) ? 'A closed row needs at least 3 points' : null;
  if (rows.length < 2) return 'Make a second row (Enter ends a row), or close the row into a loop';
  return rows.some(r => r.length < 2) ? 'Each row needs at least 2 points' : null;
}

// ---- rows into curves ----
// a row as a dense polyline (its curve type), closed rows without the repeated first point
function denseRow(row, surf, closed, per = 16) {
  const n = row.length; if (n < 2) return row.map(w => w.slice());
  if (surf === 'flat' || n === 2 && !closed) return row.map(w => w.slice());
  const at = i => closed ? row[((i % n) + n) % n] : i < 0 ? sub(mul(row[0], 2), row[1]) : i >= n ? sub(mul(row[n - 1], 2), row[n - 2]) : row[i];
  const out = [], segs = closed ? n : n - 1;
  if (surf === 'bezier' && !closed) { const m = per * segs; for (let s = 0; s <= m; s++) out.push(bezier(row, s / m)); return out; }
  for (let i = 0; i < segs; i++) for (let s = 0; s < per; s++) out.push((surf === 'bezier' ? bspline : catmull)(at(i - 1), at(i), at(i + 1), at(i + 2), s / per));
  if (!closed) out.push(row[n - 1].slice());
  return out;
}
const pathLen = (P, closed) => { let L = 0; for (let i = 1; i < P.length; i++) L += len(sub(P[i], P[i - 1])); return closed && P.length > 1 ? L + len(sub(P[0], P[P.length - 1])) : L; };
// N points evenly along a polyline (closed: N around it, starting at its first point)
function resample(P, N, closed) {
  if (P.length === 1) return Array.from({ length: N }, () => P[0].slice());
  const Q = closed ? [...P, P[0]] : P, cum = [0]; for (let i = 1; i < Q.length; i++) cum.push(cum[i - 1] + len(sub(Q[i], Q[i - 1])));
  const L = cum[cum.length - 1], out = []; let k = 0;
  for (let s = 0; s < N; s++) {
    const d = closed ? L * s / N : L * s / (N - 1); while (k < cum.length - 2 && cum[k + 1] < d) k++;
    const seg = cum[k + 1] - cum[k]; out.push(lerp(Q[k], Q[k + 1], seg > 1e-12 ? (d - cum[k]) / seg : 0));
  }
  return out;
}
// turn (and if need be reverse) a closed ring so it lines up with the one before it: no twist between rings
function alignRing(ring, prev) {
  const N = ring.length; let best = 0, bestRev = false, bd = Infinity;
  for (const rev of [false, true]) { const R = rev ? ring.slice().reverse() : ring; for (let k = 0; k < N; k++) { let d = 0; for (let i = 0; i < N; i++) { const a = R[(i + k) % N], b = prev[i]; d += (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2; } if (d < bd) { bd = d; best = k; bestRev = rev; } } }
  const R = bestRev ? ring.slice().reverse() : ring; return R.map((_, i) => R[(i + best) % N]);
}

// ---- small mesh helpers ----
// a polygon's normal (Newell) and an ear-clipped triangulation keeping its winding (indices into P)
function newell(P) { const n = [0, 0, 0]; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]); } return n; }
export function earClip(P) {
  const n = newell(P), N = len(n) > 1e-12 ? unit(n) : [0, 1, 0], ax = Math.abs(N[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], e1 = unit(cross(ax, N)), e2 = cross(N, e1);
  const Q = P.map(w => [dot(w, e1), dot(w, e2)]), idx = P.map((_, i) => i), out = []; // in the polygon's own plane it winds anticlockwise
  const area2 = (a, b, c) => (Q[b][0] - Q[a][0]) * (Q[c][1] - Q[a][1]) - (Q[b][1] - Q[a][1]) * (Q[c][0] - Q[a][0]);
  const inside = (p, a, b, c) => area2(a, b, p) >= -1e-12 && area2(b, c, p) >= -1e-12 && area2(c, a, p) >= -1e-12;
  let guard = 0;
  while (idx.length > 3 && guard++ < 10000) {
    let cut = false;
    for (let k = 0; k < idx.length; k++) {
      const a = idx[(k + idx.length - 1) % idx.length], b = idx[k], c = idx[(k + 1) % idx.length];
      if (area2(a, b, c) <= 1e-14) continue; // a reflex corner
      if (idx.some(j => j !== a && j !== b && j !== c && inside(j, a, b, c))) continue;
      out.push(a, b, c); idx.splice(k, 1); cut = true; break;
    }
    if (!cut) { const a = idx[0]; for (let k = 1; k < idx.length - 1; k++) out.push(a, idx[k], idx[k + 1]); return out; } // a twisted ring: fan it
  }
  if (idx.length === 3) out.push(idx[0], idx[1], idx[2]);
  return out;
}
function signedVolume(pos, tri) { let v = 0; for (let t = 0; t < tri.length; t += 3) { const a = pos[tri[t]], b = pos[tri[t + 1]], c = pos[tri[t + 2]]; v += dot(a, cross(b, c)); } return v / 6; }
const flip = tri => { for (let t = 0; t < tri.length; t += 3) { const x = tri[t + 1]; tri[t + 1] = tri[t + 2]; tri[t + 2] = x; } };
// an open surface (points, triangles) made into a solid th thick, centred on it: both sides offset along the
// corner normals, the edges sewn shut with a strip
export function thicken(pos, tri, th) {
  const n = pos.length, h = th / 2, nrm = pos.map(() => [0, 0, 0]);
  for (let t = 0; t < tri.length; t += 3) { const a = tri[t], b = tri[t + 1], c = tri[t + 2], f = cross(sub(pos[b], pos[a]), sub(pos[c], pos[a])); for (const v of [a, b, c]) nrm[v] = add(nrm[v], f); }
  const N = nrm.map(v => len(v) > 1e-12 ? unit(v) : [0, 1, 0]);
  const P = [...pos.map((w, i) => add(w, mul(N[i], h))), ...pos.map((w, i) => sub(w, mul(N[i], h)))], T = [];
  for (let t = 0; t < tri.length; t += 3) { const a = tri[t], b = tri[t + 1], c = tri[t + 2]; T.push(a, b, c, c + n, b + n, a + n); }
  const edges = new Map(); // edges used once are the surface's rim
  for (let t = 0; t < tri.length; t += 3) for (let k = 0; k < 3; k++) { const a = tri[t + k], b = tri[t + (k + 1) % 3], back = b + ',' + a; if (edges.has(back)) edges.delete(back); else edges.set(a + ',' + b, [a, b]); }
  for (const [a, b] of edges.values()) T.push(b, a, a + n, b, a + n, b + n);
  if (signedVolume(P, T) < 0) flip(T);
  return { pos: P, tri: T };
}
// a closed mesh faces outward
function outward(pos, tri) { if (signedVolume(pos, tri) < 0) flip(tri); return { pos, tri }; }

// ---- the surface types ----
// rows lofted into a grid: smooth (Catmull-Rom), Bezier or flat, along the rows and across them
function loft(q) {
  const surf = q.surf || 'catmull', closed = !!q.loop, rows = q.rows.filter(r => r.length >= (closed ? 3 : 2)), step = 1;
  const dense = rows.map(r => denseRow(r, surf, closed));
  // points per row: a flat model with rows of equal length keeps its points exactly; otherwise evenly spaced
  const same = surf === 'flat' && rows.every(r => r.length === rows[0].length);
  const N = same ? rows[0].length : Math.max(closed ? 8 : 4, Math.min(160, Math.ceil(Math.max(...dense.map(d => pathLen(d, closed))) / step)));
  let R = same ? rows.map(r => r.map(w => w.slice())) : dense.map(d => resample(d, N, closed));
  if (closed) for (let r = 1; r < R.length; r++) R[r] = alignRing(R[r], R[r - 1]);
  // across the rows: straight for flat, else a smooth curve through each column
  let G = R;
  if (R.length > 1 && surf !== 'flat') {
    let span = 0; for (let r = 1; r < R.length; r++) for (let i = 0; i < N; i++) span = Math.max(span, len(sub(R[r][i], R[r - 1][i])));
    const M = Math.max(2, Math.min(40, Math.ceil(span / step))), V = surf === 'bezier' ? (R.length - 1) * M + 1 : null; G = [];
    if (surf === 'bezier') for (let s = 0; s < V; s++) G.push(R[0].map((_, i) => bezier(R.map(row => row[i]), s / (V - 1))));
    else {
      const at = (i, r) => r < 0 ? sub(mul(R[0][i], 2), R[1][i]) : r >= R.length ? sub(mul(R[R.length - 1][i], 2), R[R.length - 2][i]) : R[r][i];
      for (let r = 0; r < R.length - 1; r++) for (let s = 0; s < M; s++) G.push(R[0].map((_, i) => catmull(at(i, r - 1), at(i, r), at(i, r + 1), at(i, r + 2), s / M)));
      G.push(R[R.length - 1].map(w => w.slice()));
    }
  }
  const pos = G.flat(), tri = [], V = G.length, id = (r, i) => r * N + (i % N), cols = closed ? N : N - 1;
  for (let r = 0; r < V - 1; r++) for (let i = 0; i < cols; i++) tri.push(id(r, i), id(r, i + 1), id(r + 1, i + 1), id(r, i), id(r + 1, i + 1), id(r + 1, i));
  const caps = !closed ? 'none' : V === 1 ? 'first' : (q.caps || 'both'); // one ring alone: a flat plate (capped once, then thickened)
  if (closed && (caps === 'both' || caps === 'first')) { const t = earClip(G[0]); for (let k = 0; k < t.length; k += 3) tri.push(id(0, t[k]), id(0, t[k + 2]), id(0, t[k + 1])); }
  if (closed && (caps === 'both' || caps === 'last')) { const t = earClip(G[V - 1]); for (let k = 0; k < t.length; k += 3) tri.push(id(V - 1, t[k]), id(V - 1, t[k + 1]), id(V - 1, t[k + 2])); }
  // a single closed row with both caps is a flat plate: thicken it like an open surface
  return closed && caps === 'both' && V > 1 ? outward(pos, tri) : thicken(pos, tri, q.th || 1.6);
}
// the points in order as triangles: a fan from the first point, or a zigzag strip
function fanStrip(q) {
  const P = allPoints(q).map(w => w.slice()), tri = [];
  if (q.surf === 'fan') for (let i = 1; i < P.length - 1; i++) tri.push(0, i, i + 1);
  else for (let i = 0; i < P.length - 2; i++) tri.push(...(i % 2 ? [i + 1, i, i + 2] : [i, i + 1, i + 2]));
  return thicken(P, tri, q.th || 1.6);
}
// smart surface: a smooth sheet through all the points (a thin-plate spline over their best-fit plane), shaped to
// the outline around them
function smart(q) {
  const P = allPoints(q), n = P.length, c = mul(P.reduce((a, w) => add(a, w), [0, 0, 0]), 1 / n);
  const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; for (const w of P) { const d = sub(w, c); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i][j] += d[i] * d[j]; }
  const { vecs } = eigen3(C), e1 = vecs[0], e2 = vecs[1], e3 = unit(cross(e1, e2)); // largest spread first; the normal last
  const U = P.map(w => { const d = sub(w, c); return [dot(d, e1), dot(d, e2), dot(d, e3)]; });
  const f = tps(U.map(u => [u[0], u[1]]), U.map(u => u[2]));
  const hull = hull2(U.map(u => [u[0], u[1]])), o = mul(hull.reduce((a, w) => [a[0] + w[0], a[1] + w[1]], [0, 0]), 1 / hull.length);
  let L = 0; for (let i = 0; i < hull.length; i++) L += Math.hypot(hull[(i + 1) % hull.length][0] - hull[i][0], hull[(i + 1) % hull.length][1] - hull[i][1]);
  const B = resample(hull.map(w => [w[0], w[1], 0]), Math.max(12, Math.min(200, Math.ceil(L))), true), far = Math.max(...B.map(b => Math.hypot(b[0] - o[0], b[1] - o[1])));
  const K = Math.max(2, Math.min(60, Math.ceil(far))), pos = [], tri = [], at = (u, v) => add(c, add(mul(e1, u), add(mul(e2, v), mul(e3, f(u, v)))));
  pos.push(at(o[0], o[1]));
  for (let k = 1; k <= K; k++) for (const b of B) { const u = o[0] + (b[0] - o[0]) * k / K, v = o[1] + (b[1] - o[1]) * k / K; pos.push(at(u, v)); }
  const m = B.length, id = (k, j) => 1 + (k - 1) * m + (j % m);
  for (let j = 0; j < m; j++) tri.push(0, id(1, j), id(1, j + 1));
  for (let k = 1; k < K; k++) for (let j = 0; j < m; j++) tri.push(id(k, j), id(k + 1, j), id(k + 1, j + 1), id(k, j), id(k + 1, j + 1), id(k, j + 1));
  return thicken(pos, tri, q.th || 1.6);
}
// eigenvectors of a symmetric 3x3 matrix (Jacobi), largest eigenvalue first
function eigen3(A) {
  const a = A.map(r => r.slice()), v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 50; sweep++) {
    let off = 0; for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) off += a[i][j] ** 2; if (off < 1e-20) break;
    for (let p = 0; p < 3; p++) for (let q = p + 1; q < 3; q++) {
      if (Math.abs(a[p][q]) < 1e-30) continue;
      const th = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), cs = 1 / Math.sqrt(t * t + 1), sn = t * cs;
      for (let k = 0; k < 3; k++) { const x = a[k][p], y = a[k][q]; a[k][p] = cs * x - sn * y; a[k][q] = sn * x + cs * y; }
      for (let k = 0; k < 3; k++) { const x = a[p][k], y = a[q][k]; a[p][k] = cs * x - sn * y; a[q][k] = sn * x + cs * y; }
      for (let k = 0; k < 3; k++) { const x = v[k][p], y = v[k][q]; v[k][p] = cs * x - sn * y; v[k][q] = sn * x + cs * y; }
    }
  }
  const order = [0, 1, 2].sort((i, j) => a[j][j] - a[i][i]);
  return { vals: order.map(i => a[i][i]), vecs: order.map(i => [v[0][i], v[1][i], v[2][i]]) };
}
// thin-plate spline through points (x, y) -> h: a smooth height function (nearly flat away from the points)
function tps(X, h) {
  const n = X.length, m = n + 3, A = Array.from({ length: m }, () => new Float64Array(m + 1)), phi = r2 => r2 > 1e-12 ? 0.5 * r2 * Math.log(r2) : 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) A[i][j] = phi((X[i][0] - X[j][0]) ** 2 + (X[i][1] - X[j][1]) ** 2);
    A[i][i] += 1e-6; A[i][n] = 1; A[i][n + 1] = X[i][0]; A[i][n + 2] = X[i][1]; A[n][i] = 1; A[n + 1][i] = X[i][0]; A[n + 2][i] = X[i][1]; A[i][m] = h[i];
  }
  for (let col = 0; col < m; col++) { // Gaussian elimination with partial pivoting
    let piv = col; for (let r = col + 1; r < m; r++) if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r;
    [A[col], A[piv]] = [A[piv], A[col]]; const d = A[col][col]; if (Math.abs(d) < 1e-14) continue;
    for (let r = 0; r < m; r++) if (r !== col) { const f = A[r][col] / d; if (f) for (let k = col; k <= m; k++) A[r][k] -= f * A[col][k]; }
  }
  const w = A.map((r, i) => Math.abs(r[i]) > 1e-14 ? r[m] / r[i] : 0);
  return (x, y) => { let s = w[n] + w[n + 1] * x + w[n + 2] * y; for (let i = 0; i < n; i++) s += w[i] * phi((x - X[i][0]) ** 2 + (y - X[i][1]) ** 2); return s; };
}
// convex outline of 2D points (monotone chain), anticlockwise
function hull2(P) {
  const S = P.map(w => w.slice()).sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], hi = [];
  for (const p of S) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 1e-12) lo.pop(); lo.push(p); }
  for (const p of S.slice().reverse()) { while (hi.length >= 2 && cr(hi[hi.length - 2], hi[hi.length - 1], p) <= 1e-12) hi.pop(); hi.push(p); }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
}

// the model as a closed solid mesh, or { hull } for a convex hull; null when it can't be made yet (modelProblem)
export function buildModel(q) {
  if (modelProblem(q)) return null;
  const s = q.surf || 'catmull';
  if (s === 'hull') return { hull: allPoints(q) };
  if (s === 'smart') return smart(q);
  if (s === 'fan' || s === 'strip') return fanStrip(q);
  return loft(q);
}
// bounding box { min, max } of the built model (its points, if it can't be made yet)
export function modelBounds(q) {
  const m = buildModel(q), P = m ? m.hull || m.pos : allPoints(q), min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const w of P) for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], w[i]); max[i] = Math.max(max[i], w[i]); }
  return P.length ? { min, max } : { min: [0, 0, 0], max: [0, 0, 0] };
}
