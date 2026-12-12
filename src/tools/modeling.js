// modeling tool: click points in rows; rows are joined to their neighbours into a surface (st.modeling: the surface
// type, closed rows, caps, thickness, lift). Enter ends a row and Enter again finishes the model; clicking a row's first
// point closes it into a ring. E lifts the point being placed one grid step off the surface (Shift+E lowers it), so
// rows can be drawn in the air; it never adds a point. Right click or Backspace takes the last point back, Esc drops it
// all, and switching tools finishes the model (or drops it if it can't make a surface yet). Finished models are parts
// (type model, model.js); the Select tool moves, adds and removes their points.
import { doc, partById } from '../model.js';
import { st } from '../state.js';
import { snapPt, surfaceAt, curGrid } from '../grid.js';
import { r3, fmtLen, unitLabel } from '../units.js';
import { linePreview, modelPreview } from '../geom.js';
import { setGhost, ghostSolid, ghostComp } from '../view.js';
import { addPart, delPart, modelSpec } from '../ops.js';
import { cast, toScreen, aimPx } from '../aim.js';
import { SURFS, modelProblem } from '../surfaces.js';
import { emit } from '../events.js';
import { HOLE_RED, ACCENT, scaleFactor, changeLift, lifted, liftTag, liftHint, ghostStem } from './shared.js';

const D = () => st.modelDraft;
const cur = () => D().rows[D().rows.length - 1]; // the row being drawn (the last one; empty right after Enter)
// where a click would put the next point: { w, n }; next to the row's first point (3 points or more) it closes the row
function pointAt(hit) {
  if (!hit) return null;
  const d = D(), row = d && cur(), m = aimPx();
  if (row && row.length >= 3 && m) { const s = toScreen(row[0]); if (s[2] < 1 && Math.hypot(s[0] - m[0], s[1] - m[1]) < 12) return { w: row[0].slice(), n: d.nrm[d.nrm.length - 1][0], close: true }; }
  const part = hit.pid ? partById(hit.pid) : null, sf = st.follow ? surfaceAt(hit, part) : null;
  const on = (sf ? sf.pt : snapPt(hit.point, hit.n)).map(r3), n = sf ? sf.n : hit.n.toArray();
  return { w: lifted(on, n), n, on }; // on: the surface point under it (w is lifted off it, E)
}
// the settings plus rows so far (and the point under the aim), with empty rows left out
function draftWith(pt) {
  const rows = (D() ? D().rows : [[]]).map(r => r.slice());
  if (pt && !pt.close) rows[rows.length - 1].push(pt.w);
  return { ...st.modeling, rows: rows.filter(r => r.length), loop: st.modeling.loop || !!(pt && pt.close) };
}
const endRow = () => { D().rows.push([]); D().nrm.push([]); };
function finishModel(leaving) {
  const q = { ...st.modeling, rows: D().rows.filter(r => r.length) }, why = modelProblem(q);
  if (why && leaving) { st.modelDraft = null; emit('toast', `Unfinished model dropped: ${why.charAt(0).toLowerCase() + why.slice(1)}`); return true; }
  if (why) { emit('toast', `${why} · Esc drops it`); return true; }
  if (!q.loop) delete q.loop;
  const spec = { ...q, kind: st.hole ? 'hole' : 'solid', color: st.active, parent: st.hole && D().on ? D().on : null };
  st.modelDraft = null; addPart(modelSpec(spec)); emit('toast', `Model with ${q.rows.length} row${q.rows.length === 1 ? '' : 's'}`); return true;
}
const surfName = () => (SURFS.find(s => s.id === st.modeling.surf) || SURFS[0]).name;

