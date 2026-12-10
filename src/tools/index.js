// tools registry: every tool, switching tools, the hotbar, and middle-click pick.
// To add a tool: create tools/<name>.js with the interface in shared.js, then add it to TOOLS below.
// Which tool sits in which hotbar slot is prefs.hotbar (state.js), rearranged by the user.
import select from './select.js';
import shape, { setShape } from './shape.js';
import drill from './drill.js';
import push from './push.js';
import paint from './paint.js';
import measure from './measure.js';
import erase from './erase.js';
import { partById, typeName } from '../model.js';
import { st, prefs } from '../state.js';
import { cancelHold } from '../ops.js';
import { invalidateGhost } from '../view.js';
import { cast } from '../aim.js';
import { emit } from '../events.js';

export const TOOLS = [select, shape, drill, push, paint, measure, erase];
export const toolById = id => TOOLS.find(t => t.id === id);
// hotbar slot (0-8) holding a tool, or -1
export const slotOf = id => prefs.hotbar.indexOf(id);

export function setTool(id) { if (st.held) cancelHold(); st.tool = id; st.measure = []; invalidateGhost(); emit('ui'); }

// middle click: copy the aimed part's slot and size into the matching tool
export function pick() {
  const h = cast({ holes: true }); const p = h && h.pid ? partById(h.pid) : null; if (!p) return;
  if (p.kind === 'solid') st.active = p.color;
  if (p.type === 'box') st.box = p.s.slice(); else if (p.type === 'prism') st.prism = { d: p.d, h: p.h, axis: p.axis, sides: p.sides }; else st.cyl = { d: p.d, h: p.h, axis: p.axis };
  setShape(p.type); if (st.tool !== 'shape') setTool('shape');
  st.hole = p.kind === 'hole'; emit('ui'); emit('toast', `Picked ${typeName(p).toLowerCase()} size and slot ${st.active + 1}`);
}
