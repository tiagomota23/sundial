// Month-order mapping: for every inner month and direction, each day's radius lies in its own month's band,
// bands tile the disc without gaps, and the default is January innermost, increasing outward.
const SunDial = require('../src/dial.js');
let fails = 0, checks = 0;
const ok = (c, msg) => { checks++; if (!c) { fails++; if (fails < 10) console.log('FAIL ' + msg); } };
for (const year of [2026, 2028]) {
  for (let inner = 0; inner < 12; inner++) for (const dir of [1, -1]) {
    const R = SunDial.rings(38.72, -9.14, year, 'Europe/Lisbon', { inner, dir });
    const sorted = R.slice().sort((a, b) => a.ri - b.ri);
    ok(Math.abs(sorted[0].ri - 20) < 1e-9 && Math.abs(sorted[11].ro - 95) < 1e-9, `${year} ${inner}/${dir}: disc edges`);
    sorted.forEach((r, k) => { ok(r.k === k, `${year} ${inner}/${dir}: ring order`); if (k) ok(Math.abs(r.ri - sorted[k - 1].ro) < 1e-9, `${year} ${inner}/${dir}: gap`); });
    ok(R[inner].k === 0 && R[(inner + dir + 12) % 12].k === 1, `${year} ${inner}/${dir}: inner month and next ring`);
    for (let t = Date.UTC(year, 0, 1, 12); t < Date.UTC(year + 1, 0, 1); t += 864e5) {
      const d = new Date(t), m = d.getUTCMonth(), r = SunDial.todayR(d, 'UTC', { inner, dir });
      ok(r >= R[m].ri - 1e-9 && r <= R[m].ro + 1e-9, `${d.toISOString().slice(0, 10)} ${inner}/${dir}: today ${r.toFixed(2)} outside ${R[m].name} band`);
    }
  }
}
const def = SunDial.rings(38.72, -9.14, 2026, 'Europe/Lisbon');
ok(def[0].k === 0 && def[1].k === 1 && def[11].k === 11, 'default: Jan innermost, Feb next, Dec at the rim');
ok(JSON.stringify(SunDial.orderText(2026)) === JSON.stringify({ centre: '1 Jan', rim: '31 Dec', first: 'innermost' }), 'default order text');
ok(JSON.stringify(SunDial.orderText(2026, { inner: 6, dir: 1 })) === JSON.stringify({ centre: '1 Jul', rim: '30 Jun', first: 'innermost' }), 'Jul/inc order text');
ok(JSON.stringify(SunDial.orderText(2026, { inner: 11, dir: -1 })) === JSON.stringify({ centre: '31 Dec', rim: '1 Jan', first: 'outermost' }), 'Dec/dec order text');
console.log(fails ? `order: ${fails} of ${checks} FAILED` : `order: all ${checks} checks PASS`);
process.exit(fails ? 1 : 0);
