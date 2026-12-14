// crease: smooth shading with creases, as plain arrays (no three.js), so geom.js and the texture worker share it.
// an indexed mesh as separate triangles whose corner normals are smooth across gentle bends and sharp across
// creases over 30° (what toCreasedNormals does, but straight from the shared corners, so a million triangles take a
// fraction of a second): each corner averages the faces round its corner that bend less than 30° (or crease) from its own face
export function creased(v, ix, crease = Math.PI / 6) {
  const nt = ix.length / 3, nv = v.length / 3, fn = new Float32Array(nt * 3), fu = new Float32Array(nt * 3), cos = Math.cos(crease);
  for (let t = 0; t < nt; t++) {
    const a = ix[t * 3] * 3, b = ix[t * 3 + 1] * 3, c = ix[t * 3 + 2] * 3, ux = v[b] - v[a], uy = v[b + 1] - v[a + 1], uz = v[b + 2] - v[a + 2], wx = v[c] - v[a], wy = v[c + 1] - v[a + 1], wz = v[c + 2] - v[a + 2];
    const x = uy * wz - uz * wy, y = uz * wx - ux * wz, z = ux * wy - uy * wx, L = Math.hypot(x, y, z) || 1;
    fn[t * 3] = x; fn[t * 3 + 1] = y; fn[t * 3 + 2] = z; fu[t * 3] = x / L; fu[t * 3 + 1] = y / L; fu[t * 3 + 2] = z / L; // area-weighted and unit
  }
  const start = new Uint32Array(nv + 1); for (let k = 0; k < ix.length; k++) start[ix[k] + 1]++;
  for (let k = 0; k < nv; k++) start[k + 1] += start[k];
  const fill = start.slice(0, nv), faces = new Uint32Array(ix.length); for (let k = 0; k < ix.length; k++) faces[fill[ix[k]]++] = (k / 3) | 0;
  const pos = new Float32Array(nt * 9), nor = new Float32Array(nt * 9);
  for (let t = 0; t < nt; t++) for (let j = 0; j < 3; j++) {
    const vi = ix[t * 3 + j], o = t * 9 + j * 3; pos[o] = v[vi * 3]; pos[o + 1] = v[vi * 3 + 1]; pos[o + 2] = v[vi * 3 + 2];
    let x = 0, y = 0, z = 0;
    for (let q = start[vi]; q < start[vi + 1]; q++) { const f = faces[q]; if (fu[f * 3] * fu[t * 3] + fu[f * 3 + 1] * fu[t * 3 + 1] + fu[f * 3 + 2] * fu[t * 3 + 2] > cos) { x += fn[f * 3]; y += fn[f * 3 + 1]; z += fn[f * 3 + 2]; } }
    const L = Math.hypot(x, y, z) || 1; nor[o] = x / L; nor[o + 1] = y / L; nor[o + 2] = z / L;
  }
  return { pos, nor };
}
