// state: editor state that is not part of the document (active tool, snapping, camera, held part).
import * as THREE from 'three';

export const st = {
  plate: 0, platesOnly: false, // build plates: the one being worked on (index into model.PLATE_GRID); show only it (and its parts)
  tool: 'shape', snap: true, snapParts: true, autoGrid: true, grid: 1, hole: false,
  box: [20, 10, 20], cyl: { d: 20, h: 10, axis: 'y' }, prism: { d: 20, h: 10, axis: 'y', sides: 6 }, drill: { i: 1, d: 3.4, depth: 0, kind: 'plain', fit: true, m: 3, head: 'clear', style: 'pocket', at: 3, sl: 20, turn: 0, puck: { d: 76, h: 21, wig: 0.6 } }, // kind plain/screw/nut; fit: plain holes grow by the printer fit; m, head: screw holes; style, at, sl, turn (R): nut traps
  boxR: 0, // Shape tool: rounded edges for the next box (radius mm, 0 = sharp)
  scale: 1, view: 'fly', sel: null, overhang: false, thin: false, active: 0,
  showHoles: false, // always draw hole outlines (otherwise only aimed-at or selected holes show)
  held: null, texLast: null, // the part last given a texture (the Paint panel's Turn 90° and Remove texture act on it when nothing is selected)
   measure: [], cursorMode: false, aim: null,
  measMode: 'dist', // Measure tool: 'dist' (two points), 'angle' (three points, the angle at the middle one) or 'size' (bounding size)
  section: { on: false, ax: 'x', at: 0, flip: false },
  pegs: { n: 2, d: 4, len: 8 },
  joint: { jt: 'hinge', d: 8, h: 24, g: 0.35, turn: 0 }, chainDraft: null, // Joint tool: kind, size Ø, hinge length, print gap, quarter turns (R); the chain being dragged (world points) // Split with pegs: how many, Ø and full length (half in each side) // section view: cut along printer axis ax at printer mm at; flip keeps the other side
  shape: 'box', // active shape inside the Shape tool
  groupPick: { push: 'mold' }, // tool groups: the tool last picked in each (group head -> tool id), kept until the page closes; slot 5 starts on Mold
  // sizes of the other shapes (part fields, model.js); turn = quarter turns about the vertical for shapes R can't swap
  dims: { sphere: { s: [20, 20, 20] }, cone: { d: 20, d2: 0, h: 20, axis: 'y' }, torus: { d: 30, t: 8, axis: 'y' }, wedge: { s: [20, 10, 20], turn: 0 },
    pyramid: { s: [20, 15, 20] }, tube: { d: 20, h: 20, axis: 'y', wall: 2 }, capsule: { d: 10, h: 30, axis: 'y' },
    supersphere: { s: [20, 20, 20], e: 0.4 }, superellipse: { s: [20, 10, 20], e: 0.4 },
    text: { txt: 'Lloyd3D', font: 'montserrat', fs: 10, h: 2, al: 'c', turn: 0 },
    gear: { n: 20, m: 1, h: 6, axis: 'y', bore: { k: 'round', d: 5 }, gk: 'spur', n2: 20, bw: 6 }, // module m (tip Ø = m × (n + 2)); gk spur/bevel/gt2/rack, n2 a bevel's mate's teeth, bw a GT2 belt's width
    thread: { d: 6, pt: 1, h: 20, axis: 'y' }, // a threaded rod or hole: major Ø, pitch
    standoff: { m: 3, head: 'insert', d: 8, h: 8, axis: 'y' },
    joiner: { jk: 'dove', s: [12, 6, 20], t: 1.6, turn: 0 } }, // jk dove/pin/snap/hinge (mech.js JOINERS); s its box; t a snap's beam or a hinge's web
  hollow: { wall: 0, open: [3] }, // Shape tool: hollow what you place (wall mm, 0 = solid; open = the open sides, numbered like trim: 3 = top)
  pivot: 'base',     // Shape and Line tools: 'base' sits the shape on the surface you aim at, 'centre' puts its centre there
  // Line tool: settings for the next line (part fields, model.js) and the line being drawn: { pts (world), pth, nrm }
  line: { curve: 'catmull', prof: 'round', th: 2, ft: 1, loop: false, sag: 1.2, ends: 'round', thread: null, stick: false }, // stick: a line drawn on a part sinks half into it and is attached to it (parent)
  lineDraft: null,
  // Modeling tool: settings for the next model (part fields) and the model being drawn: { rows, nrm (world) }
  modeling: { surf: 'catmull', loop: false, caps: 'both', th: 1.6 },
  lift: 0, // how far the point being placed sits off the surface it lands on (E / Shift+E; Line, Modeling, Sketch; tools/shared.js)
  modelDraft: null,
  // Sketch tool: settings (outline curve pc, mode pull or path, path curve, height h, twist tw, end scale sct) and the
  // sketch in progress: { stage outline/pull/path, o, n, u, v (its plane), pts (outline [u, v]), path (world) }
  sketch: { pc: 'straight', mode: 'pull', pcurve: 'catmull', h: 10, tw: 0, sct: 1 },
  sketchDraft: null,
  // Modify slot settings: revolve angle (and keep the profile), copies (line or circle, count, angle round, rise
  // per copy, turn them), twist (degrees, world axis 0 x / 1 y / 2 z), mirror (world axis, copy or flip)
  revolve: { deg: 360, keep: false, at: 'click', ax: 'y' }, // at: the axis where you click, or through the selection's centre ('centre') or the plate's ('plate') along ax
  copies: { mode: 'circle', n: 6, deg: 360, rise: 0, turn: true },
  twist: { a: 90, ax: 1 },
  mirror: { ax: 0, copy: true },
  // Mold and Chisel: the pen (ball, cube, disc, blade), its size and how deep it sinks into the surface (mm)
  pen: { type: 'ball', size: 4, depth: 1 },
  rnd: { r: 1 }, // Round / Bevel edges: the radius (or bevel size) mm
  smooth: { r: 3, str: 0.6 }, // the Smooth tool: brush radius mm and strength 0–1
  // Scale picture (tools/refscale.js): the reference image being scaled, the tool to go back to, the points clicked
  // on it and the distance between them
  refScale: null,
  selSet: new Set(), // selected part ids; st.sel is the most recently selected one (shown in the inspector)
  comps: [],         // selected components (faces, edges, corners; see model.js). Parts or components are selected, never both
  clip: [],          // copied parts (Ctrl+C / Ctrl+X), plain JSON; pasted with Ctrl+V
  // paint tools: over = Bucket/Face/Pattern cover everything (else only the colour you click); r = brush radius mm;
  // spray density (0-1) and dot size mm; pattern = the texture creator's current pattern (paint.js)
  follow90: false,   // with follow: only quarter turns, standing straight out along X, Y or Z (grid.squareOf): clean, square cuts on balls and curves
  follow: true,      // Shape tool and Drill: stand square to curved and slanted surfaces (off: square to the axes)
  tilt: [0, 0, 0],   // Shape tool and Drill: turn what you place by these printer X, Y, Z degrees (pivoting where you aim)
  paint: { over: false, r: 2, density: 0.35, dot: 0.8 },
  // texture painting (texture.js): on = the paint tools put down textures instead of colours; type = the texture;
  // by = each texture's own settings (size, depth, dir and its type settings), kept while switching; detail (mm);
  // the printable keeps (edges, holes, down); seed (Shuffle)
  texture: { on: false, type: 'stone', by: {}, detail: 0.4, edges: true, holes: true, down: true, seed: 0, soft: 0.5, str: 1, erase: false, comb: false, cols: null }, // cols: colours by height for the next texture { s: slots gaps first, at: stops 0–1 } // soft, str, erase, comb: Brush and Spray (soft edge share, strength, the eraser, the Comb)
  texLight: false, // Light preview: textured parts are drawn coarser while you work (export always builds full detail)
  pattern: { type: 'stripes', slots: [0, 1], size: 4, angle: 0 },
  stroke: null,      // brush or spray stroke in progress (ops.beginStroke)
  boxSel: null,      // box select in progress: [x0, y0, x1, y1] canvas pixels
  drag: null,        // gizmo drag in progress: { ids, before, orig, axis }
  scaling: null,     // Scale tool drag in progress: { ids, own, before, orig, label } (ops.beginScale)
  scaleHoles: false, // Scale tool: resize the holes attached to the parts too (otherwise they only move with them)
  sym: { x: false, y: false, c: [0, 0] }, // symmetry planes: mirror across printer X and/or Y, through world (x, z) = c
  // build walls: helper walls to build against (not part of the model). x = the wall running along printer X, at
  // printer Y = xAt (mm); y = the wall running along printer Y, at printer X = yAt. 0 = through the bed's centre
  walls: { x: false, y: false, xAt: 0, yAt: 0 }
};

