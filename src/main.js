// main: wires the modules together, runs the frame loop and boots the app.
import * as THREE from 'three';
import { doc, replaceDoc, validDoc, sample, partById, snapshot, bbox, groupBox, compPts, compsCentre, boxFrame, plateOf } from './model.js';
import { st, prefs, oc, selIds, pruneSelection, pruneComps, walker, fly } from './state.js';
import { stepWalk } from './walk.js';
import * as view from './view.js';
import * as camera from './camera.js';
import { cast } from './aim.js';
import * as geomEngine from './geom.js';
import { lastSnap } from './grid.js';
import { TOOLS, toolById, setTool } from './tools/index.js';
import { bindInput, keys, castOptsNow, act } from './input.js';
import * as ui from './ui.js';
import * as io from './io.js';
import { cancelHold } from './ops.js';
import * as ops from './ops.js';
import { on } from './events.js';

/* event wiring */
function refresh() {
  const shown = p => p && !p.hidden && !(st.platesOnly && doc.plates > 1 && plateOf(p) !== st.plate); // another plate's parts can't stay picked while hidden
  view.rebuild(); pruneSelection(id => shown(partById(id)));
  pruneComps(c => { const p = partById(c.pid); return !!(shown(p) && compPts(p, c)); });
  ui.syncPanel(); ui.syncWarn(); io.save();
}
on('changed', refresh);
on('plateMoved', d => camera.shiftCamera(d));
on('redraw', refresh);
on('loaded', () => { ui.buildPalette(); ui.syncPanel(); });
on('ui', ui.syncPanel);
on('toast', ui.toast);
on('boxsel', ui.showBoxSel);
on('paint:live', view.paintLive);
on('beforeview', () => { if (st.held) cancelHold(); });
on('view', () => { if (st.view !== 'fly' && document.pointerLockElement) document.exitPointerLock(); ui.syncView(); ui.syncHud(); });
on('prefs', io.savePrefs);
on('prefs', () => { if (geomEngine.setFit(prefs.fit)) refresh(); }); // the printer fit changes holes, nut traps and bores
let thinLine = prefs.line; on('prefs', () => { if (prefs.line !== thinLine) { thinLine = prefs.line; if (st.thin) refresh(); } }); // the thin-wall check goes by the line width
on('saveProject', io.saveProject);
on('saveSelection', () => io.saveSelection(ui.selParts()));
on('openProject', () => document.getElementById('openFile').click());
// drop a project file anywhere on the window to open it
window.addEventListener('dragover', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
window.addEventListener('drop', e => { const dt = e.dataTransfer; if (dt && dt.files && dt.files.length) { e.preventDefault(); ui.droppedFiles(dt).then(fs => ui.importFiles(fs, true)); } }); // a project opens; STL, OBJ (+ MTL and textures, or the whole export folder) and 3MF import
on('wheel:open', ui.openWheel);
on('wheel:move', ui.moveWheel);
on('wheel:close', ui.closeWheel);

/* one frame: move the camera, aim the active tool, draw */
function tick() {
  const tool = toolById(st.tool);
  const hit = cast(castOptsNow());
  st.aim = null;
  const sp = view.showAimMarker(hit); if (sp) ui.showPos(sp);
  const target = hit && hit.pid ? partById(hit.pid) : null;
  showSelectionAndGizmo(); view.showSymmetry(); view.showWalls(); view.showRefs();
  // hole outlines: the aimed hole and selected holes
  const reveal = new Set(selIds()); if (target && target.kind === 'hole') reveal.add(target.id); view.revealHoles(reveal);
  const tip = tool.aim(hit, target) || [];
  if (hit && lastSnap && !st.drag) tip.push('snap: ' + lastSnap);
  if (st.tool !== 'measure' && st.tool !== 'refscale') view.measLine.visible = false;
  lastTip = tip; ui.showTip(tip);
}
let lastTip = []; // the tool's readout this frame (tests)
// screen position (page pixels) of a world point
function screenOf(p) { const c = camera.cam(); c.updateMatrixWorld(); const v = new THREE.Vector3(...p).project(c), r = view.canvas.getBoundingClientRect(); return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height]; }

