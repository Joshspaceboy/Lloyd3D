# Lloyd3D

**The hobbyist's dream 3D model maker.**

Lloyd3D is a free 3D modeler for 3D printing that works like building in Minecraft with Axiom. You fly around your part with WASD, pick tools from a hotbar, and click to place, drill, push, pull and paint. Every part comes out printable.

## Try it

Open `docs/index.html` in a browser, or the hosted version on GitHub Pages once it's enabled. Windows, keyboard and mouse.

## Controls

| Input | Action |
| --- | --- |
| W A S D | Fly |
| Space / Shift | Up / down |
| Scroll | Shrink or grow yourself |
| 1–9 | Hotbar tools (drag to rearrange). Default: Select/Move, Shape, –, –, Push/pull, Drill, –, Paint, Measure |
| Press or hold 1 | Switch between Select and Move |
| Q | Switch between mouse-look and a free cursor |
| Press or hold 2 | Change shape (box, cylinder, prism) |
| Alt + scroll | Resize the shape before placing it, or the selection or carried part; with faces selected, taper them |
| Left click | Use tool |
| Right click | Remove, push in, cancel |
| Click (Select) | Pick a face, edge or corner |
| Drag (Select, cursor mode or flat views) | Box select whole parts |
| Double-click or Alt + click / Alt + drag (Select) | Pick the whole part / carry it |
| Ctrl + click (Select) | Add to or remove from the selection |
| E | Extrude the selected faces one grid step |
| Ctrl + click (Move) | Add to the selection |
| Middle click | Pick colour and size from a part |
| Press or hold 8 | Paint tools: Bucket, Face, Brush, Spray, Pattern (right click with any of them picks up a colour) |
| Arrows on the selection | Drag to move parts, faces, edges or corners along X, Y or Z |
| Delete / J / Shift+J / L | Delete, hide, show all, lock the selection |
| X | Delete what you aim at |
| M / Shift + M | Mirror X / Y on or off (placed parts get linked mirrored twins) |
| Rotate plates on the selection | Click for a 90° turn about X, Y or Z |
| R | Rotate 90° |
| G, [ ] | Snap on/off, grid size |
| H | Carve mode: the Shape tool's shape cuts a chunk out of what you aim at |
| Follow surfaces / Tilt X Y Z (Shape tool, Drill) | Stand square to curved and slanted faces or square to the axes; turn what you place by exact angles |
| Rotate X Y Z (part panel) | Exact rotation of the selected part, holes included |
| C | Next filament colour |
| Tab | Fly, Top, Front, Right views |
| V (or the Walk button) | Walk mode: gravity and collision with your model, like Minecraft creative |
| Space / double-tap Space (walk) | Jump / start or stop flying (Space up, Shift down) |
| Double-tap W / Shift (walk) | Sprint / sneak |
| Scroll (walk) | Grow or shrink about your feet; growing stops when there's no room |
| Ctrl + Z / Ctrl + Y (or Ctrl + Shift + Z) | Undo / redo (plain Z / Y work too) |
| Ctrl + C / Ctrl + X / Ctrl + V | Copy, cut, paste the selected parts (with their holes); paste lands where you aim |
| F | Frame the model |
| Enter | Done: clear the selection, drop a carried part, or (Line and Modeling tools, coming) finish the shape |
| Esc | Cancel a move, or clear the selection |
| Ctrl + S / Ctrl + O | Save / open a project file (.lloyd3d.json); you can also drop one on the window |
| Ctrl + Shift + S | Save only the selected parts as a project file |
| File (top left) | New project, open, import an STL, OBJ or 3MF (or a saved piece) into this model (or drop the file on the window), load sample, save, save selection, export print files for the whole model or the selection |

## What works now (v0.5)

