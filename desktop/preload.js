// Gives the app page its desktop doors: saving files, the app's options and updates.
//   save(name, bytes) → the saved file's path, or null if cancelled
//   info() → { version, settings, totalMB, cores, packaged }; setSettings(s) saves them (they apply on restart); restart()
//   onUpdate(fn) → fn({ state: downloading | ready | error, version, percent, message }); updateState(); installUpdate()
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lloydDesktop', {
  save: (name, bytes) => ipcRenderer.invoke('lloyd:save', String(name), bytes),
  info: () => ipcRenderer.invoke('lloyd:info'),
  setSettings: s => ipcRenderer.invoke('lloyd:settings', { memoryMB: +s.memoryMB || 0, gpu: ['high', 'low', 'auto'].includes(s.gpu) ? s.gpu : 'auto' }),
  restart: () => ipcRenderer.invoke('lloyd:restart'),
  onUpdate: fn => ipcRenderer.on('lloyd:update', (e, m) => fn(m)),
  updateState: () => ipcRenderer.invoke('lloyd:update:state'),
  installUpdate: () => ipcRenderer.invoke('lloyd:update:install')
});
