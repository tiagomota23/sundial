// Web app (dist-web/) test: served over http://localhost, fixed time 2026-12-05 15:34 Europe/Lisbon.
// Phone + desktop layouts, real geolocation, PDF download, ERA5 temperatures (mocked Open-Meteo), offline.
const { chromium, devices } = require('playwright');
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
  const bands = await page.evaluate(() => [...document.querySelectorAll('#dialbody > circle')].slice(1, 13).map(c => c.getAttribute('fill')));
  check(`${label}: ERA5 temperatures colour the bands`, era5Calls === 1 && bands[0] === '#c9d9ea' && bands[11] === '#f5d3b0', `Jan ${bands[0]}, Dec ${bands[11]}`);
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

(async () => {
  await new Promise(r => server.listen(0, r));
  const url = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  const { defaultBrowserType: _a, ...iphone } = devices['iPhone 13'];
  const { defaultBrowserType: _b, ...pixel } = devices['Pixel 7'];
  await run(browser, 'iPhone size', iphone, url);
  await run(browser, 'Android size', pixel, url);
  await run(browser, 'desktop', { viewport: { width: 1440, height: 900 } }, url);
  await browser.close(); server.close();
  const failed = results.filter(x => !x).length;
  console.log(failed ? `web: ${failed} FAILED` : `web: all ${results.length} checks PASS`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); server.close(); process.exit(1); });
