// line tool: click points on surfaces (or the work plane) to draw a line with a thickness; Enter finishes it, clicking
// the first point again closes it into a loop. The curve type, profile and thickness are in the panel (st.line);
// Alt+scroll changes the thickness for the next points, so a line can taper. E adds a point straight out from the
// last one (lines that leave the surface), right click or Backspace takes the last point back, Esc drops the line.
// Finished lines are parts (type line, model.js): their points are picked and moved with the Select tool.
// Joining: aim near the end of another line (its end shows as a blue dot) and the point snaps onto it exactly, at that
// line's thickness there, so a line can carry on from another of a different curve type (a Bezier into an arc);
// clicking another line's end as a later point joins it there and finishes the line.
import { doc, partById, compPts } from '../model.js';
import { st } from '../state.js';
import { snapPt, surfaceAt, curGrid } from '../grid.js';
import { r3, fmtLen, unitLabel } from '../units.js';
import { linePreview } from '../geom.js';
import { setGhost, ghostSolid, ghostComp } from '../view.js';
import { addPart, delPart, lineSpec } from '../ops.js';
import { cast, toScreen, aimPx } from '../aim.js';
import { CURVES, restHeight } from '../curves.js';
import { emit } from '../events.js';
import { HOLE_RED, ACCENT, JOIN_BLUE, scaleFactor, changeLift, lifted, liftTag, liftHint, ghostStem } from './shared.js';

// where a click would put the next point: { w (world point), n (surface normal), on (the surface point under it) }, or
// null. On a curved or slanted surface it follows the surface (Follow surfaces on); Rest on surface lifts it so the line
// lies on the surface, but with Stick to part a point on a part is centred on its surface (half sunk in, so the line
// joins it); E lifts it off the surface
function pointAt(hit) {
  const D = st.lineDraft, first = D && D.pts.length >= 3 ? D.pts[0] : null, m = aimPx();
  if (first && m) { const s = toScreen(first); if (s[2] < 1 && Math.hypot(s[0] - m[0], s[1] - m[1]) < 12) return { w: first.slice(), n: D.nrm[0], close: true }; }
  const j = endNear(m); // another line's end: snap onto it exactly (it may hang in the air, with nothing under the aim)
  if (j) return { w: j.w, n: hit ? hit.n.toArray() : [0, 1, 0], on: j.w, part: null, join: j };
  if (!hit) return null;
  const part = hit.pid ? partById(hit.pid) : null, sf = st.follow ? surfaceAt(hit, part) : null;
  const w = sf ? sf.pt.slice() : snapPt(hit.point, hit.n), n = sf ? sf.n : hit.n.toArray();
  const stuck = st.line.stick && part && part.kind === 'solid';
  const rest = st.pivot === 'base' && !st.hole && !stuck ? restHeight(st.line) : 0; // a carved groove is centred on the surface too
  const on = w.map(r3);
  return { w: lifted(on.map((v, i) => r3(v + n[i] * rest)), n), n, on, part: hit.pid || null };
}
// a line's thickness at point i (its own, or that point's when it tapers), as drawn (scaled)
const endTh = (p, i) => r3((p.pth ? p.pth[i] : p.th) * (p.sc ? Math.cbrt(Math.abs(p.sc[0] * p.sc[1] * p.sc[2])) || 1 : 1));
// the ends of the shown, open lines: { w (world), pid, i (point index), th }
function lineEnds() {
  const out = [];
  for (const p of doc.parts) {
    if (p.type !== 'line' || p.hidden || p.loop || !p.pts || !p.pts.length) continue;
    for (const i of p.pts.length > 1 ? [0, p.pts.length - 1] : [0]) { const c = compPts(p, { k: 'v', i }); if (c) out.push({ w: c.pts[0].map(r3), pid: p.id, i, th: endTh(p, i) }); }
  }
  return out;
}
// the line end nearest the aim on screen, within 12 px, or null
function endNear(m) {
  if (!m) return null; let best = null, bd = 12;
  for (const e of lineEnds()) { const s = toScreen(e.w); if (s[2] >= 1) continue; const d = Math.hypot(s[0] - m[0], s[1] - m[1]); if (d < bd) { bd = d; best = e; } }
  return best;
}
const ptTh = pt => pt && pt.join ? pt.join.th : st.line.th; // the thickness a new point takes
// the line as drawn so far plus the point under the aim, as line settings with world points
function draftWith(pt) {
  const D = st.lineDraft || { pts: [], pth: [], nrm: [] }, pts = D.pts.slice(), pth = D.pth.slice();
  if (pt && !pt.close) { pts.push(pt.w); pth.push(ptTh(pt)); }
  const q = { ...st.line, pts, loop: !!(pt && pt.close) || (st.line.loop && pts.length >= 3) };
  if (pth.some(v => v !== st.line.th)) q.pth = pth; return q;
}
function finishLine(close) {
  const D = st.lineDraft; if (!D || !D.pts.length) return false;
  if (D.pts.length < 2) { st.lineDraft = null; emit('toast', 'A line needs at least 2 points'); emit('ui'); return true; }
  // a groove moves with the part it cuts; with Stick to part a line drawn on a part is attached to it the same way
  const q = { ...st.line, pts: D.pts.slice(), kind: st.hole ? 'hole' : 'solid', color: st.active, parent: D.on && (st.hole || st.line.stick) ? D.on : D.jp || null }; // jp: joined to a line that moves with a part
  delete q.stick;
  if (close || (st.line.loop && D.pts.length >= 3)) q.loop = true; else delete q.loop;
  if (D.pth.some(v => v !== D.pth[0]) || D.pth[0] !== st.line.th) q.pth = D.pth.slice(); else q.th = D.pth[0];
  if (q.pth) q.th = Math.max(...q.pth);
  if (!q.thread) delete q.thread;
  st.lineDraft = null; addPart(lineSpec(q)); emit('toast', `Line with ${q.pts.length} points${q.loop ? ', closed' : ''}`); return true;
}
const curveName = id => (CURVES.find(c => c.id === id) || CURVES[0]).name.toLowerCase();

