// ui: HUD, hotbar, palette, inspector, tooltip and toasts. Reads model and state; changes the model only through ops.
import * as THREE from 'three';
import { roundable, edgesOfComp, lithoDims, plateOf, MAX_PLATES, openSides } from './model.js';
import { doc, kids, jointProblems, partById, bbox, groupBox, hexOk, bedWorld, typeName, compsCentre, compName, AXIAL, boxFrame, extSquare, meshes, blendPartners, POINTED, images, addImage, pics } from './model.js';
import { readMeshFile, repairMesh, MESH_EXT } from './importer.js';
import { readSvg } from './svg.js';
import { fontChoices, licences, OFL } from './text.js';
import { st, oc, prefs, selIds, selectOnly, DEFAULT_PLATE_COLOR, walker, FILAMENTS, PLATE_COLOURS, ACCENTS } from './state.js';
import { OWL_SVG, OWL_ICON } from './owl.js';
import { setWalk } from './walk.js';
import { SHAPES, setShape } from './tools/shape.js';
import { curGrid } from './grid.js';
import { fmt, toPrinter, sizePrinter, fmtLen, fmtLenU, fromUnit, unitLabel, rotToPrinter, rotFromPrinter } from './units.js';
import { applyRes, gfxInfo, canvas, overhangCount, thinParts, thinSkipped, invalidateGrid, matFor, previewSlot, wantPic } from './view.js';
import { setView, setScale, stepOrtho, cam } from './camera.js';
import { pointer } from './aim.js';
import { TOOLS, toolById, setTool, slotOf, GROUPS, groupHead, groupTool } from './tools/index.js';
import * as ops from './ops.js';
import { exportFiles, export3mf, exportObj, saveProject, saveSelection, parseProject, bakedMesh, splitHalves, printVolumes, printCost } from './io.js';
import { makeMixer } from './mixer.js';
import { PATTERNS, PIXELED, patternIndex, pixelOf, imageGrid, picColours } from './paint.js';
import { emit, on } from './events.js';
import { CURVES, PROFILES, threadDefaults } from './curves.js';
import { SURFS, CAPS } from './surfaces.js';
import { TEXTURES, textureOf, MIN_DETAIL, FLOWS, TEX_PRESETS } from './texture.js';
import { SCREWS, screwOf, gearModule, HEADS, jointDims, METRIC, gt2Dims, bevelDims, rackDims, PUCKS, JOINER_T, JOINER_SIZES, doveNeck } from './mech.js';
import { cachedGeo, texBusy, setThreads, threadInfo, svgSolid } from './geom.js';
import { texSettings, texName, usePreset, presetOf } from './tools/shared.js';

const $ = id => document.getElementById(id);
const DRILLS = [
  { n: 'M2 clearance', d: 2.4 }, { n: 'M3 clearance', d: 3.4 }, { n: 'M4 clearance', d: 4.5 },
  { n: 'M5 clearance', d: 5.5 }, { n: 'M6 clearance', d: 6.6 }, { n: 'M3 heat-set insert', d: 4.0, depth: 6 },
  { n: 'M3 self-tap', d: 2.8 }, { n: 'Custom', d: null }
];
const PRESETS = [['#f4f1ea', 'White'], ['#1d1d20', 'Black'], ['#8c9096', 'Grey'], ['#e23b2e', 'Red'], ['#ff7a1a', 'Orange'], ['#f5c518', 'Yellow'], ['#2fa35a', 'Green'], ['#1f6fe0', 'Blue'], ['#7b3fc4', 'Purple'], ['#f28cb8', 'Pink'], ['#7a4a2a', 'Brown'], ['#c9a227', 'Silk gold'], ['#a7d8f0', 'Ice blue'], ['#3a5a40', 'Olive'], ['#00a3a3', 'Teal'], ['#d9d0bd', 'Natural']];
const VIEWS = ['fly', 'top', 'front', 'right'];

export function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 1800); }
export function showPos(sp) { const P = toPrinter(sp); $('hPos').textContent = `X ${fmtLen(P[0])} · Y ${fmtLen(P[1])} · Z ${fmtLen(P[2])} ${unitLabel()}`; }
export function showTip(lines) {
  const tipEl = $('tip'), tip = lines.filter(Boolean), m = pointer.mouse;
  if (tip.length && (pointer.locked || m)) {
    tipEl.textContent = tip.join(' · '); tipEl.style.display = 'block';
    const x = pointer.locked ? canvas.clientWidth / 2 : m.x, y = pointer.locked ? canvas.clientHeight / 2 : m.y;
    tipEl.style.left = Math.min(x, canvas.clientWidth - tipEl.offsetWidth - 24) + 'px'; tipEl.style.top = y + 'px';
  } else tipEl.style.display = 'none';
}

export function syncHud() {
  $('hMode').textContent = st.view === 'fly' && walker.on ? (walker.flying ? 'Walk · flying' : 'Walk') : { fly: 'Fly', top: 'Top view', front: 'Front view', right: 'Right view' }[st.view];
  $('hLock').textContent = st.view !== 'fly' ? 'Wheel zoom · right-drag or WASD pan' : pointer.locked ? 'Q frees the cursor' : st.cursorMode ? (pointer.lockOk ? 'Cursor · Q for mouse-look · right-drag to look' : 'Cursor mode: right-drag to look') : 'Click the view or press Q for mouse-look';
  $('hYou').textContent = st.view === 'fly' ? 'You' : 'Zoom';
  $('hScale').textContent = st.view === 'fly' ? (st.scale < 1 ? st.scale.toFixed(2) : st.scale.toFixed(st.scale < 10 ? 2 : 1)) + '×' : fmt(1 / oc.mpp) + ' px/mm';
  $('hGrid').textContent = fmtLenU(curGrid()) + (st.autoGrid ? ' auto' : '');
  $('hSnap').classList.toggle('on', st.snap); $('hSnap').textContent = st.snap ? 'Snap on' : 'Snap off';
  $('hHole').hidden = !(st.hole && st.tool === 'shape'); $('hHole').classList.add('hole');
  const sy = [st.sym.x && 'X', st.sym.y && 'Y'].filter(Boolean); $('hSym').hidden = !sy.length; $('hSym').textContent = 'Mirror ' + sy.join(' + ');
  syncPlates();
}
// build plates in the HUD: a chip per plate (the one worked on lit), + adds one, Only this hides the others
let platesKey = '';
function syncPlates() {
  const key = [doc.plates, st.plate, st.platesOnly].join(); if (key === platesKey) return; platesKey = key;
  $('plChips').innerHTML = Array.from({ length: doc.plates }, (_, i) => `<button class="mini plc${i === st.plate ? ' on' : ''}" data-i="${i}" aria-pressed="${i === st.plate}" title="Work on plate ${i + 1}${i === doc.plates - 1 && i ? ' (right-click: remove it if it is empty)' : ''}">${i + 1}</button>`).join('');
  $('plChips').querySelectorAll('button').forEach(b => { b.onclick = () => ops.setPlate(+b.dataset.i); b.oncontextmenu = e => { e.preventDefault(); if (+b.dataset.i === doc.plates - 1) ops.removePlate(); }; });
  $('plAdd').disabled = doc.plates >= MAX_PLATES; $('plOnly').checked = st.platesOnly; $('plOnly').parentElement.hidden = doc.plates < 2;
}
export function syncView() { VIEWS.forEach(k => $('v' + k).classList.toggle('on', k === st.view && !(k === 'fly' && walker.on))); $('vwalk').classList.toggle('on', st.view === 'fly' && walker.on); }

/* hotbar: 9 slots from prefs.hotbar. Drag a slot onto another to swap, a tool chip onto a slot to place it,
   or a slot onto the tool list to empty it. */
export function buildBar() {
  $('bar').innerHTML = prefs.hotbar.map((id, i) => {
    const t = id && toolById(id);
    return t ? `<button class="slot" draggable="true" data-i="${i}" data-t="${t.id}" title="${t.name} (${i + 1})" aria-label="${t.name}"><i>${i + 1}</i><svg viewBox="0 0 24 24">${t.icon}</svg></button>`
      : `<button class="slot empty" data-i="${i}" title="Empty slot ${i + 1}: drag a tool here from the Hotbar list" aria-label="Empty slot ${i + 1}"><i>${i + 1}</i></button>`;
  }).join('');
  $('bar').querySelectorAll('.slot').forEach(b => {
    b.onclick = () => { if (b.dataset.t) setTool(GROUPS[b.dataset.t] ? groupTool(b.dataset.t) : b.dataset.t); };
    b.ondragstart = e => e.dataTransfer.setData('text/plain', JSON.stringify({ from: +b.dataset.i }));
    b.ondragover = e => e.preventDefault();
    b.ondrop = e => { e.preventDefault(); dropOnSlot(+b.dataset.i, e.dataTransfer.getData('text/plain')); };
  });
  $('toolChips').innerHTML = TOOLS.filter(t => !t.hidden).map(t => `<button class="chip-tool" draggable="true" data-t="${t.id}" title="Drag onto a hotbar slot"><svg viewBox="0 0 24 24">${t.icon}</svg>${t.name}</button>`).join('');
  $('toolChips').querySelectorAll('.chip-tool').forEach(c => {
    c.ondragstart = e => e.dataTransfer.setData('text/plain', JSON.stringify({ tool: c.dataset.t }));
    c.onclick = () => setTool(c.dataset.t);
  });
  $('toolChips').ondragover = e => e.preventDefault();
  $('toolChips').ondrop = e => { e.preventDefault(); const d = parseDrag(e.dataTransfer.getData('text/plain')); if (d && d.from !== undefined) { prefs.hotbar[d.from] = null; hotbarChanged(); } };
}
const parseDrag = s => { try { return JSON.parse(s); } catch (e) { return null; } };
function dropOnSlot(i, data) {
  const d = parseDrag(data); if (!d) return;
  if (d.from !== undefined) { const a = prefs.hotbar[d.from]; prefs.hotbar[d.from] = prefs.hotbar[i]; prefs.hotbar[i] = a; }
  else if (d.tool) { const old = prefs.hotbar.indexOf(d.tool); if (old >= 0) prefs.hotbar[old] = prefs.hotbar[i]; prefs.hotbar[i] = d.tool; }
  hotbarChanged();
}
function hotbarChanged() { buildBar(); syncPanel(); emit('prefs'); }

/* wheel: opened by holding the key of the Shape tool (its shapes) or of a tool group (its tools);
   the mouse direction picks one */
let wheelVec = null, wheelHead = 'shape', wheelItems = SHAPES;
const wheelCur = () => wheelHead === 'shape' ? st.shape : groupHead(st.tool) === wheelHead ? st.tool : groupTool(wheelHead);
export function openWheel(head = 'shape') {
  wheelVec = { x: 0, y: 0 }; wheelHead = head; wheelItems = head === 'shape' ? SHAPES : GROUPS[head].map(toolById);
  const n = wheelItems.length;
  $('wheel').innerHTML = wheelItems.map((s, i) => { const a = -Math.PI / 2 + i * 2 * Math.PI / n; return `<div class="wi" data-s="${s.id}" style="left:${50 + 38 * Math.cos(a)}%;top:${50 + 38 * Math.sin(a)}%"><svg viewBox="0 0 24 24">${s.icon}</svg><span>${s.name}</span></div>`; }).join('');
  $('wheel').classList.toggle('big', n > 6); // many shapes: a wider wheel so the names don't overlap
  $('wheel').hidden = false; wheelHighlight();
}
function wheelPick() {
  if (!wheelVec || Math.hypot(wheelVec.x, wheelVec.y) < 18) return null;
  const n = wheelItems.length, a = Math.atan2(wheelVec.y, wheelVec.x) + Math.PI / 2;
  return wheelItems[((Math.round(a / (2 * Math.PI / n)) % n) + n) % n].id;
}
function wheelHighlight() { const p = wheelPick() || wheelCur(); $('wheel').querySelectorAll('.wi').forEach(w => w.classList.toggle('on', w.dataset.s === p)); }
export function moveWheel(dx, dy) { if (!wheelVec) return; wheelVec.x += dx; wheelVec.y += dy; const m = Math.hypot(wheelVec.x, wheelVec.y); if (m > 80) { wheelVec.x *= 80 / m; wheelVec.y *= 80 / m; } wheelHighlight(); }
export function closeWheel() {
  const p = wheelPick(); $('wheel').hidden = true; wheelVec = null;
  if (wheelHead === 'shape') { if (p) setShape(p); if (st.tool !== 'shape') setTool('shape'); }
  else if (p) setTool(p); else if (groupHead(st.tool) !== wheelHead) setTool(groupTool(wheelHead));
}
/* box select rectangle (canvas pixels), or null to hide it */
export function showBoxSel(r) {
  const b = $('boxSel'); if (!r) { b.hidden = true; return; }
  const cr = canvas.getBoundingClientRect(); b.hidden = false;
  Object.assign(b.style, { left: cr.left + Math.min(r[0], r[2]) + 'px', top: cr.top + Math.min(r[1], r[3]) + 'px', width: Math.abs(r[2] - r[0]) + 'px', height: Math.abs(r[3] - r[1]) + 'px' });
}
export function buildPalette() {
  $('pal').innerHTML = doc.palette.map((c, i) => `<button class="sw" data-i="${i}" title="Slot ${i + 1}" aria-label="Filament slot ${i + 1}" style="background:${hexOk(c) ? c : '#999'}"></button>`).join('');
  $('pal').querySelectorAll('.sw').forEach(b => b.onclick = () => { st.active = +b.dataset.i; syncPanel(); });
  $('palList').innerHTML = doc.palette.map((c, i) => `<button class="sw" data-i="${i}" title="Slot ${i + 1}" aria-label="Edit slot ${i + 1}" style="background:${hexOk(c) ? c : '#999'}"></button>`).join('');
  $('palList').querySelectorAll('.sw').forEach(b => b.onclick = () => { st.active = +b.dataset.i; syncPanel(); });
  doc.palette.forEach((c, i) => matFor(i));
}

let mixer = null; // the colour triangle for the active slot (mixer.js)
function setVal(id, v) { const el = $(id); if (el && document.activeElement !== el) el.value = v; }
// lengths are stored in mm and shown in the chosen unit
const setLen = (id, mm) => setVal(id, fmtLen(mm));
// a line's settings (the Line tool's, pre 'ln', or a selected line's, pre 'pln'); rows that don't apply hide
function syncLineFields(pre, q) {
  setVal(pre + 'Curve', q.curve || 'catmull'); setVal(pre + 'Prof', q.prof || 'round'); setLen(pre + 'Th', q.th); setLen(pre + 'Ft', q.ft || 1);
  setVal(pre + 'Sag', q.sag || 1.2); setVal(pre + 'Ends', q.ends || 'round'); $(pre + 'Loop').checked = !!q.loop;
  $(pre + 'FtL').hidden = q.prof !== 'flat'; $(pre + 'SagL').hidden = q.curve !== 'catenary'; $(pre + 'EndsL').hidden = !!(q.prof && q.prof !== 'round' && !q.thread) || !!q.loop;
  $(pre + 'Thr').checked = !!q.thread; $(pre + 'ThrF').hidden = !q.thread;
  if (pre === 'ln') $('lnStick').checked = !!q.stick; else { $('plnStickL').hidden = q.kind === 'hole'; $('plnStick').checked = q.parent != null; $('plnStick').disabled = q.parent == null; }
  if (q.thread) { setVal(pre + 'ThrN', q.thread.n); setLen(pre + 'ThrCd', q.thread.cd); setVal(pre + 'ThrTw', q.thread.tw); }
}
// a model's settings (the Modeling tool's, pre 'md', or a selected model's, pre 'pmd')
function syncModelFields(pre, q) {
  const s = q.surf || 'catmull', loft = ['catmull', 'bezier', 'flat'].includes(s);
  setVal(pre + 'Surf', s); setLen(pre + 'Th', q.th || 1.6); $(pre + 'Loop').checked = !!q.loop; setVal(pre + 'Caps', q.caps || 'both');
  $(pre + 'LoopL').hidden = !loft; $(pre + 'CapsL').hidden = !loft || !q.loop;
}
// an extrusion's settings (the Sketch tool's, pre 'sk', or a selected extrusion's, pre 'pex')
function syncExtFields(pre, q, h) {
  setVal(pre + 'Pc', q.pc || 'straight'); setVal(pre + 'Pcurve', q.pcurve || 'straight'); setVal(pre + 'Tw', q.tw || 0); setVal(pre + 'Sct', q.sct || 1);
  $(pre + 'HL').hidden = h === null; if (h !== null) setLen(pre + 'H', h);
}
function lineFields(pre) {
  const th = numLen(pre + 'Th'), ft = numLen(pre + 'Ft'), sag = num(pre + 'Sag');
  const on = $(pre + 'Thr').checked, n = num(pre + 'ThrN'), cd = numLen(pre + 'ThrCd'), tw = num(pre + 'ThrTw'), d = threadDefaults(th > 0 ? th : 2);
  // ticking Thread starts from the defaults for this thickness; afterwards the fields set it
  const thread = !on ? null : $(pre + 'ThrF').hidden ? d : { n: n >= 2 ? n : d.n, cd: cd > 0 ? cd : d.cd, tw: tw > 0 ? tw : d.tw };
  return { curve: $(pre + 'Curve').value, prof: $(pre + 'Prof').value, ends: $(pre + 'Ends').value, loop: $(pre + 'Loop').checked, th: th > 0 ? th : null, ft: ft > 0 ? ft : null, sag: sag > 1 ? sag : null, thread };
}
/* reference images (doc.refs): one card each in the World panel. Cards are rebuilt when pictures come or go and
   otherwise only their values update (a field being typed in is left alone). */
