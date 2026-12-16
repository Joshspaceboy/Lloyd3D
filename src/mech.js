// mech: the mechanical kit's shapes as plain numbers (no three.js, no model): spur gear outlines with involute teeth,
// gear bores, screw-hole profiles and nut-trap pieces. geom.js builds parts from them; the Shape tool's mesh helper
// uses gearMesh. All lengths mm; fit = the printer fit (clearance) added where a part must slide over or into another.

const PA = 20 * Math.PI / 180; // pressure angle
const inv = a => Math.tan(a) - a;

// a gear's module: its tip Ø is m × (n + 2)
export const gearModule = (n, d) => d / (n + 2);
// the distance between the centres of two meshing gears (same module), plus the fit as backlash
export const gearCentres = (n1, n2, m, fit = 0) => m * (n1 + n2) / 2 + fit;

/* the outline of a spur gear (n teeth, tip Ø d) as [x, y] points counter-clockwise, its first tooth centred on angle
   ph (degrees). Involute flanks from the base circle (or the root, whichever is larger) to the tip; below the base
   circle the flank runs straight in to the root circle; the root and tip are short arcs. */
export function gearOutline(n, d, ph = 0, steps = 6) {
  const m = gearModule(n, d), rp = m * n / 2, rb = rp * Math.cos(PA), ra = rp + m, rf = Math.max(rp - 1.25 * m, m * 0.5), r0 = Math.max(rb, rf);
  const half = Math.PI / (2 * n) + inv(PA); // half the tooth's angle at the base circle, measured as involute offset
  const psi = r => half - inv(Math.acos(Math.min(1, rb / r))); // half the tooth's angle at radius r
  const tipHalf = Math.max(0.002, psi(ra)), out = [], at = (r, a) => out.push([r * Math.cos(a), r * Math.sin(a)]);
  for (let i = 0; i < n; i++) {
    const c = ph * Math.PI / 180 + 2 * Math.PI * i / n, gap = 2 * Math.PI / n;
    // root arc from the middle of the gap before this tooth to the foot of its right flank
    const foot = c - psi(r0), prevFoot = c - gap + psi(r0);
    for (let k = 0; k <= 2; k++) at(rf, prevFoot + (foot - prevFoot) * (0.5 + k / 4));
    if (r0 > rf + 1e-6) at(rf, foot);
    // right flank up the involute (angle grows smaller as r grows, so the tooth narrows)
    for (let k = 0; k <= steps; k++) { const r = r0 + (ra - r0) * k / steps; at(r, c - Math.max(psi(r), tipHalf)); }
    for (let k = 1; k < 3; k++) at(ra, c - tipHalf + 2 * tipHalf * k / 3);
    for (let k = steps; k >= 0; k--) { const r = r0 + (ra - r0) * k / steps; at(r, c + Math.max(psi(r), tipHalf)); }
    if (r0 > rf + 1e-6) at(rf, c + psi(r0));
    const nextFoot = c + gap - psi(r0), here = c + psi(r0);
    for (let k = 0; k <= 1; k++) at(rf, here + (nextFoot - here) * (k + 1) / 4);
  }
  return out.filter((q, i) => { const p = out[(i + out.length - 1) % out.length]; return Math.hypot(q[0] - p[0], q[1] - p[1]) > 1e-6; });
}
// common puck lights for lamps (Ø × height, mm; the Drill's Light puck kind); the panel says to measure yours
/* light pucks: the sizes sold (Ø × height of the body, mm). Tea lights are a standard 38 mm round (an LED one's body
   about 20 mm tall, its flame standing above); battery puck lights come in a few common widths: 3 in slim (Mr Beams,
   Westek compact, Commercial Electric), 3 3/8 in (Brilliant Evolution, Westek remote), 3 1/2 in slim (LitezAll),
   3 1/2 in (Bell + Howell Bionic) and 4 in (Westek Moon). Brands vary a little: measure yours if it is none of these. */
export const PUCKS = [{ name: 'LED tea light', d: 38, h: 20 }, { name: '3 in slim puck', d: 76, h: 21 }, { name: '3 3/8 in puck', d: 86, h: 32 },
  { name: '3 1/2 in slim puck', d: 89, h: 19 }, { name: '3 1/2 in puck', d: 90, h: 26 }, { name: '4 in puck', d: 102, h: 32 }];
