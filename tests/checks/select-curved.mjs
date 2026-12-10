// Select tool on curved shapes (no faces to pick): a click selects the whole part
export default async ({ L, wait, at, page, addPart, select, check }) => {
  const id = await addPart({ type: 'torus', p: [0, 4, -70], d: 24, t: 8, axis: 'y' });
  await select([]); await L("__lloyd.setTool('select'); __lloyd.setView('top')"); await wait(300);
  await at([0, 8, -60]); await wait(150);
  check('hovering a torus with Select offers the whole part', /whole part/.test(await L("document.getElementById('tip').textContent")), await L("document.getElementById('tip').textContent"));
  await page.mouse.down(); await page.mouse.up(); await wait(200);
  check('clicking a torus with Select selects it', (await L('__lloyd.st.sel')) === id && (await L('__lloyd.st.comps.length')) === 0);
};
