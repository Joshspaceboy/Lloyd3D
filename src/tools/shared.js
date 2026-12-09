// shared helpers for tools.
// Tool interface (every file in tools/ exports one object like this):
//   id, name, hint, icon (SVG inner markup)
//   castOpts()        -> options for cast(): which things the aim ray may hit
//   aim(hit, target)  -> list of tooltip lines; sets st.aim and the ghost for the pending action
//   primary()         -> left click
//   secondary()       -> right click
export const partName = p => (p.kind === 'hole' ? 'Hole' : p.type === 'box' ? 'Box' : 'Cylinder') + ' ' + p.id + (p.locked ? ' (locked)' : '');
export const HOLE_RED = 0xff5a4e;
export const ACCENT = 0xff7a1a;