const FACES = [['top', 'Top', 'Lying on the plate, seen from the top view'], ['front', 'Front', 'Standing upright at the back of the bed, facing the front view'], ['side', 'Side', 'Standing upright at the far side of the bed, facing the right view']];
let refCards = '';
function syncRefs() {
  const refs = doc.refs || [], key = refs.map(r => r.id + ':' + r.img).join();
  if (key !== refCards) {
    refCards = key;
    $('refList').innerHTML = refs.map(r => `<div class="refCard" data-id="${r.id}">
      <div class="refHead">${images.has(r.img) ? `<img src="${images.get(r.img).url}" alt="">` : ''}<span title="${esc(r.name)}">${esc(r.name)}</span><button class="mini" data-act="del" title="Remove this picture (undo brings it back)" aria-label="Remove ${esc(r.name)}">✕</button></div>
      <div class="seg seg3">${FACES.map(([v, n, t]) => `<button data-act="face" data-v="${v}" title="${t}">${n}</button>`).join('')}</div>
      <div class="f2"><label class="fl"><span>Width <span class="u">mm</span></span><input class="inp" data-k="w" type="number" step="any" min="0"></label><label class="fl"><span>Height <span class="u">mm</span></span><input class="inp" data-k="h" type="number" step="any" min="0"></label></div>
      <div class="f3"><label class="fl" title="Centre, left to right"><span>X</span><input class="inp" data-k="x" type="number" step="any"></label><label class="fl" title="Centre, front to back"><span>Y</span><input class="inp" data-k="y" type="number" step="any"></label><label class="fl" title="Centre, height above the plate"><span>Z</span><input class="inp" data-k="z" type="number" step="any"></label></div>
      <div class="f2"><label class="fl" title="Turn the picture about its own facing"><span>Turn °</span><input class="inp" data-k="turn" type="number" step="any"></label><label class="fl" title="How solid the picture looks"><span>Opacity</span><input data-k="op" type="range" min="0.1" max="1" step="0.05"></label></div>
      <div class="f3"><label class="ck" title="Show the picture; hidden pictures are not aimed at"><input type="checkbox" data-k="show"> Show</label><label class="ck" title="Draw the picture over parts, so you can see it through the model"><input type="checkbox" data-k="over"> Over parts</label><label class="ck" title="Mirror the picture left to right"><input type="checkbox" data-k="flip"> Mirror</label></div>
      <div class="btns"><button class="btn" data-act="scale" title="Click two points on the picture you know the real distance between, then type that distance">Scale by two points</button><button class="btn" data-act="look" title="Switch to the view the picture faces">Look at it</button></div>
    </div>`).join('');
  }
  for (const r of refs) {
    const card = $('refList').querySelector(`.refCard[data-id="${r.id}"]`); if (!card) continue;
    const set = (k, v) => { const el = card.querySelector(`[data-k="${k}"]`); if (el && el !== document.activeElement) { if (el.type === 'checkbox') el.checked = v; else el.value = v; } };
    const P = toPrinter(r.c);
    set('w', fmtLen(r.w)); set('h', fmtLen(r.w * r.a)); set('x', fmtLen(P[0])); set('y', fmtLen(P[1])); set('z', fmtLen(P[2])); set('turn', fmt(r.turn || 0)); set('op', r.op ?? 0.6);
    set('show', !r.hidden); set('over', !!r.over); set('flip', !!r.flip);
    card.querySelectorAll('[data-act="face"]').forEach(b => b.classList.toggle('on', b.dataset.v === r.face));
  }
}
function refField(id, el) {
  const r = (doc.refs || []).find(x => x.id === id); if (!r) return;
  const k = el.dataset.k, v = el.type === 'checkbox' ? el.checked : el.type === 'range' ? +el.value : el.value === '' ? null : +el.value;
  if (k === 'show') return ops.setRef(id, { hidden: !v });
  if (k === 'over' || k === 'flip') return ops.setRef(id, { [k]: v });
  if (k === 'op') return ops.setRef(id, { op: Math.min(1, Math.max(0.1, v)) });
  if (v === null || !isFinite(v)) return syncRefs();
  if (k === 'w' && fromUnit(v) > 0) return ops.setRef(id, { w: fromUnit(v) });
  if (k === 'h' && fromUnit(v) > 0) return ops.setRef(id, { w: fromUnit(v) / r.a });
  if (k === 'turn') return ops.setRef(id, { turn: v });
  if ('xyz'.includes(k)) { const P = toPrinter(r.c); P['xyz'.indexOf(k)] = fromUnit(v); return ops.setRef(id, { c: [P[0], P[2], -P[1]].map(t => Math.round(t * 1000) / 1000) }); }
  syncRefs();
}
const VIEW_OF = { top: 'top', front: 'front', side: 'right' };
function refAction(id, act, v) {
  const r = (doc.refs || []).find(x => x.id === id); if (!r) return;
  if (act === 'del') ops.delRef(id);
  else if (act === 'face') ops.setRef(id, { face: v });
  else if (act === 'look') setView(VIEW_OF[r.face]);
  else if (act === 'scale') {
    if (r.hidden) ops.setRef(id, { hidden: false });
    const prev = st.tool === 'refscale' && st.refScale ? st.refScale.prev : st.tool;
    st.refScale = { id, prev, pts: [], len: 0 }; setView(VIEW_OF[r.face]); setTool('refscale');
  }
}
function applyRefScale() {
  const S = st.refScale, real = numLen('rsLen'); if (!S || S.pts.length < 2 || !(real > 0)) return;
  ops.scaleRef(S.id, real / S.len, S.pts[0]); toolById('refscale').cancel();
  toast(`Picture scaled: those two points are now ${fmtLenU(real)} apart`);
}
// a picture file becomes a reference image (big pictures are scaled down to 2048 pixels across, which is plenty to trace)
// a picture file as { name, data (a data URL, at most 2048 pixels across), pw, ph }
async function readPicture(f) {
  const url = await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = () => no(fr.error); fr.readAsDataURL(f); });
  const im = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
  let pw = im.naturalWidth || 512, ph = im.naturalHeight || 512, data = url;
  const MAX = 2048, k = Math.min(1, MAX / Math.max(pw, ph));
  if (k < 1 || /svg/i.test(f.type)) { // an SVG becomes pixels too (textures can't draw it at any size)
    pw = Math.round(pw * k); ph = Math.round(ph * k);
    const c = document.createElement('canvas'); c.width = pw; c.height = ph; c.getContext('2d').drawImage(im, 0, 0, pw, ph);
    data = /jpe?g/i.test(f.type) ? c.toDataURL('image/jpeg', 0.9) : c.toDataURL('image/png');
  }
  return { name: f.name.replace(/\.[^.]+$/, ''), data, pw, ph };
}
export async function addPicture(f) {
  try {
    const { data, pw, ph } = await readPicture(f);
    const face = st.view === 'front' ? 'front' : st.view === 'right' ? 'side' : 'top', name = f.name.replace(/\.[^.]+$/, '');
    ops.addRef(addImage(name, data, pw, ph), name, pw, ph, face);
    toast(`${f.name} pinned as a reference image (${face === 'top' ? 'on the plate' : face === 'front' ? 'at the back, facing the front' : 'at the far side, facing the right side'}); set its size in the World panel`);
  } catch (e) { toast(`${f.name} couldn't be read as a picture`); }
}

/* texture painting (the Paint slot in Texture mode): the texture, its settings and the printable checks against the
   Printer setting (prefs.line, prefs.layer) */
// each texture's own settings: [key, label, kind (check, len mm, pct share, num, sel), choices for sel]
const TEX_OPTS = { indent: [['reg', 'Regular rows', 'check'], ['sq', 'Square dimples', 'check']], honeycomb: [['wall', 'Wall', 'len']], concrete: [['rough', 'Roughness %', 'pct'], ['pits', 'Pits %', 'pct']], skin: [['wrinkle', 'Wrinkles %', 'pct'], ['pores', 'Pores %', 'pct']], stone: [['gap', 'Gap', 'len'], ['dome', 'Dome %', 'pct'], ['rough', 'Roughness %', 'pct']],
  scales: [['shape', 'Shape', 'sel', [['round', 'Round'], ['pointed', 'Pointed'], ['diamond', 'Diamond']]], ['overlap', 'Overlap %', 'pct']],
  feathers: [['len', 'Length × width', 'num'], ['barbs', 'Barbs apart', 'len']], wood: [['wavy', 'Waviness %', 'pct'], ['knots', 'Knots %', 'pct']], bark: [['rough', 'Roughness %', 'pct']],
  brick: [['bh', 'Brick height', 'len'], ['mortar', 'Mortar', 'len'], ['bond', 'Bond', 'sel', [['running', 'Running'], ['stack', 'Stack']]], ['up', 'Courses level with', 'sel', [['z', 'Part Z (up)'], ['x', 'Part X'], ['y', 'Part Y']]], ['rough', 'Roughness %', 'pct']],
  knurl: [['kind', 'Pattern', 'sel', [['diamond', 'Diamond'], ['straight', 'Straight']]], ['angle', 'Angle °', 'num']],
  picture: [['invert', 'Invert (black high)', 'check']],
  // fur: the 5th entry lists the methods a setting is for
  fur: [['method', 'Printed as', 'sel', [['tufts', 'Tufts'], ['loops', 'Loops'], ['bridges', 'Bridges']]], ['curl', 'Curl %', 'pct', null, ['tufts']], ['len', 'Length out', 'len', null, ['loops']], ['gap', 'Spacing', 'len', null, ['loops', 'bridges']], ['wall', 'Wall distance', 'len', null, ['bridges']], ['up', 'Up to °', 'num', null, ['loops', 'bridges']], ['down', 'Down to °', 'num', null, ['loops', 'bridges']]] };
const FUR_NOTES = { tufts: 'Tufts: clumped, grooved fur in the surface; nothing to do after printing.', loops: 'Loops: thousands of flat tabs two lines wide and just under a layer tall, sticking straight out; each prints as one loop of plastic out into the air and back, which droops into a soft hair. Sized from the Printer setting.', bridges: 'Bridges: strands run out to a thin wall built round the part. After printing, take the wall off, soften the strands with heat (a heat gun or hot water) and brush them out.' };
const TEX_TOOLS = ['paint', 'face', 'brush', 'spray'];
// what textures a part has and which way they run, for the part panel and the Paint panel
let texOn = [];
const texSay = tp => tp.tex.map(L => L.t === 'smooth' ? 'a smoothed stroke' : L.t === 'comb' ? 'a comb stroke' : L.t === 'erase' ? 'an erased stroke' : L.type === 'none' ? 'a face smoothed' : `${texName(L.type)} (${{ face: 'one face', whole: 'whole part', stroke: 'brushed', spray: 'sprayed' }[L.t] || L.t}${L.type === 'brick' ? `, courses level with part ${(L.up || 'z').toUpperCase()}` : ops.turnable(L) ? `, lying ${FLOW_SAY[L.flow || 'down']}` : ''}${L.cols ? `, ${L.cols.s.length} colours by height` : ''})`).join(', ');
const FLOW_SAY = { down: 'down', up: 'up', '+x': 'along +X', '-x': 'along −X', '+y': 'along +Y', '-y': 'along −Y' };
let texOptsFor = '';
function syncTexture() {
  // the textured part the Turn 90° and Remove texture buttons act on: the selected ones, or the part last textured
  { const sel = selIds().map(partById).filter(q => q && q.tex && q.tex.length), last = partById(st.texLast), on = sel.length ? sel : last && last.tex && last.tex.length ? [last] : [];
    $('texOnF').hidden = !on.length; texOn = on.map(q => q.id);
    if (on.length) { $('texOnT').textContent = on.map(q => `${typeName(q)} ${q.id}: ${texSay(q)}`).join('; ') + '.'; $('texOnTurn').hidden = !on.some(q => q.tex.some(ops.turnable)); } }
  const on = st.texture.on && TEX_TOOLS.includes(st.tool);
  $('spDot').closest('label').hidden = on;
  $('pmColour').classList.toggle('on', !st.texture.on); $('pmTex').classList.toggle('on', st.texture.on);
  $('texF').hidden = !on;
  if (!on) return;
  $('fillRow').hidden = true; $('spDot').closest('label').hidden = true; // colour-only settings (the brush size and spray density stay: they size texture strokes too)
  const stroke = ['brush', 'spray'].includes(st.tool); $('texBrushF').hidden = !stroke; $('texEraseL').hidden = $('texCombL').hidden = st.tool !== 'brush';
  if (stroke) { setVal('texSoft', Math.round(st.texture.soft * 100)); setVal('texStr', Math.round(st.texture.str * 100)); $('texErase').checked = st.texture.erase; $('texComb').checked = st.texture.comb; }
  const type = st.texture.type, s = texSettings(type), T = textureOf(type), opts = (TEX_OPTS[type] || []).filter(o => !o[4] || o[4].includes(s.method));
  const strand = type === 'fur' && s.method !== 'tufts'; // fur printed as strands: no relief settings
  $('texSize').closest('.f2').hidden = $('texDir').hidden = $('texDetail').closest('.f2').hidden = strand;
  $('texPick').innerHTML = TEXTURES.map(t => `<button class="btn${t.id === type ? ' on' : ''}" data-t="${t.id}" title="${t.note}">${t.name}</button>`).join('');
  $('texNote').textContent = type === 'fur' ? FUR_NOTES[s.method] || T.note : T.note + '.';
  // presets: the starters in the list, this model's saved ones as buttons
  if (!$('texPre').options.length) $('texPre').innerHTML = '<option value="">Starter presets…</option>' + TEX_PRESETS.map((q, i) => `<option value="${i}">${esc(q.name)}</option>`).join('');
  const pk = JSON.stringify(doc.texPresets || []);
  if ($('texPreSaved').dataset.k !== pk) { $('texPreSaved').dataset.k = pk; $('texPreSaved').innerHTML = (doc.texPresets || []).map((q, i) => `<button class="btn" data-i="${i}" title="${esc(texName(q.type))}, saved with this model">${esc(q.name)}<b data-del="${i}" title="Delete this preset" aria-label="Delete ${esc(q.name)}">×</b></button>`).join(''); }
  // your picture: the pictures in the library to pick from
  $('texPicF').hidden = type !== 'picture';
  if (type === 'picture') { const keys = [...images.keys()], ik = keys.join() + s.img; if ($('texPics').dataset.k !== ik) { $('texPics').dataset.k = ik; $('texPics').innerHTML = keys.map(k => `<button class="${k === s.img ? 'on' : ''}" data-k="${k}" title="${esc(images.get(k).name)}" aria-label="${esc(images.get(k).name)}" style="background-image:url(${images.get(k).url})"></button>`).join('') || '<p class="hint">No pictures yet: add one.</p>'; } }
  setLen('texSize', s.size); setLen('texDepth', s.depth); setLen('texDetail', st.texture.detail);
  $('texDir').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === s.dir));
  if (texOptsFor !== type + (s.method || '')) {
    texOptsFor = type + (s.method || '');
    const field = ([k, name, kind, ch]) => kind === 'check' ? '' : kind === 'sel' ? `<label class="fl">${name}<select class="inp" data-o="${k}">${ch.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select></label>` : kind === 'len' ? `<label class="fl"><span>${name} <span class="u">${unitLabel()}</span></span><input class="inp" data-o="${k}" type="number" step="any" min="0"></label>` : kind === 'num' ? `<label class="fl">${name}<input class="inp" data-o="${k}" type="number" step="any" min="0"></label>` : `<label class="fl">${name}<input class="inp" data-o="${k}" type="number" step="5" min="0" max="100"></label>`;
    const nums = opts.filter(o => o[2] !== 'check'), checks = opts.filter(o => o[2] === 'check');
    $('texOpts').innerHTML = (nums.length ? `<div class="${nums.length > 2 ? 'f3' : 'f2'}">${nums.map(field).join('')}</div>` : '') + checks.map(([k, name]) => `<label class="ck"><input type="checkbox" data-o="${k}"> ${name}</label>`).join('');
  }
  for (const [k, , kind] of opts) { const el = $('texOpts').querySelector(`[data-o="${k}"]`); if (!el || el === document.activeElement) continue; if (kind === 'check') el.checked = !!s[k]; else el.value = kind === 'len' ? fmtLen(s[k]) : kind === 'sel' ? s[k] : kind === 'num' ? +(+s[k]).toFixed(3) : Math.round((s[k] ?? 0) * 100); }
  $('texFlowF').hidden = !T.flow; if (T.flow) { if (!$('texFlow').options.length) $('texFlow').innerHTML = FLOWS.map(([v, n]) => `<option value="${v}">${n}</option>`).join(''); setVal('texFlow', s.flow || 'down'); [...$('texFlow').options].forEach(op => op.disabled = !!T.axis && op.value === 'point'); } // grain and knurling wind round an axis
  // colours by height (not for fur printed as strands)
  $('texColF').hidden = strand; const cols = st.texture.cols; $('texColOn').checked = !!cols; $('texColBox').hidden = !cols;
  if (cols) { $('texColN').querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.v === cols.s.length)); drawColBar(); }
  $('texLight').checked = st.texLight; $('texEdges').checked = st.texture.edges; $('texHoles').checked = st.texture.holes; $('texDown').checked = st.texture.down;
  const w = [], line = prefs.line, layer = prefs.layer;
  if (s.depth < layer) w.push(`Depth is under one layer (${fmtLenU(layer)}): flat tops won't show it.`);
  if (s.size < 4 * line) w.push(`Features this small blur at a ${fmtLenU(line)} line.`);
  if (type === 'honeycomb' && s.wall < 2 * line) w.push(`Walls thinner than two lines (${fmtLenU(2 * line)}) won't print solid.`);
  if (type === 'stone' && s.gap < line) w.push(`Gaps narrower than a line (${fmtLenU(line)}) fill in.`);
  if (type === 'brick' && s.mortar < line) w.push(`Mortar narrower than a line (${fmtLenU(line)}) fills in.`);
  if ((type === 'knurl' || type === 'wood') && s.size < 2 * line) w.push(`Lines closer than two printed lines (${fmtLenU(2 * line)}) merge.`);
  if (type === 'feathers' && s.barbs < 2 * line) w.push(`Barbs closer than two printed lines (${fmtLenU(2 * line)}) won't show.`);
  if (strand && s.gap < 2.5 * line) w.push(`Strands this close (under ${fmtLenU(2.5 * line)} apart) run into each other.`);
  if (strand && s.method === 'loops' && s.len > 8) w.push('Loops longer than about 8 mm sag a lot before they cool.');
  if (type === 'picture' && !images.has(s.img)) w.push('Pick or add a picture first.');
  if (st.texture.detail > s.size / 5) w.push(`Detail is coarse for this size: ${fmtLenU(Math.max(MIN_DETAIL, Math.round(s.size / 5 * 100) / 100))} or finer shows it properly.`);
  $('texWarn').hidden = !w.length; $('texWarn').textContent = w.join(' ');
}

// the colour bands bar: one band per slot from gaps (left) to tips (right), a white mark at each stop
let colBand = -1;
function drawColBar() {
  const C = st.texture.cols, bar = $('texColBar'); if (!C) return;
  const edges = [0, ...C.at, 1];
  bar.innerHTML = C.s.map((s, i) => `<div class="band${i === colBand ? ' on' : ''}" data-i="${i}" style="left:${edges[i] * 100}%;width:${(edges[i + 1] - edges[i]) * 100}%;background:${doc.palette[s]}" title="Slot ${s + 1}: from ${Math.round(edges[i] * 100)}% to ${Math.round(edges[i + 1] * 100)}% of the height. Click to give it the slot chosen in the palette"></div>`).join('')
    + C.at.map((a, i) => `<div class="stop" data-i="${i}" style="left:${a * 100}%" title="Drag to move where slot ${C.s[i + 1] + 1} starts"></div>`).join('');
}
const evenCols = (n, from) => { const s = Array.from({ length: n }, (_, i) => from && from.s[i] !== undefined ? from.s[i] : (st.active + i) % 16); return { s, at: Array.from({ length: n - 1 }, (_, i) => Math.round((i + 1) / n * 100) / 100) }; };

