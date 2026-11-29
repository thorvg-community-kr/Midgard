// Per-minute tables of the player script's logs before and after the raid stream:
// `node studies/raid-stream/compare.mjs <before-dir> <after-dir> <out-dir>`.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const [before, after, out] = process.argv.slice(2);
function minutes(file) {
  if (!existsSync(file)) return [];
  const rows = [];
  let row = null;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const head = /^\s*(\d+)m d(\d+) (night|day)\s*\| kids (\d+)\/\d+ F(\d+) W(\d+)[^|]*\| lost (\d+) made \d+ \| packs (\d+)\((\d+)\) waves (\d+)\((\d+)\)[^|]*\| seat (\S+)/.exec(line);
    if (head) {
      row = { m: +head[1], day: +head[2], night: head[3] === 'night', kids: +head[4], lost: +head[7], packs: +head[8], inPacks: +head[9], waves: +head[10], inWaves: +head[11], seat: head[12] };
      continue;
    }
    const minute = /this minute: seat at least (\d+)%.*?(?:might (\d+))?(?:; groups (.*))?$/.exec(line);
    if (minute && row) {
      row.low = +minute[1];
      row.groups = minute[3] ?? '';
      rows.push(row);
      row = null;
    }
  }
  return rows;
}
for (const name of ['seed-5', 'seed-11', 'seed-42', 'seed-5-lazy', 'seed-11-lazy', 'seed-42-lazy']) {
  const a = minutes(`${before}/${name}.log`), b = minutes(`${after}/${name}.log`), lines = [];
  lines.push(`${name}: per minute. Before: groups (packs + night waves) that set out and how many came; after: each group of the stream (size[grunt g, swarm s, brute b, spitter r]).`);
  lines.push('min | before: out (in them)  lost kids seat low | after: lost kids seat low  groups');
  for (let i = 1; i < Math.max(a.length, b.length); ++i) {
    const p = a[i], q = b[i], pp = a[i - 1];
    const left = p ? `${String(p.packs + p.waves - pp.packs - pp.waves).padStart(2)} (${String(p.inPacks + p.inWaves - pp.inPacks - pp.inWaves).padStart(3)})  ${String(p.lost).padStart(4)} ${String(p.kids).padStart(4)} ${String(p.low).padStart(3)}%` : ''.padEnd(30);
    const right = q ? `${String(q.lost).padStart(4)} ${String(q.kids).padStart(4)} ${String(q.low).padStart(3)}%  ${q.groups}` : '';
    lines.push(`${String((p ?? q).m).padStart(3)} ${(p ?? q).night ? 'n' : 'd'} | ${left.padEnd(30)} | ${right}`);
  }
  writeFileSync(`${out}/minutes-${name}.txt`, lines.join('\n') + '\n');
}
