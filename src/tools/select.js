// select tool: click picks a face, edge or corner; dragging draws a box that selects the whole parts inside it.
// Double-click (or Alt+click) picks the whole part and Alt+drag carries it; Ctrl+click adds or removes.
// (Shift is left alone: it flies you down.) Shares hotbar slot 1 with Move.
// Selected parts and components get the move arrows; E extrudes selected faces; Alt+scroll tapers them.
import { doc, partById, ext, bbox, groupBox, compPts, compName, POINTED, pointsOf } from '../model.js';
import { st, selectOnly, toggleSelect, selIds, selectComps, toggleComp, compKey } from '../state.js';
import { setGhost, ghostBox, ghostComp } from '../view.js';
import { pickUp, drop, cancelHold, scaleParts, scaleHeld, taperComps, setPointThickness } from '../ops.js';
import { castComp, aimPx, toScreen, pointer } from '../aim.js';
import { emit } from '../events.js';
import { partName, ACCENT, scaleFactor, gizmoTip, carryAim, faceSketch } from './shared.js';

let lastClick = { pid: null, at: 0 }; // for double-click
// the part under a castComp() result: the picked component's part, or the part hit when it has no components
// (a sphere, torus, capsule or other curved shape is one smooth surface, so a click there means the whole part)
const pickedPart = pick => pick.comp ? partById(pick.comp.pid) : pick.hit && pick.hit.pid ? partById(pick.hit.pid) : null;
// largest extent of the selected components' points
function compsSize() {
  const pts = st.comps.flatMap(c => { const q = compPts(partById(c.pid), c); return q ? q.pts : []; }); if (pts.length < 2) return 0;
  return Math.max(...[0, 1, 2].map(i => Math.max(...pts.map(w => w[i])) - Math.min(...pts.map(w => w[i]))));
}
// parts whose whole bounding box lies inside the screen rectangle r = [x0, y0, x1, y1] (canvas pixels)
function partsInside(r) {
  const [x0, x1] = [Math.min(r[0], r[2]), Math.max(r[0], r[2])], [y0, y1] = [Math.min(r[1], r[3]), Math.max(r[1], r[3])];
  return doc.parts.filter(p => {
    if (p.hidden) return false; const b = bbox(p);
    for (let i = 0; i < 8; i++) {
      const s = toScreen([i & 1 ? b.max[0] : b.min[0], i & 2 ? b.max[1] : b.min[1], i & 4 ? b.max[2] : b.min[2]]);
      if (!(s[2] < 1 && s[0] >= x0 && s[0] <= x1 && s[1] >= y0 && s[1] <= y1)) return false;
    }
    return true;
  }).map(p => p.id);
}

