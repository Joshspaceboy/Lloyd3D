/* owl: Lloyd3D's logo, the owl drawn in Nestwork (the app's own style): a hexagon body (the cell grid underneath) with
   honeycomb on its breast (print infill), facial discs of layered rings (print layers, tree rings), wings of woven
   strands (a nest, filament), a diamond beak, owl-amber eyes, standing on a build plate. Plain SVG text, no three.js. */
const HEX = [[64, 22], [106, 46], [106, 94], [64, 118], [22, 94], [22, 46]].map(p => p.join(',')).join(' ');
// honeycomb cells across the breast, cut to the body
const CELLS = (() => {
  const out = [], r = 6, w = r * Math.sqrt(3);
  for (let row = 0; row < 7; row++) for (let col = -1; col < 9; col++) {
    const cx = 28 + col * w + (row % 2 ? w / 2 : 0), cy = 76 + row * r * 1.5;
    out.push(Array.from({ length: 6 }, (_, k) => { const a = Math.PI / 6 + k * Math.PI / 3; return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`; }).join(' '));
  }
  return out.map(p => `<polygon points="${p}"/>`).join('');
})();
const disc = (x, flip) => `<circle cx="${x}" cy="58" r="19" fill="#2e1d10"/>${[17, 14, 11].map((r, i) => `<circle cx="${x}" cy="58" r="${r}" fill="none" stroke="#e8c07a" stroke-opacity="${0.55 - i * 0.12}" stroke-width="1.4"/>`).join('')}
<circle cx="${x}" cy="58" r="8.5" fill="#f2a33a"/><circle cx="${x}" cy="58" r="4.2" fill="#160d06"/><circle cx="${x + (flip ? -2.2 : 2.2)}" cy="55.6" r="1.5" fill="#fff4dc"/>`;
// a wing: strands woven over and under each other, curving down the side
const wing = s => {
  const x = v => (s < 0 ? 128 - v : v), P = [[30, 64, 22, 88, 34, 110], [34, 62, 30, 90, 44, 112], [38, 66, 40, 92, 52, 114], [27, 74, 38, 92, 30, 106]];
  return P.map(([a, b, c, d, e, f], i) => `<path d="M${x(a)} ${b} Q${x(c)} ${d} ${x(e)} ${f}" fill="none" stroke="${i === 3 ? '#b07a46' : '#e8c07a'}" stroke-width="${i === 3 ? 2.2 : 2.6}" stroke-linecap="round" stroke-opacity="${i === 3 ? 0.9 : 0.8}"/>`).join('');
};
export const OWL_SVG = `<svg viewBox="0 0 128 128" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Lloyd3D owl">
<defs><clipPath id="owlBody"><polygon points="${HEX}"/></clipPath></defs>
<polygon points="24,46 15,10 40,35" fill="#5a3a22" stroke="#e8c07a" stroke-width="2.5" stroke-linejoin="round"/><path d="M27 40L20 19" stroke="#e8c07a" stroke-opacity=".5" stroke-width="1.4" stroke-linecap="round"/>
<polygon points="104,46 113,10 88,35" fill="#5a3a22" stroke="#e8c07a" stroke-width="2.5" stroke-linejoin="round"/><path d="M101 40L108 19" stroke="#e8c07a" stroke-opacity=".5" stroke-width="1.4" stroke-linecap="round"/>
<polygon points="${HEX}" fill="#5a3a22"/>
<g clip-path="url(#owlBody)" fill="none" stroke="#e8c07a" stroke-opacity=".22" stroke-width="1.1">${CELLS}</g>
<g clip-path="url(#owlBody)">${wing(1)}${wing(-1)}</g>
<polygon points="${HEX}" fill="none" stroke="#e8c07a" stroke-width="3" stroke-linejoin="round"/>
${disc(46, false)}${disc(82, true)}
<polygon points="64,66 69,74 64,84 59,74" fill="#f2c26b" stroke="#2e1d10" stroke-width="1"/>
<path d="M30 123H98" stroke="#b07a46" stroke-width="3.5" stroke-linecap="round"/>
<path d="M52 117v6M48 118l4 5 4-5M76 117v6M72 118l4 5 4-5" stroke="#f2a33a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
</svg>`;
export const OWL_ICON = 'data:image/svg+xml,' + encodeURIComponent(OWL_SVG);
