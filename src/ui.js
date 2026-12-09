// ui: HUD, hotbar, palette, inspector, tooltip and toasts. Reads model and state; changes the model only through ops.
import { doc, partById, bbox, hexOk } from './model.js';
import { st, oc, PLATE } from './state.js';
import { curGrid } from './grid.js';
import { fmt, toPrinter, sizePrinter } from './units.js';
import { canvas, overhangCount, invalidateGrid, matFor } from './view.js';
import { setView, setScale, stepOrtho } from './camera.js';
import { pointer } from './aim.js';
import { TOOLS, toolById, setTool } from './tools/index.js';
import * as ops from './ops.js';
import { exportFiles } from './io.js';
import { emit } from './events.js';

const $ = id => document.getElementById(id);
const DRILLS = [
  { n: 'M2 clearance', d: 2.4 }, { n: 'M3 clearance', d: 3.4 }, { n: 'M4 clearance', d: 4.5 },
  { n: 'M5 clearance', d: 5.5 }, { n: 'M6 clearance', d: 6.6 }, { n: 'M3 heat-set insert', d: 4.0, depth: 6 },
  { n: 'M3 self-tap', d: 2.8 }, { n: 'Custom', d: null }
];
const PRESETS = [['#f4f1ea', 'White'], ['#1d1d20', 'Black'], ['#8c9096', 'Grey'], ['#e23b2e', 'Red'], ['#ff7a1a', 'Orange'], ['#f5c518', 'Yellow'], ['#2fa35a', 'Green'], ['#1f6fe0', 'Blue'], ['#7b3fc4', 'Purple'], ['#f28cb8', 'Pink'], ['#7a4a2a', 'Brown'], ['#c9a227', 'Silk gold'], ['#a7d8f0', 'Ice blue'], ['#3a5a40', 'Olive'], ['#00a3a3', 'Teal'], ['#d9d0bd', 'Natural']];
const VIEWS = ['fly', 'top', 'front', 'right'];

export function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 1800); }
export function showPos(sp) { const P = toPrinter(sp); $('hPos').textContent = `X ${fmt(P[0])} · Y ${fmt(P[1])} · Z ${fmt(P[2])} mm`; }
export function showTip(lines) {
  const tipEl = $('tip'), tip = lines.filter(Boolean), m = pointer.mouse;
  if (tip.length && (pointer.locked || m)) {
    tipEl.textContent = tip.join(' · '); tipEl.style.display = 'block';
    const x = pointer.locked ? canvas.clientWidth / 2 : m.x, y = pointer.locked ? canvas.clientHeight / 2 : m.y;
    tipEl.style.left = Math.min(x, canvas.clientWidth - tipEl.offsetWidth - 24) + 'px'; tipEl.style.top = y + 'px';
  } else tipEl.style.display = 'none';
}

export function syncHud() {
  $('hMode').textContent = { fly: 'Fly', top: 'Top view', front: 'Front view', right: 'Right view' }[st.view];
  $('hLock').textContent = st.view !== 'fly' ? 'Wheel zoom · right-drag or WASD pan' : pointer.locked ? 'Esc frees the cursor' : st.cursorMode ? 'Cursor mode: right-drag to look' : 'Click the view for mouse-look';
  $('hYou').textContent = st.view === 'fly' ? 'You' : 'Zoom';
  $('hScale').textContent = st.view === 'fly' ? (st.scale < 1 ? st.scale.toFixed(2) : st.scale.toFixed(st.scale < 10 ? 2 : 1)) + '×' : fmt(1 / oc.mpp) + ' px/mm';
  $('hGrid').textContent = fmt(curGrid()) + ' mm' + (st.autoGrid ? ' auto' : '');
  $('hSnap').classList.toggle('on', st.snap); $('hSnap').textContent = st.snap ? 'Snap on' : 'Snap off';
  $('hHole').hidden = !(st.hole && (st.tool === 'box' || st.tool === 'cyl')); $('hHole').classList.add('hole');
}
export function syncView() { VIEWS.forEach(k => $('v' + k).classList.toggle('on', k === st.view)); }

