// text: fonts and text layout for text parts (model.js). Pure: no three.js; geom.js makes the solid from the outline.
// Bundled fonts are Google Fonts under the SIL Open Font License (src/fonts/OFL.txt; each font's copyright line is
// read from the font itself); imported TTF, OTF and WOFF fonts live in the model's font library (model.fonts).
// Layout is done here glyph by glyph (advance widths and kerning), not with opentype.js's text shaping, which
// refuses some fonts' substitution tables.
import { parse } from 'opentype.js';
import { fonts as library } from './model.js';
import OFL from './fonts/OFL.txt';
import montserrat from '@fontsource/montserrat/files/montserrat-latin-700-normal.woff';
import archivoBlack from '@fontsource/archivo-black/files/archivo-black-latin-400-normal.woff';
import oswald from '@fontsource/oswald/files/oswald-latin-700-normal.woff';
import arvo from '@fontsource/arvo/files/arvo-latin-700-normal.woff';
import bebas from '@fontsource/bebas-neue/files/bebas-neue-latin-400-normal.woff';
import sairaStencil from '@fontsource/saira-stencil-one/files/saira-stencil-one-latin-400-normal.woff';
import pacifico from '@fontsource/pacifico/files/pacifico-latin-400-normal.woff';
import bangers from '@fontsource/bangers/files/bangers-latin-400-normal.woff';
import fredoka from '@fontsource/fredoka/files/fredoka-latin-700-normal.woff';
import pressStart from '@fontsource/press-start-2p/files/press-start-2p-latin-400-normal.woff';

export { OFL };
// id -> { name, bytes, note }; the first is the default
export const BUNDLED = {
  montserrat: { name: 'Montserrat Bold', bytes: montserrat, note: 'clean, the default' },
  'archivo-black': { name: 'Archivo Black', bytes: archivoBlack, note: 'heavy, embosses well' },
  oswald: { name: 'Oswald Bold', bytes: oswald, note: 'narrow' },
  arvo: { name: 'Arvo Bold', bytes: arvo, note: 'slab serif' },
  'bebas-neue': { name: 'Bebas Neue', bytes: bebas, note: 'tall capitals' },
  'saira-stencil': { name: 'Saira Stencil One', bytes: sairaStencil, note: 'stencil: letter centres stay attached' },
  pacifico: { name: 'Pacifico', bytes: pacifico, note: 'joined script: prints as one piece' },
  bangers: { name: 'Bangers', bytes: bangers, note: 'comic' },
  fredoka: { name: 'Fredoka Bold', bytes: fredoka, note: 'rounded' },
  'press-start': { name: 'Press Start 2P', bytes: pressStart, note: 'pixel' }
};
export const DEFAULT_FONT = 'montserrat';
const parsed = new Map(); // font id -> opentype font
const bufOf = u8 => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
// the opentype font for an id (bundled id, or an imported font's library key), or null when it isn't available
export function fontOf(id) {
  if (parsed.has(id)) return parsed.get(id);
  const b = BUNDLED[id] ? BUNDLED[id].bytes : library.get(id) ? library.get(id).bytes : null; if (!b) return null;
  let f = null; try { f = parse(bufOf(b)); } catch (e) { f = null; }
  parsed.set(id, f); return f;
}
// a font's own name for itself, and its copyright line (for the licence list)
export const familyOf = f => { const n = f && f.names && (f.names.windows || f.names.unicode || f.names.macintosh || f.names); const g = k => n && n[k] && (n[k].en || Object.values(n[k])[0]); return { family: g('fontFamily') || 'Font', full: g('fullName') || g('fontFamily') || 'Font', copyright: g('copyright') || '' }; };
// every font a text part can use: bundled first, then imported ones
export const fontChoices = () => [...Object.entries(BUNDLED).map(([id, b]) => ({ id, name: b.name, note: b.note })), ...[...library.entries()].map(([id, f]) => ({ id, name: f.name, note: 'imported' }))];
// the bundled fonts' licence lines: [{ name, copyright }]
export const licences = () => Object.entries(BUNDLED).map(([id, b]) => ({ name: b.name, copyright: familyOf(fontOf(id)).copyright }));

