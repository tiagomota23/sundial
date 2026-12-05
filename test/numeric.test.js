// Numeric check: SunDial.sunPos (altitude + shadow bearing) vs astronomy-engine (independent VSOP87 ephemeris).
// Pass criterion: angular separation between the two sun directions <= 0.3°, for sun altitudes >= 5°
// (near the horizon refraction models differ). The raw shadow-bearing (azimuth) difference is reported too:
// it is larger when the sun is high, because azimuth error ≈ position error / cos(altitude).
const A = require('astronomy-engine');
const SunDial = require('../src/dial.js');

const TOL = 0.3;
const places = [
  ['Lisboa', 38.7223, -9.1393], ['Castelo de Bode', 39.545, -8.32], ['Tromsø', 69.6496, 18.956],
  ['Singapore', 1.29, 103.85], ['Sydney', -33.868, 151.207], ['Quito', -0.22, -78.51], ['Anchorage', 61.218, -149.9],
];
const dates = ['2026-01-15', '2026-03-20', '2026-06-21', '2026-09-23', '2026-12-05', '2027-07-04'];
let n = 0, worstAlt = 0, worstAz = 0, worstSep = 0, worstAzLow = 0, fails = [];
const r = Math.PI / 180;
function sep(a1, z1, a2, z2) { const c = Math.sin(a1*r)*Math.sin(a2*r) + Math.cos(a1*r)*Math.cos(a2*r)*Math.cos((z1-z2)*r); return Math.acos(Math.min(1, c)) / r; }
for (const [name, lat, lng] of places) {
  const obs = new A.Observer(lat, lng, 0);
  for (const d of dates) for (let h = 0; h < 24; h += 0.5) {
    const t = new Date(Date.parse(d + 'T00:00:00Z') + h * 3600e3);
    const eq = A.Equator(A.Body.Sun, t, obs, true, true);
    const hor = A.Horizon(t, obs, eq.ra, eq.dec, 'normal');
    if (hor.altitude < 5) continue;
    const s = SunDial.sunPos(t, lat, lng);
    const dAlt = Math.abs(s.alt - hor.altitude);
    const shadowRef = (hor.azimuth + 180) % 360;
    let dAz = Math.abs(s.shadow - shadowRef); dAz = Math.min(dAz, 360 - dAz);
    const dSep = sep(s.alt, s.shadow, hor.altitude, shadowRef);
    n++; worstAlt = Math.max(worstAlt, dAlt); worstAz = Math.max(worstAz, dAz); worstSep = Math.max(worstSep, dSep);
    if (hor.altitude <= 60) worstAzLow = Math.max(worstAzLow, dAz);
    if (dSep > TOL) fails.push(`${name} ${t.toISOString()} sep Δ${dSep.toFixed(3)} alt Δ${dAlt.toFixed(3)} az Δ${dAz.toFixed(3)}`);
  }
}
console.log(`numeric: ${n} samples, 7 places, 6 dates\n  worst sun-position error (angular) ${worstSep.toFixed(3)}°  [tolerance ${TOL}°]\n  worst altitude error ${worstAlt.toFixed(3)}°\n  worst shadow-bearing error ${worstAzLow.toFixed(3)}° with sun <= 60°, ${worstAz.toFixed(3)}° overall (sun near zenith)`);
if (fails.length) { console.error(fails.slice(0, 20).join('\n')); console.error(`FAIL: ${fails.length} samples out of tolerance`); process.exit(1); }
console.log('numeric: PASS');
