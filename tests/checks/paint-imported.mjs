// paint layers start from a part's own colour, or from an imported mesh's colours, which stay underneath
import { paintedCube3mf } from './_files.mjs';

export default async ({ page, L, wait, click, parts, part, check }) => {
  await L("__lloyd.setView('top'); __lloyd.st.paint.over = false; __lloyd.st.active = 5; __lloyd.setTool('face')"); await wait(300);
  await click([55, 8, 25]); await wait(300);
  check('Face paint on a plain part still paints that face', JSON.stringify(await L('__lloyd.paintedSlots(6)')) === JSON.stringify([1, 5]), JSON.stringify(await L('__lloyd.paintedSlots(6)')));
  const n0 = await parts(); await page.setInputFiles('#importFile', { name: 'cube.3mf', mimeType: 'application/octet-stream', buffer: paintedCube3mf() });
  await page.waitForFunction(n => window.__lloyd.doc().parts.length > n, n0, { timeout: 20000 }); await wait(300);
  const cube = await L('JSON.stringify(__lloyd.doc().parts.at(-1))').then(JSON.parse);
  // move it clear of the sample, then paint its top face slot 6
  await L(`(() => { const p = __lloyd.doc().parts.at(-1); p.p = [-60, 5, -40]; __lloyd.redraw(); })()`); await wait(300);
  await L('__lloyd.st.active = 6'); await click([-60, 10, -40]); await wait(300);
  const slots = await L(`__lloyd.paintedSlots(${cube.id})`);
  check('painting an imported mesh keeps its file colours under the new paint', slots.includes(6) && cube.cmap.every(s => slots.includes(s)), JSON.stringify([slots, cube.cmap]));
};
