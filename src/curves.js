// curves: the Line tool's curve types as sampled paths (pure maths: no three.js, no model).
// A line (its points pts, mm relative to the part; curve type; loop; catenary slack sag; thickness th, or a
// thickness per point pth) becomes a list of samples { p: [x, y, z], r: radius, sharp: the path bends here, so the
// pieces either side meet at a joint }.
export const CURVES = [
  { id: 'straight', name: 'Straight', tip: 'Straight from point to point' },
  { id: 'catmull', name: 'Smooth', tip: 'A smooth curve through every point (Catmull-Rom)' },
  { id: 'bezier', name: 'Bezier', tip: 'A smooth curve from the first point to the last, pulled toward the points between (Bezier)' },
  { id: 'arc', name: 'Arcs', tip: 'Circular arcs, each through three points in a row' },
  { id: 'catenary', name: 'Hanging', tip: 'Sags between points like a chain hanging under its own weight (catenary)' }
];
export const PROFILES = [
  { id: 'round', name: 'Round' }, { id: 'square', name: 'Square' }, { id: 'flat', name: 'Flat' }, { id: 'tri', name: 'Triangle' }
];

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const vec = { sub, add, mul, dot, cross, len, lerp, unit: a => { const L = len(a) || 1; return mul(a, 1 / L); } };

// radius at point i (each point may carry its own thickness)
export const radiusAt = (q, i) => Math.max(0.05, ((q.pth && q.pth[i]) || q.th) / 2);
// sample spacing along the path: finer for thin lines, never coarser than 1.5 mm
const stepOf = q => Math.min(1.5, Math.max(0.25, q.th * 0.5));
// the line is drawn closed (a loop) only with 3 points or more
export const isClosed = q => !!q.loop && q.pts.length >= 3;

// centripetal Catmull-Rom between p1 and p2 (neighbours p0, p3) at t in [0, 1]
export function catmull(p0, p1, p2, p3, t) {
  const k = (a, b) => Math.max(1e-6, Math.sqrt(len(sub(b, a))));
  const t0 = 0, t1 = t0 + k(p0, p1), t2 = t1 + k(p1, p2), t3 = t2 + k(p2, p3), u = t1 + (t2 - t1) * t;
  const L = (a, b, ta, tb) => lerp(a, b, (u - ta) / (tb - ta));
  const a1 = L(p0, p1, t0, t1), a2 = L(p1, p2, t1, t2), a3 = L(p2, p3, t2, t3), b1 = L(a1, a2, t0, t2), b2 = L(a2, a3, t1, t3);
  return L(b1, b2, t1, t2);
}
// uniform cubic B-spline piece through control points p0..p3 at t
export function bspline(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t, b0 = (1 - t) ** 3 / 6, b1 = (3 * t3 - 6 * t2 + 4) / 6, b2 = (-3 * t3 + 3 * t2 + 3 * t + 1) / 6, b3 = t3 / 6;
  return [0, 1, 2].map(i => p0[i] * b0 + p1[i] * b1 + p2[i] * b2 + p3[i] * b3);
}
// Bezier curve with every point as a control point (de Casteljau)
export function bezier(P, t) { let a = P.map(w => w.slice()); while (a.length > 1) a = a.slice(1).map((w, i) => lerp(a[i], w, t)); return a[0]; }
// circular arc through a, b, c as a list of [point, fraction along], or null when they are in a straight row
function arc3(a, b, c, step) {
  const ab = sub(b, a), ac = sub(c, a), n = cross(ab, ac), nn = dot(n, n); if (nn < 1e-9 * dot(ab, ab) * dot(ac, ac) || nn < 1e-12) return null;
  const centre = add(a, mul(add(mul(cross(n, ab), dot(ac, ac)), mul(cross(ac, n), dot(ab, ab))), 1 / (2 * nn)));
  const u = sub(a, centre), R = len(u), e1 = mul(u, 1 / R), e2 = vec.unit(cross(n, u));
  const ang = w => { const d = sub(w, centre); let t = Math.atan2(dot(d, e2), dot(d, e1)); if (t < 0) t += 2 * Math.PI; return t; };
  const end = ang(c), m = Math.max(2, Math.ceil(R * end / step)), out = [];
  for (let s = 0; s <= m; s++) { const t = end * s / m; out.push([add(centre, add(mul(e1, R * Math.cos(t)), mul(e2, R * Math.sin(t)))), s / m]); }
  return out;
}
// a chain hanging from a to b, sag times longer than the straight distance, down along -y: points with fractions
function hang(a, b, sag, step) {
  const d = sub(b, a), h = Math.hypot(d[0], d[2]), v = d[1], chord = len(d), L = chord * Math.max(1.0001, sag);
  const m = Math.max(2, Math.ceil(L / step)), out = [];
  if (h < 1e-3 * chord || h < 1e-6) { for (let s = 0; s <= m; s++) out.push([lerp(a, b, s / m), s / m]); return out; } // straight up or down
  // solve sqrt(L^2 - v^2) = 2A sinh(h / 2A) for A by bisection on log A
  const target = Math.sqrt(L * L - v * v); let lo = Math.log(h * 1e-4), hi = Math.log(h * 1e4);
  for (let it = 0; it < 100; it++) { const mid = (lo + hi) / 2, A = Math.exp(mid), f = 2 * A * Math.sinh(h / (2 * A)); if (!isFinite(f) || f > target) lo = mid; else hi = mid; }
  const A = Math.exp((lo + hi) / 2), x0 = h / 2 - A * Math.atanh(v / L), y = x => A * Math.cosh((x - x0) / A), y0 = y(0), dir = [d[0] / h, 0, d[2] / h];
  for (let s = 0; s <= m; s++) { const x = h * s / m; out.push([[a[0] + dir[0] * x, a[1] + y(x) - y0, a[2] + dir[2] * x], s / m]); }
  return out;
}

