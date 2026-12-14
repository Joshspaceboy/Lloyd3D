// face tool: paints the face you click with the active slot (a face stops at edges sharper than 30°, so a cylinder's
// curved side is one face). "This colour only" keeps to the colour you click. Right click picks up a colour.
// In Texture mode it puts the chosen 3D texture on that face instead; right click smooths the face again.
import { doc, localOf, compPts } from '../model.js';
import { st } from '../state.js';
import { setGhost, ghostComp } from '../view.js';
import { addPaint, addTexture } from '../ops.js';
import { emit } from '../events.js';
import { castComp } from '../aim.js';
import { partName, pickSlot, texLayer, texName, texReady, ACCENT } from './shared.js';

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
    const col = st.texture.on ? ACCENT : doc.palette[st.active];
    setGhost('face' + (q ? JSON.stringify(q.pts) : target.id) + col, g => { if (q) ghostComp(g, q, col); });
    if (st.texture.on) return [`${texName(st.texture.type)} texture on this face`, 'right click smooths the face'];
    return [`Paint this face slot ${st.active + 1}`, st.paint.over ? 'over everything' : 'this colour only'];
  },
  primary() { if (!st.aim) return; if (st.texture.on) { if (texReady()) addTexture(st.aim.pid, texLayer('face', st.aim.at)); } else addPaint(st.aim.pid, { t: 'face', at: st.aim.at, slot: st.active, over: st.paint.over }); },
  secondary() {
    if (!st.texture.on) return pickSlot();
    if (st.aim && !addTexture(st.aim.pid, { t: 'face', at: st.aim.at.map(v => Math.round(v * 1000) / 1000), type: 'none' })) emit('toast', 'This part has no texture to smooth');
  }
};
