/* svg: an SVG drawing read as flat outlines in mm, ready to extrude (geom.js svgSolid). Paths (every command, arcs
   included), rect (rounded), circle, ellipse, polygon, polyline and line; transforms on any element; fill and stroke
   colours from attributes, style="" and simple <style> rules (.class, #id, element); fill-rule; <use>. Curves are
   flattened to about 0.05 mm. Text and pictures inside the drawing are skipped (convert text to paths first).
   Knows nothing of three.js or the model.
   readSvg(text) -> { items: [{ col: '#rrggbb', rule: 'NonZero'|'EvenOdd', polys: [[[x, y], …], …] }  (a filled shape)
                              | { col, stroke: w, lines: [{ pts, closed }] } … ]  in paint order (later on top),
                      size: [w, h] mm, real (true when the file gave its size in mm, cm, in or pt), skipped: { text, image } }
   Points are in mm with y up (printer x, y). */

const MM = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6, px: 25.4 / 96, q: 0.25 };
const NAMED = { black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', lime: '#00ff00', blue: '#0000ff', yellow: '#ffff00', cyan: '#00ffff', aqua: '#00ffff', magenta: '#ff00ff', fuchsia: '#ff00ff', gray: '#808080', grey: '#808080', silver: '#c0c0c0', maroon: '#800000', olive: '#808000', purple: '#800080', teal: '#008080', navy: '#000080', orange: '#ffa500', brown: '#a52a2a', pink: '#ffc0cb', gold: '#ffd700', darkgreen: '#006400', darkblue: '#00008b', darkred: '#8b0000', lightgray: '#d3d3d3', lightgrey: '#d3d3d3', darkgray: '#a9a9a9', darkgrey: '#a9a9a9', skyblue: '#87ceeb', violet: '#ee82ee', indigo: '#4b0082', tan: '#d2b48c', beige: '#f5f5dc', coral: '#ff7f50', salmon: '#fa8072', crimson: '#dc143c', tomato: '#ff6347', khaki: '#f0e68c', turquoise: '#40e0d0' };
const hex2 = n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
// a colour value -> '#rrggbb', null for none/transparent, undefined when it can't be read
function colourOf(v, cur, grads) {
  v = (v || '').trim().toLowerCase(); if (!v || v === 'none' || v === 'transparent') return null;
  if (v === 'currentcolor') return colourOf(cur || 'black', null, grads);
  const u = /^url\(\s*['"]?#([^'")\s]+)['"]?\s*\)/.exec(v); if (u) return grads.get(u[1]) || '#808080'; // a gradient: its first stop
  if (/^#[0-9a-f]{6}/.test(v)) return v.slice(0, 7);
  if (/^#[0-9a-f]{3}\b/.test(v)) return '#' + [1, 2, 3].map(i => v[i] + v[i]).join('');
  const m = /^rgba?\(([^)]*)\)/.exec(v); if (m) { const p = m[1].split(/[\s,/]+/).filter(Boolean); if (p.length >= 4 && parseFloat(p[3]) === 0) return null; return '#' + p.slice(0, 3).map(x => hex2(x.endsWith('%') ? parseFloat(x) * 2.55 : parseFloat(x))).join(''); }
  return NAMED[v];
}

// 2×3 affine matrices [a, b, c, d, e, f]: x' = a x + c y + e, y' = b x + d y + f
const mul = (A, B) => [A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1], A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3], A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5]];
const ID = [1, 0, 0, 1, 0, 0];
const apply = (M, x, y) => [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]];
const scaleOf = M => Math.sqrt(Math.abs(M[0] * M[3] - M[1] * M[2])) || 1;
function transformOf(s) {
  let M = ID; if (!s) return M;
  for (const m of s.matchAll(/(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g)) {
    const a = m[2].split(/[\s,]+/).filter(Boolean).map(Number), r = d => d * Math.PI / 180; let T = ID;
    if (m[1] === 'matrix' && a.length === 6) T = a;
    else if (m[1] === 'translate') T = [1, 0, 0, 1, a[0] || 0, a[1] || 0];
    else if (m[1] === 'scale') T = [a[0], 0, 0, a.length > 1 ? a[1] : a[0], 0, 0];
    else if (m[1] === 'rotate') { const c = Math.cos(r(a[0])), sn = Math.sin(r(a[0])), R = [c, sn, -sn, c, 0, 0]; T = a.length >= 3 ? mul(mul([1, 0, 0, 1, a[1], a[2]], R), [1, 0, 0, 1, -a[1], -a[2]]) : R; }
    else if (m[1] === 'skewX') T = [1, 0, Math.tan(r(a[0])), 1, 0, 0];
    else if (m[1] === 'skewY') T = [1, Math.tan(r(a[0])), 0, 1, 0, 0];
    M = mul(M, T);
  }
  return M;
}

// path data -> subpaths of points (curves flattened); seg(lenInMm) says how many pieces a curve of that length gets
function pathPoints(d, M, tol) {
  const toks = (d || '').match(/[a-df-z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/gi) || []; let i = 0;
  const out = [], s = scaleOf(M); let cur = null, x = 0, y = 0, sx = 0, sy = 0, cmd = '', lcx = 0, lcy = 0, lqx = 0, lqy = 0, prev = '';
  const num = () => parseFloat(toks[i++]), isNum = () => i < toks.length && !/^[a-z]$/i.test(toks[i]);
  const flag = () => { // arc flags may be written together ("011")
    const t = toks[i]; if (t.length > 1 && /^[01]/.test(t)) { toks[i] = t.slice(1); return +t[0]; } i++; return +t;
  };
  const pieces = len => Math.max(2, Math.min(256, Math.ceil(Math.sqrt(len * s / tol) * 0.6))); // a curve's control-polygon length, mm
  const arcPieces = (r, dt) => Math.max(2, Math.min(256, Math.ceil(Math.abs(dt) / (2 * Math.acos(Math.max(-1, 1 - tol / Math.max(tol, r * s))))))); // sagitta under tol
  const push = (px, py) => { if (!cur) { cur = { pts: [[x, y]], closed: false }; out.push(cur); } cur.pts.push([px, py]); };
  const cubic = (x1, y1, x2, y2, ex, ey) => { const n = pieces(Math.hypot(x1 - x, y1 - y) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(ex - x2, ey - y2));
    for (let k = 1; k <= n; k++) { const t = k / n, u = 1 - t; push(u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * ex, u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * ey); } };
  const quad = (x1, y1, ex, ey) => { const n = pieces(Math.hypot(x1 - x, y1 - y) + Math.hypot(ex - x1, ey - y1));
    for (let k = 1; k <= n; k++) { const t = k / n, u = 1 - t; push(u * u * x + 2 * u * t * x1 + t * t * ex, u * u * y + 2 * u * t * y1 + t * t * ey); } };
  const arc = (rx, ry, rot, large, sweep, ex, ey) => { // endpoint form -> centre form (SVG spec F.6.5)
    if (!rx || !ry) return push(ex, ey); rx = Math.abs(rx); ry = Math.abs(ry);
    const ph = rot * Math.PI / 180, c = Math.cos(ph), sn = Math.sin(ph), dx = (x - ex) / 2, dy = (y - ey) / 2, x1 = c * dx + sn * dy, y1 = -sn * dx + c * dy;
    const L = x1 * x1 / (rx * rx) + y1 * y1 / (ry * ry); if (L > 1) { rx *= Math.sqrt(L); ry *= Math.sqrt(L); }
    let f = Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1) / (rx * rx * y1 * y1 + ry * ry * x1 * x1))); if (large === sweep) f = -f;
    const cxp = f * rx * y1 / ry, cyp = -f * ry * x1 / rx, cx = c * cxp - sn * cyp + (x + ex) / 2, cy = sn * cxp + c * cyp + (y + ey) / 2;
    const ang = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    const t1 = ang(1, 0, (x1 - cxp) / rx, (y1 - cyp) / ry); let dt = ang((x1 - cxp) / rx, (y1 - cyp) / ry, (-x1 - cxp) / rx, (-y1 - cyp) / ry);
    if (!sweep && dt > 0) dt -= 2 * Math.PI; else if (sweep && dt < 0) dt += 2 * Math.PI;
    const n = arcPieces(Math.max(rx, ry), dt);
    for (let k = 1; k <= n; k++) { const t = t1 + dt * k / n; push(cx + rx * Math.cos(t) * c - ry * Math.sin(t) * sn, cy + rx * Math.cos(t) * sn + ry * Math.sin(t) * c); }
  };
  while (i < toks.length) {
    if (/^[a-z]$/i.test(toks[i])) cmd = toks[i++]; else if (!cmd) break;
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase(), ox = rel ? x : 0, oy = rel ? y : 0;
    if (C === 'Z') { if (cur) { cur.closed = true; x = sx; y = sy; cur = null; } prev = 'Z'; continue; }
    if (!isNum()) { i++; continue; }
    if (C === 'M') { x = num() + ox; y = num() + oy; sx = x; sy = y; cur = null; cmd = rel ? 'l' : 'L'; prev = 'M'; push(x, y); cur.pts.pop(); continue; }
    if (C === 'L') { const nx = num() + ox, ny = num() + oy; push(nx, ny); x = nx; y = ny; }
    else if (C === 'H') { const nx = num() + ox; push(nx, y); x = nx; }
    else if (C === 'V') { const ny = num() + oy; push(x, ny); y = ny; }
    else if (C === 'C') { const a = num() + ox, b = num() + oy, c2 = num() + ox, d2 = num() + oy, e = num() + ox, f = num() + oy; cubic(a, b, c2, d2, e, f); lcx = c2; lcy = d2; x = e; y = f; }
    else if (C === 'S') { const a = /[CS]/.test(prev) ? 2 * x - lcx : x, b = /[CS]/.test(prev) ? 2 * y - lcy : y, c2 = num() + ox, d2 = num() + oy, e = num() + ox, f = num() + oy; cubic(a, b, c2, d2, e, f); lcx = c2; lcy = d2; x = e; y = f; }
    else if (C === 'Q') { const a = num() + ox, b = num() + oy, e = num() + ox, f = num() + oy; quad(a, b, e, f); lqx = a; lqy = b; x = e; y = f; }
    else if (C === 'T') { const a = /[QT]/.test(prev) ? 2 * x - lqx : x, b = /[QT]/.test(prev) ? 2 * y - lqy : y, e = num() + ox, f = num() + oy; quad(a, b, e, f); lqx = a; lqy = b; x = e; y = f; }
    else if (C === 'A') { const rx = num(), ry = num(), rot = num(), la = flag(), sw = flag(), e = num() + ox, f = num() + oy; arc(rx, ry, rot, la, sw, e, f); x = e; y = f; }
    else { i++; continue; }
    prev = C;
  }
  return out.filter(p => p.pts.length > 1).map(p => ({ closed: p.closed, pts: p.pts.map(([a, b]) => apply(M, a, b)) }));
}
// the basic shapes as path data
function shapePath(el, n) {
  const g = k => parseFloat(el.getAttribute(k)) || 0;
  if (n === 'rect') {
    const x = g('x'), y = g('y'), w = g('width'), h = g('height'); if (!(w > 0 && h > 0)) return '';
    let rx = el.hasAttribute('rx') ? g('rx') : g('ry'), ry = el.hasAttribute('ry') ? g('ry') : rx; rx = Math.min(rx, w / 2); ry = Math.min(ry, h / 2);
    if (!(rx > 0 && ry > 0)) return `M${x},${y}H${x + w}V${y + h}H${x}Z`;
    return `M${x + rx},${y}H${x + w - rx}A${rx},${ry} 0 0 1 ${x + w},${y + ry}V${y + h - ry}A${rx},${ry} 0 0 1 ${x + w - rx},${y + h}H${x + rx}A${rx},${ry} 0 0 1 ${x},${y + h - ry}V${y + ry}A${rx},${ry} 0 0 1 ${x + rx},${y}Z`;
  }
  if (n === 'circle' || n === 'ellipse') {
    const cx = g('cx'), cy = g('cy'), rx = n === 'circle' ? g('r') : g('rx'), ry = n === 'circle' ? g('r') : g('ry'); if (!(rx > 0 && ry > 0)) return '';
    return `M${cx - rx},${cy}A${rx},${ry} 0 1 0 ${cx + rx},${cy}A${rx},${ry} 0 1 0 ${cx - rx},${cy}Z`;
  }
  if (n === 'line') return `M${g('x1')},${g('y1')}L${g('x2')},${g('y2')}`;
  if (n === 'polygon' || n === 'polyline') { const v = (el.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number); if (v.length < 4) return ''; let s = `M${v[0]},${v[1]}`; for (let k = 2; k + 1 < v.length; k += 2) s += `L${v[k]},${v[k + 1]}`; return n === 'polygon' ? s + 'Z' : s; }
  return '';
}
// simple <style> rules: selector lists of .class, #id or an element name, each with its declarations
function cssRules(doc) {
  const rules = [];
  for (const st of doc.querySelectorAll('style')) for (const m of (st.textContent || '').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const decl = declsOf(m[2]); for (const sel of m[1].split(',').map(s => s.trim()).filter(s => /^[.#]?[\w-]+$/.test(s))) rules.push({ sel, decl });
  }
  return rules;
}
const declsOf = s => Object.fromEntries((s || '').split(';').map(d => d.split(':')).filter(d => d.length >= 2).map(([k, ...v]) => [k.trim().toLowerCase(), v.join(':').trim().replace(/\s*!important$/, '')]));
const INHERIT = ['fill', 'stroke', 'stroke-width', 'fill-rule', 'color', 'visibility', 'fill-opacity', 'stroke-opacity'];
const SKIP = new Set(['defs', 'clippath', 'mask', 'symbol', 'pattern', 'lineargradient', 'radialgradient', 'marker', 'title', 'desc', 'metadata', 'style', 'script', 'filter', 'foreignobject']);
function lengthOf(v, ref) { const m = /^\s*([-+]?[\d.]+(?:e[-+]?\d+)?)\s*([a-z%]*)\s*$/i.exec(v || ''); if (!m) return null; const n = +m[1], u = m[2].toLowerCase(); if (u === '%') return ref ? null : null; return { n, u: u || 'px' }; }

export function readSvg(text, tol = 0.05) {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml'), root = doc.documentElement;
  if (!root || root.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) throw new Error("This isn't an SVG drawing I can read");
  // size: width / height with a real unit give mm; the viewBox maps user units onto them
  const vb = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number), W = lengthOf(root.getAttribute('width')), H = lengthOf(root.getAttribute('height'));
  const hasVb = vb.length === 4 && vb[2] > 0 && vb[3] > 0, real = !!(W && H && MM[W.u] && W.u !== 'px' && H.u !== 'px');
  const wmm = W && MM[W.u] ? W.n * MM[W.u] : hasVb ? vb[2] * MM.px : 100, hmm = H && MM[H.u] ? H.n * MM[H.u] : hasVb ? vb[3] * MM.px : 100;
  const top = hasVb ? mul([wmm / vb[2], 0, 0, -hmm / vb[3], 0, hmm], [1, 0, 0, 1, -vb[0], -vb[1]]) : [MM.px, 0, 0, -MM.px, 0, hmm]; // to mm, y up
  const rules = cssRules(doc), grads = new Map(), byId = new Map(), skipped = { text: 0, image: 0 }, items = [];
  for (const el of doc.querySelectorAll('[id]')) byId.set(el.getAttribute('id'), el);
  for (const g of doc.querySelectorAll('linearGradient, radialGradient')) { // a gradient prints as its first stop (following href)
    let s = g, stop = null; for (let k = 0; k < 5 && s && !stop; k++) { stop = s.querySelector('stop'); if (!stop) { const h = s.getAttribute('href') || s.getAttribute('xlink:href'); s = h ? byId.get(h.slice(1)) : null; } }
    if (stop) { const d = { ...declsOf(stop.getAttribute('style')) }; const c = colourOf(d['stop-color'] || stop.getAttribute('stop-color') || 'black', null, new Map()); if (c) grads.set(g.getAttribute('id'), c); }
  }
  const styleOf = (el, inh) => {
    const s = { ...inh }; for (const k of INHERIT) if (el.hasAttribute(k)) s[k] = el.getAttribute(k);
    const cls = (el.getAttribute('class') || '').split(/\s+/).filter(Boolean), id = el.getAttribute('id'), tag = el.nodeName.toLowerCase();
    for (const r of rules) if (r.sel === tag || (r.sel[0] === '.' && cls.includes(r.sel.slice(1))) || (r.sel[0] === '#' && r.sel.slice(1) === id)) Object.assign(s, r.decl);
    Object.assign(s, declsOf(el.getAttribute('style'))); return s;
  };
  const walk = (el, M, inh, depth) => {
    const n = el.nodeName.toLowerCase().replace(/^svg:/, ''); if (SKIP.has(n) || depth > 40) return;
    const s = styleOf(el, inh); if ((s.display || el.getAttribute('display')) === 'none' || s.visibility === 'hidden') return;
    let T = mul(M, transformOf(el.getAttribute('transform')));
    if (n === 'text') { skipped.text++; return; } if (n === 'image') { skipped.image++; return; }
    if (n === 'use') { const h = el.getAttribute('href') || el.getAttribute('xlink:href'), ref = h && byId.get(h.slice(1)); if (ref) { T = mul(T, [1, 0, 0, 1, parseFloat(el.getAttribute('x')) || 0, parseFloat(el.getAttribute('y')) || 0]); const rn = ref.nodeName.toLowerCase(); if (rn === 'symbol') { for (const c of ref.children) walk(c, T, s, depth + 1); } else walk(ref, T, s, depth + 1); } return; }
    if (n === 'svg' && el !== root) { T = mul(T, [1, 0, 0, 1, parseFloat(el.getAttribute('x')) || 0, parseFloat(el.getAttribute('y')) || 0]); }
    if (n === 'g' || n === 'svg' || n === 'a' || n === 'switch') { for (const c of el.children) walk(c, T, s, depth + 1); return; }
    const d = n === 'path' ? el.getAttribute('d') : shapePath(el, n); if (!d) return;
    const subs = pathPoints(d, T, tol); if (!subs.length) return;
    const fill = n === 'line' ? null : colourOf(s.fill ?? 'black', s.color, grads), op = parseFloat(s['fill-opacity'] ?? 1);
    if (fill && op > 0) { const polys = subs.map(p => p.pts).filter(p => p.length >= 3); if (polys.length) items.push({ col: fill, rule: s['fill-rule'] === 'evenodd' ? 'EvenOdd' : 'NonZero', polys }); }
    const stroke = colourOf(s.stroke, s.color, grads), sw = parseFloat(s['stroke-width'] ?? 1) * scaleOf(T);
    if (stroke && sw > 0.01 && parseFloat(s['stroke-opacity'] ?? 1) > 0) items.push({ col: stroke, stroke: sw, lines: subs });
  };
  walk(root, top, {}, 0);
  return { items, size: [wmm, hmm], real, skipped };
}
