// pattern tool: paints the texture creator's pattern (st.pattern, made from slot colours) onto the face you click,
// or onto the whole part with Alt+click. Over everything or this colour only. Right click picks up a colour.
// Type image puts a picture on in the chosen slot colours (centred where you click; Alt+click: on every side).
import { doc, localOf, compPts, images } from '../model.js';
import { st } from '../state.js';
import { setGhost, ghostComp } from '../view.js';
import { addPaint } from '../ops.js';
import { castComp } from '../aim.js';
import { partName, pickSlot } from './shared.js';

export default {
  id: 'pattern', name: 'Pattern',
  hint: 'Make a pattern below from your slot colours, then left click a face to paint it on, or Alt+click to cover the whole part. Right click picks up a colour.',
  icon: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10l6-6M4 16L16 4M8 20L20 8M14 20l6-6"/>',
  castOpts: () => ({ holes: false }),
  aim(hit, target) {
    st.aim = null;
    if (!(target && target.kind === 'solid')) { setGhost('', null); return []; }
    if (target.locked) { setGhost('', null); return [partName(target)]; }
    const pic = st.pattern.type === 'image';
    if (pic && !images.has(st.pattern.img)) { setGhost('', null); return ['Pick or add a picture first']; }
    st.aim = { pid: target.id, at: localOf(target, hit.point.toArray()) };
    const c0 = doc.palette[st.pattern.slots[0]], { comp } = castComp({ holes: false }, true), q = comp && comp.pid === target.id ? compPts(target, comp) : null;
    setGhost('pat' + (q ? JSON.stringify(q.pts) : target.id) + c0, g => { if (q) ghostComp(g, q, c0); });
    return [pic ? `Picture on this face (${images.get(st.pattern.img).name})` : `Pattern this face (${st.pattern.type})`, pic ? 'Alt+click: on every side' : 'Alt+click: the whole part', st.paint.over ? 'over everything' : 'this colour only'];
  },
  primary(e) { if (st.aim) addPaint(st.aim.pid, { t: 'pattern', at: st.aim.at, pat: st.pattern, over: st.paint.over, whole: !!(e && e.altKey) }); },
  secondary() { pickSlot(); }
};
