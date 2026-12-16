// Appearance (File > Appearance…): Nestwork by default (the owl on the start menu, About and the tab), the bird house
// round the plates; Classic; Studio and a plain colour; the plates' colour; the highlight colour; kept in the browser;
// an older saved look carries over (its own background colour kept, the old default plate made birch).
export default async ({ page, L, wait, check }) => {
  const reload = async () => { await page.reload(); await wait(2000); await L("document.getElementById('start').hidden = true; document.getElementById('intro') && (document.getElementById('intro').hidden = true); __lloyd.st.cursorMode = true"); };
  const css = v => L(`getComputedStyle(document.documentElement).getPropertyValue('${v}').trim()`);
  check('Nestwork to start: its colours, the owl on the start menu and About, the owl as the tab icon', (await L('document.documentElement.dataset.theme')) === 'nest' && (await css('--acc')) === '#f2a33a'
    && await L("!!document.querySelector('#startOwl svg') && !!document.querySelector('#aboutOwl svg') && document.getElementById('favicon').href.startsWith('data:image/svg+xml')"));
  check('…and inside the bird house', (await L('__lloyd.sceneBg()')) === 'birdhouse');
  await page.click('#fileBtn'); await page.click('#lookBtn'); await wait(200);
  check('File > Appearance… opens, Nestwork and Bird house picked', await L("document.getElementById('appearance').open && document.querySelector('#apTheme [data-v=nest]').getAttribute('aria-pressed') === 'true' && document.querySelector('#apScene [data-v=birdhouse]').getAttribute('aria-pressed') === 'true'"));
  await page.click('#apTheme [data-v="classic"]'); await wait(100);
  check('Classic: the old grey look and its orange', (await L('document.documentElement.dataset.theme')) === 'classic' && (await css('--acc')) === '#ff7a1a' && (await css('--panel')) === 'rgba(24,27,32,.94)');
  await page.click('#apTheme [data-v="nest"]'); await page.click('#apScene [data-v="studio"]'); await wait(150);
  check('Studio: the plain dark gradient behind', (await L('__lloyd.sceneBg()')) === null);
  await page.click('#apScene [data-v="colour"]'); await wait(100);
  check('Plain colour shows its picker', await L("!document.getElementById('apBgRow').hidden"));
  await page.fill('#apBg', '#334455'); await page.dispatchEvent('#apBg', 'input'); await wait(150);
  check('…and the scene takes the colour', (await L('__lloyd.sceneBg()')) === '#334455');
  await page.click('#apPlates [data-v="#4b5562"]'); await wait(150);
  check('a plate colour (Slate) goes on every plate', (await L('__lloyd.prefs.plateColor')) === '#4b5562' && (await L("document.querySelector('#apPlates [data-v=\"#4b5562\"]').getAttribute('aria-pressed')")) === 'true');
  await page.click('#apAccents [data-v="#6fb6e8"]'); await wait(100);
  check('a highlight colour (Sky) colours the highlights', (await css('--acc')) === '#6fb6e8' && (await L("getComputedStyle(document.getElementById('apClose')).backgroundColor")) === 'rgb(111, 182, 232)');
  await page.click('#apClose'); await reload();
  check('kept after a reload', (await L('JSON.stringify([__lloyd.prefs.theme, __lloyd.prefs.scene, __lloyd.prefs.plateColor, __lloyd.prefs.accent, __lloyd.sceneBg()])')) === JSON.stringify(['nest', 'colour', '#4b5562', '#6fb6e8', '#334455']));
  await page.click('#fileBtn'); await page.click('#lookBtn'); await page.click('#apReset'); await wait(150);
  check('Back to Nestwork puts it all back', (await L('JSON.stringify([__lloyd.prefs.theme, __lloyd.prefs.scene, __lloyd.prefs.plateColor, __lloyd.prefs.accent, __lloyd.sceneBg()])')) === JSON.stringify(['nest', 'birdhouse', '#b98d56', null, 'birdhouse']));
  await page.click('#apClose');
  // a look saved before Appearance existed
  await L("(() => { const p = JSON.parse(localStorage.getItem('lloyd3d.prefs')); delete p.theme; delete p.scene; delete p.accent; p.bg = '#101820'; p.plateColor = '#7a5c30'; localStorage.setItem('lloyd3d.prefs', JSON.stringify(p)); })()");
  await reload();
  check('an older saved look: its background colour stays, the old default plate becomes birch, Nestwork round it', (await L('JSON.stringify([__lloyd.prefs.theme, __lloyd.prefs.scene, __lloyd.prefs.plateColor, __lloyd.sceneBg()])')) === JSON.stringify(['nest', 'colour', '#b98d56', '#101820']));
  await L("Object.assign(__lloyd.prefs, { theme: 'nest', scene: 'birdhouse', accent: null, bg: null }); localStorage.removeItem('lloyd3d.prefs')");
};
