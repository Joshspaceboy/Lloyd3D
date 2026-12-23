/* texture: 3D texture painting (Phase 4). Pure: no three.js, no model. Takes a part's cut surface as welded triangles
   (world points, the same points in the part's own frame, a slot per triangle) and its texture layers (p.tex), and
   returns the surface split finer where it is textured and moved straight out or in along the surface by each
   texture's height there. Only moving along the surface keeps the part one watertight piece with no undercuts.

   Layers, in order (a later layer wins where they overlap; strokes blend in by how much they cover). Points are in the part's own frame (model.localOf):
     { t: 'whole', type, ... }       Bucket: the whole part
     { t: 'face', at, type, ... }    Face: the face at `at` (stops at edges sharper than 30°); type 'none' smooths it
     { t: 'stroke', pts, r, soft, str, type, ... }   Brush: along its points, radius r, soft edge (share of r), strength
     { t: 'spray', pts, r, soft, str, density, seed, type, ... }   Spray: round patches scattered round its points
     { t: 'erase', pts, r, soft }    the eraser: blends back to the smooth surface along its points
     { t: 'comb', pts, r, soft }     the Comb: textures under it lie the way it was dragged
   Colours by height (optional on any texture that moves the surface): cols { s: [slot, …] (2–4, gaps first), at:
   [stop, …] (one fewer, 0–1 up the texture's height) }: the surface is cut along the lines of equal height at each stop
   and each piece prints in its band's slot.
   Flow (textures with flow: true): flow 'down' | 'up' | '+x' | '-x' | '+y' | '-y' (the part's own axes, printer names)
   or 'point' with fat (outward from that point); a Brush or Spray stroke lies along its own drag direction.
   Every layer: type (TEXTURES ids), size (mm, how big its features are), depth (mm), dir ('raise' | 'sink' | 'centre'),
   seed (Shuffle), detail (mm, the longest edge of the split surface), and the printable keeps (true unless false):
   edges (fade to nothing at sharp edges), holes (none inside holes), down (none on faces turned down past 45°).
   Type settings: indent { reg (regular rows), sq (square) }, honeycomb { wall (mm) }, concrete { rough, pits },
   skin { wrinkle, pores }, stone { gap (mm), dome, rough }, scales { shape round/pointed/diamond, overlap },
   feathers { len (length ÷ width), barbs (mm apart) }, wood { wavy, knots }, bark { rough }, brick { bh (brick
   height mm), mortar (mm), bond running/stack, rough, up z/x/y (printer names: the part's axis the courses lie level across) }, knurl { angle (°), kind diamond/straight }, picture { img (key
   in the image library), invert }; shares are 0–1. A picture layer's size is the tile's width; geom.js hands it the
   decoded grey picture as pic { w, h, g (0–1 per pixel, rows from the top) } and leaves it out until that is ready.

   Heights are worked out in 3D from where each point sits in the part (no wrapping, so no seams on any shape):
   indent, concrete, skin and stone from 3D noise and cells; honeycomb and regular indents from flat patterns laid on
   from the side each point faces most (blended where sides meet). */

export const TEXTURES = [
  { id: 'indent', name: 'Indent', dir: 'sink', size: 4, depth: 0.8, opts: { reg: false, sq: false }, note: 'Dimples like hammered metal, or a golf ball in rows' },
  { id: 'honeycomb', name: 'Honeycomb', dir: 'sink', size: 5, depth: 1, opts: { wall: 0.9 }, note: 'Hexagon cells with walls between' },
  { id: 'concrete', name: 'Concrete', dir: 'sink', size: 3, depth: 0.6, opts: { rough: 0.7, pits: 0.5 }, note: 'Rough grain with small pits' },
  { id: 'skin', name: 'Skin', dir: 'raise', size: 3.5, depth: 0.6, opts: { wrinkle: 0.7, pores: 0.4 }, note: 'Wrinkles and pores, lizard to elephant' },
  { id: 'stone', name: 'Stone', dir: 'sink', size: 7, depth: 1, opts: { gap: 1, dome: 0.6, rough: 0.4 }, note: 'Domed cobbles with sunk gaps' },
  // these lie along a flow (flow: true): an axis of the part, outward from a point, a Brush stroke's own direction, combed
  { id: 'scales', name: 'Scales', dir: 'raise', size: 4, depth: 0.8, flow: true, opts: { shape: 'round', overlap: 0.6 }, note: 'Overlapping scales, raised at the tail, pointing along the flow' },
  { id: 'feathers', name: 'Feathers', dir: 'raise', size: 5, depth: 0.8, flow: true, opts: { len: 2.5, barbs: 0.8 }, note: 'Layered feathers with a quill and barbs, lying along the flow' },
  { id: 'wood', name: 'Wood grain', dir: 'sink', size: 1.6, depth: 0.35, flow: true, axis: true, opts: { wavy: 0.5, knots: 0.3 }, note: 'Grain lines along the flow, rings on the end faces' },
  { id: 'bark', name: 'Bark', dir: 'raise', size: 5, depth: 1.5, flow: true, opts: { rough: 0.6 }, note: 'Rough plates and deep furrows running along the flow' },
  { id: 'brick', name: 'Brick', dir: 'sink', size: 12, depth: 0.8, opts: { bh: 5, mortar: 1, bond: 'running', rough: 0.3, up: 'z' }, note: 'Bricks in courses level with the part, sunk mortar lines' },
  /* fur prints three ways (method): tufts (clumped, grooved relief: nothing to do after printing); loops (Joshua's
     fluffy-penguin method: thousands of flat tabs two printed lines wide and a little under a layer tall, level, sticking
     straight out the way the surface faces, each printed as one loop of plastic out into the air and back); bridges
     (strands bridged out to a removable wall round the part: take the wall off, soften the strands with heat, brush).
     Loops and bridges are sized from the Printer setting kept on the layer (lw line width, lh layer height). */
  { id: 'fur', name: 'Fur', dir: 'raise', size: 3, depth: 1.5, flow: true, opts: { method: 'tufts', curl: 0.3, len: 3.5, gap: 1.1, up: 30, down: 50, wall: 6 }, note: 'Fur: tufts in the surface, or real strands printed as loops or bridges' },
  { id: 'knurl', name: 'Knurling', dir: 'sink', size: 1.6, depth: 0.5, flow: true, axis: true, opts: { angle: 30, kind: 'diamond' }, note: 'The criss-cross grip of handles and knobs, wound round the flow axis' },
  // your own picture: grey as height (white high, black low), tiled over the surface, laid on from the side each point faces
  { id: 'picture', name: 'Your picture', dir: 'raise', size: 20, depth: 0.8, opts: { img: null, invert: false }, note: 'A grey picture as relief: white high, black low, tiled over the part' }
];
/* starter presets: a texture with its settings (any keys of a layer's settings; the rest come from the texture) */
export const TEX_PRESETS = [
  { name: 'Dragon scales', type: 'scales', size: 6, depth: 1.2, dir: 'raise', shape: 'pointed', overlap: 0.7 },
  { name: 'Fish scales', type: 'scales', size: 3, depth: 0.5, dir: 'raise', shape: 'round', overlap: 0.5 },
  { name: 'Bird feathers', type: 'feathers', size: 6, depth: 0.8, dir: 'raise', len: 2.8, barbs: 0.8 },
  { name: 'Short fur', type: 'fur', size: 2.5, depth: 1, dir: 'raise', method: 'tufts', curl: 0.2 },
  { name: 'Elephant skin', type: 'skin', size: 6, depth: 1, dir: 'sink', wrinkle: 1, pores: 0.2 },
  { name: 'Golf ball', type: 'indent', size: 4, depth: 0.5, dir: 'sink', reg: true, sq: false },
  { name: 'Honeycomb grip', type: 'honeycomb', size: 4, depth: 0.6, dir: 'sink', wall: 0.8 },
  { name: 'Rough concrete', type: 'concrete', size: 3, depth: 0.8, dir: 'sink', rough: 1, pits: 0.8 },
  { name: 'Oak bark', type: 'bark', size: 6, depth: 2, dir: 'raise', rough: 0.8 },
  { name: 'Pine planks', type: 'wood', size: 2, depth: 0.4, dir: 'sink', wavy: 0.3, knots: 0.5 },
  { name: 'Cobblestones', type: 'stone', size: 9, depth: 1.5, dir: 'sink', gap: 1.4, dome: 0.8, rough: 0.5 },
  { name: 'Brick wall', type: 'brick', size: 16, depth: 1, dir: 'sink', bh: 6, mortar: 1.2, bond: 'running', rough: 0.4 },
  { name: 'Diamond knurl', type: 'knurl', size: 1.6, depth: 0.5, dir: 'sink', angle: 30, kind: 'diamond' }
];
/* flow: which way a texture lies, in the part's own frame. Axes are named as the user sees them (printer: Z up, Y back) */
export const FLOWS = [['down', 'Down'], ['up', 'Up'], ['+x', 'Along +X'], ['-x', 'Along −X'], ['+y', 'Along +Y (back)'], ['-y', 'Along −Y (front)'], ['point', 'Out from where you click']];
const AXES = { down: [0, -1, 0], up: [0, 1, 0], '+x': [1, 0, 0], '-x': [-1, 0, 0], '+y': [0, 0, -1], '-y': [0, 0, 1] }; // printer +Y is world −Z
export const axisOf = L => AXES[L.flow] || AXES.down;
// v laid flat on the surface (normal n), as a unit vector; a flow along the normal falls back to the part's X, then Z
function tangent(v, n, out) {
  for (const w of [v, [1, 0, 0], [0, 0, 1]]) {
    const d = w[0] * n[0] + w[1] * n[1] + w[2] * n[2], x = w[0] - d * n[0], y = w[1] - d * n[1], z = w[2] - d * n[2], L = Math.hypot(x, y, z);
    if (L > 0.15) { out[0] = x / L; out[1] = y / L; out[2] = z / L; return out; }
  }
  out[0] = 1; out[1] = 0; out[2] = 0; return out;
}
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
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z); let f1 = 81, f2 = 81, ax = 0, ay = 0, az = 0, bx = 0, by = 0, bz = 0;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
    const cx = xi + i, cy = yi + j, cz = zi + k;
    const px = cx + 0.5 + (hash3(cx, cy, cz, s) - 0.5) * jit, py = cy + 0.5 + (hash3(cx, cy, cz, s + 7) - 0.5) * jit, pz = cz + 0.5 + (hash3(cx, cy, cz, s + 13) - 0.5) * jit;
    const dx = px - x, dy = py - y, dz = pz - z, d = dx * dx + dy * dy + dz * dz; // squared until the end (sqrt is the slow part)
    if (d < f1) { f2 = f1; bx = ax; by = ay; bz = az; f1 = d; ax = px; ay = py; az = pz; } else if (d < f2) { f2 = d; bx = px; by = py; bz = pz; }
  }
  f1 = Math.sqrt(f1); f2 = Math.sqrt(f2);
  const ux = bx - ax, uy = by - ay, uz = bz - az, un = n ? ux * n[0] + uy * n[1] + uz * n[2] : 0, ut = Math.sqrt(Math.max(1e-6, ux * ux + uy * uy + uz * uz - un * un));
  W.f1 = f1; W.f2 = f2; W.edge = (f2 * f2 - f1 * f1) / (2 * ut); return W;
}
// the nearest two cell points measured in the flow's frame (f along the flow, s across it, n out of the surface; the
// along-flow distance divided by `stretch`, and diamond = |a| + |b|): the offsets (a, b) from each, and how far the
// border between them is (cell units)
const C = { a1: 0, b1: 0, a2: 0, b2: 0, d1: 0, d2: 0, edge: 0 };
function flowCells(x, y, z, s, jit, f, n, stretch = 1, diamond = false) {
  const sd = [n[1] * f[2] - n[2] * f[1], n[2] * f[0] - n[0] * f[2], n[0] * f[1] - n[1] * f[0]];
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z); let d1 = 1e9, d2 = 1e9;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
    const cx = xi + i, cy = yi + j, cz = zi + k;
    const qx = x - (cx + 0.5 + (hash3(cx, cy, cz, s) - 0.5) * jit), qy = y - (cy + 0.5 + (hash3(cx, cy, cz, s + 7) - 0.5) * jit), qz = z - (cz + 0.5 + (hash3(cx, cy, cz, s + 13) - 0.5) * jit);
    const a = qx * f[0] + qy * f[1] + qz * f[2], b = qx * sd[0] + qy * sd[1] + qz * sd[2], c = qx * n[0] + qy * n[1] + qz * n[2];
    const as = a / stretch, d = diamond ? Math.abs(as) + Math.abs(b) + Math.abs(c) * 0.5 : Math.sqrt(as * as + b * b + c * c * 0.25);
    if (d < d1) { d2 = d1; C.a2 = C.a1; C.b2 = C.b1; d1 = d; C.a1 = a; C.b1 = b; } else if (d < d2) { d2 = d; C.a2 = a; C.b2 = b; }
  }
  C.d1 = d1; C.d2 = d2; C.edge = (d2 - d1) / 2; return C;
}
/* cell centres scattered evenly over the part's own surface (Poisson-disc: no two closer than `spacing`), so scales and
   feathers come out the same size on any shape. Set up per layer by applyTexture (SEEDS), in the part's own frame. */
