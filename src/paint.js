// paint: turns a part's paint layers (part.paint) into coloured triangles. Pure: takes the part's cut surface (world
// triangles from geom.solidGeo) and the part. paintMesh returns { geo, slots, surface }: the surface, split finer where
// colours meet, and the filament slot of every triangle. Splits are shared between neighbouring triangles, so the
// surface stays watertight and printable. The surface is kept (view.js) so a brush or spray stroke in progress only
// splits and recolours near its newest piece (paintMore), the way slicers' paint tools stay fast.
//
// Layers, applied in order over the part's own colour (p.color). Points are in the part's own frame: relative to p.p,
// before p.rot. Sizes are in mm.
//   { t: 'fill', at, slot }                 Bucket, "this colour only": the connected area of the colour at `at`
//   { t: 'face', at, slot, over }           Face: the face at `at` (stops at edges sharper than 30°); over = false keeps
//                                           to the colour at `at`
//   { t: 'stroke', pts, r, slot }           Brush: everything within r of the stroke line
//   { t: 'spray', pts, r, slot, density, dot, seed }  Spray: dots of size `dot`, denser towards the stroke line
//   { t: 'pattern', at, pat, over, whole }  Pattern on the face at `at`, or the whole part; pat = { type, slots, size, angle, px }
//                                           Type image (pat.img = key in the image library, pat.dither): a picture size mm
//                                           wide in square pixels px across, each pixel the nearest of pat.slots' colours;
//                                           on a face it is centred where you clicked, reading the right way up; on the
//                                           whole part (or a curved face) each side gets it, centred. paintMesh's env
//                                           brings the decoded pictures (pics) and the palette.
//                                           A flat face takes the pattern square on; the whole part, or a curved face, is
//                                           box-mapped: each triangle takes it from the side (x, y or z) it faces most
// (Bucket "over everything" doesn't add a layer: it sets p.color and clears the paint.)
import * as THREE from 'three';
import { rotMat } from './model.js';

const MAX_TRIS = 300000, CREASE = Math.cos(Math.PI / 6);

/* patterns: pattern index at a point in pattern space (x, y across the face, z out of it) */
const fract = v => v - Math.floor(v), mod = (a, n) => ((a % n) + n) % n;
function hash3(x, y, z, s) { let h = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
function vnoise(x, y, z, s) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), sm = t => t * t * (3 - 2 * t), u = sm(x - xi), v = sm(y - yi), w = sm(z - zi);
  const L = (a, b, t) => a + (b - a) * t, c = (i, j, k) => hash3(xi + i, yi + j, zi + k, s);
  return L(L(L(c(0, 0, 0), c(1, 0, 0), u), L(c(0, 1, 0), c(1, 1, 0), u), v), L(L(c(0, 0, 1), c(1, 0, 1), u), L(c(0, 1, 1), c(1, 1, 1), u), v), w);
}
// Every pattern changes colour only on flat planes, so the surface can be cut exactly along them (crisp and light):
// stripes and checks on their bands, speckle on a grid of cells, and dots and camo drawn in square pixels.
// pat.px (Detail) is the pixel size in mm for dots and camo: big pixels are blocky, small ones round (default size/6 and
// size/3); it is rounded so a whole number of pixels fits in each dot's cell.
export const PATTERNS = ['stripes', 'checks', 'dots', 'speckle', 'camo', 'image'];
export const PIXELED = ['dots', 'camo', 'image'];
const DOT_R = 0.32; // a dot's radius, as a share of the dot spacing
export const pixelOf = pat => { const s = Math.max(0.5, pat.size), want = Math.max(0.2, pat.px || (pat.type === 'dots' ? s / 6 : pat.type === 'image' ? 0.4 : s / 3)); return pat.type === 'dots' ? s / Math.max(1, Math.round(s / want)) : want; };
const cellOf = pat => { const s = Math.max(0.5, pat.size); return pat.type === 'speckle' ? s / 2 : PIXELED.includes(pat.type) ? pixelOf(pat) : s; };
export function patternIndex(pat, x, y, z) {
  const k = pat.slots.length, c = cellOf(pat), X = x / c, Y = y / c, Z = z / c;
  switch (pat.type) {
    case 'checks': return mod(Math.floor(X) + Math.floor(Y) + Math.floor(Z), k);
    case 'dots': { // is this pixel's centre inside the dot of its cell (dots are size apart)?
      const s = Math.max(0.5, pat.size), px = (Math.floor(X) + 0.5) * c / s, py = (Math.floor(Y) + 0.5) * c / s, a = fract(px) - 0.5, b = fract(py) - 0.5;
      return k > 1 && a * a + b * b < DOT_R * DOT_R ? 1 + mod(Math.floor(px) + Math.floor(py), k - 1) : 0;
    }
    case 'speckle': return Math.min(k - 1, Math.floor(hash3(Math.floor(X), Math.floor(Y), Math.floor(Z), 7) * k));
    case 'camo': { // smooth blobs about size across, sampled at each pixel's centre
      const s = Math.max(0.5, pat.size) * 1.25, p = [X, Y, Z].map(v => (Math.floor(v) + 0.5) * c / s);
      const v = (vnoise(p[0], p[1], p[2], 3) * 0.75 + vnoise(p[0] * 2.1, p[1] * 2.1, p[2] * 2.1, 9) * 0.25 - 0.5) * 1.9 + 0.5;
      return Math.max(0, Math.min(k - 1, Math.floor(v * k)));
    }
    default: return mod(Math.floor(X), k); // stripes
  }
}
/* image textures: the picture box-filtered down to the pixel grid, then each pixel matched to the nearest slot colour
   (a weighted RGB distance), optionally dithered (Floyd–Steinberg, so in-between shades become a mix of dots); pixels
   mostly see-through stay unpainted (-1). Kept for the newest 24 pictures and settings. */
