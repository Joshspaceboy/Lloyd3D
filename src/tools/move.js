// move tool: left click picks a part up and drops it; right click selects or cancels. Shares hotbar slot 1 with Select.
import { partById, ext, bbox, groupBox } from '../model.js';
import { st, selectOnly, toggleSelect, selIds } from '../state.js';
import { setGhost, ghostBox } from '../view.js';
import { pickUp, drop, cancelHold, scaleParts, scaleHeld } from '../ops.js';
import { cast } from '../aim.js';
import { emit } from '../events.js';
import { partName, ACCENT, scaleFactor, gizmoTip, carryAim } from './shared.js';

export default {
  id: 'move', name: 'Move', gizmo: true,
  hint: 'Left click a part to pick it up, left click again to drop it. Right click selects. Ctrl+click adds to the selection. Drag the coloured arrows to move the selection along one axis. Alt+scroll resizes the selection or the part you carry.',
  icon: '<path d="M12 3v18M3 12h18M12 3 9 6M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>',
  castOpts: () => ({ holes: true }),
  aim(hit, target) {
    const gt = gizmoTip(); if (gt) return gt;
    if (st.held) return carryAim(hit, 'Click to drop');
    if (target) { setGhost('sel' + target.id + JSON.stringify(target.p), g => ghostBox(g, bbox(target), ACCENT)); return [partName(target), 'click to pick up']; }
    setGhost('', null); return [];
  },
  primary(e) {
    if (st.held) return drop();
    const h = cast({ holes: true }); const p = h && h.pid ? partById(h.pid) : null;
    if (e.ctrlKey || e.metaKey) { if (p) { toggleSelect(p.id); emit('ui'); } return; }
    if (p && p.locked) { selectOnly(p.id); emit('ui'); return emit('toast', 'That part is locked'); }
    if (p) pickUp(p.id); else { selectOnly(null); emit('ui'); }
  },
  // Alt+scroll: resize the carried part, or the selection about its bottom centre
  scroll(dir) {
    if (st.held) { const hp = partById(st.held.id); if (hp) scaleHeld(scaleFactor(Math.max(...ext(hp)), dir)); return; }
    const ids = selIds(); if (!ids.length) return emit('toast', 'Select parts first, then Alt+scroll to resize');
    const bb = groupBox(ids); scaleParts(ids, scaleFactor(Math.max(...bb.max.map((v, i) => v - bb.min[i])), dir));
  },
  secondary(e) {
    if (st.held) return cancelHold();
    const h = cast({ holes: true }); const p = h && h.pid ? partById(h.pid) : null;
    if (e.ctrlKey || e.metaKey) { if (p) toggleSelect(p.id); } else selectOnly(p ? p.id : null);
    emit('ui');
  }
};
