// mixer: a colour triangle drawn on a canvas. The ring picks the hue; the triangle inside mixes that hue with white
// (less saturation) and black (less brightness). Pure UI: knows nothing about the model.
// makeMixer(canvas, { input(hex) while dragging, change(hex) on release }) -> { set(hex) }
export const hexToRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
export const rgbToHex = c => '#' + c.map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
export function hsvToRgb(h, s, v) {
  const f = n => { const k = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5), f(3), f(1)];
}
export function rgbToHsv([r, g, b]) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0; if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [((h / 6) % 1 + 1) % 1, mx ? d / mx : 0, mx];
}

export function makeMixer(cv, on) {
  const S = cv.width, c = S / 2, R = S / 2 - 3, r = R - 20, ctx = cv.getContext('2d');
  let h = 0, s = 1, v = 1, drag = null, drawn = false;
  // corners of the triangle for the current hue: A pure hue (pointing at the hue on the ring), B white, C black
  const corner = k => { const a = h * 2 * Math.PI + k * 2 * Math.PI / 3; return [c + r * Math.cos(a), c - r * Math.sin(a)]; };
  const bary = (x, y) => {
    const [A, B, C] = [0, 1, 2].map(corner), d = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1]);
    const a = ((B[1] - C[1]) * (x - C[0]) + (C[0] - B[0]) * (y - C[1])) / d, b = ((C[1] - A[1]) * (x - C[0]) + (A[0] - C[0]) * (y - C[1])) / d;
    return [a, b, 1 - a - b];
  };
  const hex = () => rgbToHex(hsvToRgb(h, s, v));
  function draw() {
    const img = ctx.createImageData(S, S), px = img.data, hue = hsvToRgb(h, 1, 1);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const dx = x + 0.5 - c, dy = y + 0.5 - c, dist = Math.hypot(dx, dy), o = (y * S + x) * 4; let col = null;
      if (dist >= r + 2 && dist <= R) col = hsvToRgb(((Math.atan2(-dy, dx) / (2 * Math.PI)) % 1 + 1) % 1, 1, 1);
      else if (dist < r) { const [a, b, cc] = bary(x + 0.5, y + 0.5); if (a >= -0.01 && b >= -0.01 && cc >= -0.01) col = hue.map(t => t * Math.max(0, a) + Math.max(0, b)); }
      if (col) { px[o] = col[0] * 255; px[o + 1] = col[1] * 255; px[o + 2] = col[2] * 255; px[o + 3] = 255; }
    }
    ctx.putImageData(img, 0, 0); drawn = true;
    const ring = (x, y, rad) => { ctx.lineWidth = 2; ctx.strokeStyle = '#000'; ctx.beginPath(); ctx.arc(x, y, rad + 1, 0, 7); ctx.stroke(); ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, rad, 0, 7); ctx.stroke(); };
    const ha = h * 2 * Math.PI, mid = (r + R) / 2 + 1; ring(c + mid * Math.cos(ha), c - mid * Math.sin(ha), 7);
    const [A, B, C] = [0, 1, 2].map(corner), a = s * v, b = v * (1 - s), cc = 1 - v;
    ring(a * A[0] + b * B[0] + cc * C[0], a * A[1] + b * B[1] + cc * C[1], 6);
  }
  function pick(e, first) {
    const bb = cv.getBoundingClientRect(), x = (e.clientX - bb.left) * S / bb.width, y = (e.clientY - bb.top) * S / bb.height, dist = Math.hypot(x - c, y - c);
    if (first) drag = dist >= r - 2 && dist <= R + 4 ? 'ring' : dist < r ? 'tri' : null;
    if (drag === 'ring') h = ((Math.atan2(-(y - c), x - c) / (2 * Math.PI)) % 1 + 1) % 1;
    else if (drag === 'tri') {
      let [a, b, cc] = bary(x, y).map(t => Math.max(0, t)); const sum = a + b + cc || 1; a /= sum; b /= sum; cc /= sum;
      v = a + b; if (v > 1e-6) s = a / v;
    } else return false;
    draw(); on.input(hex()); return true;
  }
  cv.addEventListener('pointerdown', e => { if (pick(e, true)) { cv.setPointerCapture(e.pointerId); e.preventDefault(); } });
  cv.addEventListener('pointermove', e => { if (drag) pick(e, false); });
  cv.addEventListener('pointerup', () => { if (drag) { drag = null; on.change(hex()); } });
  return { set(hx) { if (!/^#[0-9a-f]{6}$/i.test(hx) || (drawn && hx.toLowerCase() === hex())) return; const [nh, ns, nv] = rgbToHsv(hexToRgb(hx)); if (ns > 1e-6 && nv > 1e-6) h = nh; s = ns; v = nv; draw(); } };
}