export function syncPanel() {
  const T = toolById(st.tool), title = T.sub ? `${T.name} · ${T.sub}` : T.name, slot = slotOf(st.tool);
  $('toolTitle').textContent = title; $('toolKey').textContent = slot >= 0 ? 'key ' + (slot + 1) : 'not on hotbar'; $('toolHint').textContent = T.hint; $('toolName').textContent = title;
  const showFor = [st.tool, st.tool + '-' + st.shape];
  document.querySelectorAll('#secTool [data-for]').forEach(d => d.hidden = !d.dataset.for.split(' ').some(x => showFor.includes(x)));
  $('shapePick').innerHTML = SHAPES.map(s => `<button class="shp${s.id === st.shape ? ' on' : ''}" data-s="${s.id}" title="${s.name}" aria-label="${s.name}"><svg viewBox="0 0 24 24">${s.icon}</svg>${s.name}</button>`).join('');
  $('shapePick').querySelectorAll('.shp').forEach(b => b.onclick = () => setShape(b.dataset.s));
  const ss = $('bar').querySelector('.slot[data-t="shape"] svg'); if (ss) ss.innerHTML = toolById('shape').icon;
  // a group's slot shows its active tool (unless that tool also has a slot of its own)
  for (const h of Object.keys(GROUPS)) { const gs = $('bar').querySelector(`.slot[data-t="${h}"] svg`), cur = GROUPS[h].includes(st.tool) && !prefs.hotbar.includes(st.tool) ? st.tool : groupTool(h); if (gs) gs.innerHTML = toolById(cur).icon; }
  const ci = $('compInfo'); ci.hidden = !st.comps.length;
  const lp = st.comps.length && st.comps.every(c => c.k === 'v' && POINTED.includes((partById(c.pid) || {}).type)), lineOnly = lp && st.comps.every(c => partById(c.pid).type === 'line'); // points of lines or models
  if (st.comps.length) ci.textContent = (st.comps.length === 1 ? compName(st.comps[0]) : `${st.comps.length} ${lp ? 'points' : 'faces, edges or corners'}`) + ' selected. '
    + (lp ? 'Drag the arrows (or type in the box) to move; E lifts it a grid step (Shift+E lowers), Insert adds a point after it' + (lineOnly ? ', Alt+scroll changes its thickness' : '') + ', Delete removes it.' : 'Drag the arrows to move, E extrudes faces, Alt+scroll tapers.');
  $('ptAddF').hidden = !(lp && st.comps.length === 1);
  const er = st.comps.length && st.comps.every(c => edgesOfComp(partById(c.pid), c).length); $('rndCF').hidden = !er; if (er) setLen('rndCR', st.rnd.r);
  $('ptThF').hidden = !lineOnly; if (lineOnly) { const c = st.comps[0], q = partById(c.pid); setLen('ptTh', (q.pth && q.pth[c.i]) || q.th); }
  // build walls
  $('wallX').checked = st.walls.x; $('wallY').checked = st.walls.y; $('wallXF').hidden = !st.walls.x; $('wallYF').hidden = !st.walls.y;
  setLen('wallXAt', st.walls.xAt); setLen('wallYAt', st.walls.yAt);
  syncRefs();
  // Scale picture
  if (st.refScale) { const S = st.refScale; $('rsNow').value = S.pts.length === 2 ? fmtLen(S.len) : ''; $('rsApply').disabled = S.pts.length < 2; $('rsLen').disabled = S.pts.length < 2; }
  // Mold and Chisel's pen
  setLen('smSize', st.smooth.r * 2); setVal('smStr', st.smooth.str);
  setLen('penSize', st.pen.size); setLen('penDepth', st.pen.depth); document.querySelectorAll('#penType button').forEach(b => b.classList.toggle('on', b.dataset.v === st.pen.type));
  // Modify slot settings
  setVal('rvDeg', st.revolve.deg); $('rvKeep').checked = st.revolve.keep; setVal('rvAt', st.revolve.at || 'click'); setVal('rvAx', st.revolve.ax || 'y'); $('rvAxL').hidden = (st.revolve.at || 'click') === 'click';
  setVal('cpN', st.copies.n); setVal('cpDeg', st.copies.deg); setLen('cpRise', st.copies.rise); $('cpTurn').checked = st.copies.turn;
  ['cpDegL', 'cpRiseL', 'cpTurnL'].forEach(id => { $(id).hidden = st.copies.mode !== 'circle'; });
  setVal('twA', st.twist.a);
  for (const [seg, v] of [['cpMode', st.copies.mode], ['twAx', String(st.twist.ax)], ['mrAx', String(st.mirror.ax)], ['mrCopy', st.mirror.copy ? '1' : '0']]) document.querySelectorAll(`#${seg} button`).forEach(b => b.classList.toggle('on', b.dataset.v === v));
  syncLineFields('ln', st.line); syncModelFields('md', st.modeling); syncExtFields('sk', st.sketch, st.sketch.h);
  document.querySelectorAll('#skMode button').forEach(b => b.classList.toggle('on', b.dataset.v === st.sketch.mode));
  document.querySelectorAll('.u').forEach(s => { s.textContent = unitLabel(); });
  const bs = sizePrinter(st.box); setLen('bw', bs[0]); setLen('bd', bs[1]); setLen('bh', bs[2]);
  setLen('cd', st.cyl.d); setLen('ch', st.cyl.h); setVal('cax', st.cyl.axis);
  setLen('xd', st.prism.d); setLen('xh', st.prism.h); setVal('xs', st.prism.sides); setVal('xax', st.prism.axis);
  const g = st.dims[st.shape]; // the newer shapes
  if (g && g.s) { const s = sizePrinter(g.s); setLen('gw', s[0]); setLen('gd', s[1]); setLen('gh', s[2]); if (g.e) setVal('ge', g.e); }
  if (g && g.d) {
    setLen('ad', g.d); setLen('ah', st.shape === 'torus' ? g.t : g.h); setVal('aax', g.axis); $('ahL').textContent = { torus: 'Ring', capsule: 'Length' }[st.shape] || 'Height';
    if (st.shape === 'cone') setLen('ad2', g.d2); if (st.shape === 'tube') setLen('aw', g.wall);
  }
  // Scale tool: the selection's box, in printer order (a single turned part: along its own sides)
  const sF = st.selSet.size ? boxFrame(selIds()) : null;
  ['scX', 'scY', 'scZ'].forEach((id, i) => { $(id).disabled = !sF; setVal(id, sF ? fmtLen(2 * sF.e[[0, 2, 1][i]]) : ''); });
  $('scHoles').checked = st.scaleHoles;
  $('scNote').textContent = !sF ? 'Select parts to scale them.' : sF.R[0] === 1 && sF.R[4] === 1 && sF.R[8] === 1 ? 'Typed sizes keep the box\'s minimum corner in place.' : 'This part is turned, so the sizes are along its own sides.';
  setLen('hw', st.hollow.wall); for (let k = 0; k < 6; k++) { $('hop' + k).checked = st.hollow.open.includes(k); $('hop' + k).disabled = !(st.hollow.wall > 0); }
  $('pivBase').classList.toggle('on', st.pivot !== 'centre'); $('pivMid').classList.toggle('on', st.pivot === 'centre');
  syncTextFields('tx', st.dims.text);
  // the mechanical shapes and rounded box
  setLen('bR', st.boxR);
  const ge = st.dims.gear; setVal('geN', ge.n); setVal('geM', ge.m); setLen('geH', ge.h); setVal('geBk', ge.bore.k); setLen('geBd', ge.bore.d); setVal('geAx', ge.axis); $('geBd').disabled = ge.bore.k === 'none';
  setVal('geK', ge.gk || 'spur'); setVal('geN2', ge.n2); setLen('geBw', ge.bw); $('geN2L').hidden = ge.gk !== 'bevel'; $('geBwL').hidden = ge.gk !== 'gt2';
  $('geM').parentElement.hidden = ge.gk === 'gt2'; $('geH').parentElement.hidden = ge.gk === 'gt2'; $('geBk').parentElement.hidden = $('geBd').parentElement.hidden = ge.gk === 'rack';
  $('geNote').textContent = ge.gk === 'gt2' ? (G => `For a ${fmtLenU(ge.bw)} GT2 belt: pitch Ø ${fmtLenU(ge.n * 2 / Math.PI)}, flanges Ø ${fmtLenU(G.d)}, ${fmtLenU(G.h)} tall.`)(gt2Dims(ge.n, ge.bw))
    : ge.gk === 'rack' ? `${fmtLenU(rackDims(ge.n, ge.m).L)} long; it meshes with spur gears of module ${ge.m}. Thick is its face width.`
    : ge.gk === 'bevel' ? `Meets a ${ge.n2}-tooth bevel gear at 90° (Add its mate in the part panel). Pitch Ø ${fmtLenU(ge.m * ge.n)} at the big end; thick is at most ${fmtLenU(bevelDims(ge.n, ge.m * (ge.n + 2), ge.n2, ge.h).hMax)}.`
    : `Tip Ø ${fmtLenU(ge.m * (ge.n + 2))}, pitch Ø ${fmtLenU(ge.m * ge.n)}. Gears mesh when their modules match.`;
  const jo = st.dims.joiner; setVal('joK', jo.jk); $('joTL').hidden = !JOINER_T[jo.jk]; $('joTT').textContent = jo.jk === 'hinge' ? 'Web ' : 'Beam '; if (JOINER_T[jo.jk]) setLen('joT', jo.t);
  $('joNote').textContent = { dove: `The tail sticks out ${fmtLenU(jo.s[1])} with 15° sides (neck ${fmtLenU(doveNeck(jo.s[0], jo.s[1]))}); carve the same size into the other part for its slot. Print both lying so the slot runs along the bed.`,
    pin: 'Carve a pin hole in each part and print the pins on their own (standing up): the holes are a quarter of the printer fit wider, so the pin presses in tight.',
    snap: `A hook on a springy beam; carve the same size in the other part for the slot it pushes through. Its wall should be about ${fmtLenU(jo.s[1] * 0.6)} thick so the lip catches. Print it with the beam standing up.`,
    hinge: 'Two pads joined by a thin web along the bottom: print it flat, in PETG, PP or TPU (PLA cracks after a few bends). Join the pads to your two parts.' }[jo.jk];
  const th = st.dims.thread, thStd = METRIC[th.d] === th.pt ? String(th.d) : 'custom'; setVal('thM', thStd); setLen('thD', th.d); setLen('thP', th.pt); setLen('thH', th.h); setVal('thAx', th.axis);
  $('thNote').textContent = `${st.hole ? 'Threaded hole' : 'Threaded rod'}: ISO metric profile, right-handed.${st.hole ? ` Grown by the printer fit (${fmtLenU(prefs.fit)}).` : ''}${th.d < 6 ? ' Under M6, printed threads are weak: a screw hole or heat-set insert is better.' : ''}`;
  const so = st.dims.standoff; setVal('soM', String(so.m)); setVal('soHead', so.head); setLen('soD', so.d); setLen('soH', so.h); setVal('soAx', so.axis);
  $('addMode').classList.toggle('on', !st.hole); $('carveMode').classList.toggle('on', st.hole); $('snapCk').checked = st.snap; $('snapPartsCk').checked = st.snapParts; setVal('gridSel', st.autoGrid ? 'auto' : String(st.grid));
  setVal('dp', String(st.drill.i)); setLen('dd', st.drill.d); setLen('ddep', st.drill.depth);
  const D = st.drill; document.querySelectorAll('#dKind button').forEach(b => b.classList.toggle('on', b.dataset.v === D.kind)); document.querySelectorAll('#dStyle button').forEach(b => b.classList.toggle('on', b.dataset.v === D.style));
  $('dPlainF').hidden = D.kind !== 'plain'; $('dScrewF').hidden = D.kind === 'plain' || D.kind === 'puck'; $('dPuckF').hidden = D.kind !== 'puck'; $('ddep').parentElement.hidden = D.kind === 'puck';
  { const k = PUCKS.findIndex(q => q.d === D.puck.d && q.h === D.puck.h); setVal('dPk', k < 0 ? 'custom' : String(k)); setLen('dPkD', D.puck.d); setLen('dPkH', D.puck.h); setLen('dPkW', D.puck.wig); } $('dHeadL').hidden = D.kind !== 'screw'; $('dNutF').hidden = D.kind !== 'nut'; $('dAtF').hidden = D.kind !== 'nut' || D.style === 'pocket'; $('dSlL').hidden = D.style !== 'slot';
  $('dFit').checked = D.fit; setVal('dM', String(D.m)); setVal('dHead', D.head); setLen('dAt', D.at); setLen('dSl', D.sl);
  { const S = screwOf(D.m); $('dNote').textContent = D.kind === 'puck' ? `A pocket Ø${fmtLen(D.puck.d + D.puck.wig)} × ${fmtLenU(D.puck.h + D.puck.wig / 2)} deep, so the light drops in and sits flush. Measure your light: sizes vary.` : D.kind === 'plain' ? (D.fit ? `Holes take the printer fit (${fmtLenU(prefs.fit)} all round, set under Printer).` : 'Exactly the Ø typed, no fit.') : D.kind === 'nut' ? `M${D.m} nut: ${fmtLen(S.af)} across the flats, ${fmtLen(S.nutH)} thick, with a ${fmtLen(S.clear)} clearance hole; the printer fit is added.` : D.head === 'tap' ? `A ${fmtLen(S.tap)} pilot: the screw cuts its own thread (no fit).` : D.head === 'insert' ? `A ${fmtLen(S.ins)} hole for the insert (${fmtLen(S.insL)} long), plus the printer fit.` : `${fmtLen(S.clear)} clearance${D.head === 'bore' ? `, head ${fmtLen(S.head)} × ${fmtLen(S.headH)} deep` : D.head === 'sink' ? `, countersunk to ${fmtLen(S.sink)}` : ''}, plus the printer fit.`; }
  setLen('prFit', prefs.fit);
  { const J = st.joint, D = jointDims({ d: J.d, g: J.g, h: J.h }); document.querySelectorAll('#jKind button').forEach(b => b.classList.toggle('on', b.dataset.v === J.jt)); setLen('jD', J.d); setLen('jH', J.h); setLen('jG', J.g); $('jHL').hidden = J.jt !== 'hinge';
    $('jNote').textContent = J.jt === 'hinge' ? `Three knuckles ${fmtLen(D.kl)} long, pin Ø${fmtLen(D.pin)}.${D.kl < 3 ? ' Short knuckles: make it longer.' : ''}` : J.jt === 'ball' ? `Socket ${fmtLen(2 * D.ro)} across, open 45° toward its neck.` : `Rings Ø${fmtLen(2 * (D.R + D.t / 2))}, ${fmtLen(D.t)} thick, ${fmtLen(D.pitch)} apart.`; }
  document.querySelectorAll('#measMode button').forEach(b => b.classList.toggle('on', b.dataset.v === st.measMode));
  // section view: the cut's axis and where it is (within the bed)
  { const S = st.section, lim = S.ax === 'x' ? [-doc.bed[0] / 2, doc.bed[0] / 2] : S.ax === 'y' ? [-doc.bed[1] / 2, doc.bed[1] / 2] : [0, doc.bed[2]];
    $('secOn').checked = S.on; $('secF').hidden = !S.on; $('secAt').min = lim[0]; $('secAt').max = lim[1]; $('secAt').value = S.at; setLen('secAtN', S.at); $('secFlip').checked = S.flip;
    document.querySelectorAll('#secAx button').forEach(b => b.classList.toggle('on', b.dataset.v === S.ax)); }
  setLen('prLine', prefs.line); setLen('prLayer', prefs.layer);
  syncTexture();
  setLen('bedW', doc.bed[0]); setLen('bedD', doc.bed[1]); setLen('bedH', doc.bed[2]);
  $('symX').checked = st.sym.x; $('symY').checked = st.sym.y; $('symAt').textContent = `through X ${fmtLen(st.sym.c[0])}, Y ${fmtLen(-st.sym.c[1])} ${unitLabel()}`;
  setVal('units', prefs.units); $('showPlate').checked = prefs.showPlate;
  $('bar').querySelectorAll('.slot').forEach(b => b.classList.toggle('on', b.dataset.t === st.tool || (b.dataset.t === groupHead(st.tool) && !prefs.hotbar.includes(st.tool))));
  document.querySelectorAll('#pal .sw, #palList .sw').forEach(b => b.classList.toggle('on', +b.dataset.i === st.active));
  syncPaintPanel();
  $('followCk').checked = st.follow; $('follow90Ck').checked = st.follow90; $('follow90L').hidden = !st.follow; st.tilt.forEach((v, i) => setVal('tilt' + 'XYZ'[i], v));
  $('slotNo').textContent = st.active + 1; setVal('hexIn', doc.palette[st.active]); if (mixer) mixer.set(doc.palette[st.active]);
  const p = st.sel ? partById(st.sel) : null; $('secPart').hidden = !p;
  if (p) {
    const ids = selIds(), multi = ids.length > 1, allLocked = ids.every(id => (partById(id) || {}).locked);
    $('partTitle').textContent = multi ? `${ids.length} parts selected` : (p.kind === 'hole' ? 'Hole' : typeName(p)) + ' ' + p.id + (p.locked ? ' (locked)' : '') + (p.sym ? ' (mirrored)' : '');
    $('pUnlink').hidden = !ids.some(id => (partById(id) || {}).sym);
    $('pkRow').hidden = multi; $('pDup').hidden = multi;
    $('pLock').textContent = allLocked ? 'Unlock' : 'Lock';
    $('pkSolid').classList.toggle('on', p.kind === 'solid'); $('pkHole').classList.toggle('on', p.kind === 'hole');
    const bb = multi ? groupBox(ids) : bbox(p), mn = [bb.min[0], -bb.max[2], bb.min[1]];
    setLen('px', mn[0]); setLen('py', mn[1]); setLen('pz', mn[2]);
    const sup = p.type === 'supersphere' || p.type === 'superellipse';
    $('pBoxF').hidden = multi || !(Array.isArray(p.s) || ['mesh', 'line', 'model', 'extrude', 'revolve'].includes(p.type));
    $('pLineF').hidden = !ids.every(id => (partById(id) || {}).type === 'line'); if (p.type === 'line') syncLineFields('pln', p);
    $('pModelF').hidden = !ids.every(id => (partById(id) || {}).type === 'model'); if (p.type === 'model') syncModelFields('pmd', p);
    $('pExtF').hidden = !ids.every(id => (partById(id) || {}).type === 'extrude');
    $('pTwistF').hidden = multi; if (!multi) { setVal('ptw', p.twist ? p.twist.a : 0); if (p.twist) setVal('ptwAx', p.twist.ax ?? 1); } // with no twist yet the axis stays as chosen
    $('pRevF').hidden = p.type !== 'revolve'; if (p.type === 'revolve') setVal('prvDeg', p.deg || 360);
    if (p.type === 'extrude') syncExtFields('pex', p, p.path.length === 2 ? Math.hypot(...p.path[1].map((x, i) => x - p.path[0][i])) : null);
    // an imported mesh: where it came from, how many triangles, whether it is closed, and the inch fix
    $('pMeshF').hidden = multi || p.type !== 'mesh';
    if (p.type === 'mesh') {
      const m = meshes.get(p.mesh), cm = m && m.cols && p.cmap;
      $('pMeshT').textContent = `${p.name || 'Imported mesh'}: ` + (m ? `${m.tris.toLocaleString()} triangles, ${m.open ? m.open + ' open edges' : 'watertight'}` : 'its triangles are missing (open the project file that has them)') + (p.sc && p.sc.some(v => v < 0) ? ', mirrored' : '') + '.'
        + (cm ? ` Its ${m.cols.length} colour${m.cols.length === 1 ? '' : 's'} print in slot${m.cols.length === 1 ? '' : 's'} ${p.cmap.map(s => s + 1).join(', ')}` + (p.cmap.every((s, k) => (doc.palette[s] || '').toLowerCase() === m.cols[k]) ? ', exactly as painted.' : ' (your nearest colours).') : '');
      $('pFileCols').hidden = !cm || p.cmap.every((s, k) => (doc.palette[s] || '').toLowerCase() === m.cols[k]);
    } $('pCylF').hidden = multi || !AXIAL.includes(p.type); $('pSidesF').hidden = multi || p.type !== 'prism';
    $('pMoreF').hidden = multi || !(sup || p.type === 'cone'); $('pd2L').hidden = p.type !== 'cone'; $('peL').hidden = !sup;
    if (p.type === 'cone') setLen('pd2', p.d2 || 0); if (sup) setVal('pe', p.e || 0.5);
    // a cone, torus or capsule pulled out of round (Scale tool) keeps its sizes plus a stretch; say so here
    $('pStretchF').hidden = multi || !p.sc;
    if (p.sc) $('pStretchT').textContent = 'Stretched ' + [0, 2, 1].map((k, i) => p.sc[k] !== 1 ? `×${+p.sc[k].toFixed(3)} along ${p.rot ? 'its own ' : ''}${'XYZ'[i]}` : '').filter(Boolean).join(', ') + '. The sizes above are before the stretch.';
    { const ps = selIds().map(partById).filter(Boolean), on = new Set(ps.map(plateOf)); // On plate: always offered, New plate makes another
      $('pPlate').innerHTML = (on.size > 1 ? '<option value="" disabled>Several</option>' : '') + Array.from({ length: doc.plates }, (_, i) => `<option value="${i}">Plate ${i + 1}</option>`).join('') + (doc.plates < MAX_PLATES ? '<option value="new">New plate</option>' : '');
      $('pPlate').value = on.size > 1 ? '' : String([...on][0] ?? 0); }
    $('pLatF').hidden = selIds().map(partById).some(q => !q || q.kind !== 'solid');
    if (!$('pLatF').hidden) { const L = p.lat; setVal('plK', L ? L.k : 'none'); $('plCell').parentElement.hidden = $('plWall').parentElement.hidden = !L; $('plSeedF').hidden = !L || L.k !== 'voronoi'; if (L) { setLen('plCell', L.cell); setLen('plWall', L.w); }
      $('plLatNote').textContent = !L ? '' : L.k === 'gyroid' ? (p.shell > 0 || p.lamp > 0 ? 'Gyroid openings through the wall.' : 'An open gyroid lattice: light and strong, prints without supports.') + ' Big parts take a few seconds to build.'
        : p.shell > 0 || p.lamp > 0 ? 'A Voronoi lamp: the wall becomes a web round the cells.' : 'On a solid the cells are closed inside: give it a Shell or Lamp wall for an open web.';
      if (L && L.w < 2 * prefs.line) $('plLatNote').textContent += ` Walls under ${fmtLenU(2 * prefs.line)} (two lines) may not print.`; }
    $('pLithoF').hidden = multi || p.type !== 'litho';
    if (p.type === 'litho' && !multi) {
      document.querySelectorAll('#plForm button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === p.form)));
      setLen('plW', p.w); setVal('plDeg', p.deg); $('plDegL').hidden = p.form !== 'arc'; setLen('plT0', p.t0); setLen('plT1', p.t1); setLen('plF', p.f); $('plF').parentElement.hidden = false; setLen('plPx', p.px); $('plInv').checked = !!p.inv;
      $('plWL').firstElementChild.firstChild.textContent = p.form === 'cyl' ? 'Round ' : 'Picture width ';
      const D = lithoDims(p), sz = sizePrinter(p.ms);
      $('plNote').textContent = (p.form === 'cyl' ? `A lampshade Ø${fmtLen(2 * (D.R + p.t1))} outside, Ø${fmtLen(2 * D.R)} inside, ${fmtLenU(D.Ht)} tall. ` : `${fmtLen(sz[0])} × ${fmtLen(sz[2])} ${unitLabel()}, ${fmtLenU(sz[1])} deep. `)
        + 'Print it standing up, 100% infill (or walls that fill it), in white or a pale filament; hold it to a light to see the picture.';
    }
    $('pTextF').hidden = multi || p.type !== 'text'; if (p.type === 'text') syncTextFields('ptx', p);
    $('pHollowF').hidden = multi || p.type === 'poly' || p.type === 'mesh' || p.type === 'text' || p.kind !== 'solid'; setLen('phw', p.wall || 0); { const os = p.wall ? openSides(p) : [3]; for (let k = 0; k < 6; k++) { $('phop' + k).checked = os.includes(k); $('phop' + k).disabled = !p.wall; } }
    // smooth blend: one radius for every selected solid (blank when they differ); says when there is nothing to melt into
    const sols = ids.map(partById).filter(q => q && q.kind === 'solid'), bl = sols.map(q => q.blend || 0);
    $('pBlendF').hidden = !sols.length; if (sols.length) { if (bl.every(v => v === bl[0])) setLen('pbl', bl[0]); else setVal('pbl', ''); }
    // its 3D textures (texture.js): what they are, how heavy the textured surface is, and a way to take them off
    const tps = ids.map(partById).filter(q => q && q.kind === 'solid' && q.tex && q.tex.length), tp = tps.length === 1 ? tps[0] : null; $('pTexF').hidden = !tps.length;
    if (tps.length) {
      $('pTexTurn').hidden = !tps.some(q => q.tex.some(ops.turnable));
      if (!tp) $('pTexT').textContent = `${tps.length} of these parts have textures: ` + tps.map(q => `${typeName(q)} ${q.id}: ${texSay(q)}`).join('; ') + '.';
      else { const cg = cachedGeo(tp.id), info = (cg || {}).texInfo, names = texSay(tp);
        $('pTexT').textContent = `Texture: ${names}.` + (cg && cg.pending ? ' Building the texture in the background…' : '') + (info && !(cg && cg.pending) ? ` ${info.tris >= 1e6 ? (info.tris / 1e6).toFixed(1) + ' million' : Math.round(info.tris / 1000) + 'k'} triangles at ${fmtLenU(info.detail)} detail.` + (info.coarse ? ' The detail was raised to stay under 3 million triangles.' : '') + (!st.texLight && info.tris > 1500000 ? ' Heavy: Light preview (Paint slot, Texture) draws it faster.' : '') : ''); }
    }
    const lone = sols.filter(q => q.blend > 0 && !blendPartners(q, doc.parts.filter(h => h.kind === 'hole')).length);
    $('pBlendT').hidden = !lone.length; $('pBlendT').textContent = 'Smooth blend rounds the seam where a part touches or overlaps another solid' + (multi ? '; some of these touch nothing yet.' : '; this one touches nothing yet.');
    if (p.type === 'prism') setVal('psides', p.sides);
    // rotation in printer degrees; an editable solid has its turn built in, so it shows 0 and a typed angle turns it by that much
    // several parts: the fields show 0 and a typed angle turns them together about their middle
    rotToPrinter(multi || p.type === 'poly' ? null : p.rot).forEach((v, i) => setVal('pr' + 'xyz'[i], v));
    if (Array.isArray(p.s) || ['mesh', 'line', 'model', 'extrude', 'revolve'].includes(p.type)) { const s = sizePrinter(['mesh', 'line', 'model', 'extrude', 'revolve'].includes(p.type) ? extSquare(p) : p.s); setLen('pw', s[0]); setLen('pd', s[1]); setLen('ph', s[2]); }
    else if (AXIAL.includes(p.type)) { setLen('pdia', p.d); setLen('phh', p.type === 'torus' ? p.t : p.h); setVal('pax', p.axis); $('phhL').textContent = { torus: 'Ring', capsule: 'Length' }[p.type] || 'Height'; }
    $('pax').parentElement.hidden = !!p.rot; // a turned part's direction comes from its rot, not the axis setting
    // the mechanical kit: a gear's teeth, a screw hole's or nut trap's settings, a box's rounded edges, a hole's fit
    const mech = !multi && ['gear', 'screw', 'nut', 'joint', 'thread'].includes(p.type), plainHole = !multi && p.kind === 'hole' && (p.type === 'cyl' || p.type === 'prism');
    { const tp = selIds().map(partById).filter(Boolean), ok = tp.length && tp.every(q => !['joint', 'jointcut'].includes(q.type)); $('pTrimF').hidden = !ok;
      if (ok) for (let k = 0; k < 6; k++) { const v = Math.round(((p.trim || [])[k] || 0) * 100); if (document.activeElement !== $('tr' + k)) $('tr' + k).value = v; $('trV' + k).textContent = v + '%'; } }
    const rp = selIds().map(partById); $('rndPF').hidden = !(rp.length && rp.every(q => roundable(q) && q.type !== 'box')); setLen('rndPR', st.rnd.r);
    $('pMechF').hidden = !(mech || (!multi && p.type === 'box') || plainHole);
    if (!$('pMechF').hidden) {
      $('pGearF').hidden = $('pBoreF').hidden = p.type !== 'gear'; $('pJointF').hidden = p.type !== 'joint'; $('pjHL').hidden = p.jt !== 'hinge';
      if (p.type === 'joint') { setLen('pjD', p.d); setLen('pjH', p.h || 0); setLen('pjG', p.g ?? 0.35); } $('pScrewF').hidden = p.type !== 'screw' && p.type !== 'nut'; $('psHeadL').hidden = p.type !== 'screw'; $('psStyleL').hidden = p.type !== 'nut';
      $('pNutF').hidden = p.type !== 'nut' || p.style === 'pocket'; $('psSlL').hidden = p.style !== 'slot'; $('pRoundF').hidden = p.type !== 'box' && !plainHole;
      $('prr').parentElement.hidden = p.type !== 'box'; $('pFitL').hidden = !plainHole; if (plainHole) $('pFit').checked = !!p.fit;
      if (p.type === 'box') setLen('prr', p.rr || 0);
      $('pGear2F').hidden = p.type !== 'gear'; $('pThF').hidden = p.type !== 'thread';
      if (p.type === 'gear') { $('pgN2L').hidden = p.gk !== 'bevel'; $('pgBwL').hidden = p.gk !== 'gt2'; $('pgMate').parentElement.hidden = !!p.gk && p.gk !== 'bevel'; $('pgMate').textContent = p.gk === 'bevel' ? 'Add its mate' : 'Add a rack'; $('pGear2F').hidden = p.gk === 'rack';
        $('pgM').parentElement.hidden = p.gk === 'gt2'; $('pBoreF').hidden = p.gk === 'rack'; $('pgPh').parentElement.hidden = p.gk === 'rack'; setVal('pgN2', p.n2 || p.n); setLen('pgBw', p.bw || 6); }
      if (p.type === 'thread') { setVal('ptM', METRIC[p.d] === p.pt ? String(p.d) : 'custom'); setLen('ptP', p.pt); }
      if (p.type === 'gear' && p.gk === 'rack') { setVal('pgN', p.n); setVal('pgM', p.mo); }
      else if (p.type === 'gear') { setVal('pgN', p.n); setVal('pgM', +gearModule(p.n, p.d).toFixed(4)); setVal('pgPh', p.ph || 0); setVal('pgBk', p.bore ? p.bore.k : 'none'); setLen('pgBd', p.bore ? p.bore.d : 5); $('pgBd').disabled = !p.bore; }
      if (p.type === 'screw' || p.type === 'nut') { setVal('psM', String(p.m)); setVal('psHead', p.head || 'clear'); setVal('psStyle', p.style || 'pocket'); setLen('psH', p.h); setLen('psAt', p.at || 0); setLen('psSl', p.sl || 10); }
      $('pMechNote').textContent = p.type === 'gear' && p.gk === 'rack' ? `${fmtLenU(p.d)} long, module ${p.mo}: meshes with spur gears of that module.` : p.type === 'gear' && p.gk === 'gt2' ? `GT2 pulley for a ${fmtLenU(p.bw || 6)} belt: pitch Ø ${fmtLenU(p.n * 2 / Math.PI)}.${p.bore ? ` The bore takes the printer fit (${fmtLenU(prefs.fit)}).` : ''}`
        : p.type === 'thread' ? `${p.kind === 'hole' ? `Threaded hole, grown by the printer fit (${fmtLenU(prefs.fit)}).` : 'Threaded rod.'} ISO metric, right-handed.` : p.type === 'gear' ? `${p.gk === 'bevel' ? `Bevel gear meeting a ${p.n2 || p.n}-tooth mate at 90°. ` : ''}Module ${+gearModule(p.n, p.d).toFixed(4)}: pitch Ø ${fmtLenU(gearModule(p.n, p.d) * p.n)}.${p.bore ? ` The bore takes the printer fit (${fmtLenU(prefs.fit)}).` : ''}` : p.type === 'screw' ? (p.head === 'tap' ? 'Self-tapping: no fit.' : `Takes the printer fit (${fmtLenU(prefs.fit)} all round).`) : p.type === 'nut' ? `Takes the printer fit (${fmtLenU(prefs.fit)} all round).` : '';
    }
    if (mech && p.type !== 'gear' && p.type !== 'thread') $('pCylF').hidden = true;
    if (!multi && p.type === 'gear' && (p.gk === 'gt2' || p.gk === 'rack')) $('pdia').parentElement.hidden = true; // follows from the teeth
    else if (!multi && AXIAL.includes(p.type)) $('pdia').parentElement.hidden = false;
    if (!multi && p.type === 'joint') $('pMechNote').textContent = jointProblems().includes(p.id) ? 'Something bridges this joint\'s gap: it would print fused.' : 'Prints in place: its sides move apart once printed.'; // screw holes and nut traps are set by their own fields
    $('pcol').hidden = !multi && p.kind === 'hole';
    $('pocketRow').hidden = !ids.some(id => (partById(id) || {}).kind === 'solid'); setLen('pfit', prefs.fit);
    const cv = ops.carvesOf(ids); $('carveRow').hidden = !cv.length; if (cv.length) { $('pOnly').checked = cv.every(h => h.only); $('pFill').textContent = `Fill ${cv.length === 1 ? 'the carve' : cv.length + ' carves'} with colour`; }
    $('alignF').hidden = ids.length < 2; $('distBtns').hidden = ids.length < 3;
    const chs = ids.map(partById).filter(q => q && q.kind === 'solid'); $('pChamF').hidden = !chs.length; if (chs.length) setLen('pChamf', chs[0].chamf || 0);
    $('pInsideF').hidden = !chs.length || multi;
    if (!multi && p.kind === 'solid') { const mode = p.lamp > 0 ? 'lamp' : p.shell > 0 ? 'shell' : 'none'; setVal('pIn', mode); setLen('pInW', p.lamp || p.shell || 2); setLen('pDrain', p.drain || 0); $('pDrainL').hidden = mode !== 'shell'; $('pInW').disabled = mode === 'none'; }
    $('pSplitF').hidden = multi || p.kind !== 'solid' || !st.section.on; setVal('pPegN', String(st.pegs.n)); setLen('pPegD', st.pegs.d);
    $('pBake').hidden = multi || p.kind !== 'solid' || p.type === 'mesh' && !(kids(p.id).length);
    $('pcol').innerHTML = doc.palette.map((c, i) => `<button class="sw${i === p.color ? ' on' : ''}" data-i="${i}" aria-label="Slot ${i + 1}" style="background:${hexOk(c) ? c : '#999'}"></button>`).join('');
    $('pcol').querySelectorAll('.sw').forEach(b => b.onclick = () => ops.setColors(selIds(), +b.dataset.i));
  }
  syncHud(); syncView();
}
export function syncWarn() {
  const bw = bedWorld(), e = 1e-6;
  const out = doc.parts.filter(p => p.kind === 'solid' && (() => { const b = bbox(p); return b.min[0] < -bw.w / 2 - e || b.max[0] > bw.w / 2 + e || b.min[2] < -bw.d / 2 - e || b.max[2] > bw.d / 2 + e || b.max[1] > bw.h + e || b.min[1] < -0.01; })());
  const solids = doc.parts.filter(p => p.kind === 'solid').length, holes = doc.parts.length - solids;
  const msg = [`${solids} part${solids === 1 ? '' : 's'}, ${holes} hole${holes === 1 ? '' : 's'}.`];
  const bad = [];
  if (out.length) bad.push(`${out.length} part${out.length === 1 ? ' is' : 's are'} off the bed or below it`);
  const jp = jointProblems(); if (jp.length) bad.push(`${jp.length} joint${jp.length === 1 ? '' : 's'} would print fused: a part touches both sides`);
  if (st.overhang) msg.push(overhangCount ? `${overhangCount} red triangle${overhangCount === 1 ? '' : 's'} need support.` : 'No overhangs past 45°.');
  if (st.thin) {
    const w = fmtLenU(2 * prefs.line), n = thinParts.length, min = n ? Math.min(...thinParts.map(t => t.min)) : 0;
    msg.push(n ? `${n} part${n === 1 ? ' has' : 's have'} walls under ${w} (thinnest ${fmtLenU(min)}${min < prefs.line ? ', too thin to print at all' : ''}), in amber.` : `No walls under ${w}.`);
    if (thinSkipped) msg.push(`${thinSkipped} part${thinSkipped === 1 ? '' : 's'} with fur loops or bridges not checked.`);
  }
  $('warn').innerHTML = ''; $('warn').append(msg.join(' '));
  if (bad.length) { const s = document.createElement('span'); s.className = 'bad'; s.textContent = ' ' + bad.join('; ') + '.'; $('warn').append(s); }
  $('hWarn').hidden = !bad.length; $('hWarn').textContent = bad.join('; ');
  const nh = doc.parts.filter(p => p.hidden).length;
  $('showHidden').hidden = !nh; $('showHidden').textContent = `Show ${nh} hidden part${nh === 1 ? '' : 's'}`;
}

/* paint tools: fill mode, brush and spray settings, and the texture creator (pattern preview and saved patterns) */
const slotOpts = () => doc.palette.map((c, i) => `<option value="${i}" style="background:${c}">Slot ${i + 1}</option>`).join('');
function drawPattern(cv, pat) {
  if (pat.type === 'image') return drawImagePattern(cv, pat);
  const g = cv.getContext('2d'), W = cv.width, H = cv.height, img = g.createImageData(W, H), mmPerPx = pat.size * 5 / W;
  const cols = pat.slots.map(s => [1, 3, 5].map(i => parseInt((hexOk(doc.palette[s]) ? doc.palette[s] : '#999999').slice(i, i + 2), 16)));
  const a = (pat.angle || 0) * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const X = (x - W / 2) * mmPerPx, Y = (H / 2 - y) * mmPerPx, c = cols[patternIndex(pat, ca * X + sa * Y, -sa * X + ca * Y, 0)] || [128, 128, 128], o = (y * W + x) * 4;
    img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
}
// an image pattern's preview: the picture as it prints, each pixel in its slot colour (see-through: checks)
function drawImagePattern(cv, pat) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height; g.clearRect(0, 0, W, H); wantPic(pat.img);
  const gr = imageGrid(pat, { pics, palette: doc.palette }); if (!gr) { g.fillStyle = '#222'; g.fillRect(0, 0, W, H); return; }
  const s = Math.min(W / gr.gw, H / gr.gh), ox = (W - gr.gw * s) / 2, oy = (H - gr.gh * s) / 2;
  for (let y = 0; y < gr.gh; y++) for (let x = 0; x < gr.gw; x++) {
    const k = gr.idx[y * gr.gw + x]; g.fillStyle = k < 0 ? ((x + y) & 1 ? '#3a3f47' : '#2a2e35') : doc.palette[pat.slots[k]] || '#999';
    g.fillRect(ox + x * s, oy + y * s, Math.ceil(s), Math.ceil(s));
  }
}
let patKey = '', savedKey = '';
function syncPaintPanel() {
  $('fillOnly').classList.toggle('on', !st.paint.over); $('fillOver').classList.toggle('on', st.paint.over);
  setLen('brD', st.paint.r * 2); setVal('spDen', Math.round(st.paint.density * 100)); setLen('spDot', st.paint.dot);
  const P = st.pattern; setVal('ptType', P.type); setLen('ptSize', P.size); $('ptPxRow').hidden = !PIXELED.includes(P.type); setLen('ptPx', pixelOf(P)); setVal('ptAng', P.angle); setVal('ptN', String(P.slots.length));
  $('ptPicF').hidden = P.type !== 'image'; $('ptDither').checked = !!P.dither;
  if (P.type === 'image') { const keys = [...images.keys()], ik = keys.join() + P.img; if ($('ptPics').dataset.k !== ik) { $('ptPics').dataset.k = ik; $('ptPics').innerHTML = keys.map(k => `<button class="${k === P.img ? 'on' : ''}" data-k="${k}" title="${esc(images.get(k).name)}" aria-label="${esc(images.get(k).name)}" style="background-image:url(${images.get(k).url})"></button>`).join('') || '<p class="hint">No pictures yet: add one.</p>'; } }
  const key = JSON.stringify([P, doc.palette, P.img ? pics.has(P.img) : 0]);
  if (key !== patKey) {
    patKey = key;
    $('ptCols').innerHTML = P.slots.map((s, i) => `<select class="inp" id="ptC${i}" aria-label="Pattern colour ${i + 1}" style="background:${doc.palette[s]};color:#fff;text-shadow:0 0 3px #000">${slotOpts()}</select>`).join('');
    P.slots.forEach((s, i) => { $('ptC' + i).value = String(s); $('ptC' + i).onchange = e => { st.pattern = { ...st.pattern, slots: st.pattern.slots.map((x, j) => j === i ? +e.target.value : x) }; syncPanel(); }; });
    drawPattern($('ptPrev'), P);
  }
  const sk = JSON.stringify([doc.patterns, doc.palette]);
  if (sk !== savedKey) {
    savedKey = sk; const cv = document.createElement('canvas'); cv.width = 64; cv.height = 30;
    $('ptSaved').innerHTML = (doc.patterns || []).map((q, i) => { drawPattern(cv, q); return `<button class="ptsav" data-i="${i}" title="${q.type}, ${fmtLenU(q.size)}" style="background-image:url(${cv.toDataURL()})"><b data-del="${i}" title="Delete">×</b></button>`; }).join('');
    $('ptSaved').querySelectorAll('.ptsav').forEach(b => b.onclick = e => {
      if (e.target.dataset.del !== undefined) return ops.deletePattern(+e.target.dataset.del);
      st.pattern = JSON.parse(JSON.stringify(doc.patterns[+b.dataset.i])); syncPanel();
    });
  }
}

