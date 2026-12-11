import { openApp } from './harness.mjs';
const h = await openApp(), { page, L, wait, click } = h;
const info = async tag => console.log(tag, await L(`JSON.stringify({ tool: __lloyd.st.tool, draft: __lloyd.st.modelDraft && __lloyd.st.modelDraft.rows, parts: __lloyd.doc().parts.length, sel: __lloyd.selIds ? __lloyd.selIds() : null, comps: __lloyd.st.comps && __lloyd.st.comps.length, toast: document.getElementById('toast').textContent })`));
await L(`(() => { const d = __lloyd.doc(); d.parts = []; d.nextId = 1; __lloyd.redraw(); __lloyd.setView('top'); __lloyd.st.snapParts = false; __lloyd.setTool('modeling'); })()`); await wait(300);
// A: two connected lines (3 points), then leave the tool
for (const p of [[-30, 0, 0], [0, 0, -20], [30, 0, 0]]) await click(p);
await info('A drawn');
await page.keyboard.press('Enter'); await wait(150); await page.keyboard.press('Enter'); await wait(150); await info('A enter enter');
await page.keyboard.press('Digit1'); await wait(300); await info('A after tool 1');
await page.screenshot({ path: '/home/claude/scratch/repro-a.png' });
await click([0, 0, -20]); await wait(200); await info('A click on the lines with select');
await page.keyboard.press('Delete'); await wait(200); await info('A delete');
// B: a finished 2-row model, then select + delete it
await L("__lloyd.setTool('modeling')"); await wait(100); await page.keyboard.press('Escape'); await wait(100);
for (const p of [[-30, 0, 30], [30, 0, 30]]) await click(p); await page.keyboard.press('Enter'); await wait(100);
for (const p of [[-30, 0, 60], [30, 0, 60]]) await click(p); await page.keyboard.press('Enter'); await wait(100); await page.keyboard.press('Enter'); await wait(300);
await info('B finished');
await page.keyboard.press('Digit1'); await wait(200); await click([0, 0, 45]); await wait(200); await info('B select middle');
await click([-30, 0, 30]); await wait(200); await info('B select corner');
await page.keyboard.press('Delete'); await wait(400); await info('B delete corner');
await page.keyboard.press('Delete'); await wait(400); await info('B delete again');
await page.screenshot({ path: '/home/claude/scratch/repro-b.png' });
await h.done();
