// tools registry: the hotbar order, switching tools, and middle-click pick.
// To add a tool: create tools/<name>.js with the interface in shared.js, then add it to TOOLS below.
import select from './select.js';
import box from './box.js';
import cyl from './cyl.js';
import drill from './drill.js';
import push from './push.js';
import paint from './paint.js';
import measure from './measure.js';
import erase from './erase.js';
import { partById } from '../model.js';
import { st } from '../state.js';
import { cancelHold } from '../ops.js';
import { invalidateGhost } from '../view.js';
import { cast } from '../aim.js';
import { emit } from '../events.js';

export const TOOLS = [select, box, cyl, drill, push, paint, measure, erase];
export const toolById = id => TOOLS.find(t => t.id === id);

export function setTool(id) { if (st.held) cancelHold(); st.tool = id; st.measure = []; invalidateGhost(); emit('ui'); }

// middle click: copy the aimed part's slot and size into the matching tool
export function pick() {
  const h = cast({ holes: st.showHoles }); const p = h && h.pid ? partById(h.pid) : null; if (!p) return;
  if (p.kind === 'solid') st.active = p.color;
  if (p.type === 'box') { st.box = p.s.slice(); if (st.tool !== 'box') setTool('box'); } else { st.cyl = { d: p.d, h: p.h, axis: p.axis }; if (st.tool !== 'cyl') setTool('cyl'); }
  st.hole = p.kind === 'hole'; emit('ui'); emit('toast', `Picked ${p.type === 'box' ? 'box' : 'cylinder'} size and slot ${st.active + 1}`);
}