/* floating coordinate box beside the move gizmo: ref = the world point it shows (the selection's minimum corner,
   or the selected components' centre), what = its label. Selected parts also show their size (the Scale tool's box:
   a single turned part along its own sides) and a single part its rotation, both editable. */
export function showCoordBox(ref, scr, what) {
  const box = $('coord'); if (!ref) { box.hidden = true; return; }
  $('coordWhat').textContent = what; $('coordWhat').title = what;
  const ids = st.comps.length ? [] : selIds(), F = ids.length ? boxFrame(ids) : null, one = ids.length === 1 ? partById(ids[0]) : null;
  $('coordSize').hidden = !F; if (F) [0, 2, 1].forEach((k, i) => setLen('cs' + 'xyz'[i], 2 * F.e[k]));
  $('coordTurn').hidden = !ids.length; if (ids.length) rotToPrinter(!one || one.type === 'poly' ? null : one.rot).forEach((v, i) => setVal('cr' + 'xyz'[i], v));
  box.hidden = false;
  // below and right of the gizmo centre, where no arrow points, and clear of the side panel
  const pr = $('panel').getBoundingClientRect(), right = !$('panel').hidden && pr.width ? pr.left : window.innerWidth;
  box.style.left = Math.max(8, Math.min(scr[0] + 30, right - box.offsetWidth - 8)) + 'px';
  box.style.top = Math.max(8, Math.min(scr[1] + 56, window.innerHeight - box.offsetHeight - 160)) + 'px';
  const P = toPrinter(ref); setLen('cx', P[0]); setLen('cy', P[1]); setLen('cz', P[2]);
}

