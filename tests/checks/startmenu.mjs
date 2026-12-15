// The start menu: shown first instead of going straight into the model. Resume project (when there is one), New
// project (asking whether to save the current one first: Save writes a project file and opens nothing), Open project,
// the sample and the keys. File > New project asks the same question.
export default async ({ page, L, wait, check }) => {
  const n = () => L('__lloyd.doc().parts.length'), shown = id => L(`!document.getElementById('${id}').hidden`);
  const reboot = async () => { await page.reload(); await wait(2000); await L('__lloyd.st.cursorMode = true'); };
  const before = await n(); await L('__lloyd.ops.addPart && 0'); await wait(500);
  await reboot();
  check('the start menu comes up first, offering to resume the saved project', await shown('start') && await shown('stResume') && new RegExp(`^${before} parts`).test(await L("document.getElementById('stResumeInfo').textContent")) && (await n()) === before, await L("document.getElementById('stResumeInfo').textContent"));
  check('…with New project, Open project, the sample and the keys', await shown('stNew') && await shown('stOpen') && await shown('stSample') && await shown('stKeys'));
  await page.click('#stKeys'); await wait(150);
  check('Keys and controls shows the keys over it', await shown('intro') && await shown('start'));
  await page.click('#go'); await wait(150);
  await page.click('#stResume'); await wait(200);
  check('Resume closes the menu with the project as it was', !(await shown('start')) && (await n()) === before);
  // New from the File menu asks first
  await page.click('#fileBtn'); await page.click('#clear'); await wait(200);
  check('File > New project asks whether to save the current project first', await shown('start') && await shown('startAsk') && !(await shown('startMain')));
  await page.click('#stBack'); await wait(100);
  check('Back returns to the menu', await shown('startMain') && !(await shown('startAsk')));
  await page.click('#stNew'); await wait(100); await page.click('#stJustNew'); await wait(300);
  check('Start new without saving: an empty plate', (await n()) === 0 && !(await shown('start')));
  await L('__lloyd.ops.undo()'); await wait(200);
  check('…and undo still brings it back', (await n()) === before);
  // Save it, then start new: the save goes out, nothing is opened, then the plate is empty
  await L("window.__saved = []; window.__answer = 'C:\\\\Users\\\\Josh\\\\old.lloyd3d.json'; window.lloydDesktop = { save: async (name, bytes) => { window.__saved.push([name, new TextDecoder().decode(bytes)]); return window.__answer; } }");
  await L("window.__answer = null"); // first the Save dialog is cancelled
  await page.click('#fileBtn'); await page.click('#clear'); await wait(150); await page.click('#stSaveNew'); await wait(400);
  check('cancelling the save keeps the question up and the project as it was', await shown('startAsk') && (await n()) === before && (await L('window.__saved.length')) === 1);
  await L("window.__answer = 'C:\\\\Users\\\\Josh\\\\old.lloyd3d.json'"); await page.click('#stSaveNew'); await wait(500);
  const saved = await L('JSON.stringify(window.__saved.at(-1))').then(JSON.parse), sd = JSON.parse(saved[1]);
  check('Save it, then start new: saves the old project as a file, then an empty plate', saved[0] === 'model.lloyd3d.json' && (sd.doc || sd).parts.length === before && (await n()) === 0 && !(await shown('start')), JSON.stringify([saved[0], (sd.doc || sd).parts && (sd.doc || sd).parts.length]));
  await L('delete window.lloydDesktop');
  // Open project from the menu
  await L('__lloyd.ops.undo()'); await wait(200); const proj = await L('__lloyd.projectJson()');
  await L("(() => { const d = __lloyd.doc(); d.parts = []; __lloyd.redraw(); })()"); await reboot();
  check('an empty saved project offers no Resume', await shown('start') && !(await shown('stResume')));
  await page.setInputFiles('#openFile', { name: 'vase.lloyd3d.json', mimeType: 'application/json', buffer: Buffer.from(proj) }); await wait(800);
  check('Open project loads the file and closes the menu', (await n()) === before && !(await shown('start')));
  // nothing saved at all: an empty plate behind the menu, the sample one click away
  await L('localStorage.clear()'); await reboot();
  check('the very first time: an empty plate behind the menu, no Resume', await shown('start') && !(await shown('stResume')) && (await n()) === 0);
  await page.click('#stSample'); await wait(400);
  check('Try the sample loads the sample bracket', (await n()) === 6 && !(await shown('start')));
};
