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
| 1–9 | Hotbar tools (drag to rearrange). Default: Move, Shape, –, –, Push/pull, Drill, –, Paint, Measure |
| Q | Switch between mouse-look and a free cursor |
| Press or hold 2 | Change shape (box, cylinder) |
| Alt + scroll | Resize the shape before placing it, or resize the selection or carried part |
| Left click | Use tool |
| Right click | Remove, push in, cancel |
| Shift + click | Add to the selection |
| Middle click | Pick colour and size from a part |
| Arrows on the selection | Drag to move along X, Y or Z |
| Delete / J / Shift+J / L | Delete, hide, show all, lock the selection |
| X | Delete what you aim at |
| M / Shift + M | Mirror X / Y on or off (placed parts get linked mirrored twins) |
| Rotate plates on the selection | Click for a 90° turn about X, Y or Z |
| R | Rotate 90° |
| G, [ ] | Snap on/off, grid size |
| H | Hole mode |
| C | Next filament colour |
| Tab | Fly, Top, Front, Right views |
| Z / Y | Undo / redo |
| F | Frame the model |
| Esc | Cancel a move, or clear the selection |
| Ctrl + S / Ctrl + O | Save / open a project file (.lloyd3d.json); you can also drop one on the window |

## What works now (v0.2)

Fly camera with player scale and a Q cursor toggle, a rearrangeable 9-slot hotbar, one Shape tool (box, cylinder) with a shape wheel, snap grid plus snapping to part corners, edges, face and hole centres, holes (drill presets M2–M6, heat-set, self-tap), push/pull, move with XYZ arrows and a coordinate box, multi-select, hide and lock, paint with 8 filament slots, measure, top/front/right views, editable bed size, mm or inches, background and plate colours, overhang check, and export to a zip holding a 3MF (colours per slot) and an STL.

Coming next: more shapes, smooth blend, text, STL/OBJ import, Line and Modeling tools (Catmull-Rom, Bezier, rows), gears and screw holes, split with pegs, lamp hollowing.

## Development

```
npm install
npm run build   # writes docs/index.html
npm test        # build + smoke tests
```

Source is in `src/`, one module per job. See `CLAUDE.md` for the structure and the rules every change follows.

## License

AGPL-3.0. Free to use and modify; if you share or host a modified version, share its source too.