/* gear kinds (a gear's gk; none = spur). bevel: a spur outline narrowing toward the apex its mate shares (n2 = the
   mate's teeth; the two axes meet at 90°); gt2: a GT2 belt pulley (2 mm pitch) with flanges, bw = belt width; rack: a
   straight toothed bar, mo = module, n teeth, rb = the bar under the teeth. */
export const GEAR_KINDS = { spur: 'spur gear', bevel: 'bevel gear', gt2: 'GT2 pulley', rack: 'gear rack' };
// a bevel gear: its pitch radius at the big end, how far up its axis the apex is, and how much it narrows over h
export function bevelDims(n, d, n2, h) {
  const m = gearModule(n, d), rp = m * n / 2, apex = m * (n2 || n) / 2;
  return { m, rp, apex, hMax: +(apex * 0.5).toFixed(3), top: 1 - Math.min(h, apex * 0.5) / apex };
}
// a GT2 pulley: outside Ø of the toothed core (pitch Ø less twice the belt's pitch line), flange Ø, height (the belt,
// 0.5 mm either side, and 1 mm flanges), groove circles (radius gr, centred gc in from the surface)
export function gt2Dims(n, bw = 6) {
  const od = n * 2 / Math.PI - 0.508; return { od, d: +(od + 3).toFixed(3), h: +(bw + 3).toFixed(3), gr: 0.7025, gc: 0.0575 };
}
// a rack: length (n pitches), depth (the teeth and the bar under them) and where its pitch line sits from its middle
export function rackDims(n, mo, rb) {
  const b = rb > 0 ? rb : Math.max(3, 2 * mo), depth = 2.25 * mo + b;
  return { L: n * Math.PI * mo, depth, b, pitch: (0.25 * mo + b) / 2 }; // pitch: from the middle toward the teeth
}
// a rack's outline: [x, y] points counter-clockwise, x along it (centred), y toward the teeth (centred on its depth)
export function rackOutline(n, mo, rb) {
  const { L, b } = rackDims(n, mo, rb), p = Math.PI * mo, t = Math.tan(PA), lo = -1.25 * mo, y0 = (mo + lo - b) / 2, out = [];
  out.push([-L / 2, lo - b - y0], [L / 2, lo - b - y0]);
  for (let i = n - 1; i >= 0; i--) { // along the top, right to left
    const c = -L / 2 + p / 2 + i * p, hw = y => p / 4 - y * t;
    out.push([c + hw(lo), lo - y0], [c + hw(mo), mo - y0], [c - hw(mo), mo - y0], [c - hw(lo), lo - y0]);
  }
  out.push([-L / 2, lo - y0]); out.splice(2, 0, [L / 2, lo - y0]);
  return out.filter((q, i) => { const r = out[(i + out.length - 1) % out.length]; return Math.hypot(q[0] - r[0], q[1] - r[1]) > 1e-6; });
}
/* threads (type thread: a threaded rod, or as a hole a threaded hole): d = major Ø, pt = pitch, ISO metric profile
   (60°, crest flat P/8, root flat P/4, 5H/8 deep), right-handed. METRIC: the coarse pitch of each size. */
export const METRIC = { 3: 0.5, 4: 0.7, 5: 0.8, 6: 1, 8: 1.25, 10: 1.5, 12: 1.75, 16: 2, 20: 2.5 };
// the thread's radius at axial position z within one pitch (crest at z = 0), grown by grow
export function threadRadius(d, pt, z, grow = 0) {
  const R = d / 2 + grow, depth = 0.5413 * pt, u = ((z % pt) + pt) % pt / pt;
  if (u <= 1 / 16 || u >= 15 / 16) return R; // crest P/8 (centred on 0)
  if (u >= 3 / 8 && u <= 5 / 8) return R - depth; // root P/4
  return u < 0.5 ? R - depth * (u - 1 / 16) / (5 / 16) : R - depth * (15 / 16 - u) / (5 / 16);
}
// the slice through a thread across its axis: r at angle φ is threadRadius at −φ/2π of a pitch (pulled with a twist
// of 360° per pitch it becomes the helix). Points counter-clockwise.
export function threadSlice(d, pt, grow = 0, segs = 0) {
  const k = segs || Math.max(64, Math.min(256, Math.round(Math.PI * d / 0.25)));
  return Array.from({ length: k }, (_, i) => { const a = 2 * Math.PI * i / k, r = threadRadius(d, pt, -pt * i / k, grow); return [r * Math.cos(a), r * Math.sin(a)]; });
}
/* a bore through a gear (or a hub): k 'round' (Ø d), 'd' (a D-shaft, Ø d with one flat a tenth of d deep) or 'hex'
   (d across the flats), grown by the fit. Points counter-clockwise; empty when there is no bore. */
