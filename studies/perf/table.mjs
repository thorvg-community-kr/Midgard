// A markdown table of frame parts from the JSON that siege.browser.mjs writes with --json, before against after.
//   node studies/perf/table.mjs before-1.json,before-2.json after-1.json,after-2.json
// Runs given together (alternated in one session) are pooled by taking the median of their medians.
import { readFileSync } from 'node:fs';

const [before, after] = process.argv.slice(2).map((list) => list.split(',').map((file) => JSON.parse(readFileSync(file, 'utf8'))));
const parts = ['frame', 'tick', 'world update', '  people', '  monsters', '  depth sort', 'world sync', 'hud', 'picking', 'tvg update', 'tvg render'];
const middle = (values) => {
  const s = values.filter((v) => v !== undefined).sort((a, b) => a - b);
  return s.length ? s[Math.floor((s.length - 1) / 2)] : undefined;
};
const cell = (runs, scene, part, stat) => middle(runs.map((run) => run[scene]?.summary[part]?.[stat]));
const show = (v) => (v === undefined ? '-' : v.toFixed(1));
for (const scene of Object.keys(after[0])) {
  console.log(`\n### ${scene}\n`);
  console.log('| part (ms) | before median | after median | before p95 | after p95 | before max | after max |');
  console.log('|---|---|---|---|---|---|---|');
  for (const part of parts)
    console.log(
      `| ${part.trim()} | ${show(cell(before, scene, part, 'median'))} | ${show(cell(after, scene, part, 'median'))} | ${show(cell(before, scene, part, 'p95'))} | ${show(cell(after, scene, part, 'p95'))} | ${show(cell(before, scene, part, 'max'))} | ${show(cell(after, scene, part, 'max'))} |`,
    );
  const over = (runs, key) => middle(runs.map((run) => run[scene]?.summary[key]));
  console.log(`\nframes over 33.3 ms (of 400): before ${over(before, 'over33')}, after ${over(after, 'over33')}; over 16.7 ms: before ${over(before, 'over16')}, after ${over(after, 'over16')}`);
}