const SEEDS = new WeakMap();
// (each seed also keeps the triangle it lies in and where in it, in tri and bar)
function surfaceSeeds(P, T, nt, spacing, seed) {
  let s = ((seed | 0) * 2654435761 + 7) >>> 0; const rnd = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  const cand = [], ctri = [], cbar = [];
  for (let t = 0; t < nt; t++) {
    const a = T[t * 3] * 3, b = T[t * 3 + 1] * 3, c = T[t * 3 + 2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], wx = P[c] - P[a], wy = P[c + 1] - P[a + 1], wz = P[c + 2] - P[a + 2];
    const A = Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 2, want = A / (spacing * spacing) * 6;
    for (let k = 0, n = Math.floor(want) + (rnd() < want % 1 ? 1 : 0); k < n; k++) { let r1 = rnd(), r2 = rnd(); if (r1 + r2 > 1) { r1 = 1 - r1; r2 = 1 - r2; } cand.push(P[a] + ux * r1 + wx * r2, P[a + 1] + uy * r1 + wy * r2, P[a + 2] + uz * r1 + wz * r2); ctri.push(t); cbar.push(r1, r2); }
  }
  const n = cand.length / 3, order = Array.from({ length: n }, (_, i) => i); for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const grid = new Map(), pts = [], tri = [], bar = [], key = (i, j, k) => (i * 73856093) ^ (j * 19349663) ^ (k * 83492791), S2 = spacing * spacing;
  for (const o of order) {
    const x = cand[o * 3], y = cand[o * 3 + 1], z = cand[o * 3 + 2], i0 = Math.floor(x / spacing), j0 = Math.floor(y / spacing), k0 = Math.floor(z / spacing); let ok = true;
    for (let i = -1; i <= 1 && ok; i++) for (let j = -1; j <= 1 && ok; j++) for (let k = -1; k <= 1 && ok; k++) for (const q of grid.get(key(i0 + i, j0 + j, k0 + k)) || []) if ((pts[q] - x) ** 2 + (pts[q + 1] - y) ** 2 + (pts[q + 2] - z) ** 2 < S2) { ok = false; break; }
    if (!ok) continue; const g = key(i0, j0, k0), l = grid.get(g), at = pts.length; pts.push(x, y, z); tri.push(ctri[o]); bar.push(cbar[o * 2], cbar[o * 2 + 1]); if (l) l.push(at); else grid.set(g, [at]);
  }
  return { pts, grid, key, cell: spacing, tri, bar };
}
// like flowCells, but over a layer's surface seeds (mm in, cell units out: S = the texture's size)
function seedCells(sd, p, f, n, S, stretch = 1, diamond = false) {
  const sdv = [n[1] * f[2] - n[2] * f[1], n[2] * f[0] - n[0] * f[2], n[0] * f[1] - n[1] * f[0]], R = stretch > 1.5 ? 2 : 1;
  const i0 = Math.floor(p[0] / sd.cell), j0 = Math.floor(p[1] / sd.cell), k0 = Math.floor(p[2] / sd.cell); let d1 = 1e9, d2 = 1e9;
  for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) for (let k = -R; k <= R; k++) for (const q of sd.grid.get(sd.key(i0 + i, j0 + j, k0 + k)) || []) {
    const qx = (p[0] - sd.pts[q]) / S, qy = (p[1] - sd.pts[q + 1]) / S, qz = (p[2] - sd.pts[q + 2]) / S;
    const a = qx * f[0] + qy * f[1] + qz * f[2], b = qx * sdv[0] + qy * sdv[1] + qz * sdv[2], c = qx * n[0] + qy * n[1] + qz * n[2];
    const as = a / stretch, d = diamond ? Math.abs(as) + Math.abs(b) + Math.abs(c) * 0.5 : Math.sqrt(as * as + b * b + c * c * 0.25);
    if (d < d1) { d2 = d1; C.a2 = C.a1; C.b2 = C.b1; d1 = d; C.a1 = a; C.b1 = b; } else if (d < d2) { d2 = d; C.a2 = a; C.b2 = b; }
  }
  if (d2 > 1e8) { d2 = d1 + 1; C.a2 = C.a1; C.b2 = C.b1; }
  C.d1 = d1; C.d2 = d2; C.edge = (d2 - d1) / 2; return C;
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