export function boreOutline(b, fit = 0, segs = 48) {
  if (!b || !b.k || b.k === 'none' || !(b.d > 0)) return [];
  const r = b.d / 2 + fit;
  if (b.k === 'hex') { const R = r / Math.cos(Math.PI / 6); return Array.from({ length: 6 }, (_, i) => { const a = Math.PI / 6 + i * Math.PI / 3; return [R * Math.cos(a), R * Math.sin(a)]; }); }
  const pts = Array.from({ length: segs }, (_, i) => { const a = 2 * Math.PI * i / segs; return [r * Math.cos(a), r * Math.sin(a)]; });
  if (b.k !== 'd') return pts;
  const flat = r - b.d * 0.1; // the flat is on the +x side
  return pts.map(([x, y]) => x > flat ? [flat, Math.max(-Math.sqrt(Math.max(0, r * r - flat * flat)), Math.min(Math.sqrt(Math.max(0, r * r - flat * flat)), y))] : [x, y])
    .filter((q, i, a) => i === 0 || Math.abs(q[0] - a[i - 1][0]) > 1e-9 || Math.abs(q[1] - a[i - 1][1]) > 1e-9);
}

/* screw holes, standard metric sizes (mm): clearance hole, self-tapping pilot, heat-set insert Ø and length, socket
   head Ø and height (counterbore), countersunk head Ø (90°), hex nut across the flats and thickness */
export const SCREWS = {
  2: { clear: 2.4, tap: 1.7, ins: 3.2, insL: 4, head: 3.8, headH: 2, sink: 4.4, af: 4, nutH: 1.6 },
  2.5: { clear: 2.9, tap: 2.1, ins: 3.6, insL: 5.7, head: 4.5, headH: 2.5, sink: 5.5, af: 5, nutH: 2 },
  3: { clear: 3.4, tap: 2.5, ins: 4, insL: 5.7, head: 5.5, headH: 3, sink: 6.7, af: 5.5, nutH: 2.4 },
  4: { clear: 4.5, tap: 3.3, ins: 5.6, insL: 8.1, head: 7, headH: 4, sink: 9, af: 7, nutH: 3.2 },
  5: { clear: 5.5, tap: 4.2, ins: 6.4, insL: 9.5, head: 8.5, headH: 5, sink: 11.2, af: 8, nutH: 4 },
  6: { clear: 6.6, tap: 5, ins: 8, insL: 12.7, head: 10, headH: 6, sink: 13.4, af: 10, nutH: 5 },
  8: { clear: 9, tap: 6.8, ins: 10, insL: 12.7, head: 13, headH: 8, sink: 17.9, af: 13, nutH: 6.5 }
};
export const screwOf = m => SCREWS[m] || SCREWS[3];
export const HEADS = { clear: 'clearance', bore: 'counterbore', sink: 'countersink', insert: 'heat-set insert', tap: 'self-tap' };
// the screw hole's own Ø (before the fit) and how much fit it takes (a self-tapping hole bites, so none)
export const screwHoleD = (S, head) => head === 'insert' ? S.ins : head === 'tap' ? S.tap : S.clear;
/* a screw hole as a profile [r, y] to turn about its axis, bottom to top, h deep with its entry (the head end) at
   y = +h/2: the hole, then a counterbore (head Ø, head height) or a 90° countersink at the top */
export function screwProfile(m, head, h, fit = 0) {
  const S = screwOf(m), f = head === 'tap' ? 0 : fit, rs = screwHoleD(S, head) / 2 + f, top = h / 2, bot = -h / 2, out = [[0, bot], [rs, bot]];
  if (head === 'bore') { const rb = S.head / 2 + f, yb = Math.max(bot + 0.2, top - S.headH - f); out.push([rs, yb], [rb, yb], [rb, top]); }
  else if (head === 'sink') { const rk = S.sink / 2 + f, yk = Math.max(bot + 0.2, top - (rk - rs)); out.push([rs, yk], [rk, top]); }
  else out.push([rs, top]);
  out.push([0, top]); return out;
}
// a screw hole's widest Ø (before the fit)
export const screwWidest = (m, head) => { const S = screwOf(m); return head === 'bore' ? S.head : head === 'sink' ? S.sink : screwHoleD(S, head); };

