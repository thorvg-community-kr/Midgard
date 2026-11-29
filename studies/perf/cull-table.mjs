// Before and after of `cull.browser.mjs` runs made by `artifacts/refactor/opus-cull/pair.sh`, as one table.
//   node studies/perf/cull-table.mjs DIR
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const dir = process.argv[2],
  parts = ['frame', 'tick', 'world update', '  people', '  monsters', '  animation', '  depth sort', 'world sync', 'collect', 'picking', 'tvg update', 'tvg render', 'gpu wait'],
  counts = ['shown', 'shownLeaves', 'offLeaves', 'objects', 'offObjects', 'monstersOffShown', 'sproutsOffShown', 'retained'];
const rows = [];
for (const zoom of ['min', '6', '12'])
  for (const mode of ['still', 'walk']) {
    const read = (side) => {
      const file = resolve(dir, `${zoom}-${mode}.json`);
      return existsSync(file) ? Object.values(JSON.parse(readFileSync(file, 'utf8'))[side] ?? {})[0] ?? null : null;
    };
    const before = read('before'),
      after = read('after');
    if (!before || !after) continue;
    rows.push(`\n${zoom} ${mode}`);
    for (const p of parts)
      if (p in before.best || p in after.best)
        rows.push(`  ${p.trim().padEnd(13)} ${(before.best[p] ?? 0).toFixed(2).padStart(7)} -> ${(after.best[p] ?? 0).toFixed(2).padStart(7)} ms`);
    for (const c of counts)
      rows.push(`  ${c.padEnd(16)} ${String(before.census[c]).padStart(5)} -> ${String(after.census[c]).padStart(5)}`);
  }
console.log(rows.join('\n'));
