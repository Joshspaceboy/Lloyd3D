// input: keyboard, mouse and pointer lock. Routes clicks to the active tool; holds no tool logic.
import * as THREE from 'three';
import { st, prefs, selIds, selectOnly, selectComps, walker } from './state.js';
import { setWalk, walkKey, walkScale } from './walk.js';
import { kids, groupBox, twinIds, compsCentre, clipboardOf, SLOTS } from './model.js';
import { canvas, invalidateGrid } from './view.js';
import { setScale, setView, frame, look, panOrtho, zoomOrtho, cam } from './camera.js';
import { pointer, cast, castGizmo, aimAlong } from './aim.js';
import { toolById, setTool, pick, GROUPS, groupTool } from './tools/index.js';
import { cycleShape } from './tools/shape.js';
import { undo, redo, cancelHold, delPart, deleteParts, rotateHeld, rotateSelected, rotateParts, setHidden, showAll, setLocked, beginDrag, dragTo, endDrag, cancelDrag, beginCompDrag, compDragTo, extrudeFaces, pasteParts, drop, cancelScale, deleteLinePoints, extrudeLinePoint, moveComps } from './ops.js';
import { curGrid, sn } from './grid.js';
import { partById, POINTED, edgesOfComp, CAPPED } from './model.js';
import { roundEdges } from './ops.js';
import { on, emit } from './events.js';

export const keys = new Set(); // held KeyboardEvent.code values
const GRIDS = [0.1, 0.5, 1, 2, 5, 10];
const VIEWS = ['fly', 'top', 'front', 'right'];
// true while a text, number or dropdown field has focus (checkboxes and buttons don't block keys)
const typing = () => { const a = document.activeElement; return !!a && (a.tagName === 'SELECT' || a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'range', 'color', 'file'].includes(a.type))); };

// the picked components are all points of drawn parts (lines, models, extrusions)
const pickedPoints = () => st.comps.length && st.comps.every(c => c.k === 'v' && POINTED.includes((partById(c.pid) || {}).type));
// btn: 0 left, 1 middle, 2 right; e = the mouse event (for Shift and other modifiers)
export function act(btn, e) {
  if (btn === 1) return pick();
  const tool = toolById(st.tool);
  if (btn === 0) tool.primary(e || {}); else tool.secondary(e || {});
}

