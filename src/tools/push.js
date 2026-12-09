// push/pull tool: moves the aimed face out (left click) or in (right click) by one grid step.
import { bbox, AX } from '../model.js';
import { st } from '../state.js';
import { axisIdx, curGrid } from '../grid.js';
import { fmtLenU } from '../units.js';
import { setGhost, ghostBox } from '../view.js';
import { pushPull } from '../ops.js';
import { partName, ACCENT } from './shared.js';

export default {
  id: 'push', name: 'Push / pull',
  hint: 'Left click pulls the face out one grid step, right click pushes it in. Works on holes too.',
  icon: '<path d="M4 20h16M7 17h10v-5H7zM12 12V3M9 6l3-3 3 3"/>',
  castOpts: () => ({ holes: st.showHoles }),
  aim(hit, target) {
    if (!target) { setGhost('', null); return []; }
    if (target.locked) { setGhost('', null); return [partName(target)]; }
    const k = axisIdx(hit.n), sg = Math.sign(hit.n.getComponent(k)), bb = bbox(target), step = st.snap ? curGrid() : 1;
    const min = bb.min.slice(), max = bb.max.slice();
    if (sg > 0) { min[k] = bb.max[k]; max[k] = bb.max[k] + step; } else { max[k] = bb.min[k]; min[k] = bb.min[k] - step; }
    if (target.type === 'cyl' && target.axis !== AX[k]) for (let i = 0; i < 3; i++) if (i !== k && AX[i] !== target.axis) { min[i] -= step; max[i] += step; }
    st.aim = { pid: target.id, k, sg };
    setGhost(['push', target.id, k, sg, step, ...bb.min, ...bb.max].join(), g => ghostBox(g, { min, max }, ACCENT));
    return [`${partName(target)}: pull +${fmtLenU(step)}`, 'right click pushes in'];
  },
  primary() { if (st.aim) pushPull(st.aim, 1); },
  secondary() { if (st.aim) pushPull(st.aim, -1); }
};