export default {
  id: 'select', name: 'Select', gizmo: true,
  // P: the picked face extruded along a path you draw next (the Sketch tool takes over at its path stage)
  path() {
    const c = st.comps.length === 1 && st.comps[0].k === 'f' ? st.comps[0] : null, p = c && partById(c.pid);
    if (!p) { emit('toast', 'Pick one flat face first, then press P to draw the path it follows'); return false; }
    if (p.locked) { emit('toast', 'That part is locked'); return false; }
    if (!faceSketch(p, c)) { emit('toast', 'That face can\'t be extruded along a path (it needs to be flat)'); return false; }
    st.sketch.mode = 'path'; selectComps([]); emit('toast', 'Draw the path: click points, E goes straight out, Enter finishes'); return true;
  },
  hint: 'Click picks a face, edge or corner. Double-click (or Alt+click) picks the whole part; Alt+drag carries it. Drag a box to select whole parts. Ctrl+click adds or removes. Drag the arrows to move what is selected, E extrudes selected faces, Alt+scroll tapers faces or resizes parts. Press 1 again for Move.',
  icon: '<path d="M5 3l13 7-6 1.5L9.5 18z"/><path d="M14 14l5 5" opacity=".6"/><path d="M3 21h4M3 17v4" opacity=".6"/>',
  castOpts: () => ({ holes: true }),
  aim(hit) {
    const gt = gizmoTip(); if (gt) return gt;
    if (st.held) return carryAim(hit, 'Release to drop');
    if (st.boxSel) { setGhost('', null); return ['Release to select the parts inside', 'Ctrl adds to the selection']; }
    const pick = castComp({ holes: true }), { comp } = pick, p = pickedPart(pick);
    if (!p) { setGhost('', null); return []; }
    if (p.locked) { setGhost('', null); return [partName(p)]; }
    if (!comp && POINTED.includes(p.type)) { // a line or model: its points show, so you can aim at one
      const pts = pointsOf(p).map((_, i) => compPts(p, { k: 'v', i }).pts[0]);
      setGhost('sl' + p.id + JSON.stringify(pts), g => { ghostBox(g, bbox(p), ACCENT); ghostComp(g, { pts }, ACCENT); }); return [partName(p), 'click a point to pick it · click elsewhere for the whole ' + (p.type === 'line' ? 'line' : 'model')];
    }
    if (!comp) { setGhost('sw' + p.id + JSON.stringify(bbox(p)), g => ghostBox(g, bbox(p), ACCENT)); return [partName(p), 'click selects the whole part (a curved shape has no faces to pick)']; }
    const q = compPts(p, comp);
    setGhost('sc' + compKey(comp) + JSON.stringify(q && q.pts), g => { if (q) ghostComp(g, q, ACCENT); });
    return [compName(comp), 'click selects · double-click the whole part'];
  },
  // press: remember what was under the aim; a drag decides between carrying (Alt on a part) and box select
  down(e) { return { alt: e.altKey, ctrl: e.ctrlKey || e.metaKey, at: aimPx(), pick: castComp({ holes: true }), mode: null }; },
  drag(g, dist) {
    if (!g.mode && dist > 5) {
      const p = pickedPart(g.pick);
      if (g.alt && p) { if (p.locked) { g.mode = 'none'; return emit('toast', 'That part is locked'); } pickUp(p.id); g.mode = 'carry'; emit('ui'); }
      else g.mode = !pointer.locked && g.at ? 'box' : 'none'; // in mouse-look a plain drag just turns the view
    }
    if (g.mode === 'box') { const m = aimPx(); if (m) { st.boxSel = [g.at[0], g.at[1], m[0], m[1]]; emit('boxsel', st.boxSel); } }
  },
  up(g, moved) {
    if (g.mode === 'carry') { if (st.held) drop(); return; }
    if (g.mode === 'box') {
      const ids = st.boxSel ? partsInside(st.boxSel) : []; st.boxSel = null; emit('boxsel', null);
      if (g.ctrl) ids.forEach(id => { if (!st.selSet.has(id)) toggleSelect(id); }); else { selectOnly(null); ids.forEach(id => toggleSelect(id)); }
      emit('ui'); if (ids.length) emit('toast', `${ids.length} part${ids.length === 1 ? '' : 's'} selected`); return;
    }
    if (g.mode === 'none' || moved) return;
    const c = g.pick.comp, p = pickedPart(g.pick), now = performance.now(), dbl = p && lastClick.pid === p.id && now - lastClick.at < 500;
    lastClick = { pid: p ? p.id : null, at: dbl ? 0 : now };
    if (!p) { if (!g.ctrl) selectOnly(null); }
    else if (g.alt || dbl || !c) { if (g.ctrl) toggleSelect(p.id); else selectOnly(p.id); } // the whole part
    else if (g.ctrl) { if (st.selSet.size) toggleSelect(p.id); else toggleComp(c); }
    else selectComps([c]);
    emit('ui');
  },
  primary(e) { const g = this.down(e); this.up(g, false); }, // a tap with no press/release tracking (touch)
  secondary() { if (st.held) return cancelHold(); selectOnly(null); emit('ui'); },
  // Alt+scroll: taper the selected components, or resize the carried part or the selected parts
  scroll(dir) {
    if (st.held) { const hp = partById(st.held.id); if (hp) scaleHeld(scaleFactor(Math.max(...ext(hp)), dir)); return; }
    if (st.comps.length && st.comps.every(c => c.k === 'v' && (partById(c.pid) || {}).type === 'line')) return setPointThickness(st.comps, 0, dir > 0 ? 1.1 : 1 / 1.1); // a line's points: their own thickness
    if (st.comps.length) { const L = compsSize(); return L > 0 ? taperComps(st.comps, scaleFactor(L, dir)) : emit('toast', 'Taper needs a face or an edge'); }
    const ids = selIds(); if (!ids.length) return emit('toast', 'Select something first, then Alt+scroll');
    const bb = groupBox(ids); scaleParts(ids, scaleFactor(Math.max(...bb.max.map((v, i) => v - bb.min[i])), dir));
  }
};