const grids = new Map();
const hexRgb = h => { const v = parseInt(String(h).replace('#', ''), 16) || 0; return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };
const rgbDist = (a, b) => { const r = (a[0] + b[0]) / 2, d0 = a[0] - b[0], d1 = a[1] - b[1], d2 = a[2] - b[2]; return (2 + r / 256) * d0 * d0 + 4 * d1 * d1 + (2 + (255 - r) / 256) * d2 * d2; };
export function imageGrid(pat, env) {
  const pic = env && env.pics && env.pics.get(pat.img); if (!pic || !env.palette) return null;
  const c = pixelOf(pat), gw = Math.max(1, Math.min(2000, Math.round(pat.size / c))), gh = Math.max(1, Math.min(2000, Math.round(pat.size * pic.h / pic.w / c)));
  const cols = pat.slots.map(s => hexRgb(env.palette[s] || '#888888')), key = JSON.stringify([pat.img, gw, gh, cols, !!pat.dither]);
  let g = grids.get(key); if (g) return g;
  const acc = new Float32Array(gw * gh * 4), n = new Float32Array(gw * gh);
  for (let y = 0; y < pic.h; y++) for (let x = 0; x < pic.w; x++) { // box filter (or nearest, when the grid is finer than the picture)
    const k = (y * pic.w + x) * 4, i = Math.min(gh - 1, Math.floor(y * gh / pic.h)) * gw + Math.min(gw - 1, Math.floor(x * gw / pic.w));
    acc[i * 4] += pic.rgba[k]; acc[i * 4 + 1] += pic.rgba[k + 1]; acc[i * 4 + 2] += pic.rgba[k + 2]; acc[i * 4 + 3] += pic.rgba[k + 3]; n[i]++;
  }
  for (let i = 0; i < gw * gh; i++) if (!n[i]) { const x = i % gw, y = (i / gw) | 0, k = (Math.min(pic.h - 1, Math.floor((y + 0.5) * pic.h / gh)) * pic.w + Math.min(pic.w - 1, Math.floor((x + 0.5) * pic.w / gw))) * 4; acc.set([pic.rgba[k], pic.rgba[k + 1], pic.rgba[k + 2], pic.rgba[k + 3]], i * 4); n[i] = 1; }
  const idx = new Int8Array(gw * gh), px = new Float32Array(gw * gh * 3);
  for (let i = 0; i < gw * gh; i++) for (let j = 0; j < 3; j++) px[i * 3 + j] = acc[i * 4 + j] / n[i];
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    const i = y * gw + x; if (acc[i * 4 + 3] / n[i] < 128) { idx[i] = -1; continue; }
    const v = [px[i * 3], px[i * 3 + 1], px[i * 3 + 2]].map(t => Math.max(0, Math.min(255, t)));
    let best = 0, bd = Infinity; cols.forEach((cl, k) => { const d = rgbDist(v, cl); if (d < bd) { bd = d; best = k; } }); idx[i] = best;
    if (pat.dither) { const e = v.map((t, j) => t - cols[best][j]); const push = (dx, dy, w) => { const X = x + dx, Y = y + dy; if (X < 0 || X >= gw || Y >= gh) return; const o = (Y * gw + X) * 3; for (let j = 0; j < 3; j++) px[o + j] += e[j] * w; }; push(1, 0, 7 / 16); push(-1, 1, 3 / 16); push(0, 1, 5 / 16); push(1, 1, 1 / 16); }
  }
  g = { gw, gh, c, idx }; grids.set(key, g); if (grids.size > 24) grids.delete(grids.keys().next().value);
  return g;
}
// the n palette slots a picture uses most (each solid pixel counted for its nearest slot colour), most used first
export function picColours(pic, palette, n) {
  const cols = palette.map(hexRgb), count = new Array(cols.length).fill(0), step = Math.max(1, Math.floor(pic.w * pic.h / 40000));
  for (let i = 0; i < pic.w * pic.h; i += step) {
    if (pic.rgba[i * 4 + 3] < 128) continue; const v = [pic.rgba[i * 4], pic.rgba[i * 4 + 1], pic.rgba[i * 4 + 2]];
    let best = 0, bd = Infinity; cols.forEach((c, k) => { const d = rgbDist(v, c); if (d < bd) { bd = d; best = k; } }); count[best]++;
  }
  const order = count.map((c, k) => [c, k]).sort((a, b) => b[0] - a[0]).map(x => x[1]);
  return order.slice(0, Math.max(1, Math.min(n, cols.length)));
}
// image space for a face facing n: right (u) and up (v) as seen from outside, up being the part's +y (or, on a face
// looking up or down, the printer's +Y), turned by angle degrees; x0, y0 = the picture's left and bottom edges
function imageFrame(n, angle, centre, W, H) {
  const up0 = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : n[1] > 0 ? [0, 0, -1] : [0, 0, 1], r = cross(up0, n), L = Math.hypot(...r) || 1, r1 = r.map(v => v / L), u1 = cross(n, r1);
  const a = (angle || 0) * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), u = r1.map((v, i) => ca * v + sa * u1[i]), v = r1.map((x, i) => -sa * x + ca * u1[i]);
  return { u, v, n, x0: dot(centre, u) - W / 2, y0: dot(centre, v) - H / 2 };
}
function imageValue(L, q, n) {
  const g = L.grid; if (!g) return -1; const f = L.frameFor(n), X = Math.floor((dot(q, f.u) - f.x0) / g.c), Y = Math.floor((dot(q, f.v) - f.y0) / g.c);
  if (X < 0 || Y < 0 || X >= g.gw || Y >= g.gh) return -1;
  const k = g.idx[(g.gh - 1 - Y) * g.gw + X]; return k < 0 ? -1 : L.pat.slots[k];
}
// the plane families a pattern changes colour on: [direction, spacing, offsets within a spacing]
function patternPlanes(pat, f) {
  if (pat.type === 'image') { const c = pixelOf(pat); return [[f.u, c, [fract(f.x0 / c)]], [f.v, c, [fract(f.y0 / c)]]]; }
  const c = cellOf(pat);
  if (pat.type === 'stripes') return [[f.u, c, [0]]];
  if (pat.type === 'dots') return [[f.u, c, [0]], [f.v, c, [0]]];
  return [[f.u, c, [0]], [f.v, c, [0]], [f.n, c, [0]]];
}
// pattern space for a face with normal n (part frame): x and y run across the face, turned by angle degrees
function patternFrame(n, angle) {
  const ref = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], c = cross(n, ref), L = Math.hypot(...c) || 1, t1 = c.map(v => v / L), t2 = cross(n, t1);
  const a = angle * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
  return { u: t1.map((v, i) => ca * v + sa * t2[i]), v: t1.map((v, i) => -sa * v + ca * t2[i]), n };
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/* strokes */
function segDist2(q, a, b) {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], aq = [q[0] - a[0], q[1] - a[1], q[2] - a[2]], L = dot(ab, ab);
  const t = L ? Math.max(0, Math.min(1, dot(aq, ab) / L)) : 0; const d = [aq[0] - t * ab[0], aq[1] - t * ab[1], aq[2] - t * ab[2]]; return dot(d, d);
}
// distance from q to a stroke, skipping segments whose box (grown by r) can't be within r of q
function strokeNear(q, L) {
  let m = Infinity; const r = L.r;
  for (const g of L.segs) {
    if (q[0] < g.b[0] - r || q[1] < g.b[1] - r || q[2] < g.b[2] - r || q[0] > g.b[3] + r || q[1] > g.b[4] + r || q[2] > g.b[5] + r) continue;
    m = Math.min(m, segDist2(q, g.p, g.q));
  }
  return Math.sqrt(m);
}

