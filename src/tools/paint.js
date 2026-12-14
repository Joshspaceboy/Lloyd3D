// bucket tool (id 'paint'): fills with the active filament slot. "Over everything" colours the whole part and clears its
// paint; "This colour only" fills the connected area of the colour you click, stopping at other colours.
// Shares the Paint slot with Face, Brush, Spray and Pattern. Right click picks up the colour under the aim.
// In Texture mode (st.texture.on) it puts the chosen 3D texture on the whole part instead; right click takes it off.
import { doc, localOf } from '../model.js';
import { st } from '../state.js';
import { cachedGeo } from '../geom.js';
import { setGhost, ghostEdges } from '../view.js';
import { paintBucket, setTexture, clearTexture } from '../ops.js';
import { partName, pickSlot, texLayer, texName, texReady, ACCENT } from './shared.js';

export default {
  id: 'paint', name: 'Bucket',
  hint: 'Left click fills with the active slot: over everything (the whole part), or this colour only (stops where other colours start). Right click picks up a colour. Press 8 again for Face, Brush, Spray and Pattern.',
  icon: '<path d="M5 13l7-7 6 6-7 7zM12 6l2.5-2.5 6 6L18 12M7.5 15.5 5 18"/><path d="M19.5 16c1 1.5 1.3 2.4 1.3 3a1.3 1.3 0 0 1-2.6 0c0-.6.3-1.5 1.3-3z"/>',
  castOpts: () => ({ holes: false }),
  aim(hit, target) {
    if (!(target && target.kind === 'solid')) { setGhost('', null); return []; }
    if (target.locked) { setGhost('', null); return [partName(target)]; }
    st.aim = { pid: target.id, at: localOf(target, hit.point.toArray()) };
    if (st.texture.on) {
      setGhost('ptex' + target.id, g => { const c = cachedGeo(target.id); if (c) ghostEdges(g, c.edges, ACCENT); });
      return [`${texName(st.texture.type)} texture on all of ${partName(target)}`, target.tex && target.tex.length ? 'replaces its texture · right click takes it off' : 'right click takes a texture off'];
    }
    setGhost('paint' + target.id + st.active + doc.palette[st.active], g => { const c = cachedGeo(target.id); if (c) ghostEdges(g, c.edges, doc.palette[st.active]); });
    return [`Fill ${partName(target)} slot ${st.active + 1}`, st.paint.over ? 'over everything' : 'this colour only'];
  },
  primary() { if (!st.aim) return; if (st.texture.on) { if (texReady()) setTexture(st.aim.pid, texLayer('whole', null, st.aim.at)); } else paintBucket(st.aim.pid, st.active, st.paint.over, st.aim.at); },
  secondary() { if (st.texture.on) { if (st.aim) clearTexture(st.aim.pid); } else pickSlot(); }
};
