// place: placement logic shared by shape tools. spec() returns a fresh part spec for the active shape.
import { doc, ext, AX, matFromTo, rotOf, rotMat, matMul, matVec } from '../model.js';
import { st } from '../state.js';
import { axisIdx, placeCenter, surfaceAt, squareOf } from '../grid.js';
import { r3, fmtLen, unitLabel, sizePrinter, axisName } from '../units.js';
import { geoOf } from '../geom.js';
import { setGhost, ghostSolid } from '../view.js';
import { addPart, delPart, mirroredSpecs } from '../ops.js';
import { cast } from '../aim.js';
import { HOLE_RED, tiltMat, tiltTip } from './shared.js';

// text on a face that isn't flat on top: the turn about the face's normal n that makes the letters' up (-z of the
// part, through R) point as close to world up as the face allows
function uprightOn(n, R) {
  const up = [0, 1, 0], d = up[0] * n[0] + up[1] * n[1] + up[2] * n[2], want = up.map((v, i) => v - d * n[i]), L = Math.hypot(...want);
  if (L < 1e-3) return [1, 0, 0, 0, 1, 0, 0, 0, 1]; // the face looks straight up or down: any turn reads
  const w = want.map(v => v / L), now = matVec(R, [0, 0, -1]);
  const c = Math.max(-1, Math.min(1, now[0] * w[0] + now[1] * w[1] + now[2] * w[2])), x = [now[1] * w[2] - now[2] * w[1], now[2] * w[0] - now[0] * w[2], now[0] * w[1] - now[1] * w[0]];
  const s = x[0] * n[0] + x[1] * n[1] + x[2] * n[2], a = Math.atan2(s, c), C = Math.cos(a), S = Math.sin(a), t = 1 - C, [ux, uy, uz] = n;
  return [t * ux * ux + C, t * ux * uy - S * uz, t * ux * uz + S * uy, t * ux * uy + S * uz, t * uy * uy + C, t * uy * uz - S * ux, t * ux * uz - S * uy, t * uy * uz + S * ux, t * uz * uz + C];
}
// the readout for a spec: sizes (printer order) for sized shapes, diameters and length for round ones
function sizeText(spec, sz) {
  const u = unitLabel(), ax = spec.axis ? `, axis ${axisName(spec.axis)}` : '';
  if (Array.isArray(spec.s)) return `${fmtLen(sz[0])} × ${fmtLen(sz[1])} × ${fmtLen(sz[2])} ${u}` + (spec.e ? `, roundness ${spec.e}` : '');
  if (spec.type === 'text') return `"${spec.txt.split('\n')[0].slice(0, 16)}${spec.txt.length > 16 || spec.txt.includes('\n') ? '…' : ''}", letters ${fmtLen(spec.fs)} ${u} tall, ${fmtLen(spec.h)} ${u} thick`;
  if (spec.type === 'gear') return `${spec.n} teeth, module ${+(spec.d / (spec.n + 2)).toFixed(3)}, tip Ø${fmtLen(spec.d)} × ${fmtLen(spec.h)} ${u}${ax}`;
  if (spec.type === 'torus') return `Ø${fmtLen(spec.d)}, ring ${fmtLen(spec.t)} ${u}${ax}`;
  if (spec.type === 'cone') return `Ø${fmtLen(spec.d)} to Ø${fmtLen(spec.d2 || 0)} × ${fmtLen(spec.h)} ${u}${ax}`;
  return `${spec.type === 'prism' ? spec.sides + ' sides, ' : ''}Ø${fmtLen(spec.d)} × ${fmtLen(spec.h)} ${u}${ax}`;
}
// adjust(spec, hit, target): a last word on where it goes (the gear mesh helper), returning a line for the readout;
// kids(spec, up): holes placed with it (up = the way it stands out of the surface), attached to it
export function makePlaceTool({ id, name, hint, icon, spec: makeSpec, adjust, kids }) {
  return {
    id, name, hint, icon,
    castOpts: () => ({ holes: false }),
    aim(hit, target) {
      const spec = makeSpec();
      // round shapes placed on a wall point out of the wall
      if (hit && spec.axis === 'y' && !hit.floor) spec.axis = AX[axisIdx(hit.n)];
      if (!hit) { setGhost('', null); return []; }
      const sink = st.hole && !hit.floor, T = tiltMat();
      // text stands on any face it is put on, flat walls included (other shapes keep square to the axes there)
      let sf = st.follow ? surfaceAt(hit, target) : null;
      if (!sf && spec.type === 'text' && st.follow && !hit.floor && Math.abs(hit.n.y) < 0.999) sf = { pt: placeCenter(hit, [0, 0, 0], false), n: st.follow90 ? squareOf(hit.n.toArray()) : hit.n.toArray() };
      // at 90° only, every shape stands straight out of any face it is put on (a side wall, an underside) along its axis
      if (!sf && st.follow && st.follow90 && !hit.floor && hit.n.y < 0.999) sf = { pt: placeCenter(hit, [0, 0, 0], false), n: squareOf(hit.n.toArray()) };
      // the shape's own turn (a wedge turned with R) comes first, then the surface and the tilt; pivot 'centre' puts
      // the shape's centre where you aim instead of resting it on the face
      const own = spec.rot ? rotMat(spec.rot) : null, mid = st.pivot === 'centre';
      let up = hit.floor ? [0, 1, 0] : (() => { const k = axisIdx(hit.n), u = [0, 0, 0]; u[k] = Math.sign(hit.n.getComponent(k)) || 1; return u; })();
      if (sf) { // a curved side or slanted face: the shape stands square to it (its height along the surface normal), then tilts
        spec.axis = spec.axis && 'y'; let R = T ? matMul(T, matFromTo([0, 1, 0], sf.n)) : matFromTo([0, 1, 0], sf.n);
        if (spec.type === 'text') R = matMul(uprightOn(sf.n, R), R); // its lines read level, letters upright
        const h = ext({ ...spec, rot: undefined })[1]; up = matVec(R, [0, 1, 0]); if (own) R = matMul(R, own); spec.rot = rotOf(R); if (spec.rot.every(v => v === 0)) delete spec.rot; // straight up: no turn
        spec.p = sf.pt.map((v, i) => r3(v + (mid ? 0 : up[i] * (sink ? -h : h) / 2)));
      } else { // tilted: its bounding box rests on the face
        const R = T && own ? matMul(T, own) : T || own; if (R) spec.rot = rotOf(R); else delete spec.rot;
        spec.p = placeCenter(hit, mid ? [0, 0, 0] : ext(spec), sink);
      }
      spec.kind = st.hole ? 'hole' : 'solid'; spec.color = st.active; spec.parent = st.hole && target && target.kind === 'solid' ? target.id : null;
      const note = adjust ? adjust(spec, hit, target) : '';
      const extra = kids && !st.hole ? kids(spec, up) : [];
      st.aim = spec; st.aimKids = extra;
      const all = [spec, ...mirroredSpecs(spec)]; // the shape and, with symmetry on, its twins
      setGhost(JSON.stringify([all, extra]), g => { all.forEach(s => ghostSolid(g, geoOf(s), st.hole ? HOLE_RED : doc.palette[st.active])); extra.forEach(s => ghostSolid(g, geoOf(s), HOLE_RED, 0.6)); });
      const sz = sizePrinter(ext(spec));
      return [sizeText(spec, sz), note || (st.hole ? 'carves' : spec.wall ? `hollow, ${fmtLen(spec.wall)} ${unitLabel()} wall` : ''), tiltTip()];
    },
    primary() { if (st.aim) addPart(st.aim, st.aimKids || []); },
    secondary() { const h = cast({ holes: true }); if (h && h.pid) delPart(h.pid); }
  };
}
