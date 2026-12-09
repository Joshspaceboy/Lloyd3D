// paint tool: colours a whole part with the active filament slot; right click copies a part's slot.
import { doc, partById } from '../model.js';
import { st } from '../state.js';
import { cachedGeo } from '../geom.js';
import { setGhost, ghostEdges } from '../view.js';
import { setColor } from '../ops.js';
import { emit } from '../events.js';
import { partName } from './shared.js';

export default {
  id: 'paint', name: 'Paint',
  hint: 'Left click paints the part with the active slot. Right click copies a part’s slot.',
  icon: '<path d="M5 13l7-7 6 6-7 7zM12 6l2.5-2.5 6 6L18 12M7.5 15.5 5 18"/><path d="M19.5 16c1 1.5 1.3 2.4 1.3 3a1.3 1.3 0 0 1-2.6 0c0-.6.3-1.5 1.3-3z"/>',
  castOpts: () => ({ holes: false }),
  aim(hit, target) {
    if (!(target && target.kind === 'solid')) { setGhost('', null); return []; }
    if (target.locked) { setGhost('', null); return [partName(target)]; }
    st.aim = { pid: target.id };
    setGhost('paint' + target.id + st.active + doc.palette[st.active], g => { const c = cachedGeo(target.id); if (c) ghostEdges(g, c.edges, doc.palette[st.active]); });
    return [`Paint ${partName(target)} slot ${st.active + 1}`];
  },
  primary() { if (st.aim) setColor(st.aim.pid, st.active); },
  secondary() { if (!st.aim) return; const p = partById(st.aim.pid); st.active = p.color; emit('ui'); }
};
