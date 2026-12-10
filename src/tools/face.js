// face tool: paints the face you click with the active slot (a face stops at edges sharper than 30°, so a cylinder's
// curved side is one face). "This colour only" keeps to the colour you click. Right click picks up a colour.
import { doc, localOf, compPts } from '../model.js';
import { st } from '../state.js';
import { setGhost, ghostComp } from '../view.js';
import { addPaint } from '../ops.js';
import { castComp } from '../aim.js';
import { partName, pickSlot } from './shared.js';

export default {
  id: 'face', name: 'Face',
  hint: 'Left click paints one face with the active slot, over everything or this colour only. Right click picks up a colour.',
  icon: '<path d="M4 8l8-4 8 4-8 4z" fill="currentColor" fill-opacity=".35"/><path d="M4 8v8l8 4V12M20 8v8l-8 4"/>',
  castOpts: () => ({ holes: false }),
  aim(hit, target) {
    st.aim = null;
    if (!(target && target.kind === 'solid')) { setGhost('', null); return []; }
    if (target.locked) { setGhost('', null); return [partName(target)]; }
    st.aim = { pid: target.id, at: localOf(target, hit.point.toArray()) };
    const { comp } = castComp({ holes: false }, true), q = comp && comp.pid === target.id ? compPts(target, comp) : null;
    setGhost('face' + (q ? JSON.stringify(q.pts) : target.id) + doc.palette[st.active], g => { if (q) ghostComp(g, q, doc.palette[st.active]); });
    return [`Paint this face slot ${st.active + 1}`, st.paint.over ? 'over everything' : 'this colour only'];
  },
  primary() { if (st.aim) addPaint(st.aim.pid, { t: 'face', at: st.aim.at, slot: st.active, over: st.paint.over }); },
  secondary() { pickSlot(); }
};
