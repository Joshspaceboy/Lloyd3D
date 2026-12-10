// units: number rounding, display formatting and world <-> printer coordinates.
// World is Y-up (three.js). Printer coordinates are Z-up: X = x, Y = -z, Z = y. All lengths in mm.
export const r3 = v => Math.round(v * 1000) / 1000;
export const fmt = v => String(+(+v).toFixed(2));
export const toPrinter = a => [a[0], -a[2], a[1]];
export const sizePrinter = a => [a[0], a[2], a[1]];
export const axisName = a => ({ x: 'X', y: 'Z', z: 'Y' })[a];

// rotations shown to people: degrees about the printer's X, then Y, then Z (fixed axes). A part stores rot as world
// Euler angles (model.js); C turns world vectors into printer ones.
import { rotMat, rotOf, matMul } from './model.js';
const C = [1, 0, 0, 0, 0, -1, 0, 1, 0], CT = [1, 0, 0, 0, 0, 1, 0, -1, 0], DEG = Math.PI / 180;
// world rotation matrix for printer angles [x, y, z]
export function printerTurn([a, b, c]) {
  const [ca, sa, cb, sb, cc, sc] = [Math.cos(a * DEG), Math.sin(a * DEG), Math.cos(b * DEG), Math.sin(b * DEG), Math.cos(c * DEG), Math.sin(c * DEG)];
  const P = matMul(matMul([cc, -sc, 0, sc, cc, 0, 0, 0, 1], [cb, 0, sb, 0, 1, 0, -sb, 0, cb]), [1, 0, 0, 0, ca, -sa, 0, sa, ca]);
  return matMul(matMul(CT, P), C);
}
export const rotFromPrinter = angles => rotOf(printerTurn(angles));
export function rotToPrinter(rot) {
  if (!rot) return [0, 0, 0];
  const P = matMul(matMul(C, rotMat(rot)), CT), b = Math.asin(Math.max(-1, Math.min(1, -P[6]))), r = v => Math.round(v / DEG * 1000) / 1000 + 0;
  return Math.abs(P[6]) < 0.99999 ? [r(Math.atan2(P[7], P[8])), r(b), r(Math.atan2(P[3], P[0]))] : [0, r(b), r(Math.atan2(-P[1], P[4]))];
}

// display units: the model always stores mm; prefs.units ('mm' or 'in') only changes what is shown and typed
import { prefs } from './state.js';
export const IN = 25.4;
export const unitLabel = () => prefs.units === 'in' ? 'in' : 'mm';
export const toUnit = mm => prefs.units === 'in' ? mm / IN : mm;
export const fromUnit = v => prefs.units === 'in' ? v * IN : v;
export const fmtLen = mm => prefs.units === 'in' ? String(+(mm / IN).toFixed(3)) : fmt(mm); // number only
export const fmtLenU = mm => fmtLen(mm) + ' ' + unitLabel();                                  // number and unit
