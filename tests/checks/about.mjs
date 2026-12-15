// Phase 5, last: File > About Lloyd3D: the version, Joshua's links (the GitHub repo until he adds more), the licence and
// what it is built with; links open in a new tab (in the desktop app, the browser).
export default async ({ page, L, wait, check }) => {
  await page.click('#fileBtn'); await page.click('#aboutBtn'); await wait(200);
  check('File > About Lloyd3D opens the About panel with its version', await L("document.getElementById('about').open && /^v\\d/.test(document.getElementById('aboutVer').textContent) && document.getElementById('fileMenu').hidden"));
  const links = await L("JSON.stringify([...document.querySelectorAll('#aboutLinks a')].map(a => [a.textContent, a.href, a.target, a.rel]))").then(JSON.parse);
  check('More from Joshua links the Lloyd3D repo, opening in a new tab', links.length >= 1 && links[0][1] === 'https://github.com/Joshspaceboy/Lloyd3D' && links[0][2] === '_blank' && /noopener/.test(links[0][3]), JSON.stringify(links));
  check('it names the licence and credits the libraries and fonts', await L("/AGPL/.test(document.getElementById('about').textContent) && document.querySelectorAll('#aboutCredits li').length === 6 && /Manifold/.test(document.getElementById('aboutCredits').textContent)"));
  await page.click('#aboutFonts'); await wait(200);
  check('Font licences opens from it', await L("!document.getElementById('about').open && document.getElementById('fontLic').open"));
  await page.click('#fontLicClose'); await page.click('#fileBtn'); await page.click('#aboutBtn'); await page.keyboard.press('Escape'); await wait(150);
  check('Esc closes it', await L("!document.getElementById('about').open"));
};
