/* texture: 3D texture painting (Phase 4). Pure: no three.js, no model. Takes a part's cut surface as welded triangles
   (world points, the same points in the part's own frame, a slot per triangle) and its texture layers (p.tex), and
   returns the surface split finer where it is textured and moved straight out or in along the surface by each
   texture's height there. Only moving along the surface keeps the part one watertight piece with no undercuts.

   Layers, in order (a later layer wins where they overlap). Points are in the part's own frame (model.localOf):
     { t: 'whole', type, ... }       Bucket: the whole part
     { t: 'face', at, type, ... }    Face: the face at `at` (stops at edges sharper than 30°); type 'none' smooths it
   Every layer: type (TEXTURES ids), size (mm, how big its features are), depth (mm), dir ('raise' | 'sink' | 'centre'),
   seed (Shuffle), detail (mm, the longest edge of the split surface), and the printable keeps (true unless false):
   edges (fade to nothing at sharp edges), holes (none inside holes), down (none on faces turned down past 45°).
   Type settings: indent { reg (regular rows), sq (square) }, honeycomb { wall (mm) }, concrete { rough, pits },
   skin { wrinkle, pores }, stone { gap (mm), dome, rough }; shares are 0–1.

   Heights are worked out in 3D from where each point sits in the part (no wrapping, so no seams on any shape):
   indent, concrete, skin and stone from 3D noise and cells; honeycomb and regular indents from flat patterns laid on
   from the side each point faces most (blended where sides meet). */

export const TEXTURES = [
  { id: 'indent', name: 'Indent', dir: 'sink', size: 4, depth: 0.8, opts: { reg: false, sq: false }, note: 'Dimples like hammered metal, or a golf ball in rows' },
  { id: 'honeycomb', name: 'Honeycomb', dir: 'sink', size: 5, depth: 1, opts: { wall: 0.9 }, note: 'Hexagon cells with walls between' },
  { id: 'concrete', name: 'Concrete', dir: 'sink', size: 3, depth: 0.6, opts: { rough: 0.7, pits: 0.5 }, note: 'Rough grain with small pits' },
  { id: 'skin', name: 'Skin', dir: 'raise', size: 3.5, depth: 0.6, opts: { wrinkle: 0.7, pores: 0.4 }, note: 'Wrinkles and pores, lizard to elephant' },
  { id: 'stone', name: 'Stone', dir: 'sink', size: 7, depth: 1, opts: { gap: 1, dome: 0.6, rough: 0.4 }, note: 'Domed cobbles with sunk gaps' }
];
export const textureOf = id => TEXTURES.find(t => t.id === id);
export const DIRS = [['raise', 'Raise'], ['sink', 'Sink'], ['centre', 'Centred']];
export const MIN_DETAIL = 0.2, LIGHT_DETAIL = 0.6, MAX_TRIS = 3000000;
const CREASE = Math.cos(Math.PI / 6);