// the sampled path of a line: [{ p, r, sharp }]; one sample for a single point
export function sampleLine(q) {
  const P = q.pts, n = P.length, R = i => radiusAt(q, i % n), out = [];
  if (!n) return out;
  if (n === 1) return [{ p: P[0].slice(), r: R(0), sharp: false }];
  const closed = isClosed(q), step = stepOf(q), ring = i => P[((i % n) + n) % n];
  const push = (p, r, sharp) => { const last = out[out.length - 1]; if (last && len(sub(last.p, p)) < 1e-4) { if (sharp) last.sharp = true; return; } out.push({ p, r, sharp }); };
  const segCount = closed ? n : n - 1;
  if (q.curve === 'catmull' || (q.curve === 'bezier' && closed)) {
    // smooth through the points (Catmull-Rom), or a closed B-spline pulled toward them; open ends are mirrored out
    const at = i => closed ? ring(i) : i < 0 ? sub(mul(P[0], 2), P[1]) : i >= n ? sub(mul(P[n - 1], 2), P[n - 2]) : P[i];
    for (let i = 0; i < segCount; i++) {
      const m = Math.max(2, Math.ceil(len(sub(at(i + 1), at(i))) * 1.2 / step));
      for (let s = 0; s < m; s++) {
        const t = s / m, p = q.curve === 'catmull' ? catmull(at(i - 1), at(i), at(i + 1), at(i + 2), t) : bspline(at(i - 1), at(i), at(i + 1), at(i + 2), t);
        push(p, R(i) + (R(i + 1) - R(i)) * t, false);
      }
    }
    if (!closed) push(P[n - 1].slice(), R(n - 1), false);
  } else if (q.curve === 'bezier') {
    let L = 0; for (let i = 1; i < n; i++) L += len(sub(P[i], P[i - 1]));
    const m = Math.max(4, Math.ceil(L / step));
    for (let s = 0; s <= m; s++) { const t = s / m, u = t * (n - 1), i = Math.min(n - 2, Math.floor(u)); push(bezier(P, t), R(i) + (R(i + 1) - R(i)) * (u - i), false); }
  } else if (q.curve === 'arc') {
    // arcs through points 0-1-2, 2-3-4, ...; a point left over joins with a straight piece
    const Q = closed ? [...P, P[0]] : P, RQ = i => R(i % n);
    let i = 0;
    while (i < Q.length - 1) {
      const a = arc3(Q[i], Q[i + 1], Q[i + 2] || Q[i + 1], step);
      if (i + 2 < Q.length && a) { a.forEach(([p, f], s) => push(p, f < 0.5 ? RQ(i) + (RQ(i + 1) - RQ(i)) * f * 2 : RQ(i + 1) + (RQ(i + 2) - RQ(i + 1)) * (f * 2 - 1), s === 0 && i > 0)); i += 2; }
      else { push(Q[i].slice(), RQ(i), i > 0); push(Q[i + 1].slice(), RQ(i + 1), false); i += 1; }
    }
    if (closed && out.length) out[0].sharp = true;
  } else if (q.curve === 'catenary') {
    for (let i = 0; i < segCount; i++) hang(ring(i), ring(i + 1), q.sag || 1.15, step).forEach(([p, f], s) => { if (s === 0 || i === segCount - 1 || f < 1) push(p, R(i) + (R(i + 1) - R(i)) * f, s === 0 && (i > 0 || closed)); });
  } else { // straight
    for (let i = 0; i <= segCount; i++) push(ring(i).slice(), R(i), (i > 0 && i < segCount) || (closed && i === 0));
  }
  if (closed && out.length > 2 && len(sub(out[0].p, out[out.length - 1].p)) < 1e-4) out.pop(); // the loop closes on its first sample
  return out;
}