// selection outlines (parts or components), the move gizmo (tools with gizmo: Select, Move) and the coordinate box
const V3 = THREE.Vector3;
function showSelectionAndGizmo() {
  const ids = selIds(), bb = ids.length ? groupBox(ids) : null;
  view.showSelection(ids.map(id => bbox(partById(id))), JSON.stringify([ids, bb]));
  const cq = st.comps.map(c => compPts(partById(c.pid), c)).filter(Boolean);
  view.showComps(cq, JSON.stringify(cq.map(q => q.pts)));
  const cc = cq.length ? compsCentre(st.comps) : null;
  const on = (bb || cc) && toolById(st.tool).gizmo && !st.held;
  const center = cc || (bb ? bb.min.map((v, i) => (v + bb.max[i]) / 2) : null);
  const size = !on ? 0 : st.view === 'fly' ? Math.max(1e-3, camera.cam().position.distanceTo(new V3(...center)) * 0.22) : oc.mpp * 110;
  view.placeGizmo(on ? center : null, size, !cc);
  // Scale tool handles on the selected parts' box (turned with a single turned part)
  const F = toolById(st.tool).handles && !st.held && ids.length && !st.comps.length ? boxFrame(ids) : null;
  view.placeHandles(F, !F ? 0 : st.view === 'fly' ? Math.max(1e-3, camera.cam().position.distanceTo(new V3(...F.c)) * 0.22) : oc.mpp * 110);
  const single = st.comps.length === 1 && st.comps[0].k === 'v';
  ui.showCoordBox(!on ? null : cc || [bb.min[0], bb.min[1], bb.max[2]], on ? screenOf(center) : null, cc ? (single ? 'Corner' : 'Centre') : 'Min corner');
}

let last = performance.now();
function loop(t) {
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  if (st.view === 'fly' && walker.on) stepWalk(dt, keys);
  camera.moveCamera(dt, keys); tick(); view.render(camera.cam());
  requestAnimationFrame(loop);
}

/* boot */
const ro = new ResizeObserver(camera.resize); ro.observe(view.canvas);
async function start(hot) {
  await geomEngine.initEngine(); // load Manifold before the first rebuild
  const empty = () => { const s = sample(); s.parts = []; s.nextId = 1; return s; }; // the first time: an empty plate behind the start menu (the sample is one click away)
  const d = validDoc(hot) ? hot : io.loadSaved() || empty();
  await io.loadSavedMeshes(d); // imported meshes come back from the browser's database before the first draw
  replaceDoc(d);
  io.loadPrefs(TOOLS.map(t => t.id)); geomEngine.setFit(prefs.fit); geomEngine.setThreads(prefs.threads); geomEngine.warmWorkers(); view.applyRes(); st.texLight = prefs.light; // the options, and a texture worker ready before the first texture
  if (matchMedia('(pointer:coarse)').matches) { st.cursorMode = true; document.getElementById('coarse').hidden = false; }
  ui.buildBar(); ui.buildPalette(); ui.bindPanel(); bindInput(); camera.resize(); refresh(); camera.applyFlyCam(); ui.syncPanel();
  if (validDoc(hot)) document.getElementById('start').hidden = true; else ui.showStart(); // the start menu first (not on a live code update)
  requestAnimationFrame(loop);
}
try { window.claude && window.claude.hot && window.claude.hot.snapshot && window.claude.hot.snapshot(() => JSON.parse(snapshot())); } catch (e) {}
const H = window.claude && window.claude.hot;
if (H && H.ready) H.ready(start); else start(H && H.data ? H.data : {});

