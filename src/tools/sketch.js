// sketch tool: draw an outline on any surface (its points stay in that surface's plane, even past its edge), close it
// by clicking its first point (or Enter), then pull it up into a solid (move to set the height, click; Enter uses the
// height in the panel), or, with Along a path chosen, draw the path it follows (clicks; Enter finishes). E lifts what is
// being placed off the surface (shared.js): the outline's plane while drawing it, or the next path point. The Select tool's P starts the path stage from a picked face (st.sketchDraft from shared.js).
// Result: an extrusion part (type extrude, model.js; sweep.js does the maths).
import * as THREE from 'three';
import { doc, partById } from '../model.js';
import { st } from '../state.js';
import { snapPt, surfaceAt, curGrid } from '../grid.js';
import { r3, fmtLen, unitLabel } from '../units.js';
import { sweepPreview, linePreview } from '../geom.js';
import { setGhost, ghostSolid, ghostComp } from '../view.js';
import { addPart, delPart, lineSpec } from '../ops.js';
import { cast, toScreen, aimPx, aimOnPlane, aimAlong } from '../aim.js';
import { emit } from '../events.js';
import { HOLE_RED, ACCENT, scaleFactor, planeAxes, changeLift, lifted, liftTag, liftHint, ghostStem } from './shared.js';

const D = () => st.sketchDraft;
const add3 = (a, b, s = 1) => a.map((v, i) => v + b[i] * s), dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const on3 = (d, w) => add3(add3(d.o, d.u, w[0]), d.v, w[1]); // an outline point [u, v] in the world
const step = () => st.snap ? curGrid() : 0;
const snapLen = x => { const g = step(); return g ? Math.round(x / g) * g : r3(x); };
// the outline's middle (the average of its corners), where a pull or a path starts
const middle = d => { const n = d.pts.length; return d.pts.reduce((a, w) => [a[0] + w[0] / n, a[1] + w[1] / n], [0, 0]); };

// outline stage: where a click would put the next corner, as [u, v] on the plane; null when off it
function cornerAt(hit) {
  const d = D();
  if (!d) { // the first corner: on whatever surface is aimed at, which sets the plane
    if (!hit) return null;
    const part = hit.pid ? partById(hit.pid) : null, sf = st.follow ? surfaceAt(hit, part) : null;
    const n = sf ? sf.n : hit.n.toArray(), w = (sf ? sf.pt : snapPt(hit.point, hit.n)).map(r3);
    return { first: { o: lifted(w, n), n, on: hit.pid || null, at: w } }; // at: the surface point (o is lifted off it, E)
  }
  const p = aimOnPlane(d.o, d.n); if (!p) return null;
  const m = aimPx();
  if (d.pts.length >= 3 && m) { const s = toScreen(on3(d, d.pts[0])); if (s[2] < 1 && Math.hypot(s[0] - m[0], s[1] - m[1]) < 12) return { uv: d.pts[0], close: true }; }
  // snapped: on a square plane to the grid (and part features); on a slanted one to grid steps along its own axes
  const k = d.n.findIndex(x => Math.abs(Math.abs(x) - 1) < 1e-6);
  let w = p; if (k >= 0) { w = snapPt(new THREE.Vector3(...p), new THREE.Vector3(...d.n)); w[k] = d.o[k]; }
  const rel = w.map((x, i) => x - d.o[i]); let uv = [dot3(rel, d.u), dot3(rel, d.v)];
  if (k < 0) uv = uv.map(snapLen);
  return { uv: uv.map(r3) };
}
// the extrusion as it would be made: outline (2D), and a path from the outline's middle
function specOf(d, path) {
  const c = middle(d), mid = on3(d, c);
  const o = st.sketch, opt = { pc: o.pc, pcurve: o.pcurve }; if (o.tw) opt.tw = o.tw; if (o.sct > 0 && o.sct !== 1) opt.sct = o.sct;
  return { ...opt, prof: d.pts.map(w => [r3(w[0] - c[0]), r3(w[1] - c[1])]), path: [mid, ...path.map(w => w.map(r3))], fn: d.n, fu: d.u };
}
// pull stage: the height under the aim (along the plane's normal from the outline's middle), snapped
function heightAt(d) { const mid = on3(d, middle(d)), t = aimAlong(new THREE.Vector3(...mid), new THREE.Vector3(...d.n)); return t === null ? null : snapLen(t); }
// path stage: the next path point, on the surface aimed at (lifted off it by E); null when nothing is aimed at
function pathOn(hit) {
  if (!hit) return null;
  const part = hit.pid ? partById(hit.pid) : null, sf = st.follow ? surfaceAt(hit, part) : null;
  const on = (sf ? sf.pt : snapPt(hit.point, hit.n)).map(r3), n = sf ? sf.n : hit.n.toArray();
  return { w: lifted(on, n), on };
}
const pathPointAt = hit => { const p = pathOn(hit); return p ? p.w : null; };
function make(spec, h) {
  const d = D(), kind = d.kind || (st.hole ? 'hole' : 'solid');
  const q = { ...spec, kind, color: d.color !== undefined ? d.color : st.active, parent: kind === 'hole' && d.on ? d.on : null };
  st.sketchDraft = null; addPart(lineSpec(q)); emit('toast', h === undefined ? 'Extruded along the path' : `Extruded ${fmtLen(Math.abs(h))} ${unitLabel()}`); emit('ui');
}