// a texture's height (0 low – 1 high) at local point p with local unit normal n; L = layer, tr = soft step (mm), f = the
// flow there (unit, flat on the surface), for the textures that lie along one
const FL = [0, 0, 0];
export function heightAt(L, p, n, tr, f = tangent(AXES.down, n, FL)) {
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
    case 'scales': case 'feathers': { // overlapping: each rises from its head to its raised tail along the flow; neighbours blend over a soft lip
      const fe = L.type === 'feathers', stretch = fe ? Math.max(1, o.len ?? 2.5) : 1, dia = !fe && o.shape === 'diamond', sd = SEEDS.get(L);
      const c = sd ? seedCells(sd, p, f, n, S, stretch, dia) : flowCells(x, y, z, seed, fe ? 0.5 : 0.35, f, n, stretch, dia);
      const ov = o.overlap ?? 0.6, pointed = !fe && o.shape === 'pointed';
      const one = (a, b) => {
        const A = a / stretch, ramp = smoothstep(-0.6 + 0.35 * ov, 0.5, A), w = pointed ? 0.55 * (1 - 0.6 * smoothstep(-0.2, 0.6, A)) : 0.6;
        let h = 0.12 + 0.88 * ramp * (1 - 0.65 * Math.min(1, (b / w) ** 2));
        if (fe) { // a quill down the middle and barbs slanting off it
          const bm = b * S, am = a * S, sp = Math.max(0.3, o.barbs ?? 0.8);
          h += 0.18 * Math.exp(-((bm / Math.max(0.25, tr)) ** 2)) - 0.22 * (0.5 - 0.5 * Math.cos(2 * Math.PI * (Math.abs(bm) * 0.8 - am * 0.6) / sp)) * smoothstep(0.2, 0.8, Math.abs(bm));
        }
        return h;
      };
      const lip = Math.max(tr, (L.depth || 1) * 0.9) / S, h1 = one(c.a1, c.b1), h2 = one(c.a2, c.b2);
      return clamp01(h2 + (h1 - h2) * (0.5 + 0.5 * smoothstep(0, lip, c.edge)));
    }
    case 'fur': { // tufts: clumps scattered over the surface, each raised toward its tip along the flow, combed into strands that can curl
      if (o.method && o.method !== 'tufts') return 0; // loops and bridges are strands, built apart (furStrands)
      const sd = SEEDS.get(L), c = sd ? seedCells(sd, p, f, n, S, 2.2) : flowCells(x, y, z, seed, 0.5, f, n, 2.2);
      const sp = Math.max(0.5, 2 * (L.lw || 0.4)), one = (a, b) => {
        const A = a / 2.2, am = a * S, bm = b * S + (o.curl ?? 0.3) * 0.8 * Math.sin(am * 1.3);
        const tuft = smoothstep(-0.7, 0.45, A) * (1 - 0.7 * Math.min(1, (b / 0.6) ** 2));
        return tuft * (1 - 0.35 * (0.5 - 0.5 * Math.cos(2 * Math.PI * bm / sp)));
      };
      const lip = Math.max(tr, (L.depth || 1) * 0.9) / S, h1 = one(c.a1, c.b1), h2 = one(c.a2, c.b2);
      return clamp01(0.08 + 0.92 * (h2 + (h1 - h2) * (0.5 + 0.5 * smoothstep(0, lip, c.edge))));
    }
    case 'wood': { // rings round the flow axis through the part's middle, warped, with knots
      const A = axisOf(L), z0 = p[0] * A[0] + p[1] * A[1] + p[2] * A[2], rx = p[0] - z0 * A[0], ry = p[1] - z0 * A[1], rz = p[2] - z0 * A[2];
      let r = Math.hypot(rx, ry, rz) / S;
      r += (o.wavy ?? 0.5) * 1.6 * (fbm(x * 0.25, y * 0.25, z * 0.25, seed, 3) - 0.5);
      const k = worley(x * 0.12, y * 0.12, z * 0.12, seed + 3, 1); r += (o.knots ?? 0.3) * 3 * Math.exp(-((k.f1 / 0.22) ** 2));
      const ring = r - Math.floor(r), line = Math.min(ring, 1 - ring), soft = Math.max(0.12, tr / S);
      return clamp01(smoothstep(0, soft, line) * (0.9 + 0.1 * fbm(x * 3, y * 3, z * 3, seed + 5, 2)));
    }
    case 'bark': { // noise stretched along the flow into long plates, with deep furrows between
      const t = (x * f[0] + y * f[1] + z * f[2]) * 0.86, qx = x - f[0] * t, qy = y - f[1] * t, qz = z - f[2] * t;
      const nz = fbm(qx, qy, qz, seed, 4), fur = 1 - smoothstep(0.0, 0.16, Math.abs(nz - 0.5));
      return clamp01((1 - fur) * (0.78 + 0.22 * fbm(qx * 2.2, qy * 2.2, qz * 2.2, seed + 4, 3)) - (o.rough ?? 0.6) * 0.18 * fbm(x * 4, y * 4, z * 4, seed + 8, 3));
    }
    case 'brick': { // courses level across the part's own up (or its X or Y: o.up), laid on from the side each point faces; the top as paving
      if (o.up === 'x' || o.up === 'y') { const k = o.up === 'x' ? 0 : 2; p = p.slice(); n = n.slice(); [p[1], p[k]] = [p[k], p[1]]; [n[1], n[k]] = [n[k], n[1]]; } // printer Y is world z
      const H = Math.max(0.5, o.bh ?? 5), m = Math.max(0.1, o.mortar ?? 1), bev = Math.max(tr, 0.3), run = (o.bond ?? 'running') !== 'stack';
      const bk = (u, v) => { const row = Math.floor(v / H), du = (((u + (run && row % 2 ? S / 2 : 0)) % S) + S) % S, dv = v - row * H; return smoothstep(m / 2, m / 2 + bev, Math.min(du, S - du, dv, H - dv)); };
      const w = sides(n); let h = 0;
      if (w[0] > 0.01) h += w[0] * bk(p[2], p[1]); if (w[2] > 0.01) h += w[2] * bk(p[0], p[1]); if (w[1] > 0.01) h += w[1] * bk(p[0], p[2]);
      return clamp01(h * (1 - (o.rough ?? 0.3) * 0.25 * fbm(x * 1.5, y * 1.5, z * 1.5, seed, 3)));
    }
    case 'knurl': { // grooves wound round the flow axis: straight ridges along it, or two helices crossing into diamonds
      const A = axisOf(L), z0 = p[0] * A[0] + p[1] * A[1] + p[2] * A[2], rx = p[0] - z0 * A[0], ry = p[1] - z0 * A[1], rz = p[2] - z0 * A[2], r = Math.hypot(rx, ry, rz);
      const B1 = tangent([1, 0, 0], A, [0, 0, 0]), B2 = [A[1] * B1[2] - A[2] * B1[1], A[2] * B1[0] - A[0] * B1[2], A[0] * B1[1] - A[1] * B1[0]];
      const th = Math.atan2(rx * B2[0] + ry * B2[1] + rz * B2[2], rx * B1[0] + ry * B1[1] + rz * B1[2]), N = Math.max(3, Math.round(2 * Math.PI * r / S));
      const s = th / (2 * Math.PI) * N, t = z0 / S, tri = u => 1 - Math.abs(2 * (u - Math.floor(u)) - 1);
      if (o.kind === 'straight') return tri(s);
      const k = Math.tan((o.angle ?? 30) * Math.PI / 180); return Math.min(tri(s + t * k), tri(s - t * k));
    }
    case 'picture': { // tiled; on each side the picture reads the right way round seen from outside (printer +Y up on top)
      const G = L.pic; if (!G || !G.w) return 0;
      const Hm = S * G.h / G.w, inv = !!o.invert;
      const at = (u, v) => { // bilinear, repeating; v up, the picture's top row at the top of each tile
        let fx = (u / S - Math.floor(u / S)) * G.w - 0.5, fy = (1 - (v / Hm - Math.floor(v / Hm))) * G.h - 0.5;
        const x0 = Math.floor(fx), y0 = Math.floor(fy), ax = fx - x0, ay = fy - y0, w = G.w, h = G.h, px = i => ((i % w) + w) % w, py = i => ((i % h) + h) % h;
        const g = (i, j) => G.g[py(j) * w + px(i)], a = g(x0, y0) + (g(x0 + 1, y0) - g(x0, y0)) * ax, b = g(x0, y0 + 1) + (g(x0 + 1, y0 + 1) - g(x0, y0 + 1)) * ax, v0 = a + (b - a) * ay;
        return inv ? 1 - v0 : v0;
      };
      const w = sides(n); let h = 0;
      if (w[0] > 0.01) h += w[0] * at(n[0] > 0 ? -p[2] : p[2], p[1]);
      if (w[2] > 0.01) h += w[2] * at(n[2] > 0 ? p[0] : -p[0], p[1]);
      if (w[1] > 0.01) h += w[1] * at(p[0], n[1] > 0 ? -p[2] : p[2]);
      return h;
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

/* stroke layers (Brush, Spray, eraser) as pieces: segments along a stroke, or round patches for Spray (scattered
   from its points by its seed), each with a radius (mm, own frame) */
function strokePieces(L, li) {
  const out = [], pts = L.pts || [];
  if (L.t === 'spray') {
    let s = ((L.seed | 0) * 2654435761 + 1) >>> 0;
    const rnd = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
    const n = 1 + Math.round((L.density ?? 0.35) * 4), pr = L.r * 0.35;
    for (const p of pts) for (let k = 0; k < n; k++) {
      let x, y, z; do { x = rnd() * 2 - 1; y = rnd() * 2 - 1; z = rnd() * 2 - 1; } while (x * x + y * y + z * z > 1);
      const c = [p[0] + x * L.r * 0.75, p[1] + y * L.r * 0.75, p[2] + z * L.r * 0.75]; out.push({ a: c, b: c, r: pr, li, dir: null });
    }
  } else for (let i = 0; i < pts.length; i++) { // dir: the way the stroke was dragged there (its flow, and a comb's)
    const a = pts[Math.max(0, Math.min(i, pts.length - 2))], b = pts[Math.min(i + 1, pts.length - 1)], d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d);
    out.push({ a: pts[i], b: pts[Math.min(i + 1, pts.length - 1)], r: L.r, li, dir: l > 1e-9 ? d.map(v => v / l) : null });
  }
  return out;
}
function segDist3(x, y, z, a, b) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], L2 = ux * ux + uy * uy + uz * uz;
  const t = L2 > 1e-12 ? Math.max(0, Math.min(1, ((x - a[0]) * ux + (y - a[1]) * uy + (z - a[2]) * uz) / L2)) : 0;
  return Math.hypot(x - a[0] - ux * t, y - a[1] - uy * t, z - a[2] - uz * t);
}
const REGION = t => t === 'whole' || t === 'face', STROKE = t => t === 'stroke' || t === 'spray' || t === 'erase' || t === 'comb' || t === 'smooth'; // comb: sets which way textures lie under it
// Smooth strokes (the Smooth tool): the surface under them is split finer and relaxed (Taubin smoothing), rounding
// rough and sharp edges, more with Strength; they leave the bed face alone
const smooths = L => L.t === 'smooth' && L.r > 0;
// a layer that moves the surface (not the eraser, not a smoothed face, not fur printed as strands)
export const strands = L => L.type === 'fur' && L.t !== 'erase' && L.t !== 'comb' && (L.method === 'loops' || L.method === 'bridges');
const textures = L => L.t !== 'erase' && L.type && L.type !== 'none' && L.depth > 0 && !strands(L);

