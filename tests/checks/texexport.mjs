// Exporting textured parts: textures finish building in the background first, at full detail even under Light
// preview (which comes back after), so the export never builds them again on the page; exports are compressed; and
// File > Export OBJ (.obj) writes one OBJ with each corner coloured by its slot.
import { unzipSync } from 'fflate';
export default async ({ page, L, wait, addPart, check }) => {
  const settle = () => L("(async () => { for (let i = 0; i < 1200 && __lloyd.texBusy(); i++) await new Promise(r => setTimeout(r, 50)); })()").then(() => wait(200));
  const saves = async () => L('JSON.stringify(window.__saved.map(s => [s[0], s[1].length]))').then(JSON.parse);
  const bytesOf = async i => Buffer.from(await L(`(() => { const b = window.__saved[${i}][1]; let s = ''; for (let k = 0; k < b.length; k += 32768) s += String.fromCharCode(...b.subarray(k, k + 32768)); return btoa(s); })()`), 'base64');
  await L("(() => { const d = __lloyd.doc(); d.parts = []; d.nextId = 1; __lloyd.redraw(); })()");
  await L("window.__saved = []; window.lloydDesktop = { save: async (name, bytes) => { window.__saved.push([name, bytes]); return 'C:\\\\out\\\\' + name; } }");
  const id = await addPart({ type: 'sphere', kind: 'solid', p: [0, 15, 0], s: [30, 30, 30], color: 2, tex: [{ t: 'whole', type: 'concrete', size: 3, depth: 0.6, dir: 'raise' }] });
  let t0 = Date.now(); await settle(); const full = await L(`__lloyd.solidInfo(${id}).tris`), buildMs = Date.now() - t0;
  await L('__lloyd.st.texLight = true; __lloyd.redraw()'); await settle(); const light = await L(`__lloyd.solidInfo(${id}).tris`);
  check(`Light preview draws it coarser (${light} triangles against ${full} at full detail, built in ${buildMs} ms)`, light < full * 0.7, String([light, full]));
  // export under Light preview: the full detail is built in the background, then written; Light comes back
  await L("window.__longest = 0; new PerformanceObserver(l => { for (const e of l.getEntries()) window.__longest = Math.max(window.__longest, e.duration); }).observe({ type: 'longtask', buffered: false })");
  await page.click('#fileBtn'); await page.click('#exp3mf');
  await page.waitForFunction(() => window.__saved.length === 1, null, { timeout: 60000 }); await wait(300);
  const z = unzipSync(new Uint8Array(await bytesOf(0))), model = Buffer.from(z['3D/3dmodel.model']).toString(), tris = (model.match(/<triangle /g) || []).length;
  check('the slicer 3MF has the texture at full detail, though Light preview was on', tris >= full * 0.98 && tris <= full * 1.02, String([tris, full]));
  check('…and Light preview is back on after', (await L('__lloyd.st.texLight')) === true);
  const raw = await L('__lloyd.make3mf().length'), packed = (await saves())[0][1];
  check(`the 3MF is compressed (${(packed / 1e6).toFixed(1)} MB instead of ${(raw / 1e6).toFixed(1)} MB)`, packed < raw / 3, String([packed, raw]));
  await settle();
  // an export straight after an edit waits for the new texture instead of building it on the page
  await L("__lloyd.st.texLight = false; __lloyd.redraw()"); await settle();
  const v0 = await L(`__lloyd.solidInfo(${id}).vol`);
  await L(`(() => { const p = __lloyd.doc().parts[0]; p.tex = [{ ...p.tex[0], depth: 1.5 }]; __lloyd.redraw(); })()`);
  await L('window.__longest = 0'); await page.click('#fileBtn'); await page.click('#exp');
  await page.waitForFunction(() => window.__saved.length === 2, null, { timeout: 60000 }); await wait(300);
  const zz = unzipSync(new Uint8Array(await bytesOf(1))), inner = unzipSync(zz['part.3mf']), m2 = Buffer.from(inner['3D/3dmodel.model']).toString();
  const v1 = await L(`__lloyd.solidInfo(${id}).vol`);
  check('an export right after a change waits for it and writes the new texture', Math.abs(v1 - v0) > 50 && (m2.match(/<triangle /g) || []).length > 1000 && !!zz['part.obj'] && !!zz['part.stl'], String([v0, v1]));
  const longest = await L('window.__longest');
  check(`writing the files is the only pause (longest ${Math.round(longest)} ms; building the texture there took ${buildMs} ms in the background)`, longest < 4000, String(longest));
  // OBJ on its own
  await page.click('#fileBtn'); await page.click('#expObj');
  await page.waitForFunction(() => window.__saved.length === 3, null, { timeout: 60000 }); await wait(200);
  const obj = (await bytesOf(2)).toString(), vs = obj.split('\n').filter(l => l.startsWith('v ')), fs = obj.split('\n').filter(l => l.startsWith('f ')).length;
  check('Export OBJ saves part.obj: corners with their slot colour, a group per slot, the full model', (await saves())[2][0] === 'part.obj' && vs.length > 1000 && vs.every(l => l.split(' ').length === 7) && /\ng slot3\n/.test(obj) && Math.abs(fs - await L(`__lloyd.solidInfo(${id}).tris`)) < 10, String([vs[0], fs]));
  const pal = await L('__lloyd.doc().palette[2]'), rgb = [1, 3, 5].map(i => +(parseInt(pal.slice(i, i + 2), 16) / 255).toFixed(4)).join(' ');
  check('…in slot 3\'s colour', vs[0].endsWith(rgb), vs[0] + ' vs ' + rgb);
  await L('delete window.lloydDesktop');
};