/* File menu (top left): new, open, import, sample, save, save selection, export, export selection.
   Each item closes the menu; Esc or a click elsewhere closes it too. */
// the parts a "selection" command works on: the selected parts, or the parts of the selected faces, edges and corners
export const selParts = () => st.selSet.size ? selIds() : [...new Set(st.comps.map(c => c.pid))];
function openMenu(open) {
  const m = $('fileMenu'), b = $('fileBtn'); m.hidden = !open; b.setAttribute('aria-expanded', String(open));
  if (!open) return;
  const r = $('hud').getBoundingClientRect(), none = !selParts().length; m.style.top = r.bottom + 6 + 'px';
  $('saveSel').disabled = none; $('expSel').disabled = none; // nothing selected: nothing to save or export on its own
  m.querySelector('.mi').focus();
}
/* the About panel. ABOUT_LINKS: Joshua's other work, shown under "More from Joshua" (add a { name, url, note } line for
   each); CREDITS: the libraries and fonts inside the app, with their licences */
export const APP_VERSION = '0.5';
export const ABOUT_LINKS = [
  { name: 'Lloyd3D on GitHub', url: 'https://github.com/Joshspaceboy/Lloyd3D', note: 'the source, the Windows app and where to report bugs' }
];
const CREDITS = [['three.js', 'MIT', 'https://threejs.org'], ['Manifold', 'Apache 2.0', 'https://github.com/elalish/manifold'], ['three-mesh-bvh', 'MIT', 'https://github.com/gkjohnson/three-mesh-bvh'],
  ['three-bvh-csg', 'MIT', 'https://github.com/gkjohnson/three-bvh-csg'], ['opentype.js', 'MIT', 'https://opentype.js.org'], ['Google Fonts', 'SIL Open Font License 1.1', 'https://fonts.google.com']];
const linkTo = (url, text) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>`;
/* Options: graphics card and smoothing (the renderer reads them at the next start), resolution, texture threads and
   Light preview (at once), and, in the Windows app, the memory big models may use (desktop/main.js, at the next start) */
const desk = () => window.lloydDesktop || null;
/* Weight and cost (File menu): the joins and cuts are worked out once each time it opens or Whole model / Selection
   changes (waiting for textures still building); the filament settings only redo the sums */
let wtOf = 'all', wtVols = null;
const money = v => (v < 10 ? v.toFixed(2) : v.toFixed(1));
function wtShow() {
  const out = $('wtOut');
  if (wtVols === 'busy') { out.textContent = 'Working it out…'; return; }
  if (!wtVols) { out.textContent = wtOf === 'sel' ? 'Select the parts to weigh.' : 'Nothing to print yet.'; return; }
  const r = printCost(wtVols), g = v => v < 100 ? v.toFixed(1) + ' g' : Math.round(v) + ' g', m = v => v < 10 ? v.toFixed(2) + ' m' : v.toFixed(1) + ' m';
  const sw = s => `<span class="sw" style="background:${hexOk(doc.palette[s]) ? doc.palette[s] : '#999'}"></span>`, many = r.rows.length > 1;
  out.innerHTML = `<table><tr><th>${many ? 'Colour' : ''}</th><th>Weight</th><th>Filament</th><th>Cost</th><th title="Every bit filled">Solid</th></tr>`
    + (many ? r.rows.map(x => `<tr><td>${sw(x.slot)}Slot ${x.slot + 1}</td><td>${g(x.grams)}</td><td>${m(x.metres)}</td><td>${money(x.cost)}</td><td>${g(x.solid)}</td></tr>`).join('') : '')
    + `<tr class="tot"><td>${many ? 'Total' : sw(r.rows[0].slot) + 'Total'}</td><td id="wtG">${g(r.total.grams)}</td><td id="wtM">${m(r.total.metres)}</td><td id="wtC">${money(r.total.cost)}</td><td id="wtS">${g(r.total.solid)}</td></tr></table>`
    + `<p class="hint" style="margin:6px 0 0">Volume ${(r.total.vol / 1000).toFixed(1)} cm³ · surface ${(r.total.area / 100).toFixed(0)} cm²</p>`;
}
async function wtWork() {
  const ids = wtOf === 'sel' ? selIds() : null;
  if (ids && !ids.length) { wtVols = null; wtShow(); return; }
  wtVols = 'busy'; wtShow(); await frame(); await frame();
  const t0 = Date.now(); while (texBusy() && Date.now() - t0 < 600000) await new Promise(r => setTimeout(r, 250));
  try { wtVols = printVolumes(ids); } catch (e) { console.error(e); wtVols = null; }
  wtShow();
}
function showWeight() {
  const f = prefs.fil, mats = Object.keys(FILAMENTS);
  $('wtMat').innerHTML = mats.map(k => `<option>${k}</option>`).join('') + (mats.includes(f.mat) ? '' : `<option>${f.mat}</option>`);
  $('wtMat').value = f.mat; $('wtDens').value = f.dens; $('wtDia').value = String(f.dia); $('wtKg').value = f.kg; $('wtInfill').value = f.infill; $('wtWalls').value = f.walls;
  document.querySelector('#wtOf button[data-v=all]').textContent = doc.plates > 1 ? `Plate ${st.plate + 1}` : 'Whole model';
  wtOf = selIds().length ? 'sel' : 'all'; document.querySelectorAll('#wtOf button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === wtOf)));
  if (!$('weight').open) $('weight').showModal(); wtWork();
}
function bindWeight() {
  const f = () => prefs.fil, num = (id, lo, hi, set) => { $(id).onchange = $(id).oninput = () => { const v = +$(id).value; if ($(id).value !== '' && v >= lo && v <= hi) { set(v); emit('prefs'); wtShow(); } }; };
  $('wtMat').onchange = () => { f().mat = $('wtMat').value; if (FILAMENTS[f().mat]) { f().dens = FILAMENTS[f().mat]; $('wtDens').value = f().dens; } emit('prefs'); wtShow(); };
  num('wtDens', 0.5, 3, v => { f().dens = v; }); num('wtKg', 0, 10000, v => { f().kg = v; }); num('wtInfill', 0, 100, v => { f().infill = v; });
  num('wtWalls', 1, 10, v => { f().walls = Math.round(v); });
  $('wtDia').onchange = () => { f().dia = +$('wtDia').value; emit('prefs'); wtShow(); };
  document.querySelectorAll('#wtOf button').forEach(b => b.onclick = () => { wtOf = b.dataset.v; document.querySelectorAll('#wtOf button').forEach(c => c.setAttribute('aria-pressed', String(c === b))); wtWork(); });
  $('wtBtn').onclick = () => { openMenu(false); showWeight(); };
  $('wtClose').onclick = () => $('weight').close();
}
/* Appearance (File menu): Nestwork or Classic, what is round the plates, the plates' colour, the highlight colour.
   applyLook puts the style on the page (data-theme, --acc, the owl and the tab's icon); the scene and plates follow
   from prefs in view.js */
export function applyLook() {
  const r = document.documentElement; r.dataset.theme = prefs.theme;
  if (prefs.accent) r.style.setProperty('--acc', prefs.accent); else r.style.removeProperty('--acc');
  for (const id of ['startOwl', 'aboutOwl', 'apOwl']) if ($(id) && !$(id).firstChild) $(id).innerHTML = OWL_SVG.replace(/owlBody/g, 'owlBody' + id);
  $('favicon').href = OWL_ICON;
}
function syncLook() {
  const press = (box, v) => document.querySelectorAll(`#${box} [data-v]`).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
  press('apTheme', prefs.theme); press('apScene', prefs.scene); press('apPlates', prefs.plateColor); press('apAccents', prefs.accent || '');
  const own = $('apAccents').firstElementChild; if (own) own.style.background = prefs.theme === 'classic' ? '#ff7a1a' : '#f2a33a';
  $('apBgRow').hidden = prefs.scene !== 'colour'; $('apBg').value = prefs.bg || '#2a2017'; $('apPlate').value = prefs.plateColor; $('apShowPlate').checked = prefs.showPlate;
}
function showLook() { openMenu(false); syncLook(); if (!$('appearance').open) $('appearance').showModal(); }
function bindLook() {
  const sw = ([c, n], v = c) => `<button class="sw" data-v="${v}" title="${n}" aria-label="${n}" style="background:${c}"></button>`;
  $('apPlates').innerHTML = PLATE_COLOURS.map(p => sw(p)).join('');
  $('apAccents').innerHTML = sw([prefs.theme === 'classic' ? '#ff7a1a' : '#f2a33a', "The style's own"], '') + ACCENTS.map(p => sw(p)).join('');
  const changed = () => { applyLook(); syncLook(); emit('prefs'); emit('redraw'); };
  document.querySelectorAll('#apTheme [data-v]').forEach(b => b.onclick = () => { prefs.theme = b.dataset.v; changed(); });
  document.querySelectorAll('#apScene [data-v]').forEach(b => b.onclick = () => { prefs.scene = b.dataset.v; if (b.dataset.v === 'colour' && !prefs.bg) prefs.bg = '#2a2017'; changed(); });
  $('apBg').oninput = e => { prefs.bg = e.target.value; changed(); };
  $('apPlates').onclick = e => { const b = e.target.closest('[data-v]'); if (b) { prefs.plateColor = b.dataset.v; changed(); } };
  $('apPlate').oninput = e => { prefs.plateColor = e.target.value; changed(); };
  $('apShowPlate').onchange = e => { prefs.showPlate = e.target.checked; changed(); };
  $('apAccents').onclick = e => { const b = e.target.closest('[data-v]'); if (b) { prefs.accent = b.dataset.v || null; changed(); } };
  $('apReset').onclick = () => { Object.assign(prefs, { theme: 'nest', scene: 'birdhouse', accent: null, plateColor: DEFAULT_PLATE_COLOR, showPlate: true }); changed(); };
  $('apClose').onclick = () => $('appearance').close();
  $('lookBtn').onclick = showLook;
  applyLook();
}
let deskInfo = null, needRestart = false;
async function showOptions() {
  const T = threadInfo(); deskInfo = desk() && desk().info ? await desk().info().catch(() => null) : null;
  $('opThreads').innerHTML = `<option value="0">Automatic (${T.auto})</option>` + Array.from({ length: Math.max(1, T.cores) }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('');
  const total = deskInfo ? deskInfo.totalMB : 0, sizes = [1, 2, 3, 4].filter(g => g * 1024 <= total * 0.75); // a window's share can't pass about 4 GB (the engine's limit)
  $('opMem').innerHTML = '<option value="0">Automatic</option>' + sizes.map(g => `<option value="${g * 1024}">${g} GB</option>`).join('');
  $('opMem').disabled = !deskInfo; setVal('opMem', String(deskInfo && deskInfo.settings && deskInfo.settings.memoryMB || 0));
  $('opMemNote').textContent = deskInfo ? `This computer has ${Math.round(total / 1024)} GB of memory and ${T.cores} processor threads. Each window and each texture thread can use up to about 4 GB; lower it if the computer runs short.` : `In a browser, the browser decides the memory; the Windows app can be given more. This computer has ${T.cores} processor threads.`;
  setVal('opGpu', prefs.gpu); setVal('opRes', String(prefs.res)); $('opAa').checked = prefs.aa; setVal('opThreads', String(prefs.threads)); $('opLight').checked = prefs.light;
  const g = gfxInfo(); $('opCard').textContent = `Drawing with: ${g.card || 'unknown'}.`;
  $('opRestart').hidden = !needRestart; $('options').showModal();
}
function bindOptions() {
  const later = () => { needRestart = true; $('opRestart').hidden = false; $('opRestart').textContent = desk() ? 'Restart now' : 'Reload now'; };
  $('opGpu').onchange = async () => { prefs.gpu = $('opGpu').value; emit('prefs'); if (desk() && desk().setSettings) await desk().setSettings({ ...(deskInfo && deskInfo.settings), gpu: prefs.gpu }); later(); };
  $('opAa').onchange = () => { prefs.aa = $('opAa').checked; emit('prefs'); later(); };
  $('opRes').onchange = () => { prefs.res = +$('opRes').value; emit('prefs'); applyRes(); };
  $('opThreads').onchange = () => { prefs.threads = +$('opThreads').value; emit('prefs'); setThreads(prefs.threads); };
  $('opLight').onchange = () => { prefs.light = $('opLight').checked; emit('prefs'); };
  $('opMem').onchange = async () => { if (!desk() || !desk().setSettings) return; await desk().setSettings({ ...(deskInfo && deskInfo.settings), gpu: prefs.gpu, memoryMB: +$('opMem').value }); later(); };
  $('opRestart').onclick = async () => { saveProjectSilently(); if (desk() && desk().restart) desk().restart(); else location.reload(); };
}
const saveProjectSilently = () => emit('changed'); // the autosave keeps the model across the restart
/* updates (Windows app): it downloads a new version in the background and says so; Restart now installs it (closing the
   app does too) */
export function bindUpdates() {
  const d = desk(); if (!d || !d.onUpdate) return;
  const show = m => {
    if (!m) return;
    if (m.state === 'downloading' && !m.percent) toast(`Downloading Lloyd3D ${m.version || ''} in the background…`);
    if (m.state === 'ready') { $('updT').textContent = `Lloyd3D ${m.version} is ready to install.`; $('updBar').hidden = false; }
  };
  d.onUpdate(show); if (d.updateState) d.updateState().then(show).catch(() => {});
  $('updGo').onclick = () => { emit('changed'); d.installUpdate(); };
}
function showAbout() {
  $('aboutVer').textContent = 'v' + APP_VERSION + (window.lloydDesktop ? ' for Windows' : '');
  if (desk() && desk().info) desk().info().then(i => { if (i && i.version) $('aboutVer').textContent = `v${i.version} for Windows`; }).catch(() => {});
  $('aboutLinks').innerHTML = ABOUT_LINKS.map(l => `<li>${linkTo(l.url, l.name)}${l.note ? ` <span class="hint">${esc(l.note)}</span>` : ''}</li>`).join('');
  $('aboutCredits').innerHTML = CREDITS.map(([n, lic, url]) => `<li>${linkTo(url, n)} <span class="hint">${esc(lic)}</span></li>`).join('');
  $('about').showModal();
}
/* the start menu (#start), shown first at boot: Resume project (when the last one has parts), New project (asking
   first whether to save the current one: Save writes it to a project file without opening anything), Open project,
   the sample and the keys. File > New project shows its question. */
const hasWork = () => doc.parts.length > 0;
export function showStart(ask = false) {
  const n = doc.parts.length;
  $('stResume').hidden = !hasWork(); $('stResumeInfo').textContent = n ? `${n} part${n === 1 ? '' : 's'}, as you left it` : '';
  $('startMain').hidden = ask; $('startAsk').hidden = !ask; $('start').hidden = false;
  if (ask && !hasWork()) return startNew(); // nothing to lose
  (ask ? $('stSaveNew') : hasWork() ? $('stResume') : $('stNew')).focus();
}
function leaveStart() { $('start').hidden = true; if (st.view === 'fly' && !st.cursorMode) emit('requestLock'); canvas.focus(); }
function startNew() { ops.clearAll(); leaveStart(); toast('New project'); }
function bindStart() {
  $('stResume').onclick = leaveStart;
  $('stNew').onclick = () => { if (!hasWork()) return startNew(); $('startMain').hidden = true; $('startAsk').hidden = false; $('stSaveNew').focus(); };
  $('stBack').onclick = () => { $('startAsk').hidden = true; $('startMain').hidden = false; $('stNew').focus(); };
  $('stSaveNew').onclick = async () => { if (await saveProject()) startNew(); }; // a cancelled save keeps the question up
  $('stJustNew').onclick = startNew;
  $('stOpen').onclick = () => $('openFile').click();
  $('stSample').onclick = () => { ops.loadSample(); leaveStart(); };
  $('stKeys').onclick = () => { $('intro').hidden = false; $('go').focus(); };
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('start').hidden && !$('startAsk').hidden) { e.stopPropagation(); $('stBack').click(); } }, true);
}
/* before an export reads the parts: textures finish building in the background first, at full detail (Light preview
   is set aside until the file is written), so nothing builds again on the page and the window doesn't freeze */
const frame = () => new Promise(r => requestAnimationFrame(() => r()));
let exporting = false;
async function whenReady(ids, write) {
  if (exporting) return toast('Already exporting…'); exporting = true;
  const textured = (ids ? ids.map(partById) : doc.parts).some(p => p && p.kind === 'solid' && p.tex && p.tex.length), light = st.texLight && textured;
  try {
    if (light) { st.texLight = false; emit('redraw'); }
    await frame(); await frame();
    if (texBusy()) {
      const t0 = Date.now();
      while (texBusy() && Date.now() - t0 < 600000) { toast(`Finishing ${texBusy() === 1 ? 'a texture' : texBusy() + ' textures'} for the export…`); await new Promise(r => setTimeout(r, 250)); }
      await frame(); await frame();
    }
    toast('Exporting…'); await frame(); await frame(); // let the message show before the work
    await write();
  } catch (e) { console.error(e); toast('The export failed: ' + (e && e.message || e)); }
  finally { exporting = false; if (light) { st.texLight = true; emit('redraw'); } }
}
function bindFileMenu() {
  $('fileBtn').onclick = e => { e.stopPropagation(); openMenu($('fileMenu').hidden); };
  const item = (id, fn) => { $(id).onclick = () => { openMenu(false); fn(); }; };
  item('clear', () => showStart(true)); // asks whether to save the current project first
  item('openProj', () => $('openFile').click());
  item('importProj', () => $('importFile').click());
  item('sample', () => ops.loadSample());
  item('lithoBtn', () => $('lithoFile').click());
  $('lithoFile').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { const r = await readPicture(f), name = f.name.replace(/\.[^.]+$/, ''); ops.addLitho(addImage(name, r.data, r.pw, r.ph), r.ph / r.pw, name); toast(`${f.name} is a lithophane: set its shape and thickness in the part panel`); }
    catch (err) { toast(`${f.name} couldn't be read as a picture`); } };
  item('saveProj', () => saveProject());
  item('saveSel', () => saveSelection(selParts()));
  item('exp', () => whenReady(null, () => exportFiles()));
  item('exp3mf', () => whenReady(null, () => export3mf()));
  item('expObj', () => whenReady(null, () => exportObj()));
  item('expSel', () => { const ids = selParts(); whenReady(ids, () => exportFiles(ids)); });
  $('openFile').onchange = e => { const f = e.target.files[0]; if (f) openFile(f); e.target.value = ''; };
  $('importFile').onchange = e => { const fs = [...e.target.files]; if (fs.length) importFiles(fs); e.target.value = ''; };
  document.addEventListener('pointerdown', e => { if (!$('fileMenu').hidden && !$('fileMenu').contains(e.target) && e.target !== $('fileBtn')) openMenu(false); }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('fileMenu').hidden) { e.stopPropagation(); openMenu(false); $('fileBtn').focus(); } }, true);
}
// File > Import: an STL, OBJ or 3MF comes in repaired as an imported mesh in the middle of the bed; the parts of
// another Lloyd3D project join this model where they were saved (one undo step either way)
export async function importFile(f) {
  if (MESH_EXT.test(f.name)) return importMeshFile(f);
  if (SVG_EXT.test(f.name)) return importSvgFile(f);
  const d = parseProject(await f.text());
  if (!d) return toast(`${f.name} isn't a Lloyd3D project`);
  ops.pasteParts(d.parts, null, true);
}
// several files at once (picked together, dropped, or a dropped folder): each STL, OBJ or 3MF comes in; an OBJ takes
// its colours from the MTL file it names (or the one MTL file that came along) and the texture pictures it uses;
// a lone project file opens or imports as usual
const PICTURE = /\.(png|jpe?g|bmp|gif|webp|tga)$/i;
/* an SVG drawing comes in as a solid (an imported mesh) 2 mm thick, each fill colour kept, strokes as their outlines:
   at its own size when the file gives one in mm, cm, in or pt, else 80 mm across; Scale or the size fields change it */
