// A4 print sheets (SVG + PDF via rsvg-convert) for the two preset places.
// Usage: node scripts/build-print.js [--year 2027] [--inner Jan] [--dir inc|dec] [--no-pdf]
//   defaults: current year; this month in the outer ring (inner = next month), months increasing outward
// Output: print/sundial-<place>-<year>.svg / .pdf — print at 100 % ("Actual size").
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const SunDial = require('../src/dial.js');
const geomagnetism = require('geomagnetism');

const yi = process.argv.indexOf('--year');
const YEAR = yi > 0 ? +process.argv[yi + 1] : new Date().getFullYear();
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const innerArg = arg('--inner'), dirArg = arg('--dir') || 'inc';
let INNER = (new Date().getMonth() + 1) % 12;   // default: this month at the rim
if (innerArg != null) { INNER = /^\d+$/.test(innerArg) ? +innerArg - 1 : SunDial.MONTHS.findIndex(m => m.toLowerCase() === innerArg.slice(0, 3).toLowerCase()); }
if (!(INNER >= 0 && INNER < 12)) throw new Error(`--inner must be a month (Jan…Dec or 1–12), got ${innerArg}`);
if (!/^(inc|dec)$/.test(dirArg)) throw new Error(`--dir must be inc or dec, got ${dirArg}`);
const ORDER = { inner: INNER, dir: dirArg === 'dec' ? -1 : 1 }, OT = SunDial.orderText(YEAR, ORDER);
const PDF = !process.argv.includes('--no-pdf');
const PLACES = [
  { slug: 'lisboa', name: 'Lisboa', country: 'Portugal', lat: 38.7223, lng: -9.1393, tz: 'Europe/Lisbon',
    temps: [11.1, 12.1, 14.3, 15.8, 18.4, 21.3, 23.1, 23.8, 22.1, 18.7, 14.4, 11.8], tsrc: 'IPMA normals 1991–2020' },
  { slug: 'castelo-de-bode', name: 'Castelo de Bode', country: 'Portugal', lat: 39.545, lng: -8.320, tz: 'Europe/Lisbon',
    temps: [9, 10, 12, 14, 17, 19, 22, 22, 21, 17, 12, 10], tsrc: 'approx. averages for Tomar' },
];
const OUT = path.join(__dirname, '..', 'print');
fs.mkdirSync(OUT, { recursive: true });

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const FONT = 'font-family="Helvetica,Arial,sans-serif"';
const INK = '#1d1b17', ACC = '#b5452b', MUTE = '#7a7262';

function wrap(text, maxChars) {
  const words = text.split(' '), lines = []; let line = '';
  for (const w of words) { if ((line + ' ' + w).trim().length > maxChars) { lines.push(line); line = w; } else line = (line + ' ' + w).trim(); }
  if (line) lines.push(line); return lines;
}