/* a nut trap in its own frame, entry at y = +h/2: the nut's hex (across the flats af, corners on ±z so a flat faces
   +x) and the screw's clearance hole through, h deep. Style 'pocket': the nut sinks in from the face; 'drop': the
   nut sits at mm below the face with a hex shaft above it to drop it in; 'slot': it sits at mm below the face with a
   slot sl mm long out along +x to slide it in. Pieces are { k: 'hex' | 'cyl' | 'box', ... } with y0..y1 spans;
   x0..x1 = how far it reaches along x (so geom.js can centre it). */
export function nutPieces(q, fit = 0) {
  const S = screwOf(q.m), af = S.af + 2 * fit, ac = af * 2 / Math.sqrt(3), t = S.nutH + fit, top = q.h / 2, bot = -q.h / 2;
  const at = q.style === 'pocket' ? 0 : Math.max(0, q.at || 0), y1 = top - at, y0 = Math.max(bot, y1 - t);
  const out = [{ k: 'cyl', r: S.clear / 2 + fit, y0: bot, y1: top }, { k: 'hex', ac, y0, y1: q.style === 'drop' ? top : y1 }];
  const reach = q.style === 'slot' ? Math.max(af / 2, q.sl || 0) : af / 2;
  if (q.style === 'slot') out.push({ k: 'box', x0: 0, x1: reach, w: af, y0, y1 });
  return { pieces: out, x0: -af / 2, x1: reach };
}
// the box a nut trap fills along its own x, y, z (before the fit), and how far its hex centre sits from the middle along x
export function nutSpan(q) {
  const S = screwOf(q.m), ac = S.af * 2 / Math.sqrt(3), x1 = q.style === 'slot' ? Math.max(S.af / 2, q.sl || 0) : S.af / 2;
  return { e: [x1 + S.af / 2, q.h, ac], cx: (x1 - S.af / 2) / 2 };
}

/* print-in-place joints (type joint), in the joint's own frame: side A toward -x, side B toward +x, up +y.
   hinge: a barrel Ø d along z, h long, in three knuckles (the outer two are A, the middle one B) with a pin Ø 0.45 d
   (B) through them; ball: a ball Ø d (B) on a neck out along +x, in a socket (A) open toward +x (45°); link: two
   interlocking rings Ø d (A centred at -x, B at +x, tilted 45° opposite ways about x); chain: rings along pts, each one
   tilted 45° the other way about the path, so they all stand on the bed and print without supports. g = the print
   gap between the moving bodies. */
export const JOINTS = { hinge: 'hinge', ball: 'ball joint', link: 'chain link', chain: 'chain' };
export function jointDims(p) {
  const d = p.d, g = p.g ?? 0.35, h = p.h || d * 2.5;
  const pin = 0.45 * d, kl = (h - 2 * g) / 3, wall = Math.max(1.2, 0.2 * d), t = Math.max(1.2, 0.18 * d), r = t / 2;
  // rings: radius R to the tube's middle; pitch between centres: far enough that every other ring (facing the same
  // way) clears its neighbour but one (pitch ≥ R + r + g/2), near enough that neighbours interlock (pitch ≤ 2R − 2r − g)
  const R = Math.max(d / 2 - r, 3 * r + 1.5 * g + 0.1), pitch = (3 * R - r - g / 2) / 2;
  return { d, g, h, pin, kl, wall, t, R, pitch, ro: d / 2 + g + wall, neck: 0.45 * d, reach: d / 2 + g + wall + 0.5 * d };
}
// how far below its centre its lowest point sits (resting on a surface): its own y half-size
export const jointRest = p => jointSpan(p)[1] / 2;
// the size it fills along its own x, y, z
export function jointSpan(p) {
  const J = jointDims(p);
  if (p.jt === 'hinge') return [J.d, J.d, J.h];
  if (p.jt === 'ball') return [2 * J.reach, 2 * J.ro, 2 * J.ro];
  if (p.jt === 'link') { const w = 2 * (J.R * Math.SQRT1_2 + J.t / 2); return [J.pitch + 2 * (J.R + J.t / 2), w, w]; }
  const pts = p.pts || [[0, 0, 0]], e = [0, 1, 2].map(i => Math.max(...pts.map(q => q[i])) - Math.min(...pts.map(q => q[i])));
  return e.map(v => v + J.d);
}
/* a chain's rings: centres a pitch apart along its path (pts, relative to the part's centre), each with the direction it
   runs (tangent) and its tilt (+45° or -45° about it) */