// a point layer's value at q (part frame) for a triangle facing n: the slot it paints there, or -1
function pointValue(L, q, n) {
  if (L.t === 'stroke') return L.box && outside(L.box, q) ? -1 : strokeNear(q, L) <= L.r ? L.slot : -1;
  if (L.t === 'spray') {
    if (L.box && outside(L.box, q)) return -1;
    const d = strokeNear(q, L); if (d > L.r) return -1;
    const cell = q.map(v => Math.floor(v / L.dot)); return hash3(cell[0], cell[1], cell[2], L.seed) < L.density * (1 - 0.6 * (d / L.r) ** 2) ? L.slot : -1;
  }
  if (L.t === 'pattern' && L.pat.type === 'image') return imageValue(L, q, n);
  if (L.t === 'pattern') { const f = L.frameFor(n); return L.pat.slots[patternIndex(L.pat, dot(q, f.u), dot(q, f.v), dot(q, f.n))]; }
  return -1;
}
const outside = (b, q) => q[0] < b[0] || q[1] < b[1] || q[2] < b[2] || q[0] > b[3] || q[1] > b[4] || q[2] > b[5];
const BOX = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const axisOf = n => { const a = n.map(Math.abs); return a[0] >= a[1] && a[0] >= a[2] ? 0 : a[1] >= a[2] ? 1 : 2; };

