// Options (File > Options…): graphics card and smoothing (at the next start), resolution, texture threads, Light preview
// at start, and in the Windows app the memory for big models; the Windows app's update notice; the Drill's Light puck.
export default async ({ page, L, wait, click, addPart, check }) => {
  const shown = id => L(`!document.getElementById('${id}').hidden`);
  const reboot = async () => { await page.reload(); await wait(2000); await L("document.getElementById('start').hidden = true; document.getElementById('intro').hidden = true; __lloyd.st.cursorMode = true"); };
  await page.click('#fileBtn'); await page.click('#optsBtn'); await wait(200);
  check('File > Options… opens the options, naming the graphics card in use', await L("document.getElementById('options').open && /Drawing with: \\S/.test(document.getElementById('opCard').textContent)"), await L("document.getElementById('opCard').textContent"));
  check('memory is for the Windows app only (the browser decides it)', await L("document.getElementById('opMem').disabled && /browser decides/.test(document.getElementById('opMemNote').textContent)"));
  const ratio = () => L("document.querySelector('canvas').width / document.querySelector('canvas').clientWidth");
  const r0 = await ratio(); await page.selectOption('#opRes', '0.5'); await wait(200); const r1 = await ratio();
  check('Resolution 50% draws half the pixels across, at once', Math.abs(r1 / r0 - 0.5) < 0.02, String([r0, r1]));
  await page.selectOption('#opRes', '1'); await page.selectOption('#opThreads', '1'); await wait(100);
  check('Texture threads sets how many build at once', (await L('JSON.stringify(__lloyd.threadInfo())').then(JSON.parse)).now === 1);
  await page.selectOption('#opThreads', '0'); await page.selectOption('#opGpu', 'high'); await page.uncheck('#opAa'); await page.check('#opLight'); await wait(200);
  check('graphics card and smoothing ask for a reload', await shown('opRestart') && /Reload now/.test(await L("document.getElementById('opRestart').textContent")));
  await page.click('#opClose'); await reboot();
  check('after it: the renderer was made for the high-performance card without smoothing, and Light preview starts on', await L("(() => { const g = __lloyd.gfxInfo(); return g.gpu === 'high' && g.aa === false && __lloyd.st.texLight === true; })()") && (await L("document.querySelector('canvas').getContext('webgl2').getContextAttributes().antialias")) === false);
  await L("(() => { const p = JSON.parse(localStorage.getItem('lloyd3d.prefs')); p.gpu = 'auto'; p.aa = true; p.light = false; localStorage.setItem('lloyd3d.prefs', JSON.stringify(p)); })()"); await reboot();
  check('…and back to the usual', await L("__lloyd.gfxInfo().aa === true && __lloyd.st.texLight === false"));
  // the Windows app: memory, restart, updates
  await L(`(() => { window.__calls = []; let upd = null; window.lloydDesktop = { save: async () => null, info: async () => ({ version: '0.6.0', settings: { memoryMB: 0, gpu: 'auto' }, totalMB: 16384, cores: 8, packaged: true }),
    setSettings: async s => { window.__calls.push(['set', s]); return s; }, restart: async () => window.__calls.push(['restart']), onUpdate: fn => { upd = fn; }, updateState: async () => null,
    installUpdate: async () => window.__calls.push(['install']) }; window.__upd = m => upd(m); })()`);
  await L('__lloyd.bindUpdatesForCheck()');
  await page.click('#fileBtn'); await page.click('#optsBtn'); await wait(300);
  check('in the Windows app the memory choices fit the computer (up to 4 GB, the most a window can use)', await L("!document.getElementById('opMem').disabled && [...document.getElementById('opMem').options].map(o => o.text).join() === 'Automatic,1 GB,2 GB,3 GB,4 GB'") && /16 GB of memory/.test(await L("document.getElementById('opMemNote').textContent")));
  await page.selectOption('#opMem', '4096'); await wait(200); await page.click('#opRestart'); await wait(200);
  const calls = await L('JSON.stringify(window.__calls)').then(JSON.parse);
  check('choosing 4 GB saves it for the app and Restart now restarts it', calls.some(c => c[0] === 'set' && c[1].memoryMB === 4096) && calls.some(c => c[0] === 'restart'), JSON.stringify(calls));
  await page.click('#opClose');
  await page.click('#fileBtn'); await page.click('#aboutBtn'); await wait(300); const ver = await L("document.getElementById('aboutVer').textContent"); await page.keyboard.press('Escape');
  check('the About panel shows the app\'s own version', ver === 'v0.6.0 for Windows', ver);
  await L("window.__upd({ state: 'ready', version: '0.6.1' })"); await wait(100);
  check('a downloaded update says so, with Restart now', await shown('updBar') && /0\.6\.1 is ready/.test(await L("document.getElementById('updT').textContent")));
  await page.click('#updGo'); await wait(100);
  check('…which installs it', (await L('JSON.stringify(window.__calls)')).includes('install'));
  await L('delete window.lloydDesktop; document.getElementById("updBar").hidden = true');
  // Light puck
  await L("(() => { const d = __lloyd.doc(); d.parts = []; d.nextId = 1; __lloyd.redraw(); })()");
  await addPart({ type: 'box', kind: 'solid', p: [0, 15, 0], s: [100, 30, 100], color: 0 }); await wait(300);
  await L("__lloyd.setView('top'); __lloyd.setTool('drill'); __lloyd.st.snap = false"); await wait(100);
  await page.click('#dKind button[data-v="puck"]'); await wait(100);
  check('the Drill has Light puck, with common lights to pick', await shown('dPuckF') && (await L("document.getElementById('dPk').options.length")) === 7 && /3 in slim puck: Ø76 × 21/.test(await L("document.getElementById('dPk').textContent")));
  await click([0, 30, 0]); await wait(400);
  const h = await L('JSON.stringify(__lloyd.doc().parts.at(-1))').then(JSON.parse);
  check('it drills a pocket Ø76 + 0.6 wiggle, 21.3 deep, from the face, so the light sits flush', h.kind === 'hole' && h.type === 'cyl' && h.d === 76.6 && h.h === 21.3 && Math.abs(h.p[1] + h.h / 2 - 30) < 1e-6 && !h.fit, JSON.stringify(h));
  await page.selectOption('#dPk', '0'); await page.fill('#dPkW', '1'); await page.dispatchEvent('#dPkW', 'change'); await wait(100);
  check('a tea light with 1 mm wiggle: Ø39', /Ø39 × 20\.5/.test(await L("document.getElementById('dNote').textContent")), await L("document.getElementById('dNote').textContent"));
  await L("__lloyd.st.drill.kind = 'plain'; __lloyd.st.drill.puck = { d: 76, h: 21, wig: 0.6 }; __lloyd.setTool('select')");
};
