// Modify slot (7): Revolve, Copies (line, circle, spiral), Twist, Mirror (copy and flip, every axis); the part panel's
// twist and revolve angle; undo and export
export default async ({ page, L, wait, click, part, parts, addPart, select, check }) => {
  const info = id => L(`JSON.stringify(__lloyd.solidInfo(${id}))`).then(JSON.parse);
  const bb = id => L(`__lloyd.bbox(${id})`);
  const all = () => L('JSON.stringify(__lloyd.doc().parts)').then(JSON.parse);
  const near = (a, b, e = 0.05) => Math.abs(a - b) < e;
  await L("__lloyd.setView('top'); __lloyd.st.snap = true; __lloyd.st.snapParts = false; __lloyd.setTool('revolve')"); await wait(200);
  check('Revolve, Copies, Twist and Mirror share slot 7 with Scale', (await L('__lloyd.st.groupPick.scale')) === 'revolve' && await L("!document.getElementById('revolveToolF').hidden"));

  // revolve: a 6 × 10 × 2 profile standing 10 mm from where the axis goes → a ring, inner radius 10, outer 16, 10 tall
  const prof = await addPart({ type: 'box', kind: 'solid', p: [23, 5, 40], s: [6, 10, 2], color: 4 });
  await select([prof]); await wait(150);
  const n0 = await parts(); await click([10, 0, 40]); await wait(500);
  const ring = (await all()).at(-1), ri = await info(ring.id), rb = await bb(ring.id), ringVol = Math.PI * (16 * 16 - 10 * 10) * 10;
  check('clicking beside a part revolves it into a ring (the profile is used up)', ring.type === 'revolve' && (await parts()) === n0 && !(await all()).some(p => p.id === prof), JSON.stringify(ring).slice(0, 200));
  check('the ring has the right size and volume, watertight', ri.open === 0 && Math.abs(ri.vol - ringVol) / ringVol < 0.02 && near(rb.min[0], -6, 0.2) && near(rb.max[0], 26, 0.2) && near(rb.max[1] - rb.min[1], 10), `${ri.vol} vs ${ringVol.toFixed(0)} ${JSON.stringify(rb)}`);
  await L("__lloyd.setTool('select')"); await select([ring.id]); await wait(150);
  await page.fill('#prvDeg', '180'); await page.press('#prvDeg', 'Enter'); await wait(400);
  check('the part panel turns it into a half ring', (await part(ring.id)).deg === 180 && Math.abs((await info(ring.id)).vol - ringVol / 2) / ringVol < 0.02 && (await info(ring.id)).open === 0);
  // keep the original
  const prof2 = await addPart({ type: 'box', kind: 'solid', p: [23, 5, -40], s: [4, 6, 2], color: 4 });
  await L("__lloyd.setTool('revolve'); __lloyd.st.revolve.keep = true"); await select([prof2]); await wait(150);
  const n1 = await parts(); await click([15, 0, -40]); await wait(500);
  check('Keep the original leaves the profile', (await parts()) === n1 + 1 && (await all()).some(p => p.id === prof2));
  await L("__lloyd.st.revolve.keep = false");

  // copies round a circle: a 4 mm cube 10 mm from the centre clicked, 6 in all, turned to face round
  const cube = await addPart({ type: 'box', kind: 'solid', p: [-40, 2, 40], s: [4, 4, 4], color: 2 });
  await L("__lloyd.setTool('copies'); __lloyd.st.copies = { mode: 'circle', n: 6, deg: 360, rise: 0, turn: true }"); await select([cube]); await wait(150);
  const n2 = await parts(); await click([-50, 0, 40]); await wait(400);
  const ring6 = (await all()).slice(n2);
  check('Copies round a circle: 5 new cubes, all 10 mm from the centre, turned', ring6.length === 5 && ring6.every(p => near(Math.hypot(p.p[0] + 50, p.p[2] - 40), 10, 0.01) && near(p.p[1], 2)) && ring6.some(p => p.rot), JSON.stringify(ring6.map(p => [p.p, p.rot])));
  check('they are evenly spaced (60° apart)', near(Math.atan2(ring6[0].p[2] - 40, ring6[0].p[0] + 50) * 180 / Math.PI, 60, 0.5) || near(Math.atan2(ring6[0].p[2] - 40, ring6[0].p[0] + 50) * 180 / Math.PI, -60, 0.5), JSON.stringify(ring6[0].p));
  check('the copies become the selection', JSON.stringify((await L('JSON.stringify(__lloyd.selIds())').then(JSON.parse)).sort()) === JSON.stringify(ring6.map(p => p.id).sort()));
  // a spiral: 4 in all, rising 5 each
  await L("__lloyd.st.copies = { mode: 'circle', n: 4, deg: 360, rise: 5, turn: true }"); await select([cube]); await wait(150);
  const n3 = await parts(); await click([-50, 0, 40]); await wait(400);
  const sp = (await all()).slice(n3);
  check('a spiral: each copy rises 5', sp.length === 3 && sp.map(p => p.p[1]).join() === '7,12,17', JSON.stringify(sp.map(p => p.p)));
  // along a line: 4 in all, the last where clicked (same height)
  await L("__lloyd.st.copies = { mode: 'line', n: 4, deg: 360, rise: 0, turn: true }"); await select([cube]); await wait(150);
  const n4 = await parts(); await click([-10, 0, 40]); await wait(400);
  const ln = (await all()).slice(n4);
  check('Copies along a line: evenly spaced up to the click, same height', ln.length === 3 && ln.map(p => p.p[0]).join() === '-30,-20,-10' && ln.every(p => p.p[1] === 2 && p.p[2] === 40), JSON.stringify(ln.map(p => p.p)));

  // twist: a 20 mm cube twisted 90° about Z: same volume, corners swing out, watertight
  const tc = await addPart({ type: 'box', kind: 'solid', p: [60, 10, -40], s: [20, 20, 20], color: 3 });
  await L("__lloyd.setTool('twist'); __lloyd.st.twist = { a: 90, ax: 1 }"); await select([]); await wait(150);
  await click([60, 20, -40]); await wait(500);
  const t1 = await info(tc), tb = await bb(tc);
  check('clicking a part twists it (volume kept, watertight)', near((await part(tc)).twist.a, 90) && t1.open === 0 && Math.abs(t1.vol - 8000) / 8000 < 0.02 && t1.blended, JSON.stringify(t1));
  check('its box allows for the corners swinging round', tb.max[0] - tb.min[0] > 27 && near(tb.max[1] - tb.min[1], 20), JSON.stringify(tb));
  await page.keyboard.down('Alt'); await page.mouse.wheel(0, -100); await page.keyboard.up('Alt'); await wait(400);
  check('Alt+scroll twists it 15° more', (await part(tc)).twist.a === 105, JSON.stringify((await part(tc)).twist));
  await click([60, 20, -40], 'right'); await wait(300);
  check('right click takes the twist off', !(await part(tc)).twist && near((await info(tc)).vol, 8000, 1));
  // the base plate (with its two holes) twisted 30° about X through the part panel: the holes twist with it
  await L("__lloyd.setTool('select')"); await select([1]); await wait(150);
  await page.selectOption('#ptwAx', '0'); await page.fill('#ptw', '30'); await page.press('#ptw', 'Enter'); await wait(500);
  check('the part panel twists a part with holes in it, still watertight', (await part(1)).twist.a === 30 && (await part(1)).twist.ax === 0 && (await info(1)).open === 0, JSON.stringify(await info(1)));
  await page.fill('#ptw', '0'); await page.press('#ptw', 'Enter'); await wait(300); // untwisted again (it dipped below the bed, and the bed warning covers part of the view)
  check('0 in the part panel takes the twist off', !(await part(1)).twist);

  // mirror: a wedge (not symmetric) mirrored across an X plane at x = -60: a copy whose slope faces the other way
  const wg = await addPart({ type: 'wedge', kind: 'solid', p: [-80, 5, -40], s: [10, 10, 10], color: 6 });
  await L("__lloyd.setTool('mirror'); __lloyd.st.mirror = { ax: 0, copy: true }"); await select([wg]); await wait(150);
  const n5 = await parts(); await click([-60, 0, -40]); await wait(400);
  const mw = (await all()).at(-1), mb = await bb(mw.id), wb = await bb(wg);
  check('Mirror across X makes a copy on the far side', (await parts()) === n5 + 1 && near(mw.p[0], -40) && near(mb.min[0], -45) && near(mb.max[0], -35), JSON.stringify(mw));
  // the copy really is the mirror image: its top slopes down the other way (highest point mirrored)
  const hi = id => L(`(() => { const c = __lloyd.geomCache(${id}); const a = c.geo.attributes.position; let best = -1e9, x = 0; for (let i = 0; i < a.count; i++) if (a.getY(i) > best + 1e-6) { best = a.getY(i); x = a.getX(i); } return x; })()`);
  const hx0 = await hi(wg), hx1 = await hi(mw.id);
  check('its slope faces the other way', near(hx0 + hx1, -120, 0.2), `${hx0} ${hx1}`);
  // across Z (up): an upside-down copy above a plane at y = 20
  await L("__lloyd.st.mirror = { ax: 1, copy: true }"); await select([wg]); await L("__lloyd.setView('front')"); await wait(250);
  await click([-80, 20, 0]); await wait(400);
  const up = (await all()).at(-1), ub = await bb(up.id);
  check('Mirror across Z makes an upside-down copy', near(ub.min[1], 30) && near(ub.max[1], 40) && (await info(up.id)).open === 0, JSON.stringify(ub));
  // Enter: flip in place (Y plane through its middle)
  await L("__lloyd.setView('top'); __lloyd.st.mirror = { ax: 2, copy: false }"); await select([wg]); await wait(150);
  await page.keyboard.press('Enter'); await wait(300);
  check('Enter flips the selection in place', near((await bb(wg)).min[2], wb.min[2]) && near((await bb(wg)).max[2], wb.max[2]) && (await parts()) === n5 + 2);

  check('the model exports', await L('!!__lloyd.makeBundle()'));
  await page.keyboard.press('z'); await wait(250);
  check('undo works', (await parts()) === n5 + 2);
};
