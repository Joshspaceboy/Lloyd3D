// spray tool: scatters dots of the active slot, densest along the stroke; more passes fill it in.
import { st } from '../state.js';
import { makeStrokeTool } from './stroke.js';

export default makeStrokeTool({
  id: 'spray', name: 'Spray',
  hint: 'Press and drag to spray dots of the active slot; go over it again to fill in. Set the density and dot size below. Alt+scroll sizes the spray. Right click picks up a colour.',
  icon: '<rect x="7" y="10" width="7" height="11" rx="1.5"/><path d="M9 10V7h3v3M12 7h2"/><circle cx="18" cy="5" r="1"/><circle cx="21" cy="8" r="1"/><circle cx="17.5" cy="9.5" r="1"/>',
  layer: () => ({ t: 'spray', r: st.paint.r, slot: st.active, density: st.paint.density, dot: st.paint.dot, seed: Math.floor(Math.random() * 1e6) })
});
