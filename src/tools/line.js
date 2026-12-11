// line tool: click points on surfaces (or the work plane) to draw a line with a thickness; Enter finishes it, clicking
// the first point again closes it into a loop. The curve type, profile and thickness are in the panel (st.line);
// Alt+scroll changes the thickness for the next points, so a line can taper. E adds a point straight out from the
// last one (lines that leave the surface), right click or Backspace takes the last point back, Esc drops the line.
// Finished lines are parts (type line, model.js): their points are picked and moved with the Select tool.
import { doc, partById } from '../model.js';
import { st } from '../state.js';
import { snapPt, surfaceAt, curGrid } from '../grid.js';
import { r3, fmtLen, unitLabel } from '../units.js';
import { linePreview } from '../geom.js';
import { setGhost, ghostSolid, ghostComp } from '../view.js';
import { addPart, delPart, lineSpec } from '../ops.js';
import { cast, toScreen, aimPx } from '../aim.js';
import { CURVES, restHeight } from '../curves.js';
import { emit } from '../events.js';
import { HOLE_RED, ACCENT, scaleFactor } from './shared.js';

// where a click would put the next point: { w (world point), n (surface normal) }, or null. On a curved or slanted
// surface it follows the surface (Follow surfaces on); Rest on surface lifts it so the line lies on the surface
function pointAt(hit) {
  if (!hit) return null;
  const D = st.lineDraft, first = D && D.pts.length >= 3 ? D.pts[0] : null, m = aimPx();
  if (first && m) { const s = toScreen(first); if (s[2] < 1 && Math.hypot(s[0] - m[0], s[1] - m[1]) < 12) return { w: first.slice(), n: D.nrm[0], close: true }; }
  const part = hit.pid ? partById(hit.pid) : null, sf = st.follow ? surfaceAt(hit, part) : null;
  const w = sf ? sf.pt.slice() : snapPt(hit.point, hit.n), n = sf ? sf.n : hit.n.toArray();
  const lift = st.pivot === 'base' && !st.hole ? restHeight(st.line) : 0; // a carved groove is centred on the surface
  return { w: w.map((v, i) => r3(v + n[i] * lift)), n };
}
// the line as drawn so far plus the point under the aim, as line settings with world points
function draftWith(pt) {
  const D = st.lineDraft || { pts: [], pth: [], nrm: [] }, pts = D.pts.slice(), pth = D.pth.slice();
  if (pt && !pt.close) { pts.push(pt.w); pth.push(st.line.th); }
  const q = { ...st.line, pts, loop: !!(pt && pt.close) || (st.line.loop && pts.length >= 3) };
  if (pth.some(v => v !== st.line.th)) q.pth = pth; return q;
}
function finishLine(close) {
  const D = st.lineDraft; if (!D || !D.pts.length) return false;
  if (D.pts.length < 2) { st.lineDraft = null; emit('toast', 'A line needs at least 2 points'); emit('ui'); return true; }
  const q = { ...st.line, pts: D.pts.slice(), kind: st.hole ? 'hole' : 'solid', color: st.active, parent: st.hole && D.on ? D.on : null };
  if (close || (st.line.loop && D.pts.length >= 3)) q.loop = true; else delete q.loop;
  if (D.pth.some(v => v !== D.pth[0]) || D.pth[0] !== st.line.th) q.pth = D.pth.slice(); else q.th = D.pth[0];
  if (q.pth) q.th = Math.max(...q.pth);
  if (!q.thread) delete q.thread;
  st.lineDraft = null; addPart(lineSpec(q)); emit('toast', `Line with ${q.pts.length} points${q.loop ? ', closed' : ''}`); return true;
}
const curveName = id => (CURVES.find(c => c.id === id) || CURVES[0]).name.toLowerCase();

export default {
  id: 'line', name: 'Line',
  get sub() { return (CURVES.find(c => c.id === st.line.curve) || CURVES[0]).name + (st.hole ? ' · carve' : ''); },
  hint: 'Click points to draw a line; Enter finishes it, clicking the first point closes a loop. Right click (or Backspace) takes the last point back, Esc drops the line. Alt+scroll changes the thickness for the next points; E adds a point straight out from the last one. Carve (H) cuts a groove. Move the points of a finished line with the Select tool.',
  icon: '<path d="M3 18c3-9 6 3 9-5s5-6 9-8"/><circle cx="3" cy="18" r="1.6"/><circle cx="21" cy="5" r="1.6"/>',
  castOpts: () => ({ holes: false }),
  aim(hit) {
    const D = st.lineDraft, pt = pointAt(hit), q = draftWith(pt), colour = st.hole ? HOLE_RED : doc.palette[st.active];
    setGhost('line' + JSON.stringify(q) + colour, q.pts.length ? g => {
      ghostSolid(g, linePreview(q), colour);
      ghostComp(g, { pts: (D ? D.pts : []).concat(pt && !pt.close ? [pt.w] : []) }, ACCENT);
    } : null);
    const th = `${fmtLen(st.line.th)} ${unitLabel()} thick, ${curveName(st.line.curve)}`;
    if (!D || !D.pts.length) return hit ? ['Click to start a line', th] : [];
    if (pt && pt.close) return ['Click to close the loop', `${D.pts.length} points`];
    return [`Click adds point ${D.pts.length + 1}`, `Enter finishes${D.pts.length >= 2 ? '' : ' (2 points or more)'} · right click takes the last back`, th];
  },
  primary() {
    const hit = cast({ holes: false }), pt = pointAt(hit); if (!pt) return;
    if (pt.close) return finishLine(true);
    if (!st.lineDraft) st.lineDraft = { pts: [], pth: [], nrm: [], on: hit && hit.pid ? hit.pid : null };
    const D = st.lineDraft, last = D.pts[D.pts.length - 1];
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
  // E: a new point one grid step straight out from the last one (along the surface it was placed on)
  extrude() {
    const D = st.lineDraft; if (!D || !D.pts.length) return false;
    const i = D.pts.length - 1, n = D.nrm[i], step = st.snap ? curGrid() : 1;
    D.pts.push(D.pts[i].map((v, k) => r3(v + n[k] * step))); D.pth.push(st.line.th); D.nrm.push(n); emit('ui'); return true;
  },
  // Alt+scroll: thickness for the next points (the points already placed keep theirs)
  scroll(dir) { st.line.th = r3(Math.max(0.2, st.line.th * scaleFactor(st.line.th, dir))); emit('ui'); }
};