/* the whole job. input: { pos (Float32Array, welded world points), loc (the same points in the part's own frame), idx
   (Uint32Array), slots (per triangle, or null), layers, light (Light preview), Rt (the part's turn, world -> own frame,
   9 numbers, or null), inHole (world x, y, z -> true inside a hole, or null) or hole (a flag per triangle, 1 = part of
   a hole's wall, worked out by the caller: how the background worker gets it) }.
   output: { pos (Float32Array), idx (Uint32Array), slots, info: { tris, detail, coarse (the detail was raised to stay
   under MAX_TRIS) } } or null when nothing is textured.

   Where texture goes: Bucket and Face layers are regions of whole triangles (a bit each in Mask); Brush, Spray and
   eraser strokes reach round their pieces with a soft edge. Each point of the surface takes the layers in order:
   a region it is fully inside sets the height outright (a smoothed face sets it to nothing), and a stroke blends its
   own height in by how much it covers the point (Strength × the soft edge), the eraser blending back to nothing.
   The result fades out over a feature's width at sharp edges, where regions end and next to holes and downward faces
   that are kept smooth. */
export function applyTexture({ pos, loc, idx, slots, layers, light, Rt, inHole, hole, own = 0 }) {
  const Q = Array.from(pos), P = Array.from(loc), T = Array.from(idx), nt0 = T.length / 3, NL = layers.length, fn = [0, 0, 0];
  if (!layers.some(textures) && !layers.some(strands) && !layers.some(smooths)) return null;
  const nrm = new Float32Array(nt0 * 3), area = new Float64Array(nt0);
  for (let t = 0; t < nt0; t++) { faceNormal(Q, T, t, fn); const L = Math.hypot(fn[0], fn[1], fn[2]) || 1; area[t] = L / 2; nrm[t * 3] = fn[0] / L; nrm[t * 3 + 1] = fn[1] / L; nrm[t * 3 + 2] = fn[2] / L; }
  const adj = new Map(); for (let t = 0; t < nt0; t++) for (let j = 0; j < 3; j++) { const k = ek(T[t * 3 + j], T[t * 3 + (j + 1) % 3]); const l = adj.get(k); if (l) l.push(t); else adj.set(k, [t]); }
  // printable keeps, per triangle: turned down past 45° (the bottom on the bed stays flat), part of a hole's wall
  const Down = Array.from({ length: nt0 }, (_, t) => nrm[t * 3 + 1] < -0.7072 ? 1 : 0), Hole = new Array(nt0).fill(0);
  if (inHole && layers.some(L => L.holes !== false)) for (let t = 0; t < nt0; t++) {
    let cx = 0, cy = 0, cz = 0; for (let j = 0; j < 3; j++) { const v = T[t * 3 + j] * 3; cx += Q[v]; cy += Q[v + 1]; cz += Q[v + 2]; }
    if (inHole(cx / 3 + nrm[t * 3] * 0.05, cy / 3 + nrm[t * 3 + 1] * 0.05, cz / 3 + nrm[t * 3 + 2] * 0.05)) Hole[t] = 1;
  }
  if (hole && layers.some(L => L.holes !== false)) for (let t = 0; t < nt0; t++) Hole[t] = hole[t] ? 1 : 0;
  const kept = (L, t) => (L.down !== false && Down[t]) || (L.holes !== false && Hole[t]); // this layer leaves triangle t smooth
  // regions: a bit per Bucket / Face layer (the first 30)
  const bit = layers.map((L, li) => REGION(L.t) && li < 30 ? 1 << li : 0), Mask = new Array(nt0).fill(0);
  layers.forEach((L, li) => {
    if (!bit[li]) return;
    if (L.t === 'whole') { for (let t = 0; t < nt0; t++) if (!kept(L, t)) Mask[t] |= bit[li]; return; }
    if (!L.at) return;
    let best = -1, bd = Infinity; // the triangle nearest `at` (own frame)
    for (let t = 0; t < nt0; t++) { let cx = 0, cy = 0, cz = 0; for (let j = 0; j < 3; j++) { const v = T[t * 3 + j] * 3; cx += P[v]; cy += P[v + 1]; cz += P[v + 2]; } const d = Math.hypot(cx / 3 - L.at[0], cy / 3 - L.at[1], cz / 3 - L.at[2]); if (d < bd) { bd = d; best = t; } }
    if (best < 0) return;
    const seen = new Uint8Array(nt0), stack = [best]; seen[best] = 1;
    while (stack.length) {
      const t = stack.pop(); if (!kept(L, t)) Mask[t] |= bit[li];
      for (let j = 0; j < 3; j++) for (const o of adj.get(ek(T[t * 3 + j], T[t * 3 + (j + 1) % 3]))) if (!seen[o] && nrm[o * 3] * nrm[t * 3] + nrm[o * 3 + 1] * nrm[t * 3 + 1] + nrm[o * 3 + 2] * nrm[t * 3 + 2] > CREASE) { seen[o] = 1; stack.push(o); }
    }
  });
  // scales and feathers: cell centres scattered evenly over the surface (once per layer)
  layers.forEach(L => { if (L.type === 'scales' || L.type === 'feathers' || (L.type === 'fur' && !strands(L))) SEEDS.set(L, surfaceSeeds(P, T, nt0, Math.max(0.3, (L.size || 4)) * 0.92, (L.seed | 0) + 1)); });
  // strokes: their pieces in a grid (own frame) for quick lookups
  const pieces = []; layers.forEach((L, li) => { if (STROKE(L.t) && L.r > 0) pieces.push(...strokePieces(L, li)); });
  const cell = Math.max(0.5, ...pieces.map(q => q.r)), grid = new Map(), gk = (i, j, k) => (i * 73856093) ^ (j * 19349663) ^ (k * 83492791);
  pieces.forEach((q, n) => {
    const lo = [0, 1, 2].map(i => Math.floor((Math.min(q.a[i], q.b[i]) - q.r) / cell)), hi = [0, 1, 2].map(i => Math.floor((Math.max(q.a[i], q.b[i]) + q.r) / cell));
    for (let i = lo[0]; i <= hi[0]; i++) for (let j = lo[1]; j <= hi[1]; j++) for (let k = lo[2]; k <= hi[2]; k++) { const g = gk(i, j, k), l = grid.get(g); if (l) l.push(n); else grid.set(g, [n]); }
  });
  const dmin = new Float64Array(NL), dpc = new Int32Array(NL);
  // the nearest distance to each stroke layer's pieces (into dmin; Infinity = out of reach; dpc = that piece) from own-frame x, y, z
  const strokeDists = (x, y, z, all) => {
    dmin.fill(Infinity); if (!pieces.length) return;
    const list = all ? pieces.map((_, n) => n) : grid.get(gk(Math.floor(x / cell), Math.floor(y / cell), Math.floor(z / cell))) || [];
    for (const n of list) { const q = pieces[n], d = segDist3(x, y, z, q.a, q.b); if (d < dmin[q.li]) { dmin[q.li] = d; dpc[q.li] = n; } }
  };
  // how much a stroke layer covers a point dmin away: Strength inside, easing to nothing over its soft edge (tr at least)
  const cover = (L, d, tr) => { if (!(d < L.r)) return 0; const inner = Math.max(0, Math.min(L.r * (1 - (L.soft ?? 0.5)), L.r - tr)); return (L.str ?? 1) * (1 - smoothstep(inner, L.r, d)); };

  /* fur strands (loops and bridges): flat tabs placed from seeds scattered evenly over the surface where a fur layer
     covers it (and no later layer covers it again), level with the bed and lined up with the printer's layers, each
     buried `bury` mm and pointing straight out the way its triangle faces, on slopes from `down`° below level to `up`°
     above. Bridges run each strand out to a wall round the part (the roots' outline pushed out by `wall` mm). World mm. */
  const extra = layers.some(strands) ? { tabs: [], walls: [] } : null;
  if (extra) layers.forEach((L, li) => {
    if (!strands(L)) return;
    const lw = L.lw || 0.4, lh = L.lh || 0.2, wid = 2 * lw, th = Math.max(0.04, lh - 0.02), bury = 1, sd = surfaceSeeds(Q, T, nt0, Math.max(0.4, L.gap ?? 1.1), (L.seed | 0) + 11);
    let s = ((L.seed | 0) * 747796405 + 3) >>> 0; const rnd = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
    const roots = [], up = Math.sin((L.up ?? 30) * Math.PI / 180), dn = -Math.sin((L.down ?? 50) * Math.PI / 180), pl = [0, 0, 0];
    for (let i = 0; i < sd.tri.length; i++) {
      const t = sd.tri[i], r1 = sd.bar[i * 2], r2 = sd.bar[i * 2 + 1], a = T[t * 3] * 3, b = T[t * 3 + 1] * 3, c = T[t * 3 + 2] * 3;
      for (let k = 0; k < 3; k++) pl[k] = P[a + k] + (P[b + k] - P[a + k]) * r1 + (P[c + k] - P[a + k]) * r2;
      if (pieces.length) strokeDists(pl[0], pl[1], pl[2], false);
      const on = j => bit[j] ? (Mask[t] & bit[j]) !== 0 : STROKE(layers[j].t) && layers[j].t !== 'comb' && layers[j].t !== 'smooth' && cover(layers[j], dmin[j], 0.2) > 0.5;
      if (!on(li) || (L.holes !== false && Hole[t])) continue;
      let later = false; for (let j = li + 1; j < NL && !later; j++) later = on(j);
      if (later) continue;
      const nx = nrm[t * 3], ny = nrm[t * 3 + 1], nz = nrm[t * 3 + 2], hl = Math.hypot(nx, nz);
      if (ny > up || ny < dn || hl < 0.17) continue;
      const y = L.snap === false ? sd.pts[i * 3 + 1] : (Math.floor(sd.pts[i * 3 + 1] / lh) + 0.5) * lh;
      if (y - th / 2 < 0) continue; // nothing under the bed
      roots.push([sd.pts[i * 3], y, sd.pts[i * 3 + 2], nx / hl, nz / hl]);
    }
    let wallAt = null;
    if (L.method === 'bridges' && roots.length >= 3) { // the wall: the roots' outline (seen from above) pushed out
      const hull = convexHull(roots.map(r => [r[0], r[2]])), D = Math.max(1, L.wall ?? 6), wt = wid;
      wallAt = { hull, D, wt, out: offsetConvex(hull, D + wt / 2) };
      extra.walls.push({ hull, off: D, t: wt, y1: Math.max(...roots.map(r => r[1])) + th / 2 });
    }
    for (const [x, y, z, dx, dz] of roots) {
      const len = wallAt ? rayOut(wallAt.out, x, z, dx, dz) : (L.len ?? 3.5) * (0.75 + 0.5 * rnd());
      if (!(len > 0.2)) continue;
      const sx = -dz, sz = dx; // across the strand, level
      for (const al of [-bury, len]) for (const sy of [-th / 2, th / 2]) for (const sw of [-wid / 2, wid / 2]) extra.tabs.push(x + dx * al + sx * sw, y + sy, z + dz * al + sz * sw);
    }
  });
  if (!layers.some(textures) && !layers.some(smooths)) return { pos: Float32Array.from(Q), idx: Uint32Array.from(T), slots, info: { tris: nt0, detail: 0, coarse: false, strands: extra.tabs.length / 24 }, extra };

  // how fine each triangle must be split: the finest layer on it (its top region, the strokes reaching it)
  const want = layers.map(L => detailOf(L, light));
  let k = 1;
  const wantOf = (Ms, Dn, Hl, t, edges) => {
    let w = Infinity;
    for (let li = NL - 1; li >= 0; li--) if (bit[li] & Ms) { if (textures(layers[li])) w = edges[li]; break; }
    if (pieces.length) {
      let cx = 0, cy = 0, cz = 0, R = 0; for (let j = 0; j < 3; j++) { const v = T[t * 3 + j] * 3; cx += P[v]; cy += P[v + 1]; cz += P[v + 2]; } cx /= 3; cy /= 3; cz /= 3;
      for (let j = 0; j < 3; j++) { const v = T[t * 3 + j] * 3; R = Math.max(R, Math.hypot(P[v] - cx, P[v + 1] - cy, P[v + 2] - cz)); }
      strokeDists(cx, cy, cz, R > cell * 0.9);
      for (let li = 0; li < NL; li++) { const L = layers[li]; if (STROKE(L.t) && (textures(L) || smooths(L)) && dmin[li] < L.r + R && !((L.down !== false && Dn) || (L.holes !== false && Hl))) w = Math.min(w, edges[li]); }
    }
    return w;
  };
  // the split surface would pass MAX_TRIS: raise the detail for all
  let est = 0; for (let t = 0; t < nt0; t++) { const w = wantOf(Mask[t], Down[t], Hole[t], t, want); est += isFinite(w) ? area[t] / (0.2 * w * w) : 1; }
  if (est > MAX_TRIS) k = Math.sqrt(est / MAX_TRIS);
  const edgeOf = want.map(w => w * k);

  /* split: every textured triangle is cut in half across its longest edge until no edge is longer than its detail.
     Both triangles sharing an edge are cut there, so the surface stays closed, and a triangle is only ever cut across
     its own longest edge (when the neighbour's longest edge is another, longer one, the neighbour is cut first: Rivara's
     longest-edge bisection), so triangles keep good shapes and the splitting always ends. Ties between equal edges
     are broken the same way everywhere, by their key. */
  /* the triangles on each edge, in a hash table of typed arrays (no objects, so splitting doesn't stop for the garbage
     collector): an edge (its two points, lower first) holds up to two triangles (EL, EH; -1 = none), as a closed
     surface has; an edge with more (where shells touch) keeps a list in X instead. Edges stay in the table once made. */
  const Sl = slots ? Array.from(slots) : null, X = new Map(), Want = [];
  let cap = 1 << Math.max(16, Math.ceil(Math.log2(nt0 * 4 + 16))), EA = new Int32Array(cap).fill(-1), EB = new Int32Array(cap), EL = new Int32Array(cap), EH = new Int32Array(cap), nE = 0;
  const slotOf = (a, b, make) => { // the table slot of edge a–b (a < b), made if asked, or -1
    let i = (Math.imul(a, 0x9E3779B1) ^ Math.imul(b, 0x85EBCA77)) & (cap - 1);
    while (EA[i] !== -1) { if (EA[i] === a && EB[i] === b) return i; i = (i + 1) & (cap - 1); }
    if (!make) return -1;
    EA[i] = a; EB[i] = b; EL[i] = -1; EH[i] = -1; nE++; return i;
  };
  const grow = () => { // twice as big when half full
    const oA = EA, oB = EB, oL = EL, oH = EH; cap *= 2; EA = new Int32Array(cap).fill(-1); EB = new Int32Array(cap); EL = new Int32Array(cap); EH = new Int32Array(cap);
    for (let j = 0; j < oA.length; j++) if (oA[j] !== -1) { const i = slotOf(oA[j], oB[j], true); EL[i] = oL[j]; EH[i] = oH[j]; }
  };
  const addE = (a0, b0, t) => {
    const a = a0 < b0 ? a0 : b0, b = a0 < b0 ? b0 : a0, x = X.size ? X.get(ek(a, b)) : null; if (x) { x.push(t); return; }
    if (nE * 2 > cap) grow();
    const i = slotOf(a, b, true);
    if (EL[i] < 0) EL[i] = t; else if (EH[i] < 0) EH[i] = t; else { X.set(ek(a, b), [EL[i], EH[i], t]); EL[i] = EH[i] = -1; }
  };
  const delE = (a0, b0, t) => {
    const a = a0 < b0 ? a0 : b0, b = a0 < b0 ? b0 : a0, k = ek(a, b), x = X.size ? X.get(k) : null;
    if (x) { const j = x.indexOf(t); if (j >= 0) x.splice(j, 1); if (x.length <= 2) { X.delete(k); const i = slotOf(a, b, true); EL[i] = x.length ? x[0] : -1; EH[i] = x.length > 1 ? x[1] : -1; } return; }
    const i = slotOf(a, b, false); if (i < 0) return;
    if (EL[i] === t) { EL[i] = EH[i]; EH[i] = -1; } else if (EH[i] === t) EH[i] = -1;
  };
  const onEdge = (a0, b0) => {
    const a = a0 < b0 ? a0 : b0, b = a0 < b0 ? b0 : a0, x = X.size ? X.get(ek(a, b)) : null; if (x) return x.slice();
    const i = slotOf(a, b, false); return i < 0 || EL[i] < 0 ? [] : EH[i] < 0 ? [EL[i]] : [EL[i], EH[i]];
  };
  for (let t = 0; t < nt0; t++) { for (let j = 0; j < 3; j++) addE(T[t * 3 + j], T[t * 3 + (j + 1) % 3], t); Want[t] = wantOf(Mask[t], Down[t], Hole[t], t, edgeOf); }
  const len2 = (a, b) => (Q[a * 3] - Q[b * 3]) ** 2 + (Q[a * 3 + 1] - Q[b * 3 + 1]) ** 2 + (Q[a * 3 + 2] - Q[b * 3 + 2]) ** 2;
  const LE = { a: 0, b: 0, d: 0, k: 0 };
  const longest = t => { // t's longest edge into LE
    LE.d = -1;
    for (let j = 0; j < 3; j++) { const a = T[t * 3 + j], b = T[t * 3 + (j + 1) % 3], d = len2(a, b), key = ek(a, b); if (d > LE.d * (1 + 1e-9) || (d >= LE.d * (1 - 1e-9) && key > LE.k)) { LE.a = a; LE.b = b; LE.d = d; LE.k = key; } }
    return LE;
  };
  const work = []; for (let t = 0; t < nt0; t++) if (isFinite(Want[t])) work.push(t);
  const putTri = (t, a, b, c, from) => { // triangle t (new when t is the count) takes over `from`'s region, keeps and slot
    const ms = Mask[from], dn = Down[from], hl = Hole[from], sl = Sl ? Sl[from] : 0;
    if (t === T.length / 3) T.push(a, b, c); else { T[t * 3] = a; T[t * 3 + 1] = b; T[t * 3 + 2] = c; }
    Mask[t] = ms; Down[t] = dn; Hole[t] = hl; if (Sl) Sl[t] = sl;
    addE(a, b, t); addE(b, c, t); addE(c, a, t);
    Want[t] = wantOf(ms, dn, hl, t, edgeOf);
  };
  const bisect = (e0, e1) => { // cut edge e0–e1 at its middle, in every triangle that has it
    const m = Q.length / 3; for (let i = 0; i < 3; i++) { Q.push((Q[e0 * 3 + i] + Q[e1 * 3 + i]) / 2); P.push((P[e0 * 3 + i] + P[e1 * 3 + i]) / 2); }
    for (const s of onEdge(e0, e1)) {
      const A = T[s * 3], B = T[s * 3 + 1], C = T[s * 3 + 2];
      delE(A, B, s); delE(B, C, s); delE(C, A, s);
      // turn the triangle so the cut edge is its first: (x, y) cut, z opposite; the halves keep its winding
      const [x, y, z] = (A === e0 || A === e1) && (B === e0 || B === e1) ? [A, B, C] : (B === e0 || B === e1) && (C === e0 || C === e1) ? [B, C, A] : [C, A, B];
      const s2 = T.length / 3; putTri(s2, m, y, z, s); putTri(s, x, m, z, s);
      if (isFinite(Want[s2])) work.push(s2);
    }
  };
  const refine = t => { // cut t across its longest edge, cutting neighbours first where they need it
    const stack = [t];
    while (stack.length && T.length / 3 < MAX_TRIS * 1.5) {
      const u = stack[stack.length - 1], { a, b, k: key } = longest(u), l = onEdge(a, b), s = l.length > 1 ? (l[0] === u ? l[1] : l[0]) : -1;
      if (s < 0 || longest(s).k === key) { bisect(a, b); stack.pop(); } else stack.push(s);
    }
  };
  while (work.length && T.length / 3 < MAX_TRIS * 1.5) {
    const t = work.pop();
    while (isFinite(Want[t]) && longest(t).d > Want[t] ** 2 && T.length / 3 < MAX_TRIS * 1.5) refine(t);
  }
  const nv = Q.length / 3, nt = T.length / 3;
  // per point: its smooth normal (world); the regions it is fully inside; whether it touches a kept-smooth triangle;
  // whether anything textures round it
  const vn = new Float32Array(nv * 3), vmask = new Int32Array(nv).fill(-1), vDown = new Uint8Array(nv), vHole = new Uint8Array(nv), vOn = new Uint8Array(nv);
  for (let t = 0; t < nt; t++) {
    faceNormal(Q, T, t, fn); const on = isFinite(Want[t]) ? 1 : 0;
    for (let j = 0; j < 3; j++) { const v = T[t * 3 + j]; vn[v * 3] += fn[0]; vn[v * 3 + 1] += fn[1]; vn[v * 3 + 2] += fn[2]; vmask[v] &= Mask[t]; vDown[v] |= Down[t]; vHole[v] |= Hole[t]; vOn[v] |= on; }
  }
  // fade lines: sharp edges (unless every layer lets them be), where regions end, and next to kept-smooth triangles
  const sharpKeep = layers.some(L => textures(L) && L.edges !== false), segs = [], tn = new Float32Array(nt * 3);
  for (let t = 0; t < nt; t++) { faceNormal(Q, T, t, fn); const L = Math.hypot(fn[0], fn[1], fn[2]) || 1; tn[t * 3] = fn[0] / L; tn[t * 3 + 1] = fn[1] / L; tn[t * 3 + 2] = fn[2] / L; }
  for (let i = 0; i < cap; i++) {
    if (EA[i] === -1 || EH[i] < 0) continue; const s = EL[i], u = EH[i]; // (edges with more than two triangles have no single fold to fade)
    if (!isFinite(Want[s]) && !isFinite(Want[u])) continue;
    const sharp = sharpKeep && tn[s * 3] * tn[u * 3] + tn[s * 3 + 1] * tn[u * 3 + 1] + tn[s * 3 + 2] * tn[u * 3 + 2] < CREASE;
    if (sharp || Mask[s] !== Mask[u] || Down[s] !== Down[u] || Hole[s] !== Hole[u]) segs.push(EA[i], EB[i]);
  }
  const F = layers.some(textures) ? Math.max(...layers.filter(textures).map(fadeOf)) : 1, fcell = F, fgrid = new Map();
  for (let s = 0; s < segs.length; s += 2) {
    const a = segs[s] * 3, b = segs[s + 1] * 3;
    const lo = [0, 1, 2].map(i => Math.floor((Math.min(Q[a + i], Q[b + i]) - F) / fcell)), hi = [0, 1, 2].map(i => Math.floor((Math.max(Q[a + i], Q[b + i]) + F) / fcell));
    for (let i = lo[0]; i <= hi[0]; i++) for (let j = lo[1]; j <= hi[1]; j++) for (let k2 = lo[2]; k2 <= hi[2]; k2++) { const g = gk(i, j, k2), l = fgrid.get(g); if (l) l.push(s); else fgrid.set(g, [s]); }
  }
  const fadeDist = (x, y, z) => {
    const l = fgrid.get(gk(Math.floor(x / fcell), Math.floor(y / fcell), Math.floor(z / fcell))); if (!l) return Infinity; let best = Infinity;
    for (const s of l) { const d = segDist3(x, y, z, [Q[segs[s] * 3], Q[segs[s] * 3 + 1], Q[segs[s] * 3 + 2]], [Q[segs[s + 1] * 3], Q[segs[s + 1] * 3 + 1], Q[segs[s + 1] * 3 + 2]]); if (d < best) best = d; }
    return best;
  };
  // move every point by the layers' combined height along its normal
  const out = new Float32Array(nv * 3), np = [0, 0, 0], p = [0, 0, 0], trOf = edgeOf.map(e => Math.max(0.15, e * 1.2));
  const hasComb = layers.some(L => L.t === 'comb'), comb = [0, 0, 0], fv = [0, 0, 0], ff = [0, 0, 0];
  // colours by height: per point, the coloured layer it belongs to (-1 none) and how far up that texture it sits (0–1)
  const coloured = layers.some(L => textures(L) && L.cols && L.cols.s && L.cols.s.length > 1), vcl = coloured ? new Int32Array(nv).fill(-1) : null, vh = coloured ? new Float32Array(nv).fill(NaN) : null;
  // the flow of layer li at the point: a stroke's own drag direction, outward from a layer's point, or its axis; bent
  // toward the combed direction by how much the combs cover the point (cc), then laid flat on the surface
  let cc = 0;
  const flowAt = (L, li) => {
    const pc = STROKE(L.t) && dmin[li] < Infinity ? pieces[dpc[li]] : null;
    if (pc && pc.dir) { fv[0] = pc.dir[0]; fv[1] = pc.dir[1]; fv[2] = pc.dir[2]; }
    else if (L.flow === 'point' && L.fat) { fv[0] = p[0] - L.fat[0]; fv[1] = p[1] - L.fat[1]; fv[2] = p[2] - L.fat[2]; const l = Math.hypot(fv[0], fv[1], fv[2]) || 1; fv[0] /= l; fv[1] /= l; fv[2] /= l; }
    else { const A = axisOf(L); fv[0] = A[0]; fv[1] = A[1]; fv[2] = A[2]; }
    if (cc > 0) { const t = tangent(fv, np, ff), l = Math.hypot(comb[0], comb[1], comb[2]) || 1; for (let i = 0; i < 3; i++) fv[i] = t[i] * (1 - cc) + comb[i] / l * cc; }
    return tangent(fv, np, ff);
  };
  for (let v = 0; v < nv; v++) {
    const x = Q[v * 3], y = Q[v * 3 + 1], z = Q[v * 3 + 2]; out[v * 3] = x; out[v * 3 + 1] = y; out[v * 3 + 2] = z;
    if (!vOn[v] || !layers.some(textures)) continue;
    const w = smoothstep(0, F, fadeDist(x, y, z)); if (w <= 0) continue;
    const n0 = vn[v * 3], n1 = vn[v * 3 + 1], n2 = vn[v * 3 + 2], nl = Math.hypot(n0, n1, n2) || 1, nx = n0 / nl, ny = n1 / nl, nz = n2 / nl;
    if (Rt) { np[0] = Rt[0] * nx + Rt[1] * ny + Rt[2] * nz; np[1] = Rt[3] * nx + Rt[4] * ny + Rt[5] * nz; np[2] = Rt[6] * nx + Rt[7] * ny + Rt[8] * nz; } else { np[0] = nx; np[1] = ny; np[2] = nz; }
    p[0] = P[v * 3]; p[1] = P[v * 3 + 1]; p[2] = P[v * 3 + 2];
    if (pieces.length) strokeDists(p[0], p[1], p[2], false);
    cc = 0;
    if (hasComb) { // the combed direction here: the combs' drag directions weighted by how much each covers the point
      comb[0] = comb[1] = comb[2] = 0;
      for (let li = 0; li < NL; li++) { const L = layers[li]; if (L.t !== 'comb' || !(dmin[li] < L.r)) continue; const c = cover(L, dmin[li], trOf[li]), d = pieces[dpc[li]].dir; if (c > 0 && d) { comb[0] += d[0] * c; comb[1] += d[1] * c; comb[2] += d[2] * c; cc = Math.max(cc, c); } }
    }
    let o = 0, cl = -1;
    for (let li = 0; li < NL; li++) {
      const L = layers[li], colours = coloured && textures(L) && L.cols && L.cols.s && L.cols.s.length > 1 ? li : -1;
      if (bit[li]) { if (vmask[v] & bit[li]) { o = textures(L) ? offsetOf(L, heightAt(L, p, np, trOf[li], flowAt(L, li))) : 0; cl = colours; } continue; }
      if (L.t === 'comb' || L.t === 'smooth' || !STROKE(L.t) || !(dmin[li] < L.r) || (L.down !== false && vDown[v]) || (L.holes !== false && vHole[v])) continue;
      const c = cover(L, dmin[li], trOf[li]); if (c <= 0) continue;
      const target = textures(L) ? offsetOf(L, heightAt(L, p, np, trOf[li], flowAt(L, li))) : 0; o += (target - o) * c;
      if (c >= 0.5) cl = colours; // a stroke (or the eraser) mostly covering the point decides its colour
    }
    o *= w;
    if (coloured && cl >= 0) { const L = layers[cl], low = L.dir === 'raise' ? 0 : L.dir === 'centre' ? -L.depth / 2 : -L.depth; vcl[v] = cl; vh[v] = clamp01((o - low) / L.depth); }
    out[v * 3] = x + nx * o; out[v * 3 + 1] = y + ny * o; out[v * 3 + 2] = z + nz * o;
  }
  if (layers.some(smooths)) smoothOver(out, T, nv, P, layers, strokeDists, dmin, cover, vDown, edgeOf);
  const used = edgeOf.filter((_, i) => textures(layers[i]) || smooths(layers[i]));
  if (coloured && vcl.some(c => c >= 0)) { const r = heightBands(out, T, Sl || new Array(nt).fill(own), vcl, vh, layers); return { pos: r.pos, idx: Uint32Array.from(r.T), slots: Uint8Array.from(r.Sl), info: { tris: r.T.length / 3, detail: +Math.min(...used).toFixed(3), coarse: k > 1, ...(extra ? { strands: extra.tabs.length / 24 } : {}) }, extra }; }
  return { pos: out, idx: Uint32Array.from(T), slots: Sl ? Uint8Array.from(Sl) : null, info: { tris: nt, detail: +Math.min(...used).toFixed(3), coarse: k > 1, ...(extra ? { strands: extra.tabs.length / 24 } : {}) }, extra };
}
/* Smooth strokes: every point a smooth stroke covers is pulled halfway toward the middle of its neighbours, over and
   over, weighted by how much the stroke covers it (so it eases out at the brush's soft edge); flat areas stay flat,
   edges and bumps round over. Points on downward faces (the bed) stay put. At full Strength an edge rounds over about
   the brush's radius: the passes grow with (radius / triangle size)², times Strength. */