export function buildBar() {
  $('bar').innerHTML = TOOLS.map((t, i) => `<button class="slot" data-t="${t.id}" title="${t.name} (${i + 1})" aria-label="${t.name}"><i>${i + 1}</i><svg viewBox="0 0 24 24">${t.icon}</svg></button>`).join('');
  $('bar').querySelectorAll('.slot').forEach(b => b.onclick = () => setTool(b.dataset.t));
}
export function buildPalette() {
  $('pal').innerHTML = doc.palette.map((c, i) => `<button class="sw" data-i="${i}" title="Slot ${i + 1}" aria-label="Filament slot ${i + 1}" style="background:${hexOk(c) ? c : '#999'}"></button>`).join('');
  $('pal').querySelectorAll('.sw').forEach(b => b.onclick = () => { st.active = +b.dataset.i; syncPanel(); });
  const opts = '<option value="">Preset…</option>' + PRESETS.map(([h, n]) => `<option value="${h}">${n}</option>`).join('');
  $('palList').innerHTML = doc.palette.map((c, i) => `<div class="palrow"><button class="sw" data-i="${i}" aria-label="Use slot ${i + 1}" style="background:${hexOk(c) ? c : '#999'}"></button><input class="inp" id="hex${i}" value="${hexOk(c) ? c : ''}" aria-label="Slot ${i + 1} hex colour" maxlength="7"><select class="inp" id="pre${i}" aria-label="Slot ${i + 1} preset">${opts}</select></div>`).join('');
  doc.palette.forEach((c, i) => {
    const setHex = v => { v = v.trim(); if (!v.startsWith('#')) v = '#' + v; if (!hexOk(v)) { toast('Use a hex code like #ff7a1a'); syncPanel(); return; } ops.setPaletteColor(i, v); };
    $('hex' + i).onchange = e => setHex(e.target.value);
    $('pre' + i).onchange = e => { if (e.target.value) setHex(e.target.value); };
  });
  $('palList').querySelectorAll('.sw').forEach(b => b.onclick = () => { st.active = +b.dataset.i; syncPanel(); });
  doc.palette.forEach((c, i) => matFor(i));
}

function setVal(id, v) { const el = $(id); if (el && document.activeElement !== el) el.value = v; }
export function syncPanel() {
  const T = toolById(st.tool);
  $('toolTitle').textContent = T.name; $('toolKey').textContent = 'key ' + (TOOLS.indexOf(T) + 1); $('toolHint').textContent = T.hint; $('toolName').textContent = T.name;
  document.querySelectorAll('#secTool [data-for]').forEach(d => d.hidden = !d.dataset.for.split(' ').includes(st.tool));
  const bs = sizePrinter(st.box); setVal('bw', bs[0]); setVal('bd', bs[1]); setVal('bh', bs[2]);
  setVal('cd', st.cyl.d); setVal('ch', st.cyl.h); setVal('cax', st.cyl.axis);
  $('holeMode').checked = st.hole; $('snapCk').checked = st.snap; setVal('gridSel', st.autoGrid ? 'auto' : String(st.grid));
  setVal('dp', String(st.drill.i)); setVal('dd', st.drill.d); setVal('ddep', st.drill.depth);
  $('bar').querySelectorAll('.slot').forEach(b => b.classList.toggle('on', b.dataset.t === st.tool));
  document.querySelectorAll('#pal .sw, #palList .sw').forEach(b => b.classList.toggle('on', +b.dataset.i === st.active));
  const p = st.sel ? partById(st.sel) : null; $('secPart').hidden = !p;
  if (p) {
    $('partTitle').textContent = (p.kind === 'hole' ? 'Hole ' : p.type === 'box' ? 'Box ' : 'Cylinder ') + p.id;
    $('pkSolid').classList.toggle('on', p.kind === 'solid'); $('pkHole').classList.toggle('on', p.kind === 'hole');
    const bb = bbox(p), mn = [bb.min[0], -bb.max[2], bb.min[1]];
    setVal('px', fmt(mn[0])); setVal('py', fmt(mn[1])); setVal('pz', fmt(mn[2]));
    $('pBoxF').hidden = p.type !== 'box'; $('pCylF').hidden = p.type !== 'cyl';
    if (p.type === 'box') { const s = sizePrinter(p.s); setVal('pw', s[0]); setVal('pd', s[1]); setVal('ph', s[2]); }
    else { setVal('pdia', p.d); setVal('phh', p.h); setVal('pax', p.axis); }
    $('pcol').hidden = p.kind === 'hole';
    $('pcol').innerHTML = doc.palette.map((c, i) => `<button class="sw${i === p.color ? ' on' : ''}" data-i="${i}" aria-label="Slot ${i + 1}" style="background:${hexOk(c) ? c : '#999'}"></button>`).join('');
    $('pcol').querySelectorAll('.sw').forEach(b => b.onclick = () => ops.setColor(p.id, +b.dataset.i));
  }
  syncHud();
}
export function syncWarn() {
  const out = doc.parts.filter(p => p.kind === 'solid' && (() => { const b = bbox(p); return b.min[0] < -PLATE / 2 || b.max[0] > PLATE / 2 || b.min[2] < -PLATE / 2 || b.max[2] > PLATE / 2 || b.max[1] > PLATE || b.min[1] < -0.01; })());
  const solids = doc.parts.filter(p => p.kind === 'solid').length, holes = doc.parts.length - solids;
  const msg = [`${solids} part${solids === 1 ? '' : 's'}, ${holes} hole${holes === 1 ? '' : 's'}.`];
  const bad = [];
  if (out.length) bad.push(`${out.length} part${out.length === 1 ? ' is' : 's are'} off the bed or below it`);
  if (st.overhang) msg.push(overhangCount ? `${overhangCount} red triangle${overhangCount === 1 ? '' : 's'} need support.` : 'No overhangs past 45°.');
  $('warn').innerHTML = ''; $('warn').append(msg.join(' '));
  if (bad.length) { const s = document.createElement('span'); s.className = 'bad'; s.textContent = ' ' + bad.join('; ') + '.'; $('warn').append(s); }
  $('hWarn').hidden = !bad.length; $('hWarn').textContent = bad.join('; ');
}