/* the surface: corners (W world, Q part frame), triangles T (corner ids), the original triangle each came from (base),
   its slot (col). Original triangles keep their corners (baseV), source corner normals (baseN), part-frame normal (baseQ)
   and source triangle index (srcOf, for picking colours under the aim). */
// baseSlots: a slot per source triangle to start from (an imported mesh's colours), else the part's own slot
function buildSurface(srcGeo, p, baseSlots) {
  const pos = srcGeo.attributes.position, nrm = srcGeo.attributes.normal, W = [], Q = [], keyOf = new Map(), ids = [];
  const R = p.rot ? rotMat(p.rot) : null;
  const local = w => { const d = [w[0] - p.p[0], w[1] - p.p[1], w[2] - p.p[2]]; return R ? [R[0] * d[0] + R[3] * d[1] + R[6] * d[2], R[1] * d[0] + R[4] * d[1] + R[7] * d[2], R[2] * d[0] + R[5] * d[1] + R[8] * d[2]] : d; };
  for (let i = 0; i < pos.count; i++) {
    const w = [pos.getX(i), pos.getY(i), pos.getZ(i)], k = w.map(v => Math.round(v * 1e5)).join();
    let id = keyOf.get(k); if (id === undefined) { id = W.length; keyOf.set(k, id); W.push(w); Q.push(local(w)); } ids.push(id);
  }
  const S = { p, W, Q, T: [], base: [], baseV: [], baseN: [], baseQ: [], srcOf: [] };
  for (let i = 0; i + 2 < ids.length; i += 3) {
    const t = [ids[i], ids[i + 1], ids[i + 2]]; if (t[0] === t[1] || t[1] === t[2] || t[0] === t[2]) continue;
    const b = S.baseV.length; S.T.push(t); S.base.push(b); S.baseV.push(t.slice()); S.srcOf.push(i / 3);
    const fn = triNormal(W, t); S.baseN.push([0, 1, 2].map(j => nrm ? [nrm.getX(i + j), nrm.getY(i + j), nrm.getZ(i + j)] : fn));
    S.baseQ.push(triNormal(Q, t));
  }
  S.col = new Array(S.T.length).fill(p.color || 0); // slot per triangle
  if (baseSlots) { S.bs = S.srcOf.map(i => baseSlots[i] ?? (p.color || 0)); S.T.forEach((_, i) => { S.col[i] = S.bs[S.base[i]]; }); } // an imported mesh's own colours
  return S;
}
function triNormal(P, t) { const [a, b, c] = t.map(i => P[i]), n = cross(b.map((v, i) => v - a[i]), c.map((v, i) => v - a[i])), L = Math.hypot(...n) || 1; return n.map(v => v / L); }
const centroid = (S, t) => [0, 1, 2].map(j => (S.Q[t[0]][j] + S.Q[t[1]][j] + S.Q[t[2]][j]) / 3);
// the triangle nearest a point (part frame)
function nearest(S, q) { let best = 0, bd = Infinity; S.T.forEach((t, i) => { const c = centroid(S, t), n = S.baseQ[S.base[i]], off = dot(q.map((v, j) => v - c[j]), n), d = Math.hypot(...q.map((v, j) => v - c[j])) + 3 * Math.abs(off); if (d < bd) { bd = d; best = i; } }); return best; }
function adjacency(S) { const m = new Map(), T = S.T; T.forEach((t, i) => t.forEach((a, j) => { const b = t[(j + 1) % 3], k = a < b ? a + ',' + b : b + ',' + a; (m.get(k) || m.set(k, []).get(k)).push(i); })); return i => { const out = []; const t = T[i]; t.forEach((a, j) => { const b = t[(j + 1) % 3]; for (const o of m.get(a < b ? a + ',' + b : b + ',' + a)) if (o !== i) out.push(o); }); return out; }; }
function flood(n, nb, seed, ok) { const seen = new Uint8Array(n), out = [seed]; seen[seed] = 1; for (let s = 0; s < out.length; s++) for (const o of nb(out[s])) if (!seen[o] && ok(out[s], o)) { seen[o] = 1; out.push(o); } return out; }
const creased = S => (a, b) => dot(S.baseQ[S.base[a]], S.baseQ[S.base[b]]) > CREASE;

