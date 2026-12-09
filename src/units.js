// units: number rounding, display formatting and world <-> printer coordinates.
// World is Y-up (three.js). Printer coordinates are Z-up: X = x, Y = -z, Z = y. All lengths in mm.
export const r3 = v => Math.round(v * 1000) / 1000;
export const fmt = v => String(+(+v).toFixed(2));
export const toPrinter = a => [a[0], -a[2], a[1]];
export const sizePrinter = a => [a[0], a[2], a[1]];
export const axisName = a => ({ x: 'X', y: 'Z', z: 'Y' })[a];

// display units: the model always stores mm; prefs.units ('mm' or 'in') only changes what is shown and typed
import { prefs } from './state.js';
export const IN = 25.4;
export const unitLabel = () => prefs.units === 'in' ? 'in' : 'mm';
export const toUnit = mm => prefs.units === 'in' ? mm / IN : mm;
export const fromUnit = v => prefs.units === 'in' ? v * IN : v;
export const fmtLen = mm => prefs.units === 'in' ? String(+(mm / IN).toFixed(3)) : fmt(mm); // number only
export const fmtLenU = mm => fmtLen(mm) + ' ' + unitLabel();                                  // number and unit