function smoothOver(out, T, nv, P, layers, strokeDists, dmin, cover, vDown, edgeOf) {
  const wt = new Float32Array(nv); let passes = 0;
  for (let v = 0; v < nv; v++) {
    if (vDown[v]) continue; strokeDists(P[v * 3], P[v * 3 + 1], P[v * 3 + 2], false); let w = 0;
    layers.forEach((L, li) => { if (smooths(L) && dmin[li] < L.r) w = Math.max(w, cover(L, dmin[li], Math.max(0.15, edgeOf[li]))); });
    wt[v] = Math.min(1, w);
  }
  layers.forEach((L, li) => { if (smooths(L)) passes = Math.max(passes, Math.round(2 + 2 * (L.str ?? 0.6) * (L.r / Math.max(0.15, edgeOf[li])) ** 2)); });
  passes = Math.min(150, passes);
  const nb = new Map(); // neighbours of the points being smoothed
  for (let t = 0; t < T.length / 3; t++) for (let j = 0; j < 3; j++) {
    const a = T[t * 3 + j], b = T[t * 3 + (j + 1) % 3]; if (!wt[a] && !wt[b]) continue;
    if (wt[a]) { let s = nb.get(a); if (!s) nb.set(a, s = new Set()); s.add(b); }
    if (wt[b]) { let s = nb.get(b); if (!s) nb.set(b, s = new Set()); s.add(a); }
  }
  const ids = [...nb.keys()], lists = ids.map(v => [...nb.get(v)]), next = new Float32Array(ids.length * 3);
  const step = k => {
    ids.forEach((v, i) => { let x = 0, y = 0, z = 0; const l = lists[i]; for (const u of l) { x += out[u * 3]; y += out[u * 3 + 1]; z += out[u * 3 + 2]; } const f = k * wt[v], n = l.length; next[i * 3] = out[v * 3] + (x / n - out[v * 3]) * f; next[i * 3 + 1] = out[v * 3 + 1] + (y / n - out[v * 3 + 1]) * f; next[i * 3 + 2] = out[v * 3 + 2] + (z / n - out[v * 3 + 2]) * f; });
    ids.forEach((v, i) => { out[v * 3] = next[i * 3]; out[v * 3 + 1] = next[i * 3 + 1]; out[v * 3 + 2] = next[i * 3 + 2]; });
  };
  for (let s = 0; s < passes; s++) step(0.5);
}
/* colours by height: the surface is cut along the lines of equal height at every stop of every coloured layer (the
   crossing points shared per edge, so it stays closed), then each piece takes the slot of its band: the stops below its
   middle height in its own layer's cols. Points of no coloured layer (NaN) never split an edge; pieces of them keep
   their slot. */
