// Scale picture (no hotbar slot: the Scale by two points button on a reference image): click two points on the picture
// that are a known length apart, then type that real length in the panel (ui.js applies it with scaleRef). Clicks land
// on the picture's plane, even where a part is in front of it.
import * as THREE from 'three';
import { doc, refFrame } from '../model.js';
import { st } from '../state.js';
import { fmtLen, unitLabel } from '../units.js';
import { setMeasLine, measLine } from '../view.js';
import { aimOnPlane } from '../aim.js';
import { emit } from '../events.js';

const V3 = THREE.Vector3;
const picture = () => st.refScale && (doc.refs || []).find(r => r.id === st.refScale.id);
// back to the tool that was active before
function leave() { const prev = st.refScale ? st.refScale.prev : 'select'; st.refScale = null; measLine.visible = false; st.tool = prev; emit('ui'); }
const onPicture = r => { const F = refFrame(r); return aimOnPlane(F.c, F.n); };

export default {
  id: 'refscale', name: 'Scale picture', hidden: true,
  hint: 'Click two points on the reference picture that you know the real distance between (the ends of a ruler, a part you can measure), then type that distance below and press Enter. The picture is scaled about the first point. Esc cancels.',
  icon: '<path d="M3 17L17 3l4 4L7 21z"/><path d="M7 13l2 2M10 10l2 2M13 7l2 2"/>',
  castOpts: () => ({ holes: false }),
  aim() {
    const r = picture(); if (!r) { leave(); return []; }
    const S = st.refScale, p = onPicture(r);
    if (S.pts.length === 1 && p) setMeasLine(new V3(...S.pts[0]), new V3(...p));
    if (S.pts.length === 2) { setMeasLine(new V3(...S.pts[0]), new V3(...S.pts[1])); return [`${fmtLen(S.len)} ${unitLabel()} on the picture now: type the real distance in the panel and press Enter`, 'Click again to measure afresh · Esc cancels']; }
    return [S.pts.length ? `Click the second point · ${p ? fmtLen(Math.hypot(...p.map((v, i) => v - S.pts[0][i]))) + ' ' + unitLabel() : ''}` : 'Click the first point of a distance you know on the picture', 'Esc cancels'];
  },
  primary() {
    const r = picture(); if (!r) return leave();
    const S = st.refScale, p = onPicture(r); if (!p) return;
    if (S.pts.length >= 2) S.pts = [];
    S.pts.push(p);
    if (S.pts.length === 2) { S.len = Math.hypot(...p.map((v, i) => v - S.pts[0][i])); if (S.len < 1e-3) { S.pts.pop(); return; } emit('refScaleReady'); }
    emit('ui');
  },
  secondary() { if (st.refScale && st.refScale.pts.length) { st.refScale.pts.pop(); emit('ui'); } },
  cancel() { leave(); return true; }
};
