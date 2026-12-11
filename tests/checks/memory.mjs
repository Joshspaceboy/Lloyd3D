// graphics memory must not grow with redraws or moves (a leak here filled the GPU and crashed the whole browser):
// swiftshader keeps the "GPU" memory in Chrome's GPU process, so its size is what we watch
import { execSync } from 'node:child_process';
import { paintedCube3mf } from './_files.mjs';

const gpuMB = () => { try { return execSync("ps -eo rss,args | grep -- '--type=gpu-process' | grep -v grep || true").toString().trim().split('\n').filter(Boolean).reduce((s, l) => s + parseInt(l, 10), 0) / 1024; } catch (e) { return 0; } };
export default async ({ page, L, wait, parts, check }) => {
  if (!gpuMB()) return check('graphics memory (skipped: no GPU process to watch on this system)', true);
  await L("__lloyd.setView('top'); __lloyd.setTool('brush'); __lloyd.st.active = 3"); await wait(300);
  const [x, y] = await L('__lloyd.screenOf([-10, 2.5, 0])');
  for (let s = 0; s < 6; s++) { await page.mouse.move(x - 120, y - 30 + s * 10); await page.mouse.down(); await page.mouse.move(x + 120, y - 30 + s * 10, { steps: 40 }); await page.mouse.up(); await wait(100); }
  for (let k = 0; k < 20; k++) { await L('__lloyd.redraw()'); await wait(20); } // settle
  const a = gpuMB(); for (let k = 0; k < 150; k++) { await L('__lloyd.redraw()'); await wait(20); } const b = gpuMB();
  check('150 redraws with a painted part leave graphics memory flat', b - a < 20, `${a.toFixed(0)} -> ${b.toFixed(0)} MB`);
  const n0 = await parts(); await page.setInputFiles('#importFile', { name: 'cube.3mf', mimeType: 'application/octet-stream', buffer: paintedCube3mf() });
  await page.waitForFunction(n => window.__lloyd.doc().parts.length > n, n0); await wait(300);
  const c = gpuMB(); for (let k = 0; k < 150; k++) { await L('(() => { const p = __lloyd.doc().parts.at(-1); p.p[0] += 0.5; __lloyd.redraw(); })()'); await wait(20); } const d = gpuMB();
  check('150 moves of a coloured imported model leave graphics memory flat', d - c < 20, `${c.toFixed(0)} -> ${d.toFixed(0)} MB`);
  await L("(() => { __lloyd.doc().palette[3] = '#00ff00'; __lloyd.redraw(); })()"); await wait(200);
  check('changing a slot colour still recolours painted parts', (await L('__lloyd.paintedSlots(1)')).includes(3));
};
