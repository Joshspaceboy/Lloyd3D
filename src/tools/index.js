// tools registry: every tool, switching tools, the hotbar, and middle-click pick.
// To add a tool: create tools/<name>.js with the interface in shared.js, then add it to TOOLS below.
// Which tool sits in which hotbar slot is prefs.hotbar (state.js), rearranged by the user.
import select from './select.js';
import move from './move.js';
import shape, { setShape } from './shape.js';
import drill from './drill.js';
import push from './push.js';
import paint from './paint.js';
import face from './face.js';
import brush from './brush.js';
import spray from './spray.js';
import pattern from './pattern.js';
import measure from './measure.js';
import erase from './erase.js';
import scale from './scale.js';
import line from './line.js';
import modeling from './modeling.js';
import sketch from './sketch.js';
import revolve from './revolve.js';
import copies from './copies.js';
import twist from './twist.js';
import mirror from './mirror.js';
import mold from './mold.js';
import chisel from './chisel.js';
import smooth from './smooth.js';
import refscale from './refscale.js';
import layflat from './layflat.js';
import joint from './joint.js';
import { partById, typeName, openSides } from '../model.js';
import { st, prefs } from '../state.js';
import { cancelHold } from '../ops.js';
import { setGhost } from '../view.js';
import { cast } from '../aim.js';
import { emit } from '../events.js';

export const TOOLS = [select, move, shape, line, sketch, modeling, drill, joint, push, mold, chisel, smooth, refscale, scale, revolve, copies, twist, mirror, layflat, paint, face, brush, spray, pattern, measure, erase];
export const toolById = id => TOOLS.find(t => t.id === id);
// tools that share one hotbar slot (named by the first): press the slot key again for the next, hold it for a wheel.
// The Shape tool works the same way with its shapes (shape.js).
export const GROUPS = { select: ['select', 'move'], drill: ['drill', 'joint'], line: ['line', 'sketch'], push: ['push', 'mold', 'chisel', 'smooth'], scale: ['scale', 'revolve', 'copies', 'twist', 'mirror', 'layflat'], paint: ['paint', 'face', 'brush', 'spray', 'pattern'] };
export const groupHead = id => Object.keys(GROUPS).find(h => GROUPS[h].includes(id)) || id;
// hotbar slot (0-8) holding a tool, its own or its group's, or -1
export const slotOf = id => { const i = prefs.hotbar.indexOf(id); return i >= 0 ? i : prefs.hotbar.indexOf(groupHead(id)); };

// the tool a group's slot stands for right now: the one last picked in that group, else the group's first tool
export const groupTool = head => st.groupPick[head] || head;
// switching tools: the tool being left finishes or drops what it has in progress (its leave()), and its ghost goes
export function setTool(id) { if (st.held) cancelHold(); const was = toolById(st.tool); if (was && was.id !== id && was.leave) was.leave(); setGhost(null); st.tool = id; if (groupHead(id) !== id || GROUPS[id]) st.groupPick[groupHead(id)] = id; st.measure = []; emit('ui'); }

// middle click: copy the aimed part's slot and size into the matching tool
export function pick() {
  const h = cast({ holes: true }); const p = h && h.pid ? partById(h.pid) : null; if (!p) return;
  if (p.kind === 'solid') st.active = p.color;
  if (p.type === 'model') { // a model: its settings into the Modeling tool
    ['surf', 'caps', 'th'].forEach(k => { if (p[k] !== undefined) st.modeling[k] = p[k]; }); st.modeling.loop = !!p.loop;
    if (p.kind === 'solid') st.active = p.color; st.hole = p.kind === 'hole'; if (st.tool !== 'modeling') setTool('modeling'); emit('ui'); return emit('toast', `Picked the model's settings and slot ${st.active + 1}`);
  }
  if (p.type === 'line') { // a line: its settings into the Line tool
    ['curve', 'prof', 'th', 'ft', 'sag', 'ends'].forEach(k => { if (p[k] !== undefined) st.line[k] = p[k]; }); st.line.loop = !!p.loop;
    if (p.kind === 'solid') st.active = p.color; st.hole = p.kind === 'hole'; if (st.tool !== 'line') setTool('line'); emit('ui'); return emit('toast', `Picked the line's settings and slot ${st.active + 1}`);
  }
  if (p.type === 'poly' || p.type === 'mesh') { emit('ui'); return emit('toast', `Picked slot ${st.active + 1} (${p.type === 'mesh' ? 'an imported mesh' : 'an editable solid'} has no size to copy)`); }
  let id = p.type;
  if (p.type === 'box') st.box = p.s.slice(); else if (p.type === 'prism') st.prism = { d: p.d, h: p.h, axis: p.axis, sides: p.sides };
  else if (p.type === 'cyl' && p.open === 'both' && p.wall) { id = 'tube'; st.dims.tube = { d: p.d, h: p.h, axis: p.axis, wall: p.wall }; }
  else if (p.type === 'cyl') st.cyl = { d: p.d, h: p.h, axis: p.axis };
  else { const d = st.dims[p.type]; Object.keys(d).forEach(k => { if (k !== 'turn' && p[k] !== undefined) d[k] = JSON.parse(JSON.stringify(p[k])); }); }
  if (id !== 'tube' && p.kind === 'solid') st.hollow = p.wall ? { wall: p.wall, open: openSides(p) } : { ...st.hollow, wall: 0 };
  setShape(id); if (st.tool !== 'shape') setTool('shape');
  st.hole = p.kind === 'hole'; emit('ui'); emit('toast', `Picked ${typeName(p).toLowerCase()} size and slot ${st.active + 1}`);
}
