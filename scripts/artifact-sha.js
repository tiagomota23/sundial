// sha256 of dist/index.html as the artifact service serves it: the service wraps the published page in a
// fixed 349-byte document head and a closing tail. Compare this with the hash the artifact's file listing shows.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const PREFIX = '<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1"><style>:root{color-scheme:light}body{margin:0;padding:0;font:14px -apple-system,BlinkMacSystemFont,sans-serif;background:#fff;color:#000}img{max-width:100%}[hidden]:not([hidden=until-found i]){display:none!important}</style></head><body>\n';
const SUFFIX = '\n</body></html>';
const build = fs.readFileSync(path.join(__dirname, '..', 'dist', 'index.html'));
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
console.log(`build   ${sha(build)}  dist/index.html`);
console.log(`served  ${sha(Buffer.concat([Buffer.from(PREFIX), build, Buffer.from(SUFFIX)]))}  (expected artifact sha256)`);
