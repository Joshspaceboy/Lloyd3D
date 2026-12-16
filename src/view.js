// view: the three.js scene built from the model. Plate, parts, holes, ghosts, cursor, grid patch.
// Reads the model and state; never changes the model.
import * as THREE from 'three';
import { doc, bbox, cuttersOf, blendPartners, matVec, images, refFrame, greys, pics, hiGreys, plateOffset, plateOf } from './model.js';
import { st, oc, prefs, PREFS_KEY } from './state.js';
import { geoOf, solidGeo, pruneCache, overhangGeo, thinGeo, cachedGeo } from './geom.js';
import { paintMesh, paintMore, surfaceGeo, surfaceSlotAt } from './paint.js';
import { MeshBVH, acceleratedRaycast } from 'three-mesh-bvh';
import { curGrid, snapPt, lastSnap, clearSnap } from './grid.js';
import { emit } from './events.js';

const V3 = THREE.Vector3;

export const canvas = document.getElementById('view');
// the renderer is made before the options load, so it reads the two that shape it (graphics card, smoothing) itself
const gfx = (() => { try { return JSON.parse(localStorage.getItem(PREFS_KEY) || 'null') || {}; } catch (e) { return {}; } })();
export const renderer = new THREE.WebGLRenderer({ canvas, antialias: gfx.aa !== false, alpha: true, logarithmicDepthBuffer: true, powerPreference: gfx.gpu === 'high' ? 'high-performance' : gfx.gpu === 'low' ? 'low-power' : 'default' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
// Options' resolution: fewer pixels drawn (0.5–1 of the screen's), for a smoother frame on a slow graphics card
export function applyRes() { renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2) * (prefs.res || 1)); renderer.setSize(canvas.clientWidth, canvas.clientHeight, false); }
export const gfxInfo = () => { const gl = renderer.getContext(), d = gl.getExtension('WEBGL_debug_renderer_info'); return { card: d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER), aa: gfx.aa !== false, gpu: gfx.gpu || 'auto' }; };
export const scene = new THREE.Scene();
export const persp = new THREE.PerspectiveCamera(70, 1, 0.05, 50000);
persp.rotation.order = 'YXZ';
export const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 20000);
scene.add(new THREE.HemisphereLight(0xf4efe6, 0x2a2e35, 1.15));
const sun = new THREE.DirectionalLight(0xffffff, 1.7); sun.position.set(0.5, 1, 0.75); scene.add(sun);
const fill = new THREE.DirectionalLight(0xcfe0ff, 0.55); fill.position.set(-0.7, 0.35, -0.5); scene.add(fill);

/* build plate: textured PEI look, sized from the model's bed (doc.bed) and coloured from prefs */
const bedGroup = new THREE.Group(); scene.add(bedGroup);
let bedKey = '';
function plateTexture(w, d, color) {
  const ppm = Math.max(1, Math.min(8, 4096 / Math.max(w, d))), W = Math.round(w * ppm), H = Math.round(d * ppm);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), base = new THREE.Color(color), dark = base.clone().multiplyScalar(0.77);
  const grd = g.createLinearGradient(0, 0, W, H); grd.addColorStop(0, '#' + base.getHexString()); grd.addColorStop(1, '#' + dark.getHexString());
  g.fillStyle = grd; g.fillRect(0, 0, W, H);
  let s = 12345; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < W * H / 70; i++) { g.fillStyle = rnd() > 0.5 ? 'rgba(255,220,160,.10)' : 'rgba(0,0,0,.12)'; g.fillRect(rnd() * W, rnd() * H, 2, 2); }
  // grid lines every mm (when there is room) and every 10 mm, measured from the bed centre
  const lines = (len, other, horiz) => {
    for (let mm = -Math.floor(len / 2); mm <= len / 2; mm++) {
      const major = mm % 10 === 0; if (!major && ppm < 3) continue;
      const pos = (len / 2 + mm) * ppm, wd = major ? 2 : 1; g.fillStyle = mm === 0 ? 'rgba(255,240,210,.35)' : major ? 'rgba(20,12,4,.42)' : 'rgba(20,12,4,.13)';
      if (horiz) g.fillRect(0, pos - wd / 2, other, wd); else g.fillRect(pos - wd / 2, 0, wd, other);
    }
  };
  lines(w, H, false); lines(d, W, true);
  g.strokeStyle = 'rgba(15,9,3,.8)'; g.lineWidth = 10; g.strokeRect(5, 5, W - 10, H - 10);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = renderer.capabilities.getMaxAnisotropy(); return tex;
}
/* the bird house round the plates (prefs.scene birdhouse), Nestwork's scene: an equirectangular picture of the inside
   of a wooden bird house, kept dim so it never pulls the eye: upright planks with their grain and a knot or two (the
   layers of growth), darker corners, a slatted roof, a floor of woven straw (the nest) and the round entrance hole, the
   only bright thing, with daylight and leaves beyond it. Drawn once and kept. */
