// Lloyd3D desktop (Electron): the same app page in its own window, with files saved straight to disk through a Save
// dialog (preload.js gives the page window.lloydDesktop.save) and no browser around it.
const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');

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

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
