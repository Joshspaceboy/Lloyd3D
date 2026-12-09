// delete tool: left click deletes the part or hole you aim at (holes go with their part).
import { st } from '../state.js';
import { bbox } from '../model.js';
import { setGhost, ghostBox } from '../view.js';
import { delPart } from '../ops.js';
import { cast } from '../aim.js';
import { partName, HOLE_RED } from './shared.js';

export default {
  id: 'erase', name: 'Delete',
  hint: 'Left click deletes the part or hole you aim at. Holes go with their part.',
  icon: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10 11v6M14 11v6"/>',
  castOpts: () => ({ holes: st.showHoles }),
  aim(hit, target) {
    if (!target) { setGhost('', null); return []; }
    setGhost('er' + target.id, g => ghostBox(g, bbox(target), HOLE_RED));
    return [`Delete ${partName(target)}`];
  },
  primary() { const h = cast({ holes: st.showHoles }); if (h && h.pid) delPart(h.pid); },
  secondary() {}
};
