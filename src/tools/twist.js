// twist (Modify slot): click a part to twist it (the panel's angle, end to end, about its own X, Y or Z); Alt+scroll
// twists the aimed part (or the selection) 15° more or less; right click takes a twist off. Works on every kind of
// part, and the holes in it twist with it.
import { partById, bbox } from '../model.js';
import { st, selIds } from '../state.js';
import { setGhost, ghostBox } from '../view.js';
import { setTwist } from '../ops.js';
import { cast } from '../aim.js';
import { ACCENT, partName } from './shared.js';

const AXN = ['X', 'Z', 'Y']; // printer names of world axes x, y, z
const idsFor = pid => { const sel = selIds(); return sel.includes(pid) ? sel : [pid]; };
export default {
  id: 'twist', name: 'Twist',
  get sub() { return `${st.twist.a}° about ${AXN[st.twist.ax]}`; },
  hint: 'Click a part to twist it by the angle in the panel, end to end about its own axis (Z = up). Alt+scroll twists the part you aim at 15° more or less; right click takes the twist off. Clicking a selected part twists the whole selection. The part stays editable; its twist is in the part panel.',
  icon: '<path d="M6 3h12M6 21h12"/><path d="M7 3c0 6 10 6 10 9s-10 3-10 9M17 3c0 6-10 6-10 9s10 3 10 9" opacity=".75"/>',
  castOpts: () => ({ holes: true }),
  aim(hit) {
    const p = hit && hit.pid ? partById(hit.pid) : null;
    setGhost(p ? 'tw' + p.id + JSON.stringify(bbox(p)) : null, p ? g => ghostBox(g, bbox(p), ACCENT) : null);
    if (!p) return [];
    const now = p.twist && p.twist.a ? `twisted ${p.twist.a}° about ${AXN[p.twist.ax ?? 1]} now` : 'not twisted';
    return [`Click to twist ${partName(p)} ${st.twist.a}° about ${AXN[st.twist.ax]}`, `${now} · Alt+scroll ±15° · right click removes`];
  },
  primary() { const h = cast({ holes: true }); if (h && h.pid) setTwist(idsFor(h.pid), () => st.twist.a, st.twist.ax); },
  secondary() { const h = cast({ holes: true }); if (h && h.pid) setTwist(idsFor(h.pid), () => 0); },
  scroll(dir) {
    const h = cast({ holes: true }), ids = h && h.pid ? idsFor(h.pid) : selIds(); if (!ids.length) return;
    setTwist(ids, p => (p.twist ? p.twist.a : 0) + 15 * dir, null, true);
  }
};
