// texworker: builds 3D textures in the background (texture.js's applyTexture), so the page keeps drawing while a
// part's texture is worked out. geom.js sends the surface and gets the moved surface back; the build bundles this
// file on its own and inlines it as text (__TEXWORKER__).
import { applyTexture } from './texture.js';
import { creased } from './crease.js';

self.onmessage = e => {
  const { job } = e.data;
  try {
    const r = applyTexture(job);
    if (!r) { self.postMessage({ r: null }); return; }
    // shaded here too (smooth corner normals, sharp at creases), unless fur strands are still to be joined on the page
    if (!(r.extra && (r.extra.tabs.length || r.extra.walls.length))) { r.shaded = creased(r.pos, r.idx, job.crease); r.pos = r.idx = null; }
    const bufs = new Set([r.pos, r.idx, r.slots, r.extra && r.extra.tabs, r.shaded && r.shaded.pos, r.shaded && r.shaded.nor].filter(a => a && ArrayBuffer.isView(a)).map(a => a.buffer));
    self.postMessage({ r }, [...bufs]);
  } catch (err) { self.postMessage({ err: String((err && err.stack) || err) }); }
};