/* noise and cells, seamless in 3D */
function hash3(x, y, z, s) { let h = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
const sm = t => t * t * (3 - 2 * t), clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v, smoothstep = (a, b, v) => sm(clamp01((v - a) / (b - a)));
function vnoise(x, y, z, s) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), u = sm(x - xi), v = sm(y - yi), w = sm(z - zi);
  const L = (a, b, t) => a + (b - a) * t, c = (i, j, k) => hash3(xi + i, yi + j, zi + k, s);
  return L(L(L(c(0, 0, 0), c(1, 0, 0), u), L(c(0, 1, 0), c(1, 1, 0), u), v), L(L(c(0, 0, 1), c(1, 0, 1), u), L(c(0, 1, 1), c(1, 1, 1), u), v), w);
}
function fbm(x, y, z, s, oct = 4) { let a = 0, amp = 0.5, f = 1, tot = 0; for (let o = 0; o < oct; o++) { a += amp * vnoise(x * f, y * f, z * f, s + o * 31); tot += amp; amp *= 0.5; f *= 2.03; } return a / tot; }
// distances to the nearest and second-nearest cell point (cells of size 1, points jittered by jit), in cell units, and
// edge: how far the border between those two cells is, measured along the surface (normal n): a border lying almost
// flat to the surface is far away along it, so it doesn't spread a wide gap over the surface
const W = { f1: 0, f2: 0, edge: 0 };
function worley(x, y, z, s, jit = 0.9, n = null) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z); let f1 = 9, f2 = 9, ax = 0, ay = 0, az = 0, bx = 0, by = 0, bz = 0;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
    const cx = xi + i, cy = yi + j, cz = zi + k;
    const px = cx + 0.5 + (hash3(cx, cy, cz, s) - 0.5) * jit, py = cy + 0.5 + (hash3(cx, cy, cz, s + 7) - 0.5) * jit, pz = cz + 0.5 + (hash3(cx, cy, cz, s + 13) - 0.5) * jit;
    const d = Math.hypot(px - x, py - y, pz - z);
    if (d < f1) { f2 = f1; bx = ax; by = ay; bz = az; f1 = d; ax = px; ay = py; az = pz; } else if (d < f2) { f2 = d; bx = px; by = py; bz = pz; }
  }
  const ux = bx - ax, uy = by - ay, uz = bz - az, un = n ? ux * n[0] + uy * n[1] + uz * n[2] : 0, ut = Math.sqrt(Math.max(1e-6, ux * ux + uy * uy + uz * uz - un * un));
  W.f1 = f1; W.f2 = f2; W.edge = (f2 * f2 - f1 * f1) / (2 * ut); return W;
}
// flat patterns laid on from the side a point faces most: weights of the x, y and z sides from the normal
function sides(n) { const a = n[0] ** 8, b = n[1] ** 8, c = n[2] ** 8, t = a + b + c || 1; return [a / t, b / t, c / t]; }
function laid(fn, p, n) {
  const w = sides(n); let h = 0;
  if (w[0] > 0.01) h += w[0] * fn(p[2], p[1]); if (w[1] > 0.01) h += w[1] * fn(p[0], p[2]); if (w[2] > 0.01) h += w[2] * fn(p[0], p[1]);
  return h;
}
const S3 = Math.sqrt(3);
// a hexagon cell: the vector from (u, v) to its cell's centre, for cells 1 across the flats along u
function hexVec(u, v) {
  const mx = (a, m) => a - m * Math.floor(a / m);
  const ax = mx(u, 1) - 0.5, ay = mx(v, S3) - S3 / 2, bx = mx(u - 0.5, 1) - 0.5, by = mx(v - S3 / 2, S3) - S3 / 2;
  return ax * ax + ay * ay < bx * bx + by * by ? [ax, ay] : [bx, by];
}
// how far (in cell units) a point is from its hexagon's edge: 0.5 at the centre, 0 on the wall
function hexEdge(u, v) { const [x, y] = hexVec(u, v), X = Math.abs(x), Y = Math.abs(y); return 0.5 - Math.max(X, (X + S3 * Y) / 2); }

