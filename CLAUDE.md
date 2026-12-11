# Lloyd3D — working rules

Lloyd3D is a voxel-game-style (Minecraft + Axiom) 3D modeler for 3D printing. The design doc is the source of truth for what to build: https://claude.ai/artifact/SQaLNh5RjjAoCg3gz3rhZJ

## Change rules (follow on every addition or fix)

1. **Read first.** Read the files the change touches before writing anything.
2. **Name the blast radius.** List the files and functions that will change. Touch only those.
3. **Edit, never rebuild.** Never rewrite a working module wholesale. A new tool is a new file in `src/tools/` plus one line in `src/tools/index.js`.
4. **Data changes are additive.** New part fields get defaults; old saved models must still load (`SAVE_VERSION` in `src/model.js`).
5. **Run the checks for this change only.** Put the change's checks in their own file, `tests/checks/<name>.mjs`, and run just that with `npm run check -- <name>` (seconds, on a fresh page with the sample). Run the full suite (`npm test`, about 10 minutes) only when Joshua asks, which he does for bugs. Fix anything that broke before committing. Every new tool gets a check file.
6. **Log it.** Add a line to the change log in the design doc.

## Modules (src/)

Dependencies run one way: `input` → `tools` → `ops` → `model`. `view`, `ui` and `io` read the model; they change it only through `ops`. Modules announce changes with `events.js` instead of importing each other.

| File | Job | Must never |
| --- | --- | --- |
| `model.js` | The document: plain JSON parts, palette, version, reference images (`refs`); part helpers (`ext`, `bbox`); the mesh, font and image libraries kept beside it | Hold three.js objects or UI state |
| `state.js` | Editor state (active tool and shape, snapping, selection, camera, held part, gizmo drag, build walls, the Mold/Chisel pen) and per-browser `prefs` (hotbar layout, units, view colours) | Hold document data |
| `ops.js` | The only code that changes the model; each change is one `commit()` (one undo step) | Touch the scene or the DOM |
| `geom.js` | Pure geometry: part → mesh, hole cutting and export unions with the Manifold engine (WebAssembly; every Manifold object must be `.delete()`d; three-bvh-csg only as fallback), overhang faces | Read the model directly |
| `view.js` | three.js scene from the model: plate, parts, ghosts, cursor, grid patch, build walls and reference images (and where the aim meets them) | Change the model |
| `camera.js` | Fly camera, ortho views, player scale, framing | Change the model |
| `walk.js` | Walk mode: player capsule, gravity, collision with the drawn solids (three-mesh-bvh), double-tap flying, resizing about the feet | Change the model |
| `aim.js` | Pointer state and `cast()`, the aim ray | Contain tool logic |
| `tools/<name>.js` | One tool each: `castOpts`, `aim`, `primary`, `secondary`, optional `scroll`, `gizmo` (move arrows), `handles` (Scale handles), `down`/`drag`/`up`, and the keys `finish` (Enter), `cancel` (Esc), `back` (Backspace), `extrude` (E; gets Shift), `path` (P), and `leave` (switching tools away: finish or drop what is in progress, nothing is left half-drawn) (see `tools/shared.js`). Tools sharing a hotbar slot are listed in `GROUPS` in `tools/index.js` | Call another tool's code (shared helpers go in `shared.js`) |
| `input.js` | Keys, mouse, pointer lock; routes clicks to the active tool | Contain tool logic |
| `ui.js` | HUD, hotbar, inspector, palette, tooltip, toasts | Change the model except through `ops` |
| `paint.js` | Paint layers → coloured triangles: splits the cut surface where colours meet (shared splits, so it stays watertight), resolves Bucket/Face/Brush/Spray/Pattern layers to a slot per triangle; pattern functions | Read the model directly (it gets the part) |
| `mixer.js` | The colour triangle widget (hue ring, saturation/brightness triangle) and colour conversions | Know about the model |
| `io.js` | Autosave (the document in localStorage, imported meshes, fonts and reference pictures in IndexedDB), load, project files (with their meshes), export (zip with 3MF, colour OBJ + MTL, STL; painted models become one shell with a slot per triangle) | Depend on the scene |
| `curves.js` | The Line tool's curve types (straight, Catmull-Rom, Bezier, arcs, catenary) sampled into paths with a radius per sample; bounds; profiles list | Know about three.js or the model |
| `surfaces.js` | The Modeling tool's surface types (lofted rows: Catmull-Rom, Bezier, flat; smart surface; triangle fan and strip; convex hull) as closed triangle meshes: open surfaces thickened with their edges sewn, closed rows capped; what a model still needs (`modelProblem`) | Know about three.js or the model |
| `sweep.js` | Extrusions: an outline (2D, its own curve type) carried along a path (straight pull or drawn path): rotation-minimising rings, mitred at bends, flat on the plane it was drawn on at the start, with twist and end scale; bounds; a quick closed mesh for previews. Revolve frames and bounds | Know about three.js or the model |
| `text.js` | Fonts (bundled OFL Google Fonts, imported fonts from `model.fonts`) and text layout (glyph by glyph, kerning, alignment) into flattened outlines; licence list | Know about three.js |
| `importer.js` | Reading STL (binary and text), OBJ (+ MTL colours) and 3MF (production-extension files via p:path; Orca/Bambu/Prusa paint, filament colours, 3MF colours) into one repaired triangle mesh with a colour per triangle (weld, drop broken triangles, face outward, fill small gaps, count what is still open) | Know about three.js or the model |
| `grid.js`, `units.js`, `events.js` | Grid and part-feature snapping; rounding, printer coordinates and mm/inch display; publish/subscribe | — |
| `main.js` | Wires events, runs the frame loop, boots | Hold feature logic |