/* test hook used by tests/smoke.mjs */
window.__lloyd = {
  st, prefs, walker, fly, heldKeys: () => [...keys], threadInfo: geomEngine.threadInfo, platesShown: view.platesShown, sceneBg: view.sceneBg, aimableIds: view.aimableIds, gfxInfo: view.gfxInfo, bindUpdatesForCheck: ui.bindUpdates, compPts, paintedSlots: view.paintedSlots, thinParts: () => view.thinParts, paintedSlotNear: view.paintedSlotNear, redraw: () => refresh(), projectJson: io.projectJson, make3mf: io.make3mf, makeObj: io.makeObj, selectionJson: io.selectionJson, engine: geomEngine.engineName, doc: () => doc, holeOutlineVisible: view.holeOutlineVisible, makeBundle: io.makeBundle, setTool, setView: camera.setView, frame: camera.frame, act,
  screenOf,
  gizmoScreen: p => screenOf(view.gizmo.localToWorld(new THREE.Vector3(...p)).toArray()),
  useSample: () => { replaceDoc(sample()); refresh(); }, // checks start from the sample, as before the start menu
  bbox: id => bbox(partById(id)), ops, geomCache: id => geomEngine.cachedGeo(id), partGeo: id => geomEngine.geoOf(partById(id)), texBusy: geomEngine.texBusy, selIds, groupBox,
  // a drawn solid's volume (mm³), triangle count and open edges (0 = watertight), from its cut surface
  solidInfo: id => {
    const c = geomEngine.cachedGeo(id); if (!c) return null; const a = c.geo.attributes.position, ix = c.geo.index, n = ix ? ix.count : a.count, key = k => [a.getX(k), a.getY(k), a.getZ(k)].map(v => Math.round(v * 1e4)).join(), edges = new Map();
    let vol = 0; for (let t = 0; t < n; t += 3) {
      const k = [0, 1, 2].map(j => ix ? ix.getX(t + j) : t + j), [p, q, r] = k.map(v => [a.getX(v), a.getY(v), a.getZ(v)]);
      vol += (p[0] * (q[1] * r[2] - q[2] * r[1]) - p[1] * (q[0] * r[2] - q[2] * r[0]) + p[2] * (q[0] * r[1] - q[1] * r[0])) / 6;
      const w = k.map(key); for (let j = 0; j < 3; j++) { const e = w[j] + '|' + w[(j + 1) % 3], back = w[(j + 1) % 3] + '|' + w[j]; if (edges.get(back) > 0) edges.set(back, edges.get(back) - 1); else edges.set(e, (edges.get(e) || 0) + 1); }
    }
    let open = 0; edges.forEach(v => { open += v; });
    // separate shells: corners joined through the triangles they share (union-find on welded corners)
    const ids = new Map(), up = [], find = i => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; }, of = k => { let i = ids.get(k); if (i === undefined) { i = up.length; ids.set(k, i); up.push(i); } return i; };
    for (let t = 0; t < n; t += 3) { const [a, b, cc] = [0, 1, 2].map(j => of(key(ix ? ix.getX(t + j) : t + j))); up[find(b)] = find(a); up[find(cc)] = find(a); }
    const shells = new Set(up.map((_, i) => find(i))).size;
    return { vol: +vol.toFixed(2), tris: n / 3, open, shells, blended: !!c.blended };
  },
  ghostShown: view.ghostShown, sectionShown: view.sectionShown, toolReadout: () => lastTip.filter(Boolean).join(' | '),
  refsShown: () => { let n = 0; view.scene.traverse(o => { if (o.isMesh && o.userData.ref) n++; }); return n; }, // reference pictures drawn
  wallLines: () => { const out = []; view.scene.traverse(o => { if (o.isLineSegments && o.parent && o.parent.children.some(c => c.userData.wall)) { const a = o.geometry.attributes.position; let v = 0, hz = 0; for (let i = 0; i < a.count; i += 2) { if (Math.abs(a.getX(i) - a.getX(i + 1)) < 1e-6) v++; else hz++; } out.push({ vertical: v, horizontal: hz }); } }); return out; }, // build-wall grid lines
  memory: () => ({ ...view.renderer.info.memory, calls: view.renderer.info.render.calls, objects: view.scene.children.length, heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null }) // for leak checks
};
