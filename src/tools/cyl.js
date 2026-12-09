// cylinder tool: places cylinders; on a wall it points out of the wall.
import { makePlaceTool } from './place.js';

export default makePlaceTool({
  id: 'cyl', name: 'Cylinder',
  hint: 'Left click places. On a wall it points out of the wall. Right click deletes.',
  icon: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6"/>'
});
