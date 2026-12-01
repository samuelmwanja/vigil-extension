// Extract the inlined worker from vosk-browser's dist/vosk.js (same decoding as its createURL()).
const fs = require('fs');
const [src, out] = process.argv.slice(2);
const js = fs.readFileSync(src, 'utf8');
const m = js.match(/createBase64WorkerFactory\('([A-Za-z0-9+/=]+)'(?:,\s*([^,)]+))?(?:,\s*([^)]+))?\)/);
if (!m) throw new Error('worker blob not found');
console.log('args:', m[2], m[3]);
const source = Buffer.from(m[1], 'base64').toString('latin1');
const start = source.indexOf('\n', 10) + 1;
fs.writeFileSync(out, source.substring(start), 'latin1');
console.log('worker bytes', source.length - start);
