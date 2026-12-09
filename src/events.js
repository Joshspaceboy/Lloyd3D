// events: tiny publish/subscribe so modules can announce changes without importing each other.
// Event names used in Lloyd3D:
//   'changed'    the model changed (rebuild scene, sync panels, autosave)
//   'loaded'     a whole document was loaded (rebuild the palette UI)
//   'ui'         editor state changed (resync HUD and inspector)
//   'toast'      show a short message: emit('toast', text)
//   'beforeview' the view is about to switch (cancel a held part)
//   'view'       the view switched
//   'requestLock' ask input to start mouse-look
const subs = {};
export function on(name, fn) { (subs[name] = subs[name] || []).push(fn); }
export function emit(name, ...args) { (subs[name] || []).forEach(fn => fn(...args)); }
