// Web app (dist-web/) test: served over http://localhost, fixed time 2026-12-05 15:34 Europe/Lisbon.
// Phone + desktop layouts, real geolocation, PDF download, ERA5 temperatures (mocked Open-Meteo), offline.
const { chromium, devices } = require('playwright');
const A = require('astronomy-engine');
const http = require('http'), fs = require('fs'), path = require('path');

const ROOT = path.resolve(__dirname, '..', 'dist-web');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

// synthetic ERA5 answer: 1991–2020 daily means, month m → 5 + 1.5·m °C
function fakeEra5() {
  const time = [], temp = [];
  for (let t = Date.UTC(1991, 0, 1); t <= Date.UTC(2020, 11, 31); t += 864e5) { const d = new Date(t); time.push(d.toISOString().slice(0, 10)); temp.push(5 + 1.5 * d.getUTCMonth()); }
  return JSON.stringify({ latitude: 35.7, longitude: 139.7, elevation: 40, daily_units: { temperature_2m_mean: '°C' }, daily: { time, temperature_2m_mean: temp } });
}

async function run(browser, label, ctxOpts, url) {
  const ctx = await browser.newContext({ ...ctxOpts, timezoneId: 'Europe/Lisbon', locale: 'en-GB', acceptDownloads: true,
    permissions: ['geolocation'], geolocation: { latitude: 41.15, longitude: -8.61 } });
  const page = await ctx.newPage();
  const errors = [], external = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('request', r => { const u = new URL(r.url()); if (u.hostname !== 'localhost') external.push(u.hostname); });
  let era5Calls = 0;
  await ctx.route('https://archive-api.open-meteo.com/**', r => { era5Calls++; r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: fakeEra5() }); });
  await page.clock.setFixedTime(new Date('2026-12-05T15:34:00Z'));
  await page.goto(url);
  await page.waitForSelector('#d #dialbody path');

  // layout
  const lay = await page.evaluate(() => { const d = document.getElementById('d').getBoundingClientRect();
    return { overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth, dialW: d.width, vw: innerWidth }; });
  check(`${label}: no sideways scrolling`, !lay.overflow);
  check(`${label}: dial fills the width sensibly`, lay.dialW >= Math.min(lay.vw - 40, 600) && lay.dialW <= lay.vw, `${Math.round(lay.dialW)} px of ${lay.vw}`);
  check(`${label}: no clock time shown`, !/\b\d{1,2}:\d{2}\b/.test(await page.innerText('main')));

  // PWA basics
  const man = await page.evaluate(() => fetch(document.querySelector('link[rel=manifest]').href).then(r => r.json()));
  check(`${label}: manifest with 192 + 512 icons`, man.display === 'standalone' && ['192x192', '512x512'].every(s => man.icons.some(i => i.sizes === s)));
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); await page.waitForSelector('#d #dialbody path');
  check(`${label}: offline worker controls the page`, await page.evaluate(() => !!navigator.serviceWorker.controller));

  // geolocation denied first → "Try again" → allowed → Porto (permission watcher hidden so the button does the work)
  await ctx.clearPermissions();
  await page.evaluate(() => Object.defineProperty(navigator, 'permissions', { value: undefined, configurable: true }));
  await page.click('#geo');
  await page.waitForSelector('#georetry', { timeout: 8000 });
  check(`${label}: denied location offers "Try again"`, /allow location for this site/i.test(await page.textContent('#geomsg')) && await page.isVisible('#coord'));
  await ctx.grantPermissions(['geolocation']);
  await page.click('#georetry');
  await page.waitForFunction(() => /Near Porto/.test(document.getElementById('title').textContent), null, { timeout: 8000 });
  check(`${label}: "Try again" after allowing finds Porto`, !(await page.isVisible('#locov')), await page.textContent('#title'));
  await page.evaluate(() => delete navigator.permissions);

  // the same, retried by itself when the permission turns to "granted" while the pop-up is open
  await ctx.clearPermissions();
  await page.click('#geo');
  await page.waitForSelector('#georetry', { timeout: 8000 });
  await ctx.grantPermissions(['geolocation']);
  const auto = await page.waitForFunction(() => !document.getElementById('locov').classList.contains('open'), null, { timeout: 8000 }).then(() => true, () => false);
  check(`${label}: allowing location retries by itself`, auto && /Near Porto/.test(await page.textContent('#title')));

  // geolocation (works outside Claude)
  await page.click('#geo');
  await page.waitForFunction(() => /Porto/.test(document.getElementById('title').textContent), null, { timeout: 8000 });
  check(`${label}: "Use my location" finds Porto`, true, await page.textContent('#title'));

  // ERA5 temperatures for a city without presets
  era5Calls = 0;
  await page.fill('#q', 'tokyo'); await page.waitForSelector('#results button'); await page.click('#results button:first-child');
  await page.waitForFunction(() => /ERA5/.test(document.getElementById('info').textContent), null, { timeout: 8000 });
  // band circles are drawn outermost first: with the default order that is Dec … Jan
  const bands = await page.evaluate(() => [...document.querySelectorAll('#dialbody > circle')].slice(1, 13).map(c => c.getAttribute('fill')));
  check(`${label}: ERA5 temperatures colour the bands`, era5Calls === 1 && bands[11] === '#c9d9ea' && bands[0] === '#f5d3b0', `Jan ${bands[11]}, Dec ${bands[0]}`);
  await page.reload(); await page.waitForSelector('#d #dialbody path');
  await page.waitForFunction(() => /ERA5/.test(document.getElementById('info').textContent));
  check(`${label}: temperatures cached per place`, era5Calls === 1);

  // PDF download (local libraries, no CDN)
  check(`${label}: Download PDF button shown`, await page.isVisible('#pdf'));
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.click('#pdf')]);
  const file = await dl.path(); const head = fs.readFileSync(file).subarray(0, 5).toString(); const size = fs.statSync(file).size;
  check(`${label}: PDF downloads`, head === '%PDF-' && size > 50000 && /^sundial-tokyo\.pdf$/.test(dl.suggestedFilename()), `${dl.suggestedFilename()}, ${Math.round(size / 1024)} KiB`);

  // offline
  await ctx.setOffline(true);
  await page.reload(); await page.waitForSelector('#d #dialbody path');
  check(`${label}: works offline`, (await page.textContent('#title')).includes('Tokyo'));
  await ctx.setOffline(false);

  check(`${label}: no page errors`, errors.length === 0, errors.join(' | '));
  check(`${label}: only network host contacted is Open-Meteo`, external.every(h => h === 'archive-api.open-meteo.com'), [...new Set(external)].join(' '));
  await ctx.close();
}