export default {
  id: 'line', name: 'Line',
  get sub() { return (CURVES.find(c => c.id === st.line.curve) || CURVES[0]).name + (st.hole ? ' · carve' : '') + liftTag(); },
  hint: 'Click points to draw a line; Enter finishes it, clicking the first point closes a loop. Aim at another line\'s end (a blue dot) to carry on from it, or to join it and finish. Right click (or Backspace) takes the last point back, Esc drops the line. Alt+scroll changes the thickness for the next points; E lifts the point you are placing one grid step off the surface (Shift+E lowers it). With Stick to part, a line drawn on a part sinks half into its surface and stays attached to it (it moves, turns, copies and deletes with the part). Carve (H) cuts a groove. Move the points of a finished line with the Select tool.',
  icon: '<path d="M3 18c3-9 6 3 9-5s5-6 9-8"/><circle cx="3" cy="18" r="1.6"/><circle cx="21" cy="5" r="1.6"/>',
  castOpts: () => ({ holes: false }),
  aim(hit) {
    const D = st.lineDraft, pt = pointAt(hit), q = draftWith(pt), colour = st.hole ? HOLE_RED : doc.palette[st.active];
    const ends = lineEnds().filter(e => !(pt && pt.join && e.pid === pt.join.pid && e.i === pt.join.i));
    setGhost('line' + JSON.stringify(q) + colour + (pt && st.lift ? pt.on : '') + JSON.stringify(ends.map(e => e.w)), g => {
      if (ends.length) ghostComp(g, { pts: ends.map(e => e.w) }, JOIN_BLUE); // where a line can join another
      if (!q.pts.length) return;
      ghostSolid(g, linePreview(q), colour);
      ghostComp(g, { pts: (D ? D.pts : []).concat(pt && !pt.close ? [pt.w] : []) }, ACCENT);
      if (pt && !pt.close && !pt.join) ghostStem(g, pt.on, pt.w); // a stem down to the surface under a lifted point
    });
    const stick = st.line.stick && !st.hole && ((D && D.on) || (pt && pt.part && (partById(pt.part) || {}).kind === 'solid')) ? ' · sticks to the part' : '';
    const th = `${fmtLen(st.line.th)} ${unitLabel()} thick, ${curveName(st.line.curve)}${stick}${liftHint()}`;
    const joinTh = pt && pt.join ? `at its ${fmtLen(pt.join.th)} ${unitLabel()} thickness, ${curveName(st.line.curve)}` : '';
    if (!D || !D.pts.length) return pt && pt.join ? ['Click to carry on from the end of that line', joinTh] : hit ? ['Click to start a line', th] : [];
    if (pt && pt.close) return ['Click to close the loop', `${D.pts.length} points`];
    if (pt && pt.join) return ['Click joins the end of that line and finishes', joinTh];
    return [`Click adds point ${D.pts.length + 1}`, `Enter finishes${D.pts.length >= 2 ? '' : ' (2 points or more)'} · right click takes the last back`, th];
  },
  primary() {
    const hit = cast({ holes: false }), pt = pointAt(hit); if (!pt) return;
    if (pt.close) return finishLine(true);
    if (!st.lineDraft) st.lineDraft = { pts: [], pth: [], nrm: [], on: null };
    const D = st.lineDraft, last = D.pts[D.pts.length - 1];
    if (pt.join) { // onto another line's end: at its thickness; a later point there joins it and finishes
      const jp = partById(pt.join.pid); if (jp && jp.parent && !D.jp) D.jp = jp.parent;
      if (last && last.every((v, i) => Math.abs(v - pt.w[i]) < 1e-6)) return;
      D.pts.push(pt.w); D.pth.push(pt.join.th); D.nrm.push(pt.n);
      if (D.pts.length >= 2) return finishLine(false);
      emit('ui'); return;
    }
    if (!D.on && pt.part && (partById(pt.part) || {}).kind === 'solid') D.on = pt.part; // the first part the line touches: what a groove cuts and a stuck line is attached to
    if (last && last.every((v, i) => Math.abs(v - pt.w[i]) < 1e-6)) return; // the same point twice
    D.pts.push(pt.w); D.pth.push(st.line.th); D.nrm.push(pt.n); emit('ui');
  },
  // right click: take the last point back; with nothing drawn, delete the part aimed at (like the Shape tool)
  secondary() { if (this.back()) return; const h = cast({ holes: true }); if (h && h.pid) delPart(h.pid); },
  back() {
    const D = st.lineDraft; if (!D || !D.pts.length) return false;
    D.pts.pop(); D.pth.pop(); D.nrm.pop(); if (!D.pts.length) st.lineDraft = null; emit('ui'); return true;
  },
  finish() { return finishLine(false); },
  leave() { if (st.lineDraft) finishLine(false); }, // switching tools: finish the line, or drop a single point
  cancel() { if (!st.lineDraft) return false; st.lineDraft = null; emit('ui'); emit('toast', 'Line dropped'); return true; },
  extrude(lower) { return changeLift(lower); }, // E / Shift+E: lift the point being placed (shared.js); no point is added
  // Alt+scroll: thickness for the next points (the points already placed keep theirs)
  scroll(dir) { st.line.th = r3(Math.max(0.2, st.line.th * scaleFactor(st.line.th, dir))); emit('ui'); }
};
