// Tables of `frame.browser.mjs --roots BEFORE,AFTER --json FILE` runs: one row a scene, before and after.
//   node studies/perf/frame-table.mjs FILE [FILE ...]
import { readFileSync } from 'node:fs';

const runs = process.argv.slice(2).map((file) => JSON.parse(readFileSync(file, 'utf8')));
const turns = { before: {}, after: {} };
// `--repeat` turns of a scene (`label#1` ...) are one row: every number the median of the turns' (counts of frames over
// 33 ms are summed), so one turn under a passing load does not decide a row.
for (const run of runs)
  for (const side of ['before', 'after'])
    for (const [label, r] of Object.entries(run[side] ?? {})) (turns[side][label.replace(/#\d+$/, '')] ??= []).push(r);
const middle = (values) => {
  const s = [...values].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
function combine(records, key = '') {
  const first = records.find((r) => r !== undefined && r !== null);
  if (typeof first === 'number') {
    const values = records.filter((v) => typeof v === 'number');
    return /^over/.test(key) || key === 'n' ? values.reduce((a, b) => a + b, 0) : middle(values);
  }
  if (!first || typeof first !== 'object' || Array.isArray(first)) return first;
  const out = {};
  for (const k of new Set(records.flatMap((r) => (r && typeof r === 'object' ? Object.keys(r) : []))))
    out[k] = combine(records.map((r) => r?.[k]), k);
  return out;
}
const merged = { before: {}, after: {} };
for (const side of ['before', 'after']) for (const [label, list] of Object.entries(turns[side])) merged[side][label] = combine(list);
const labels = [...new Set([...Object.keys(merged.before), ...Object.keys(merged.after)])];
const pick = (r, path) => path.split('.').reduce((v, k) => v?.[k], r);
const n = (v) => (v === undefined || v === null ? '-' : typeof v === 'number' ? String(+v.toFixed(1)) : String(v));
const pair = (label, path) => `${n(pick(merged.before[label], path))} / ${n(pick(merged.after[label], path))}`;

console.log('### Frames (ms, before / after)\n');
console.log('| scene | driven median | p95 | p99 | worst | over 33 ms | live median | live p95 | live p99 | live worst | live over 33 | ticks a frame (live) | longest GC (live) |');
console.log('|---|---|---|---|---|---|---|---|---|---|---|---|---|');
for (const label of labels)
  console.log(
    `| ${label} | ${pair(label, 'driven.frame.median')} | ${pair(label, 'driven.frame.p95')} | ${pair(label, 'driven.frame.p99')} | ${pair(label, 'driven.frame.max')} | ` +
      `${pair(label, 'driven.over33')} of ${n(pick(merged.after[label], 'driven.n'))} | ${pair(label, 'live.frame.median')} | ${pair(label, 'live.frame.p95')} | ` +
      `${pair(label, 'live.frame.p99')} | ${pair(label, 'live.frame.max')} | ${pair(label, 'live.over33')} | ${pair(label, "live.n ticks.mean")} | ${pair(label, 'live.gc.max')} |`,
  );
const parts = ['tick', 'world update', '  people', '  monsters', '  depth sort', '  sync', 'hud', 'picking', 'tvg update', 'tvg render'];
console.log('\n### The split (driven, median ms, before / after)\n');
console.log(`| scene | ${parts.map((p) => p.trim()).join(' | ')} |`);
console.log(`|---|${parts.map(() => '---').join('|')}|`);
for (const label of labels) console.log(`| ${label} | ${parts.map((p) => pair(label, `driven.${p}.median`)).join(' | ')} |`);
const counts = ['n paths sent', 'n transforms sent', 'n scene adds', 'n ticks'];
console.log('\n### Sent to ThorVG a frame (driven, median, before / after) and shapes shown\n');
console.log(`| scene | ${counts.join(' | ')} | monster shapes | sprout shapes | world shapes |`);
console.log(`|---|${counts.map(() => '---').join('|')}|---|---|---|`);
for (const label of labels)
  console.log(
    `| ${label} | ${counts.map((c) => pair(label, `driven.${c}.median`)).join(' | ')} | ${pair(label, 'after.census.monster shapes')} | ` +
      `${pair(label, 'after.census.sprout shapes')} | ${pair(label, 'after.census.world shapes')} |`,
  );
