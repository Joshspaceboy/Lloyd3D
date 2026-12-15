// Phase 5, slicer-ready 3MF: File > Export for the slicer (.3mf) and the 3MF in the zip are one object in the middle of
// the bed, a volume per slot set to its extruder (Metadata/Slic3r_PE_model.config, for PrusaSlicer and Orca), every
// triangle in its slot's standard 3MF colour, painted triangles with the paint marks; it comes back in with its colours.
const files = buf => { // the parts of a stored (uncompressed) zip, by name
  const out = {}; let o = 0;
  while (buf.readUInt32LE(o) === 0x04034b50) { const n = buf.readUInt32LE(o + 18), nl = buf.readUInt16LE(o + 26), xl = buf.readUInt16LE(o + 28), name = buf.toString('latin1', o + 30, o + 30 + nl); out[name] = buf.subarray(o + 30 + nl + xl, o + 30 + nl + xl + n); o += 30 + nl + xl + n; }
  return out;
};
export default async ({ page, L, wait, parts, check }) => {
  const reset = async list => { await L(`(() => { const d = __lloyd.doc(); d.parts = ${JSON.stringify(list)}; d.nextId = ${list.length + 1}; d.bed = [256, 256, 256]; __lloyd.redraw(); })()`); await wait(300); };
  const box = (id, p, s, color, extra = {}) => ({ id, type: 'box', kind: 'solid', s, p, color, parent: null, ...extra });
  const get3mf = async () => files(Buffer.from(await L('(() => { const b = __lloyd.make3mf(); let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s); })()'), 'base64'));
  // a white base with a red block on it, and a blue block off to the side
  await reset([box(1, [0, 2, 0], [40, 4, 40], 2), box(2, [0, 9, 0], [10, 10, 10], 3), box(3, [40, 5, 0], [10, 10, 10], 4)]);
  let f = await get3mf(), m = f['3D/3dmodel.model'] && f['3D/3dmodel.model'].toString(), cfg = f['Metadata/Slic3r_PE_model.config'] && f['Metadata/Slic3r_PE_model.config'].toString();
  check('the 3MF holds the model, its relationships, content types and the slicer model settings', !!m && !!cfg && !!f['_rels/.rels'] && /Extension="config"/.test(f['[Content_Types].xml'].toString()), Object.keys(f).join());
  check('one object, set in the middle of a 256 mm bed', (m.match(/<object /g) || []).length === 1 && /<item objectid="2" transform="1 0 0 0 1 0 0 0 1 128 128 0"\/>/.test(m), (m.match(/<build>.*<\/build>/) || [''])[0]);
  check('it says it was made with Lloyd3D, in the slicers\' 3MF version', /name="Application">Lloyd3D</.test(m) && /slic3rpe:Version3mf">1</.test(m) && !/MmPaintingVersion/.test(m));
  const tris = [...m.matchAll(/<triangle [^>]*p1="(\d+)"/g)].map(x => +x[1]), vols = [...cfg.matchAll(/<volume firstid="(\d+)" lastid="(\d+)">[\s\S]*?key="extruder" value="(\d+)"/g)].map(x => [+x[1], +x[2], +x[3]]);
  const mats = [...m.matchAll(/<base name="Slot (\d+)"/g)].map(x => +x[1]);
  check('a volume per slot, each set to its extruder (slot 3, 4 and 5)', JSON.stringify(vols.map(v => v[2])) === '[3,4,5]' && vols[0][0] === 0 && vols[2][1] === tris.length - 1 && vols.every((v, k) => k === 0 || v[0] === vols[k - 1][1] + 1), JSON.stringify(vols) + ' ' + tris.length);
  check('every triangle carries its volume\'s slot colour', vols.every(([a, b, e]) => tris.slice(a, b + 1).every(t => mats[t] === e)) && !/paint_color/.test(m), JSON.stringify(mats));
  check('the box sits on the bed: lowest z is 0', Math.min(...[...m.matchAll(/z="([-\d.e]+)"/g)].map(x => +x[1])) === 0);
  // painted
  await L("(() => { const d = __lloyd.doc(); d.parts[1].paint = [{ t: 'fill', at: [0, 5, 0], slot: 6, over: true }]; __lloyd.redraw(); })()"); await wait(300);
  f = await get3mf(); m = f['3D/3dmodel.model'].toString(); cfg = f['Metadata/Slic3r_PE_model.config'].toString();
  check('a painted model is one object with paint marks and the painting version', (m.match(/<object /g) || []).length === 1 && /paint_color="4C"/.test(m) && /slic3rpe:mmu_segmentation="4C"/.test(m) && /MmPaintingVersion">1</.test(m), (m.match(/paint_color="\w+"/g) || []).slice(0, 3).join());
  check('…and one painted volume in its most used slot', (cfg.match(/<volume /g) || []).length === 1 && /Painted part/.test(cfg));
  check('the zip carries the same 3MF and says where it opens', await L(`(() => { const s = new TextDecoder('latin1').decode(__lloyd.makeBundle()); return s.includes('Metadata/Slic3r_PE_model.config') && s.includes('middle of the bed'); })()`));
  // round trip: the plain three-colour model comes back in with its colours
  await L("(() => { const d = __lloyd.doc(); delete d.parts[1].paint; __lloyd.redraw(); })()"); await wait(300);
  const b64 = await L('(() => { const b = __lloyd.make3mf(); let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s); })()');
  const n0 = await parts(); await page.setInputFiles('#importFile', { name: 'part.3mf', mimeType: 'application/octet-stream', buffer: Buffer.from(b64, 'base64') });
  await page.waitForFunction(n => window.__lloyd.doc().parts.length > n, n0, { timeout: 20000 }).catch(() => {}); await wait(300);
  const back = await L('JSON.stringify(__lloyd.doc().parts.at(-1))').then(JSON.parse);
  check('re-imported, it is the same size with its three colours in their slots', back.type === 'mesh' && JSON.stringify(back.ms) === "[65,14,40]" && JSON.stringify([...back.cmap].sort()) === '[2,3,4]', JSON.stringify([back.ms, back.cmap]));
  await page.click('#fileBtn'); await wait(100);
  check('File has Export for the slicer (.3mf)', await L("!!document.getElementById('exp3mf') && /\\.3mf/.test(document.getElementById('exp3mf').textContent)"));
  await page.keyboard.press('Escape');
};
