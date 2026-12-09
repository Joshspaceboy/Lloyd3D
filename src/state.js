// state: editor state that is not part of the document (active tool, snapping, camera, held part).
import * as THREE from 'three';

export const PLATE = 256; // bed size in mm (becomes editable in Phase 1)

export const st = {
  tool: 'shape', snap: true, autoGrid: true, grid: 1, hole: false,
  box: [20, 10, 20], cyl: { d: 20, h: 10, axis: 'y' }, drill: { i: 1, d: 3.4, depth: 0 },
  scale: 1, view: 'fly', sel: null, showHoles: true, overhang: false, active: 0,
  held: null, measure: [], cursorMode: false, aim: null,
  shape: 'box' // active shape inside the Shape tool
};

// per-browser preferences (saved by io.savePrefs); never part of the document
export const DEFAULT_HOTBAR = ['select', 'shape', null, null, 'push', 'drill', null, 'paint', 'measure'];
export const prefs = { hotbar: DEFAULT_HOTBAR.slice() };

// fly camera (perspective) and ortho camera (top/front/right) positions
export const fly = { pos: new THREE.Vector3(95, 75, 120), yaw: 0, pitch: 0 };
export const oc = { c: new THREE.Vector3(0, 15, 0), mpp: 0.3 }; // mpp = mm per screen pixel
