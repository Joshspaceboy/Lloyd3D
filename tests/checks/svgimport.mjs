// SVG import (File > Import or a drop): a drawing comes in as a solid 2 mm thick, at its own size when the file gives
// one, each fill colour kept (what is drawn on top wins), strokes as their outlines, even-odd holes, transforms, arcs.
export default async ({ page, L, wait, check }) => {
  await L("(() => { const d = __lloyd.doc(); d.parts = []; d.nextId = 1; __lloyd.redraw(); })()");
  const svg = (w, h, vb, body) => `<svg xmlns="http://www.w3.org/2000/svg"${w ? ` width="${w}" height="${h}"` : ''} viewBox="${vb}">${body}</svg>`;
  const bring = async (name, text) => {
    const n0 = await L('__lloyd.doc().parts.length');
    await page.setInputFiles('#importFile', { name, mimeType: 'image/svg+xml', buffer: Buffer.from(text) });
    await page.waitForFunction(n => __lloyd.doc().parts.length > n, n0, { timeout: 15000 }).catch(() => {}); await wait(500);
    const p = await L('JSON.stringify(__lloyd.doc().parts.at(-1))').then(JSON.parse), info = await L(`JSON.stringify(__lloyd.solidInfo(${p.id}))`).then(JSON.parse);
    const toast = await L("document.getElementById('toast') ? document.getElementById('toast').textContent : ''");
    await L(`(() => { const d = __lloyd.doc(); d.parts = d.parts.filter(q => q.id !== ${p.id}); __lloyd.redraw(); })()`); return { p, info, toast };
  };
  let r = await bring('flag.svg', svg('40mm', '20mm', '0 0 40 20', '<rect width="40" height="20" fill="#ff0000"/><circle cx="20" cy="10" r="5" fill="blue"/>'));
  check('a 40 × 20 mm drawing comes in at its own size, 2 mm thick, watertight', r.p.type === 'mesh' && Math.abs(r.p.ms[0] - 40) < 0.01 && Math.abs(r.p.ms[1] - 2) < 0.01 && Math.abs(r.p.ms[2] - 20) < 0.01 && r.info.open === 0 && Math.abs(r.info.vol - 1600) < 2, JSON.stringify([r.p.ms, r.info]));
  check('…with both colours, each printing in a slot', Array.isArray(r.p.cmap) && r.p.cmap.length === 2 && /2 colours/.test(r.toast), r.toast);
  r = await bring('frame.svg', svg('20mm', '20mm', '0 0 20 20', '<path fill-rule="evenodd" d="M0 0H20V20H0Z M5 5H15V15H5Z"/>'));
  check('even-odd: the inner square is a hole (300 mm² × 2)', Math.abs(r.info.vol - 600) < 1, String(r.info.vol));
  r = await bring('frame2.svg', svg('20mm', '20mm', '0 0 20 20', '<path d="M0 0H20V20H0Z m5 5h10v10h-10z"/>'));
  check('non-zero, both drawn the same way round: filled (relative commands too)', Math.abs(r.info.vol - 800) < 1, String(r.info.vol));
  r = await bring('line.svg', svg('40mm', '10mm', '0 0 40 10', '<line x1="5" y1="5" x2="35" y2="5" stroke="black" stroke-width="2"/>'));
  check('a stroked line becomes its outline: 30 × 2 mm with round ends', Math.abs(r.info.vol - 2 * (60 + 2.83)) < 1.5 && Math.abs(r.p.ms[0] - 32) < 0.05, JSON.stringify([r.p.ms, r.info.vol]));
  r = await bring('icon.svg', svg('', '', '0 0 24 24', '<rect width="24" height="24"/>'));
  check('an icon with no real size is made 80 mm across', Math.abs(r.p.ms[0] - 80) < 0.05 && /80 mm across/.test(r.toast), r.toast);
  r = await bring('dot.svg', svg('40mm', '40mm', '0 0 40 40', '<g transform="translate(20 20) scale(2)"><circle r="5"/></g>'));
  check('transforms apply: a r5 circle scaled 2× is Ø20', Math.abs(r.p.ms[0] - 20) < 0.1 && Math.abs(r.info.vol - 2 * Math.PI * 100) < 6, JSON.stringify([r.p.ms, r.info.vol]));
  r = await bring('arc.svg', svg('30mm', '30mm', '0 0 30 30', '<path d="M5 15 A10 10 0 0 1 25 15 Z"/>'));
  check('arcs: a half disc of r10', Math.abs(r.info.vol - Math.PI * 100) < 3 && Math.abs(r.p.ms[2] - 10) < 0.1, JSON.stringify([r.p.ms, r.info.vol]));
  r = await bring('styled.svg', svg('20mm', '10mm', '0 0 20 10', '<style>.a{fill:#00ff00}</style><rect class="a" width="20" height="10"/><rect x="5" width="5" height="10" style="fill:none;stroke:none"/><text x="2" y="8">Hi</text>'));
  check('style rules are read, unfilled shapes add nothing, and text is skipped with a note', Math.abs(r.info.vol - 400) < 1 && /1 text item/.test(r.toast), r.toast);
  r = await bring('over.svg', svg('20mm', '20mm', '0 0 20 20', '<rect width="20" height="20" fill="#000"/><rect width="20" height="20" fill="#fff"/>'));
  check('a shape covered completely by a later one leaves no colour behind', !r.p.cmap && Math.abs(r.info.vol - 800) < 1);
};
