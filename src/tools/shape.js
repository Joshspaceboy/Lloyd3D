// shape tool: one hotbar slot for every shape. The active shape is st.shape.
// Swap shapes with Alt+scroll, by pressing the Shape key again, or by holding it for the radial wheel.
// To add a shape: add an entry to SHAPES (its part type goes in model.js and geom.js; its sizes in st.dims).
// The newer shapes take their sizes from st.dims[id]; hollow (st.hollow) applies to every solid shape.
import { makePlaceTool } from './place.js';
import { st, prefs } from '../state.js';
import { doc, AX, matFromTo, rotOf, openOf } from '../model.js';
import { gearModule, gearCentres, screwWidest, bevelDims, gt2Dims, rackDims, JOINER_T } from '../mech.js';
import { fmtLen, unitLabel } from '../units.js';
import { invalidateGhost } from '../view.js';
import { emit } from '../events.js';
import { r3 } from '../units.js';
import { scaleFactor } from './shared.js';
import { textSize } from '../text.js';

export const SHAPES = [
  { id: 'box', name: 'Box', spec: () => ({ type: 'box', s: st.box.slice(), ...(st.boxR > 0 ? { rr: st.boxR } : {}) }), hint: 'Left click places a box on the face you aim at. Right click deletes the part you aim at. R turns it 90°. Rounded edges rounds every edge and corner.',
    icon: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z M4 7.5l8 4.5 8-4.5 M12 12v9"/>' },
  { id: 'cyl', name: 'Cylinder', spec: () => ({ type: 'cyl', d: st.cyl.d, h: st.cyl.h, axis: st.cyl.axis }), hint: 'Left click places a cylinder. On a wall it points out of the wall. Right click deletes.',
    icon: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6"/>' },
  { id: 'prism', name: 'Prism', spec: () => ({ type: 'prism', d: st.prism.d, h: st.prism.h, axis: st.prism.axis, sides: st.prism.sides }), hint: 'Left click places a prism (a hexagon by default; set the sides in the panel). Ø is across the corners. Right click deletes.',
    icon: '<path d="M7 4h10l5 8-5 8H7l-5-8z"/><path d="M7 4l3 8-3 8M17 4l-3 8 3 8" opacity=".5"/>' },
  { id: 'sphere', name: 'Sphere', spec: () => sized('sphere'), hint: 'Left click places a sphere. Set different sizes for an egg or a flattened ball.',
    icon: '<circle cx="12" cy="12" r="8"/><ellipse cx="12" cy="12" rx="8" ry="3" opacity=".5"/>' },
  { id: 'cone', name: 'Cone', spec: () => ({ type: 'cone', ...dims('cone') }), hint: 'Left click places a cone. A top Ø above 0 cuts the point off; bigger than the bottom turns it upside down.',
    icon: '<path d="M12 3L5 18c0 1.7 3.1 3 7 3s7-1.3 7-3z"/>' },
  { id: 'torus', name: 'Torus', spec: () => ({ type: 'torus', ...dims('torus') }), hint: 'Left click places a torus (a ring). Ø is across the outside; ring is the thickness of the tube.',
    icon: '<ellipse cx="12" cy="12" rx="9" ry="5"/><ellipse cx="12" cy="11.5" rx="4" ry="1.6"/>' },
  { id: 'wedge', name: 'Wedge', spec: () => { const d = st.dims.wedge, q = { type: 'wedge', s: d.s.slice() }; if (d.turn) q.rot = [0, 90 * d.turn, 0]; return q; },
    hint: 'Left click places a wedge (a ramp). R turns it 90°.', icon: '<path d="M4 19h16L4 6z"/><path d="M4 6l4-2v13" opacity=".5"/>' },
  { id: 'pyramid', name: 'Pyramid', spec: () => sized('pyramid'), hint: 'Left click places a pyramid with a rectangular base.',
    icon: '<path d="M12 3L3 18l9 3 9-3z M12 3v18"/>' },
  { id: 'tube', name: 'Tube', spec: () => { const d = st.dims.tube; return { type: 'cyl', d: d.d, h: d.h, axis: d.axis, wall: d.wall, open: 'both' }; },
    hint: 'Left click places a tube (a cylinder open at both ends). Set the wall thickness in the panel.',
    icon: '<ellipse cx="12" cy="6" rx="7" ry="3"/><ellipse cx="12" cy="6" rx="4" ry="1.5"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6"/>' },
  { id: 'capsule', name: 'Capsule', spec: () => ({ type: 'capsule', ...dims('capsule') }), hint: 'Left click places a capsule (a cylinder with round ends). Length is end to end.',
    icon: '<rect x="7" y="3" width="10" height="18" rx="5"/>' },
  { id: 'supersphere', name: 'Supersphere', spec: () => sized('supersphere'), hint: 'Left click places a supersphere: between a ball and a box. Roundness 1 is a sphere; lower is boxier with soft corners.',
    icon: '<rect x="4" y="4" width="16" height="16" rx="6"/>' },
  { id: 'superellipse', name: 'Superellipse', spec: () => sized('superellipse'), hint: 'Left click places a superellipse: a squircle standing up as a slab. Roundness 1 is an oval; lower is boxier.',
    icon: '<rect x="4" y="7" width="16" height="10" rx="4"/><path d="M4 12h16" opacity=".5"/>' },
  { id: 'text', name: 'Text', spec: () => { const d = st.dims.text, q = { type: 'text', txt: d.txt, font: d.font, fs: d.fs, h: d.h, al: d.al }; q.ms = textSize(q) || [10, d.h, 10]; if (d.turn) q.rot = [0, 90 * d.turn, 0]; return q; },
    hint: 'Left click places text: it stands on the face you aim at, letters upright. Add mode embosses it; Carve mode (H) debosses it into the part. R turns it 90°.',
    icon: '<path d="M5 5h14M12 5v14M9 19h6"/>' },
  { id: 'gear', name: 'Gear', spec: gearSpec,
    hint: 'Left click places a gear: a spur gear (involute teeth), a bevel gear, a GT2 belt pulley or a gear rack (Kind in the panel). Aim a spur gear beside another of the same module and it snaps to the right distance, its teeth lined up to mesh; a bevel gear or a spur gear\'s panel can add its mate or a rack. The bore takes the printer fit.',
    icon: '<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l3 3M16 16l3 3M5 19l3-3M16 8l3-3"/>' },
  { id: 'thread', name: 'Thread', spec: () => { const t = st.dims.thread; return { type: 'thread', d: t.d, pt: t.pt, h: t.h, axis: t.axis }; },
    hint: 'Left click places a threaded rod (metric, right-handed); in Carve mode (H) a threaded hole for a bolt, grown by the printer fit. M6 and up print best; smaller sizes are better as screw holes.',
    icon: '<path d="M9 3h6v18H9z"/><path d="M7 6l10 2M7 10l10 2M7 14l10 2M7 18l10 2"/>' },
  { id: 'joiner', name: 'Joiner', spec: () => { const j = st.dims.joiner, q = { type: 'joiner', jk: j.jk, s: j.s.slice() }; if (JOINER_T[j.jk]) q.t = j.t; if (j.turn) q.rot = [0, 90 * j.turn, 0]; return q; },
    hint: 'Left click places a joiner for parts printed apart (Kind in the panel): a dovetail, a press-fit pin, a snap-fit hook or a living hinge. Add mode makes the piece that sticks out; Carve mode (H) cuts its matching slot or hole, grown by the printer fit. R turns it 90°.',
    icon: '<path d="M3 20h18M7 20l-2-9h14l-2 9" opacity=".5"/><path d="M8 11L6 4h12l-2 7"/>' },
  { id: 'standoff', name: 'Standoff', spec: () => { const s = st.dims.standoff; return { type: 'cyl', d: s.d, h: s.h, axis: s.axis }; },
    hint: 'Left click places a standoff: a boss with a screw hole (heat-set insert, self-tap or clearance) in one click.',
    icon: '<path d="M8 21V8h8v13"/><path d="M6 21h12"/><path d="M12 8v9" stroke-dasharray="2 2"/>' }
];
// a gear of the kind the panel says (st.dims.gear.gk)
function gearSpec() {
  const g = st.dims.gear, bore = g.bore.k !== 'none' ? { bore: { ...g.bore } } : {}, d = r3(g.m * (g.n + 2));
  if (g.gk === 'rack') return { type: 'gear', gk: 'rack', n: g.n, mo: g.m, h: g.h, axis: g.axis, d: r3(rackDims(g.n, g.m).L) };
  if (g.gk === 'gt2') { const G = gt2Dims(g.n, g.bw); return { type: 'gear', gk: 'gt2', n: g.n, bw: g.bw, d: G.d, h: G.h, axis: g.axis, ph: 0, ...bore }; }
  if (g.gk === 'bevel') return { type: 'gear', gk: 'bevel', n: g.n, n2: g.n2, d, h: Math.min(g.h, bevelDims(g.n, d, g.n2, g.h).hMax), axis: g.axis, ph: 0, ...bore };
  return { type: 'gear', n: g.n, d, h: g.h, axis: g.axis, ph: 0, ...bore };
}
// the mechanical shapes that are never hollowed
const SOLID_ONLY = ['gear', 'standoff', 'thread', 'joiner'];
const dims = id => JSON.parse(JSON.stringify(st.dims[id]));
const sized = id => { const q = { type: id, ...dims(id) }; delete q.turn; return q; };
// the spec of the active shape, hollowed when the panel says so (tubes are always hollow; holes never are)
function specOf() {
  const q = shapeById(st.shape).spec();
  if (st.hole) { delete q.wall; delete q.open; }
  else if (st.shape !== 'tube' && !SOLID_ONLY.includes(st.shape) && st.hollow.wall > 0) { q.wall = st.hollow.wall; const o = openOf(q, st.hollow.open); if (o) q.open = o; }
  return q;
}
export const shapeById = id => SHAPES.find(s => s.id === id) || SHAPES[0];

export function setShape(id) { st.shape = shapeById(id).id; invalidateGhost(); emit('ui'); }
export function cycleShape(dir) { const i = SHAPES.findIndex(s => s.id === st.shape); setShape(SHAPES[(i + dir + SHAPES.length) % SHAPES.length].id); }

/* the mesh helper: a gear placed beside another gear of the same module and axis (and overlapping it along the axis)
   moves to the right distance from it (plus the printer fit, as backlash), and its teeth turn to fall in the other's
   gaps. PLANE: the world directions of a gear's outline x and y for each axis (as geom.js builds it). */
const PLANE = { y: [[1, 0, 0], [0, 0, -1]], x: [[0, 1, 0], [0, 0, -1]], z: [[1, 0, 0], [0, 1, 0]] }, DEG = Math.PI / 180;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function meshGear(spec) {
  if (spec.type !== 'gear' || spec.gk || spec.rot || st.hole) return ''; // spur gears only
  const m = gearModule(spec.n, spec.d), A = [0, 0, 0]; A[AX.indexOf(spec.axis)] = 1; const [U, V] = PLANE[spec.axis];
  let best = null;
  for (const g of doc.parts) {
    if (g.type !== 'gear' || g.gk || g.kind !== 'solid' || g.rot || g.axis !== spec.axis || g.hidden || Math.abs(gearModule(g.n, g.d) - m) > 1e-3) continue;
    const dl = spec.p.map((v, i) => v - g.p[i]), t = dot(dl, A), w = dl.map((v, i) => v - t * A[i]), dist = Math.hypot(...w), a = gearCentres(g.n, spec.n, m, prefs.fit);
    if (dist < 1e-6 || Math.abs(t) >= (g.h + spec.h) / 2 - 0.01 || Math.abs(dist - a) > Math.max(3 * m, 0.4 * a)) continue;
    if (!best || Math.abs(dist - a) < best.err) best = { g, w: w.map(v => v / dist), t, a, err: Math.abs(dist - a) };
  }
  if (!best) return '';
  const { g, w, t, a } = best;
  spec.p = g.p.map((v, i) => r3(v + w[i] * a + t * A[i]));
  const th = Math.atan2(dot(w, V), dot(w, U)), f = (th - (g.ph || 0) * DEG) * g.n / (2 * Math.PI), f1 = f - Math.floor(f);
  const ph = (th + Math.PI - (2 * Math.PI / spec.n) * (0.5 - f1)) / DEG; spec.ph = r3(((ph % 360) + 360) % 360);
  return `meshes with the ${g.n}-tooth gear: centres ${fmtLen(a)} ${unitLabel()} apart`;
}
// a standoff's screw hole: the boss's full height, entered from its top (up = the way the boss stands out)
function standoffHole(spec, up) {
  if (st.shape !== 'standoff') return [];
  const so = st.dims.standoff, q = { type: 'screw', kind: 'hole', m: so.m, head: so.head, h: spec.h, d: screwWidest(so.m, so.head), axis: 'y', p: spec.p.slice(), color: 0 };
  const R = matFromTo([0, 1, 0], up); if (!(R[0] === 1 && R[4] === 1 && R[8] === 1)) q.rot = rotOf(R);
  return [q];
}
const shape = makePlaceTool({ id: 'shape', name: 'Shape', hint: '', icon: '', spec: specOf, adjust: meshGear, kids: standoffHole });
Object.defineProperties(shape, {
  sub: { get: () => shapeById(st.shape).name + (st.hole ? ' · carve' : '') },
  hint: { get: () => shapeById(st.shape).hint + ' Alt+scroll resizes it. Press or hold the Shape key to change shape. Carve (H) turns the shape into a cutter that takes a chunk out of what you aim at.' },
  icon: { get: () => shapeById(st.shape).icon }
});
// Alt+scroll: resize the shape before placing it, keeping its proportions
shape.scroll = dir => {
  if (st.shape === 'box') { const f = scaleFactor(Math.max(...st.box), dir); st.box = st.box.map(v => r3(v * f)); }
  else if (st.dims[st.shape]) { // every length grows together (a tube's wall stays)
    const c = st.dims[st.shape], f = scaleFactor(Math.max(...(c.s || [c.d || c.fs || 0, c.h || 0, c.d2 || 0])), dir);
    if (c.s) c.s = c.s.map(v => r3(v * f)); ['d', 'd2', 'h', 't', 'fs'].forEach(k => { if (c[k]) c[k] = r3(c[k] * f); });
  }
  else { const k = st.shape === 'prism' ? 'prism' : 'cyl', c = st[k], f = scaleFactor(Math.max(c.d, c.h), dir); st[k] = { ...c, d: r3(c.d * f), h: r3(c.h * f) }; }
  invalidateGhost(); emit('ui');
};
export default shape;
