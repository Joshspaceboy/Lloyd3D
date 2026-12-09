// units: number rounding, display formatting and world <-> printer coordinates.
// World is Y-up (three.js). Printer coordinates are Z-up: X = x, Y = -z, Z = y. All lengths in mm.
export const r3 = v => Math.round(v * 1000) / 1000;
export const fmt = v => String(+(+v).toFixed(2));
export const toPrinter = a => [a[0], -a[2], a[1]];
export const sizePrinter = a => [a[0], a[2], a[1]];
export const axisName = a => ({ x: 'X', y: 'Z', z: 'Y' })[a];
