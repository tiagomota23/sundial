# Sundial · 20 cm

A web page that draws a **horizontal sundial with a vertical stick at the centre** (an azimuthal sundial) for any place on Earth. You print it on A4, glue it to a board and put a rod in the middle.

It is built two ways from the same source:

— **Web app:** https://tiagomota23.github.io/sundial/. Installable on iPhone/iPad (Safari → Share → Add to Home Screen), Android (Chrome → Install app) and Mac/Windows/Linux (Chrome or Edge → install icon in the address bar). It works offline once opened. GitHub Actions deploys it on every push to `main`.
— **Claude artifact:** `dist/index.html`, a single self-contained file. It is published as https://claude.ai/artifact/GNY1Ac3rn57vBxq17dbfFP.

## What it draws

— Disc and units: a 20 cm disc, drawn in millimetres (radius 100). Hour lines are **shadow directions**, so they don't depend on the stick's height.
— Months: in calendar order in 12 rings between the stick (r = 20) and the rim (r = 95). By default this month is the outer ring by the rim and the months increase outward, so the inner ring is next month (in December: 1 Jan by the stick → 31 Dec at the rim); the default moves on with the calendar. The page's ⚙︎ Month order window picks any month for the inner ring and increasing or decreasing outward (ring k holds month inner ± k), or resets to the default; the choice is remembered on the device and the PDF uses it. Inside each ring time runs outward in the direction of the sequence, so the radius changes continuously along the sequence and each hour line is one unbroken curve, exact every day. Where the sequence passes the year end (Dec ↔ Jan) the two days are a year apart on the calendar but one day apart in the sky, so the curve stays continuous.
— Hours: curves are in standard time. Labels show legal clock time for each month, and summer-time months are marked `*`. Whole hours are solid, half hours dashed.
— Colours: orange = sunrise shadow, purple = sunset shadow, red line + dots = solar noon. The "sunrise", "sunset" and "solar noon" labels go to the free spot beside their line nearest a preferred day; hour labels are kept inside the disc and dropped where the sunrise or sunset line runs through them. The red arrow points to true south. The blue dashed line is compass south (WMM-2025, via `geomagnetism`).
— Stick height: `ceil(100·tan(90−|lat|+23.44))/10 cm + 1 cm` (38 cm in Lisbon), so the shadow always passes the rim. Where the sun can reach ≥ 85°, the page says so instead.
— Band colours: average monthly temperature in 6 fixed bins (<11, 11–14, 14–17, 17–20, 20–23, ≥23 °C). Lisboa uses IPMA 1991–2020 normals. Castelo de Bode (39.545, −8.320) uses approximate Tomar averages. For any other place, the web app uses ERA5 reanalysis 1991–2020 monthly means from Open-Meteo (free, no key), and the Claude artifact asks Claude for an estimate through the `sample` capability, labelled "Claude estimate — approximate". Both are cached per place.
— Page: city search (exact matches, then prefix, then substring, ranked by population; `name, country` filters); a "Use my location" pop-up with the paste-coordinates box shown at once and a 5 s fallback; a live, semi-transparent shadow with the current month's band shaded darker; a reading circle on the shadow, with a Reading circle on/off switch remembered on the device; after sunset, a plain gray line pointing away from the sun instead of the shadow, with a gray reading circle on it in this month's band (still shaded darker); a light/dark/auto theme for the page only (the dial never changes); Download PDF at the bottom of the page (a normal browser download in the web app, the `downloads` capability inside Claude).
— Screen dial: the Dial / 📱 Screen option turns the phone itself into the dial. Lay it flat in the sun with a long edge against a vertical stick at the marked point (half-circle notch): in portrait the left edge, with the right edge pointing true north; in landscape the bottom edge, with the top edge pointing true north (true south in the southern hemisphere). Only that half of the dial is drawn, filling the screen (radius = min(short side, long side / 2)), re-laid out when the screen turns, using your current location when the browser gives it ("Using your location: Near X"; otherwise "Location unavailable — showing <place>" with Try again), with the current month order, and the labels stay upright. The screen stays awake (Wake Lock) and goes full screen where the browser allows; ✕ Exit, Esc or Back leaves it. "Show computed shadow" overlays the computed shadow to check the alignment, by day and at night (then as a gray line pointing away from the sun). A control row at the bottom (always visible, also with the box closed) holds "Light: 100% | 70% | 40% | 10%" (remembered), which dims the drawn dial with a black layer so the stick's shadow shows better (a page can't change the backlight, so also lower the phone's brightness); below 50% the box switches to a dark style. "Show: Year | Today" (remembered) picks the full dial or Today: no month bands, just one straight ray per hour of today's legal clock time at this place (summer time applied, half hours dashed, labelled near the rim), plus today's sunrise (orange), sunset (purple) and solar-noon (red) rays; it is recomputed each day and when the place changes. Recommended alignment: "☀︎ Align by the sun" (shown while the sun is ≥ 5° up) holds the dial in its fixed layout and draws the computed shadow as a bold line; turn the phone until the stick's real shadow lies exactly on it and tap Done. The phone is then truly aligned, and the compass error found is applied to the compass aid and Follow for the rest of that screen-dial session ("Aligned by the sun ✓ — compass was off by X°"). The compass alone is a rough guide. One box near the middle holds the north instruction, the compass declination and, where the phone has a compass, a live aid showing how far to turn the phone: an arc arrow around a phone outline, running clockwise or anticlockwise on screen in the direction to turn and growing as you near alignment while keeping a clear gap (≥ 60°, nothing drawn in it); the closed circle appears only within ±2°, plus the degrees left ( "aligned" within ±2°, when the arc closes into a full circle, when the whole box turns green until the phone is more than 3° off). It shows the compass accuracy when the phone reports it, says "Compass needs calibrating" (and greys the aid) when the accuracy is invalid or worse than ±15°, when Android asks for calibration, or when readings jump around; With a compass the drawn dial also turns with it: the "Dial: Follow | Hold" option box in the panel picks Follow (default: the dial turns about the stick so its N stays on true north, labels upright, smoothed, changes under 0.5° ignored) or Hold (it keeps its current rotation, e.g. once the phone is placed, so compass noise or a metal stick can't move it). It also holds while the compass needs calibrating or the phone is tilted. The arc arrow and the green box still guide you to the ideal placement, where the screen shows exactly the north (south) half. Once the phone has been aligned, ✕ closes the box (a small "🧭 Show box" chip brings it back, green while still aligned). "ⓘ details" shows the raw magnetic heading, accuracy, declination, true heading, screen angle, target and deviation, corrected by the WMM declination and by the screen's rotation (the sensors refer to the phone's natural top); it shows only while the phone lies flat. iPhone/iPad need a tap on "Use phone compass" first; without readings within 3 s the aid stays hidden.
— The page never shows the clock time. You read the time from the dial.

## Layout

```
src/page.html            HTML + CSS with placeholders /*LIBS*/ /*CITIES*/ /*DIAL*/ /*PDF*/ /*APP*/
src/dial.js              SunDial: sun position, dial geometry, SVG generator (also a Node module)
src/pdf.js               PDFX: in-page A4 PDF export (jsPDF + svg2pdf from cdn.jsdelivr.net)
src/app.js               page logic
scripts/libs-entry.js    tz-lookup + geomagnetism → build/libs.js (esbuild)
scripts/build-cities.js  all-the-cities + tz-lookup → build/cities.js (≥ 5,000 people, by population)
scripts/assemble.py      inlines everything → dist/index.html; with --web → dist-web/ (the web app)
web/                     web-app extras: manifest, icons, offline service worker, head/tail snippets
.github/workflows/       on every push to main: builds, tests in Chromium and WebKit, then deploys dist-web/ to GitHub Pages
scripts/build-print.js   A4 print sheets (SVG + PDF via rsvg-convert) → print/
test/numeric.test.js     sun positions vs astronomy-engine
test/smoke.test.js       Playwright smoke test of dist/index.html (in a stand-in Claude runtime)
test/web.test.js         Playwright test of the web app at iPhone, Android and desktop sizes
```

City rows are `name|CC|lat|lng|pop_k|tzIndex`, `;`-separated. `TZS` lists time zones in order of first appearance.

## Build

```bash
npm install
```

```bash
npm run build
```

This writes `dist/index.html` (about 1.75 MB). Inside Claude, the only network fetches it makes at runtime are the two PDF libraries from `cdn.jsdelivr.net`, and only when you press Download PDF.

```bash
npm run build:web
```

This writes the web app to `dist-web/` (about 2.3 MB: the page, manifest, icons, offline worker and local copies of jsPDF 4.2.1 and svg2pdf.js 2.9.0). Its only network call is to `archive-api.open-meteo.com`, once per new place, for temperatures.

```bash
npm test
```

This runs both builds and all three tests. The Playwright tests need Chromium (`npx playwright install chromium`). `npm run test:webkit` repeats them in WebKit, Safari's engine (`npx playwright install webkit`). GitHub runs them in both before each deployment, and a failure stops it. The web test serves `dist-web/` locally and checks, at iPhone, Android and desktop sizes: no sideways scrolling, location, temperatures (with a stand-in Open-Meteo answer), PDF download, offline reload and no page errors. The numeric test compares `SunDial.sunPos` with astronomy-engine at 7 places × 6 dates every 30 min, sun ≥ 5°. It passes when the angular error of the sun's position is ≤ 0.3° (currently 0.22° at worst).

## Print

```bash
npm run print -- --year 2027 --inner Jan --dir inc
```

This needs `rsvg-convert` (`apt-get install librsvg2-bin` / `brew install librsvg`). It writes `print/sundial-lisboa-<year>.pdf` and `print/sundial-castelo-de-bode-<year>.pdf`, plus their SVGs. Without `--year` it uses the current year. `--inner` (Jan…Dec or 1–12) and `--dir inc|dec` set the month order (default: this month at the rim, increasing, i.e. `--inner` = next month); `--no-pdf` writes only the SVGs. The dial depends on the year (summer-time dates, leap years). Print sheets (PDF and SVG) are made on demand only: they are not kept in the repository (`print/` is git-ignored), so run the command when you need a sheet.

When printing:

— Print at **100 % / "Actual size"**, never "Fit to page".
— Measure the **50 mm bar** on the sheet.
— Measure the disc: it must be **200 mm across and 200 mm top to bottom**. If the two differ, your printer is stretching one axis.

## Known limits

— Geolocation is usually blocked inside the Claude app; pasting coordinates (e.g. `39.545, -8.32`) is the real path there. In the web app the browser asks for permission and it works.
— Temperatures outside Lisboa and Castelo de Bode: in the web app, ERA5 reanalysis averages for the surrounding grid cell (about 10–30 km), which can differ from a local station by a degree or two in mountains or on coasts; inside Claude, Claude estimates, not data.
— The browser tests run in Chromium and in Playwright's WebKit build, which is Safari's engine but not Safari itself. Safari on a real iPhone or Mac, and Firefox, are not tested automatically.
— iPhone/iPad have no install button: install with Safari → Share → Add to Home Screen.
— The reading in the middle of a band uses the 15th's position. The lines themselves are exact for every day.
— Around the clock changes, the numbers are 1 h off for the days of that month that fall on the other side of the change.
— The sun model is a compact formula, not a full ephemeris. Sun position errors are ≤ 0.22° against astronomy-engine. Shadow *direction* errors grow when the sun is nearly overhead (up to about 6° in the tropics at noon around the equinoxes). That only happens where the page already says the sun can pass (nearly) overhead.
— Magnetic declination comes from WMM-2025, which is valid until Nov 2029.
— The year is fixed when the page loads (the current year). The print script takes `--year`.
— With an inner month other than January, the dial still uses one calendar year: the months after the year end in the sequence are drawn with that same year's dates (summer-time dates and leap day included).
— Far north or south (midnight sun), hour labels can overlap the month column.
— Screen dial: shadows that fall on the half not shown are lost (e.g. early-morning and late-evening shadows in a Lisboa summer, and in the tropics the noon shadow in the months the page names). Accuracy depends on the stick standing exactly at the notch, the edge pointing exactly north and the screen lying level. A low or thick stick blurs the reading; the phone screen should be bright.
— Align by the sun assumes the stick stands vertical exactly on the notch; a tilted or offset stick gives a wrong reference.
— Compass aid: phone compasses can be off by several degrees, and metal (a metal stick too) or magnets disturb them; check at solar noon that the shadow lies on the red noon line. iPhone/iPad ask for permission with a tap, and the sensors may be blocked inside the Claude app, where the aid simply does not appear. Follow compass uses the same heading as the aid, so its accuracy is the compass's; in landscape on iPhone the screen-rotation correction is not yet verified on a device (the details line shows both orientation values).
