// Compares two films from `cull.browser.mjs --film DIR` frame by frame: a block of 20 by 20 pixels whose sum moved by
// more than `--noise` a channel on average differs. Anything left out at the edges of the view shows here.
//   node studies/perf/film-diff.mjs BEFORE_DIR AFTER_DIR [--noise 2]
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const [a, b] = process.argv.slice(2, 4),
  i = process.argv.indexOf('--noise'),
  noise = (i < 0 ? 2 : Number(process.argv[i + 1])) * 20 * 20 * 3;
for (const name of readdirSync(a).filter((n) => n.endsWith('.json')).sort()) {
  const x = JSON.parse(readFileSync(resolve(a, name), 'utf8')),
    y = JSON.parse(readFileSync(resolve(b, name), 'utf8'));
  let frames = 0,
    blocks = 0,
    first = -1;
  for (let f = 0; f < Math.min(x.length, y.length); f++) {
    let n = 0;
    for (let k = 0; k < x[f].length; k++) if (Math.abs(x[f][k] - y[f][k]) > noise) n++;
    if (n) {
      frames++;
      blocks += n;
      if (first < 0) first = f;
    }
  }
  console.log(`${name}: ${Math.min(x.length, y.length)} frames, ${frames} differ (${blocks} blocks in all${first >= 0 ? `, first at frame ${first}` : ''})`);
}
