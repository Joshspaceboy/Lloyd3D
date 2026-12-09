// box tool: places boxes (or box-shaped holes in hole mode).
import { makePlaceTool } from './place.js';

export default makePlaceTool({
  id: 'box', name: 'Box',
  hint: 'Left click places the box on the face you aim at. Right click deletes the part you aim at. R turns it 90°.',
  icon: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z M4 7.5l8 4.5 8-4.5 M12 12v9"/>'
});