const SVG_EXT = /\.svg$/i, SVG_THICK = 2, SVG_FIT = 80;
export async function importSvgFile(f) {
  toast(`Reading ${f.name}…`); await new Promise(r => setTimeout(r, 30));
  let m, r, k = 1;
  try {
    r = readSvg(await f.text()); if (!r.items.length) return toast(`${f.name} has no filled shapes or lines to print` + (r.skipped.text ? ' (its text needs converting to paths first)' : ''));
    if (!r.real) k = SVG_FIT / Math.max(...r.size);
    const raw = svgSolid(r.items, SVG_THICK, k); if (!raw) return toast(`${f.name} has nothing big enough to print`);
    m = repairMesh(raw);
  } catch (e) { return toast(e && e.message ? e.message : `Couldn't read ${f.name}`); }
  const id = ops.importMesh(m, f.name), part = partById(id), sz = sizePrinter(m.size);
  const cols = m.cols && part && part.cmap ? ` ${m.cols.length} colours, printed in your nearest slots (${[...new Set(part.cmap)].map(s => s + 1).join(', ')}); Use the file's colours in the part panel puts them in slots as drawn.` : '';
  const skip = [r.skipped.text && `${r.skipped.text} text item${r.skipped.text === 1 ? '' : 's'} (convert text to paths to bring it in)`, r.skipped.image && `${r.skipped.image} picture${r.skipped.image === 1 ? '' : 's'}`].filter(Boolean);
  toast(`Imported ${f.name}: ${fmtLen(sz[0])} × ${fmtLen(sz[1])} ${unitLabel()}${r.real ? ' (its own size)' : ` (made ${SVG_FIT} mm across: it gives no real size)`}, ${fmtLenU(SVG_THICK)} thick; change it with Scale or the size fields.` + cols + (skip.length ? ' Skipped ' + skip.join(' and ') + '.' : ''));
}
export async function importFiles(files, open = false) {
  const all = [...files]; for (const f of all.filter(g => SVG_EXT.test(g.name))) await importSvgFile(f);
  const list = all.filter(g => !SVG_EXT.test(g.name)); if (!list.length) return;
  const mtls = list.filter(f => /\.mtl$/i.test(f.name)), meshFiles = list.filter(f => MESH_EXT.test(f.name)), pics = list.filter(f => PICTURE.test(f.name));
  if (!meshFiles.length) { const f = list.find(g => /\.json$/i.test(g.name)) || list.find(g => !/\.mtl$/i.test(g.name) && !PICTURE.test(g.name)); if (f) return open ? openFile(f) : importFile(f); if (pics.length && !mtls.length) { for (const p of pics) await addPicture(p); return; } return toast('MTL files and pictures only hold colours: pick them together with their OBJ file, or drop the whole export folder'); } // pictures on their own become reference images
  for (const f of meshFiles) await importMeshFile(f, mtls, pics);
}
// the files in a drop, going into dropped folders (a Mineways export keeps its textures in a folder beside the OBJ)
export async function droppedFiles(dt) {
  const entries = [...(dt.items || [])].map(it => it.webkitGetAsEntry && it.webkitGetAsEntry()).filter(Boolean);
  if (!entries.length) return [...(dt.files || [])];
  const out = [], walk = async e => {
    if (e.isFile) out.push(await new Promise((ok, no) => e.file(ok, no)));
    else if (e.isDirectory) { const r = e.createReader(); for (;;) { const batch = await new Promise((ok, no) => r.readEntries(ok, no)); if (!batch.length) break; for (const c of batch) await walk(c); } }
  };
  for (const e of entries) await walk(e);
  return out;
}
// a picture's pixels: { w, h, data (RGBA bytes) }
async function pixelsOf(f) {
  const bmp = await createImageBitmap(f), c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d');
  g.drawImage(bmp, 0, 0); const d = g.getImageData(0, 0, bmp.width, bmp.height); bmp.close(); return { w: d.width, h: d.height, data: d.data };
}
export async function importMeshFile(f, mtls = [], pics = []) {
  toast(`Reading ${f.name}…`); await new Promise(r => setTimeout(r, 30)); // let the note show before the work starts
  let m, mtl = null;
  try {
    const buf = await f.arrayBuffer(), images = new Map();
    if (/\.obj$/i.test(f.name) && mtls.length) { const want = /^\s*mtllib\s+(.+)$/m.exec(new TextDecoder().decode(buf.slice(0, 1 << 20))), file = mtls.find(g => want && g.name.toLowerCase() === want[1].trim().replace(/\\/g, '/').split('/').pop().toLowerCase()) || (mtls.length === 1 ? mtls[0] : null); if (file) mtl = await file.text(); }
    if (mtl) { // only the pictures its MTL file names
      const want = new Set([...mtl.matchAll(/^\s*map_Kd\s+(.+)$/gm)].map(x => x[1].trim().split(/\s+/).pop().replace(/\\/g, '/').split('/').pop().toLowerCase()));
      for (const p of pics) if (want.has(p.name.toLowerCase()) && !images.has(p.name.toLowerCase())) { try { images.set(p.name.toLowerCase(), await pixelsOf(p)); } catch (e) {} }
    }
    m = repairMesh(await readMeshFile(f.name, buf, mtl, images));
  } catch (e) { return toast(e && e.message ? e.message : `Couldn't read ${f.name}`); }
  if (!m.tris) return toast(`${f.name} has no triangles`);
  const id = ops.importMesh(m, f.name), part = partById(id);
  const fx = m.fixed, did = [fx.dropped && `dropped ${fx.dropped} broken triangle${fx.dropped === 1 ? '' : 's'}`, fx.flipped && `turned ${fx.flipped} face${fx.flipped === 1 ? '' : 's'} the right way`, fx.filled && `filled ${fx.filled} gap${fx.filled === 1 ? '' : 's'}`].filter(Boolean);
  const tiny = Math.max(...m.size) < 12 ? ' It is very small: if it was made in inches, use Was in inches in the part panel.' : '';
  const cols = m.cols && part && part.cmap ? ` ${m.cols.length} colour${m.cols.length === 1 ? '' : 's'}, printed in your nearest slot${m.cols.length === 1 ? '' : 's'} (${[...new Set(part.cmap)].map(s => s + 1).join(', ')}); Use the file's colours in the part panel prints them exactly.` : '';
  // what was missing for its colours: the MTL file it names, or texture pictures its MTL file names
  const need = m.mtllib ? ` No colours: they are in ${m.mtllib.replace(/\\/g, '/').split('/').pop()} (and its texture pictures). Import them together with the OBJ, or drop the whole export folder.`
    : m.missingTex.length ? ` ${m.missingTex.length} texture picture${m.missingTex.length === 1 ? '' : 's'} it uses didn't come along (${m.missingTex.slice(0, 3).join(', ')}${m.missingTex.length > 3 ? ' …' : ''}), so those blocks use their plain MTL colour: drop the whole export folder to get them.` : '';
  toast(`Imported ${f.name}: ${m.tris.toLocaleString()} triangles${did.length ? '; ' + did.join(', ') : ''}. ` + (m.open ? `${m.open} edges are still open, so holes may cut it oddly.` : 'Watertight.') + cols + need + tiny);
}
// a text part's (or the Shape tool's text) fields, and its font list (bundled fonts, imported ones, then import)
function syncTextFields(pre, v) {
  const sel = $(pre + 'Font'), choices = fontChoices(), sig = choices.map(c => c.id).join();
  if (sel.dataset.sig !== sig) { sel.innerHTML = choices.map(c => `<option value="${c.id}" title="${esc(c.note)}">${esc(c.name)}</option>`).join('') + '<option value="+import">Import a font…</option>'; sel.dataset.sig = sig; }
  setVal(pre + 'Txt', v.txt); setVal(pre + 'Font', v.font); setLen(pre + 'Fs', v.fs); setLen(pre + 'H', v.h); setVal(pre + 'Al', v.al || 'c');
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// open a dropped or chosen file: a Lloyd3D project replaces the model (undo brings the old one back); a dropped STL,
// OBJ or 3MF is imported into the model
export async function openFile(f) {
  if (MESH_EXT.test(f.name)) return importMeshFile(f);
  if (SVG_EXT.test(f.name)) return importSvgFile(f);
  const d = parseProject(await f.text());
  if (!d) return toast(`${f.name} isn't a Lloyd3D project`);
  ops.openDoc(d); toast('Opened ' + f.name); if (!$('start').hidden) leaveStart();
}

function num(id) { const v = parseFloat($(id).value); return isFinite(v) ? v : null; }
// a typed length, converted to mm
function numLen(id) { const v = num(id); return v === null ? null : fromUnit(v); }
// a length field that may not have been edited: if it still shows cur (rounded for display), keep cur exactly,
// so typing one field in inches doesn't round the others
function lenField(id, cur) { return $(id).value === fmtLen(cur) ? cur : numLen(id); }
const selMin = () => { const ids = selIds(); if (!ids.length) return [0, 0, 0]; const bb = ids.length > 1 ? groupBox(ids) : bbox(partById(ids[0])); return [bb.min[0], -bb.max[2], bb.min[1]]; };
export function bindPanel() {
  const boxIn = () => { const bs = sizePrinter(st.box), w = lenField('bw', bs[0]), d = lenField('bd', bs[1]), h = lenField('bh', bs[2]); if (w > 0 && d > 0 && h > 0) st.box = [w, h, d]; syncPanel(); };
  ['bw', 'bd', 'bh'].forEach(id => $(id).onchange = boxIn);
  const cylIn = () => { const d = lenField('cd', st.cyl.d), h = lenField('ch', st.cyl.h); if (d > 0 && h > 0) st.cyl = { d, h, axis: $('cax').value }; syncPanel(); };
  ['cd', 'ch', 'cax'].forEach(id => $(id).onchange = cylIn);
  const prismIn = () => { const d = lenField('xd', st.prism.d), h = lenField('xh', st.prism.h), s = Math.round(num('xs')); if (d > 0 && h > 0 && s >= 3 && s <= 64) st.prism = { d, h, sides: s, axis: $('xax').value }; syncPanel(); };
  ['xd', 'xh', 'xs', 'xax'].forEach(id => $(id).onchange = prismIn);
  // the newer shapes: sizes go straight into st.dims[shape]
  const dimsIn = () => {
    const g = st.dims[st.shape]; if (!g) return syncPanel();
    if (g.s) { const s = sizePrinter(g.s), w = lenField('gw', s[0]), d = lenField('gd', s[1]), h = lenField('gh', s[2]); if (w > 0 && d > 0 && h > 0) g.s = [w, h, d]; if (g.e) { const e = num('ge'); if (e > 0) g.e = Math.min(1, Math.max(0.1, e)); } }
    else {
      const d = lenField('ad', g.d), hk = st.shape === 'torus' ? 't' : 'h', h = lenField('ah', g[hk]);
      if (d > 0 && h > 0 && !(hk === 't' && 2 * h >= d)) { g.d = d; g[hk] = h; } g.axis = $('aax').value;
      if (st.shape === 'cone') { const d2 = lenField('ad2', g.d2); if (d2 >= 0) g.d2 = d2; }
      if (st.shape === 'tube') { const w = lenField('aw', g.wall); if (w > 0 && 2 * w < g.d) g.wall = w; }
    }
    syncPanel();
  };
  ['gw', 'gd', 'gh', 'ge', 'ad', 'ah', 'aax', 'ad2', 'aw'].forEach(id => $(id).onchange = dimsIn);
  // rounded box, gear, standoff
  $('bR').onchange = () => { const r = lenField('bR', st.boxR); if (r >= 0) st.boxR = Math.min(r, ...st.box.map(v => v / 2)); syncPanel(); };
  const gearIn = () => {
    const g = st.dims.gear, n = Math.round(num('geN')), m = num('geM'), h = lenField('geH', g.h), bd = lenField('geBd', g.bore.d);
    if (n >= 6 && n <= 300) g.n = n; if (m >= 0.3) g.m = m; if (h > 0) g.h = h; g.bore = { k: $('geBk').value, d: bd > 0 ? bd : g.bore.d }; g.axis = $('geAx').value; syncPanel();
  };
  ['geN', 'geM', 'geH', 'geBk', 'geBd', 'geAx'].forEach(id => $(id).onchange = gearIn);
  $('geK').onchange = () => { st.dims.gear.gk = $('geK').value; syncPanel(); };
  $('geN2').onchange = () => { const n = Math.round(num('geN2')); if (n >= 6 && n <= 300) st.dims.gear.n2 = n; syncPanel(); };
  $('geBw').onchange = () => { const v = lenField('geBw', st.dims.gear.bw); if (v >= 3) st.dims.gear.bw = v; syncPanel(); };
  const metricOpts = Object.keys(METRIC).map(Number).sort((a, b) => a - b).map(d => `<option value="${d}">M${d} × ${METRIC[d]}</option>`).join('') + '<option value="custom">Custom</option>';
  $('thM').innerHTML = metricOpts; $('ptM').innerHTML = metricOpts;
  $('thM').onchange = () => { const d = +$('thM').value; if (METRIC[d]) { st.dims.thread.d = d; st.dims.thread.pt = METRIC[d]; } syncPanel(); };
  $('joK').onchange = () => { const j = st.dims.joiner; j.jk = $('joK').value; j.s = JOINER_SIZES[j.jk].slice(); if (JOINER_T[j.jk]) j.t = JOINER_T[j.jk]; emit('ui'); syncPanel(); };
  $('joT').onchange = () => { const v = numLen('joT'); if (v >= 0.2) st.dims.joiner.t = v; emit('ui'); syncPanel(); };
  const thIn = () => { const t = st.dims.thread, d = lenField('thD', t.d), pt = lenField('thP', t.pt), h = lenField('thH', t.h); if (d >= 2) t.d = d; if (pt >= 0.3) t.pt = Math.min(pt, t.d / 2); if (h > 0) t.h = h; t.axis = $('thAx').value; syncPanel(); };
  ['thD', 'thP', 'thH', 'thAx'].forEach(id => $(id).onchange = thIn);
  $('ptM').onchange = () => { const p = partById(st.sel), d = +$('ptM').value; if (p && METRIC[d]) ops.setMech([p.id], { d, pt: METRIC[d] }); };
  $('ptP').onchange = () => { const p = partById(st.sel); if (p) ops.setMech([p.id], { pt: lenField('ptP', p.pt) }); };
  $('pgMate').onclick = () => { const p = partById(st.sel); if (p) ops.addMate(p.id, prefs.fit); };
  const screwOpts = Object.keys(SCREWS).map(Number).sort((a, b) => a - b).map(m => `<option value="${m}">M${m}</option>`).join('');
  ['soM', 'dM', 'psM'].forEach(id => { $(id).innerHTML = screwOpts; });
  const soIn = () => {
    const s = st.dims.standoff, d = lenField('soD', s.d), h = lenField('soH', s.h), m = +$('soM').value, head = $('soHead').value, changed = m !== s.m || head !== s.head;
    s.m = m; s.head = head; if (h > 0) s.h = h; s.axis = $('soAx').value;
    if (changed) { const S = screwOf(m); s.d = Math.round(((head === 'insert' ? S.ins : head === 'tap' ? S.tap : S.clear) + 4) * 2) / 2; } // a boss 2 mm thick round its hole
    else if (d > 0) s.d = d;
    syncPanel();
  };
  ['soM', 'soHead', 'soD', 'soH', 'soAx'].forEach(id => $(id).onchange = soIn);
  // drill: the kind of hole, and each kind's settings
  $('dPk').innerHTML = PUCKS.map((q, i) => `<option value="${i}">${q.name}: Ø${q.d} × ${q.h} mm</option>`).join('') + '<option value="custom">Custom</option>';
  $('dPk').onchange = () => { const q = PUCKS[+$('dPk').value]; if (q) { st.drill.puck = { ...st.drill.puck, d: q.d, h: q.h }; } syncPanel(); emit('ui'); };
  const puckIn = () => { const P = st.drill.puck, d = lenField('dPkD', P.d), h = lenField('dPkH', P.h), w = lenField('dPkW', P.wig); st.drill.puck = { d: d >= 5 ? d : P.d, h: h >= 1 ? h : P.h, wig: w >= 0 && w <= 5 ? w : P.wig }; syncPanel(); emit('ui'); };
  ['dPkD', 'dPkH', 'dPkW'].forEach(id => $(id).onchange = puckIn);
  $('dKind').onclick = e => { const b = e.target.closest('button[data-v]'); if (!b) return; st.drill.kind = b.dataset.v; syncPanel(); emit('ui'); };
  $('dStyle').onclick = e => { const b = e.target.closest('button[data-v]'); if (!b) return; st.drill.style = b.dataset.v; syncPanel(); emit('ui'); };
  $('dFit').onchange = () => { st.drill.fit = $('dFit').checked; syncPanel(); emit('ui'); };
  $('dM').onchange = () => { st.drill.m = +$('dM').value; if (st.drill.head === 'insert') st.drill.depth = Math.round((screwOf(st.drill.m).insL + 1) * 10) / 10; syncPanel(); emit('ui'); };
  $('dHead').onchange = () => { const h = $('dHead').value; if (h === 'insert' && st.drill.head !== 'insert') st.drill.depth = Math.round((screwOf(st.drill.m).insL + 1) * 10) / 10; st.drill.head = h; syncPanel(); emit('ui'); };
  $('dAt').onchange = () => { const v = lenField('dAt', st.drill.at); if (v >= 0) st.drill.at = v; syncPanel(); };
  $('dSl').onchange = () => { const v = lenField('dSl', st.drill.sl); if (v > 0) st.drill.sl = v; syncPanel(); };
  // printer fit and the test-fit card
  $('prFit').onchange = () => { const v = lenField('prFit', prefs.fit); if (v !== null && v >= 0 && v <= 2) { prefs.fit = v; emit('prefs'); } syncPanel(); };
  $('testFit').onclick = () => ops.addTestFit();
  // a selected part's mechanical settings
  const mechIn = () => {
    const p = partById(st.sel); if (!p) return;
    if (p.type === 'gear') ops.setMech([p.id], { n: Math.round(num('pgN')), module: num('pgM'), ph: num('pgPh'), bore: { k: $('pgBk').value, d: lenField('pgBd', p.bore ? p.bore.d : 5) }, n2: Math.round(num('pgN2')), bw: lenField('pgBw', p.bw || 6) });
    else if (p.type === 'screw' || p.type === 'nut') ops.setMech([p.id], { m: +$('psM').value, head: $('psHead').value, style: $('psStyle').value, h: lenField('psH', p.h), at: lenField('psAt', p.at || 0), sl: lenField('psSl', p.sl || 10) });
    else if (p.type === 'box') ops.setMech([p.id], { rr: lenField('prr', p.rr || 0) });
    else ops.setMech([p.id], { fit: $('pFit').checked });
  };
  $('pFill').onclick = () => ops.fillCarves(selIds(), st.active);
  $('pOnly').onchange = () => ops.setOnly(selIds(), $('pOnly').checked);
  ['pgN', 'pgM', 'pgPh', 'pgBk', 'pgBd', 'pgN2', 'pgBw', 'psM', 'psHead', 'psStyle', 'psH', 'psAt', 'psSl', 'prr', 'pFit'].forEach(id => $(id).onchange = mechIn);
  $('hw').onchange = () => { const w = lenField('hw', st.hollow.wall); if (w >= 0) st.hollow.wall = w; syncPanel(); };
  for (let k = 0; k < 6; k++) $('hop' + k).onchange = () => { st.hollow.open = [0, 1, 2, 3, 4, 5].filter(j => $('hop' + j).checked); syncPanel(); };
  $('pivBase').onclick = () => { st.pivot = 'base'; syncPanel(); };
  $('pivMid').onclick = () => { st.pivot = 'centre'; syncPanel(); };
  // text: the Shape tool's settings, and a selected text part's (each change lays the text out again)
  const textIn = (pre, cur, apply) => {
    const txt = $(pre + 'Txt').value, fs = lenField(pre + 'Fs', cur.fs), h = lenField(pre + 'H', cur.h), font = $(pre + 'Font').value, al = $(pre + 'Al').value;
    if (font === '+import') { $(pre + 'Font').value = cur.font; return $('fontFile').click(); }
    if (!(fs > 0) || !(h > 0)) return syncPanel(); apply({ txt, fs, h, font, al });
  };
  ['Txt', 'Fs', 'H', 'Font', 'Al'].forEach(k => {
    $('tx' + k).onchange = () => textIn('tx', st.dims.text, v => { if (!v.txt.trim()) { toast('Type some text first'); return syncPanel(); } Object.assign(st.dims.text, v); syncPanel(); });
    $('ptx' + k).onchange = () => { const p = partById(st.sel); if (p && p.type === 'text') textIn('ptx', p, v => ops.setText(p.id, v)); };
  });
  $('fontImp').onclick = () => $('fontFile').click();
  $('fontFile').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    const key = ops.importFont(new Uint8Array(await f.arrayBuffer()), f.name); if (!key) return toast(`${f.name} isn't a font I can read (TTF, OTF or WOFF)`);
    st.dims.text.font = key; const p = partById(st.sel); if (p && p.type === 'text') ops.setText(p.id, { font: key }); else syncPanel();
    toast(`Font added: ${fontChoices().find(c => c.id === key).name}. It is saved with this model.`);
  };
  $('fontLicBtn').onclick = () => {
    $('fontLicList').innerHTML = licences().map(l => `<li><b>${esc(l.name)}</b>: ${esc(l.copyright)}</li>`).join(''); $('fontLicText').textContent = OFL;
    $('fontLic').showModal();
  };
  $('fontLicClose').onclick = () => $('fontLic').close();
  // About: Joshua's links (ABOUT_LINKS) and what Lloyd3D is built with
  $('aboutBtn').onclick = () => { openMenu(false); showAbout(); };
  $('optsBtn').onclick = () => { openMenu(false); showOptions(); };
  $('opClose').onclick = () => $('options').close();
  bindOptions(); bindUpdates(); bindWeight(); bindLook();
  $('aboutClose').onclick = () => $('about').close();
  $('aboutFonts').onclick = () => { $('about').close(); $('fontLicBtn').onclick(); };
  $('addMode').onclick = () => { st.hole = false; syncPanel(); };
  $('carveMode').onclick = () => { st.hole = true; syncPanel(); };
  $('pfit').onchange = () => { const v = lenField('pfit', prefs.fit); if (v !== null && v >= 0 && v <= 2) { prefs.fit = v; emit('prefs'); } syncPanel(); };
  $('pPocket').onclick = () => ops.makePockets(selIds(), prefs.fit);
  $('snapCk').onchange = e => { st.snap = e.target.checked; invalidateGrid(); syncPanel(); };
  $('snapPartsCk').onchange = e => { st.snapParts = e.target.checked; syncPanel(); };
  $('gridSel').onchange = e => { if (e.target.value === 'auto') st.autoGrid = true; else { st.autoGrid = false; st.grid = +e.target.value; } invalidateGrid(); syncPanel(); };
  $('dp').innerHTML = DRILLS.map((d, i) => `<option value="${i}">${d.n}${d.d ? ' · Ø' + d.d : ''}</option>`).join('');
  $('dp').onchange = e => { const i = +e.target.value, D = DRILLS[i]; st.drill.i = i; if (D.d) { st.drill.d = D.d; st.drill.depth = D.depth || 0; } syncPanel(); };
  $('dd').onchange = () => { const v = lenField('dd', st.drill.d); if (v > 0) { st.drill.d = v; st.drill.i = DRILLS.length - 1; } syncPanel(); };
  $('ddep').onchange = () => { const v = lenField('ddep', st.drill.depth); if (v >= 0) st.drill.depth = v; syncPanel(); };
  // colour editor for the active slot: the mixer previews on the parts while dragging and saves on release (one undo step)
  const setHex = v => { v = v.trim(); if (!v.startsWith('#')) v = '#' + v; if (!hexOk(v)) { toast('Use a hex code like #ff7a1a'); syncPanel(); return; } if (v.toLowerCase() !== doc.palette[st.active]) ops.setPaletteColor(st.active, v); };
  $('hexIn').onchange = e => setHex(e.target.value);
  $('preIn').innerHTML = '<option value="">Preset…</option>' + PRESETS.map(([h, n]) => `<option value="${h}">${n}</option>`).join('');
  $('preIn').onchange = e => { if (e.target.value) setHex(e.target.value); e.target.value = ''; };
  mixer = makeMixer($('mixer'), {
    input: hex => { previewSlot(st.active, hex); $('hexIn').value = hex; document.querySelectorAll(`#pal .sw[data-i="${st.active}"], #palList .sw[data-i="${st.active}"]`).forEach(b => { b.style.background = hex; }); },
    change: hex => setHex(hex)
  });
  // paint tools
  $('fillOnly').onclick = () => { st.paint.over = false; syncPanel(); };
  $('fillOver').onclick = () => { st.paint.over = true; syncPanel(); };
  $('brD').onchange = () => { const v = lenField('brD', st.paint.r * 2); if (v > 0) st.paint.r = Math.max(0.2, v / 2); syncPanel(); };
  $('spDen').onchange = () => { const v = num('spDen'); if (v > 0 && v <= 100) st.paint.density = v / 100; syncPanel(); };
  $('spDot').onchange = () => { const v = lenField('spDot', st.paint.dot); if (v >= 0.2) st.paint.dot = v; syncPanel(); };
  $('ptType').innerHTML = PATTERNS.map(t => `<option value="${t}">${t[0].toUpperCase() + t.slice(1)}</option>`).join('');
  $('ptType').onchange = e => { // detail goes back to the new type's default; a picture starts 40 mm wide, with the newest picture
    const { px, ...rest } = st.pattern, t = e.target.value; st.pattern = { ...rest, type: t };
    if (t === 'image') { st.pattern.size = Math.max(st.pattern.size, 40); if (!images.has(st.pattern.img) && images.size) st.pattern.img = [...images.keys()].at(-1); }
    syncPanel();
  };
  $('ptPics').onclick = e => { const b = e.target.closest('button[data-k]'); if (b) { st.pattern = { ...st.pattern, img: b.dataset.k }; syncPanel(); emit('ui'); } };
  $('ptPicAdd').onclick = () => $('ptPicFile').click();
  $('ptPicFile').onchange = async () => {
    const f = $('ptPicFile').files[0]; $('ptPicFile').value = ''; if (!f) return;
    try { const r = await readPicture(f); st.pattern = { ...st.pattern, img: addImage(r.name, r.data, r.pw, r.ph) }; syncPanel(); emit('ui'); toast(`${f.name} ready: pick its colours, then click a face`); }
    catch (e) { toast(`${f.name} couldn't be read as a picture`); }
  };
  $('ptPicCols').onclick = () => {
    const pic = pics.get(st.pattern.img); if (!pic) { wantPic(st.pattern.img); return toast('The picture is still loading: try again in a moment'); }
    st.pattern = { ...st.pattern, slots: picColours(pic, doc.palette, st.pattern.slots.length) }; syncPanel(); emit('ui');
  };
  $('ptDither').onchange = e => { st.pattern = { ...st.pattern, dither: e.target.checked }; syncPanel(); };
  on('redraw', () => { if (st.pattern.type === 'image' && st.pattern.img && pics.has(st.pattern.img) && !patKey.endsWith('true]')) syncPanel(); }); // the picture finished decoding
  $('ptPx').onchange = () => { const v = lenField('ptPx', pixelOf(st.pattern)); if (v >= 0.2) st.pattern = { ...st.pattern, px: v }; syncPanel(); };
  $('ptSize').onchange = () => { const v = lenField('ptSize', st.pattern.size); if (v >= 0.5) st.pattern = { ...st.pattern, size: v }; syncPanel(); };
  $('ptAng').onchange = () => { const v = num('ptAng'); if (v !== null) st.pattern = { ...st.pattern, angle: v }; syncPanel(); };
  $('ptN').onchange = e => { const n = +e.target.value, s = st.pattern.slots.slice(0, n); while (s.length < n) s.push((s.at(-1) + 1) % doc.palette.length); st.pattern = { ...st.pattern, slots: s }; syncPanel(); };
  $('ptSave').onclick = () => { ops.savePattern(st.pattern); toast('Pattern saved with the model'); };
  $('pkSolid').onclick = () => { if (st.sel) ops.setKind(st.sel, 'solid'); };
  $('pkHole').onclick = () => { if (st.sel) ops.setKind(st.sel, 'hole'); };
  // move the selection so its minimum corner (printer coordinates) lands on x, y, z
  const moveSelTo = (x, y, z) => {
    const ids = selIds(); if (!ids.length || x === null || y === null || z === null) return syncPanel();
    if (ids.length === 1) return ops.movePartMin(ids[0], x, y, z);
    const bb = groupBox(ids); ops.moveParts(ids, [x - bb.min[0], z - bb.min[1], -(y + bb.max[2])]);
  };
  ['px', 'py', 'pz'].forEach(id => $(id).onchange = () => { const m = selMin(); moveSelTo(lenField('px', m[0]), lenField('py', m[1]), lenField('pz', m[2])); });
  // the coordinate box's size and rotation rows: the same as typing in the Scale tool or the part panel
  ['csx', 'csy', 'csz'].forEach((id, i) => $(id).onchange = () => {
    const ids = selIds(), F = ids.length ? boxFrame(ids) : null, k = [0, 2, 1][i]; if (!F) return;
    const v = lenField(id, 2 * F.e[k]); if (!(v > 0)) return syncPanel(); ops.scaleSelTo(ids, k, v, false);
  });
  ['crx', 'cry', 'crz'].forEach(id => $(id).onchange = () => {
    const ids = selIds(), p = partById(st.sel); if (!p && !ids.length) return; const a = ['crx', 'cry', 'crz'].map(i => num(i)); if (a.some(v => v === null)) return syncPanel();
    if (ids.length > 1) { ops.turnParts(ids, rotFromPrinter(a)); return syncPanel(); }
    ops.turnPart(p.id, rotFromPrinter(a));
  });
  ['cx', 'cy', 'cz'].forEach(id => $(id).onchange = () => {
    if (!st.comps.length) { const m = selMin(); return moveSelTo(lenField('cx', m[0]), lenField('cy', m[1]), lenField('cz', m[2])); }
    // components: move them so their centre lands on the typed point
    const c = compsCentre(st.comps); if (!c) return; const P = toPrinter(c), x = lenField('cx', P[0]), y = lenField('cy', P[1]), z = lenField('cz', P[2]);
    if (x === null || y === null || z === null) return syncPanel();
    const d = [x - c[0], z - c[1], -y - c[2]]; if (d.some(v => Math.abs(v) > 1e-9)) ops.moveComps(st.comps, d); else syncPanel();
  });
  const sizeIn = () => {
    const p = partById(st.sel); if (!p) return;
    const e = p.e ? Math.min(1, Math.max(0.1, num('pe') || p.e)) : 0;
    if (Array.isArray(p.s) || ['mesh', 'line', 'model'].includes(p.type)) { const s = sizePrinter(['mesh', 'line', 'model'].includes(p.type) ? extSquare(p) : p.s), w = lenField('pw', s[0]), d = lenField('pd', s[1]), h = lenField('ph', s[2]); if (!(w > 0 && d > 0 && h > 0)) return syncPanel(); ops.resizePart(p.id, { w, d, h, e }); }
    else {
      const dia = lenField('pdia', p.d), h = lenField('phh', p.type === 'torus' ? p.t : p.h), sides = p.type === 'prism' ? Math.round(num('psides')) : 0, d2 = p.type === 'cone' ? lenField('pd2', p.d2 || 0) : -1;
      if (!(dia > 0 && h > 0) || (p.type === 'prism' && !(sides >= 3 && sides <= 64)) || d2 === null) return syncPanel(); ops.resizePart(p.id, { dia, h, axis: $('pax').value, sides, d2 });
    }
  };
  ['pw', 'pd', 'ph', 'pdia', 'phh', 'pax', 'psides', 'pd2', 'pe'].forEach(id => $(id).onchange = sizeIn);
  $('pInch').onclick = () => { if (st.sel) ops.fixInches(st.sel); };
  $('pFileCols').onclick = () => { if (st.sel) { ops.useFileColours(st.sel); buildPalette(); syncPanel(); } };
  $('pUnstretch').onclick = () => { if (st.sel) ops.clearStretch(st.sel); };
  const hollowIn = () => { const p = partById(st.sel); if (!p) return; const w = lenField('phw', p.wall || 0); if (!(w >= 0)) return syncPanel(); ops.setHollow([p.id], w, [0, 1, 2, 3, 4, 5].filter(j => $('phop' + j).checked)); };
  ['phw', 'phop0', 'phop1', 'phop2', 'phop3', 'phop4', 'phop5'].forEach(id => $(id).onchange = hollowIn);
  // Line settings: the Line tool's (for the next line) and a selected line's
  for (const pre of ['ln', 'pln']) {
    $(pre + 'Curve').innerHTML = CURVES.map(c => `<option value="${c.id}" title="${c.tip}">${c.name}</option>`).join(''); $(pre + 'Prof').innerHTML = PROFILES.map(c => `<option value="${c.id}">${c.name}</option>`).join('');
    ['Curve', 'Prof', 'Th', 'Ft', 'Sag', 'Ends', 'Loop', 'Thr', 'ThrN', 'ThrCd', 'ThrTw'].forEach(k => $(pre + k).onchange = () => {
      const v = lineFields(pre);
      if (pre === 'ln') { for (const [k2, x] of Object.entries(v)) if (x !== null || k2 === 'thread') st.line[k2] = x; emit('ui'); }
      else { const ids = selIds().filter(id => (partById(id) || {}).type === 'line'); if (ids.length) ops.setLine(ids, v); }
    });
  }
  $('lnStick').onchange = () => { st.line.stick = $('lnStick').checked; emit('ui'); };
  $('plnStick').onchange = () => { if (!$('plnStick').checked) selIds().filter(id => (partById(id) || {}).type === 'line').forEach(id => ops.unstick(id)); };
  // Round / Bevel / Sharp: the picked edges and faces, or every edge of the selected parts
  for (const w of ['C', 'P']) {
    $('rnd' + w + 'R').onchange = () => { const v = numLen('rnd' + w + 'R'); if (v > 0) st.rnd.r = v; syncPanel(); };
    const go = (r, b) => ops.roundEdges(w === 'C' ? { comps: st.comps, dir: cam().getWorldDirection(new THREE.Vector3()).toArray() } : { ids: selIds() }, r, b);
    $('rnd' + w + 'Round').onclick = () => go(st.rnd.r, false); $('rnd' + w + 'Bevel').onclick = () => go(st.rnd.r, true); $('rnd' + w + 'Sharp').onclick = () => go(0);
  }
  // lattices
  $('plK').onchange = () => ops.setLattice(selIds(), { k: $('plK').value });
  $('plCell').onchange = () => { const v = numLen('plCell'); v >= 2 ? ops.setLattice(selIds(), { cell: v }) : syncPanel(); };
  $('plWall').onchange = () => { const v = numLen('plWall'); v >= 0.4 ? ops.setLattice(selIds(), { w: v }) : syncPanel(); };
  $('plSeed').onclick = () => ops.setLattice(selIds(), { seed: 1 + Math.floor(Math.random() * 1e6) });
  // trim sliders: the readout follows while dragging, the cut is made on letting go (one undo step)
  for (let k = 0; k < 6; k++) { $('tr' + k).oninput = e => { $('trV' + k).textContent = e.target.value + '%'; }; $('tr' + k).onchange = e => ops.setTrim(selIds(), { [k]: +e.target.value / 100 }); }
  // lithophane settings
  const lithoIn = v => ops.setLitho(selIds(), v);
  document.querySelectorAll('#plForm button').forEach(b => b.onclick = () => lithoIn({ form: b.dataset.v }));
  $('plW').onchange = () => { const v = numLen('plW'); v >= 5 ? lithoIn({ w: v }) : syncPanel(); };
  $('plDeg').onchange = () => { const v = num('plDeg'); v >= 10 && v <= 350 ? lithoIn({ deg: v }) : syncPanel(); };
  $('plT0').onchange = () => { const v = numLen('plT0'); v > 0 ? lithoIn({ t0: v }) : syncPanel(); };
  $('plT1').onchange = () => { const v = numLen('plT1'); v > 0 ? lithoIn({ t1: v }) : syncPanel(); };
  $('plF').onchange = () => { const v = numLen('plF'); v >= 0 ? lithoIn({ f: v }) : syncPanel(); };
  $('plPx').onchange = () => { const v = numLen('plPx'); v >= 0.1 && v <= 2 ? lithoIn({ px: v }) : syncPanel(); };
  $('plInv').onchange = () => lithoIn({ inv: $('plInv').checked });
  // build plates
  $('plAdd').onclick = () => ops.addPlate();
  $('plOnly').onchange = () => { st.platesOnly = $('plOnly').checked; platesKey = ''; emit('changed'); };
  $('pPlate').onchange = () => { const v = $('pPlate').value; ops.sendToPlate(selIds(), v === 'new' ? 'new' : +v); };
  $('ptAdd').onclick = () => { const c = st.comps[st.comps.length - 1]; if (!c) return; const n = ops.extrudeLinePoint(c, st.snap ? curGrid() : 1); if (n) { st.comps = [n]; emit('ui'); } };
  // Modeling settings: the tool's (for the next model) and a selected model's
  for (const pre of ['md', 'pmd']) {
    $(pre + 'Surf').innerHTML = SURFS.map(c => `<option value="${c.id}" title="${c.tip}">${c.name}</option>`).join(''); $(pre + 'Caps').innerHTML = CAPS.map(c => `<option value="${c.id}">${c.name}</option>`).join('');
    ['Surf', 'Th', 'Loop', 'Caps'].forEach(k => $(pre + k).onchange = () => {
      const th = numLen(pre + 'Th'), v = { surf: $(pre + 'Surf').value, caps: $(pre + 'Caps').value, loop: $(pre + 'Loop').checked, th: th > 0 ? th : null };
      if (pre === 'md') { for (const [k2, x] of Object.entries(v)) if (x !== null) st.modeling[k2] = x; emit('ui'); }
      else { const ids = selIds().filter(id => (partById(id) || {}).type === 'model'); if (ids.length) ops.setModel(ids, v); }
    });
  }
  // Sketch settings (for the next extrusion) and a selected extrusion's
  for (const pre of ['sk', 'pex']) {
    const outl = CURVES.filter(c => c.id !== 'catenary').map(c => `<option value="${c.id}" title="${c.tip}">${c.name}</option>`).join('');
    $(pre + 'Pc').innerHTML = outl; $(pre + 'Pcurve').innerHTML = outl;
    ['Pc', 'Pcurve', 'H', 'Tw', 'Sct'].forEach(k => $(pre + k).onchange = () => {
      const h = numLen(pre + 'H'), tw = num(pre + 'Tw'), sct = num(pre + 'Sct'), v = { pc: $(pre + 'Pc').value, pcurve: $(pre + 'Pcurve').value, tw: isFinite(tw) ? tw : null, sct: sct > 0 ? sct : null, h: h || null };
      if (pre === 'sk') { st.sketch.pc = v.pc; st.sketch.pcurve = v.pcurve; if (v.tw !== null) st.sketch.tw = v.tw; if (v.sct) st.sketch.sct = v.sct; if (h > 0) st.sketch.h = h; emit('ui'); }
      else { const ids = selIds().filter(id => (partById(id) || {}).type === 'extrude'); if (ids.length) ops.setExtrude(ids, v); }
    });
  }
  document.querySelectorAll('#skMode button').forEach(b => b.onclick = () => { st.sketch.mode = b.dataset.v; emit('ui'); });
  // build walls: a checkbox puts the wall up through the bed's centre and shows where it stands, to move it
  // reference images
  $('refAdd').onclick = () => $('refFile').click();
  $('refFile').onchange = async () => { const fs = [...$('refFile').files]; $('refFile').value = ''; for (const f of fs) await addPicture(f); };
  $('refList').onclick = e => { const b = e.target.closest('button'), card = e.target.closest('.refCard'); if (!b || !card) return; refAction(+card.dataset.id, b.dataset.act || null, b.dataset.v || null); };
  $('refList').onchange = e => { const el = e.target, card = el.closest('.refCard'); if (card && el.dataset.k) refField(+card.dataset.id, el); };
  $('refList').oninput = e => { const el = e.target, card = el.closest('.refCard'); if (card && el.dataset.k === 'op') refField(+card.dataset.id, el); };
  $('rsApply').onclick = applyRefScale;
  $('rsLen').onchange = applyRefScale;
  $('rsCancel').onclick = () => { if (st.refScale) toolById('refscale').cancel(); };
  on('refScaleReady', () => { if (document.pointerLockElement) document.exitPointerLock(); $('rsLen').disabled = false; $('rsLen').value = ''; setTimeout(() => $('rsLen').focus(), 0); });
  $('wallX').onchange = () => { st.walls.x = $('wallX').checked; emit('ui'); };
  $('wallY').onchange = () => { st.walls.y = $('wallY').checked; emit('ui'); };
  $('wallXAt').onchange = () => { const v = numLen('wallXAt'); if (v !== null && isFinite(v)) st.walls.xAt = v; emit('ui'); };
  $('wallYAt').onchange = () => { const v = numLen('wallYAt'); if (v !== null && isFinite(v)) st.walls.yAt = v; emit('ui'); };
  // texture painting
  $('pmColour').onclick = () => { st.texture.on = false; syncPanel(); emit('ui'); };
  $('pmTex').onclick = () => { st.texture.on = true; syncPanel(); emit('ui'); };
  $('texPre').onchange = () => { const q = TEX_PRESETS[+$('texPre').value]; $('texPre').value = ''; if (q && usePreset(q)) { syncPanel(); emit('ui'); toast(`${q.name}: click a part to put it on`); } };
  $('texPreSaved').onclick = e => {
    const d = e.target.closest('[data-del]'); if (d) { ops.deleteTexPreset(+d.dataset.del); return; }
    const b = e.target.closest('button[data-i]'), q = b && (doc.texPresets || [])[+b.dataset.i]; if (q && usePreset(q)) { syncPanel(); emit('ui'); }
  };
  $('texPreSave').onclick = () => { $('texPreNameF').hidden = false; $('texPreName').value = texName(st.texture.type); $('texPreName').focus(); $('texPreName').select(); };
  const savePreset = () => { const n = $('texPreName').value.trim() || texName(st.texture.type); $('texPreNameF').hidden = true; ops.saveTexPreset(presetOf(n.slice(0, 40))); toast(`Preset "${n}" saved with this model`); };
  $('texPreOk').onclick = savePreset;
  $('texPreName').onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') savePreset(); else if (e.key === 'Escape') $('texPreNameF').hidden = true; };
  $('texPics').onclick = e => { const b = e.target.closest('button[data-k]'); if (b) { texSettings('picture').img = b.dataset.k; syncPanel(); emit('ui'); } };
  $('texPicAdd').onclick = () => $('texPicFile').click();
  $('texPicFile').onchange = async () => {
    const f = $('texPicFile').files[0]; $('texPicFile').value = ''; if (!f) return;
    try { const r = await readPicture(f); texSettings('picture').img = addImage(r.name, r.data, r.pw, r.ph); syncPanel(); emit('ui'); toast(`${f.name} ready: click a part to put it on as relief`); }
    catch (e) { toast(`${f.name} couldn't be read as a picture`); }
  };
  $('texPick').onclick = e => { const b = e.target.closest('button[data-t]'); if (b) { st.texture.type = b.dataset.t; syncPanel(); emit('ui'); } };
  $('texSize').onchange = () => { const v = numLen('texSize'); if (v > 0) texSettings().size = Math.max(0.3, v); syncPanel(); emit('ui'); };
  $('texDepth').onchange = () => { const v = numLen('texDepth'); if (v > 0) texSettings().depth = Math.min(20, Math.max(0.05, v)); syncPanel(); emit('ui'); };
  $('texDir').onclick = e => { const b = e.target.closest('button[data-v]'); if (b) { texSettings().dir = b.dataset.v; syncPanel(); emit('ui'); } };
  $('texOpts').onchange = e => {
    const el = e.target, k = el.dataset.o, s = texSettings(), kind = ((TEX_OPTS[st.texture.type] || []).find(o => o[0] === k) || [])[2]; if (!kind) return;
    if (kind === 'check') s[k] = el.checked; else if (kind === 'sel') s[k] = el.value; else { const v = parseFloat(el.value); if (isFinite(v) && v >= 0) s[k] = kind === 'len' ? fromUnit(v) : kind === 'num' ? v : Math.min(1, v / 100); }
    syncPanel(); emit('ui');
  };
  $('texSoft').onchange = () => { const v = num('texSoft'); if (v !== null) st.texture.soft = Math.min(1, Math.max(0, v / 100)); syncPanel(); };
  $('texStr').onchange = () => { const v = num('texStr'); if (v !== null) st.texture.str = Math.min(1, Math.max(0.05, v / 100)); syncPanel(); };
  $('texErase').onchange = () => { st.texture.erase = $('texErase').checked; if (st.texture.erase) st.texture.comb = false; syncPanel(); emit('ui'); };
  $('texComb').onchange = () => { st.texture.comb = $('texComb').checked; if (st.texture.comb) st.texture.erase = false; syncPanel(); emit('ui'); };
  $('texColOn').onchange = () => { st.texture.cols = $('texColOn').checked ? evenCols(3) : null; syncPanel(); };
  $('texColN').onclick = e => { const b = e.target.closest('button[data-v]'); if (b && st.texture.cols) { st.texture.cols = evenCols(+b.dataset.v, st.texture.cols); syncPanel(); } };
  $('texColBar').onclick = e => { const b = e.target.closest('.band'); if (!b || !st.texture.cols) return; colBand = +b.dataset.i; st.texture.cols.s[colBand] = st.active; drawColBar(); };
  $('texColBar').onpointerdown = e => { // drag a stop between its neighbours
    const h = e.target.closest('.stop'); if (!h || !st.texture.cols) return; e.preventDefault(); h.setPointerCapture(e.pointerId);
    const i = +h.dataset.i, C = st.texture.cols, r = $('texColBar').getBoundingClientRect();
    const move = ev => { const lo = (i ? C.at[i - 1] : 0) + 0.03, hi = (i < C.at.length - 1 ? C.at[i + 1] : 1) - 0.03; C.at[i] = Math.round(Math.min(hi, Math.max(lo, (ev.clientX - r.left) / r.width)) * 100) / 100; drawColBar(); };
    const up = () => { h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up); };
    // the bar redraws while dragging, so follow the pointer on the bar itself
    const bar = $('texColBar'); bar.addEventListener('pointermove', move); const end = () => { bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', end); bar.removeEventListener('pointerleave', end); }; bar.addEventListener('pointerup', end); bar.addEventListener('pointerleave', end);
  };
  $('texFlow').onchange = () => { texSettings().flow = $('texFlow').value; emit('ui'); };
  $('texDetail').onchange = () => { const v = numLen('texDetail'); if (v > 0) st.texture.detail = Math.min(5, Math.max(MIN_DETAIL, v)); syncPanel(); };
  $('texShuffle').onclick = () => { st.texture.seed = (st.texture.seed + 1) % 10000; toast('Shuffled: the next texture you put down gets a new layout'); };
  $('texLight').onchange = () => { st.texLight = $('texLight').checked; emit('redraw'); syncPanel(); };
  [['texEdges', 'edges'], ['texHoles', 'holes'], ['texDown', 'down']].forEach(([id, k]) => $(id).onchange = () => { st.texture[k] = $(id).checked; });
  $('pTexOff').onclick = () => selIds().forEach(id => ops.clearTexture(id));
  $('pTexTurn').onclick = () => ops.turnTexture(selIds());
  $('texOnTurn').onclick = () => ops.turnTexture(texOn);
  $('texOnOff').onclick = () => texOn.forEach(id => ops.clearTexture(id));
  $('prLine').onchange = () => { const v = numLen('prLine'); if (v >= 0.1 && v <= 2) { prefs.line = v; emit('prefs'); } syncPanel(); };
  $('prLayer').onchange = () => { const v = numLen('prLayer'); if (v >= 0.04 && v <= 1) { prefs.layer = v; emit('prefs'); } syncPanel(); };
  // Mold and Chisel's pen
  document.querySelectorAll('#penType button').forEach(b => b.onclick = () => { st.pen.type = b.dataset.v; emit('ui'); });
  $('penSize').onchange = () => { const v = numLen('penSize'); if (v > 0) st.pen.size = Math.max(0.4, v); emit('ui'); };
  $('smSize').onchange = () => { const v = numLen('smSize'); if (v > 0) st.smooth.r = +Math.max(0.3, v / 2).toFixed(3); emit('ui'); };
  $('smStr').oninput = () => { st.smooth.str = +$('smStr').value; emit('ui'); };
  $('penDepth').onchange = () => { const v = numLen('penDepth'); if (v !== null && v >= 0) st.pen.depth = v; emit('ui'); };
  // Modify slot: the tools' settings, and a part's twist and revolve angle
  $('rvDeg').onchange = () => { const v = num('rvDeg'); if (v > 0) st.revolve.deg = Math.min(360, v); emit('ui'); };
  $('rvKeep').onchange = () => { st.revolve.keep = $('rvKeep').checked; emit('ui'); };
  $('rvAt').onchange = () => { st.revolve.at = $('rvAt').value; emit('ui'); };
  $('rvAx').onchange = () => { st.revolve.ax = $('rvAx').value; emit('ui'); };
  $('cpN').onchange = () => { const v = Math.round(num('cpN')); if (v >= 2) st.copies.n = Math.min(200, v); emit('ui'); };
  $('cpDeg').onchange = () => { const v = num('cpDeg'); if (v > 0) st.copies.deg = v; emit('ui'); };
  $('cpRise').onchange = () => { const v = numLen('cpRise'); if (v !== null && isFinite(v)) st.copies.rise = v; emit('ui'); };
  $('cpTurn').onchange = () => { st.copies.turn = $('cpTurn').checked; emit('ui'); };
  $('twA').onchange = () => { const v = num('twA'); if (v !== null) st.twist.a = v; emit('ui'); };
  const seg = (id, set) => document.querySelectorAll(`#${id} button`).forEach(b => b.onclick = () => { set(b.dataset.v); emit('ui'); });
  seg('cpMode', v => { st.copies.mode = v; }); seg('twAx', v => { st.twist.ax = +v; }); seg('mrAx', v => { st.mirror.ax = +v; }); seg('mrCopy', v => { st.mirror.copy = v === '1'; });
  $('ptw').onchange = $('ptwAx').onchange = () => { const v = num('ptw'); if (v === null) return syncPanel(); ops.setTwist(selIds(), () => v, +$('ptwAx').value); };
  $('prvDeg').onchange = () => { const v = num('prvDeg'); if (v > 0) ops.setRevolve(selIds(), v); else syncPanel(); };
  $('ptTh').onchange = () => { const d = numLen('ptTh'); if (!(d > 0)) return syncPanel(); ops.setPointThickness(st.comps, d); };
  $('pbl').onchange = () => { const r = numLen('pbl'); if (r === null || r < 0) return syncPanel(); ops.setBlend(selIds(), Math.min(r, 50)); };
  ['prx', 'pry', 'prz'].forEach(id => $(id).onchange = () => {
    const ids = selIds(), p = partById(st.sel); if (!p && !ids.length) return; const a = ['prx', 'pry', 'prz'].map(i => num(i)); if (a.some(v => v === null)) return syncPanel();
    if (ids.length > 1) { ops.turnParts(ids, rotFromPrinter(a)); return syncPanel(); }
    ops.turnPart(p.id, rotFromPrinter(a));
  });
  $('followCk').onchange = e => { st.follow = e.target.checked; syncPanel(); };
  $('follow90Ck').onchange = e => { st.follow90 = e.target.checked; syncPanel(); emit('ui'); };
  ['tiltX', 'tiltY', 'tiltZ'].forEach((id, i) => $(id).onchange = () => { const v = num(id); st.tilt = st.tilt.map((t, j) => j === i ? (v === null ? 0 : v) : t); syncPanel(); });
  $('pDup').onclick = () => { if (st.sel) ops.duplicatePart(st.sel); };
  $('pRot').onclick = () => ops.rotateSelected();
  $('pBed').onclick = () => { const ids = selIds(); if (ids.length === 1) ops.dropToBed(ids[0]); else if (ids.length) ops.moveParts(ids, [0, -groupBox(ids).min[1], 0]); };
  $('pDel').onclick = () => ops.deleteParts(selIds());
  $('pHide').onclick = () => { const ids = selIds(); selectOnly(null); ops.setHidden(ids, true); };
  $('pLock').onclick = () => { const ids = selIds(); ops.setLocked(ids, !ids.every(id => (partById(id) || {}).locked)); };
  $('showHidden').onclick = () => ops.showAll();
  $('pUnlink').onclick = () => ops.unlinkSym(selIds());
  // symmetry planes (editor setting); parts placed while on are mirrored and stay linked
  $('symX').onchange = e => { st.sym.x = e.target.checked; syncPanel(); };
  $('symY').onchange = e => { st.sym.y = e.target.checked; syncPanel(); };
  $('symBed').onclick = () => { st.sym.c = [0, 0]; syncPanel(); };
  $('symSel').onclick = () => { const ids = selIds(); if (!ids.length) return toast('Select a part to centre the mirror on'); const bb = groupBox(ids); st.sym.c = [(bb.min[0] + bb.max[0]) / 2, (bb.min[2] + bb.max[2]) / 2]; syncPanel(); };
  // bed size (stored with the model) and view settings (stored per browser)
  ['bedW', 'bedD', 'bedH'].forEach(id => $(id).onchange = () => { const w = lenField('bedW', doc.bed[0]), d = lenField('bedD', doc.bed[1]), h = lenField('bedH', doc.bed[2]); if (w > 0 && d > 0 && h > 0) ops.setBed(w, d, h); else syncPanel(); });
  const viewChanged = () => { emit('prefs'); emit('redraw'); };
  $('units').onchange = e => { prefs.units = e.target.value === 'in' ? 'in' : 'mm'; viewChanged(); };
  $('lookBtn2').onclick = showLook;
  $('showPlate').onchange = e => { prefs.showPlate = e.target.checked; viewChanged(); };
  $('ovh').onchange = e => { st.overhang = e.target.checked; emit('redraw'); };
  $('thinCk').onchange = e => { st.thin = e.target.checked; emit('redraw'); };
  // section view: turning it on starts the cut through the middle of the parts (or the bed)
  const secMid = ax => { const ps = doc.parts.filter(p => p.kind === 'solid' && !p.hidden).map(p => p.id); if (!ps.length) return ax === 'z' ? doc.bed[2] / 4 : 0; const b = groupBox(ps), c = toPrinter(b.min.map((v, i) => (v + b.max[i]) / 2)); return Math.round(c['xyz'.indexOf(ax)] * 10) / 10; };
  $('secOn').onchange = e => { st.section.on = e.target.checked; if (st.section.on) st.section.at = secMid(st.section.ax); syncPanel(); emit('redraw'); };
  $('secAx').onclick = e => { const b = e.target.closest('button[data-v]'); if (!b) return; st.section.ax = b.dataset.v; st.section.at = secMid(b.dataset.v); syncPanel(); };
  $('secAt').oninput = () => { st.section.at = +$('secAt').value; setLen('secAtN', st.section.at); };
  $('secAtN').onchange = () => { const v = lenField('secAtN', st.section.at); if (v !== null) st.section.at = v; syncPanel(); };
  $('secFlip').onchange = e => { st.section.flip = e.target.checked; };
  $('jKind').onclick = e => { const b = e.target.closest('button[data-v]'); if (!b) return; st.joint.jt = b.dataset.v; syncPanel(); emit('ui'); };
  $('jD').onchange = () => { const v = lenField('jD', st.joint.d); if (v >= 3) st.joint.d = v; syncPanel(); emit('ui'); };
  $('jH').onchange = () => { const v = lenField('jH', st.joint.h); if (v >= 4) st.joint.h = v; syncPanel(); emit('ui'); };
  $('jG').onchange = () => { const v = lenField('jG', st.joint.g); if (v >= 0.1 && v <= 1.5) st.joint.g = v; syncPanel(); emit('ui'); };
  ['pjD', 'pjH', 'pjG'].forEach(id => $(id).onchange = () => { const p = partById(st.sel); if (p) ops.setMech([p.id], { jd: lenField('pjD', p.d), jh: lenField('pjH', p.h || 0), jg: lenField('pjG', p.g ?? 0.35) }); });
  $('measMode').onclick = e => { const b = e.target.closest('button[data-v]'); if (!b) return; st.measMode = b.dataset.v; st.measure = []; syncPanel(); emit('ui'); };
  $('pChamf').onchange = () => { const v = lenField('pChamf', 0); if (v !== null && v >= 0 && v <= 5) ops.setChamfer(selIds(), v); syncPanel(); };
  $('pBake').onclick = () => { const id = st.sel; const m = bakedMesh(id); if (m) ops.bakePart(id, m); else toast('Only a solid part can be baked'); };
  const insideIn = () => { const mode = $('pIn').value, w = lenField('pInW', 2), d = lenField('pDrain', 0); ops.setInside(selIds(), mode, w > 0 ? w : 2, d > 0 ? d : 0); };
  ['pIn', 'pInW', 'pDrain'].forEach(id => $(id).onchange = insideIn);
  $('pPegN').onchange = () => { st.pegs.n = +$('pPegN').value; };
  $('pPegD').onchange = () => { const v = lenField('pPegD', st.pegs.d); if (v >= 1) st.pegs.d = v; syncPanel(); };
  $('pSplit').onclick = () => {
    const p = partById(st.sel); if (!p || !st.section.on) return; const S = st.section, a = { x: 0, y: 2, z: 1 }[S.ax], at = S.ax === 'y' ? -S.at : S.at, b = bbox(p);
    if (!(at > b.min[a] + 0.2 && at < b.max[a] - 0.2)) return toast('Move the section cut so it goes through the part');
    const h = splitHalves(p.id, a, at, { n: st.pegs.n, d: st.pegs.d, len: st.pegs.len }); if (!h) return toast('That part could not be split there');
    ops.splitPart(p.id, h, a);
  };
  $('alignBtns').onclick = e => { const b = e.target.closest('button[data-a]'); if (b) ops.alignParts(selIds(), +b.dataset.a, b.dataset.w); };
  $('distBtns').onclick = e => { const b = e.target.closest('button[data-d]'); if (b) ops.distributeParts(selIds(), +b.dataset.d); };
  $('shH').onchange = e => { st.showHoles = e.target.checked; emit('redraw'); };
  bindFileMenu();
  // Scale tool panel: typed sizes stretch the selection's box (or scale it all with Keep proportions)
  ['scX', 'scY', 'scZ'].forEach((id, i) => $(id).onchange = () => {
    const ids = selIds(), F = ids.length ? boxFrame(ids) : null, k = [0, 2, 1][i]; if (!F) return syncPanel();
    const v = lenField(id, 2 * F.e[k]); if (!(v > 0)) return syncPanel(); ops.scaleSelTo(ids, k, v, $('scEven').checked);
  });
  $('scHoles').onchange = e => { st.scaleHoles = e.target.checked; };
  VIEWS.forEach(v => $('v' + v).onclick = () => { if (v === 'fly') setWalk(false); setView(v); syncView(); syncHud(); });
  $('vwalk').onclick = () => { setWalk(true); syncView(); syncHud(); };
  $('undo').onclick = ops.undo; $('redo').onclick = ops.redo;
  $('helpBtn').onclick = () => { $('intro').hidden = false; $('go').focus(); };
  $('go').onclick = () => { $('intro').hidden = true; if (st.view === 'fly' && !st.cursorMode) emit('requestLock'); canvas.focus(); };
  bindStart();
  $('panelBtn').onclick = () => $('panel').classList.toggle('open');
  $('sDown').onclick = () => { if (st.view === 'fly') setScale(st.scale / 1.4, null); else stepOrtho(1 / 1.4); syncHud(); };
  $('sUp').onclick = () => { if (st.view === 'fly') setScale(st.scale * 1.4, null); else stepOrtho(1.4); syncHud(); };
}