for (const p of PLACES) {
  const decl = geomagnetism.model(new Date(Date.UTC(YEAR, 6, 1))).point([p.lat, p.lng]).decl;
  const stick = SunDial.stickFor(p.lat);
  const dial = SunDial.svg({ lat: p.lat, lng: p.lng, year: YEAR, tz: p.tz, place: p.name, temps: p.temps, decl, stick, inner: ORDER.inner, dir: ORDER.dir });
  const hasDst = dial.rings.some(r => r.dst);
  const maxAlt = Math.min(90, 90 - Math.abs(p.lat) + 23.44), minH = 100 * Math.tan(maxAlt * Math.PI / 180) / 10;
  const o = [];
  o.push(`<svg xmlns="http://www.w3.org/2000/svg" width="210mm" height="297mm" viewBox="0 0 210 297">`);
  o.push(`<rect width="210" height="297" fill="#fff"/>`);
  o.push(`<g transform="translate(105 106)">${dial.body}</g>`);
  // temperature key
  const lab = ['<11°', '11–14°', '14–17°', '17–20°', '20–23°', '≥23°'], x0 = 128, sw = 11, yb = 208.5;
  o.push(`<text x="${x0 - 2}" y="${yb + 2.6}" font-size="2.4" text-anchor="end" fill="${MUTE}" ${FONT}>Avg temp</text>`);
  SunDial.PAINT.forEach((c, i) => {
    o.push(`<rect x="${x0 + i * sw}" y="${yb}" width="${sw}" height="3.2" fill="${c}" stroke="#8a8273" stroke-width="0.15"/>`);
    o.push(`<text x="${x0 + i * sw + sw / 2}" y="${yb + 5.6}" font-size="2" text-anchor="middle" fill="${MUTE}" ${FONT}>${esc(lab[i])}</text>`);
  });
  let y = 218;
  o.push(`<text x="15" y="${y}" font-size="4.9" font-weight="bold" fill="${INK}" ${FONT}>Sundial — ${esc(p.name)}, ${esc(p.country)} · ${YEAR}</text>`);
  o.push(`<text x="195" y="${y}" font-size="2.8" text-anchor="end" fill="${MUTE}" ${FONT}>${Math.abs(p.lat).toFixed(2)}°${p.lat >= 0 ? 'N' : 'S'}  ${Math.abs(p.lng).toFixed(2)}°${p.lng >= 0 ? 'E' : 'W'}  ·  ${p.tz}</text>`);
  y += 3.5; o.push(`<line x1="15" y1="${y}" x2="195" y2="${y}" stroke="#cbbfa6" stroke-width="0.3"/>`); y += 5.5;
  const steps = [
    ['Print', 'Print at 100% ("Actual size", not "Fit to page"). The bar must measure 50 mm and the disc 200 mm both across and top to bottom.'],
    ['Build', 'Glue on a rigid board, cut the 20 cm circle, drill the centre cross, fix the rod.'],
    ['Stick', `${stick / 10} cm above the dial (min. ${minH.toFixed(1)} cm: the shadow must pass the rim even when the sun is highest), plus 2–3 cm to anchor: rod about ${stick / 10 + 3} cm, Ø 5 mm or less. Exactly vertical — check with a spirit level on two sides.`],
    ['Place', `Level, in full sun. Red arrow to true south; with a compass use the blue dashed "compass S" line (${Math.abs(decl).toFixed(1)}° ${decl < 0 ? 'E' : 'W'} of true S, WMM-2025). Best check: at solar noon the shadow runs along the red solar-noon line.`],
    ['Read', `Find today: ${OT.centre} at the centre, ${OT.rim} at the rim, the 1st of each month ${OT.first}. Read the hour line where the shadow crosses today. Numbers are local clock time.`],
  ];
  if (hasDst) steps.push(['Clock change', 'Months marked * include summer time. In the month the clocks change, readings are 1 h off for the days on the other side of the change.']);
  steps.forEach((s, i) => {
    o.push(`<text x="15" y="${y}" font-size="2.9" font-weight="bold" fill="${ACC}" ${FONT}>${s[0]}</text>`);
    const lines = wrap(s[1], i === 0 ? 46 : 100);
    lines.forEach((l, j) => o.push(`<text x="40" y="${(y + j * 3.5).toFixed(2)}" font-size="2.9" fill="${INK}" ${FONT}>${esc(l)}</text>`));
    if (i === 0) {
      o.push(`<path d="M113 ${y - 1}H163M113 ${y - 3}V${y + 1}M163 ${y - 3}V${y + 1}" stroke="${INK}" stroke-width="0.5" fill="none"/>`);
      o.push(`<text x="138" y="${y + 4}" font-size="2.5" text-anchor="middle" fill="${INK}" ${FONT}>50 mm</text>`);
    }
    y += lines.length * 3.5 + 1.9;
  });
  o.push(`<text x="15" y="${(y + 0.5).toFixed(2)}" font-size="2.4" fill="${MUTE}" ${FONT}>Orange line = sunrise, purple = sunset, red = solar noon. Lines are exact for every day; labels use the 15th.</text>`);
  o.push(`<text x="15" y="${(y + 4).toFixed(2)}" font-size="2.2" fill="${MUTE}" ${FONT}>${esc('Band colours: average monthly temperature — ' + p.tsrc)}</text>`);
  if (y + 4 > 295) throw new Error(`text overflows the page for ${p.name} (y=${y.toFixed(1)} mm)`);
  o.push('</svg>');
  const svgPath = path.join(OUT, `sundial-${p.slug}-${YEAR}.svg`), pdfPath = svgPath.replace(/\.svg$/, '.pdf');
  fs.writeFileSync(svgPath, o.join('\n'));
  if (PDF) execFileSync('rsvg-convert', ['-f', 'pdf', '-o', pdfPath, svgPath]);
  console.log(`print: ${path.relative(process.cwd(), PDF ? pdfPath : svgPath)} (stick ${stick / 10} cm, compass S ${Math.abs(decl).toFixed(1)}° ${decl < 0 ? 'E' : 'W'})`);
}
