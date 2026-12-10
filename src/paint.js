// paint: turns a part's paint layers (part.paint) into coloured triangles. Pure: takes the part's cut surface (world
// triangles from geom.solidGeo) and the part, and returns { geo, slots }: the surface, split finer where colours meet,
// and the filament slot of every triangle. Splits are shared between neighbouring triangles, so the surface stays
// watertight and printable.
//
// Layers, applied in order over the part's own colour (p.color). Points are in the part's own frame: relative to p.p,
// before p.rot. Sizes are in mm.
//   { t: 'fill', at, slot }                 Bucket, "this colour only": the connected area of the colour at `at`
//   { t: 'face', at, slot, over }           Face: the face at `at` (stops at edges sharper than 30°); over = false keeps
//                                           to the colour at `at`
//   { t: 'stroke', pts, r, slot }           Brush: everything within r of the stroke line
//   { t: 'spray', pts, r, slot, density, dot, seed }  Spray: dots of size `dot`, denser towards the stroke line
//   { t: 'pattern', at, pat, over, whole }  Pattern on the face at `at`, or the whole part; pat = { type, slots, size, angle }
// (Bucket "over everything" doesn't add a layer: it sets p.color and clears the paint.)
import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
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
export const PATTERNS = ['stripes', 'checks', 'dots', 'speckle', 'camo'];
export const PIXELED = ['dots', 'camo'];
const DOT_R = 0.32; // a dot's radius, as a share of the dot spacing
export const pixelOf = pat => { const s = Math.max(0.5, pat.size), want = Math.max(0.2, pat.px || (pat.type === 'dots' ? s / 6 : s / 3)); return pat.type === 'dots' ? s / Math.max(1, Math.round(s / want)) : want; };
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
// the plane families a pattern changes colour on: [direction, spacing, offsets within a spacing]
function patternPlanes(pat, f) {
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
function strokeDist(q, pts) { let m = Infinity; if (pts.length === 1) return Math.hypot(q[0] - pts[0][0], q[1] - pts[0][1], q[2] - pts[0][2]); for (let i = 1; i < pts.length; i++) m = Math.min(m, segDist2(q, pts[i - 1], pts[i])); return Math.sqrt(m); }

// a point layer's value at q (part frame): the slot it paints there, or -1. Used for splitting and for colouring.
function pointValue(L, q) {
  if (L.t === 'stroke') return L.box && outside(L.box, q) ? -1 : strokeNear(q, L) <= L.r ? L.slot : -1;
  if (L.t === 'spray') {
    if (L.box && outside(L.box, q)) return -1;
    const d = strokeNear(q, L); if (d > L.r) return -1;
    const cell = q.map(v => Math.floor(v / L.dot)); return hash3(cell[0], cell[1], cell[2], L.seed) < L.density * (1 - 0.6 * (d / L.r) ** 2) ? L.slot : -1;
  }
  if (L.t === 'pattern') { const f = L.frame; return L.pat.slots[patternIndex(L.pat, dot(q, f.u), dot(q, f.v), dot(q, f.n))]; }
  return -1;
}
const outside = (b, q) => q[0] < b[0] || q[1] < b[1] || q[2] < b[2] || q[0] > b[3] || q[1] > b[4] || q[2] > b[5];

export function paintMesh(srcGeo, p, draft = false) {
  /* weld the surface into shared corners (world) and the same corners in the part frame */
  const pos = srcGeo.attributes.position, W = [], Q = [], keyOf = new Map(), tris = [];
  const R = p.rot ? rotMat(p.rot) : null;
  const local = w => { const d = [w[0] - p.p[0], w[1] - p.p[1], w[2] - p.p[2]]; return R ? [R[0] * d[0] + R[3] * d[1] + R[6] * d[2], R[1] * d[0] + R[4] * d[1] + R[7] * d[2], R[2] * d[0] + R[5] * d[1] + R[8] * d[2]] : d; };
  for (let i = 0; i < pos.count; i++) {
    const w = [pos.getX(i), pos.getY(i), pos.getZ(i)], k = w.map(v => Math.round(v * 1e5)).join();
    let id = keyOf.get(k); if (id === undefined) { id = W.length; keyOf.set(k, id); W.push(w); Q.push(local(w)); } tris.push(id);
  }
  let T = []; for (let i = 0; i + 2 < tris.length; i += 3) if (tris[i] !== tris[i + 1] && tris[i + 1] !== tris[i + 2] && tris[i] !== tris[i + 2]) T.push([tris[i], tris[i + 1], tris[i + 2]]);
  let base = T.map((_, i) => i); // the original triangle each triangle came from
  let fresh = T.map(() => true);  // made in the last pass (only those can need splitting)
  const normal = t => { const [a, b, c] = t.map(i => Q[i]), n = cross(b.map((v, i) => v - a[i]), c.map((v, i) => v - a[i])), L = Math.hypot(...n) || 1; return n.map(v => v / L); };
  const centroid = t => [0, 1, 2].map(j => (Q[t[0]][j] + Q[t[1]][j] + Q[t[2]][j]) / 3);
  // the triangle nearest a point (part frame)
  const nearest = (tl, q) => { let best = 0, bd = Infinity; tl.forEach((t, i) => { const c = centroid(t), n = normal(t), off = dot(q.map((v, j) => v - c[j]), n), d = Math.hypot(...q.map((v, j) => v - c[j])) + 3 * Math.abs(off); if (d < bd) { bd = d; best = i; } }); return best; };
  const adjacency = tl => { const m = new Map(); tl.forEach((t, i) => t.forEach((a, j) => { const b = t[(j + 1) % 3], k = a < b ? a + ',' + b : b + ',' + a; (m.get(k) || m.set(k, []).get(k)).push(i); })); return i => { const out = []; const t = tl[i]; t.forEach((a, j) => { const b = t[(j + 1) % 3]; for (const o of m.get(a < b ? a + ',' + b : b + ',' + a)) if (o !== i) out.push(o); }); return out; }; };
  const flood = (tl, nb, seed, ok) => { const seen = new Uint8Array(tl.length), out = [seed]; seen[seed] = 1; for (let s = 0; s < out.length; s++) for (const o of nb(out[s])) if (!seen[o] && ok(out[s], o)) { seen[o] = 1; out.push(o); } return out; };
  const creaseOk = tl => { const ns = tl.map(normal); return (a, b) => dot(ns[a], ns[b]) > CREASE; };

  /* prepare the layers */
  const layers = (p.paint || []).map(L0 => {
    const L = { ...L0 };
    if (L.pts) {
      const r = L.r || 0, P = L.pts.length > 1 ? L.pts : [L.pts[0], L.pts[0]];
      L.segs = P.slice(1).map((b, i) => { const a = P[i]; return { p: a, q: b, b: [0, 1, 2].map(k => Math.min(a[k], b[k])).concat([0, 1, 2].map(k => Math.max(a[k], b[k]))) }; }); L.box = [0, 1, 2].map(i => Math.min(...L.pts.map(w => w[i])) - r).concat([0, 1, 2].map(i => Math.max(...L.pts.map(w => w[i])) + r)); }
    if (L.t === 'pattern') {
      if (L.whole) L.frame = patternFrame([0, 1, 0], L.pat.angle || 0);
      else { const s = nearest(T, L.at), nb = adjacency(T); L.frame = patternFrame(normal(T[s]), L.pat.angle || 0); L.region = new Set(flood(T, nb, s, creaseOk(T))); }
    }
    // finest split per layer (about a nozzle width or the feature size); draft (while a stroke is drawn) is coarser
    // patterns are cut exactly along their planes (below); brush and spray split the surface finer near the stroke
    L.minEdge = (L.t === 'stroke' ? Math.max(0.35, L.r / 3) : L.t === 'spray' ? Math.max(0.3, L.dot / 1.2) : Infinity) * (draft ? 2.5 : 1);
    return L;
  });
  const pointLayers = layers.filter(L => L.minEdge < Infinity);

  /* cut the surface exactly along the planes where patterns change colour. The surface is cut as polygons (each
     triangle, then the pieces of it between planes) and only turned back into triangles at the end, so the count grows
     with the number of pattern cells, not with every cut. A crossing point is shared by both sides of an edge (keyed by
     the edge's ends), so no cracks open. */
  const patLayers = layers.filter(L => L.t === 'pattern');
  if (patLayers.length) {
    let polys = T.map((t, i) => ({ v: t, b: base[i] }));
    const slice = (dir, step, off) => { // planes where dot(q, dir) / step - off is a whole number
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
    };
    for (const L of patLayers) for (const [dir, step, offs] of patternPlanes(L.pat, L.frame)) for (const o of offs) if (polys.length < MAX_TRIS / 3) slice(dir, step, o);
    T = []; base = [];
    for (const pg of polys) for (let i = 1; i + 1 < pg.v.length; i++) { T.push([pg.v[0], pg.v[i], pg.v[i + 1]]); base.push(pg.b); }
    fresh = T.map(() => true);
  }

  /* split triangles where a brush, spray or pattern changes colour inside them (each split edge is split for both of
     its triangles, so no cracks), down to each layer's finest size */
  for (let pass = 0; pass < 40 && pointLayers.length && T.length < MAX_TRIS; pass++) {
    // triangles are split (their longest edge, or the edges a pattern boundary crosses) until they are no longer than
    // the layer's finest size wherever its colour can change
    const marked = new Set(), ek = (a, b) => a < b ? a * 4194304 + b : b * 4194304 + a;
    T.forEach((t, ti) => {
      if (!fresh[ti]) return;
      const P = t.map(i => Q[i]), len = [0, 1, 2].map(j => Math.hypot(...P[j].map((v, i) => v - P[(j + 1) % 3][i]))), longest = Math.max(...len);
      const bx = [0, 1, 2].map(i => Math.min(P[0][i], P[1][i], P[2][i])).concat([0, 1, 2].map(i => Math.max(P[0][i], P[1][i], P[2][i])));
      for (const L of pointLayers) {
        if (longest <= L.minEdge) continue;
        if (L.box && (bx[3] < L.box[0] || bx[4] < L.box[1] || bx[5] < L.box[2] || bx[0] > L.box[3] || bx[1] > L.box[4] || bx[2] > L.box[5])) continue;
        if (L.region && !L.region.has(base[ti])) continue;
        let any = false;
        if (L.t === 'stroke' || L.t === 'spray') {
          // near a stroke every triangle is split down to the finest size (thin triangles can cross it between samples)
          const c = P[0].map((v, i) => (v + P[1][i] + P[2][i]) / 3);
          if (strokeNear(c, { r: L.r + longest, segs: L.segs }) <= L.r + longest) { const j = len.indexOf(longest); marked.add(ek(t[j], t[(j + 1) % 3])); any = true; }
        }
        if (any) break;
      }
    });
    if (!marked.size) break;
    const mid = new Map(), m = (a, b) => { const k = ek(a, b); if (!marked.has(k)) return -1; let id = mid.get(k); if (id === undefined) { id = W.length; mid.set(k, id); W.push(W[a].map((v, i) => (v + W[b][i]) / 2)); Q.push(Q[a].map((v, i) => (v + Q[b][i]) / 2)); } return id; };
    const NT = [], NB = [], NF = [];
    T.forEach((t, ti) => {
      const ms = [m(t[0], t[1]), m(t[1], t[2]), m(t[2], t[0])], n = ms.filter(x => x >= 0).length, add = tt => { NT.push(tt); NB.push(base[ti]); NF.push(true); };
      if (!n) { NT.push(t); NB.push(base[ti]); NF.push(false); return; }
      if (n === 3) { const [a, b, c] = t, [x, y, z] = ms; [[a, x, z], [x, b, y], [z, y, c], [x, y, z]].forEach(add); return; }
      // rotate so the split edges come first: one split edge a-b, or two split edges a-b and b-c
      let r = 0; if (n === 1) r = ms.findIndex(x => x >= 0); else r = ms[0] >= 0 && ms[1] >= 0 ? 0 : ms[1] >= 0 && ms[2] >= 0 ? 1 : 2;
      const [a, b, c] = [t[r], t[(r + 1) % 3], t[(r + 2) % 3]], x = ms[r], y = ms[(r + 1) % 3];
      if (n === 1) { add([a, x, c]); add([x, b, c]); } else { add([x, b, y]); add([a, x, y]); add([a, y, c]); }
    });
    T = NT; base = NB; fresh = NF;
  }

  /* colour: the part's own slot, then each layer in order */
  const col = new Uint8Array(T.length).fill(p.color || 0);
  if (layers.length) {
    const regions = layers.some(L => L.t !== 'stroke' && L.t !== 'spray'), nb = regions ? adjacency(T) : null, creased = regions ? creaseOk(T) : null, cen = T.map(centroid);
    for (const L of layers) {
      if (L.t === 'stroke' || L.t === 'spray') { cen.forEach((c, i) => { const v = pointValue(L, c); if (v >= 0) col[i] = v; }); continue; }
      const seed = L.at ? nearest(T, L.at) : 0, sc = col[seed];
      if (L.t === 'fill') { flood(T, nb, seed, (a, b) => col[b] === sc).forEach(i => { col[i] = L.slot; }); continue; }
      if (L.t === 'face') { flood(T, nb, seed, (a, b) => creased(a, b) && (L.over || col[b] === sc)).forEach(i => { col[i] = L.slot; }); continue; }
      if (L.t === 'pattern') {
        const ids = L.whole ? T.map((_, i) => i).filter(i => L.over || col[i] === sc) : [...L.region ? flood(T, nb, seed, (a, b) => L.region.has(base[b]) && (L.over || col[b] === sc)) : []];
        ids.forEach(i => { col[i] = pointValue(L, cen[i]); });
      }
    }
  }

  /* back to a three.js geometry: smooth on curves, sharp on edges, one slot per triangle */
  const out = new Float32Array(T.length * 9); T.forEach((t, i) => t.forEach((v, j) => out.set(W[v], i * 9 + j * 3)));
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(out, 3));
  const geo = toCreasedNormals(g, Math.PI / 6); if (geo !== g) g.dispose(); geo.computeBoundingBox(); geo.computeBoundingSphere();
  return { geo, slots: col };
}
