// select/move tool: left click picks a part up and drops it; right click selects or cancels.
import { partById, ext, bbox } from '../model.js';
import { st } from '../state.js';
import { placeCenter } from '../grid.js';
import { setGhost, ghostBox } from '../view.js';
import { pickUp, drop, cancelHold, moveHeld } from '../ops.js';
import { cast } from '../aim.js';
import { emit } from '../events.js';
import { partName, ACCENT } from './shared.js';

export default {
  id: 'select', name: 'Move',
  hint: 'Left click a part to pick it up, left click again to drop it. Right click selects without moving, or cancels a move.',
  icon: '<path d="M12 3v18M3 12h18M12 3 9 6M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>',
  castOpts: () => ({ holes: st.showHoles }),
  aim(hit, target) {
    if (st.held) {
      const hp = partById(st.held.id);
      if (hit && hp) moveHeld(placeCenter(hit, ext(hp), hp.kind === 'hole' && !hit.floor), hit.pid);
      setGhost('held' + st.held.id + (hp ? hp.p.join() : ''), hp ? g => ghostBox(g, bbox(hp), 0xffffff) : null);
      return ['Click to drop', 'R rotates · right click cancels'];
    }
    if (target) { setGhost('sel' + target.id + JSON.stringify(target.p), g => ghostBox(g, bbox(target), ACCENT)); return [partName(target), 'click to pick up']; }
    setGhost('', null); return [];
  },
  primary() {
    if (st.held) return drop();
    const h = cast({ holes: st.showHoles }); const p = h && h.pid ? partById(h.pid) : null;
    if (p) pickUp(p.id); else { st.sel = null; emit('ui'); }
  },
  secondary() {
    if (st.held) return cancelHold();
    const h = cast({ holes: st.showHoles }); const p = h && h.pid ? partById(h.pid) : null;
    st.sel = p ? p.id : null; emit('ui');
  }
};