// live-dial extras, once at desktop size: reading circle by day, circle toggle (kept across reloads), gray night line
async function liveExtras(browser, url) {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 900 }, timezoneId: 'Europe/Lisbon', locale: 'en-GB' });
  await ctx.route('https://archive-api.open-meteo.com/**', r => r.abort());
  const errors = [];
  const open = async (iso) => { const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
    await page.clock.setFixedTime(new Date(iso)); await page.goto(url); await page.waitForSelector('#d #dialbody path'); return page; };
  let page = await open('2026-12-05T15:34:00Z');
  check('reading circle by day, no magnifier', await page.locator('#rcircle').count() === 1 && await page.locator('[transform*="scale"]').count() === 0);
  await page.click('#circ');
  check('circle toggle off hides the circle', await page.locator('#rcircle').count() === 0 && await page.locator('#lc').count() === 0 && /Show circle/.test(await page.textContent('#circ')));
  await page.reload(); await page.waitForSelector('#d #dialbody path');
  check('circle setting kept after reload', await page.locator('#rcircle').count() === 0 && /Show circle/.test(await page.textContent('#circ')));
  await page.click('#circ');
  check('circle toggle on brings the circle back', await page.locator('#rcircle').count() === 1 && /Hide circle/.test(await page.textContent('#circ')));
  await page.close();

  // month order selector
  page = await open('2026-12-05T15:34:00Z');
  const monthR = () => page.evaluate(() => [...document.querySelectorAll('#dialbody text[font-size="2.6"]')].filter(t => /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/.test(t.textContent)).reduce((o, t) => { o[t.textContent.slice(0, 3)] = Math.hypot(+t.getAttribute('x'), +t.getAttribute('y')); return o; }, {}));
  let mr = await monthR();
  check('default order: Jan at the inner ring, increasing', mr.Jan < mr.Feb && mr.Nov < mr.Dec && Math.min(...Object.values(mr)) === mr.Jan);
  await page.selectOption('#inner', '6');
  mr = await monthR();
  check('selector Jul / increasing changes the band order', mr.Jul < mr.Aug && mr.Dec < mr.Jan && Math.max(...Object.values(mr)) === mr.Jun);
  await page.reload(); await page.waitForSelector('#d #dialbody path');
  mr = await monthR();
  check('month order kept after reload', await page.inputValue('#inner') === '6' && mr.Jul < mr.Aug && Math.max(...Object.values(mr)) === mr.Jun);
  const circR = await page.evaluate(() => { const c = document.querySelector('#lc circle'); return c && Math.hypot(+c.getAttribute('cx'), +c.getAttribute('cy')); });
  check('reading circle sits in the current month band', circR != null && Math.abs(circR - mr.Dec) < 0.01, circR && `${circR.toFixed(2)} vs Dec ${mr.Dec.toFixed(2)}`);
  await page.selectOption('#inner', '0');
  await page.close();

  const night = '2026-12-05T22:00:00Z';
  page = await open(night);
  const nl = await page.evaluate(() => { const l = document.getElementById('nightline'); return l && { x: +l.getAttribute('x2'), y: +l.getAttribute('y2'), stroke: l.getAttribute('stroke') }; });
  const obs = new A.Observer(38.7223, -9.1393, 0), eq = A.Equator(A.Body.Sun, new Date(night), obs, true, true), hor = A.Horizon(new Date(night), obs, eq.ra, eq.dec);
  const want = (hor.azimuth + 180) % 360, got = nl ? (Math.atan2(nl.x, -nl.y) * 180 / Math.PI + 360) % 360 : NaN, diff = Math.abs(((got - want + 540) % 360) - 180);
  check('night: gray line opposite the sun (within 1°)', !!nl && hor.altitude < 0 && diff <= 1, nl && `line ${got.toFixed(2)}°, sun az + 180 = ${want.toFixed(2)}°`);
  check('night: no shadow, no day circle', await page.locator('#d line[opacity=".5"]').count() === 0 && await page.locator('#lc').count() === 0);
  const nc = await page.evaluate(() => { const c = document.getElementById('nightcircle'), b = document.getElementById('monthband'); return c && { x: +c.getAttribute('cx'), y: +c.getAttribute('cy'), r: +c.getAttribute('r'), stroke: c.getAttribute('stroke'), band: +b.getAttribute('r') }; });
  const ncBearing = nc ? (Math.atan2(nc.x, -nc.y) * 180 / Math.PI + 360) % 360 : NaN;
  check('night: gray circle on the gray line at the month radius', !!nc && nc.r === 6 && nc.stroke === nl.stroke && Math.abs(Math.hypot(nc.x, nc.y) - nc.band) < 0.02 && Math.abs(ncBearing - got) < 0.05);
  await page.click('#circ');
  check('night: circle toggle hides the night circle', await page.locator('#nightcircle').count() === 0 && await page.locator('#nightline').count() === 1);
  await page.click('#circ');
  check('night: no clock time shown', !/\b\d{1,2}:\d{2}\b/.test(await page.innerText('main')));
  check('live extras: no page errors', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

(async () => {
  await new Promise(r => server.listen(0, r));
  const url = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  const { defaultBrowserType: _a, ...iphone } = devices['iPhone 13'];
  const { defaultBrowserType: _b, ...pixel } = devices['Pixel 7'];
  await run(browser, 'iPhone size', iphone, url);
  await run(browser, 'Android size', pixel, url);
  await run(browser, 'desktop', { viewport: { width: 1440, height: 900 } }, url);
  await liveExtras(browser, url);
  await browser.close(); server.close();
  const failed = results.filter(x => !x).length;
  console.log(failed ? `web: ${failed} FAILED` : `web: all ${results.length} checks PASS`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); server.close(); process.exit(1); });
