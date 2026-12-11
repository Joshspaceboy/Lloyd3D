// mirror (Modify slot): mirror the selection across a plane. Pick the plane's axis in the panel (X, Y or Z, printer
// axes), then click: the plane goes through the clicked point. Mirrored copy makes new parts; Flip moves the
// selection over. Enter flips the selection in place (the plane through its own middle).
import { groupBox } from '../model.js';
import { st, selIds } from '../state.js';
import { snapPt } from '../grid.js';
import { r3 } from '../units.js';
import { setGhost, ghostBox } from '../view.js';
import { mirrorParts } from '../ops.js';
import { cast } from '../aim.js';
import { emit } from '../events.js';
import { ACCENT } from './shared.js';

const AXN = ['X', 'Z', 'Y']; // printer names of world axes x, y, z
// the plane coordinate under the aim (along world axis k)
const planeAt = hit => hit ? snapPt(hit.point, hit.n).map(r3)[st.mirror.ax] : null;
const mirrored = (b, k, at) => { const min = b.min.slice(), max = b.max.slice(); min[k] = 2 * at - b.max[k]; max[k] = 2 * at - b.min[k]; return { min, max }; };
export default {
  id: 'mirror', name: 'Mirror',
  get sub() { return `${AXN[st.mirror.ax]} · ${st.mirror.copy ? 'copy' : 'flip'}`; },
  hint: 'Select parts first (Select tool). Choose the axis the mirror faces along (X, Y or Z) in the panel, then click: the mirror plane goes through the point you click. Mirrored copy adds the mirror image; Flip moves the parts over. Enter flips the selection in place. For mirrors that keep following your edits, use live symmetry (M).',
  icon: '<path d="M12 2v20" stroke-dasharray="2 2"/><path d="M9 6L3 12l6 6zM15 6l6 6-6 6z" opacity=".8"/>',
  castOpts: () => ({ holes: false }),
  aim(hit) {
    const ids = selIds(); if (!ids.length) { setGhost(null); return ['Select the parts to mirror first (Select tool)']; }
    const at = planeAt(hit), k = st.mirror.ax, b = groupBox(ids); if (at === null) { setGhost(null); return []; }
    const m = mirrored(b, k, at), plane = { min: [0, 1, 2].map(i => i === k ? at - 0.1 : Math.min(b.min[i], m.min[i]) - 3), max: [0, 1, 2].map(i => i === k ? at + 0.1 : Math.max(b.max[i], m.max[i]) + 3) };
    setGhost('mr' + JSON.stringify([at, k, b]), g => { ghostBox(g, m, ACCENT); ghostBox(g, plane, ACCENT); });
    return [`Click to ${st.mirror.copy ? 'add a mirrored copy' : 'flip the selection'} across this ${AXN[k]} plane`, 'Enter flips it in place'];
  },
  primary() {
    const ids = selIds(); if (!ids.length) return emit('toast', 'Select the parts to mirror first (Select tool)');
    const at = planeAt(cast({ holes: false })); if (at !== null) mirrorParts(ids, st.mirror.ax, at, st.mirror.copy);
  },
  secondary() {},
  finish() { const ids = selIds(); if (!ids.length) return false; const b = groupBox(ids), k = st.mirror.ax; mirrorParts(ids, k, (b.min[k] + b.max[k]) / 2, false); return true; }
};