/* layers, ready to use: stroke lines with boxes, pattern frames and regions, and how finely each needs splitting */
function prepare(S, L0, env) {
  const L = { ...L0 };
  if (L.pts) {
    const r = L.r || 0, P = L.pts.length > 1 ? L.pts : [L.pts[0], L.pts[0]];
    L.segs = P.slice(1).map((b, i) => { const a = P[i]; return { p: a, q: b, b: [0, 1, 2].map(k => Math.min(a[k], b[k])).concat([0, 1, 2].map(k => Math.max(a[k], b[k]))) }; });
    L.box = [0, 1, 2].map(i => Math.min(...L.pts.map(w => w[i])) - r).concat([0, 1, 2].map(i => Math.max(...L.pts.map(w => w[i])) + r));
  }
  if (L.t === 'pattern' && L.pat.type === 'image') {
    L.grid = imageGrid(L.pat, env); const W = L.grid ? L.grid.gw * L.grid.c : L.pat.size, H = L.grid ? L.grid.gh * L.grid.c : L.pat.size, ang = L.pat.angle || 0;
    if (!L.whole) {
      const s = nearest(S, L.at), reg = flood(S.T.length, adjacency(S), s, creased(S)), n0 = S.baseQ[S.base[s]];
      L.region = new Set(reg.map(i => S.base[i]));
      if (reg.every(i => dot(S.baseQ[S.base[i]], n0) > 0.9995)) L.frames = [imageFrame(n0, ang, L.at, W, H)]; // a flat face: centred where clicked
    }
    if (!L.frames) { // each side of the part, centred on the part's middle
      const six = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map(n => imageFrame(n, ang, [0, 0, 0], W, H));
      L.frames = six; L.frameFor = n => { const a = axisOf(n); return six[a * 2 + (n[a] < 0 ? 1 : 0)]; };
    } else L.frameFor = () => L.frames[0];
    if (!L.grid) L.frames = []; // the picture isn't ready yet: nothing is cut or painted
  } else if (L.t === 'pattern') {
    const ang = L.pat.angle || 0;
    if (!L.whole) {
      const s = nearest(S, L.at), reg = flood(S.T.length, adjacency(S), s, creased(S)), n0 = S.baseQ[S.base[s]];
      L.region = new Set(reg.map(i => S.base[i]));
      if (reg.every(i => dot(S.baseQ[S.base[i]], n0) > 0.9995)) L.frames = [patternFrame(n0, ang)]; // a flat face: square on
    }
    if (!L.frames) L.frames = BOX.map(n => patternFrame(n, ang)); // box mapping
    L.frameFor = n => L.frames.length === 1 ? L.frames[0] : L.frames[axisOf(n)];
  }
  // finest split near a brush or spray stroke (about a nozzle width or the feature size); patterns are cut exactly instead
  L.minEdge = L.t === 'stroke' ? Math.max(0.35, L.r / 3) : L.t === 'spray' ? Math.max(0.3, L.dot / 1.2) : Infinity;
  return L;
}

/* cut the surface exactly along the planes where patterns change colour. It is cut as polygons (each triangle, then the
   pieces of it between planes) and turned back into triangles once at the end, so the count grows with the number of
   pattern cells. A crossing point is shared by both sides of an edge (keyed by the edge's ends), so no cracks open. */
