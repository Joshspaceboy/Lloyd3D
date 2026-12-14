// Phase 4: the Joint tool (slot 6 with Drill): print-in-place hinge, ball joint and link, the sides cut apart with the
// print gap, chains dragged along a path, and the gap check.
import { jointDims } from '../../src/mech.js';
export default async ({ page, L, wait, click, at, select, check }) => {
  const info = id => L(`JSON.stringify(__lloyd.solidInfo(${id}))`).then(JSON.parse);
  const parts = () => L('JSON.stringify(__lloyd.doc().parts)').then(JSON.parse);
  const reset = async (list = []) => { await L(`(() => { const d = __lloyd.doc(); d.parts = ${JSON.stringify(list)}; d.nextId = ${list.length + 1}; __lloyd.redraw(); })()`); await wait(300); };
  const pts = id => L(`Array.from(__lloyd.geomCache(${id}).geo.attributes.position.array)`);
  const lowY = async id => { const P = await pts(id); let m = 1e9; for (let k = 1; k < P.length; k += 3) m = Math.min(m, P[k]); return m; };
  await L("__lloyd.st.snapParts = false; __lloyd.st.snap = false; __lloyd.setView('top')"); await reset();
  await L("__lloyd.setTool('joint')"); await wait(100);
  check('the Joint tool shares slot 6 with Drill', await L("document.getElementById('toolTitle').textContent").then(t => /Joint/.test(t)) && await L("!document.querySelector('#jKind').closest('[data-for]').hidden"));

  // --- standalone joints rest on the bed, each with its moving bodies apart
  await click([0, 0, 0]); await wait(500);
  let j = (await parts())[0], ji = await info(j.id);
  check('a hinge on its own: resting on the bed, three knuckles (the outer two and the middle one with its pin) apart', j.type === 'joint' && j.jt === 'hinge' && j.g === 0.35 && Math.abs(await lowY(j.id)) < 0.01 && ji.open === 0 && ji.shells === 3, JSON.stringify([j, ji]));
  await reset(); await page.click('#jKind button[data-v="ball"]'); await click([0, 0, 0]); await wait(500);
  j = (await parts())[0]; ji = await info(j.id);
  check('a ball joint: the ball on its neck inside the socket, two bodies', j.jt === 'ball' && ji.open === 0 && ji.shells === 2 && Math.abs(await lowY(j.id)) < 0.01, JSON.stringify(ji));
  await reset(); await page.click('#jKind button[data-v="link"]'); await click([0, 0, 0]); await wait(500);
  j = (await parts())[0]; ji = await info(j.id);
  check('a link: two rings interlocked, not touching, both standing on the bed', j.jt === 'link' && ji.open === 0 && ji.shells === 2 && Math.abs(await lowY(j.id)) < 0.05, JSON.stringify([ji, await lowY(j.id)]));
  await reset(); await page.keyboard.press('r'); await wait(100);
  check('R turns it a quarter', await L('__lloyd.st.joint.turn') === 1);
  await L('__lloyd.st.joint.turn = 0');

  // --- a hinge where two plates meet
  const plate = (id, x0, x1) => ({ id, type: 'box', kind: 'solid', s: [x1 - x0, 10, 30], p: [(x0 + x1) / 2, 5, 0], color: id, parent: null });
  await reset([plate(1, -20, 0), plate(2, 0, 20)]); await page.click('#jKind button[data-v="hinge"]'); await wait(100);
  await click([0, 10, 0]); await wait(800);
  const ps = await parts(); j = ps.find(p => p.type === 'joint');
  check('clicked on the seam: the hinge lines up with it, its pin along the seam, sunk flush with the top', j && Math.abs(j.p[1] - 6) < 1e-6 && Math.abs(j.p[0]) < 1e-6 && JSON.stringify(await L(`JSON.stringify(__lloyd.bbox(${j.id}))`).then(JSON.parse).then(b => [b.max[0] - b.min[0], b.max[2] - b.min[2]].map(v => Math.round(v)))) === '[8,24]', JSON.stringify(j));
  const P1 = await pts(1), P2 = await pts(2); let maxA = -1e9, minB = 1e9; for (let k = 0; k < P1.length; k += 3) maxA = Math.max(maxA, P1[k]); for (let k = 0; k < P2.length; k += 3) minB = Math.min(minB, P2[k]);
  check('the plates are cut apart at the seam by the print gap', maxA <= -0.17 && minB >= 0.17, JSON.stringify([maxA, minB]));
  const ring = (P, r, z0, z1) => { let n = 0; for (let k = 0; k < P.length; k += 3) { const rr = Math.hypot(P[k], P[k + 1] - 6); if (Math.abs(rr - r) < 0.05 && P[k + 2] > z0 && P[k + 2] < z1) n++; } return n; };
  check('each plate is cut clear of the other side\'s knuckles (Ø8 + gap all round) and keeps its own', ring(P1, 4.35, -4.5, 4.5) > 4 && ring(P2, 4.35, -13, -3.5) > 4 && ring(P2, 4.35, 3.5, 13) > 4, JSON.stringify([ring(P1, 4.35, -3.9, 3.9), ring(P2, 4.35, -12, -4.3)]));
  check('the plates are still watertight', (await info(1)).open === 0 && (await info(2)).open === 0);
  check('no gap warning for a proper hinge', !(await L("document.getElementById('warn').textContent")).includes('fused'), await L("document.getElementById('warn').textContent"));
  // the gap check: a block across both plates would fuse it
  await L(`(() => { const d = __lloyd.doc(); d.parts.push({ id: d.nextId++, type: 'box', kind: 'solid', s: [20, 20, 6], p: [0, 20, 0], color: 4, parent: null }); __lloyd.redraw(); })()`); await wait(300);
  check('the gap check warns when a part bridges both sides', /1 joint would print fused/.test(await L("document.getElementById('warn').textContent")), await L("document.getElementById('warn').textContent"));
  await select([j.id]); await wait(150);
  check('the joint\'s panel says so too, and shows Ø, length and gap', /bridges this joint/.test(await L("document.getElementById('pMechNote').textContent")) && await L("!document.getElementById('pJointF').hidden && document.getElementById('pjG').value === '0.35'"));
  await page.fill('#pjG', '0.5'); await page.dispatchEvent('#pjG', 'change'); await wait(300);
  check('a new gap in the panel', (await parts()).find(p => p.id === j.id).g === 0.5);

  // --- chain: drag a path
  await reset(); await L("__lloyd.setTool('joint')"); await page.click('#jKind button[data-v="chain"]'); await wait(100);
  await at([-30, 0, 0]); await page.mouse.down(); for (let x = -28; x <= 30; x += 2) await at([x, 0, 0]); await page.mouse.up(); await wait(800);
  const ch = (await parts())[0], ci = ch && await info(ch.id), len = ch && ch.pts.slice(1).reduce((s, w, i) => s + Math.hypot(...w.map((v, k) => v - ch.pts[i][k])), 0), rings = ch && Math.max(2, Math.floor(len / jointDims(ch).pitch) + 1);
  check('Chain: a drag lays interlocking rings along it, every ring its own body', ch && ch.jt === 'chain' && ch.pts.length >= 2 && ci.open === 0 && ci.shells === rings, JSON.stringify([ch && ch.pts.length, ci, rings]));
  check('the rings stand on the bed', ch && Math.abs(await lowY(ch.id)) < 0.05, String(ch && await lowY(ch.id)));
  await L("__lloyd.setView('fly'); __lloyd.setTool('select')"); await reset();
};
