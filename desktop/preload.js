// Gives the app page one desktop door: window.lloydDesktop.save(name, bytes) → the saved file's path, or null if cancelled.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lloydDesktop', {
  save: (name, bytes) => ipcRenderer.invoke('lloyd:save', String(name), bytes)
});
