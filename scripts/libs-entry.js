// Bundled by esbuild into build/libs.js and inlined into dist/index.html.
// Exposes window.tzlookup(lat, lng) and window.declAt(lat, lng, date) -> magnetic declination (°, east +).
window.tzlookup = require('tz-lookup');
var geomagnetism = require('geomagnetism');
window.declAt = function (lat, lng, date) {
  try { return geomagnetism.model(date || new Date()).point([lat, lng]).decl; } catch (e) { return null; }
};
