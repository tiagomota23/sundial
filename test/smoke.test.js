// Playwright smoke test of dist/index.html at a fixed time: 2026-12-05 15:34 Europe/Lisbon.
// BROWSER picks the engine: chromium (default) or webkit (Safari's engine).
const playwright = require('playwright');
const BROWSER = process.env.BROWSER || 'chromium';
const path = require('path');

const FILE = 'file://' + path.resolve(__dirname, '..', 'dist', 'index.html');
const results = [];
function check(name, ok, detail) { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); }
function lum(rgb) { const v = rgb.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number).map(c => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; }
function contrast(a, b) { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); }

(async () => {
  const browser = await playwright[BROWSER].launch();
  const ctx = await browser.newContext({ timezoneId: 'Europe/Lisbon', locale: 'en-GB', viewport: { width: 420, height: 900 } });
  const page = await ctx.newPage();
  const errors = [], external = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('request', r => { const u = r.url(); if (!u.startsWith('file:') && !u.startsWith('data:')) external.push(u); });
  await page.clock.setFixedTime(new Date('2026-12-05T15:34:00Z')); // Lisbon = UTC in December
  // dist/index.html is the Claude artifact: stand in for the artifact runtime (capabilities not granted),
  // so the page takes its in-Claude paths and must not touch the network.
  await page.addInitScript(() => { window.claude = { use: () => Promise.reject({ code: 'not_granted' }) }; });
  await page.goto(FILE);

  // initial render
  await page.waitForSelector('#d #dialbody path');
  check('dial renders (Lisboa default)', (await page.textContent('#title')).includes('Lisboa'));
  check('Lisboa stick = 38 cm', /Stick: 38 cm/.test(await page.textContent('#info')));
  const nowTxt = await page.textContent('#now');
  check('live shadow shown, current month = Dec', /Dec/.test(nowTxt) && /Sun .*high/.test(nowTxt), nowTxt.slice(0, 80));
  check('live shadow drawn with reading circle', await page.locator('#d clipPath#lc').count() === 1);
  check('no clock time shown on page', !/\b\d{1,2}:\d{2}\b/.test(await page.innerText('main')));

  // month order: default = this month (Dec on the test date) at the rim, increasing, so Jan by the stick; the selector changes it and is remembered
  {
    const monthR = () => page.evaluate(() => [...document.querySelectorAll('#dialbody text[font-size="2.6"]')].filter(t => /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/.test(t.textContent)).reduce((o, t) => { o[t.textContent.slice(0, 3)] = Math.hypot(+t.getAttribute('x'), +t.getAttribute('y')); return o; }, {}));
    let r = await monthR();
    check('default order: Jan innermost, Feb next, Dec at the rim', r.Jan < r.Feb && r.Feb < r.Mar && r.Nov < r.Dec && /1 Jan here → 31 Dec at rim/.test(await page.textContent('#d')));
    await page.click('#cfg'); await page.selectOption('#inner', '6'); await page.selectOption('#dir', 'dec'); await page.click('#cfgok');
    r = await monthR();
    check('selector Jul / decreasing: Jul innermost, Jun next, Aug at the rim', r.Jul < r.Jun && r.Jun < r.May && r.Sep < r.Aug && Math.max(...Object.values(r)) === r.Aug && /31 Jul at the centre → 1 Aug at the rim/.test(await page.textContent('#ordtxt')));
    await page.reload(); await page.waitForSelector('#d #dialbody path');
    r = await monthR();
    check('order kept after reload', await page.inputValue('#inner') === '6' && await page.inputValue('#dir') === 'dec' && r.Jul < r.Jun && r.Sep < r.Aug);
    const band = await page.evaluate(() => { const b = document.getElementById('monthband'); return { r: +b.getAttribute('r'), w: +b.getAttribute('stroke-width') }; });
    const want = r.Dec; // December, the current month in this test
    check('current-month band follows the order', Math.abs(band.r - want) < 0.01, `band r ${band.r.toFixed(2)}, Dec label r ${want.toFixed(2)}`);
    await page.click('#cfg'); await page.selectOption('#inner', '0'); await page.selectOption('#dir', 'inc'); await page.click('#cfgok');
  }

  // screen dial (artifact build): opens, stick at the left-edge midpoint, north to the right, closes
  await page.click('#scrbtn'); await page.waitForSelector('#scrdial path');
  const sg = await page.evaluate(() => { const m = document.getElementById('scrdial').getCTM(), H = innerHeight, W = innerWidth, R = Math.min(W, H / 2);
    return Math.abs(m.e) < 0.5 && Math.abs(m.f - H / 2) < 0.5 && Math.abs((m.c * -100 + m.e) - R) < 0.5; });
  check('screen dial: stick at left-edge midpoint, north to the right', sg);
  await page.click('#scrx');
  await page.waitForFunction(() => !(history.state && history.state.scr));   // the exit steps back in history; let it land
  await page.waitForTimeout(200);
  check('screen dial: exit', await page.isHidden('#scr'));

  // search
  await page.fill('#q', 'porto');
  await page.waitForSelector('#results button');
  const first = await page.textContent('#results button:first-child');
  check('search "porto" → first result Porto, Portugal', /^Porto\s*Portugal/.test(first), first);
  await page.click('#results button:first-child');
  check('select Porto', (await page.textContent('#title')) === 'Porto, Portugal');
  await page.fill('#q', 'paris, fr');
  await page.waitForSelector('#results button');
  check('"name, country" filter', /^Paris\s*France/.test(await page.textContent('#results button:first-child')));
  await page.fill('#q', '');

  // location pop-up with coordinates
  await page.click('#geo');
  check('pop-up opens with coordinate box shown immediately', await page.isVisible('#coord'));
  await page.fill('#coord', '39.545, -8.32');
  await page.click('#coordgo');
  await page.waitForFunction(() => /39\.55°N/.test(document.getElementById('info').textContent));
  const info = await page.textContent('#info');
  check('pasted coordinates → dial renders for 39.545, -8.32', /39\.55°N/.test(info) && await page.locator('#d #dialbody path').count() > 10, info.slice(0, 70));
  check('Castelo de Bode temps preset applied', /Tomar/.test(info));
  check('stick height for 39.5°N = 36 cm', /Stick: 36 cm/.test(info));

  // theme
  // the background fades for 0.2 s after a theme change: let it finish before reading it
  const bgOf = () => page.evaluate(async () => { await Promise.allSettled(document.getAnimations().map(a => a.finished)); return getComputedStyle(document.body).backgroundColor; });
  const dialFill = () => page.evaluate(() => document.querySelector('#dialbody circle').getAttribute('fill'));
  const dialBefore = await dialFill();
  await page.click('.theme button[data-t="dark"]');
  check('dark theme applied', (await page.getAttribute('html', 'data-theme')) === 'dark');
  await page.fill('#q', 'lisb');
  const qc = await page.evaluate(() => { const s = getComputedStyle(document.getElementById('q')); return [s.webkitTextFillColor || s.color, s.backgroundColor]; });
  const cq = contrast(qc[0], qc[1]);
  check('dark mode: typed search text readable', cq >= 4.5, `contrast ${cq.toFixed(1)}:1`);
  await page.fill('#q', '');
  await page.click('#geo');
  await page.fill('#coord', '38.7, -9.1');
  const cc = await page.evaluate(() => { const s = getComputedStyle(document.getElementById('coord')); return [s.webkitTextFillColor || s.color, s.backgroundColor]; });
  const ccr = contrast(cc[0], cc[1]);
  check('dark mode: typed coordinates readable', ccr >= 4.5, `contrast ${ccr.toFixed(1)}:1`);
  await page.click('#locx');
  check('dial unchanged by dark mode', (await dialFill()) === dialBefore);
  const darkBg = await bgOf();
  await page.click('.theme button[data-t="light"]');
  check('light theme applied', (await page.getAttribute('html', 'data-theme')) === 'light' && (await bgOf()) !== darkBg);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.click('.theme button[data-t="auto"]');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark', null, { timeout: 3000 }).catch(() => {});
  const autoDark = await page.getAttribute('html', 'data-theme');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light', null, { timeout: 3000 }).catch(() => {});
  const autoLight = await page.getAttribute('html', 'data-theme');
  check('auto theme follows system', autoDark === 'dark' && autoLight === 'light', `${autoDark}/${autoLight}`);
  await page.reload(); await page.waitForSelector('#d #dialbody path');
  check('theme choice persists', await page.locator('.theme button.on[data-t="auto"]').count() === 1);

  // geolocation fallback (denied in this browser) → message within 5 s
  await page.click('#geo');
  await page.waitForFunction(() => /paste your coordinates/i.test(document.getElementById('geomsg').textContent), null, { timeout: 7000 });
  check('geolocation fallback message', true);

  check('no page / console errors', errors.length === 0, errors.join(' | '));
  check('no runtime network fetches', external.length === 0, external.join(' '));
  await browser.close();
  const failed = results.filter(r => !r.ok).length;
  console.log(failed ? `smoke (${BROWSER}): ${failed} FAILED` : `smoke (${BROWSER}): all ${results.length} checks PASS`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