// bounding box of the swept line { min, max } (samples padded by their radius; flat ribbons by half their width)
export function lineBounds(q) {
  const S = sampleLine(q), min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const s of S) for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], s.p[i] - s.r); max[i] = Math.max(max[i], s.p[i] + s.r); }
  if (!S.length) return { min: [0, 0, 0], max: [0, 0, 0] };
  return { min, max };
}
// how far a line's centre sits above the surface its points are placed on (so it rests on the surface)
export function restHeight(q, r = q.th / 2) { return q.prof === 'flat' ? (q.ft || 1) / 2 : q.prof === 'tri' ? r / 2 : r; }

/* Thread option (Line tool): n cords (2 to 6) wound round the line's path, cd = cord Ø, tw = twists per cm. The
   line's thickness is the whole rope's Ø, so the cords run at radius (th - cd) / 2 and overlap one another; if they
   are too thin to touch, a core down the middle joins them (it always prints as one piece). A closed line gets a
   whole number of turns so the cords meet themselves. Each cord comes back as a plain line (round, straight between
   close points) for the line builder. */
export function threadDefaults(th) { return { n: 3, cd: Math.round(th * 0.55 * 100) / 100, tw: 1 }; }
export function threadCords(q) {
  const t = q.thread, n = Math.max(2, Math.min(6, Math.round(t.n || 3))), th = q.th, cd = Math.min(th, t.cd > 0 ? t.cd : th * 0.55), tw = t.tw > 0 ? t.tw : 1;
  const base = sampleLine({ ...q, thread: undefined }); if (base.length < 2) return [{ ...q, thread: undefined }];
  const closed = isClosed(q), P = closed ? [...base, base[0]] : base;
  // the path resampled finely enough for the twist (16 samples a turn, or the line's own spacing if finer)
  const cum = [0]; for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + len(sub(P[i].p, P[i - 1].p)));
  const L = cum[cum.length - 1]; if (L < 1e-6) return [{ ...q, thread: undefined }];
  const turns = closed ? Math.max(1, Math.round(L * tw / 10)) : L * tw / 10, ds = Math.min(stepOf(q), L / Math.max(1, turns * 16));
  const m = Math.max(2, Math.ceil(L / ds)), S = []; let k = 0;
  for (let s = 0; s <= m; s++) {
    const d = L * s / m; while (k < cum.length - 2 && cum[k + 1] < d) k++;
    const f = cum[k + 1] - cum[k] > 1e-12 ? (d - cum[k]) / (cum[k + 1] - cum[k]) : 0;
    S.push({ p: lerp(P[k].p, P[k + 1].p, f), r: P[k].r + (P[k + 1].r - P[k].r) * f, d });
  }
  if (closed) S.pop(); // the loop closes on its first sample
  // a normal carried along the path (rotation-minimising); a loop spreads its left-over twist evenly
  const N = S.length, T = S.map((_, i) => { const a = S[Math.max(0, i - 1)].p, b = S[Math.min(N - 1, i + 1)].p; return closed ? vec.unit(sub(S[(i + 1) % N].p, S[(i - 1 + N) % N].p)) : vec.unit(sub(b, a)); });
  const up = Math.abs(T[0][1]) < 0.95 ? [0, 1, 0] : [1, 0, 0], Nr = [vec.unit(sub(up, mul(T[0], dot(up, T[0]))))];
  for (let i = 1; i < N; i++) { const v = sub(Nr[i - 1], mul(T[i], dot(Nr[i - 1], T[i]))); Nr.push(len(v) > 1e-9 ? vec.unit(v) : Nr[i - 1]); }
  let fix = 0; if (closed) { const v = vec.unit(sub(Nr[N - 1], mul(T[0], dot(Nr[N - 1], T[0])))); fix = Math.atan2(dot(cross(v, Nr[0]), T[0]), dot(v, Nr[0])); }
  const rope = th / 2, rc = (th - cd) / 2, cords = [];
  for (let c = 0; c < n; c++) {
    const pts = [], pth = [];
    for (let i = 0; i < N; i++) {
      const f = S[i].r / rope, a = 2 * Math.PI * (turns * S[i].d / L + c / n) + fix * S[i].d / L, B = cross(T[i], Nr[i]);
      pts.push(add(S[i].p, mul(add(mul(Nr[i], Math.cos(a)), mul(B, Math.sin(a))), rc * f))); pth.push(cd * f);
    }
    cords.push({ pts, pth, th: cd, curve: 'straight', prof: 'round', ends: q.ends, loop: closed });
  }
  // cords too thin to touch their neighbours: a core down the middle holds them together
  if (2 * rc * Math.sin(Math.PI / n) > cd * 0.9) { const coreD = Math.max(0.2, 2 * rc - cd / 2); cords.push({ pts: S.map(s => s.p), pth: S.map(s => coreD * s.r / rope), th: coreD, curve: 'straight', prof: 'round', ends: q.ends, loop: closed }); }
  return cords;
}