/* selection */
export function selectOnly(id) { st.selSet = new Set(id != null ? [id] : []); st.sel = id != null ? id : null; st.comps = []; }
export function toggleSelect(id) {
  st.comps = [];
  if (st.selSet.has(id)) { st.selSet.delete(id); if (st.sel === id) st.sel = [...st.selSet].at(-1) ?? null; }
  else { st.selSet.add(id); st.sel = id; }
}
export const selIds = () => [...st.selSet];
// drop ids that no longer pass keep(id) (deleted or hidden parts)
export function pruneSelection(keep) {
  for (const id of [...st.selSet]) if (!keep(id)) st.selSet.delete(id);
  if (st.sel != null && !st.selSet.has(st.sel)) st.sel = [...st.selSet].at(-1) ?? null;
}

// components: compKey names one; selecting components clears the part selection
export const compKey = c => c.pid + c.k + (Array.isArray(c.i) ? c.i.join('-') : c.i);
export function selectComps(list) { st.selSet = new Set(); st.sel = null; st.comps = list; }
export function toggleComp(c) { const k = compKey(c), had = st.comps.some(x => compKey(x) === k); selectComps(had ? st.comps.filter(x => compKey(x) !== k) : [...st.comps, c]); }
export function pruneComps(keep) { if (st.comps.some(c => !keep(c))) st.comps = st.comps.filter(keep); }