export default {
  id: 'sketch', name: 'Sketch',
  get sub() { return (st.sketch.mode === 'path' ? 'Along a path' : 'Pull up') + (st.hole ? ' · carve' : '') + liftTag(); },
  hint: 'Click corners on a surface to draw an outline; click the first corner (or press Enter) to close it. Then move to pull it up and click (Enter uses the height in the panel), or with Along a path draw the path it follows: clicks on surfaces, Enter to finish. E lifts what you are placing one grid step off the surface (Shift+E lowers it): the outline while you draw it, or the next path point. Right click (or Backspace) takes back, Esc drops it. In the Select tool, pick a face and press P to extrude it along a path. Carve (H) cuts.',
  icon: '<path d="M4 15l5-9 7 3 4 8-9 3z"/><path d="M4 15v-6M9 6V2M16 9V5M20 17v-5" opacity=".6"/>',
  castOpts: () => ({ holes: false }),
  aim(hit) {
    const d = D(), colour = (d && d.kind === 'hole') || (!d && st.hole) || (d && !d.kind && st.hole) ? HOLE_RED : doc.palette[d && d.color !== undefined ? d.color : st.active];
    if (!d || d.stage === 'outline') {
      const c = cornerAt(hit), pts = d ? d.pts.concat(c && c.uv && !c.close ? [c.uv] : []) : [];
      const world = d ? pts.map(w => on3(d, w)) : c && c.first ? [c.first.o] : [];
      const at = d ? d.at : c && c.first ? c.first.at : null; // the surface point under the first corner
      setGhost('sk' + JSON.stringify(world) + st.lift, world.length ? g => {
        if (world.length > 1) ghostSolid(g, linePreview({ pts: world, curve: st.sketch.pc === 'straight' ? 'straight' : st.sketch.pc, loop: world.length >= 3, th: 0.35, prof: 'round' }), ACCENT);
        ghostComp(g, { pts: world }, ACCENT);
        ghostStem(g, at, world[0]); // a stem down to the surface under a lifted outline
      } : null);
      if (!d) return hit ? ['Click the first corner of an outline', `it is drawn on the surface you start on${liftHint()}`] : [];
      if (c && c.close) return ['Click to close the outline', `${d.pts.length} corners`];
      return [`Click adds corner ${d.pts.length + 1}`, d.pts.length >= 3 ? 'click the first corner (or Enter) to close · right click takes back' : 'right click takes the last back'];
    }
    if (d.stage === 'pull') {
      const h = heightAt(d), spec = h ? specOf(d, [add3(on3(d, middle(d)), d.n, h)]) : null;
      setGhost('skp' + JSON.stringify(spec) + colour, spec ? g => ghostSolid(g, sweepPreview(spec), colour) : g => ghostComp(g, { pts: d.pts.map(w => on3(d, w)) }, ACCENT));
      return h ? [`Click to pull up ${fmtLen(h)} ${unitLabel()}`, `Enter: ${fmtLen(st.sketch.h)} ${unitLabel()} (the panel) · right click: back to the outline`] : ['Move along the outline\'s normal to set the height'];
    }
    // path stage
    const po = pathOn(hit), pp = po ? po.w : null, path = d.path.concat(pp ? [pp] : []), spec = specOf(d, path), ok = path.length >= 1; // a path of its start alone shows just the outline
    setGhost('skw' + JSON.stringify(spec) + colour + (po && st.lift ? po.on : ''), g => {
      if (po) ghostStem(g, po.on, po.w);
      if (ok) ghostSolid(g, sweepPreview(spec), colour);
      else ghostSolid(g, linePreview({ pts: d.pts.map(w => on3(d, w)), curve: d.fromFace ? 'straight' : (st.sketch.pc === 'straight' ? 'straight' : st.sketch.pc), loop: true, th: 0.35, prof: 'round' }), ACCENT);
      ghostComp(g, { pts: spec.path }, ACCENT);
    });
    return [pp ? `Click adds path point ${d.path.length + 2}` : 'Aim at a surface for the next path point', `Enter finishes · right click takes back${liftHint()}`];
  },
  primary() {
    const hit = cast({ holes: false }), d = D();
    if (!d || d.stage === 'outline') {
      const c = cornerAt(hit); if (!c) return;
      if (c.first) { const { u, v } = planeAxes(c.first.n); st.sketchDraft = { stage: 'outline', o: c.first.o, at: c.first.at, n: c.first.n, u, v, pts: [[0, 0]], on: c.first.on }; emit('ui'); return; }
      if (c.close) return this.close();
      const last = d.pts[d.pts.length - 1]; if (last && Math.abs(last[0] - c.uv[0]) < 1e-6 && Math.abs(last[1] - c.uv[1]) < 1e-6) return;
      d.pts.push(c.uv); emit('ui'); return;
    }
    if (d.stage === 'pull') { const h = heightAt(d); if (!h) return; return make(specOf(d, [add3(on3(d, middle(d)), d.n, h)]), h); }
    const pp = pathPointAt(hit); if (pp) { d.path.push(pp); emit('ui'); }
  },
  close() {
    const d = D(); if (!d || d.pts.length < 3) { emit('toast', 'An outline needs at least 3 corners'); return true; }
    d.stage = st.sketch.mode === 'path' ? 'path' : 'pull'; d.path = []; emit('ui'); return true;
  },
  // right click: take back a corner or path point, or the pull (back to the outline); with nothing drawn, delete
  secondary() { if (this.back()) return; const h = cast({ holes: true }); if (h && h.pid) delPart(h.pid); },
  back() {
    const d = D(); if (!d) return false;
    if (d.stage === 'path' && d.path.length) d.path.pop();
    else if (d.stage !== 'outline' && !d.fromFace) d.stage = 'outline';
    else if (d.stage !== 'outline') st.sketchDraft = null; // a face's path: nothing before it
    else { d.pts.pop(); if (!d.pts.length) st.sketchDraft = null; }
    emit('ui'); return true;
  },
  // Enter: close the outline; pull to the panel's height; finish the path
  finish() {
    const d = D(); if (!d) return false;
    if (d.stage === 'outline') return this.close();
    if (d.stage === 'pull') { const h = st.sketch.h * (st.hole ? -1 : 1); make(specOf(d, [add3(on3(d, middle(d)), d.n, h)]), h); return true; }
    if (!d.path.length) { emit('toast', 'Click at least one path point (or press E to go straight out)'); return true; }
    make(specOf(d, d.path)); return true;
  },
  cancel() { if (!D()) return false; st.sketchDraft = null; emit('ui'); emit('toast', 'Sketch dropped'); return true; },
  // E / Shift+E: lift what is being placed (shared.js). While drawing the outline its plane rises with the lift (the
  // outline stays flat in it); on the path, the next path point. No point is added.
  extrude(lower) {
    changeLift(lower);
    const d = D(); if (d && d.stage === 'outline' && d.at) d.o = lifted(d.at, d.n);
    return true;
  },
  // Alt+scroll in the pull stage: the panel's height
  scroll(dir) { st.sketch.h = r3(Math.max(0.2, st.sketch.h * scaleFactor(st.sketch.h, dir))); emit('ui'); }
};
