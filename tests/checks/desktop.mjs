// Phase 5, the desktop app (desktop/: Electron, built into a Windows installer by .github/workflows/desktop.yml): the
// page saves through window.lloydDesktop.save (the app's Save dialog) when it is there, straight to disk.
import { readFileSync, existsSync } from 'node:fs';

export default async ({ page, L, wait, check }) => {
  const root = new URL('../../', import.meta.url), read = p => readFileSync(new URL(p, root), 'utf8');
  const pkg = JSON.parse(read('desktop/package.json')), wf = read('.github/workflows/desktop.yml');
  check('the desktop app: Electron, its page copied from docs/, a Windows installer from electron-builder', pkg.main === 'main.js' && pkg.devDependencies.electron && pkg.build.win.target[0].target === 'nsis' && pkg.build.files.includes('app/**') && existsSync(new URL('desktop/preload.js', root)) && /docs\/index\.html/.test(read('desktop/copy-app.mjs')));
  check('the window keeps Node out of the page and gives it only the save door', /contextIsolation: true/.test(read('desktop/main.js')) && /nodeIntegration: false/.test(read('desktop/main.js')) && /exposeInMainWorld\('lloydDesktop'/.test(read('desktop/preload.js')));
  check('GitHub Actions builds the installer on Windows by hand or for a version tag', /runs-on: windows-latest/.test(wf) && /workflow_dispatch/.test(wf) && /npm run dist/.test(wf) && /upload-artifact/.test(wf));
  // the page side: with the desktop door, a save goes through it (name and bytes), and its answer is shown
  await L("window.__saved = []; window.lloydDesktop = { save: async (name, bytes) => { window.__saved.push([name, bytes.length, bytes[0], bytes[1]]); return name === 'part.3mf' ? 'C:\\\\Users\\\\Josh\\\\Documents\\\\part.3mf' : null; } }");
  await page.click('#fileBtn'); await page.click('#exp3mf'); await wait(1500);
  const saved = await L('JSON.stringify(window.__saved)').then(JSON.parse);
  check('Export for the slicer saves through the desktop app: the 3MF\'s bytes under its name', saved.length === 1 && saved[0][0] === 'part.3mf' && saved[0][1] > 1000 && saved[0][2] === 0x50 && saved[0][3] === 0x4b, JSON.stringify(saved));
  check('and says where it went', /Saved C:\\Users\\Josh\\Documents\\part\.3mf/.test(await L("document.getElementById('toast').textContent")), await L("document.getElementById('toast').textContent"));
  await page.click('#fileBtn'); await page.click('#saveProj'); await wait(800);
  check('cancelling the Save dialog says so', /Save cancelled/.test(await L("document.getElementById('toast').textContent")) && (await L('window.__saved.at(-1)[0]')) === 'model.lloyd3d.json');
  await L('delete window.lloydDesktop');
};
