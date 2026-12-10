// input: keyboard, mouse and pointer lock. Routes clicks to the active tool; holds no tool logic.
import * as THREE from 'three';
import { st, prefs, selIds, selectOnly } from './state.js';
import { kids, groupBox, twinIds } from './model.js';
import { canvas, invalidateGrid } from './view.js';
import { setScale, setView, frame, look, panOrtho, zoomOrtho } from './camera.js';
import { pointer, cast, castGizmo, aimAlong } from './aim.js';
import { toolById, setTool, pick } from './tools/index.js';
import { cycleShape } from './tools/shape.js';
import { undo, redo, cancelHold, delPart, deleteParts, rotateHeld, rotateSelected, rotateParts, setHidden, showAll, setLocked, beginDrag, dragTo, endDrag, cancelDrag } from './ops.js';
import { curGrid, sn } from './grid.js';
import { partById } from './model.js';
import { on, emit } from './events.js';

export const keys = new Set(); // held KeyboardEvent.code values
const GRIDS = [0.1, 0.5, 1, 2, 5, 10];
const VIEWS = ['fly', 'top', 'front', 'right'];
// true while a text, number or dropdown field has focus (checkboxes and buttons don't block keys)
const typing = () => { const a = document.activeElement; return !!a && (a.tagName === 'SELECT' || a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'range', 'color', 'file'].includes(a.type))); };

// btn: 0 left, 1 middle, 2 right; e = the mouse event (for Shift and other modifiers)
export function act(btn, e) {
  if (btn === 1) return pick();
  const tool = toolById(st.tool);
  if (btn === 0) tool.primary(e || {}); else tool.secondary(e || {});
}

// gizmo drag: grab an arrow with the Move tool, drag along its axis in grid steps (one undo step)
let gdrag = null; // { dir, origin, t0 }
function startGizmoDrag() {
  if (st.tool !== 'select' || st.held || !st.selSet.size) return false;
  const g = castGizmo(); if (!g) return false;
  if (g.kind === 'rot') { rotateParts(selIds(), g.axis); return true; } // rotate plate: a quarter turn, no drag
  const bb = groupBox(selIds()); if (!bb) return false;
  const origin = new THREE.Vector3(...bb.min.map((v, i) => (v + bb.max[i]) / 2)), t0 = aimAlong(origin, g.dir);
  if (t0 === null || !beginDrag(selIds())) return false;
  gdrag = { dir: g.dir, origin, t0 }; return true;
}
function moveGizmoDrag() {
  const t = aimAlong(gdrag.origin, gdrag.dir); if (t === null) return;
  const s = sn(t - gdrag.t0); dragTo(gdrag.dir.toArray().map(v => (Math.abs(v) < 1e-9 ? 0 : v * s)));
}
function endGizmoDrag() { gdrag = null; endDrag(); }

// Q: switch between mouse-look and a free cursor (fly view only)
export function toggleCursor() {
  if (st.view !== 'fly') return;
  if (pointer.locked) { st.cursorMode = true; document.exitPointerLock(); }
  else { st.cursorMode = !pointer.lockOk; requestLock(); }
  emit('ui');
}

// hotbar key handling. Holding the Shape tool's key opens the shape wheel.
let wheel = null; // { code, timer, open }
function hotbarDown(e, slot) {
  const id = prefs.hotbar[slot]; if (!id) return;
  if (id !== 'shape') return setTool(id);
  wheel = { code: e.code, open: false, timer: setTimeout(() => { if (wheel) { wheel.open = true; emit('wheel:open'); } }, 250) };
}
function hotbarUp(e) {
  if (!wheel || e.code !== wheel.code) return;
  clearTimeout(wheel.timer);
  if (wheel.open) emit('wheel:close');
  else if (st.tool === 'shape') cycleShape(1);
  else setTool('shape');
  wheel = null;
}
// options for the aim ray this frame: the tool's own, minus the held part and its holes
export function castOptsNow() {
  const o = toolById(st.tool).castOpts();
  // a carried part, its holes, and its mirror twins (with their holes) are not aim targets
  if (st.held) { const ids = [st.held.id, ...twinIds(st.held.id)]; o.exclude = new Set(ids.flatMap(id => [id, ...kids(id).map(k => k.id)])); }
  return o;
}

export function requestLock() {
  if (st.cursorMode || !pointer.lockOk) return;
  const fail = () => { pointer.lockOk = false; st.cursorMode = true; emit('ui'); emit('toast', 'Mouse-look is blocked here. Cursor mode: right-drag to look.'); };
  try {
    const r = canvas.requestPointerLock({ unadjustedMovement: true });
    if (r && r.catch) r.catch(() => { try { const r2 = canvas.requestPointerLock(); if (r2 && r2.catch) r2.catch(fail); } catch (e) { fail(); } });
  } catch (e) { try { canvas.requestPointerLock(); } catch (e2) { fail(); } }
}
on('requestLock', requestLock);