a mechanical kit (spur gears with involute teeth and a mesh helper that snaps a second gear to the right distance with its teeth lined up, bevel gears (Add its mate puts the meshing gear at 90° in place), GT2 belt pulleys, gear racks (Add a rack under any spur gear), metric threads as threaded rods or threaded holes (M3 to M20 or your own Ø and pitch), standoffs, rounded boxes, and in the Drill: screw holes for M2 to M8 with clearance, counterbore, countersink, heat-set insert or self-tap, and nut traps as a pocket, drop-in or side slot, a Light puck kind on the Drill for lamps (a pocket the size of a tea light or LED puck plus a little wiggle room, so the light drops in flush)), Measure for distances, angles and bounding sizes, line up and space evenly for selected parts, a section view that cuts the view along X, Y or Z to see inside, lay flat (click a face to put it on the bed), bake holes in (a part and its holes become one fixed mesh), a bottom chamfer against elephant's foot, shell any part (closed, with a drain hole) or lamp-hollow it (open bottom, a roof that never overhangs past 45°, made for Minecraft builds), split a part at the section cut into two halves with pegs and fitted holes, a Joint tool for print-in-place hinges, ball joints, links and chains (click where two parts meet and each part joins its own side, cut clear of the other with the print gap; a gap check warns when something would fuse a joint), a printer fit setting added to holes, nut traps, bores and gear spacing, with a test-fit card to find yours, 3D texture painting (a Colour / Texture switch in the Paint slot: Bucket, Face, Brush and Spray put real relief on a part instead of colour, Brush and Spray with Softness and Strength, and an eraser (Erase, or Shift-drag) smooths it away: Indent, Honeycomb, Concrete, Skin, Stone, Scales, Feathers, Fur, Wood grain, Bark, Brick and Knurling, each with a size, a depth and Raise, Sink or Centred, and settings of its own; scales, feathers, grain, bark and knurling lie along a Flow (an axis, out from where you click, a brush stroke's own direction, or combed with the Comb); worked out in 3D so there are no seams; the part stays one watertight piece, sharp edges stay crisp, holes stay smooth and the bottom stays flat on the bed; detail down to 0.2 mm with a Light preview toggle; checked against a Printer setting of line width and layer height; fur prints three ways: Tufts in the surface, Loops (thousands of flat tabs two lines wide and just under a layer tall that each print as one loop of plastic, the method behind printed fluffy animals) or Bridges (strands out to a wall you remove, then heat and brush); Colours by height prints a texture in 2 to 4 filament slots from its gaps to its tips, dark mortar under light stones or pale tips on fur tufts, cut exactly where each colour starts so the bands print crisp; Your picture turns any grey picture into relief, white high and black low, tiled over the part and reading the right way round on every side; presets: 13 starters (dragon scales, fish scales, bird feathers, short fur, elephant skin, golf ball, honeycomb grip, rough concrete, oak bark, pine planks, cobblestones, brick wall, diamond knurl) and your own, saved with the model; textures build in the background, so the screen keeps moving while one is worked out), Paint tools (Bucket and Face that fill over everything or only the colour you click, Brush, Spray, and Pattern (Alt+click covers the whole part) with a texture creator for stripes, checks, dots, speckle and camo from your slot colours, cut exactly along the pattern so edges are crisp; dots and camo are drawn in pixels with a Detail setting from blocky to round; Image puts any picture on a face (or Alt+click, on every side) in the filament colours you pick, each pixel the nearest one, with Colours from picture to choose them for you, Dither shades to mix dots where a shade falls between two filaments, and see-through parts left unpainted; exports as a painted 3MF and a colour OBJ), drilling and placing on curved sides and slanted faces (holes go straight in toward the centre at any angle, 5° steps with snap on), carve mode (any shape cuts chunks away), Make pocket (a cavity shaped like a selected part, with printer clearance, for magnets, coins and other inserts), walk mode (gravity, jumping, stepping up ledges, collision with the real cut model, Minecraft-style double-tap flying, and you can still build and paint), copy, cut and paste, a Select tool that picks faces, edges and corners (with box select, double-click for the whole part and Ctrl to add), editable solids (moving an edge or corner, extruding with E or tapering a face turns a box or prism into one), fly camera with player scale and a Q cursor toggle, a rearrangeable 9-slot hotbar, Text as a shape (stands on the face you aim at, letters upright; embossed in Add mode, debossed in Carve mode; ten bundled Google Fonts under the SIL Open Font License, see FONT-LICENSES.md, plus your own TTF, OTF or WOFF fonts, saved with the model), STL, OBJ (with its MTL colours) and 3MF import (including Orca, Bambu and PrusaSlicer project files with their painted colours, printed in your nearest slots or, one click, in the file's own colours; repaired as it comes in: corners welded, broken triangles dropped, faces turned outward, small gaps filled; you can move, turn, scale, mirror, drill, paint and export it; a one-click inch fix), a Scale tool (drag a face handle to stretch along one axis or a corner to scale evenly, typed sizes, attached holes keep their size; a cylinder stretched sideways becomes an oval, and a torus, cone or capsule pulled out of round keeps an exact stretch you can remove), build walls (an X and/or Y wall to build against, centred or at a typed position; a helper only, never printed), the Modify slot (7) with Scale: Revolve (turn a part, or every selected part at once, about an axis you click, one through their centre or one through the middle of the build plate, like a lathe: a profile becomes a vase, bowl or ring), Copies (along a line or round a circle; a rise per copy makes spirals and staircases), Twist (any part, end to end about its own axis, holes and all) and Mirror (a mirrored copy or a flip, across X, Y or Z), reference images (pin a photo, drawing or blueprint in the world, lying on the plate or standing to face the front or side, at a typed size or one set by two points a known distance apart, and trace over it with any tool; see-through, optionally over the parts, mirrored or turned; saved with the project, never printed; Add picture in the World panel or drop pictures on the window), Fill carves with colour in the part panel (each Chisel stroke, groove or debossed lettering gets a flush inlay in the colour you pick: kintsugi seams, coloured lettering; carves can cut only the part they're carved into, so what you put back in stays), Mold, Chisel and Smooth sharing slot 5 with Push / pull (Smooth: drag a soft brush over rough Chisel edges, Mold seams or bumps to round them over, with a strength; Mold and Chisel: drag a pen over a part to add material or cut a groove along the stroke, or click for one dab; ball, cube, disc or blade pen with a size (Alt+scroll) and a depth; each stroke is a part of its own, so undo, move, recolour or delete it like any part), a Sketch tool sharing slot 3 with Line (draw an outline on any surface, close it, then pull it up into a solid or draw a path for it to follow; outlines and paths can be straight, smooth, Bezier or arcs; twist and taper along the way; Carve cuts it in), extrude along a path (pick any flat face with the Select tool, press P and draw the path the face follows), a Modeling tool (click rows of points that join into a surface: smooth, Bezier or flat lofts, a smart surface through scattered points, triangle fans and strips, or a convex hull; closed rows make solids, with caps or open as a cup or tube; open surfaces get a thickness so they always print; E lifts the point you are placing off the surface, so rows can be drawn in the air and stacked into vases), a Line tool (click points on the model to draw a line with a thickness: straight, smooth, Bezier, arcs or hanging like a chain; round, square, flat or triangle profile; a thickness per point; closed loops; aim at another line's end to carry on from it or join it, so a Bezier can turn into an arc; a Thread option twists 2 to 6 cords round the line into a rope that prints as one piece, knots included; E lifts the point you are placing off the surface (the same in every tool that places points, and on picked points with the Select tool, where Insert adds a point); Stick to part sinks a line drawn on a part half into it and attaches it, so it prints as one piece and moves with the part; Carve cuts a groove; a line that crosses itself still prints as one piece; its points are moved, added and removed with the Select tool), one Shape tool with 12 shapes (box, cylinder, n-sided prism, sphere, cone, torus, wedge, pyramid, tube, capsule, supersphere, superellipse), any of them hollow with an open top or open ends, smooth blend (a radius in the part panel rounds the seam where a part meets the solids it touches, as if they melted together; only inside corners fill, so flush faces stay flat), resting on the surface or centred on the point you aim at, with a shape wheel; tapering a cylinder's cap makes a cone, live mirror symmetry, project files, snap grid plus snapping to part corners, edges, face and hole centres, holes (drill presets M2–M6, heat-set, self-tap), push/pull, move with XYZ arrows and a coordinate box, multi-select, hide and lock, paint with 16 filament slots and a colour-triangle mixer, measure, top/front/right views, editable bed size, mm or inches, background and plate colours, overhang check, a thin-wall check (walls under two printed lines shown in amber, with the thinnest and whether it is too thin to print at all), and export to a zip holding a 3MF (colours per slot) and an STL, Export OBJ (one file, corners coloured by slot), or Export for the slicer: one 3MF that opens in Bambu Studio, Orca or PrusaSlicer in the middle of the bed with each colour set to its filament. It opens on a start menu: resume where you left off, start a new project (it offers to save the current one to a file first) or open one. File > About Lloyd3D has the licence, credits and links to Joshua's other work.

Follow curved and slanted surfaces has an "Only at 90°" choice: shapes, cutters and drilled holes still start at the point you aim at on a ball or a slant, but stand straight along X, Y or Z, for flat, square cuts on round parts; on a side wall or underside the shape turns to stand out of it.

Trim (part panel): sliders cut a part back from its top, bottom, left, right, front or back, any of them at once; a ball trimmed 50% from the bottom is a dome, and it stays on the plate. Pick a corner of a box or other flat-faced part and press Delete to round it off (the edge through it that runs the way you are looking).

Round or bevel any edge: pick edges (or faces, to do every edge round them, or a cylinder's cap for its rim) with Select and press Round, Bevel or Sharp, or do every edge of a part from its panel. Works on boxes, wedges, pyramids, prisms, cylinders, cones and flat-faced parts; rounds that meet at a corner join in a mitre, and inside corners fill in.

Joiners for parts printed apart (Shape tool > Joiner): dovetails, press-fit pins, snap-fit hooks and living hinges. Add mode makes the piece that sticks out; Carve mode cuts its matching slot or hole, grown by your printer fit (a pin's hole only a little, so it presses in tight).

Its look is its own: Nestwork, woven strands over a honeycomb of hex cells in warm woods, straw gold and owl amber, with the plates set inside a dim wooden bird house. File > Appearance… switches to Classic (the original dark grey), puts a studio gradient or a plain colour round the plates, and sets the plates' colour and the highlight colour.

Build plates: up to 9, laid out round the first (+ in the top-left panel adds one). Click a plate's number to work on it, send selected parts to another plate (or a new one) from the part panel, and tick Only this to hide the other plates and what is on them. All plates are the bed's size; export and Weight and cost take the plate you are on.

Lattices (part panel): cut a solid into an open gyroid lattice for a light, strong part, or give it a Shell or Lamp wall and turn that wall into a gyroid or Voronoi web, the classic Voronoi lamp shade. Cell size, wall thickness and New pattern change the look.

Lithophanes: File > Lithophane from a picture… turns a photo into a thin plate that shows the picture when light shines through it: flat, curved, or a closed lampshade to go round a light, with a border, the thinnest and thickest you want, and an Invert switch.

Import an SVG drawing (File > Import, or drop it on the window) and it comes in as a solid 2 mm thick, at its own size when the file has one: every fill colour kept for multi-colour prints, lines turned into their outlines, cut-out holes as drawn. Good for logos, name plates, stencils and cookie cutters; Scale or the size fields set its thickness.

File > Weight and cost… shows the grams, metres of filament and cost of the model or the selection, per colour, with your material, spool price, infill and wall lines (close to what slicers say).

Coming next: the Sculpt tool (a moldable sphere with brushes).

## Development

```
npm install
npm run build   # writes docs/index.html
npm test        # build + smoke tests
```

Source is in `src/`, one module per job. See `CLAUDE.md` for the structure and the rules every change follows.

## Desktop app (Windows)

`desktop/` wraps the same page in an Electron window: no browser around it, and every save (print files, the slicer 3MF, projects) goes straight to disk through a Save dialog that remembers your folder. F11 is full screen.

Releases are made by pushing a version tag such as `v0.5.0`: the **Desktop app** workflow builds `Lloyd3D-Setup-<version>.exe` and publishes it as a GitHub release. Once installed, the app keeps itself up to date: it checks for a new release when it starts and every few hours, downloads it in the background, and installs it when you close the app (or right away with Restart now). Running the workflow by hand only builds an installer to try. It is not code-signed, so Windows SmartScreen asks once: More info → Run anyway.

File > Options… sets how it draws and works: which graphics card (high-performance or power-saving), resolution, edge smoothing, how many texture threads build at once, Light preview at start, and in the app how much memory it may use for big models.

To run it from the source:

```
npm install && npm run build
cd desktop && npm install && npm start
```

## License

AGPL-3.0. Free to use and modify; if you share or host a modified version, share its source too.