// gizmo drag: grab an arrow (Select or Move tool), drag along its axis in grid steps (one undo step).
// Moves the selected parts, or the selected components (faces, edges, corners).
let gdrag = null; // { dir, origin, t0, comps }
function startGizmoDrag() {
  if (!toolById(st.tool).gizmo || st.held || !(st.selSet.size || st.comps.length)) return false;
  const g = castGizmo(); if (!g) return false;
  if (g.kind === 'rot') { rotateParts(selIds(), g.axis); return true; } // rotate plate: a quarter turn, no drag
  const comps = st.comps.length > 0, bb = comps ? null : groupBox(selIds()), c = comps ? compsCentre(st.comps) : bb && bb.min.map((v, i) => (v + bb.max[i]) / 2);
  if (!c) return false;
  const origin = new THREE.Vector3(...c), t0 = aimAlong(origin, g.dir);
  if (t0 === null || !(comps ? beginCompDrag(st.comps) : beginDrag(selIds()))) return false;
  gdrag = { dir: g.dir, origin, t0, comps }; return true;
}
function moveGizmoDrag() {
  const t = aimAlong(gdrag.origin, gdrag.dir); if (t === null) return;
  const s = sn(t - gdrag.t0), d = gdrag.dir.toArray().map(v => (Math.abs(v) < 1e-9 ? 0 : v * s));
  if (gdrag.comps) compDragTo(d); else dragTo(d);
}
// press-drag-release gestures for tools with down/drag/up (the Select tool's click, box select and carry)
let gest = null; // { T, g, dist, x, y }
function endGesture(e) { const G = gest; gest = null; G.T.up(G.g, G.dist > 5, e || {}); }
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
// Groups of tools (GROUPS in tools/index.js) work the same: press again for the next tool, hold for the wheel.
function hotbarDown(e, slot) {
  const id = prefs.hotbar[slot]; if (!id) return;
  if (id !== 'shape' && !GROUPS[id]) return setTool(id);
  wheel = { code: e.code, id, open: false, timer: setTimeout(() => { if (wheel) { wheel.open = true; emit('wheel:open', wheel.id); } }, 250) };
}
function hotbarUp(e) {
  if (!wheel || e.code !== wheel.code) return;
  clearTimeout(wheel.timer);
  if (wheel.open) emit('wheel:close');
  else if (wheel.id === 'shape') { if (st.tool === 'shape') cycleShape(1); else setTool('shape'); }
  else { const g = GROUPS[wheel.id], i = g.indexOf(st.tool); setTool(i >= 0 ? g[(i + 1) % g.length] : groupTool(wheel.id)); } // coming back: the tool you last used there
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

function releaseKeys() { keys.clear(); if (wheel) { clearTimeout(wheel.timer); if (wheel.open) emit('wheel:close'); wheel = null; } }

export function bindInput() {
  document.addEventListener('pointerlockchange', () => { const was = pointer.locked; pointer.locked = document.pointerLockElement === canvas; if (was && !pointer.locked) releaseKeys(); document.getElementById('app').classList.toggle('locked', pointer.locked); emit('ui'); });
  document.addEventListener('pointerlockerror', () => { pointer.lockOk = false; st.cursorMode = true; emit('ui'); });
  let down = null;
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerdown', e => {
    canvas.focus();
    if (e.button === 0 && startGizmoDrag()) { e.preventDefault(); if (!pointer.locked) try { canvas.setPointerCapture(e.pointerId); } catch (_) {} return; }
    // tools with press/drag/release (Select): in mouse-look, cursor mode and the flat views, not touch
    const T = toolById(st.tool);
    if (e.button === 0 && T.down && e.pointerType !== 'touch' && (pointer.locked || st.view !== 'fly' || st.cursorMode || !pointer.lockOk)) {
      e.preventDefault(); gest = { T, g: T.down(e), dist: 0, x: e.clientX, y: e.clientY };
      if (!pointer.locked) try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      return;
    }
    if (pointer.locked) { e.preventDefault(); act(e.button, e); return; }
    down = { b: e.button, x: e.clientX, y: e.clientY, drag: false, touch: e.pointerType === 'touch' };
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    if (e.button === 1) e.preventDefault();
  });
  canvas.addEventListener('pointermove', e => {
    if (!e.shiftKey && (keys.has('ShiftLeft') || keys.has('ShiftRight'))) { keys.delete('ShiftLeft'); keys.delete('ShiftRight'); } // a missed Shift release
    const r = canvas.getBoundingClientRect(); pointer.mouse = { x: e.clientX - r.left, y: e.clientY - r.top };
    if (wheel && wheel.open) { emit('wheel:move', e.movementX || 0, e.movementY || 0); return; }
    if (pointer.locked) { look(e.movementX, e.movementY, 0.0022); if (gdrag) moveGizmoDrag(); if (gest) { gest.dist += Math.hypot(e.movementX || 0, e.movementY || 0); gest.T.drag(gest.g, gest.dist); } return; }
    if (gdrag) { moveGizmoDrag(); return; }
    if (gest) { gest.dist = Math.max(gest.dist, Math.hypot(e.clientX - gest.x, e.clientY - gest.y)); gest.T.drag(gest.g, gest.dist); return; }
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
    if (gest && e.button === 0) { endGesture(e); return; }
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
    if (st.view === 'fly' && walker.on) walkScale(f); // walking: grow or shrink about your feet
    else if (st.view === 'fly') { const h = cast({ holes: false }); setScale(st.scale * f, h ? h.point : null); }
    else zoomOrtho(f, pointer.mouse);
    emit('ui');
  }, { passive: false });

  window.addEventListener('keydown', e => {
    // Enter commits a typed value and hands the keyboard back to flying; Esc just leaves the box
    if (typing()) { if (e.key === 'Escape' || e.key === 'Enter') document.activeElement.blur(); return; }
    if (e.key === 'Alt') e.preventDefault();
    const k0 = e.key.toLowerCase(); // stops the browser menu taking focus (Alt+scroll swaps shapes)
    if ((e.ctrlKey || e.metaKey) && (k0 === 's' || k0 === 'o')) { e.preventDefault(); emit(k0 === 'o' ? 'openProject' : e.shiftKey ? 'saveSelection' : 'saveProject'); return; } // Ctrl+S, Ctrl+Shift+S, Ctrl+O
    // standard shortcuts: Ctrl+Z undo, Ctrl+Y or Ctrl+Shift+Z redo, Ctrl+C copy, Ctrl+X cut, Ctrl+V paste (parts)
    if ((e.ctrlKey || e.metaKey) && !e.altKey && ['z', 'y', 'c', 'x', 'v'].includes(k0)) {
      e.preventDefault(); if (e.repeat && k0 !== 'z' && k0 !== 'y') return;
      if (k0 === 'z') { if (e.shiftKey) redo(); else undo(); }
      else if (k0 === 'y') redo();
      else if (k0 === 'v') pasteParts(st.clip, cast({ holes: false }));
      else {
        const ids = st.selSet.size ? selIds() : [...new Set(st.comps.map(c => c.pid))]; // components copy their parts
        if (!ids.length) return emit('toast', `Select parts first, then Ctrl+${k0.toUpperCase()}`);
        st.clip = clipboardOf(ids);
        if (k0 === 'x') { deleteParts(ids); emit('toast', `Cut ${st.clip.length} part${st.clip.length === 1 ? '' : 's'}`); }
        else emit('toast', `Copied ${st.clip.length} part${st.clip.length === 1 ? '' : 's'}`);
      }
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (['tab', ' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
    keys.add(e.code);
    if (e.repeat) return;
    if (walker.on && st.view === 'fly') walkKey(e.code); // double-tap Space flies, double-tap W sprints
    const digit = /^Digit([1-9])$/.exec(e.code);
    if (digit) hotbarDown(e, +digit[1] - 1);
    else if (k === 'q') toggleCursor();
    else if (k === 'v') { setWalk(!(walker.on && st.view === 'fly')); emit('toast', walker.on ? 'Walk mode: double-tap Space to fly' : 'Fly mode'); }
    else if (k === 'tab') { setView(VIEWS[(VIEWS.indexOf(st.view) + (e.shiftKey ? 3 : 1)) % 4]); emit('ui'); }
    else if (k === 'g') { st.snap = !st.snap; invalidateGrid(); emit('ui'); }
    else if (k === '[' || k === ']') { const g = curGrid(), i = GRIDS.indexOf(g); st.autoGrid = false; st.grid = GRIDS[Math.max(0, Math.min(5, (i < 0 ? 2 : i) + (k === ']' ? 1 : -1)))]; invalidateGrid(); emit('ui'); }
    else if (k === 'h') { st.hole = !st.hole; emit('ui'); }
    else if (k === 'c') { st.active = (st.active + 1) % SLOTS; emit('ui'); }
    else if (k === 'r') {
      if (st.held) rotateHeld();
      else if (st.tool === 'joint') { st.joint.turn = (st.joint.turn + 1) % 4; emit('ui'); } // which way the joint's sides face
      else if (st.tool === 'drill' && st.drill.kind === 'nut') { st.drill.turn = (st.drill.turn + 1) % 4; emit('ui'); } // a nut trap's side slot turns a quarter
      else if (st.tool === 'shape' && st.shape === 'box') { st.box = [st.box[2], st.box[1], st.box[0]]; emit('ui'); }
      else if (st.tool === 'shape' && st.dims[st.shape] && st.dims[st.shape].turn !== undefined) { st.dims[st.shape].turn = (st.dims[st.shape].turn + 1) % 4; emit('ui'); } // wedge, text: a quarter turn
      else if (st.tool === 'shape' && st.dims[st.shape] && st.dims[st.shape].s) { const c = st.dims[st.shape]; c.s = [c.s[2], c.s[1], c.s[0]]; emit('ui'); }
      else if (st.tool === 'shape' && st.shape !== 'box') { const c = st[st.shape] || st.dims[st.shape]; c.axis = { y: 'x', x: 'z', z: 'y' }[c.axis]; emit('ui'); }
      else if (st.sel || st.selSet.size) rotateSelected();
    }
    else if (k === 'x') { const h = cast({ holes: true }); if (h && h.pid) delPart(h.pid); }
    else if (k === 'z') undo();
    else if (k === 'y') redo();
    else if (k === 'f') frame();
    else if (k === 'm') { if (e.shiftKey) st.sym.y = !st.sym.y; else st.sym.x = !st.sym.x; emit('ui'); emit('toast', `Symmetry ${[st.sym.x && 'X', st.sym.y && 'Y'].filter(Boolean).join(' + ') || 'off'}`); }
    else if (k === 'backspace' && toolById(st.tool).back && toolById(st.tool).back()) return; // a tool's last step back (Line: the last point)
    else if ((k === 'delete' || k === 'backspace') && st.comps.length && st.comps.every(c => c.k === 'v' && POINTED.includes((partById(c.pid) || {}).type))) { deleteLinePoints(st.comps); selectComps([]); emit('ui'); }
    else if (k === 'delete' || k === 'backspace') {
      const drawn = st.comps.length && st.comps.every(c => ['model', 'line'].includes((partById(c.pid) || {}).type)); // a drawn model or line has no faces of its own to delete: Delete removes the part
      // Delete on corners of flat-faced parts rounds them off (the edge through each corner that runs the way you look)
      const corners = !st.selSet.size && st.comps.length && st.comps.every(c => { const p = partById(c.pid); return c.k === 'v' && p && !CAPPED.includes(p.type) && edgesOfComp(p, c).length; });
      if (corners) { roundEdges({ comps: st.comps, dir: cam().getWorldDirection(new THREE.Vector3()).toArray() }, st.rnd.r); emit('toast', `Corner rounded (${st.rnd.r} mm, the Edge size in the panel); Sharp puts it back`); return; }
      if (st.selSet.size) deleteParts(selIds()); else if (drawn) { deleteParts([...new Set(st.comps.map(c => c.pid))]); selectComps([]); emit('ui'); } else if (st.comps.length) emit('toast', 'Double-click to select the whole part, then Delete removes it');
    }
    else if (k === 'p' && toolById(st.tool).path) { if (toolById(st.tool).path()) setTool('sketch'); } // a picked face: extrude it along a path (Sketch tool)
    else if (k === 'e' && toolById(st.tool).extrude && toolById(st.tool).extrude(e.shiftKey)) return; // a tool's own E (Line, Modeling, Sketch: lift the point being placed)
    else if (k === 'e' && pickedPoints()) moveComps(st.comps, [0, (e.shiftKey ? -1 : 1) * (st.snap ? curGrid() : 1), 0]); // picked points of a line, model or extrusion: lift them a grid step (Shift+E lowers)
    else if (k === 'insert' && pickedPoints()) { const c = extrudeLinePoint(st.comps[st.comps.length - 1], st.snap ? curGrid() : 1); if (c) { selectComps([c]); emit('ui'); } } // a new point after the picked one
    else if (k === 'e') { if (st.comps.length) { st.comps = st.comps.filter(c => c.k === 'f'); extrudeFaces(st.comps, st.snap ? curGrid() : 1); } else emit('toast', 'Pick a face with the Select tool, then E extrudes it'); }
    else if (k === 'j') { if (e.shiftKey) showAll(); else if (st.selSet.size) { const ids = selIds(); selectOnly(null); setHidden(ids, true); } }
    else if (k === 'l') { if (st.selSet.size) { const ids = selIds(); setLocked(ids, !ids.every(id => (partById(id) || {}).locked)); } }
    else if (k === 'enter') { // done: a tool with something in progress finishes it (finish()), a carried part drops, else deselect
      const T = toolById(st.tool);
      if (T.finish && T.finish()) return;
      if (st.held) drop(); else if (st.selSet.size || st.comps.length) { selectOnly(null); emit('ui'); }
    }
    else if (k === 'escape') {
      if (!gdrag && !gest && toolById(st.tool).cancel && toolById(st.tool).cancel()) return; // a tool drops what it has in progress
      if (gdrag) { gdrag = null; cancelDrag(); }
      else if (gest) { gest = null; if (st.held) cancelHold(); if (st.scaling) cancelScale(); st.boxSel = null; emit('boxsel', null); }
      else if (st.held) cancelHold(); else if (st.selSet.size || st.comps.length) { selectOnly(null); emit('ui'); }
    }
  });
  window.addEventListener('keyup', e => { keys.delete(e.code); hotbarUp(e); });
  // a key released while something else had focus (a pop-up, a click outside the app) never sends keyup here,
  // so held keys are forgotten whenever focus or visibility changes
  window.addEventListener('blur', releaseKeys);
  window.addEventListener('focus', releaseKeys);
  document.addEventListener('visibilitychange', releaseKeys);
}