function slicePatterns(S, pats) {
  const fams = new Map();
  for (const L of pats) for (const f of L.frames) for (const [d, step, offs] of patternPlanes(L.pat, f)) for (const o of offs) {
    // one family per distinct set of planes (a direction and its reverse are the same planes)
    const i = d.findIndex(v => Math.abs(v) > 1e-9), sg = d[i] < 0 ? -1 : 1, dir = d.map(v => v * sg), off = mod(sg * o, 1);
    fams.set(dir.map(v => v.toFixed(6)).join() + '|' + step.toFixed(6) + '|' + off.toFixed(6), [dir, step, off]);
  }
  const { W, Q } = S; let polys = S.T.map((t, i) => ({ v: t, b: S.base[i] }));
  for (const [dir, step, off] of fams.values()) {
    if (polys.length > MAX_TRIS / 3) break;
    const vv = [], val = i => vv[i] ?? (vv[i] = (Q[i][0] * dir[0] + Q[i][1] * dir[1] + Q[i][2] * dir[2]) / step - off), cuts = new Map();
    const cut = (a, b, k) => {
      const key = (a < b ? a + ',' + b : b + ',' + a) + '|' + k; let id = cuts.get(key); if (id !== undefined) return id;
      const t = (k - val(a)) / (val(b) - val(a)); id = W.length; W.push(W[a].map((v, i) => v + (W[b][i] - v) * t)); Q.push(Q[a].map((v, i) => v + (Q[b][i] - v) * t)); vv[id] = k; cuts.set(key, id); return id;
    };
    // the part of convex polygon P below plane k and the part above it (corners on the plane go to both)
    const split = (P, k) => {
      const lo = [], hi = [], sv = P.map(i => val(i) - k);
      P.forEach((a, i) => {
        const j = (i + 1) % P.length, b = P[j];
        if (sv[i] <= 1e-9) lo.push(a); if (sv[i] >= -1e-9) hi.push(a);
        if ((sv[i] < -1e-9 && sv[j] > 1e-9) || (sv[i] > 1e-9 && sv[j] < -1e-9)) { const x = cut(a, b, k); lo.push(x); hi.push(x); }
      });
      return [lo, hi];
    };
    const out = [];
    for (const pg of polys) {
      const vs = pg.v.map(val), lo = Math.ceil(Math.min(...vs) + 1e-9), hi = Math.floor(Math.max(...vs) - 1e-9); let rest = pg.v;
      for (let k = lo; k <= hi; k++) { const [below, above] = split(rest, k); if (below.length >= 3) out.push({ v: below, b: pg.b }); rest = above; }
      if (rest.length >= 3) out.push({ v: rest, b: pg.b });
    }
    polys = out;
  }
  S.T = []; S.base = [];
  for (const pg of polys) for (let i = 1; i + 1 < pg.v.length; i++) { S.T.push([pg.v[0], pg.v[i], pg.v[i + 1]]); S.base.push(pg.b); }
  S.col = S.T.map((_, i) => startSlot(S, i)); delete S.adj;
}

/* split triangles near brush and spray strokes down to their finest size: each pass splits the longest edge of every
   triangle still too big near a stroke. An edge split is shared by both its triangles (found through S.adj, edge ->
   triangles), so no cracks open and only those triangles change: a split triangle keeps its index for its first piece
   and its other pieces go on the end, keeping its parent's slot. `cand` lists the triangles to look at first (default:
   all); after that only the new pieces are looked at again. */