## Terms

Part, type (`box`, `cyl`, `prism`, `poly` = editable solid: corners `v` relative to `p` plus faces `f`; sized types with `s`: `sphere`, `supersphere`, `superellipse` (roundness `e`), `wedge`, `pyramid`; axial types with `d` and `axis`: `cone` (`d2` top Ø), `torus` (`t` ring thickness), `capsule`; see `SIZED`/`AXIAL` in `model.js`), sc (optional stretch `[sx, sy, sz]` on a cone, torus or capsule, along its own axes before rot; sizes are before it), `mesh` (imported mesh: `mesh` = key in the mesh library `model.meshes`, kept beside the document, not in it; `ms` = its size before `sc`; `name` = the file; `sc` scales it, negative = mirrored; `cmap` = the slot each of the file's colours prints in), `text` (lettering: `txt`, `font` = bundled id or key in the font library `model.fonts`, `fs` = capital height mm, `h` = thickness, `al` = l/c/r, `ms` = laid-out size before `sc`; a hole debosses), `line` (Line-tool part: points `pts` relative to `p` (kept at the centre of its bounding box), `curve` straight/catmull/bezier/arc/catenary, `th` thickness mm, optional `pth` thickness per point, `prof` round/square/flat/tri (`ft` = a flat line's thickness), `loop`, `sag` = catenary slack, `ends` round/flat, optional `thread` `{ n: 2–6 cords, cd: cord Ø, tw: twists per cm }` (a rope: cords wound round the path, `curves.threadCords`), `ms` = its size before `sc`; built in `geom.js` as convex pieces joined in Manifold; its points are `v` components), `model` (Modeling-tool part: `rows` of points relative to `p` (kept at the centre of its box), `surf` catmull/bezier/flat/smart/hull/fan/strip, `loop` = the rows are closed rings, `caps` both/first/last/none on closed rows, `th` = thickness of an open surface (default 1.6), `ms` = size before `sc`; its points are `v` components numbered through the rows in order, `model.pointsOf`/`rowOf`), `extrude` (extrusion: Sketch tool or a face extruded along a path; outline `prof` ([u, v] points, mm) with curve `pc`, placed at the path's first point in the plane with normal `fn` and axis `fu`; `path` (points relative to `p`) with curve `pcurve`; optional `tw` twist degrees and `sct` end scale; `ms` = size before `sc`; built in `geom.js` as one warped extrusion per stretch, joined; its points (path, then outline) are `v` components), `revolve` (Revolve tool: cross-section `sec` = polygons of [r, y] turned `deg` degrees about the axis through `o` (relative to `p`) along `ax`, 0° pointing along `ar`; `ms` = size before `sc`), twist (optional on any part: `{ a: degrees end to end, ax: 0 x / 1 y / 2 z of the part before rot }`; applied to the cut surface in `geom.js`, `extSquare` allows for it), wall / open (optional hollow: wall mm, open `top` or `both`; a tube is a `cyl` with both open), blend (optional smooth-blend radius mm on a solid: a rounded seam where it meets its partners, the other shown solids within that reach, `model.blendPartners`; built in `geom.js`, waits while a drag or scale is live), component (a face, edge or corner: `{ pid, k: 'f'|'e'|'v', i }`; parts or components are selected, never both), kind (`solid` or `hole`), rot (optional `[rx, ry, rz]` degrees turning a part about its centre, Euler order XYZ; parts without it are square to the axes; `ext`/`bbox` give the turned bounding box), spare (optional: the part a Make-pocket hole doesn't cut), paint (optional list of paint layers on a solid, points in the part's own frame: `model.localOf`; see `paint.js`), patterns (`doc.patterns`, saved texture-creator patterns), hidden and locked (optional part flags), sym / mir / symc (mirror-twin link: group id, [sx, sz] flips, plane centre; twins are rewritten as mirrors of the edited part after every commit), bed (`doc.bed`, the model's build boundary), ref (`doc.refs`, a reference image: a picture pinned in the world to trace over, never printed; `img` = key in the image library `model.images`, `face` top/front/side, `c` centre, `w` width mm, `a` height/width, `turn`, `op` opacity, optional `hidden`, `over`, `flip`; `model.refFrame`; the tool `refscale` scales one by two points and has no hotbar chip (`hidden: true`)), parent (the part a hole moves with), point (`[x, y, z]` in mm), slot (filament colour 0–15; `SLOTS` in `model.js`), hit (where the aim ray lands), aim (what the tool would do; shown as the ghost), commit (one undo step), grid step, fit (printer clearance). Use these words exactly.

## Units and coordinates

All lengths are mm in the model. The world is Y-up (three.js); users see printer coordinates (Z-up), converted only with `toPrinter()` / `sizePrinter()` in `units.js`. Lengths shown or typed in the UI go through `fmtLen()` / `fromUnit()` so the inch option works everywhere.

## Commands

- `npm install` once
- `npm run build` → writes `docs/index.html` (one self-contained page; GitHub Pages serves `docs/`)
- `npm run check -- <name> [<name> …]` → build + only `tests/checks/<name>.mjs` (the usual run; see rule 5)
- `npm test` → build + the full smoke tests + every check file (only when asked; needs Chrome; set `CHROME_PATH` if it isn't at `/usr/bin/google-chrome`)
