// Opens the built app in headless Chrome with the sample model and gives check files the same helpers as the
// smoke tests. Used by tests/check.mjs.
import { chromium } from 'playwright-core';

export async function openApp() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  let failed = 0;
  const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  ' + detail}`); if (!ok) failed++; };
  const L = expr => page.evaluate(expr);
  const wait = ms => page.waitForTimeout(ms);
  async function at(p) { const [x, y] = await page.evaluate(q => window.__lloyd.screenOf(q), p); await page.mouse.move(x, y); await wait(120); return [x, y]; }
  async function click(p, button = 'left') { await at(p); await page.mouse.down({ button }); await page.mouse.up({ button }); await wait(150); }
  const parts = () => L('__lloyd.doc().parts.length');
  const part = id => L(`JSON.stringify(__lloyd.doc().parts.find(p => p.id === ${id}) || null)`).then(JSON.parse);
  // a new part (plain JSON, without id) added straight to the model; returns its id
  const addPart = spec => L(`(() => { const d = __lloyd.doc(), id = d.nextId++; d.parts.push({ kind: 'solid', color: 0, parent: null, ...${JSON.stringify(spec)}, id }); __lloyd.redraw(); return id; })()`);
  const select = ids => L(`__lloyd.st.comps = []; __lloyd.st.selSet = new Set(${JSON.stringify(ids)}); __lloyd.st.sel = ${JSON.stringify(ids.at(-1) ?? null)}; __lloyd.redraw()`);
  await page.goto(new URL('../docs/index.html', import.meta.url).href);
  await wait(1500);
  await L("document.getElementById('intro').hidden = true; document.getElementById('start').hidden = true; __lloyd.st.cursorMode = true; if (!__lloyd.doc().parts.length) __lloyd.useSample()");
  async function done() { check('no page errors', errors.length === 0, errors.join(' | ')); await browser.close(); return failed; }
  return { page, L, wait, at, click, parts, part, addPart, select, check, done };
}