// a texture's height (0 low – 1 high) at local point p with local unit normal n; L = layer, tr = soft step (mm)
export function heightAt(L, p, n, tr) {
  const T = textureOf(L.type), o = { ...(T ? T.opts : {}), ...L }, S = Math.max(0.3, L.size || (T ? T.size : 4)), seed = (L.seed | 0) + 1;
  const x = p[0] / S, y = p[1] / S, z = p[2] / S;
  switch (L.type) {
    case 'indent': {
      const r = 0.42, dip = d => d >= r ? 1 : 1 - Math.max(0, 1 - (d / r) ** 2) ** 1.5; // a round bowl whose rim eases out flat (no jagged lip)
      if (o.reg) return laid((u, v) => { const [a, b] = hexVec(u / S, v / S); return dip(o.sq ? Math.max(Math.abs(a), Math.abs(b)) * 1.15 : Math.hypot(a, b)); }, p, n);
      const w = worley(x, y, z, seed, 0.85); return dip(o.sq ? w.f1 * 1.1 : w.f1);
    }
    case 'honeycomb': {
      const half = Math.max(0.05, (o.wall ?? 0.9) / 2) / S, soft = tr / S;
      return laid((u, v) => 1 - smoothstep(half, half + soft, hexEdge(u / S, v / S)), p, n);
    }
    case 'concrete': {
      const base = fbm(x * 1.7, y * 1.7, z * 1.7, seed, 5), w = worley(x * 1.6, y * 1.6, z * 1.6, seed + 5, 1), pr = 0.22 * (o.pits ?? 0.5);
      const pit = pr > 0 && w.f1 < pr ? (1 - (w.f1 / pr) ** 2) ** 1.5 * 0.8 : 0; // round pits, rims easing out
      return clamp01(1 - (o.rough ?? 0.7) * (1 - base) * 1.3 - pit);
    }
    case 'skin': { // rounded pads between soft creases, a second finer set of wrinkles, and pores
      const wr = o.wrinkle ?? 0.7, wx = (fbm(x * 0.7, y * 0.7, z * 0.7, seed + 3, 3) - 0.5) * 0.8; // warped cells: creases meander
      const w = worley(x + wx, y - wx, z + wx, seed, 1, n), e1 = w.edge * 2, pad = 1 - 0.35 * Math.min(1, w.f1 / 0.7) ** 2, c1 = Math.exp(-((e1 / Math.max(0.07 + 0.08 * (1 - wr), 1.8 * tr / S)) ** 2)); // never narrower than the split surface can show
      const w2 = worley(x * 2.4 - wx, y * 2.4 + wx, z * 2.4, seed + 21, 1, n), c2 = Math.exp(-(((w2.edge * 2) / Math.max(0.1, 1.8 * 2.4 * tr / S)) ** 2));
      const fine = fbm(x * 3.1, y * 3.1, z * 3.1, seed + 9, 3), pw = worley(x * 5, y * 5, z * 5, seed + 11, 1), pore = (o.pores ?? 0.4) > 0 && pw.f1 < 0.18 ? (1 - pw.f1 / 0.18) ** 2 * 0.4 * (o.pores ?? 0.4) : 0;
      return clamp01(pad * (1 - c1 * (0.45 + 0.4 * wr)) * (1 - c2 * 0.25 * wr) * (0.86 + 0.14 * fine) - pore);
    }
    case 'stone': {
      const w = worley(x, y, z, seed, 1, n), toGap = w.edge * S, gh = Math.max(0.05, (o.gap ?? 1) / 2);
      const bevel = Math.max(1.5 * tr, Math.min((L.depth || 1) * 1.1, 0.12 * S)); // each stone rounds down into the gap (towards 45°, kept small beside the stone so stones stay broad)
      const stone = smoothstep(gh, gh + bevel, toGap), dome = 1 - (o.dome ?? 0.6) * 0.55 * Math.min(1, w.f1 / 0.75) ** 2;
      return clamp01(stone * (dome - (o.rough ?? 0.4) * 0.25 * (1 - fbm(x * 2.3, y * 2.3, z * 2.3, seed + 4, 4))));
    }
    default: return 0;
  }
}
export const offsetOf = (L, h) => (L.depth || 0) * (L.dir === 'raise' ? h : L.dir === 'centre' ? h - 0.5 : h - 1);
// the fade width (mm) at sharp edges and where a texture ends
const fadeOf = L => Math.min(2.5, Math.max(0.6, (L.size || 4) * 0.35));
// the edge length a layer is split to; light = the Light preview
export const detailOf = (L, light) => Math.max(MIN_DETAIL, L.detail || 0.4, light ? LIGHT_DETAIL : 0);

/* the surface: Q world points, P local points (flat arrays, growing), T triangles [a, b, c] (flat), lay (layer per
   triangle, -1 = none), slot (per triangle) */
const ek = (a, b) => a < b ? a * 4194304 + b : b * 4194304 + a;
function faceNormal(Q, T, t, out) {
  const a = T[t * 3] * 3, b = T[t * 3 + 1] * 3, c = T[t * 3 + 2] * 3;
  const ux = Q[b] - Q[a], uy = Q[b + 1] - Q[a + 1], uz = Q[b + 2] - Q[a + 2], wx = Q[c] - Q[a], wy = Q[c + 1] - Q[a + 1], wz = Q[c + 2] - Q[a + 2];
  out[0] = uy * wz - uz * wy; out[1] = uz * wx - ux * wz; out[2] = ux * wy - uy * wx; return out; // area-weighted (twice the area)
}

/* the whole job. input: { pos (Float32Array, welded world points), loc (the same points in the part's own frame), idx
   (Uint32Array), slots (per triangle, or null), layers, light (Light preview), Rt (the part's turn, world -> own frame,
   9 numbers, or null), inHole (world x, y, z -> true inside a hole, or null) }.
   output: { pos (Float32Array), idx (Uint32Array), slots, info: { tris, detail, coarse (the detail was raised to stay
   under MAX_TRIS) } } or null when nothing is textured. */
