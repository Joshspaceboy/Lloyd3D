// 3D texture painting, step 5: colours by height. A texture can print in 2–4 filament slots from its gaps to its tips;
// the surface is cut exactly along each colour's starting height, so the bands are crisp, the part stays one closed
// piece, and export carries a slot per triangle.
export default async ({ page, L, wait, click, select, check }) => {
  const info = () => L('JSON.stringify(__lloyd.solidInfo(1))').then(JSON.parse);
  const part = () => L('JSON.stringify(__lloyd.doc().parts.find(p => p.id === 1))').then(JSON.parse);
  // per slot: [triangles, lowest and highest point] among the top face's triangles (y above 18.5)
  const bands = () => L(`(() => { const c = __lloyd.geomCache(1), P = c.geo.attributes.position.array, S = c.slots, o = {};
    if (!S) return null;
    for (let t = 0; t < S.length; t++) { let y = 0, ok = true; for (let j = 0; j < 3; j++) { const k = (t * 3 + j) * 3; y += P[k + 1]; if (Math.abs(P[k]) > 13 || Math.abs(P[k + 2]) > 13) ok = false; } y /= 3; if (y < 18.5 || !ok) continue;
      const b = o[S[t]] || (o[S[t]] = [0, 99, -99]); b[0]++; b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], y); }
    return JSON.stringify(o); })()`).then(s => s && JSON.parse(s));
  const reset = async () => { await L(`(() => { const d = __lloyd.doc(); d.parts = [{ id: 1, type: 'box', kind: 'solid', p: [0, 10, 0], s: [30, 20, 30], color: 0, parent: null }]; d.nextId = 2; __lloyd.redraw(); })()`); await wait(200); };
  await L("__lloyd.st.snapParts = false; __lloyd.st.texLight = false; __lloyd.st.active = 5"); await reset();
  await L("__lloyd.setTool('paint'); __lloyd.setView('top')"); await wait(200);
  await page.click('#pmTex'); await page.click('#texPick button[data-t="stone"]'); await wait(100);
  check('Colours by height starts off, with its bands hidden', await L("!document.getElementById('texColOn').checked && document.getElementById('texColBox').hidden"));
  await page.click('#texColOn'); await wait(100);
  check('ticking it shows three bands from the chosen slot, with two stops', await L("document.querySelectorAll('#texColBar .band').length === 3 && document.querySelectorAll('#texColBar .stop').length === 2 && JSON.stringify(__lloyd.st.texture.cols) === JSON.stringify({ s: [5, 6, 7], at: [0.33, 0.67] })"));
  await page.click('#texColN button[data-v="2"]'); await wait(100);
  check('2 colours keeps the first two slots, with the stop halfway', await L("JSON.stringify(__lloyd.st.texture.cols) === JSON.stringify({ s: [5, 6], at: [0.5] }) && document.querySelectorAll('#texColBar .band').length === 2"));
  await L("__lloyd.st.active = 9"); await page.click('#texColBar .band[data-i="1"]'); await wait(100);
  check('clicking a band gives it the slot chosen in the palette', await L("__lloyd.st.texture.cols.s[1] === 9"));
  // drag the stop to about 30%
  const bar = await page.$eval('#texColBar', b => { const r = b.getBoundingClientRect(); return [r.left, r.width, r.top + r.height / 2]; });
  await page.mouse.move(bar[0] + bar[1] * 0.5, bar[2]); await page.mouse.down(); await page.mouse.move(bar[0] + bar[1] * 0.3, bar[2], { steps: 4 }); await page.mouse.up(); await wait(100);
  check('dragging the white mark moves where the second colour starts', await L("Math.abs(__lloyd.st.texture.cols.at[0] - 0.3) < 0.03"), await L("JSON.stringify(__lloyd.st.texture.cols)"));
  await click([5, 20, 5]); await wait(2000);
  const p = await part(), i = await info(), b = await bands();
  check('the layer keeps its colours', p.tex[0].cols && JSON.stringify(p.tex[0].cols.s) === '[5,9]', JSON.stringify(p.tex[0]));
  check('the part stays one watertight piece', i.open === 0 && i.shells === 1, JSON.stringify(i));
  check('the gaps print in the first slot and the tips in the second', b && b[5] && b[9] && b[5][0] > 200 && b[9][0] > 200 && b[5][1] < b[9][2] - 0.5, JSON.stringify(b));
  // crisp: every slot-5 triangle on top sits below the stop height, every slot-9 one above (stone sinks 1 mm, stop at 30%)
  const stopY = 20 - 1 + p.tex[0].cols.at[0] * 1;
  check('the bands meet exactly at the stop height', b[5][2] <= stopY + 0.02 && b[9][1] >= stopY - 0.02, JSON.stringify([stopY, b]));
  await L("__lloyd.setTool('select')"); await select([1]); await wait(300);
  const said = await L("document.getElementById('pTexT').textContent");
  check('the part panel says it prints in colours', /2 colours by height/.test(said), said);
  await L("__lloyd.ops.setColor(1, 12)"); await wait(1500);
  check('recolouring the part recolours what the bands leave (the bottom kept smooth)', await L("(() => { const S = new Set(__lloyd.geomCache(1).slots); return S.has(12) && !S.has(0) && S.has(5) && S.has(9); })()"));
  await L("__lloyd.ops.setColor(1, 0)"); await wait(1500);
  check('export carries both slots', await L("(() => { const t = new TextDecoder('latin1').decode(__lloyd.makeBundle([1])); return /usemtl slot6/.test(t) && /usemtl slot10/.test(t); })()"));
  // a texture without colours leaves the part one colour
  await reset(); await L("__lloyd.setTool('paint')"); await wait(100); await page.click('#texColOn'); await wait(100);
  check('unticking turns it off for the next texture', await L("__lloyd.st.texture.cols === null"));
  await click([5, 20, 5]); await wait(2000);
  check('a texture without colours keeps the part one colour', !(await part()).tex[0].cols && (await bands()) === null);
  await L("__lloyd.setTool('select')"); await reset();
};
