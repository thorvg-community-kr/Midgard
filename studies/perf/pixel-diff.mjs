// Compares the world canvas captured by `cull.browser.mjs --shots` in two directories, frame by frame: how many
// pixels differ by more than `--noise` in any channel, and the largest difference.
//   node studies/perf/pixel-diff.mjs BEFORE_DIR AFTER_DIR [--noise 8]
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const [a, b] = process.argv.slice(2, 4),
  i = process.argv.indexOf('--noise'),
  noise = i < 0 ? 8 : Number(process.argv[i + 1]);
for (const name of readdirSync(a).filter((n) => n.endsWith('.rgba')).sort()) {
  const x = readFileSync(resolve(a, name)),
    y = readFileSync(resolve(b, name));
  if (x.length !== y.length) {
    console.log(`${name}: sizes differ`);
    continue;
  }
  let differ = 0,
    most = 0;
  for (let p = 0; p < x.length; p += 4) {
    const d = Math.max(Math.abs(x[p] - y[p]), Math.abs(x[p + 1] - y[p + 1]), Math.abs(x[p + 2] - y[p + 2]));
    if (d > most) most = d;
    if (d > noise) differ++;
  }
  console.log(`${name}: ${differ} of ${x.length / 4} pixels differ by more than ${noise} (${((100 * differ) / (x.length / 4)).toFixed(3)}%), largest ${most}`);
}
