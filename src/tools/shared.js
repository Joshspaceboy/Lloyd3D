// shared helpers for tools.
// Tool interface (every file in tools/ exports one object like this):
//   id, name, hint, icon (SVG inner markup)
//   castOpts()        -> options for cast(): which things the aim ray may hit
//   aim(hit, target)  -> list of tooltip lines; sets st.aim and the ghost for the pending action
//   primary()         -> left click
//   secondary()       -> right click
//   scroll(dir)       -> optional: Alt+scroll, dir = +1 grow or -1 shrink
import { st } from '../state.js';
import { curGrid } from '../grid.js';

import { typeName } from '../model.js';
export const partName = p => (p.kind === 'hole' ? 'Hole' : typeName(p)) + ' ' + p.id + (p.locked ? ' (locked)' : '');
export const HOLE_RED = 0xff5a4e;
// resize factor that changes the largest dimension L by one grid step (keeps proportions)
export function scaleFactor(L, dir) { const step = st.snap ? curGrid() : 1; return Math.max(step, L + dir * step) / L; }
export const ACCENT = 0xff7a1a;
