// shape tool: one hotbar slot for every shape. The active shape is st.shape.
// Swap shapes with Alt+scroll, by pressing the Shape key again, or by holding it for the radial wheel.
// To add a shape: add an entry to SHAPES (and its part type to geom.js / place.js).
import { makePlaceTool } from './place.js';
import { st } from '../state.js';
import { invalidateGhost } from '../view.js';
import { emit } from '../events.js';
import { r3 } from '../units.js';
import { scaleFactor } from './shared.js';

export const SHAPES = [
  { id: 'box', name: 'Box', spec: () => ({ type: 'box', s: st.box.slice() }), hint: 'Left click places a box on the face you aim at. Right click deletes the part you aim at. R turns it 90°.',
    icon: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z M4 7.5l8 4.5 8-4.5 M12 12v9"/>' },
  { id: 'cyl', name: 'Cylinder', spec: () => ({ type: 'cyl', d: st.cyl.d, h: st.cyl.h, axis: st.cyl.axis }), hint: 'Left click places a cylinder. On a wall it points out of the wall. Right click deletes.',
    icon: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6"/>' },
  { id: 'prism', name: 'Prism', spec: () => ({ type: 'prism', d: st.prism.d, h: st.prism.h, axis: st.prism.axis, sides: st.prism.sides }), hint: 'Left click places a prism (a hexagon by default; set the sides in the panel). Ø is across the corners. Right click deletes.',
    icon: '<path d="M7 4h10l5 8-5 8H7l-5-8z"/><path d="M7 4l3 8-3 8M17 4l-3 8 3 8" opacity=".5"/>' }
];
export const shapeById = id => SHAPES.find(s => s.id === id) || SHAPES[0];

export function setShape(id) { st.shape = shapeById(id).id; invalidateGhost(); emit('ui'); }
export function cycleShape(dir) { const i = SHAPES.findIndex(s => s.id === st.shape); setShape(SHAPES[(i + dir + SHAPES.length) % SHAPES.length].id); }

const shape = makePlaceTool({ id: 'shape', name: 'Shape', hint: '', icon: '', spec: () => shapeById(st.shape).spec() });
Object.defineProperties(shape, {
  sub: { get: () => shapeById(st.shape).name + (st.hole ? ' · carve' : '') },
  hint: { get: () => shapeById(st.shape).hint + ' Alt+scroll resizes it. Press or hold the Shape key to change shape. Carve (H) turns the shape into a cutter that takes a chunk out of what you aim at.' },
  icon: { get: () => shapeById(st.shape).icon }
});
// Alt+scroll: resize the shape before placing it, keeping its proportions
shape.scroll = dir => {
  if (st.shape === 'box') { const f = scaleFactor(Math.max(...st.box), dir); st.box = st.box.map(v => r3(v * f)); }
  else { const k = st.shape === 'prism' ? 'prism' : 'cyl', c = st[k], f = scaleFactor(Math.max(c.d, c.h), dir); st[k] = { ...c, d: r3(c.d * f), h: r3(c.h * f) }; }
  invalidateGhost(); emit('ui');
};
export default shape;
