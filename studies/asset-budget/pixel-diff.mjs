// Compares the screenshots written by `census.browser.mjs --shots DIR` (DIR/before and DIR/after): for each view,
// the largest difference of any channel, the mean difference, and how many pixels differ by more than `--noise`.
// With `--png`, writes each picture and a difference map (amplified eight times) as PNG beside them, and with
// `--crop x,y,w,h` (in the canvas's pixels, from the top left) the same crop of before, after and difference.
//   node studies/asset-budget/pixel-diff.mjs DIR [--noise 8] [--png] [--crop 1200,600,400,300] [--only name]
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';

const dir = process.argv[2],
  arg = (name, fallback) => {
    const i = process.argv.indexOf(`--${name}`);
    return i < 0 ? fallback : process.argv[i + 1];
  };
const noise = Number(arg('noise', 8)),
  png = process.argv.includes('--png'),
  crop = arg('crop', null)?.split(',').map(Number),
  only = arg('only', null);

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
};
/** RGB rows, top first, as a PNG. */
function encode(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
/** An 8-bit RGB or RGBA PNG, not interlaced, as RGBA rows top first. */
function decode(file) {
  const png = readFileSync(file);
  let at = 8,
    w = 0,
    h = 0,
    type = 0;
  const idat = [];
  while (at < png.length) {
    const length = png.readUInt32BE(at),
      kind = png.toString('ascii', at + 4, at + 8),
      data = png.subarray(at + 8, at + 8 + length);
    if (kind === 'IHDR') {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      type = data[9];
      if (data[8] !== 8 || data[12] !== 0 || (type !== 2 && type !== 6)) throw new Error(`${file}: unsupported PNG`);
    } else if (kind === 'IDAT') idat.push(data);
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat)),
    bpp = type === 6 ? 4 : 3,
    stride = w * bpp,
    rows = Buffer.alloc(stride * h),
    out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)],
      line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)),
      row = rows.subarray(y * stride, (y + 1) * stride),
      up = y ? rows.subarray((y - 1) * stride, y * stride) : null;
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? row[i - bpp] : 0,
        b = up ? up[i] : 0,
        c = up && i >= bpp ? up[i - bpp] : 0;
      let v = line[i];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c,
          pa = Math.abs(p - a),
          pb = Math.abs(p - b),
          pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      row[i] = v & 255;
    }
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      out[o] = row[x * bpp];
      out[o + 1] = row[x * bpp + 1];
      out[o + 2] = row[x * bpp + 2];
      out[o + 3] = bpp === 4 ? row[x * bpp + 3] : 255;
    }
  }
  return { w, h, rgba: out };
}
/** The canvas's RGBA rows, top first, as RGB rows cut to `box`. */
function rows(rgba, w, h, box = [0, 0, w, h]) {
  const [x0, y0, cw, ch] = box,
    out = Buffer.alloc(cw * ch * 3);
  for (let y = 0; y < ch; y++)
    for (let x = 0; x < cw; x++) {
      const from = ((y0 + y) * w + x0 + x) * 4,
        to = (y * cw + x) * 3;
      out[to] = rgba[from];
      out[to + 1] = rgba[from + 1];
      out[to + 2] = rgba[from + 2];
    }
  return out;
}
const before = resolve(dir, 'before'),
  after = resolve(dir, 'after');
const lines = [];
for (const name of readdirSync(before).filter((n) => n.endsWith('.png')).sort()) {
  const view = name.replace('.png', '');
  if (only && view !== only) continue;
  const { w, h, rgba: x } = decode(resolve(before, name)),
    { rgba: y } = decode(resolve(after, name));
  let differ = 0,
    most = 0,
    sum = 0;
  const map = Buffer.alloc(x.length);
  for (let p = 0; p < x.length; p += 4) {
    const d = Math.max(Math.abs(x[p] - y[p]), Math.abs(x[p + 1] - y[p + 1]), Math.abs(x[p + 2] - y[p + 2]));
    sum += (Math.abs(x[p] - y[p]) + Math.abs(x[p + 1] - y[p + 1]) + Math.abs(x[p + 2] - y[p + 2])) / 3;
    if (d > most) most = d;
    if (d > noise) differ++;
    map[p] = map[p + 1] = map[p + 2] = Math.min(255, d * 8);
  }
  const n = x.length / 4;
  lines.push(`| ${view} | ${w}x${h} | ${most} | ${(sum / n).toFixed(4)} | ${differ} (${((100 * differ) / n).toFixed(3)}%) |`);
  if (png) {
    writeFileSync(resolve(dir, `${view}-before.png`), encode(w, h, rows(x, w, h)));
    writeFileSync(resolve(dir, `${view}-after.png`), encode(w, h, rows(y, w, h)));
    writeFileSync(resolve(dir, `${view}-diff.png`), encode(w, h, rows(map, w, h)));
  }
  if (crop) {
    for (const [side, data] of [['before', x], ['after', y], ['diff', map]])
      writeFileSync(resolve(dir, `${view}-crop-${side}.png`), encode(crop[2], crop[3], rows(data, w, h, crop)));
  }
}
console.log(`| view@zoom | canvas | largest | mean | differ > ${noise} |\n|---|---|---|---|---|\n${lines.join('\n')}`);