let birdTex = null;
function birdhouse() {
  if (birdTex) return birdTex;
  const W = 2048, H = 1024, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  let s = 20261215; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
  const lat = d => H / 2 - d / 180 * H, top = lat(34), bot = lat(-24); // the wall band, by latitude
  // walls: planks of a few tones, seams, grain and knots
  const pw = W / 64; for (let i = 0; i < 64; i++) {
    const x = i * pw, t = 0.8 + rnd() * 0.25; g.fillStyle = `rgb(${Math.round(62 * t)},${Math.round(44 * t)},${Math.round(28 * t)})`; g.fillRect(x, top, pw + 1, bot - top);
    g.strokeStyle = 'rgba(232,192,122,.07)'; g.lineWidth = 1;
    for (let k = 0; k < 5; k++) { const gx = x + 4 + rnd() * (pw - 8), a = 1 + rnd() * 3, f = 0.01 + rnd() * 0.02; g.beginPath(); for (let y = top; y <= bot; y += 6) g.lineTo(gx + Math.sin(y * f) * a, y); g.stroke(); }
    if (rnd() < 0.18) { const kx = x + pw / 2, ky = top + rnd() * (bot - top); for (let r = 2; r < 12; r += 2.5) { g.strokeStyle = `rgba(20,12,6,${0.35 - r / 50})`; g.beginPath(); g.ellipse(kx, ky, r * 0.7, r * 1.6, 0, 0, Math.PI * 2); g.stroke(); } }
    g.fillStyle = 'rgba(14,9,5,.75)'; g.fillRect(x, top, 2, bot - top);
  }
  // the four corners of the box, in shadow
  for (const u of [0.125, 0.375, 0.625, 0.875]) { const gr = g.createLinearGradient(u * W - 90, 0, u * W + 90, 0); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, 'rgba(8,5,2,.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(u * W - 90, top, 180, bot - top); }
  // the roof: dark slats
  g.fillStyle = '#1a120b'; g.fillRect(0, 0, W, top);
  for (let y = top - 22; y > 0; y -= 24) { g.fillStyle = 'rgba(232,192,122,.04)'; g.fillRect(0, y, W, 2); g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, y + 2, W, 3); }
  // the floor: woven straw on dark ground
  g.fillStyle = '#1d140c'; g.fillRect(0, bot, W, H - bot);
  for (let i = 0; i < 900; i++) {
    const x = rnd() * W, y = bot + rnd() * (H - bot), l = 30 + rnd() * 90, a = rnd() * Math.PI, bend = (rnd() - 0.5) * 40;
    g.strokeStyle = `rgba(${200 + rnd() * 40 | 0},${160 + rnd() * 40 | 0},${90 + rnd() * 30 | 0},${0.06 + rnd() * 0.14})`; g.lineWidth = 1 + rnd() * 1.5;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l / 2 + bend, y + Math.sin(a) * l / 6 + bend / 4, x + Math.cos(a) * l, y + Math.sin(a) * l / 3); g.stroke();
  }
  const edge = g.createLinearGradient(0, bot - 30, 0, bot + 40); edge.addColorStop(0, 'rgba(0,0,0,0)'); edge.addColorStop(0.5, 'rgba(6,4,2,.6)'); edge.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = edge; g.fillRect(0, bot - 30, W, 70);
  // the entrance hole, a little to the side of straight ahead and above: daylight and leaves, a pale rim, light on the wall
  const hx = W * 0.31, hy = lat(16), hr = 64;
  const spill = g.createRadialGradient(hx, hy, hr, hx, hy, hr * 5); spill.addColorStop(0, 'rgba(255,214,150,.20)'); spill.addColorStop(1, 'rgba(255,214,150,0)'); g.fillStyle = spill; g.fillRect(hx - hr * 5, hy - hr * 5, hr * 10, hr * 10);
  g.save(); g.beginPath(); g.arc(hx, hy, hr, 0, Math.PI * 2); g.clip();
  const sky = g.createLinearGradient(0, hy - hr, 0, hy + hr); sky.addColorStop(0, '#cfe6f2'); sky.addColorStop(0.6, '#e9f2e6'); sky.addColorStop(1, '#9fbf83'); g.fillStyle = sky; g.fillRect(hx - hr, hy - hr, hr * 2, hr * 2);
  for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(${70 + rnd() * 40 | 0},${110 + rnd() * 50 | 0},${50 + rnd() * 30 | 0},.55)`; g.beginPath(); g.ellipse(hx - hr + rnd() * hr * 2, hy + hr * 0.2 + rnd() * hr, 6 + rnd() * 10, 3 + rnd() * 5, rnd() * Math.PI, 0, Math.PI * 2); g.fill(); }
  g.restore();
  for (let r = hr; r < hr + 9; r += 1.5) { g.strokeStyle = `rgba(214,180,120,${0.5 - (r - hr) / 22})`; g.lineWidth = 1.5; g.beginPath(); g.arc(hx, hy, r, 0, Math.PI * 2); g.stroke(); } // end grain, in rings
  // dim it all a touch toward the roof and floor
  const v = g.createLinearGradient(0, 0, 0, H); v.addColorStop(0, 'rgba(0,0,0,.45)'); v.addColorStop(0.4, 'rgba(0,0,0,0)'); v.addColorStop(0.62, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.5)'); g.fillStyle = v; g.fillRect(0, 0, W, H);
  birdTex = new THREE.CanvasTexture(c); birdTex.mapping = THREE.EquirectangularReflectionMapping; birdTex.colorSpace = THREE.SRGBColorSpace; return birdTex;
}
// a plate's number, on the floor in front of its left corner
function plateLabel(n, on) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  g.fillStyle = on ? 'rgba(255,186,90,.95)' : 'rgba(200,210,225,.75)'; g.beginPath(); g.arc(64, 64, 58, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#16181c'; g.font = 'bold 84px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), 64, 70);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// the centre of the plate being worked on (world mm): build walls, the symmetry plane and the section frame sit on it
export const plateCentre = () => plateOffset(st.plate);
// for the checks: which plates are drawn, and which parts can be aimed at
export const sceneBg = () => !scene.background ? null : scene.background.isTexture ? 'birdhouse' : '#' + scene.background.getHexString();
export const platesShown = () => bedGroup.children.filter(o => o.userData.plate).map(o => o.userData.plateNo);
export const aimableIds = () => [...new Set(pickables.map(m => m.userData.pid))];
// rebuilds the plates (one per doc.plates, laid out round the first; only the one worked on with st.platesOnly), their
// build volumes, numbers and the axis arrows when the bed size, the plates or view prefs change
function buildBed() {
  const [w, d, h] = doc.bed, key = JSON.stringify([w, d, h, prefs.plateColor, doc.plates, st.plate, st.platesOnly]);
  scene.background = prefs.scene === 'birdhouse' ? birdhouse() : prefs.scene === 'colour' && prefs.bg ? new THREE.Color(prefs.bg) : null; // studio: the page's own gradient shows through
  if (key !== bedKey) {
    bedKey = key;
    for (const o of [...bedGroup.children]) { bedGroup.remove(o); o.traverse(m => { if (m.geometry) m.geometry.dispose(); if (m.material) { if (m.material.map && !m.material.map.userData.shared) m.material.map.dispose(); m.material.dispose(); } }); }
    if (plateTex) plateTex.dispose(); plateTex = plateTexture(w, d, prefs.plateColor); plateTex.userData.shared = true;
    for (let i = 0; i < doc.plates; i++) {
      if (st.platesOnly && i !== st.plate) continue;
      const o = plateOffset(i), on = i === st.plate, many = doc.plates > 1;
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.92, metalness: 0.15 }));
      plate.rotation.x = -Math.PI / 2; plate.position.set(o[0], -0.02, o[2]); plate.userData.plate = true; plate.userData.plateNo = i; bedGroup.add(plate);
      const vol = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(w, h, d)), new THREE.LineBasicMaterial({ color: on && many ? 0xffba5a : 0x8a95a5, transparent: true, opacity: on && many ? 0.32 : 0.18 }));
      vol.position.set(o[0], h / 2, o[2]); bedGroup.add(vol);
      if (many) { const s = Math.max(12, Math.min(w, d) * 0.08), lab = new THREE.Mesh(new THREE.PlaneGeometry(s, s), new THREE.MeshBasicMaterial({ map: plateLabel(i + 1, on), transparent: true, depthWrite: false }));
        lab.rotation.x = -Math.PI / 2; lab.position.set(o[0] - w / 2 + s * 0.6, 0.05, o[2] + d / 2 + s * 0.75); lab.raycast = () => {}; bedGroup.add(lab); }
      if (on) [[1, 0, 0, 0xe5533d], [0, 0, -1, 0x4fbf6a], [0, 1, 0, 0x4a8cff]].forEach(([x, y, z, c]) => bedGroup.add(new THREE.ArrowHelper(new V3(x, y, z), new V3(o[0] - w / 2, 0.1, o[2] + d / 2), 24, c, 5, 3)));
    }
  }
  bedGroup.children.forEach(o => { if (o.userData.plate) o.visible = prefs.showPlate; });
}
let plateTex = null;

/* materials */
const solidMats = [];
export function matFor(i) {
  if (!solidMats[i]) solidMats[i] = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.02, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  solidMats[i].color.set(doc.palette[i] || '#999999'); return solidMats[i];
}
// show a slot colour on the parts while the mixer is being dragged (the model changes on release)
export function previewSlot(i, hex) { if (solidMats[i]) solidMats[i].color.set(hex); }
// painted parts: one material colouring each triangle from its slot (vertex colours)
const paintMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.02, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
// painted surfaces are kept (paint.js), so a stroke in progress only works near its newest piece (paintLive)
const painted = new Map();     // part id -> { key, S (the painted surface), geo, n (layers painted), pts (points of the last) }
const paintMeshes = new Map(); // part id -> its drawn painted mesh
// image patterns also hang on their picture being decoded and on the palette (the picture is matched to slot colours)
const paintKey = (p, c) => c.key + JSON.stringify([p.paint, p.color, p.paint.some(L => L.pat && L.pat.img) ? [p.paint.map(L => L.pat && L.pat.img ? pics.has(L.pat.img) : 0), doc.palette] : 0]);
/* vertex colours from a slot per triangle. Written into the geometry's colour buffer in place when it has one (and
   only when the palette or the slots changed): replacing the attribute instead would leave the old one's buffer on
   the graphics card, and doing that on every redraw filled graphics memory until the browser's GPU process crashed. */
function writeColours(geo, slots) {
  const pal = doc.palette.join(), a = geo.getAttribute('color');
  if (a && a.count === slots.length * 3 && geo.userData.colFor === pal && geo.userData.colSlots === slots) return;
  const rgb = doc.palette.map(h => { const C = new THREE.Color(h || '#999999'); return [C.r, C.g, C.b]; });
  const col = a && a.count === slots.length * 3 ? a.array : new Float32Array(slots.length * 9);
  for (let i = 0; i < slots.length; i++) { const c = rgb[slots[i]] || [0.6, 0.6, 0.6]; for (let j = 0; j < 9; j += 3) { col[i * 9 + j] = c[0]; col[i * 9 + j + 1] = c[1]; col[i * 9 + j + 2] = c[2]; } }
  if (a && a.array === col) a.needsUpdate = true; else geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.userData.colFor = pal; geo.userData.colSlots = slots;
}
// a painted surface's colours (its slots change in place while painting, so always rewrite them when asked)
function colourGeo(e, force = true) { if (force) delete e.geo.userData.colSlots; writeColours(e.geo, e.S.col); }
function paintedOf(p, c) {
  const key = paintKey(p, c), old = painted.get(p.id);
  if (old && old.key === key) { colourGeo(old, false); return old; } // only redone if the palette changed
  if (old) old.geo.dispose();
  const r = paintMesh(c.geo, p, c.slots, { pics, palette: doc.palette }), last = p.paint.at(-1), e = { key, S: r.surface, geo: r.geo, n: p.paint.length, pts: last.pts ? last.pts.length : 0 };
  colourGeo(e); painted.set(p.id, e); return e;
}
// a brush or spray stroke on part pid grew: split and recolour near its newest points only
export function paintLive(pid) {
  const p = doc.parts.find(q => q.id === pid), c = cachedGeo(pid), e = painted.get(pid), mesh = paintMeshes.get(pid), L = p && p.paint && p.paint.at(-1);
  if (!p || !c || !L || !L.pts) return;
  if (!e || !mesh || !e.key.startsWith(c.key) || !(e.n === p.paint.length - 1 || (e.n === p.paint.length && e.pts <= L.pts.length))) return rebuild(); // first paint on this part
  paintMore(e.S, L, e.n === p.paint.length ? e.pts : 0);
  e.n = p.paint.length; e.pts = L.pts.length; e.key = paintKey(p, c);
  e.geo.dispose(); e.geo = surfaceGeo(e.S); colourGeo(e); mesh.geometry = e.geo;
}
// the slots a painted part shows (tests and the inspector)
export const paintedSlots = pid => { const e = painted.get(pid); return e ? [...new Set(e.S.col)].sort((a, b) => a - b) : []; };
// the slot of the painted triangle whose middle is nearest world point w (for checks)
export const paintedSlotNear = (pid, w) => {
  const e = painted.get(pid); if (!e) return null; let best = -1, bd = Infinity;
  e.S.T.forEach((t, i) => { const d = Math.hypot(...[0, 1, 2].map(j => (e.S.W[t[0]][j] + e.S.W[t[1]][j] + e.S.W[t[2]][j]) / 3 - w[j])); if (d < bd) { bd = d; best = i; } });
  return e.S.col[best];
};
// the filament slot under a hit (fi = triangle of the part's unpainted surface, w = world point), for the colour picker
export function slotAt(pid, fi, w) {
  const e = painted.get(pid), p = doc.parts.find(q => q.id === pid); if (!p) return null;
  const s = e && p.paint && fi != null && w ? surfaceSlotAt(e.S, fi, w) : null; if (s != null) return s;
  const c = cachedGeo(pid); return c && c.slots && fi != null ? c.slots[fi] ?? p.color : p.color; // an imported mesh's own colours
}
// an imported mesh's colours on its cut surface (vertex colours from the slots), redone only when the palette or the
// slots change (moving it keeps both)
function colourSlots(c) { writeColours(c.geo, c.slots); }
const edgeMat = new THREE.LineBasicMaterial({ color: 0x0b0c0e, transparent: true, opacity: 0.55 });
const holeMat = new THREE.MeshBasicMaterial({ color: 0xff5a4e, transparent: true, opacity: 0.16, depthWrite: false });
const holeEdge = new THREE.LineBasicMaterial({ color: 0xff8a7a, transparent: true, opacity: 0.85 });
const ovhMat = new THREE.MeshBasicMaterial({ color: 0xff2e4d, transparent: true, opacity: 0.8, side: THREE.DoubleSide });

/* parts */
const model = new THREE.Group(); scene.add(model);
export let pickables = [];    // meshes the aim ray can hit; userData.pid = part id, userData.hole = true for hole ghosts
export let overhangCount = 0; // red triangles when the overhang check is on
// the thin-wall check (st.thin): parts with walls under two printed lines (prefs.line) { id, min (mm), count }, and
// parts left out because their fur prints as loops or bridges (thin on purpose)
export let thinParts = [], thinSkipped = 0;
const thinMat = new THREE.MeshBasicMaterial({ color: 0xffb21f, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
const furStrands = p => (p.tex || []).some(L => L.type === 'fur' && L.method && L.method !== 'tufts');
export let modelVersion = 0;  // goes up on every rebuild (walk.js rebuilds its collider when it changes)
const holeViews = new Map(); // hole id -> [mesh, outline]; meshes stay aimable while invisible
let revealKey = null;
// draw hole outlines: all of them when st.showHoles, otherwise only the ids given (aimed at or selected)
export function revealHoles(ids) {
  const key = st.showHoles ? 'all' : [...ids].sort().join(','); if (key === revealKey) return; revealKey = key;
  holeViews.forEach((objs, id) => objs.forEach(o => { o.visible = st.showHoles || ids.has(id); }));
}
export const holeOutlineVisible = id => { const v = holeViews.get(id); return !!(v && v[0].visible); };
export function rebuild() {
  for (const o of [...model.children]) { model.remove(o); if (o.userData.own) o.geometry.dispose(); }
  pickables = []; overhangCount = 0; thinParts = []; thinSkipped = 0; holeViews.clear(); revealKey = null; modelVersion++;
  const holes = doc.parts.filter(p => p.kind === 'hole'), solidBoxes = doc.parts.filter(p => p.kind === 'solid').map(bbox);
  pruneCache(new Set(doc.parts.filter(p => p.kind === 'solid').map(p => p.id)));
  for (const [id, e] of [...painted]) { const p = doc.parts.find(q => q.id === id); if (!p || !p.paint || !p.paint.length) { e.geo.dispose(); painted.delete(id); } }
  paintMeshes.clear();
  for (const p of doc.parts) {
    if (p.hidden) continue; // hidden parts are not drawn or aimable (hidden holes still cut)
    if (st.platesOnly && doc.plates > 1 && plateOf(p) !== st.plate) continue; // another plate's, while only this plate shows
    if (p.kind === 'solid') {
      // a smooth blend waits while something is being dragged or scaled (it takes a moment to work out): sharp seams
      // until you let go
      if (p.tex) wantGreys(p);
      if (p.type === 'litho' && p.img && !hiGreys.has(p.img)) decodeHi(p.img);
      if (p.paint) for (const L of p.paint) if (L.pat && L.pat.img) wantPic(L.pat.img);
      const c = solidGeo(p, cuttersOf(p, holes), st.drag || st.scaling ? [] : blendPartners(p, holes), st.texLight, true), pe = p.paint && p.paint.length ? paintedOf(p, c) : null;
      // the aim always hits the unpainted surface (searched with a bounding-volume tree); a painted part draws its
      // painted surface on top, which can then change while you paint without the aim needing a new tree
      if (c.slots && !pe) colourSlots(c); // an imported mesh drawn in its own colours
      const pk = new THREE.Mesh(c.geo, c.slots && !pe ? paintMat : matFor(p.color));
      if (!c.geo.boundsTree) c.geo.boundsTree = new MeshBVH(c.geo, { indirect: true }); else if (c.moved) c.geo.boundsTree.refit(); c.moved = false; pk.raycast = acceleratedRaycast; pk.userData.pid = p.id; pickables.push(pk); model.add(pk);
      if (pe) { pk.visible = false; const m = new THREE.Mesh(pe.geo, paintMat); m.raycast = () => {}; model.add(m); paintMeshes.set(p.id, m); }
      if (st.section.on) { const cap = new THREE.Mesh(c.geo, capMat); cap.raycast = () => {}; cap.userData.cap = true; model.add(cap); } // the section view's cut face
      const e = new THREE.LineSegments(c.edges, edgeMat); e.raycast = () => {}; model.add(e);
      if (st.overhang) { const og = overhangGeo(c.geo, solidBoxes); if (og) { overhangCount += og.attributes.position.count / 3; const om = new THREE.Mesh(og, ovhMat); om.userData.own = true; om.raycast = () => {}; model.add(om); } }
      if (st.thin && !(st.drag || st.scaling)) { // waits while something is dragged (it takes a moment on a big surface)
        if (furStrands(p)) thinSkipped++;
        else { const r = thinGeo(c.geo, 2 * prefs.line); if (r.count) { thinParts.push({ id: p.id, min: r.min, count: r.count }); const tm = new THREE.Mesh(r.geo, thinMat); tm.raycast = () => {}; model.add(tm); } } // r.geo is kept with the part's surface: not own
      }
    } else {
      // a hole only cuts; its outline is drawn when shown always, aimed at or selected (see revealHoles)
      const g = geoOf(p); const m = new THREE.Mesh(g, holeMat); m.userData = { pid: p.id, own: true, hole: true }; m.renderOrder = 2; model.add(m); pickables.push(m);
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(g, 25), holeEdge); e.userData.own = true; e.raycast = () => {}; model.add(e);
      holeViews.set(p.id, [m, e]);
    }
  }
  buildBed();
  applySection();
  invalidateGhost();
}

/* ghost: see-through preview of the pending action. Rebuilt only when its key changes. */
const ghost = new THREE.Group(); scene.add(ghost);
export const ghostShown = () => ghost.children.length; // how many pieces the ghost has (tests)
let ghostKey = '';
export function invalidateGhost() { ghostKey = ''; }
export function setGhost(key, make) {
  if (key === ghostKey) return; ghostKey = key;
  for (const o of [...ghost.children]) { ghost.remove(o); o.geometry.dispose(); o.material.dispose(); }
  if (make) make(ghost);
}
export function ghostSolid(g, geo, color, opacity = 0.3) {
  g.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false })));
  g.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.95, depthTest: false })));
}
export function ghostBox(g, bb, color) {
  const geo = new THREE.BoxGeometry(...bb.max.map((v, i) => v - bb.min[i] + 0.05 * st.scale));
  geo.translate(...bb.min.map((v, i) => (v + bb.max[i]) / 2));
  g.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true }))); geo.dispose();
}
// a component (from compPts): a face is filled and outlined with its corners as dots, an edge is a line,
// a corner a dot, a cylinder side two rings
export function ghostComp(g, q, color) {
  const V = q.pts.map(w => new V3(...w)), lineMat = () => new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true });
  const dots = pts => { const o = new THREE.Points(new THREE.BufferGeometry().setFromPoints(pts), new THREE.PointsMaterial({ color, size: 9, sizeAttenuation: false, depthTest: false, transparent: true })); o.renderOrder = 12; g.add(o); };
  if (q.side) { const h = V.length / 2; [V.slice(0, h), V.slice(h)].forEach(r => { const o = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(r), lineMat()); o.renderOrder = 12; g.add(o); }); return; }
  if (q.loop) {
    const pos = []; for (let i = 1; i + 1 < V.length; i++) [V[0], V[i], V[i + 1]].forEach(v => pos.push(v.x, v.y, v.z));
    const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const fill = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }));
    // lifted a hair off the face (polygon offset doesn't work with the logarithmic depth buffer), so it doesn't flicker
    if (q.n) fill.position.set(...q.n.map(v => v * (st.view === 'fly' ? 0.03 * st.scale : oc.mpp * 0.6)));
    fill.renderOrder = 11; g.add(fill);
    const o = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(V), lineMat()); o.renderOrder = 12; g.add(o);
    if (V.length <= 16) dots(V); return;
  }
  if (V.length === 2) { const o = new THREE.Line(new THREE.BufferGeometry().setFromPoints(V), lineMat()); o.renderOrder = 12; g.add(o); }
  dots(V);
}
// a flat ring of radius r at a point, facing along n (the brush and spray outline)
export function ghostRing(g, at, n, r, color) {
  const pts = []; for (let i = 0; i <= 48; i++) { const a = i / 48 * Math.PI * 2; pts.push(new V3(Math.cos(a) * r, Math.sin(a) * r, 0)); }
  const o = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true }));
  o.position.set(...at); o.quaternion.setFromUnitVectors(new V3(0, 0, 1), new V3(...n).normalize()); o.renderOrder = 12; g.add(o);
}
export function ghostEdges(g, edges, color) { g.add(new THREE.LineSegments(edges.clone(), new THREE.LineBasicMaterial({ color, depthTest: false }))); }

/* cursor ring and local snap-grid patch on the aimed face */
const cursor = new THREE.Mesh(new THREE.RingGeometry(0.55, 1, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, side: THREE.DoubleSide }));
cursor.renderOrder = 10; scene.add(cursor);
const gpatch = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xfff3dc, transparent: true, opacity: 0.35, depthTest: false }));
gpatch.renderOrder = 9; scene.add(gpatch);
let gridKey = '';
export function invalidateGrid() { gridKey = ''; }
function buildPatch(step) {
  const N = 6, L = N * step, pts = [];
  for (let i = -N; i <= N; i++) { pts.push(i * step, -L, 0, i * step, L, 0, -L, i * step, 0, L, i * step, 0); }
  gpatch.geometry.dispose(); gpatch.geometry = new THREE.BufferGeometry(); gpatch.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
}
const qz = new V3(0, 0, 1);
// shows the cursor and grid patch at the hit; returns the snapped point, or null with no hit
export function showAimMarker(hit) {
  if (!hit) { cursor.visible = false; gpatch.visible = false; return null; }
  const unitPx = st.view === 'fly' ? st.scale : oc.mpp * 6;
  const tilted = hit.nn && Math.max(Math.abs(hit.nn.x), Math.abs(hit.nn.y), Math.abs(hit.nn.z)) < 0.9999;
  if (tilted) clearSnap();
  const sp = tilted ? hit.point.toArray() : snapPt(hit.point, hit.n);
  cursor.visible = true; cursor.position.set(...sp).addScaledVector(hit.n, 0.02 * unitPx);
  // on a curved or slanted surface the ring lies on the surface and the square grid patch is left out
  cursor.quaternion.setFromUnitVectors(qz, tilted ? hit.nn : hit.n); cursor.scale.setScalar((st.view === 'fly' ? 1.4 * st.scale : oc.mpp * 7) * (lastSnap ? 1.6 : 1));
  cursor.material.color.set(lastSnap ? 0xff7a1a : 0xffffff); // orange ring = snapped to a part feature
  const step = curGrid(), gk = step + '|' + st.snap;
  if (gk !== gridKey) { gridKey = gk; buildPatch(step); }
  gpatch.visible = st.snap && !tilted; gpatch.position.copy(cursor.position); gpatch.quaternion.copy(cursor.quaternion);
  return sp;
}

/* selection outlines: accent boxes around selected parts (keyed so they rebuild only on change) */
const selGroup = new THREE.Group(); scene.add(selGroup);
let selKey = '';
export function showSelection(boxes, key) {
  if (key === selKey) return; selKey = key;
  for (const o of [...selGroup.children]) { selGroup.remove(o); o.geometry.dispose(); o.material.dispose(); }
  boxes.forEach(bb => ghostBox(selGroup, bb, 0xffb070));
}
// selected components (list of compPts results)
const compGroup = new THREE.Group(); scene.add(compGroup);
let compKeyNow = '';
export function showComps(list, key) {
  if (key === compKeyNow) return; compKeyNow = key;
  for (const o of [...compGroup.children]) { compGroup.remove(o); o.geometry.dispose(); o.material.dispose(); }
  list.forEach(q => ghostComp(compGroup, q, 0xffb070));
}

/* gizmo: three arrows along printer X (red), Y (green) and Z (blue). handle.userData.dir = world direction. */
export const gizmo = new THREE.Group(); gizmo.visible = false; scene.add(gizmo);
const gizmoPick = [];
[['x', [1, 0, 0], 0xe5533d], ['y', [0, 0, -1], 0x4fbf6a], ['z', [0, 1, 0], 0x4a8cff]].forEach(([key, d, color]) => {
  const dir = new V3(...d), q = new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), dir), h = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.8, 12).translate(0, 0.4, 0), mat);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.22, 20).translate(0, 0.91, 0), mat);
  const pick = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 1.05, 8).translate(0, 0.52, 0), new THREE.MeshBasicMaterial({ visible: false }));
  [shaft, tip, pick].forEach(m => { m.renderOrder = 20; h.add(m); });
  h.quaternion.copy(q); h.userData = { key, dir, mat, color }; pick.userData = { gizmo: h };
  gizmo.add(h); gizmoPick.push(pick);
});
// rotate plates: one flat square per axis, sitting between the other two arrows; click = quarter turn
[['rx', 0, [0, 0.5, -0.5], 0xe5533d], ['rz', 1, [0.5, 0, -0.5], 0x4a8cff], ['ry', 2, [0.5, 0.5, 0], 0x4fbf6a]].forEach(([key, a, pos, color]) => {
  const mat = new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.75, side: THREE.DoubleSide });
  const geo = new THREE.PlaneGeometry(0.2, 0.2); if (a === 0) geo.rotateY(Math.PI / 2); else if (a === 1) geo.rotateX(-Math.PI / 2);
  const plate = new THREE.Mesh(geo, mat); plate.position.set(...pos); plate.renderOrder = 21;
  const dir = new V3(); dir.setComponent(a, 1);
  plate.userData = { key, dir, mat, color, kind: 'rot', axis: a, gizmo: plate };
  gizmo.add(plate); gizmoPick.push(plate);
});
export const gizmoPickables = () => gizmo.visible ? gizmoPick.filter(m => m.visible) : [];
// rot = show the rotate plates (parts only; components just move)
export function placeGizmo(center, size, rot = true) { if (!center) { gizmo.visible = false; return; } gizmo.visible = true; gizmo.children.forEach(h => { if (h.userData.kind === 'rot') h.visible = rot; }); gizmo.position.set(...center); gizmo.scale.setScalar(size); gizmo.updateMatrixWorld(true); }
export function highlightGizmo(key) { gizmo.children.forEach(h => h.userData.mat.color.set(h.userData.key === key ? 0xffffff : h.userData.color)); }

/* scale handles (Scale tool): a cube on the middle of each face of the selection's box (coloured by axis like the
   arrows; drag to stretch along it) and a white cube on each corner (drag to scale evenly).
   handle.userData = { key, k (axis of the box), sg (side), corner ([±1, ±1, ±1] or null) } */
export const handles = new THREE.Group(); handles.visible = false; scene.add(handles);
{
  const cube = new THREE.BoxGeometry(1, 1, 1), AXC = [0xe5533d, 0x4a8cff, 0x4fbf6a];
  const add = (key, color, data) => { const mat = new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true }), m = new THREE.Mesh(cube, mat); m.renderOrder = 22; m.userData = { key, color, mat, ...data }; handles.add(m); };
  for (let k = 0; k < 3; k++) for (const sg of [-1, 1]) add(`f${k}${sg}`, AXC[k], { k, sg, corner: null });
  for (let i = 0; i < 8; i++) add(`c${i}`, 0xf2f2f2, { k: null, sg: 0, corner: [i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1] });
}
// where a handle sits for frame F (model.boxFrame)
export const handlePoint = (F, u) => matVec(F.R, u.corner ? u.corner.map((s, i) => s * F.e[i]) : [0, 1, 2].map(i => i === u.k ? u.sg * F.e[i] : 0)).map((v, i) => v + F.c[i]);
export function placeHandles(F, size) {
  if (!F) { handles.visible = false; return; }
  handles.visible = true; const R = F.R, q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().set(R[0], R[1], R[2], 0, R[3], R[4], R[5], 0, R[6], R[7], R[8], 0, 0, 0, 0, 1));
  for (const h of handles.children) { h.position.set(...handlePoint(F, h.userData)); h.quaternion.copy(q); h.scale.setScalar(size * (h.userData.corner ? 0.075 : 0.09)); }
  handles.updateMatrixWorld(true);
}
export function highlightHandle(key) { handles.children.forEach(h => h.userData.mat.color.set(h.userData.key === key ? 0xffb070 : h.userData.color)); }

/* symmetry lines: a line across the bed and a faint wall for each active mirror plane */
const symGroup = new THREE.Group(); scene.add(symGroup);
let symKey = '';
export function showSymmetry() {
  const s = st.sym, [w, d, h] = doc.bed, o = plateCentre(), key = JSON.stringify([s, w, d, h, o]); if (key === symKey) return; symKey = key;
  for (const o of [...symGroup.children]) { symGroup.remove(o); o.geometry.dispose(); o.material.dispose(); }
  const add = (x0, z0, x1, z1) => {
    const pts = [new V3(x0, 0.08, z0), new V3(x1, 0.08, z1)];
    symGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xd46cff, depthTest: false, transparent: true })));
    const len = Math.hypot(x1 - x0, z1 - z0), wall = new THREE.Mesh(new THREE.PlaneGeometry(len, h), new THREE.MeshBasicMaterial({ color: 0xd46cff, transparent: true, opacity: 0.05, side: THREE.DoubleSide, depthWrite: false }));
    wall.position.set((x0 + x1) / 2, h / 2, (z0 + z1) / 2); if (x0 === x1) wall.rotation.y = Math.PI / 2; wall.raycast = () => {}; symGroup.add(wall);
  };
  if (s.x) add(s.c[0], o[2] - d / 2, s.c[0], o[2] + d / 2);
  if (s.y) add(o[0] - w / 2, s.c[1], o[0] + w / 2, s.c[1]);
}

/* build walls (st.walls): see-through vertical walls with a grid, to build against; the aim lands on them (aim.js)
   but they are not part of the model */
const wallGroup = new THREE.Group(); scene.add(wallGroup);
let wallKey = '';
export function showWalls() {
  const s = st.walls, [w, d, h] = doc.bed, o = plateCentre(), key = JSON.stringify([s, w, d, h, o]); if (key === wallKey) return; wallKey = key;
  for (const o of [...wallGroup.children]) { wallGroup.remove(o); o.traverse(m => { if (m.geometry) m.geometry.dispose(); if (m.material) m.material.dispose(); }); }
  const add = (len, at, along) => { // along: 'x' runs left-right (plane z = at), 'z' runs front-back (plane x = at)
    const g = new THREE.Group(), mesh = new THREE.Mesh(new THREE.PlaneGeometry(len, h), new THREE.MeshBasicMaterial({ color: 0x7fb6ff, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false }));
    mesh.raycast = () => {}; g.add(mesh);
    const lines = []; // a square grid, a line every 10 mm (1 cm): upright lines from the bed centre out, level lines from the plate up
    for (let u = -Math.floor(len / 20) * 10; u <= len / 2 + 1e-6; u += 10) lines.push(new V3(u, -h / 2, 0), new V3(u, h / 2, 0));
    for (let v = 0; v <= h + 1e-6; v += 10) lines.push(new V3(-len / 2, v - h / 2, 0), new V3(len / 2, v - h / 2, 0));
    g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(lines), new THREE.LineBasicMaterial({ color: 0x7fb6ff, transparent: true, opacity: 0.35, depthWrite: false })));
    if (along === 'x') g.position.set(o[0], h / 2, at); else { g.position.set(at, h / 2, o[2]); g.rotation.y = Math.PI / 2; }
    g.children.forEach(o => { o.raycast = () => {}; }); wallGroup.add(g);
  };
  // printer Y is world -z
  if (s.x) add(w, -s.xAt, 'x');
  if (s.y) add(d, s.yAt, 'z');
  wallGroup.children.forEach(g => g.children.forEach(o => { o.userData.wall = true; }));
}
// where the ray (three.js Ray) first meets an active build wall inside the bed: { point, n (facing the ray's start),
// distance } or null
export function wallHit(R) {
  const s = st.walls, [w, d, h] = doc.bed, o = plateCentre(); let best = null;
  const test = (n, c, k, half) => { // plane: n · p = c; the wall runs along world axis k for half either side of the centre
    const den = n.dot(R.direction); if (Math.abs(den) < 1e-9) return;
    const t = (c - n.dot(R.origin)) / den; if (t <= 0) return;
    const p = R.origin.clone().addScaledVector(R.direction, t);
    if (p.y < 0 || p.y > h || Math.abs(p.getComponent(k) - o[k]) > half + 1e-6) return;
    if (!best || t < best.distance) best = { point: p, n: den < 0 ? n.clone() : n.clone().negate(), distance: t };
  };
  if (s.x) test(new V3(0, 0, 1), -s.xAt, 0, w / 2);
  if (s.y) test(new V3(1, 0, 0), s.yAt, 2, d / 2);
  return best;
}

/* picture textures: each picture decoded to grey once (model.greys), at most 512 pixels across; see-through pixels
   count as black (low). The part draws without that layer until it is ready, then everything redraws. */
const decoding = new Set();
function wantGreys(p) { for (const L of p.tex) if (L.img && !greys.has(L.img)) decodePic(L.img); }
// image patterns (paint.js) use the same pictures in colour (model.pics), decoded by the same pass
export function wantPic(k) { if (k && !pics.has(k)) decodePic(k); }
function decodePic(k) {
  if (decoding.has(k) || !images.has(k)) return; decoding.add(k);
  const im = new Image();
  im.onload = () => {
    const s = Math.min(1, 512 / Math.max(im.naturalWidth || 1, im.naturalHeight || 1)), w = Math.max(1, Math.round((im.naturalWidth || 1) * s)), h = Math.max(1, Math.round((im.naturalHeight || 1) * s));
    const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h).data, g = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) g[i] = (0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]) / 255 * (d[i * 4 + 3] / 255);
    greys.set(k, { w, h, g }); pics.set(k, { w, h, rgba: new Uint8Array(d.buffer.slice(0)) }); decoding.delete(k); emit('redraw');
  };
  im.onerror = () => decoding.delete(k);
  im.src = images.get(k).url;
}

// lithophanes: their picture in grey at up to 1200 pixels across (model.hiGreys)
const decodingHi = new Set();
function decodeHi(k) {
  if (decodingHi.has(k) || !images.has(k)) return; decodingHi.add(k);
  const im = new Image();
  im.onload = () => {
    const s = Math.min(1, 1200 / Math.max(im.naturalWidth || 1, im.naturalHeight || 1)), w = Math.max(1, Math.round((im.naturalWidth || 1) * s)), h = Math.max(1, Math.round((im.naturalHeight || 1) * s));
    const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(im, 0, 0, w, h); // see-through prints light
    const d = x.getImageData(0, 0, w, h).data, g = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) g[i] = (0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]) / 255;
    hiGreys.set(k, { w, h, g }); decodingHi.delete(k); emit('redraw');
  };
  im.onerror = () => decodingHi.delete(k);
  im.src = images.get(k).url;
}

/* reference images (doc.refs): pictures pinned in the world to trace over, see-through, with a thin frame; the aim
   lands on them (aim.js) but they are not part of the model. One lying flush on the plate is drawn just above it and
   left to the floor for aiming, so placing on it is placing on the plate. */
const refGroup = new THREE.Group(); scene.add(refGroup);
const textures = new Map(); // image key -> THREE.Texture, made once
let refKey = '';
function textureOf(key) {
  if (!textures.has(key)) { const im = images.get(key); if (!im) return null; const t = new THREE.TextureLoader().load(im.url); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; textures.set(key, t); }
  return textures.get(key);
}
const onPlate = r => r.face === 'top' && Math.abs(r.c[1]) < 0.01;
export function showRefs() {
  const refs = doc.refs || [], key = JSON.stringify(refs) + [...new Set(refs.map(r => r.img))].map(k => images.has(k)).join(); if (key === refKey) return; refKey = key;
  for (const o of [...refGroup.children]) { refGroup.remove(o); o.traverse(m => { if (m.geometry) m.geometry.dispose(); if (m.material) m.material.dispose(); }); }
  for (const [k, t] of [...textures]) if (!refs.some(r => r.img === k)) { t.dispose(); textures.delete(k); }
  for (const r of refs) {
    if (r.hidden) continue;
    const map = textureOf(r.img), w = r.w, h = r.w * r.a, F = refFrame(r), g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ map, color: map ? 0xffffff : 0x888888, transparent: true, opacity: r.op ?? 0.6, side: THREE.DoubleSide, depthWrite: false, depthTest: !r.over, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
    const pic = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); pic.userData.ref = r.id; if (r.flip) pic.scale.x = -1;
    const frame = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([new V3(-w / 2, -h / 2, 0), new V3(w / 2, -h / 2, 0), new V3(w / 2, h / 2, 0), new V3(-w / 2, h / 2, 0)]), new THREE.LineBasicMaterial({ color: 0x7fb6ff, transparent: true, opacity: 0.5, depthWrite: false, depthTest: !r.over }));
    g.add(pic, frame); g.children.forEach(o => { o.raycast = () => {}; o.renderOrder = r.over ? 9 : 1; });
    g.matrixAutoUpdate = false; g.matrix.makeBasis(new V3(...F.u), new V3(...F.v), new V3(...F.n)).setPosition(F.c[0], F.c[1] + (onPlate(r) ? 0.02 : 0), F.c[2]);
    g.userData.ref = r.id; refGroup.add(g);
  }
}
// where the ray (three.js Ray) first meets a shown reference image (not one flush on the plate): { point, n (facing the
// ray's start), distance, ref (its id) } or null
export function refHit(R) {
  let best = null;
  for (const r of doc.refs || []) {
    if (r.hidden || onPlate(r)) continue;
    const F = refFrame(r), n = new V3(...F.n), den = n.dot(R.direction); if (Math.abs(den) < 1e-9) continue;
    const c = new V3(...F.c), t = c.clone().sub(R.origin).dot(n) / den; if (t <= 0) continue;
    const p = R.origin.clone().addScaledVector(R.direction, t), d = p.clone().sub(c);
    if (Math.abs(d.dot(new V3(...F.u))) > r.w / 2 + 1e-6 || Math.abs(d.dot(new V3(...F.v))) > r.w * r.a / 2 + 1e-6) continue;
    if (!best || t < best.distance) best = { point: p, n: den < 0 ? n.clone() : n.clone().negate(), distance: t, ref: r.id };
  }
  return best;
}

/* measure line */
export const measLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x7fe3ff, depthTest: false }));
measLine.renderOrder = 11; scene.add(measLine);
export function setMeasLine(a, b, c) { measLine.geometry.dispose(); measLine.geometry = new THREE.BufferGeometry().setFromPoints(c ? [a, b, c] : [a, b]); measLine.visible = true; }

/* section view (st.section): a cut plane square to a printer axis hides everything on its far side, so holes and walls
   show. The parts' materials take the plane; each solid gets a stand-in drawn from inside (back faces) in a flat colour,
   which shows exactly where the cut opens it, like a cut face. A thin frame marks the plane across the bed. */
renderer.localClippingEnabled = true;
export const secPlane = new THREE.Plane();
const capMat = new THREE.MeshBasicMaterial({ color: 0xff7a45, side: THREE.BackSide, clippingPlanes: [secPlane] });
const secFrame = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xff7a45, transparent: true, opacity: 0.7, depthTest: false }));
secFrame.renderOrder = 10; scene.add(secFrame);
const SEC_NORMAL = { x: [1, 0, 0], y: [0, 0, -1], z: [0, 1, 0] }; // printer axis -> world direction
function placeSection() {
  const S = st.section, n = SEC_NORMAL[S.ax] || SEC_NORMAL.x, k = S.flip ? 1 : -1; // keep the side below `at` (or above, flipped)
  secPlane.normal.set(n[0] * k, n[1] * k, n[2] * k); secPlane.constant = -k * S.at;
  secFrame.visible = !!S.on;
  if (!S.on) return;
  const w = doc.bed[0] / 2, d = doc.bed[1] / 2, h = doc.bed[2], a = S.at, [ox, , oz] = plateCentre();
  const corners = S.ax === 'x' ? [[a, 0, oz - d], [a, 0, oz + d], [a, h, oz + d], [a, h, oz - d]] : S.ax === 'y' ? [[ox - w, 0, -a], [ox + w, 0, -a], [ox + w, h, -a], [ox - w, h, -a]] : [[ox - w, a, oz - d], [ox + w, a, oz - d], [ox + w, a, oz + d], [ox - w, a, oz + d]];
  secFrame.geometry.dispose(); secFrame.geometry = new THREE.BufferGeometry().setFromPoints(corners.map(c => new THREE.Vector3(...c)));
}
// which materials the cut applies to, after a rebuild; and the caps
function applySection() {
  const planes = st.section.on ? [secPlane] : null;
  model.traverse(o => { if (!o.material || o.userData.cap) return; const m = o.material; if ((m.clippingPlanes || null) !== planes) { m.clippingPlanes = planes; m.needsUpdate = true; } });
}
export const sectionShown = () => ({ caps: model.children.filter(o => o.userData.cap).length, clipped: model.children.filter(o => o.material && o.material.clippingPlanes && o.material.clippingPlanes.length).length, constant: secPlane.constant, normal: secPlane.normal.toArray() });

export function render(camera) { placeSection(); renderer.render(scene, camera); }
