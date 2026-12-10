// brush tool: paints a solid round stroke with the active slot.
import { st } from '../state.js';
import { makeStrokeTool } from './stroke.js';

export default makeStrokeTool({
  id: 'brush', name: 'Brush',
  hint: 'Press and drag across parts to paint with the active slot. Alt+scroll sizes the brush. Right click picks up a colour.',
  icon: '<path d="M14 4l6 6-8 8-3-3z"/><path d="M9 15c-2 0-4 1-4 3 0 1-1 2-2 2 2 1 6 0 6-3"/>',
  layer: () => ({ t: 'stroke', r: st.paint.r, slot: st.active })
});
