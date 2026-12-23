// Web app (dist-web/) test: served over http://localhost, fixed time 2026-12-05 15:34 Europe/Lisbon.
// Phone + desktop layouts, real geolocation, PDF download, ERA5 temperatures (mocked Open-Meteo), offline.
// BROWSER picks the engine: chromium (default) or webkit (Safari's engine).
const playwright = require('playwright');
const { devices } = playwright;
const BROWSER = process.env.BROWSER || 'chromium';
const A = require('astronomy-engine');
const http = require('http'), fs = require('fs'), path = require('path');

const ROOT = path.resolve(__dirname, '..', 'dist-web');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
let serverDown = false;
const server = http.createServer((req, res) => {
  if (serverDown) return req.socket.destroy();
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
  // Playwright's WebKit lets requests from a page with an offline worker past ctx.route(), so there the stand-in
  // for Open-Meteo goes into the page's own fetch
  if (BROWSER === 'webkit') {
    await ctx.exposeFunction('era5Stub', () => { era5Calls++; return fakeEra5(); });
    await ctx.addInitScript(() => { const real = window.fetch.bind(window);
      window.fetch = (u, o) => String(u.url || u).startsWith('https://archive-api.open-meteo.com/') ? window.era5Stub().then(body => new Response(body, { status: 200, headers: { 'content-type': 'application/json' } })) : real(u, o); });
  }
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

  // the same, retried by itself when the permission turns to "granted" while the pop-up is open
  // (in a fresh page: this one may still answer with the position it already has)
  await ctx.clearPermissions();
  await page.reload(); await page.waitForSelector('#d #dialbody path');
  // Playwright's WebKit does not tell the page that a permission changed, so there the test sends that signal itself
  if (BROWSER === 'webkit') await page.evaluate(async () => {
    const real = await navigator.permissions.query({ name: 'geolocation' }).catch(e => ({ state: String(e) }));
    window.permSeen = [real.state]; real.onchange = () => window.permSeen.push('change → ' + real.state);
    window.permFake = { state: 'denied', onchange: null };
    Object.defineProperty(navigator, 'permissions', { value: { query: () => Promise.resolve(window.permFake) }, configurable: true });
  });
  await page.click('#geo');
  await page.waitForSelector('#georetry', { timeout: 8000 });
  await ctx.grantPermissions(['geolocation']);
  if (BROWSER === 'webkit') {
    await page.waitForTimeout(500);
    console.log(`      WebKit's own permission signals: ${await page.evaluate(() => { const seen = window.permSeen.join(', '); window.permFake.state = 'granted'; window.permFake.onchange(); return seen; })}`);
  }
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

  // offline: the server drops every connection, so only the offline worker can answer
  // (ctx.setOffline crashes the reload in Playwright's WebKit)
  serverDown = true;
  await page.reload(); await page.waitForSelector('#d #dialbody path');
  check(`${label}: works offline`, (await page.textContent('#title')).includes('Tokyo'));
  serverDown = false;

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
  check('day: current month band darkened', await page.locator('#monthband').count() === 1);
  check('reading circle by day, no magnifier', await page.locator('#rcircle').count() === 1 && await page.locator('[transform*="scale"]').count() === 0);
  await page.click('#circ');
  check('circle toggle off hides the circle', await page.locator('#rcircle').count() === 0 && await page.locator('#lc').count() === 0 && await page.getAttribute('#circ', 'aria-checked') === 'false');
  await page.reload(); await page.waitForSelector('#d #dialbody path');
  check('circle setting kept after reload', await page.locator('#rcircle').count() === 0 && await page.getAttribute('#circ', 'aria-checked') === 'false');
  await page.click('#circ');
  check('circle toggle on brings the circle back', await page.locator('#rcircle').count() === 1 && await page.getAttribute('#circ', 'aria-checked') === 'true');
  await page.close();

  // default order follows the calendar: in March, Apr by the stick and Mar at the rim; the current-month band is the outer ring
  {
    const pm = await ctx.newPage(); pm.on('pageerror', e => errors.push(e.message));
    await pm.clock.setFixedTime(new Date('2026-03-10T12:00:00Z')); await pm.goto(url); await pm.waitForSelector('#d #dialbody path');
    const r = await pm.evaluate(() => [...document.querySelectorAll('#dialbody text[font-size="2.6"]')].filter(t => /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/.test(t.textContent)).reduce((o, t) => { o[t.textContent.slice(0, 3)] = Math.hypot(+t.getAttribute('x'), +t.getAttribute('y')); return o; }, {}));
    const band = await pm.evaluate(() => +document.getElementById('monthband').getAttribute('r'));
    check('default order in March: Apr by the stick, Mar at the rim, increasing', Math.min(...Object.values(r)) === r.Apr && Math.max(...Object.values(r)) === r.Mar && r.Apr < r.May);
    check('default order in March: current-month band is the outer ring', Math.abs(band - r.Mar) < 0.01);
    await pm.close();
  }

  // controls: one button per concept
  page = await open('2026-12-05T15:34:00Z');
  check('controls: month order lives in the ⚙︎ window, closed by default', !(await page.isVisible('#inner')) && await page.isVisible('#cfg'));
  await page.click('#cfg');
  check('controls: ⚙︎ opens the month order window', await page.isVisible('#inner') && await page.isVisible('#dir') && /1 Jan by the stick → 31 Dec at the rim/.test(await page.textContent('#cfgsum')));
  await page.keyboard.press('Escape');
  check('controls: Esc closes it', !(await page.isVisible('#inner')));
  check('controls: reading circle is a switch', await page.getAttribute('#circ', 'role') === 'switch' && await page.getAttribute('#circ', 'aria-checked') === 'true');
  check('controls: Dial / Screen option box, Dial selected', await page.evaluate(() => document.getElementById('dialbtn').classList.contains('on') && !document.getElementById('scrbtn').classList.contains('on')));
  await page.click('#scrbtn');
  check('controls: Screen selected while the screen dial is open', await page.evaluate(() => document.getElementById('scrbtn').classList.contains('on')));
  await page.click('#scrx');
  check('controls: back to Dial after exit', await page.evaluate(() => document.getElementById('dialbtn').classList.contains('on')));
  check('controls: Download PDF at the bottom, after the instructions', await page.evaluate(() => { const ul = document.querySelector('main ul'), b = document.getElementById('pdf'); return !!(ul.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) && !document.querySelector('.bar').contains(b); }));
  await page.close();

  // month order selector
  page = await open('2026-12-05T15:34:00Z');
  const monthR = () => page.evaluate(() => [...document.querySelectorAll('#dialbody text[font-size="2.6"]')].filter(t => /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/.test(t.textContent)).reduce((o, t) => { o[t.textContent.slice(0, 3)] = Math.hypot(+t.getAttribute('x'), +t.getAttribute('y')); return o; }, {}));
  let mr = await monthR();
  check('default order in December: Jan by the stick, Dec at the rim (this month outermost)', mr.Jan < mr.Feb && mr.Nov < mr.Dec && Math.min(...Object.values(mr)) === mr.Jan);
  await page.click('#cfg'); await page.selectOption('#inner', '6'); await page.click('#cfgok');
  mr = await monthR();
  check('selector Jul / increasing changes the band order', mr.Jul < mr.Aug && mr.Dec < mr.Jan && Math.max(...Object.values(mr)) === mr.Jun);
  await page.reload(); await page.waitForSelector('#d #dialbody path');
  mr = await monthR();
  check('month order kept after reload', await page.inputValue('#inner') === '6' && mr.Jul < mr.Aug && Math.max(...Object.values(mr)) === mr.Jun);
  const circR = await page.evaluate(() => { const c = document.querySelector('#lc circle'); return c && Math.hypot(+c.getAttribute('cx'), +c.getAttribute('cy')); });
  check('reading circle sits in the current month band', circR != null && Math.abs(circR - mr.Dec) < 0.01, circR && `${circR.toFixed(2)} vs Dec ${mr.Dec.toFixed(2)}`);
  await page.click('#cfg');
  check('month order: explicit choice shown as yours, Reset offered', /your choice/.test(await page.textContent('#cfgsum')) && await page.isVisible('#cfgreset'));
  await page.click('#cfgreset');
  mr = await monthR();
  check('month order: Reset returns to the default (this month, Dec, at the rim)', Math.max(...Object.values(mr)) === mr.Dec && Math.min(...Object.values(mr)) === mr.Jan && /default: this month at the rim/.test(await page.textContent('#cfgsum')) && !(await page.isVisible('#cfgreset')), JSON.stringify({ max: Object.keys(mr).find(k => mr[k] === Math.max(...Object.values(mr))), min: Object.keys(mr).find(k => mr[k] === Math.min(...Object.values(mr))), sum: await page.textContent('#cfgsum'), vis: await page.isVisible('#cfgreset') }));
  await page.click('#cfgok');
  await page.reload(); await page.waitForSelector('#d #dialbody path');
  check('month order: after Reset no choice is stored', await page.evaluate(() => localStorage.getItem('sundial-order-v2') === null));
  await page.close();

  const night = '2026-12-05T22:00:00Z';
  page = await open(night);
  const nl = await page.evaluate(() => { const l = document.getElementById('nightline'); return l && { x: +l.getAttribute('x2'), y: +l.getAttribute('y2'), stroke: l.getAttribute('stroke') }; });
  const obs = new A.Observer(38.7223, -9.1393, 0), eq = A.Equator(A.Body.Sun, new Date(night), obs, true, true), hor = A.Horizon(new Date(night), obs, eq.ra, eq.dec);
  const want = (hor.azimuth + 180) % 360, got = nl ? (Math.atan2(nl.x, -nl.y) * 180 / Math.PI + 360) % 360 : NaN, diff = Math.abs(((got - want + 540) % 360) - 180);
  check('night: gray line opposite the sun (within 1°)', !!nl && hor.altitude < 0 && diff <= 1, nl && `line ${got.toFixed(2)}°, sun az + 180 = ${want.toFixed(2)}°`);
  check('night: no shadow, no day circle', await page.locator('#d line[opacity=".5"]').count() === 0 && await page.locator('#lc').count() === 0);
  check('night: current month band darkened', await page.locator('#monthband').count() === 1);
  const nc = await page.evaluate(() => { const c = document.getElementById('nightcircle'), dec = [...document.querySelectorAll('#dialbody text[font-size="2.6"]')].find(t => /^Dec/.test(t.textContent)); return c && { x: +c.getAttribute('cx'), y: +c.getAttribute('cy'), r: +c.getAttribute('r'), stroke: c.getAttribute('stroke'), band: Math.hypot(+dec.getAttribute('x'), +dec.getAttribute('y')) }; });
  const ncBearing = nc ? (Math.atan2(nc.x, -nc.y) * 180 / Math.PI + 360) % 360 : NaN;
  check('night: gray circle on the gray line at the month radius', !!nc && nc.r === 6 && nc.stroke === nl.stroke && Math.abs(Math.hypot(nc.x, nc.y) - nc.band) < 0.02 && Math.abs(ncBearing - got) < 0.05);
  await page.click('#circ');
  check('night: circle toggle hides the night circle', await page.locator('#nightcircle').count() === 0 && await page.locator('#nightline').count() === 1);
  await page.click('#circ');
  await page.click('#scrbtn'); await page.click('#scrsh');
  check('night: computed shadow in the screen dial still shown (gray, away from the sun)', await page.evaluate(() => { const l = document.getElementById('scrshadow'); return !!l && l.dataset.night === '1' && l.getAttribute('stroke') === '#8a8273'; }));
  await page.click('#scrx');
  check('night: no clock time shown', !/\b\d{1,2}:\d{2}\b/.test(await page.innerText('main')));
  check('live extras: no page errors', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// screen dial: phone flat, stick at the left-edge midpoint, true north (south in the southern hemisphere) to the right
async function screenDial(browser, url, label, ctxOpts, place) {
  const ctx = await browser.newContext({ ...ctxOpts, timezoneId: 'Europe/Lisbon', locale: 'en-GB' });
  await ctx.route('https://archive-api.open-meteo.com/**', r => r.abort());
  if (place) await ctx.addInitScript(v => localStorage.setItem('sundial-place', v), JSON.stringify(place));
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.clock.setFixedTime(new Date('2026-12-05T15:34:00Z'));
  await page.goto(url); await page.waitForSelector('#d #dialbody path');
  await page.click('#scrbtn'); await page.waitForSelector('#scrdial path');
  const g = await page.evaluate(() => {
    const d = document.getElementById('scrdial'), m = d.getCTM(), W = innerWidth, H = innerHeight;
    const map = (x, y) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
    const tilted = [...d.querySelectorAll('text')].filter(t => { const c = t.getCTM(); return Math.abs(c.b) > 1e-6 * Math.abs(c.a) || c.a <= 0; }).length;
    return { W, H, c: map(0, 0), n: map(0, -100), s: map(0, 100), e: map(100, 0), texts: d.querySelectorAll('text').length, tilted, label: document.getElementById('scrn').textContent };
  });
  const land = g.W > g.H, R = land ? Math.min(g.H, g.W / 2) : Math.min(g.W, g.H / 2), south = place && place.lat < 0, edge = south ? g.s : g.n;
  const C = land ? [g.W / 2, g.H] : [0, g.H / 2], E = land ? [g.W / 2, g.H - R] : [R, g.H / 2];
  check(`${label}: stick at the midpoint of a long edge (${land ? 'bottom' : 'left'})`, Math.abs(g.c[0] - C[0]) < 0.5 && Math.abs(g.c[1] - C[1]) < 0.5, `${g.c.map(v => v.toFixed(1))} of ${g.W}×${g.H}`);
  check(`${label}: true ${south ? 'south' : 'north'} ${land ? 'up' : 'to the right edge'}`, Math.abs(edge[0] - E[0]) < 0.5 && Math.abs(edge[1] - E[1]) < 0.5 && new RegExp(`true ${south ? 'S' : 'N'} ${land ? '↑' : '→'} point the ${land ? 'top' : 'right'} edge`).test(g.label));
  check(`${label}: half-disc fits the viewport`, land ? (R <= g.H + 0.5 && 2 * R <= g.W + 0.5) : (R <= g.W + 0.5 && 2 * R <= g.H + 0.5));
  check(`${label}: one box holds the north info and the compass aid`, await page.evaluate(() => { const b = document.getElementById('scrn'); return ['scrnt', 'scraid', 'scrcomp'].every(id => b.contains(document.getElementById(id))) && /Phone compasses can be off/.test(b.textContent); }));
  check(`${label}: labels upright`, g.texts > 20 && g.tilted === 0, `${g.texts} labels`);
  await page.click('#scrsh');
  check(`${label}: computed shadow shown when asked`, await page.locator('#scrshadow').count() === 1);
  await page.click('#scrsh');
  check(`${label}: and hidden again`, await page.locator('#scrshadow').count() === 0);
  check(`${label}: screen dial shows no clock time`, !/\b\d{1,2}:\d{2}\b/.test(await page.innerText('#scr')));
  await page.click('#scrx');
  check(`${label}: exit button closes the screen dial`, await page.isHidden('#scr'));
  await page.click('#scrbtn');
  // a real browser uses the first Esc to leave full screen; do that here, so the key under test reaches the page
  if (await page.evaluate(async () => { await new Promise(r => setTimeout(r, 300)); if (!document.fullscreenElement) return false; await document.exitFullscreen(); return true; })) console.log(`      ${label}: was in full screen`);
  await page.keyboard.press('Escape');
  check(`${label}: Esc closes the screen dial`, await page.isHidden('#scr'));
  check(`${label}: screen dial, no page errors`, errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// compass aid, with mocked orientation events
async function compassAid(browser, url) {
  const mk = async ios => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Lisbon', locale: 'en-GB' });
    await ctx.route('https://archive-api.open-meteo.com/**', r => r.abort());
    await ctx.addInitScript(ios => { if (ios) window.DeviceOrientationEvent.requestPermission = () => Promise.resolve('granted'); else delete window.DeviceOrientationEvent.requestPermission; }, ios);
    const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(url); await page.waitForSelector('#d #dialbody path');
    return { ctx, page, errors };
  };
  const fire = (page, type, props) => page.evaluate(([type, props]) => { const e = new Event(type); for (const k in props) Object.defineProperty(e, k, { value: props[k] }); window.dispatchEvent(e); }, [type, props]);
  const state = page => page.evaluate(() => { const a = document.getElementById('scraid'); return { shown: !a.hidden, text: (() => { const ar = document.getElementById('scrarrow'), sv = ar.querySelector('svg'); return (sv ? (sv.dataset.dir === 'full' ? '◯' : sv.dataset.dir === 'cw' ? '↻' : '↺') : ar.textContent) + ' ' + document.getElementById('scrturn').textContent; })(), sweep: (() => { const sv = document.querySelector('#scrarrow svg'); return sv ? +sv.dataset.sweep : null; })(), cal: !document.getElementById('scrcal').hidden && a.classList.contains('cal'), acc: document.getElementById('scracc').textContent, diag: document.getElementById('scrdiag').textContent, ok: a.classList.contains('ok'), diff: +a.dataset.diff, head: +a.dataset.heading }; });
  const reopen = async page => { await page.click('#scrx'); await page.click('#scrbtn'); };

  // Android: absolute alpha, heading = 360 − alpha
  let { ctx, page, errors } = await mk(false);
  await page.click('#scrbtn');
  const declTxt = (await page.textContent('#scrn')).match(/([\d.]+)° ([EW])/), decl = declTxt ? (+declTxt[1]) * (declTxt[2] === 'E' ? -1 : 1) : 0;   // "true N is x° E of magnetic N" ⇔ magnetic N is west ⇔ declination −x
  check('compass: declination wording for Lisboa (west declination)', /true N is 0\.9° E of magnetic N/.test(await page.textContent('#scrn')), (await page.textContent('#scrn')).slice(0, 90));
  await fire(page, 'deviceorientation', { alpha: 110, beta: 0, gamma: 0, absolute: false });
  check('compass: relative (non-absolute) readings ignored', !(await state(page)).shown);
  await fire(page, 'deviceorientationabsolute', { alpha: 110, beta: 0, gamma: 0, absolute: true });   // magnetic 250°
  let st = await state(page);
  check('compass (Android): heading from absolute alpha, corrected by declination', st.shown && Math.abs(st.head - (250 + decl)) < 0.06, `true heading ${st.head}, decl ${decl}`);
  check('compass: rounded arrow ↻ (clockwise) and amount', st.text === `↻ ${Math.round(270 - 250 - decl)}°` && !st.ok, st.text);
  await reopen(page);
  await fire(page, 'deviceorientationabsolute', { alpha: 120, beta: 0, gamma: 0, absolute: true });   // magnetic 240 → turn right ~31
  await reopen(page);
  await fire(page, 'deviceorientationabsolute', { alpha: (360 - (300 - decl)) % 360, beta: 0, gamma: 0, absolute: true });   // true 300 → turn left 30
  st = await state(page);
  check('compass: ↺ (anticlockwise) when past the target', st.text === '↺ 30°', st.text);
  await reopen(page);
  await fire(page, 'deviceorientationabsolute', { alpha: (360 - (270 - decl)) % 360, beta: 2, gamma: -3, absolute: true });
  st = await state(page);
  check('compass: "aligned" at the target heading', st.ok && st.text === '◯ aligned', st.text);
  await fire(page, 'deviceorientationabsolute', { alpha: (360 - (270 - decl)) % 360, beta: 35, gamma: 0, absolute: true });
  st = await state(page);
  check('compass: "lay the phone flat" when tilted', st.text === '▭ lay the phone flat' && !st.ok, st.text);
  await reopen(page);
  await fire(page, 'deviceorientationabsolute', { alpha: (360 - (180 - decl)) % 360, beta: 0, gamma: 0, absolute: true });   // 90° off
  const big = await state(page);
  await reopen(page);
  await fire(page, 'deviceorientationabsolute', { alpha: (360 - (250 - decl)) % 360, beta: 0, gamma: 0, absolute: true });   // 20° off
  const small = await state(page);
  check('compass: arc grows towards alignment (90° off → 140° arc, 20° off → 245° arc)', Math.abs(big.sweep - 140) < 0.5 && Math.abs(small.sweep - 245) < 0.5 && big.text === '↻ 90°' && small.text === '↻ 20°', `${big.sweep} / ${small.sweep}`);
  // open gap from the arrowhead tip back to the arc's start stays ≥ 50° until aligned; sweep grows monotonically as |diff| falls
  const gaps = [];
  for (const dd of [30, 10, 5, 3]) {
    await reopen(page);
    await fire(page, 'deviceorientationabsolute', { alpha: (360 - (270 - dd - decl) + 720) % 360, beta: 0, gamma: 0, absolute: true });
    gaps.push(await page.evaluate(dd => {
      const line = document.getElementById('scrarcline').getAttribute('d').match(/[-\d.]+/g).map(Number), head = document.getElementById('scrarchead').getAttribute('d').match(/[-\d.]+/g).map(Number);
      const ang = (x, y) => Math.atan2(y - 28, x - 28) * 180 / Math.PI, start = ang(line[0], line[1]), tip = ang(head[0], head[1]);
      return { dd, gap: ((start - tip) % 360 + 360) % 360, sweep: +document.getElementById('scrarc').dataset.sweep, track: document.querySelectorAll('#scrarc circle').length > 0 };   // clockwise travel: gap runs on from tip to start
    }, dd));
  }
  check('compass: gap from arrow tip to arc start ≥ 60° at 30°, 10°, 5° and 3° off, nothing drawn in it', gaps.every(g => g.gap >= 60 && !g.track), gaps.map(g => `${g.dd}°: ${g.gap.toFixed(0)}°`).join(', '));
  check('compass: sweep grows monotonically as the deviation falls', gaps.every((g, i) => i === 0 || g.sweep > gaps[i - 1].sweep), gaps.map(g => g.sweep).join(' < '));
  await reopen(page);
  await fire(page, 'deviceorientationabsolute', { alpha: (360 - (269 - decl)) % 360, beta: 0, gamma: 0, absolute: true });
  check('compass: within ±2° the arc closes into a full circle, aligned', (await state(page)).text === '◯ aligned' && await page.evaluate(() => document.querySelectorAll('#scrarc circle').length === 1));
  const green = () => page.evaluate(() => { const b = document.getElementById('scrn'); return b.classList.contains('green') && getComputedStyle(b).backgroundColor === 'rgb(29, 122, 51)'; });
  check('compass: whole box green when aligned', await green());
  for (let i = 0; i < 25; i++) await fire(page, 'deviceorientationabsolute', { alpha: (360 - (267.5 - decl)) % 360, beta: 0, gamma: 0, absolute: true });
  const st25 = await state(page);
  check('compass: at 2.5° after aligning the box stays green but the arc is open again (ring only ≤ 2°)', await green() && Math.abs(Math.abs(st25.diff) - 2.5) < 0.1 && st25.text.startsWith('↻') && st25.sweep < 360, st25.text);
  for (let i = 0; i < 25; i++) await fire(page, 'deviceorientationabsolute', { alpha: (360 - (260 - decl)) % 360, beta: 0, gamma: 0, absolute: true });
  check('compass: back to the white box at 10° off', !(await green()) && (await state(page)).text === '↻ 10°');
  await reopen(page);
  await fire(page, 'deviceorientationabsolute', { alpha: (360 - (267.5 - decl)) % 360, beta: 0, gamma: 0, absolute: true });
  check('compass: 2.5° off from the start is not aligned yet', !(await green()));
  await reopen(page);
  for (let i = 0; i < 12; i++) await fire(page, 'deviceorientationabsolute', { alpha: i % 2 ? 40 : 160, beta: 0, gamma: 0, absolute: true });
  check('compass (Android): jumping readings → calibrate message, aid greyed', (await state(page)).cal);
  await reopen(page);
  await fire(page, 'deviceorientationabsolute', { alpha: 100, beta: 0, gamma: 0, absolute: true });
  await page.evaluate(() => window.dispatchEvent(new Event('compassneedscalibration')));
  check('compass (Android): compassneedscalibration → calibrate message', (await state(page)).cal);
  await page.click('#scrdiagbtn');
  const dg = await state(page);
  check('compass: details line shows raw heading, declination, screen angle, target, diff; no clock time', await page.isVisible('#scrdiag') && /magnetic 260\.0°/.test(dg.diag) && /declination -0\.9°/.test(dg.diag) && /screen angle 0°/.test(dg.diag) && /target 270°/.test(dg.diag) && /diff /.test(dg.diag) && !/\b\d{1,2}:\d{2}\b/.test(dg.diag), dg.diag.slice(0, 120));
  await reopen(page); await page.waitForTimeout(3300);
  check('compass: aid hidden when no readings arrive', !(await state(page)).shown && !(await page.isVisible('#scrcomp')));
  check('compass (Android): no page errors', errors.length === 0, errors.join(' | '));
  await ctx.close();

  // landscape: stick on the bottom edge, north up; the screen's top is the device's top turned by screen.orientation.angle
  for (const ang of [90, 270]) {
    const ctxL = await browser.newContext({ viewport: { width: 844, height: 390 }, timezoneId: 'Europe/Lisbon', locale: 'en-GB' });
    await ctxL.route('https://archive-api.open-meteo.com/**', r => r.abort());
    await ctxL.addInitScript(ang => { delete window.DeviceOrientationEvent.requestPermission; Object.defineProperty(screen, 'orientation', { value: { angle: ang }, configurable: true }); }, ang);
    const pg = await ctxL.newPage(); await pg.goto(url); await pg.waitForSelector('#d #dialbody path');
    await pg.click('#scrbtn');
    const dev = (360 - ang) % 360;   // device-top heading that puts the screen's top on true north
    await fire(pg, 'deviceorientationabsolute', { alpha: (360 - (dev - decl) + 720) % 360, beta: 0, gamma: 0, absolute: true });
    let s1 = await state(pg);
    const tgt = await pg.evaluate(() => document.getElementById('scraid').dataset.target);
    check(`compass, landscape (angle ${ang}): target is screen-top north, aligned`, tgt === '0' && s1.ok && s1.text === '◯ aligned', `${s1.text}, target ${tgt}`);
    await pg.click('#scrx'); await pg.click('#scrbtn');
    await fire(pg, 'deviceorientationabsolute', { alpha: (360 - (dev + 10 - decl) + 720) % 360, beta: 0, gamma: 0, absolute: true });
    s1 = await state(pg);
    check(`compass, landscape (angle ${ang}): 10° past → ↺ 10°`, s1.text === '↺ 10°', s1.text);
    await ctxL.close();
  }

  // iPhone: permission tap, then webkitCompassHeading
  ({ ctx, page, errors } = await mk(true));
  await page.click('#scrbtn');
  check('compass (iPhone): "Use phone compass" button shown', await page.isVisible('#scrcomp'));
  await page.click('#scrcomp'); await page.waitForTimeout(50);
  await fire(page, 'deviceorientation', { webkitCompassHeading: 265, alpha: 0, beta: 1, gamma: 1 });
  st = await state(page);
  check('compass (iPhone): webkitCompassHeading path', st.shown && Math.abs(st.head - (265 + decl)) < 0.06 && st.text === `↻ ${Math.round(5 - decl)}°`, `${st.text}, heading ${st.head}`);
  await fire(page, 'deviceorientation', { webkitCompassHeading: 265, webkitCompassAccuracy: 5, alpha: 0, beta: 1, gamma: 1 });
  st = await state(page);
  check('compass (iPhone): accuracy shown (±5°), no calibrate message', !st.cal && /±5°/.test(st.acc), st.acc);
  await fire(page, 'deviceorientation', { webkitCompassHeading: 265, webkitCompassAccuracy: -1, alpha: 0, beta: 1, gamma: 1 });
  check('compass (iPhone): accuracy −1 → calibrate', (await state(page)).cal);
  await fire(page, 'deviceorientation', { webkitCompassHeading: 265, webkitCompassAccuracy: 30, alpha: 0, beta: 1, gamma: 1 });
  check('compass (iPhone): accuracy ±30° → calibrate', (await state(page)).cal);
  check('compass (iPhone): no page errors', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// follow compass: the drawn dial turns about the stick so its N stays on true north
async function followCompass(browser, url) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Lisbon', locale: 'en-GB' });
  await ctx.route('https://archive-api.open-meteo.com/**', r => r.abort());
  // a working Screen Wake Lock (as on current phones) must not freeze the dial
  await ctx.addInitScript(() => { delete window.DeviceOrientationEvent.requestPermission; Object.defineProperty(navigator, 'wakeLock', { value: { request: () => Promise.resolve({ release: () => Promise.resolve() }) }, configurable: true }); });
  const page = await ctx.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.clock.setFixedTime(new Date('2026-12-05T15:34:00Z'));
  await page.goto(url); await page.waitForSelector('#d #dialbody path'); await page.click('#scrbtn');
  const t = (await page.textContent('#scrn')).match(/([\d.]+)° ([EW])/), decl = (+t[1]) * (t[2] === 'E' ? -1 : 1);
  const fire = (props) => page.evaluate(p => { const e = new Event('deviceorientationabsolute'); for (const k in p) Object.defineProperty(e, k, { value: p[k] }); window.dispatchEvent(e); }, props);
  const atDiff = (d, extra) => fire(Object.assign({ alpha: (720 - (270 - d - decl)) % 360, beta: 0, gamma: 0, absolute: true }, extra || {}));   // portrait target 270
  const geo = () => page.evaluate(() => {
    const d = document.getElementById('scrdial'), m = d.getCTM(), map = (x, y) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
    const c = map(0, 0), n = map(0, -100), rot = +((document.getElementById('scrrot').getAttribute('transform') || 'rotate(0)').match(/rotate\(([-\d.]+)\)/) || [0, 0])[1];
    const tilted = [...d.querySelectorAll('text')].filter(t => { const q = t.getCTM(); return Math.abs(q.b) > 1e-6 * Math.abs(q.a) || q.a <= 0; }).length;
    const a = document.getElementById('scraid'), sv = document.querySelector('#scrarrow svg');
    return { c, north: (Math.atan2(n[0] - c[0], -(n[1] - c[1])) * 180 / Math.PI + 360) % 360, rot, tilted, H: innerHeight, green: document.getElementById('scrn').classList.contains('green'), sweep: sv ? +sv.dataset.sweep : null, turn: a.dataset.turn };
  });
  const settle = () => page.waitForTimeout(700);
  for (let i = 0; i < 3; i++) await atDiff(40);
  await settle();
  let g = await geo();
  check('follow: dial turns by the deviation (+40° clockwise on screen)', Math.abs(g.rot - 40) < 0.5 && Math.abs(g.north - 130) < 0.5, `rotation ${g.rot}, N at ${g.north.toFixed(1)}° on screen`);
  check('follow: stick point stays at the left-edge midpoint', Math.abs(g.c[0]) < 0.5 && Math.abs(g.c[1] - g.H / 2) < 0.5);
  check('follow: labels stay upright', g.tilted === 0);
  check('follow: arc arrow still guides (40° off → 215° arc, not green)', Math.abs(g.sweep - 215) < 0.5 && g.turn === 'cw' && !g.green);
  check('box: no ✕ before the phone has been aligned', !(await page.isVisible('#scrnx')));
  check('follow: Dial option box shows Follow | Hold, Follow selected', await page.evaluate(() => document.getElementById('scrmfollow').classList.contains('on') && !document.getElementById('scrmhold').classList.contains('on')) && /exactly the north half/.test(await page.textContent('#scrfnote')));
  await page.click('#scrmhold');
  for (let i = 0; i < 25; i++) await atDiff(10);
  await settle(); g = await geo();
  check('follow: Hold keeps the rotation', Math.abs(g.rot - 40) < 0.5 && await page.getAttribute('#scrmhold', 'aria-pressed') === 'true', `rotation ${g.rot}`);
  await page.click('#scrmfollow'); await atDiff(10); await settle(); g = await geo();
  check('follow: Follow resumes', Math.abs(g.rot - 10) < 0.6, `rotation ${g.rot}`);
  for (let i = 0; i < 25; i++) await atDiff(0);
  await settle(); g = await geo();
  check('follow: at the ideal alignment rotation ≈ 0 and the box is green', Math.abs(g.rot) < 0.6 && g.green, `rotation ${g.rot}`);
  check('box: ✕ appears once aligned', await page.isVisible('#scrnx'));
  await page.click('#scrnx');
  check('box: ✕ closes the box, a "Show box" chip stays (green while aligned)', await page.isHidden('#scrn') && await page.isVisible('#scrnopen') && await page.evaluate(() => document.getElementById('scrnopen').classList.contains('green')));
  await page.click('#scrnopen');
  check('box: "Show box" brings it back', await page.isVisible('#scrn') && await page.isHidden('#scrnopen'));
  for (let i = 0; i < 25; i++) await atDiff(30);
  await settle();
  await page.evaluate(() => window.dispatchEvent(new Event('compassneedscalibration')));
  for (let i = 0; i < 25; i++) await atDiff(-20);
  await settle(); g = await geo();
  check('follow: calibration flag stops following (holds the last rotation)', Math.abs(g.rot - 30) < 0.6 && await page.isVisible('#scrcal'), `rotation ${g.rot}`);
  check('follow: no page errors', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// arrow direction, end to end. Seen from above with the phone flat, a compass heading grows clockwise.
// Portrait, northern hemisphere: the screen top should point 270° (W) so the right edge points N.
//   top at 250° → diff +20 → the phone must turn clockwise → the arc runs clockwise on screen, head leading.
//   top at 290° → diff −20 → anticlockwise.
// Landscape (screen angle 90°): the screen top should point 0° (N): top 340° → clockwise, top 20° → anticlockwise.
async function arrowDirection(browser, url) {
  const run = async (vp, ang, cases) => {
    const ctx = await browser.newContext({ viewport: vp, timezoneId: 'Europe/Lisbon', locale: 'en-GB' });
    await ctx.route('https://archive-api.open-meteo.com/**', r => r.abort());
    await ctx.addInitScript(ang => { delete window.DeviceOrientationEvent.requestPermission; Object.defineProperty(screen, 'orientation', { value: { angle: ang }, configurable: true }); }, ang);
    const page = await ctx.newPage(); await page.goto(url); await page.waitForSelector('#d #dialbody path');
    for (const [top, want] of cases) {
      await page.click('#scrbtn');
      const t = (await page.textContent('#scrn')).match(/([\d.]+)° ([EW])/), decl = (+t[1]) * (t[2] === 'E' ? -1 : 1);
      const dev = ((top - ang) % 360 + 360) % 360;   // device-top true heading that puts the screen top at `top`
      await page.evaluate(a => { const e = new Event('deviceorientationabsolute'); for (const [k, v] of Object.entries({ alpha: a, beta: 0, gamma: 0, absolute: true })) Object.defineProperty(e, k, { value: v }); window.dispatchEvent(e); }, (720 - (dev - decl)) % 360);
      const got = await page.evaluate(() => {
        const line = document.getElementById('scrarcline').getAttribute('d').match(/[-\d.]+/g).map(Number), head = document.getElementById('scrarchead').getAttribute('d').match(/[-\d.]+/g).map(Number);
        const c = 28, ang = (x, y) => Math.atan2(y - c, x - c) * 180 / Math.PI;   // SVG angle, grows clockwise on screen
        const end = ang(line[line.length - 2], line[line.length - 1]), tip = ang(head[0], head[1]);
        const d = (a, b) => ((b - a) % 360 + 540) % 360 - 180;
        const sweepFlag = line[line.length - 3];   // SVG arc sweep-flag: 1 = drawn clockwise on screen
        return { dir: document.getElementById('scrarc').dataset.dir, travel: sweepFlag === 1 ? 1 : -1, head: Math.sign(d(end, tip)), wide: document.getElementById('scrphone').dataset.wide === '1' };
      });
      const cw = want === 'cw' ? 1 : -1;
      check(`arrow: ${vp.width > vp.height ? 'landscape' : 'portrait'}, screen top at ${top}° → ${want === 'cw' ? 'clockwise' : 'anticlockwise'} on screen, head leading`, got.dir === want && got.travel === cw && got.head === cw && got.wide === (vp.width > vp.height), JSON.stringify(got));
      await page.click('#scrx');
    }
    await ctx.close();
  };
  await run({ width: 390, height: 844 }, 0, [[250, 'cw'], [290, 'ccw']]);
  await run({ width: 844, height: 390 }, 90, [[340, 'cw'], [20, 'ccw']]);
}

// screen dial defaults to the current location
async function screenLocation(browser, url) {
  let ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Lisbon', locale: 'en-GB', permissions: ['geolocation'], geolocation: { latitude: 41.15, longitude: -8.61 } });
  await ctx.route('https://archive-api.open-meteo.com/**', r => r.abort());
  let page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(url); await page.waitForSelector('#d #dialbody path');
  await page.click('#scrbtn');
  await page.waitForFunction(() => /Using your location: Near Porto/.test(document.getElementById('scrloc').textContent), null, { timeout: 8000 }).catch(() => {});
  check('screen dial: location granted → uses "Near Porto"', /Using your location: Near Porto/.test(await page.textContent('#scrloc')) && /Porto/.test(await page.textContent('#title')));
  await ctx.close();

  ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Lisbon', locale: 'en-GB', geolocation: { latitude: 41.15, longitude: -8.61 } });
  await ctx.route('https://archive-api.open-meteo.com/**', r => r.abort());
  page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
  await page.goto(url); await page.waitForSelector('#d #dialbody path');
  await page.click('#scrbtn');
  await page.waitForSelector('#scrlocretry', { timeout: 10000 }).catch(() => {});
  check('screen dial: location denied → keeps Lisboa, says so, offers Try again', /Location unavailable — showing Lisboa/.test(await page.textContent('#scrloc')) && await page.isVisible('#scrlocretry') && /Lisboa/.test(await page.textContent('#title')));
  await ctx.grantPermissions(['geolocation']);
  await page.click('#scrlocretry');
  await page.waitForFunction(() => /Near Porto/.test(document.getElementById('scrloc').textContent), null, { timeout: 8000 }).catch(() => {});
  check('screen dial: Try again after allowing → "Near Porto"', /Using your location: Near Porto/.test(await page.textContent('#scrloc')));
  check('screen dial location: no page errors, no clock time', errors.length === 0 && !/\b\d{1,2}:\d{2}\b/.test(await page.innerText('#scr')), errors.join(' | '));
  await ctx.close();
}

// screen dial "Today" mode: hour rays for today only
async function todayMode(browser, url) {
  const errors = [];
  const open = async (iso) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Lisbon', locale: 'en-GB' });
    await ctx.route('https://archive-api.open-meteo.com/**', r => r.abort());
    const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
    await page.clock.setFixedTime(new Date(iso)); await page.goto(url); await page.waitForSelector('#d #dialbody path');
    await page.click('#scrbtn'); await page.waitForSelector('#scrdial path');
    return { ctx, page };
  };
  const info = page => page.evaluate(() => {
    const d = document.getElementById('scrdial'), p = { lat: 38.7223, lng: -9.1393 }, tz = 'Europe/Lisbon';
    const o = {}; new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).forEach(x => o[x.type] = x.value);
    let whole = 0; for (let h = 0; h < 24; h++) if (SunDial.sunPos(SunDial.clockToDate(+o.year, +o.month - 1, +o.day, h, tz), p.lat, p.lng).alt > 0) whole++;
    const rays = [...d.querySelectorAll('line.todayray')].map(l => { const h = +l.dataset.h, x = +l.getAttribute('x2'), y = +l.getAttribute('y2'), b = (Math.atan2(x, -y) * 180 / Math.PI + 360) % 360;
      const want = SunDial.sunPos(SunDial.clockToDate(+o.year, +o.month - 1, +o.day, h, tz), p.lat, p.lng).shadow; return { h, err: Math.abs(((b - want) % 360 + 540) % 360 - 180) }; });
    const tilted = [...d.querySelectorAll('text')].filter(t => { const q = t.getCTM(); return Math.abs(q.b) > 1e-6 * Math.abs(q.a) || q.a <= 0; }).length;
    return { whole, rays, tilted, bands: d.querySelectorAll('circle').length, monthLabs: [...d.querySelectorAll('text')].filter(t => /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/.test(t.textContent)).length,
      labels: [...d.querySelectorAll('.todaylab')].map(t => +t.textContent), rise: !!document.getElementById('todayrise'), set: !!document.getElementById('todayset'), noon: !!document.getElementById('todaynoon') };
  });
  let { ctx, page } = await open('2026-12-05T15:34:00Z');
  let yr = await page.evaluate(() => document.getElementById('scrdial').querySelectorAll('circle').length);
  check('today: Year is the default (full dial with month bands)', await page.evaluate(() => document.getElementById('scrmyear').classList.contains('on')) && yr > 12);
  await page.click('#scrmtoday');
  let t = await info(page);
  check('today: no month bands or month labels', t.bands <= 3 && t.monthLabs === 0, `${t.bands} circles`);
  check('today: one ray per whole daylight hour', t.rays.length === t.whole && t.whole > 0, `${t.rays.length} rays, ${t.whole} hours`);
  check('today: each ray within 0.5° of the computed shadow at that clock hour', t.rays.every(r => r.err < 0.5), `max ${Math.max(...t.rays.map(r => r.err)).toFixed(3)}°`);
  check('today: sunrise, sunset and solar-noon rays', t.rise && t.set && t.noon);
  check('today: labels upright', t.tilted === 0);
  check('today: no clock time shown', !/\b\d{1,2}:\d{2}\b/.test(await page.innerText('#scr')));
  check('today: December in Lisboa, hours 8–17 (standard time)', Math.min(...t.labels) === 8 && Math.max(...t.labels) === 17, t.labels.join(','));
  await page.reload(); await page.waitForSelector('#d #dialbody path'); await page.click('#scrbtn'); await page.waitForSelector('#scrdial line');
  check('today: setting kept after reload', await page.evaluate(() => document.getElementById('scrmtoday').classList.contains('on')) && (await info(page)).monthLabs === 0);
  await ctx.close();
  ({ ctx, page } = await open('2026-06-21T15:34:00Z'));
  await page.click('#scrmtoday');
  t = await info(page);
  check('today: June in Lisboa uses summer time (hours up to 21, rays match legal time)', Math.max(...t.labels) === 21 && Math.min(...t.labels) === 7 && t.rays.every(r => r.err < 0.5), t.labels.join(','));
  await page.click('#scrmyear');
  check('today: back to Year restores the full dial', (await page.evaluate(() => document.getElementById('scrdial').querySelectorAll('circle').length)) > 12);
  check('today: no page errors', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// a page left open over New Year: both dials move to the new year (in the place's own time zone) without a reload
async function yearChange(browser, url) {
  const errors = [];
  const LISBOA = { name: 'Lisboa', cc: 'PT', lat: 38.7223, lng: -9.1393, tz: 'Europe/Lisbon' };
  const open = async (iso, place, order) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Lisbon', locale: 'en-GB' });
    await ctx.route('https://archive-api.open-meteo.com/**', r => r.abort());
    await ctx.addInitScript(([p, o]) => { localStorage.setItem('sundial-place', JSON.stringify(p)); if (o) localStorage.setItem('sundial-order-v2', JSON.stringify(o)); }, [place, order]);
    const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
    await page.clock.install({ time: new Date(iso) }); await page.goto(url); await page.waitForSelector('#d #dialbody path');
    return { ctx, page };
  };
  // which year's dial is drawn: the hour curves on the page against SunDial.svg for each year, in the order shown
  const drawnYear = (page, place, sel, screen) => page.evaluate(([p, sel, screen]) => {
    const curves = root => [...root.querySelectorAll('path')].map(e => e.getAttribute('d')).join('|');
    const land = innerWidth > innerHeight, extra = screen ? { side: land ? 335 : 288, rot: land ? 0 : 90, screen: true } : {};
    const got = curves(document.querySelector(sel)), order = { inner: +document.getElementById('inner').value, dir: document.getElementById('dir').value === 'dec' ? -1 : 1 };
    return [2026, 2027, 2028].filter(year => { const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.innerHTML = SunDial.svg({ ...p, year, place: p.name, stick: SunDial.stickFor(p.lat), ...order, ...extra }).body; return curves(g) === got; }).join();
  }, [place, sel, screen]);

  let { ctx, page } = await open('2026-12-31T23:58:00Z', LISBOA);
  check('new year: 2026 dial before midnight', await drawnYear(page, LISBOA, '#dialbody') === '2026', await drawnYear(page, LISBOA, '#dialbody'));
  await page.clock.runFor(180e3);
  check('new year: open page draws the 2027 dial after midnight', await drawnYear(page, LISBOA, '#dialbody') === '2027', await drawnYear(page, LISBOA, '#dialbody'));
  check('new year: January band highlighted', await page.getAttribute('#monthband', 'data-m') === '0');
  await ctx.close();

  ({ ctx, page } = await open('2026-12-31T23:58:00Z', LISBOA));
  await page.click('#scrbtn'); await page.waitForSelector('#scrdial path');
  check('new year: 2026 screen dial before midnight', await drawnYear(page, LISBOA, '#scrdial', true) === '2026', await drawnYear(page, LISBOA, '#scrdial', true));
  await page.clock.runFor(180e3);
  check('new year: open screen dial draws 2027 after midnight', await drawnYear(page, LISBOA, '#scrdial', true) === '2027', await drawnYear(page, LISBOA, '#scrdial', true));
  await ctx.close();

  // Auckland is 13 h ahead: its new year starts at 11:00 UTC, while the device is still in 2026
  const AKL = { name: 'Auckland', cc: 'NZ', lat: -36.8485, lng: 174.7633, tz: 'Pacific/Auckland' };
  ({ ctx, page } = await open('2026-12-31T10:58:00Z', AKL));
  const before = await drawnYear(page, AKL, '#dialbody');
  await page.clock.runFor(180e3);
  const after = await drawnYear(page, AKL, '#dialbody');
  check('new year: the year follows the place, not the device', before === '2026' && after === '2027', `${before} → ${after}`);
  await ctx.close();

  // into a leap year with February at the rim: the month-order text follows too
  ({ ctx, page } = await open('2027-12-31T23:58:00Z', LISBOA, { inner: 2, dir: 1 }));
  const t0 = await page.textContent('#ordtxt');
  await page.clock.runFor(180e3);
  const t1 = await page.textContent('#ordtxt');
  check('new year: leap year reaches the month-order text', /28 Feb at the rim/.test(t0) && /29 Feb at the rim/.test(t1) && await drawnYear(page, LISBOA, '#dialbody') === '2028', `${t0} / ${t1}`);
  await ctx.close();
  check('new year: no page errors', errors.length === 0, errors.join(' | '));
}

// screen light: a black layer dims the drawn dial; the box stays readable and the green state visible
async function screenLight(browser, url) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Lisbon', locale: 'en-GB' });
  await ctx.route('https://archive-api.open-meteo.com/**', r => r.abort());
  await ctx.addInitScript(() => { delete window.DeviceOrientationEvent.requestPermission; });
  const page = await ctx.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(url); await page.waitForSelector('#d #dialbody path'); await page.click('#scrbtn');
  const op = () => page.evaluate(() => +getComputedStyle(document.getElementById('scrdim')).opacity);
  check('light: 100% by default (no dimming)', await op() === 0);
  await page.click('#scrlight button[data-l="40"]');
  check('light: 40% → overlay opacity 0.6', Math.abs(await op() - 0.6) < 0.01);
  await page.click('#scrlight button[data-l="10"]');
  check('light: 10% → overlay opacity 0.9', Math.abs(await op() - 0.9) < 0.01);
  await page.reload(); await page.waitForSelector('#d #dialbody path'); await page.click('#scrbtn');
  check('light: level kept after reload', Math.abs(await op() - 0.9) < 0.01 && await page.evaluate(() => document.querySelector('#scrlight button.on').dataset.l === '10'));
  const contrast = () => page.evaluate(() => {
    const lum = c => { const v = c.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number).map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
    const b = document.getElementById('scrn'), cs = getComputedStyle(b), t = getComputedStyle(document.getElementById('scrnt'));
    const [x, y] = [lum(t.color), lum(cs.backgroundColor)].sort((p, q) => q - p); return { ratio: (x + 0.05) / (y + 0.05), bg: cs.backgroundColor, above: +cs.zIndex > 1 };
  });
  let c = await contrast();
  check('light: at 10% the box is dark, above the dim layer, text contrast ≥ 4.5:1', c.ratio >= 4.5 && c.above && c.bg !== 'rgb(255, 255, 255)', `${c.ratio.toFixed(1)}:1 on ${c.bg}`);
  const t = (await page.textContent('#scrn')).match(/([\d.]+)° ([EW])/), decl = (+t[1]) * (t[2] === 'E' ? -1 : 1);
  await page.evaluate(a => { const e = new Event('deviceorientationabsolute'); for (const [k, v] of Object.entries({ alpha: a, beta: 0, gamma: 0, absolute: true })) Object.defineProperty(e, k, { value: v }); window.dispatchEvent(e); }, (720 - (270 - decl)) % 360);
  c = await contrast();
  check('light: at 10% the aligned green state is still shown', await page.evaluate(() => document.getElementById('scrn').classList.contains('green')) && /rgb\(23, 106, 44\)/.test(c.bg) && c.ratio >= 4.5, `${c.bg}, ${c.ratio.toFixed(1)}:1`);
  check('light: hint to lower the phone brightness', /lower the phone's brightness/.test(await page.textContent('#scrbar')));
  check('light: no page errors, no clock time', errors.length === 0 && !/\b\d{1,2}:\d{2}\b/.test(await page.innerText('#scr')), errors.join(' | '));
  await ctx.close();
}

// screen-dial controls bar (Light, Show, computed shadow): always visible, never overlapping the box, Exit or stick
async function controlsBar(browser, url) {
  const sizes = [[375, 667, 'iPhone SE'], [390, 844, 'iPhone 13'], [430, 932, 'iPhone Pro Max'], [412, 915, 'Pixel 7'], [1440, 900, 'desktop']];
  const vps = []; for (const [w, h, n] of sizes) { vps.push([w, h, n + ' portrait']); if (w < h) vps.push([h, w, n + ' landscape']); else vps.push([900, 1440 > 1300 ? 1300 : 1440, n + ' portrait']); }
  for (const [w, h, n] of vps) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, timezoneId: 'Europe/Lisbon', locale: 'en-GB' });
    await ctx.route('https://archive-api.open-meteo.com/**', r => r.abort());
    await ctx.addInitScript(() => { delete window.DeviceOrientationEvent.requestPermission; });
    const page = await ctx.newPage(); await page.clock.setFixedTime(new Date('2026-12-05T13:00:00Z')); /* sun up: every button shows */ await page.goto(url); await page.waitForSelector('#d #dialbody path'); await page.click('#scrbtn');
    const t = (await page.textContent('#scrn')).match(/([\d.]+)° ([EW])/), decl = (+t[1]) * (t[2] === 'E' ? -1 : 1);
    await page.evaluate(([a]) => { const e = new Event('deviceorientationabsolute'); for (const [k, v] of Object.entries({ alpha: a, beta: 0, gamma: 0, absolute: true })) Object.defineProperty(e, k, { value: v }); window.dispatchEvent(e); }, [(720 - ((w > h ? 0 : 270) - decl)) % 360]);
    await page.waitForTimeout(100);
    const boxes = () => page.evaluate(() => {
      const r = id => { const e = document.getElementById(id); if (!e || e.hidden || getComputedStyle(e).display === 'none') return null; const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
      const st = document.getElementById('scrstick').getBoundingClientRect(), sx = (st.left + st.right) / 2, sy = (st.top + st.bottom) / 2;
      const targets = [...document.querySelectorAll('#scrbar button')].filter(b => b.getClientRects().length).map(b => { const q = b.getBoundingClientRect(); return Math.min(q.width, q.height); });
      return { bar: r('scrbar'), box: r('scrn'), exit: r('scrx'), chip: r('scrnopen'), stick: { l: sx - 24, t: sy - 24, r: sx + 24, b: sy + 24 }, W: innerWidth, H: innerHeight, minTarget: Math.min(...targets) };
    });
    const hit = (a, b) => a && b && a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
    let g = await boxes();
    const inside = g.bar.l >= 0 && g.bar.t >= 0 && g.bar.r <= g.W + 0.5 && g.bar.b <= g.H + 0.5;
    check(`bar ${n}: on screen, ≥ 44 px targets, clear of box, Exit and stick (box open)`, inside && g.minTarget >= 44 && !hit(g.bar, g.box) && !hit(g.bar, g.exit) && !hit(g.bar, g.stick) && !hit(g.box, g.exit), JSON.stringify({ bar: g.bar, box: g.box }));
    if (await page.isVisible('#scrnx')) await page.click('#scrnx'); else await page.evaluate(() => { document.getElementById('scrn').hidden = true; document.getElementById('scrnopen').hidden = false; });
    g = await boxes();
    const usable = await page.isVisible('#scrlight button[data-l="40"]') && await page.isVisible('#scrmtoday') && await page.isVisible('#scrsh');
    await page.click('#scrlight button[data-l="40"]'); await page.click('#scrmtoday'); await page.click('#scrmyear');
    check(`bar ${n}: with the box closed, Light, Show and shadow stay visible and clickable, clear of the chip`, usable && !hit(g.bar, g.chip) && !hit(g.bar, g.exit) && !hit(g.bar, g.stick));
    await ctx.close();
  }
}

// align by the sun: Hold at rotation 0 + bold computed shadow; Done records the compass error (sunOff)
// Convention: sunOff = target − raw compass-derived screen-top heading at Done; it is added to every later heading.
// A compass reading 14° too high (raw top 284° when the phone is truly at 270°) gives sunOff = −14°.
async function sunAlign(browser, url) {
  const errors = [];
  const mk = async (iso) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Lisbon', locale: 'en-GB' });
    await ctx.route('https://archive-api.open-meteo.com/**', r => r.abort());
    await ctx.addInitScript(() => { delete window.DeviceOrientationEvent.requestPermission; });
    const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
    await page.clock.setFixedTime(new Date(iso)); await page.goto(url); await page.waitForSelector('#d #dialbody path'); await page.click('#scrbtn');
    return { ctx, page };
  };
  let { ctx, page } = await mk('2026-12-05T22:00:00Z');
  check('sun align: button hidden at night', !(await page.isVisible('#scrsunbtn')));
  await ctx.close();
  ({ ctx, page } = await mk('2026-12-05T13:00:00Z'));
  const t = (await page.textContent('#scrn')).match(/([\d.]+)° ([EW])/), decl = (+t[1]) * (t[2] === 'E' ? -1 : 1);
  const atRaw = (top) => page.evaluate(a => { const e = new Event('deviceorientationabsolute'); for (const [k, v] of Object.entries({ alpha: a, beta: 0, gamma: 0, absolute: true })) Object.defineProperty(e, k, { value: v }); window.dispatchEvent(e); }, (720 - (top - decl)) % 360);
  const st = () => page.evaluate(() => { const a = document.getElementById('scraid'), r = document.getElementById('scrrot');
    return { diff: +a.dataset.diff, sunoff: a.dataset.sunoff, green: document.getElementById('scrn').classList.contains('green'), rot: +((r.getAttribute('transform') || 'rotate(0)').match(/rotate\(([-\d.]+)\)/) || [0, 0])[1],
      hold: document.getElementById('scrmhold').classList.contains('on'), line: !!document.getElementById('scrsunline'), panel: !document.getElementById('scrsunp').hidden, ok: document.getElementById('scrsunok').hidden ? '' : document.getElementById('scrsunok').textContent }; });
  const settle = () => page.waitForTimeout(700);
  // the phone is truly aligned, but the compass reads 14° high
  for (let i = 0; i < 20; i++) await atRaw(284);
  await settle();
  let g = await st();
  check('sun align: before, the compass says 14° off (follow turns the dial by −14°)', Math.abs(g.diff + 14) < 0.2 && Math.abs(g.rot + 14) < 0.6, JSON.stringify(g));
  check('sun align: button shown with the sun up, in the controls row', await page.isVisible('#scrsunbtn') && await page.evaluate(() => document.getElementById('scrbar').contains(document.getElementById('scrsunbtn'))));
  // Cancel restores
  await page.click('#scrsunbtn'); await settle(); g = await st();
  check('sun align: mode forces Hold at rotation 0 and shows the bold computed shadow', g.hold && Math.abs(g.rot) < 0.05 && g.line && g.panel && /lies exactly on the bold line/.test(await page.textContent('#scrsunp')));
  await page.click('#scrsuncancel'); await settle(); g = await st();
  check('sun align: Cancel restores Follow and the previous rotation', !g.hold && Math.abs(g.rot + 14) < 0.6 && !g.line && !g.panel && g.sunoff === '');
  // Done records the offset
  await page.click('#scrsunbtn'); await settle();
  await page.click('#scrsundone'); await atRaw(284); await settle(); g = await st();
  check('sun align: Done records sunOff ≈ −14° and the aid now reads aligned (green)', Math.abs(+g.sunoff + 14) < 0.2 && Math.abs(g.diff) < 0.2 && g.green && /Aligned by the sun ✓ — compass was off by 14°/.test(g.ok), JSON.stringify(g));
  check('sun align: dial left in Hold at rotation 0', g.hold && Math.abs(g.rot) < 0.05);
  check('sun align: details line shows the sun offset', /sun offset -14\.0°/.test(await page.textContent('#scrdiag')));
  // Follow applies the offset: nudge the phone 10° anticlockwise (raw top 274°) → corrected diff +10 → dial turns +10
  await page.click('#scrmfollow');
  for (let i = 0; i < 25; i++) await atRaw(274);
  await settle(); g = await st();
  check('sun align: Follow after Done applies the offset', Math.abs(g.diff - 10) < 0.3 && Math.abs(g.rot - 10) < 0.6, JSON.stringify(g));
  check('sun align: no page errors, no clock time', errors.length === 0 && !/\b\d{1,2}:\d{2}\b/.test(await page.innerText('#scr')), errors.join(' | '));
  await page.click('#scrx'); await page.click('#scrbtn'); g = await st();
  check('sun align: offset reset when the screen dial is reopened', g.sunoff === '' && g.ok === '');
  await ctx.close();
}

// a step that throws (a timeout, say) counts as one failure and the remaining sections still run
let openBrowser;
async function section(name, fn) {
  try { await fn(); } catch (e) {
    check(`${name}: ran to the end`, false, e.stack || String(e));
    serverDown = false;
    for (const ctx of openBrowser.contexts()) {
      for (const page of ctx.pages()) console.log('      page then: ' + await page.evaluate(() => ['title', 'geomsg', 'scrloc'].map(id => `${id} "${document.getElementById(id).textContent.slice(0, 90)}"`).join(', ')).catch(String));
      await ctx.close();
    }
  }
}

(async () => {
  await new Promise(r => server.listen(0, r));
  const url = `http://localhost:${server.address().port}/`;
  const browser = openBrowser = await playwright[BROWSER].launch();
  const { defaultBrowserType: _a, ...iphone } = devices['iPhone 13'];
  const { defaultBrowserType: _b, ...pixel } = devices['Pixel 7'];
  await section('run', () => run(browser, 'iPhone size', iphone, url));
  await section('run', () => run(browser, 'Android size', pixel, url));
  await section('run', () => run(browser, 'desktop', { viewport: { width: 1440, height: 900 } }, url));
  await section('liveExtras', () => liveExtras(browser, url));
  await section('screenDial', () => screenDial(browser, url, 'iPhone size', iphone));
  await section('screenDial', () => screenDial(browser, url, 'Android size', pixel));
  await section('screenDial', () => screenDial(browser, url, 'desktop', { viewport: { width: 1440, height: 900 } }));
  await section('screenDial', () => screenDial(browser, url, 'Sydney, iPhone size', iphone, { name: 'Sydney', cc: 'AU', lat: -33.8688, lng: 151.2093, tz: 'Australia/Sydney' }));
  const { defaultBrowserType: _c, ...iphoneL } = devices['iPhone 13 landscape'];
  await section('screenDial', () => screenDial(browser, url, 'iPhone landscape', iphoneL));
  await section('screenDial', () => screenDial(browser, url, 'Sydney, iPhone landscape', iphoneL, { name: 'Sydney', cc: 'AU', lat: -33.8688, lng: 151.2093, tz: 'Australia/Sydney' }));
  await section('compassAid', () => compassAid(browser, url));
  await section('followCompass', () => followCompass(browser, url));
  await section('arrowDirection', () => arrowDirection(browser, url));
  await section('screenLocation', () => screenLocation(browser, url));
  await section('todayMode', () => todayMode(browser, url));
  await section('yearChange', () => yearChange(browser, url));
  await section('screenLight', () => screenLight(browser, url));
  await section('controlsBar', () => controlsBar(browser, url));
  await section('sunAlign', () => sunAlign(browser, url));
  {
    const ctxD = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Lisbon', locale: 'en-GB' });
    await ctxD.route('https://archive-api.open-meteo.com/**', r => r.abort());
    await ctxD.addInitScript(() => localStorage.setItem('sundial-place', JSON.stringify({ name: 'Seattle', cc: 'US', lat: 47.6062, lng: -122.3321, tz: 'America/Los_Angeles' })));
    const pg = await ctxD.newPage(); await pg.goto(url); await pg.waitForSelector('#d #dialbody path'); await pg.click('#scrbtn');
    const t = await pg.textContent('#scrn');
    check('compass: declination wording for Seattle (east declination)', /true N is 1[45]\.\d° W of magnetic N/.test(t), t.match(/true N is[^N]*N/)?.[0]);
    await ctxD.close();
  }
  await browser.close(); server.close();
  const failed = results.filter(x => !x).length;
  console.log(failed ? `web (${BROWSER}): ${failed} FAILED` : `web (${BROWSER}): all ${results.length} checks PASS`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); server.close(); process.exit(1); });
