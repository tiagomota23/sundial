// Regenerates build/cities.js: var TZS=[...]; var CITIES="name|CC|lat|lng|pop_k|tzIndex;...";
// Source: all-the-cities (GeoNames) + tz-lookup. Cities >= 5,000 people, sorted by population (desc).
// Time-zone list is ordered by first appearance in that sorted list.
const fs = require('fs');
const path = require('path');
const cities = require('all-the-cities');
const tzlookup = require('tz-lookup');

const MIN_POP = 5000;
const rows = cities
  .filter(c => c.population >= MIN_POP)
  .sort((a, b) => b.population - a.population || a.name.localeCompare(b.name));

const tzs = [], tzIdx = new Map(), out = [];
for (const c of rows) {
  const [lng, lat] = c.loc.coordinates;
  let tz;
  try { tz = tzlookup(lat, lng); } catch (e) { continue; }
  if (!tzIdx.has(tz)) { tzIdx.set(tz, tzs.length); tzs.push(tz); }
  const name = c.name.replace(/[|;"\\]/g, ' ').trim();
  out.push([name, c.country, lat.toFixed(3), lng.toFixed(3), Math.round(c.population / 1000), tzIdx.get(tz)].join('|'));
}
const js = 'var TZS=' + JSON.stringify(tzs) + ';var CITIES=' + JSON.stringify(out.join(';')) + ';';
fs.mkdirSync(path.join(__dirname, '..', 'build'), { recursive: true });
fs.writeFileSync(path.join(__dirname, '..', 'build', 'cities.js'), js);
console.log(`cities: ${out.length} rows, ${tzs.length} time zones, ${(js.length / 1024).toFixed(0)} KiB`);