export function chainRings(p) {
  const J = jointDims(p), pts = p.pts || [], out = []; if (pts.length < 2) return out;
  const seg = []; let L = 0; for (let i = 1; i < pts.length; i++) { const l = Math.hypot(...[0, 1, 2].map(k => pts[i][k] - pts[i - 1][k])); seg.push(l); L += l; }
  const n = Math.max(2, Math.floor(L / J.pitch) + 1);
  for (let k = 0; k < n; k++) {
    let s = Math.min(L, k * J.pitch), i = 0; while (i < seg.length - 1 && s > seg[i]) { s -= seg[i]; i++; }
    const a = pts[i], b = pts[i + 1], f = seg[i] ? s / seg[i] : 0, T = [0, 1, 2].map(q => (b[q] - a[q]) / (seg[i] || 1));
    out.push({ c: [0, 1, 2].map(q => a[q] + (b[q] - a[q]) * f), T, tilt: k % 2 ? 45 : -45 });
  }
  return out;
}

/* joiners (type joiner, sized by s = [x, y, z] in its own frame, +y away from the face it stands on; a hole has its
   +y at the face it is cut into): jk dove (a dovetail tail and its slot: the trapezoid across x and y, s[0] the wide end,
   15° sides, sliding along z), pin (a press-fit pin, Ø s[0], s[1] long, chamfered; its hole a little tighter than the
   fit), snap (a cantilever snap hook: a beam t thick up y with a lip at the top, s[0] wide; its hole the slot the
   beam goes through) and hinge (a living hinge: two pads joined by a thin web t thick along the bottom, across z) */
export const JOINERS = { dove: 'Dovetail', pin: 'Press-fit pin', snap: 'Snap-fit hook', hinge: 'Living hinge' };
export const JOINER_SIZES = { dove: [12, 6, 20], pin: [5, 10, 5], snap: [6, 12, 2.6], hinge: [20, 2, 8] };
export const JOINER_T = { snap: 1.6, hinge: 0.5 };
export const DOVE_ANGLE = 15;
// the dovetail's neck (narrow end) for a wide end w and depth h
export const doveNeck = (w, h) => Math.max(0.5, w - 2 * h * Math.tan(DOVE_ANGLE * Math.PI / 180));
// the outline a joiner is pulled from, [u, v] in its cross-section (dove: x, y; snap and hinge: z, y), mm
export function joinerOutline(jk, s, t, hole) {
  if (jk === 'dove') { const [w, h] = s, n = doveNeck(w, h), y = hole ? -1 : 1; return [[-n / 2, -h / 2 * y], [n / 2, -h / 2 * y], [w / 2, h / 2 * y], [-w / 2, h / 2 * y]]; }
  if (jk === 'snap') {
    const L = s[1], D = s[2], b = Math.min(t || 1.6, D * 0.8), k = D - b, lip = Math.min(L / 3, Math.max(1, 2 * k)), z0 = -D / 2;
    if (hole) return [[z0, -L / 2], [z0 + b, -L / 2], [z0 + b, L / 2], [z0, L / 2]];
    return [[z0, -L / 2], [z0 + b, -L / 2], [z0 + b, L / 2 - lip], [D / 2, L / 2 - lip], [z0 + b, L / 2], [z0, L / 2]]; // the catch flat, the lead-in a ramp
  }
  if (jk === 'hinge') {
    const L = s[2], H = s[1], w = Math.min(t || 0.5, H * 0.8);
    return [[-L / 2, -H / 2], [L / 2, -H / 2], [L / 2, H / 2], [L / 3, H / 2], [L / 6, -H / 2 + w], [-L / 6, -H / 2 + w], [-L / 3, H / 2], [-L / 2, H / 2]];
  }
  return [];
}
// a pin's profile [r, y] (a hole: wider by fit / 4 so the pin presses in, and flared at its mouth)
export function pinProfile(d, h, fit, hole) {
  const r = d / 2, c = Math.min(0.5, r / 3, h / 4);
  if (hole) { const R = r + fit / 4; return [[0, -h / 2], [R, -h / 2], [R, h / 2 - c], [R + c, h / 2], [0, h / 2]]; }
  return [[0, -h / 2], [r - c, -h / 2], [r, -h / 2 + c], [r, h / 2 - c], [r - c, h / 2], [0, h / 2]];
}