// per-browser preferences (saved by io.savePrefs); never part of the document
export const DEFAULT_HOTBAR = ['select', 'shape', 'line', 'modeling', 'push', 'drill', 'scale', 'paint', 'measure'];
export const DEFAULT_PLATE_COLOR = '#b98d56'; // birch (the plate was '#7a5c30' before Nestwork)
/* Appearance (File > Appearance…): theme nest (Nestwork, Lloyd3D's own style) or classic; the scene round the plates
   birdhouse (inside a bird house), studio (the old dark gradient) or colour (prefs.bg); accent = a colour for the UI's
   highlights, null for the theme's own; the colour choices offered */
export const THEMES = { nest: 'Nestwork', classic: 'Classic' };
export const SCENES = { birdhouse: 'Bird house', studio: 'Studio', colour: 'Plain colour' };
export const PLATE_COLOURS = [['#b98d56', 'Birch'], ['#d6b46c', 'Straw'], ['#6b4528', 'Walnut'], ['#7a5c30', 'Oak'], ['#4b5562', 'Slate'], ['#5d6b3e', 'Moss'], ['#e6e0d2', 'Snow'], ['#2a2f42', 'Night']];
export const ACCENTS = [['#f2a33a', 'Owl amber'], ['#ff7a1a', 'Ember'], ['#8fbf5a', 'Moss'], ['#6fb6e8', 'Sky'], ['#d98fd0', 'Thistle'], ['#e8c07a', 'Straw']];
// fit = clearance in mm that Make pocket adds all round, so the insert fits once printed
// Options: gpu auto/high/low and aa (smoothing) apply when the renderer is made (the next start); res (resolution
// scale 0.5–1), threads (texture workers, 0 = as many as suit the computer) and light (Light preview at start) at once
export const prefs = { theme: 'nest', scene: 'birdhouse', accent: null, hotbar: DEFAULT_HOTBAR.slice(), units: 'mm', bg: null, plateColor: DEFAULT_PLATE_COLOR, showPlate: true, fit: 0.2, line: 0.4, layer: 0.2, known: [], gpu: 'auto', aa: true, res: 1, threads: 0, light: false,
  fil: { mat: 'PLA', dens: 1.24, dia: 1.75, kg: 20, infill: 15, walls: 2 } }; // fil: the filament for Weight and cost (g/cm³, mm, price per kg, infill %, wall lines)
// filament densities, g/cm³ (typical; brands vary a few percent)
export const FILAMENTS = { PLA: 1.24, PETG: 1.27, ABS: 1.04, ASA: 1.07, TPU: 1.21, Nylon: 1.14, 'PLA-CF': 1.3, PC: 1.2 };
export const PREFS_KEY = 'lloyd3d.prefs'; // line, layer: the printer's line width and layer height (mm), what textures are checked against

// fly camera (perspective) and ortho camera (top/front/right) positions
export const fly = { pos: new THREE.Vector3(95, 75, 120), yaw: 0, pitch: 0 };
// walk mode (walk.js): on, flying (double-tap Space), sprint (double-tap W), grounded, velocity in mm/s
export const walker = { on: false, flying: false, sprint: false, grounded: false, vel: new THREE.Vector3() };
export const oc = { c: new THREE.Vector3(0, 15, 0), mpp: 0.3 }; // mpp = mm per screen pixel