function num(id) { const v = parseFloat($(id).value); return isFinite(v) ? v : null; }
export function bindPanel() {
  const boxIn = () => { const w = num('bw'), d = num('bd'), h = num('bh'); if (w > 0 && d > 0 && h > 0) st.box = [w, h, d]; syncPanel(); };
  ['bw', 'bd', 'bh'].forEach(id => $(id).onchange = boxIn);
  const cylIn = () => { const d = num('cd'), h = num('ch'); if (d > 0 && h > 0) st.cyl = { d, h, axis: $('cax').value }; syncPanel(); };
  ['cd', 'ch', 'cax'].forEach(id => $(id).onchange = cylIn);
  $('holeMode').onchange = e => { st.hole = e.target.checked; syncPanel(); };
  $('snapCk').onchange = e => { st.snap = e.target.checked; invalidateGrid(); syncPanel(); };
  $('gridSel').onchange = e => { if (e.target.value === 'auto') st.autoGrid = true; else { st.autoGrid = false; st.grid = +e.target.value; } invalidateGrid(); syncPanel(); };
  $('dp').innerHTML = DRILLS.map((d, i) => `<option value="${i}">${d.n}${d.d ? ' · Ø' + d.d : ''}</option>`).join('');
  $('dp').onchange = e => { const i = +e.target.value, D = DRILLS[i]; st.drill.i = i; if (D.d) { st.drill.d = D.d; st.drill.depth = D.depth || 0; } syncPanel(); };
  $('dd').onchange = () => { const v = num('dd'); if (v > 0) { st.drill.d = v; st.drill.i = DRILLS.length - 1; } syncPanel(); };
  $('ddep').onchange = () => { const v = num('ddep'); if (v >= 0) st.drill.depth = v; syncPanel(); };
  $('pkSolid').onclick = () => { if (st.sel) ops.setKind(st.sel, 'solid'); };
  $('pkHole').onclick = () => { if (st.sel) ops.setKind(st.sel, 'hole'); };
  const posIn = () => { const x = num('px'), y = num('py'), z = num('pz'); if (!st.sel || x === null || y === null || z === null) return syncPanel(); ops.movePartMin(st.sel, x, y, z); };
  ['px', 'py', 'pz'].forEach(id => $(id).onchange = posIn);
  const sizeIn = () => {
    const p = partById(st.sel); if (!p) return;
    if (p.type === 'box') { const w = num('pw'), d = num('pd'), h = num('ph'); if (!(w > 0 && d > 0 && h > 0)) return syncPanel(); ops.resizePart(p.id, { w, d, h }); }
    else { const dia = num('pdia'), h = num('phh'); if (!(dia > 0 && h > 0)) return syncPanel(); ops.resizePart(p.id, { dia, h, axis: $('pax').value }); }
  };
  ['pw', 'pd', 'ph', 'pdia', 'phh', 'pax'].forEach(id => $(id).onchange = sizeIn);
  $('pDup').onclick = () => { if (st.sel) ops.duplicatePart(st.sel); };
  $('pRot').onclick = () => ops.rotateSelected();
  $('pBed').onclick = () => { if (st.sel) ops.dropToBed(st.sel); };
  $('pDel').onclick = () => { if (st.sel) ops.delPart(st.sel); };
  $('ovh').onchange = e => { st.overhang = e.target.checked; emit('redraw'); };
  $('shH').onchange = e => { st.showHoles = e.target.checked; emit('redraw'); };
  $('sample').onclick = () => ops.loadSample();
  $('clear').onclick = () => ops.clearAll();
  $('exp').onclick = exportFiles;
  VIEWS.forEach(v => $('v' + v).onclick = () => { setView(v); syncHud(); });
  $('undo').onclick = ops.undo; $('redo').onclick = ops.redo;
  $('helpBtn').onclick = () => { $('intro').hidden = false; $('go').focus(); };
  $('go').onclick = () => { $('intro').hidden = true; if (st.view === 'fly' && !st.cursorMode) emit('requestLock'); canvas.focus(); };
  $('panelBtn').onclick = () => $('panel').classList.toggle('open');
  $('sDown').onclick = () => { if (st.view === 'fly') setScale(st.scale / 1.4, null); else stepOrtho(1 / 1.4); syncHud(); };
  $('sUp').onclick = () => { if (st.view === 'fly') setScale(st.scale * 1.4, null); else stepOrtho(1.4); syncHud(); };
}