const ek = (a, b) => a < b ? a * 4194304 + b : b * 4194304 + a;
function edgeAdd(S, i) { const t = S.T[i]; for (let j = 0; j < 3; j++) { const k = ek(t[j], t[(j + 1) % 3]); let l = S.adj.get(k); if (!l) S.adj.set(k, l = []); l.push(i); } }
function edgeDel(S, i) { const t = S.T[i]; for (let j = 0; j < 3; j++) { const k = ek(t[j], t[(j + 1) % 3]), l = S.adj.get(k); if (l) { const at = l.indexOf(i); if (at >= 0) l.splice(at, 1); if (!l.length) S.adj.delete(k); } } }
function refine(S, layers, cand) {
  const { W, Q } = S;
  if (!S.adj) { S.adj = new Map(); S.T.forEach((_, i) => edgeAdd(S, i)); }
  let fresh = cand || S.T.map((_, i) => i);
  for (let pass = 0; pass < 40 && S.T.length < MAX_TRIS && fresh.length; pass++) {
    const marked = new Set();
    for (const ti of fresh) {
      const t = S.T[ti], P = [Q[t[0]], Q[t[1]], Q[t[2]]], len = [0, 1, 2].map(j => Math.hypot(P[j][0] - P[(j + 1) % 3][0], P[j][1] - P[(j + 1) % 3][1], P[j][2] - P[(j + 1) % 3][2])), longest = Math.max(...len);
      const bx = [0, 1, 2].map(i => Math.min(P[0][i], P[1][i], P[2][i])).concat([0, 1, 2].map(i => Math.max(P[0][i], P[1][i], P[2][i])));
      for (const L of layers) {
        if (longest <= L.minEdge) continue;
        if (L.box && (bx[3] < L.box[0] || bx[4] < L.box[1] || bx[5] < L.box[2] || bx[0] > L.box[3] || bx[1] > L.box[4] || bx[2] > L.box[5])) continue;
        const c = [(P[0][0] + P[1][0] + P[2][0]) / 3, (P[0][1] + P[1][1] + P[2][1]) / 3, (P[0][2] + P[1][2] + P[2][2]) / 3];
        if (strokeNear(c, { r: L.r + longest, segs: L.segs }) <= L.r + longest) { const j = len.indexOf(longest); marked.add(ek(t[j], t[(j + 1) % 3])); break; }
      }
    }
    if (!marked.size) break;
    const mid = new Map(), m = (a, b) => { const k = ek(a, b); if (!marked.has(k)) return -1; let id = mid.get(k); if (id === undefined) { id = W.length; mid.set(k, id); W.push([(W[a][0] + W[b][0]) / 2, (W[a][1] + W[b][1]) / 2, (W[a][2] + W[b][2]) / 2]); Q.push([(Q[a][0] + Q[b][0]) / 2, (Q[a][1] + Q[b][1]) / 2, (Q[a][2] + Q[b][2]) / 2]); } return id; };
    const touched = new Set(); for (const k of marked) for (const ti of S.adj.get(k) || []) touched.add(ti);
    const next = [];
    for (const ti of touched) {
      const t = S.T[ti], ms = [m(t[0], t[1]), m(t[1], t[2]), m(t[2], t[0])], n = (ms[0] >= 0) + (ms[1] >= 0) + (ms[2] >= 0); if (!n) continue;
      let kids;
      if (n === 3) { const [a, b, c] = t, [x, y, z] = ms; kids = [[a, x, z], [x, b, y], [z, y, c], [x, y, z]]; }
      else {
        // rotate so the split edges come first: one split edge a-b, or two split edges a-b and b-c
        const r = n === 1 ? ms.findIndex(x => x >= 0) : ms[0] >= 0 && ms[1] >= 0 ? 0 : ms[1] >= 0 && ms[2] >= 0 ? 1 : 2;
        const [a, b, c] = [t[r], t[(r + 1) % 3], t[(r + 2) % 3]], x = ms[r], y = ms[(r + 1) % 3];
        kids = n === 1 ? [[a, x, c], [x, b, c]] : [[x, b, y], [a, x, y], [a, y, c]];
      }
      edgeDel(S, ti); S.T[ti] = kids[0]; edgeAdd(S, ti); next.push(ti);
      for (let i = 1; i < kids.length; i++) { const ni = S.T.length; S.T.push(kids[i]); S.base.push(S.base[ti]); S.col.push(S.col[ti]); edgeAdd(S, ni); next.push(ni); }
    }
    fresh = next;
  }
}

// the slot a triangle has before any paint: its imported colour, or the part's own slot
const startSlot = (S, i) => S.bs ? S.bs[S.base[i]] : S.p.color || 0;
/* colour every triangle: the part's own slot (or imported colours), then each layer in order */
function colourAll(S, layers) {
  const { T, col } = S; T.forEach((_, i) => { col[i] = startSlot(S, i); }); if (!layers.length) return;
  const regions = layers.some(L => L.t !== 'stroke' && L.t !== 'spray'), nb = regions ? adjacency(S) : null, cr = creased(S), cen = T.map(t => centroid(S, t));
  for (const L of layers) {
    if (L.t === 'stroke' || L.t === 'spray') { cen.forEach((c, i) => { const v = pointValue(L, c); if (v >= 0) col[i] = v; }); continue; }
    const seed = L.at ? nearest(S, L.at) : 0, sc = col[seed];
    if (L.t === 'fill') { flood(T.length, nb, seed, (a, b) => col[b] === sc).forEach(i => { col[i] = L.slot; }); continue; }
    if (L.t === 'face') { flood(T.length, nb, seed, (a, b) => cr(a, b) && (L.over || col[b] === sc)).forEach(i => { col[i] = L.slot; }); continue; }
    if (L.t === 'pattern') {
      const ids = L.whole ? T.map((_, i) => i).filter(i => L.over || col[i] === sc) : flood(T.length, nb, seed, (a, b) => L.region.has(S.base[b]) && (L.over || col[b] === sc));
      ids.forEach(i => { const v = pointValue(L, cen[i], S.baseQ[S.base[i]]); if (v >= 0) col[i] = v; });
    }
  }
}