function heightBands(out, T0, Sl0, vcl0, vh0, layers) {
  const P = Array.from(out), VC = Array.from(vcl0), VH = Array.from(vh0); let T = T0.slice(), Sl = Array.from(Sl0);
  const stops = [...new Set(layers.flatMap(L => L.cols && L.cols.at ? L.cols.at : []))].filter(t => t > 0 && t < 1).sort((a, b) => a - b);
  for (const tv of stops) {
    const cache = new Map(), nT = [], nS = [];
    const side = v => Number.isNaN(v) ? 0 : v > tv + 1e-7 ? 1 : v < tv - 1e-7 ? -1 : 0;
    const cut = (a, b) => { // the point on edge a–b at height tv (made once per edge)
      const key = ek(a, b); let m = cache.get(key); if (m !== undefined) return m;
      const s = (tv - VH[a]) / (VH[b] - VH[a]); m = P.length / 3; for (let i = 0; i < 3; i++) P.push(P[a * 3 + i] + (P[b * 3 + i] - P[a * 3 + i]) * s);
      VH.push(tv); VC.push(Math.max(VC[a], VC[b])); cache.set(key, m); return m;
    };
    for (let t = 0; t < T.length / 3; t++) {
      const v = [T[t * 3], T[t * 3 + 1], T[t * 3 + 2]], sd = v.map(i => side(VH[i])), cross = [0, 1, 2].map(j => sd[j] * sd[(j + 1) % 3] === -1), n = cross.filter(Boolean).length, sl = Sl[t];
      const put = (a, b, c) => { nT.push(a, b, c); nS.push(sl); };
      if (n === 0) { put(v[0], v[1], v[2]); continue; }
      if (n === 1) { const j = cross.indexOf(true), x = v[j], y = v[(j + 1) % 3], z = v[(j + 2) % 3], m = cut(x, y); put(x, m, z); put(m, y, z); continue; }
      const j = [0, 1, 2].find(i => cross[i] && cross[(i + 2) % 3]), l = v[j], m = v[(j + 1) % 3], nn = v[(j + 2) % 3]; // l: the lone point, on the far side of both cut edges
      const pm = cut(l, m), qn = cut(nn, l); put(l, pm, qn); put(pm, m, nn); put(pm, nn, qn);
    }
    T = nT; Sl = nS;
  }
  for (let t = 0; t < T.length / 3; t++) {
    let cl = -1, sum = 0, cnt = 0;
    for (let j = 0; j < 3; j++) { const i = T[t * 3 + j]; cl = Math.max(cl, VC[i]); if (!Number.isNaN(VH[i])) { sum += VH[i]; cnt++; } }
    if (cl < 0 || cnt < 2) continue;
    const C = layers[cl].cols, mid = sum / cnt; let band = 0; while (band < C.at.length && mid > C.at[band]) band++;
    Sl[t] = C.s[Math.min(band, C.s.length - 1)];
  }
  return { pos: Float32Array.from(P), T, Sl };
}
// 2D: the convex hull of points [x, z] (counter-clockwise), a convex polygon pushed out by d (mitred corners), and how far
// a ray from inside (x, z) along (dx, dz) runs to leave a convex polygon
function convexHull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], hi = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (hi.length >= 2 && cr(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
}
function offsetConvex(poly, d) {
  const n = poly.length, out = [];
  for (let i = 0; i < n; i++) {
    const a = poly[(i + n - 1) % n], b = poly[i], c = poly[(i + 1) % n];
    const n1 = [b[1] - a[1], a[0] - b[0]], n2 = [c[1] - b[1], b[0] - c[0]], l1 = Math.hypot(...n1) || 1, l2 = Math.hypot(...n2) || 1;
    const m = [n1[0] / l1 + n2[0] / l2, n1[1] / l1 + n2[1] / l2], ml = Math.hypot(...m) || 1, cos = (m[0] / ml) * (n1[0] / l1) + (m[1] / ml) * (n1[1] / l1);
    out.push([b[0] + m[0] / ml * d / Math.max(0.25, cos), b[1] + m[1] / ml * d / Math.max(0.25, cos)]); // outward normals: the hull runs counter-clockwise, so (dy, -dx) points out
  }
  return out;
}
function rayOut(poly, x, z, dx, dz) {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], ex = b[0] - a[0], ez = b[1] - a[1], den = dx * ez - dz * ex; if (Math.abs(den) < 1e-12) continue;
    const t = ((a[0] - x) * ez - (a[1] - z) * ex) / den, u = ((a[0] - x) * dz - (a[1] - z) * dx) / den;
    if (t > 0 && u >= 0 && u <= 1 && t < best) best = t;
  }
  return best;
}

// rough triangle count for texturing `area` mm² at detail d (for the panel, before building)
export const estimateTris = (area, d) => Math.round(area / (0.2 * d * d));
