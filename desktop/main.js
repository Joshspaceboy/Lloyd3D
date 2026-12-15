// Lloyd3D desktop (Electron): the same app page in its own window, with files saved straight to disk through a Save
// dialog (preload.js gives the page window.lloydDesktop.save) and no browser around it.
const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');

/* Options the page sets (Options panel, desktop part): memory for big models (the page's JavaScript heap, MB) and
   which graphics card to use. Both apply when the app starts, so they are read here, before it is ready. */
const SETTINGS = path.join(app.getPath('userData'), 'settings.json');
let settings = {};
try { settings = JSON.parse(fsSync.readFileSync(SETTINGS, 'utf8')) || {}; } catch (e) { settings = {}; }
if (settings.memoryMB >= 1024) app.commandLine.appendSwitch('js-flags', `--max-old-space-size=${Math.round(settings.memoryMB)}`);
if (settings.gpu === 'high') app.commandLine.appendSwitch('force_high_performance_gpu');
else if (settings.gpu === 'low') app.commandLine.appendSwitch('force_low_power_gpu');

let lastDir = null; // the folder of the last save, offered again next time

function createWindow() {
  const win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 900, minHeight: 600, backgroundColor: '#15181d', autoHideMenuBar: true, title: 'Lloyd3D',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
  // links (the About panel, licences) open in the user's browser, never inside the app
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); if (/^https?:\/\//.test(url)) shell.openExternal(url); } });
  // F11 toggles full screen, F12 the developer tools (for bug reports)
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    if (input.key === 'F12') { win.webContents.toggleDevTools(); e.preventDefault(); }
  });
}

const FILTERS = { '3mf': ['3MF print file', ['3mf']], zip: ['Zip of print files', ['zip']], json: ['Lloyd3D project', ['json']], stl: ['STL mesh', ['stl']] };
// save bytes under a name the user picks (starting from the app's suggestion); returns the path, or null if cancelled
ipcMain.handle('lloyd:save', async (e, name, bytes) => {
  const ext = String(name).split('.').pop().toLowerCase(), f = FILTERS[ext];
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(lastDir || app.getPath('documents'), path.basename(String(name))), filters: f ? [{ name: f[0], extensions: f[1] }, { name: 'All files', extensions: ['*'] }] : [] });
  if (r.canceled || !r.filePath) return null;
  await fs.writeFile(r.filePath, Buffer.from(bytes));
  lastDir = path.dirname(r.filePath);
  return r.filePath;
});

ipcMain.handle('lloyd:info', () => ({ version: app.getVersion(), settings, totalMB: Math.round(os.totalmem() / 1048576), cores: os.cpus().length, packaged: app.isPackaged }));
ipcMain.handle('lloyd:settings', async (e, s) => { settings = { ...settings, ...s }; await fs.writeFile(SETTINGS, JSON.stringify(settings, null, 1)); return settings; });
ipcMain.handle('lloyd:restart', () => { app.relaunch(); app.exit(0); });

/* updates: the installed app checks the GitHub releases when it starts and every few hours, downloads a newer
   version in the background and installs it when the app closes (or straight away from the page's Restart button) */
let updateState = null;
const tell = m => { updateState = m; for (const w of BrowserWindow.getAllWindows()) w.webContents.send('lloyd:update', m); };
function setupUpdates() {
  if (!app.isPackaged) return; // running from the source: nothing to update
  autoUpdater.autoDownload = true; autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-available', i => tell({ state: 'downloading', version: i.version }));
  autoUpdater.on('download-progress', p => tell({ state: 'downloading', version: updateState && updateState.version, percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', i => tell({ state: 'ready', version: i.version }));
  autoUpdater.on('error', e => tell({ state: 'error', message: String(e && e.message || e).slice(0, 200) }));
  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  check(); setInterval(check, 4 * 3600e3);
}
ipcMain.handle('lloyd:update:state', () => updateState);
ipcMain.handle('lloyd:update:install', () => { if (updateState && updateState.state === 'ready') autoUpdater.quitAndInstall(false, true); });

app.whenReady().then(() => {
  createWindow(); setupUpdates();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