export function bindInput() {
  document.addEventListener('pointerlockchange', () => { pointer.locked = document.pointerLockElement === canvas; document.getElementById('app').classList.toggle('locked', pointer.locked); emit('ui'); });
  document.addEventListener('pointerlockerror', () => { pointer.lockOk = false; st.cursorMode = true; emit('ui'); });
  let down = null;
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerdown', e => {
    canvas.focus();
    if (e.button === 0 && startGizmoDrag()) { e.preventDefault(); if (!pointer.locked) try { canvas.setPointerCapture(e.pointerId); } catch (_) {} return; }
    if (pointer.locked) { e.preventDefault(); act(e.button, e); return; }
    down = { b: e.button, x: e.clientX, y: e.clientY, drag: false, touch: e.pointerType === 'touch' };
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    if (e.button === 1) e.preventDefault();
  });
  canvas.addEventListener('pointermove', e => {
    const r = canvas.getBoundingClientRect(); pointer.mouse = { x: e.clientX - r.left, y: e.clientY - r.top };
    if (wheel && wheel.open) { emit('wheel:move', e.movementX || 0, e.movementY || 0); return; }
    if (pointer.locked) { look(e.movementX, e.movementY, 0.0022); if (gdrag) moveGizmoDrag(); return; }
    if (gdrag) { moveGizmoDrag(); return; }
    if (!down) return;
    const dx = e.clientX - down.x, dy = e.clientY - down.y;
    if (!down.drag && Math.hypot(dx, dy) > 4 && (down.b === 2 || down.touch)) down.drag = true;
    if (down.drag) {
      if (st.view === 'fly') look(-(e.movementX || 0), -(e.movementY || 0), 0.004);
      else panOrtho(e.movementX || 0, e.movementY || 0);
    }
  });
  canvas.addEventListener('pointerup', e => {
    if (gdrag) { endGizmoDrag(); return; }
    if (pointer.locked || !down) return; const d = down; down = null;
    if (d.drag) return;
    if (st.view === 'fly' && !st.cursorMode && pointer.lockOk && d.b === 0 && !d.touch) { requestLock(); return; }
    act(d.b, e);
  });
  canvas.addEventListener('pointerleave', () => { if (!down) pointer.mouse = null; });
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    if (e.altKey) { const t = toolById(st.tool); if (t.scroll) t.scroll(e.deltaY < 0 ? 1 : -1); return; } // Alt+scroll: tool resize
    const f = Math.pow(1.12, Math.sign(e.deltaY));
    if (st.view === 'fly') { const h = cast({ holes: false }); setScale(st.scale * f, h ? h.point : null); }
    else zoomOrtho(f, pointer.mouse);
    emit('ui');
  }, { passive: false });

  window.addEventListener('keydown', e => {
    // Enter commits a typed value and hands the keyboard back to flying; Esc just leaves the box
    if (typing()) { if (e.key === 'Escape' || e.key === 'Enter') document.activeElement.blur(); return; }
    if (e.key === 'Alt') e.preventDefault();
    const k0 = e.key.toLowerCase(); // stops the browser menu taking focus (Alt+scroll swaps shapes)
    if ((e.ctrlKey || e.metaKey) && (k0 === 's' || k0 === 'o')) { e.preventDefault(); emit(k0 === 's' ? 'saveProject' : 'openProject'); return; } // Ctrl+S, Ctrl+O
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (['tab', ' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
    keys.add(e.code);
    if (e.repeat) return;
    const digit = /^Digit([1-9])$/.exec(e.code);
    if (digit) hotbarDown(e, +digit[1] - 1);
    else if (k === 'q') toggleCursor();
    else if (k === 'tab') { setView(VIEWS[(VIEWS.indexOf(st.view) + (e.shiftKey ? 3 : 1)) % 4]); emit('ui'); }
    else if (k === 'g') { st.snap = !st.snap; invalidateGrid(); emit('ui'); }
    else if (k === '[' || k === ']') { const g = curGrid(), i = GRIDS.indexOf(g); st.autoGrid = false; st.grid = GRIDS[Math.max(0, Math.min(5, (i < 0 ? 2 : i) + (k === ']' ? 1 : -1)))]; invalidateGrid(); emit('ui'); }
    else if (k === 'h') { st.hole = !st.hole; emit('ui'); }
    else if (k === 'c') { st.active = (st.active + 1) % 8; emit('ui'); }
    else if (k === 'r') {
      if (st.held) rotateHeld();
      else if (st.tool === 'shape' && st.shape === 'box') { st.box = [st.box[2], st.box[1], st.box[0]]; emit('ui'); }
      else if (st.tool === 'shape' && st.shape !== 'box') { const c = st[st.shape]; c.axis = { y: 'x', x: 'z', z: 'y' }[c.axis]; emit('ui'); }
      else if (st.sel) rotateSelected();
    }
    else if (k === 'x') { const h = cast({ holes: true }); if (h && h.pid) delPart(h.pid); }
    else if (k === 'z') undo();
    else if (k === 'y') redo();
    else if (k === 'f') frame();
    else if (k === 'm') { if (e.shiftKey) st.sym.y = !st.sym.y; else st.sym.x = !st.sym.x; emit('ui'); emit('toast', `Symmetry ${[st.sym.x && 'X', st.sym.y && 'Y'].filter(Boolean).join(' + ') || 'off'}`); }
    else if (k === 'delete' || k === 'backspace') { if (st.selSet.size) deleteParts(selIds()); }
    else if (k === 'j') { if (e.shiftKey) showAll(); else if (st.selSet.size) { const ids = selIds(); selectOnly(null); setHidden(ids, true); } }
    else if (k === 'l') { if (st.selSet.size) { const ids = selIds(); setLocked(ids, !ids.every(id => (partById(id) || {}).locked)); } }
    else if (k === 'escape') { if (gdrag) { gdrag = null; cancelDrag(); } else if (st.held) cancelHold(); else if (st.selSet.size) { selectOnly(null); emit('ui'); } }
  });
  window.addEventListener('keyup', e => { keys.delete(e.code); hotbarUp(e); });
  window.addEventListener('blur', () => keys.clear());
}