/* layout: spec = { txt, font, fs (capital letter height, mm), al ('l', 'c' or 'r') }. Returns the outline as closed
   contours in mm (x right, y up, centred on the box round them) and the box's size { contours, w, d }, or null when
   the font is missing. Curves are flattened into short straight pieces (about 0.2 mm, fewer on small letters). */
export function layoutText(spec) {
  const f = fontOf(spec.font); if (!f) return null;
  const upm = f.unitsPerEm || 1000, cap = (f.tables.os2 && f.tables.os2.sCapHeight > 0 ? f.tables.os2.sCapHeight : 0.7 * upm) / upm;
  const size = Math.max(0.1, spec.fs) / cap, k = size / upm, lineH = ((f.ascender || upm * 0.8) - (f.descender || -upm * 0.2) + ((f.tables.hhea && f.tables.hhea.lineGap) || 0)) * k;
  const lines = String(spec.txt || '').split(/\r?\n/), placed = [];
  lines.forEach((line, li) => {
    const gs = [...line].map(ch => f.charToGlyph(ch)); let x = 0; const at = [];
    gs.forEach((g, i) => { at.push(x); x += (g.advanceWidth || 0) * k; if (i + 1 < gs.length) { try { x += f.getKerningValue(g, gs[i + 1]) * k; } catch (e) {} } });
    placed.push({ gs, at, w: x, y: -li * lineH });
  });
  const width = Math.max(...placed.map(l => l.w), 0), contours = [], seg = 0.2;
  for (const l of placed) {
    const off = spec.al === 'l' ? 0 : spec.al === 'r' ? width - l.w : (width - l.w) / 2;
    l.gs.forEach((g, i) => {
      const cmds = g.getPath(off + l.at[i], -l.y, size).commands; let cur = null, start = null, px = 0, py = 0;
      const put = (x, y) => { cur.push([x, -y]); px = x; py = y; }; // opentype paths run y down: flip to y up
      for (const c of cmds) {
        if (c.type === 'M') { if (cur && cur.length > 2) contours.push(cur); cur = []; start = [c.x, c.y]; put(c.x, c.y); }
        else if (c.type === 'L') put(c.x, c.y);
        else if (c.type === 'Q' || c.type === 'C') {
          const len = Math.hypot(c.x1 - px, c.y1 - py) + (c.type === 'C' ? Math.hypot(c.x2 - c.x1, c.y2 - c.y1) + Math.hypot(c.x - c.x2, c.y - c.y2) : Math.hypot(c.x - c.x1, c.y - c.y1));
          const n = Math.max(2, Math.min(24, Math.ceil(len / seg))), x0 = px, y0 = py;
          for (let s = 1; s <= n; s++) {
            const t = s / n, u = 1 - t;
            if (c.type === 'Q') put(u * u * x0 + 2 * u * t * c.x1 + t * t * c.x, u * u * y0 + 2 * u * t * c.y1 + t * t * c.y);
            else put(u * u * u * x0 + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t * t * t * c.x, u * u * u * y0 + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t * t * t * c.y);
          }
        } else if (c.type === 'Z') { if (cur && cur.length > 2) contours.push(cur); cur = null; if (start) { px = start[0]; py = start[1]; } }
      }
      if (cur && cur.length > 2) contours.push(cur);
    });
  }
  if (!contours.length) return { contours, w: 0, d: 0 };
  let mnx = Infinity, mny = Infinity, mxx = -Infinity, mxy = -Infinity;
  for (const c of contours) for (const [x, y] of c) { if (x < mnx) mnx = x; if (x > mxx) mxx = x; if (y < mny) mny = y; if (y > mxy) mxy = y; }
  const cx = (mnx + mxx) / 2, cy = (mny + mxy) / 2;
  for (const c of contours) for (const q of c) { q[0] -= cx; q[1] -= cy; }
  return { contours, w: mxx - mnx, d: mxy - mny };
}
// a text part's size before sc (world x, y, z: width, thickness, height of the lines on the page), or null
export function textSize(spec) { const L = layoutText(spec); return L ? [+L.w.toFixed(4) || 0.1, spec.h, +L.d.toFixed(4) || 0.1] : null; }
// a font file the person picked: its family name, or null when it can't be read
export function readFont(bytes) { try { const f = parse(bufOf(bytes)); return familyOf(f).full; } catch (e) { return null; } }