export default {
  id: 'modeling', name: 'Modeling',
  get sub() { return surfName() + (st.hole ? ' · carve' : '') + liftTag(); },
  hint: 'Click points to make a row; Enter ends the row, and the next clicks start the next one. Rows are joined into a surface; Enter on an empty row finishes. Clicking a row\'s first point closes it into a ring (closed rows make a solid). E lifts the point you are placing one grid step off the surface (Shift+E lowers it), so you can draw rows in the air, one above another; the lift stays until you change it. Right click (or Backspace) takes the last point back, Esc drops it all, and switching tools finishes the model. Open surfaces get the thickness set here. Move the points of a finished model with the Select tool.',
  icon: '<path d="M4 17c4-2 8-2 16 0M4 11c4-2 8-2 16 0M4 5c4-2 8-2 16 0"/><path d="M6 4v13M12 3v13M18 4v13" opacity=".55"/>',
  castOpts: () => ({ holes: false }),
  aim(hit) {
    const pt = pointAt(hit), q = draftWith(pt), colour = st.hole ? HOLE_RED : doc.palette[st.active];
    const rowsShown = (D() ? D().rows : [[]]).map((r, k, all) => k === all.length - 1 && pt && !pt.close ? [...r, pt.w] : r).filter(r => r.length);
    const ok = !modelProblem(q);
    setGhost('mdl' + JSON.stringify(q) + colour + (pt && st.lift ? pt.on : ''), rowsShown.length ? g => {
      if (ok) ghostSolid(g, modelPreview(q), colour); // the surface so far
      rowsShown.forEach((r, k) => { if (r.length > 1) ghostSolid(g, linePreview({ pts: r, curve: 'straight', th: 0.35, prof: 'round', loop: q.loop && r.length >= 3 && k < rowsShown.length - (pt && !pt.close ? 1 : 0) }), ACCENT); });
      ghostComp(g, { pts: rowsShown.flat() }, ACCENT);
      if (pt && !pt.close) ghostStem(g, pt.on, pt.w); // a stem down to the surface under a lifted point
    } : null);
    const d = D(), th = `${surfName().toLowerCase()}${q.loop ? ', closed rows' : ''}, ${fmtLen(st.modeling.th)} ${unitLabel()} thick${liftHint()}`;
    if (!d) return hit ? ['Click to start the first row', th] : [];
    const r = cur(), rn = d.rows.length;
    if (pt && pt.close) return [`Click to close row ${rn} into a ring`, `${r.length} points`];
    if (!r.length) return [`Click to start row ${rn}`, ok ? 'Enter finishes the model' : (modelProblem(q) || ''), th];
    return [`Click adds point ${r.length + 1} to row ${rn}`, 'Enter ends the row · right click takes the last back', th];
  },
  primary() {
    const hit = cast({ holes: false }), pt = pointAt(hit); if (!pt) return;
    if (!D()) st.modelDraft = { rows: [[]], nrm: [[]], on: hit && hit.pid ? hit.pid : null };
    if (pt.close) { if (!st.modeling.loop) { st.modeling.loop = true; emit('toast', 'Rows are closed rings now'); } endRow(); emit('ui'); return; }
    const r = cur(), last = r[r.length - 1];
    if (last && last.every((v, i) => Math.abs(v - pt.w[i]) < 1e-6)) return; // the same point twice
    r.push(pt.w); D().nrm[D().nrm.length - 1].push(pt.n); emit('ui');
  },
  // right click: take the last point back; with nothing drawn, delete the part aimed at (like the Shape tool)
  secondary() { if (this.back()) return; const h = cast({ holes: true }); if (h && h.pid) delPart(h.pid); },
  back() {
    const d = D(); if (!d) return false;
    if (!cur().length && d.rows.length > 1) { d.rows.pop(); d.nrm.pop(); emit('ui'); return true; } // back into the row before
    cur().pop(); d.nrm[d.nrm.length - 1].pop();
    if (d.rows.length === 1 && !cur().length) st.modelDraft = null;
    emit('ui'); return true;
  },
  // Enter: end the row; on an empty row, finish the model
  finish() {
    const d = D(); if (!d) return false;
    if (cur().length) { endRow(); emit('toast', `Row ${d.rows.length - 1} done: click to start the next row, or press Enter again to finish`); emit('ui'); return true; }
    return finishModel();
  },
  cancel() { if (!D()) return false; st.modelDraft = null; emit('ui'); emit('toast', 'Model dropped'); return true; },
  // switching tools: finish the model, or drop it if it can't make a surface yet (nothing is left half-drawn)
  leave() { if (D()) { finishModel(true); emit('ui'); } },
  extrude(lower) { return changeLift(lower); }, // E / Shift+E: lift the point being placed (shared.js); no point is added
  // Alt+scroll: the thickness of open surfaces
  scroll(dir) { st.modeling.th = r3(Math.max(0.2, st.modeling.th * scaleFactor(st.modeling.th, dir))); emit('ui'); }
};
