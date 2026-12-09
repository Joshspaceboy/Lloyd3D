// model: the document. Plain JSON parts, palette and version. The single source of truth.
// Only ops.js changes it (through commit). Other modules read it.
export const AX = 'xyz';
export const SAVE_VERSION = 1;
export const DEFAULT_BED = [256, 256, 256]; // printer width X, depth Y, height Z in mm
export const DEF_PAL = ['#ff7a1a', '#1d1d20', '#f4f1ea', '#e23b2e', '#1f6fe0', '#2fa35a', '#f5c518', '#8c9096'];
export const hexOk = h => /^#[0-9a-f]{6}$/i.test(h);

export let doc = { version: SAVE_VERSION, parts: [], nextId: 1, palette: DEF_PAL.slice(), bed: DEFAULT_BED.slice() };

export function replaceDoc(d) {
  doc = { version: SAVE_VERSION, parts: d.parts, nextId: d.nextId, palette: Array.isArray(d.palette) && d.palette.length === 8 ? d.palette : DEF_PAL.slice(),
    bed: Array.isArray(d.bed) && d.bed.length === 3 && d.bed.every(v => v > 0) ? d.bed : DEFAULT_BED.slice() };
}
export const snapshot = () => JSON.stringify(doc);

export function validDoc(d) {
  return d && Array.isArray(d.parts) && typeof d.nextId === 'number' && d.parts.every(p => p && Array.isArray(p.p) && (p.type === 'box' ? Array.isArray(p.s) : p.type === 'cyl'));
}

// bed boundary in world coordinates: x within ±w/2, z within ±d/2, y from 0 to h
export const bedWorld = () => ({ w: doc.bed[0], d: doc.bed[1], h: doc.bed[2] });
export const partById = id => doc.parts.find(p => p.id === id);
export const kids = id => doc.parts.filter(p => p.parent === id);

// extent of a part along x, y, z (world), in mm
export function ext(p) { if (p.type === 'box') return p.s.slice(); const e = [p.d, p.d, p.d]; e[AX.indexOf(p.axis)] = p.h; return e; }
export function bbox(p) { const e = ext(p); return { min: p.p.map((v, i) => v - e[i] / 2), max: p.p.map((v, i) => v + e[i] / 2) }; }
// bounding box around several parts (ids), or null
export function groupBox(ids) {
  const bs = ids.map(partById).filter(Boolean).map(bbox); if (!bs.length) return null;
  return { min: [0, 1, 2].map(i => Math.min(...bs.map(b => b.min[i]))), max: [0, 1, 2].map(i => Math.max(...bs.map(b => b.max[i]))) };
}
export function overlap(a, b) { for (let i = 0; i < 3; i++) if (a.max[i] < b.min[i] || a.min[i] > b.max[i]) return false; return true; }

export function sample() {
  return {
    nextId: 7, palette: DEF_PAL.slice(), parts: [
      { id: 1, type: 'box', kind: 'solid', p: [0, 2.5, 0], s: [60, 5, 30], color: 0, parent: null },
      { id: 2, type: 'box', kind: 'solid', p: [0, 22.5, -12.5], s: [60, 35, 5], color: 0, parent: null },
      { id: 3, type: 'cyl', kind: 'hole', p: [-20, 2.5, 3], d: 4.5, h: 5, axis: 'y', color: 0, parent: 1 },
      { id: 4, type: 'cyl', kind: 'hole', p: [20, 2.5, 3], d: 4.5, h: 5, axis: 'y', color: 0, parent: 1 },
      { id: 5, type: 'cyl', kind: 'hole', p: [0, 30, -12.5], d: 5.5, h: 5, axis: 'z', color: 0, parent: 2 },
      { id: 6, type: 'box', kind: 'solid', p: [55, 4, 25], s: [20, 8, 20], color: 1, parent: null }
    ]
  };
}