/* the surface as a three.js geometry: corner normals blended from the source surface (smooth on curves, sharp on
   edges), one slot per triangle in `slots` */
export function surfaceGeo(S) {
  const { T, W } = S, n = T.length, pos = new Float32Array(n * 9), nor = new Float32Array(n * 9), pre = S.pre || (S.pre = []);
  const frame = b => { let f = pre[b]; if (f) return f; const [A, B, C] = S.baseV[b].map(i => W[i]), e1 = B.map((v, i) => v - A[i]), e2 = C.map((v, i) => v - A[i]), d00 = dot(e1, e1), d01 = dot(e1, e2), d11 = dot(e2, e2); f = { A, e1, e2, d00, d01, d11, inv: 1 / ((d00 * d11 - d01 * d01) || 1), N: S.baseN[b] }; pre[b] = f; return f; };
  for (let i = 0; i < n; i++) {
    const f = frame(S.base[i]);
    for (let j = 0; j < 3; j++) {
      const P = W[T[i][j]], o = i * 9 + j * 3; pos[o] = P[0]; pos[o + 1] = P[1]; pos[o + 2] = P[2];
      const x = P[0] - f.A[0], y = P[1] - f.A[1], z = P[2] - f.A[2], d20 = x * f.e1[0] + y * f.e1[1] + z * f.e1[2], d21 = x * f.e2[0] + y * f.e2[1] + z * f.e2[2], v = (f.d11 * d20 - f.d01 * d21) * f.inv, w = (f.d00 * d21 - f.d01 * d20) * f.inv, u = 1 - v - w;
      const nx = u * f.N[0][0] + v * f.N[1][0] + w * f.N[2][0], ny = u * f.N[0][1] + v * f.N[1][1] + w * f.N[2][1], nz = u * f.N[0][2] + v * f.N[1][2] + w * f.N[2][2], L = Math.hypot(nx, ny, nz) || 1;
      nor[o] = nx / L; nor[o + 1] = ny / L; nor[o + 2] = nz / L;
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.computeBoundingBox(); g.computeBoundingSphere(); return g;
}

// the whole painted surface of a part from its cut surface: { geo, slots, surface }; baseSlots as buildSurface
export function paintMesh(srcGeo, p, baseSlots = null, env = null) {
  const S = buildSurface(srcGeo, p, baseSlots), layers = (p.paint || []).map(L => prepare(S, L, env));
  if (layers.some(L => L.t === 'pattern')) slicePatterns(S, layers.filter(L => L.t === 'pattern'));
  const strokes = layers.filter(L => L.minEdge < Infinity); if (strokes.length) refine(S, strokes);
  colourAll(S, layers);
  return { geo: surfaceGeo(S), slots: Uint8Array.from(S.col), surface: S };
}
// a brush or spray stroke grew (its points from index `from` on are new): split and colour only near the new piece.
// The stroke must be the part's last layer, already painted up to `from`.
export function paintMore(S, layer, from) {
  const L = prepare(S, layer), piece = prepare(S, { ...layer, pts: layer.pts.slice(Math.max(0, from - 1)) }), B = piece.box;
  const near = []; S.T.forEach((t, i) => { if (triOverlaps(S, t, B)) near.push(i); }); // B already reaches r around the new piece
  const before = S.T.length; refine(S, [piece], near);
  for (let i = before; i < S.T.length; i++) near.push(i); // new pieces
  for (const i of near) { const v = pointValue(L, centroid(S, S.T[i])); if (v >= 0) S.col[i] = v; }
}
// does triangle t's box overlap box B (part frame)?
function triOverlaps(S, t, B) { const P = t.map(i => S.Q[i]); for (let k = 0; k < 3; k++) { if (Math.max(P[0][k], P[1][k], P[2][k]) < B[k] || Math.min(P[0][k], P[1][k], P[2][k]) > B[k + 3]) return false; } return true; }
// the slot of the painted triangle under a hit on source triangle `src` at world point w
export function surfaceSlotAt(S, src, w) {
  let best = -1, bd = Infinity;
  S.T.forEach((t, i) => { if (S.srcOf[S.base[i]] !== src) return; const c = [0, 1, 2].map(j => (S.W[t[0]][j] + S.W[t[1]][j] + S.W[t[2]][j]) / 3), d = (c[0] - w[0]) ** 2 + (c[1] - w[1]) ** 2 + (c[2] - w[2]) ** 2; if (d < bd) { bd = d; best = i; } });
  return best < 0 ? null : S.col[best];
}