export function applyTexture({ pos, loc, idx, slots, layers, light, Rt, inHole }) {
  const Q = Array.from(pos), P = Array.from(loc), T = Array.from(idx), nt0 = T.length / 3;
  const lay = new Int32Array(nt0).fill(-1), fn = [0, 0, 0];
  const nrm = new Float32Array(nt0 * 3), area = new Float64Array(nt0);
  for (let t = 0; t < nt0; t++) { faceNormal(Q, T, t, fn); const L = Math.hypot(fn[0], fn[1], fn[2]) || 1; area[t] = L / 2; nrm[t * 3] = fn[0] / L; nrm[t * 3 + 1] = fn[1] / L; nrm[t * 3 + 2] = fn[2] / L; }
  // neighbours across each edge (for faces)
  const adj = new Map(); for (let t = 0; t < nt0; t++) for (let j = 0; j < 3; j++) { const k = ek(T[t * 3 + j], T[t * 3 + (j + 1) % 3]); const l = adj.get(k); if (l) l.push(t); else adj.set(k, [t]); }
  layers.forEach((L, li) => {
    if (L.t === 'whole') { lay.fill(li); return; }
    if (L.t !== 'face' || !L.at) return;
    let best = -1, bd = Infinity; // the triangle nearest `at` (local)
    for (let t = 0; t < nt0; t++) { let cx = 0, cy = 0, cz = 0; for (let j = 0; j < 3; j++) { const v = T[t * 3 + j] * 3; cx += P[v]; cy += P[v + 1]; cz += P[v + 2]; } const d = Math.hypot(cx / 3 - L.at[0], cy / 3 - L.at[1], cz / 3 - L.at[2]); if (d < bd) { bd = d; best = t; } }
    if (best < 0) return;
    const seen = new Uint8Array(nt0), stack = [best]; seen[best] = 1;
    while (stack.length) {
      const t = stack.pop(); lay[t] = li;
      for (let j = 0; j < 3; j++) for (const o of adj.get(ek(T[t * 3 + j], T[t * 3 + (j + 1) % 3]))) if (!seen[o] && nrm[o * 3] * nrm[t * 3] + nrm[o * 3 + 1] * nrm[t * 3 + 1] + nrm[o * 3 + 2] * nrm[t * 3 + 2] > CREASE) { seen[o] = 1; stack.push(o); }
    }
  });
  // printable keeps: no texture inside holes or on faces turned down past 45° (the bottom on the bed stays flat)
  for (let t = 0; t < nt0; t++) {
    const li = lay[t]; if (li < 0) continue; const L = layers[li];
    if (!L.type || L.type === 'none' || !(L.depth > 0)) { lay[t] = -1; continue; }
    if (L.down !== false && nrm[t * 3 + 1] < -0.7072) { lay[t] = -1; continue; }
    if (inHole && L.holes !== false) {
      let cx = 0, cy = 0, cz = 0; for (let j = 0; j < 3; j++) { const v = T[t * 3 + j] * 3; cx += Q[v]; cy += Q[v + 1]; cz += Q[v + 2]; }
      if (inHole(cx / 3 + nrm[t * 3] * 0.05, cy / 3 + nrm[t * 3 + 1] * 0.05, cz / 3 + nrm[t * 3 + 2] * 0.05)) lay[t] = -1;
    }
  }
  let any = false; for (let t = 0; t < nt0; t++) if (lay[t] >= 0) { any = true; break; }
  if (!any) return null;
  // how fine: each layer's detail, raised for all when the split surface would pass MAX_TRIS
  const want = layers.map(L => detailOf(L, light)); let est = 0;
  for (let t = 0; t < nt0; t++) est += lay[t] >= 0 ? area[t] / (0.2 * want[lay[t]] ** 2) : 1;
  const k = est > MAX_TRIS ? Math.sqrt(est / MAX_TRIS) : 1, edgeOf = layers.map((L, i) => want[i] * k);

  /* split: every textured triangle is cut in half across its longest edge until no edge is longer than its detail.
     Both triangles sharing an edge are cut there, so the surface stays closed, and a triangle is only ever cut across
     its own longest edge (when the neighbour's longest edge is another, longer one, the neighbour is cut first: Rivara's
     longest-edge bisection), so triangles keep good shapes and the splitting always ends. Ties between equal edges
     are broken the same way everywhere, by their key. */
  const Lay = Array.from(lay), Sl = slots ? Array.from(slots) : null, E = new Map();
  const addE = (a, b, t) => { const key = ek(a, b), l = E.get(key); if (l) l.push(t); else E.set(key, [t]); };
  const delE = (a, b, t) => { const key = ek(a, b), l = E.get(key); if (!l) return; const i = l.indexOf(t); if (i >= 0) l.splice(i, 1); if (!l.length) E.delete(key); };
  for (let t = 0; t < nt0; t++) for (let j = 0; j < 3; j++) addE(T[t * 3 + j], T[t * 3 + (j + 1) % 3], t);
  const len2 = (a, b) => (Q[a * 3] - Q[b * 3]) ** 2 + (Q[a * 3 + 1] - Q[b * 3 + 1]) ** 2 + (Q[a * 3 + 2] - Q[b * 3 + 2]) ** 2;
  const LE = { a: 0, b: 0, d: 0, k: 0 };
  const longest = t => { // t's longest edge into LE
    LE.d = -1;
    for (let j = 0; j < 3; j++) { const a = T[t * 3 + j], b = T[t * 3 + (j + 1) % 3], d = len2(a, b), k = ek(a, b); if (d > LE.d * (1 + 1e-9) || (d >= LE.d * (1 - 1e-9) && k > LE.k)) { LE.a = a; LE.b = b; LE.d = d; LE.k = k; } }
    return LE;
  };
  const work = []; for (let t = 0; t < nt0; t++) if (Lay[t] >= 0) work.push(t);
  const putTri = (t, a, b, c, li, sl) => {
    if (t === T.length / 3) { T.push(a, b, c); Lay.push(li); if (Sl) Sl.push(sl); } else { T[t * 3] = a; T[t * 3 + 1] = b; T[t * 3 + 2] = c; Lay[t] = li; if (Sl) Sl[t] = sl; }
    addE(a, b, t); addE(b, c, t); addE(c, a, t);
  };
  const bisect = (e0, e1) => { // cut edge e0–e1 at its middle, in every triangle that has it
    const m = Q.length / 3; for (let i = 0; i < 3; i++) { Q.push((Q[e0 * 3 + i] + Q[e1 * 3 + i]) / 2); P.push((P[e0 * 3 + i] + P[e1 * 3 + i]) / 2); }
    for (const s of (E.get(ek(e0, e1)) || []).slice()) {
      const A = T[s * 3], B = T[s * 3 + 1], C = T[s * 3 + 2], sl = Sl ? Sl[s] : 0, sli = Lay[s];
      delE(A, B, s); delE(B, C, s); delE(C, A, s);
      // turn the triangle so the cut edge is its first: (x, y) cut, z opposite; the halves keep its winding
      const [x, y, z] = (A === e0 || A === e1) && (B === e0 || B === e1) ? [A, B, C] : (B === e0 || B === e1) && (C === e0 || C === e1) ? [B, C, A] : [C, A, B];
      const s2 = T.length / 3; putTri(s, x, m, z, sli, sl); putTri(s2, m, y, z, sli, sl);
      if (sli >= 0) work.push(s2);
    }
  };
  const refine = t => { // cut t across its longest edge, cutting neighbours first where they need it
    const stack = [t];
    while (stack.length && T.length / 3 < MAX_TRIS * 1.5) {
      const u = stack[stack.length - 1], { a, b, k } = longest(u), l = E.get(k) || [], s = l.length > 1 ? (l[0] === u ? l[1] : l[0]) : -1;
      if (s < 0 || longest(s).k === k) { bisect(a, b); stack.pop(); } else stack.push(s);
    }
  };
  while (work.length && T.length / 3 < MAX_TRIS * 1.5) {
    const t = work.pop(); if (Lay[t] < 0) continue;
    while (Lay[t] >= 0 && longest(t).d > edgeOf[Lay[t]] ** 2 && T.length / 3 < MAX_TRIS * 1.5) refine(t);
  }
  const nv = Q.length / 3, nt = T.length / 3;
  // a point moves only when every triangle round it has the same texture; its smooth normal (world)
  const vl = new Int32Array(nv).fill(-2), vn = new Float32Array(nv * 3);
  for (let t = 0; t < nt; t++) {
    faceNormal(Q, T, t, fn); const li = Lay[t];
    for (let j = 0; j < 3; j++) { const v = T[t * 3 + j]; vn[v * 3] += fn[0]; vn[v * 3 + 1] += fn[1]; vn[v * 3 + 2] += fn[2]; vl[v] = vl[v] === -2 ? li : vl[v] === li ? li : -1; }
  }
  // fade lines: where a texture ends, and sharp edges (unless a layer keeps them); a point fades in over fadeOf from them
  const segs = [], tn = new Float32Array(nt * 3);
  for (let t = 0; t < nt; t++) { faceNormal(Q, T, t, fn); const L = Math.hypot(fn[0], fn[1], fn[2]) || 1; tn[t * 3] = fn[0] / L; tn[t * 3 + 1] = fn[1] / L; tn[t * 3 + 2] = fn[2] / L; }
  for (const [key, l] of E) {
    if (l.length < 2) continue; const [s, u] = l, ls = Lay[s], lu = Lay[u];
    if (ls < 0 && lu < 0) continue;
    const sharp = tn[s * 3] * tn[u * 3] + tn[s * 3 + 1] * tn[u * 3 + 1] + tn[s * 3 + 2] * tn[u * 3 + 2] < CREASE;
    if (ls !== lu || (sharp && (layers[ls] || {}).edges !== false)) segs.push(Math.floor(key / 4194304), key % 4194304);
  }
  const F = Math.max(...layers.map(fadeOf)), cell = F, grid = new Map(), gk = (i, j, k2) => (i * 73856093) ^ (j * 19349663) ^ (k2 * 83492791);
  for (let s = 0; s < segs.length; s += 2) {
    const a = segs[s] * 3, b = segs[s + 1] * 3;
    const lo = [0, 1, 2].map(i => Math.floor((Math.min(Q[a + i], Q[b + i]) - F) / cell)), hi = [0, 1, 2].map(i => Math.floor((Math.max(Q[a + i], Q[b + i]) + F) / cell));
    for (let i = lo[0]; i <= hi[0]; i++) for (let j = lo[1]; j <= hi[1]; j++) for (let k2 = lo[2]; k2 <= hi[2]; k2++) { const g = gk(i, j, k2), l = grid.get(g); if (l) l.push(s); else grid.set(g, [s]); }
  }
  const segDist = (x, y, z) => {
    const l = grid.get(gk(Math.floor(x / cell), Math.floor(y / cell), Math.floor(z / cell))); if (!l) return Infinity; let best = Infinity;
    for (const s of l) {
      const a = segs[s] * 3, b = segs[s + 1] * 3, ux = Q[b] - Q[a], uy = Q[b + 1] - Q[a + 1], uz = Q[b + 2] - Q[a + 2], L2 = ux * ux + uy * uy + uz * uz || 1e-12;
      const t = Math.max(0, Math.min(1, ((x - Q[a]) * ux + (y - Q[a + 1]) * uy + (z - Q[a + 2]) * uz) / L2));
      const d = Math.hypot(x - Q[a] - ux * t, y - Q[a + 1] - uy * t, z - Q[a + 2] - uz * t); if (d < best) best = d;
    }
    return best;
  };
  // move every point by its texture's height along its normal
  const out = new Float32Array(nv * 3), np = [0, 0, 0], p = [0, 0, 0];
  for (let v = 0; v < nv; v++) {
    const x = Q[v * 3], y = Q[v * 3 + 1], z = Q[v * 3 + 2]; out[v * 3] = x; out[v * 3 + 1] = y; out[v * 3 + 2] = z;
    const li = vl[v]; if (li < 0) continue; const L = layers[li];
    const w = smoothstep(0, fadeOf(L), segDist(x, y, z)); if (w <= 0) continue;
    const n0 = vn[v * 3], n1 = vn[v * 3 + 1], n2 = vn[v * 3 + 2], nl = Math.hypot(n0, n1, n2) || 1, nx = n0 / nl, ny = n1 / nl, nz = n2 / nl;
    if (Rt) { np[0] = Rt[0] * nx + Rt[1] * ny + Rt[2] * nz; np[1] = Rt[3] * nx + Rt[4] * ny + Rt[5] * nz; np[2] = Rt[6] * nx + Rt[7] * ny + Rt[8] * nz; } else { np[0] = nx; np[1] = ny; np[2] = nz; }
    p[0] = P[v * 3]; p[1] = P[v * 3 + 1]; p[2] = P[v * 3 + 2];
    const d = offsetOf(L, heightAt(L, p, np, Math.max(0.15, edgeOf[li] * 1.2))) * w;
    out[v * 3] = x + nx * d; out[v * 3 + 1] = y + ny * d; out[v * 3 + 2] = z + nz * d;
  }
  return { pos: out, idx: Uint32Array.from(T), slots: Sl ? Uint8Array.from(Sl) : null, info: { tris: nt, detail: +Math.max(...edgeOf.filter((_, i) => layers[i].type && layers[i].type !== 'none')).toFixed(3), coarse: k > 1 } };
}

// rough triangle count for texturing `area` mm² at detail d (for the panel, before building)
export const estimateTris = (area, d) => Math.round(area / (0.2 * d * d));
