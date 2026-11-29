// Markdown tables from `census.browser.mjs --json` runs of two roots: what each kind of thing sends to ThorVG before
// and after, by view and zoom, and the frame times.
//   node studies/asset-budget/table.mjs COUNT_JSON [TIME_JSON]
import { readFileSync } from 'node:fs';

const [countFile, timeFile] = process.argv.slice(2);
const out = [];
if (countFile) {
  const data = JSON.parse(readFileSync(countFile, 'utf8'));
  const labels = Object.keys(data.before ?? data.tree);
  out.push('## What the background sends to ThorVG, by kind of thing (on the screen)\n');
  out.push('Paths, segments, control points (a line\'s end is one, a cubic\'s three) and paint nodes; a building is a Lottie, whose shapes are counted from its JSON (every keyframed path of the rise counts). "Rebuilt" is paths rebuilt a frame by the game; none of the background is, but ThorVG prepares every shape shown again in each frame the view moves.\n');
  for (const label of labels) {
    const before = data.before?.[label]?.count ?? {},
      after = data.after?.[label]?.count ?? {};
    const kinds = [...new Set([...Object.keys(before), ...Object.keys(after)])]
      .filter((k) => !/^layer (sunlight|clouds|darkness|precipitation|background|vignette|overcast|lights|warmth|roads)$/.test(k) && k !== 'particles')
      .sort((a, b) => (before[b]?.points ?? 0) - (before[a]?.points ?? 0));
    out.push(`### ${label}\n`);
    out.push('| kind | things | nodes before → after | paths before → after | segments before → after | control points before → after |');
    out.push('|---|---|---|---|---|---|');
    const arrow = (k, f) => {
      const x = before[k]?.[f] ?? 0,
        y = after[k]?.[f] ?? 0;
      return x === y ? `${x}` : `${x} → ${y}`;
    };
    let total = { b: 0, a: 0, nb: 0, na: 0 };
    for (const k of kinds) {
      out.push(`| ${k} | ${before[k]?.things ?? after[k]?.things} | ${arrow(k, 'nodes')} | ${arrow(k, 'paths')} | ${arrow(k, 'segments')} | ${arrow(k, 'points')} |`);
      total.b += before[k]?.points ?? 0;
      total.a += after[k]?.points ?? 0;
      total.nb += before[k]?.nodes ?? 0;
      total.na += after[k]?.nodes ?? 0;
    }
    out.push(`| **all of these** | | ${total.nb} → ${total.na} | | | ${total.b} → ${total.a} |\n`);
  }
}
if (timeFile) {
  const data = JSON.parse(readFileSync(timeFile, 'utf8'));
  out.push('## Frame times (ms, best batch of each, the two trees in turn)\n');
  out.push('"app" is the game\'s update and drawing of its paint tree (`app.render`), "prepare" ThorVG\'s `canvas.update`, "draw" its `canvas.render`, "gpu" the wait for the GPU after it, "frame" all of it.\n');
  out.push('| view@zoom | mode | app before → after | prepare before → after | draw before → after | gpu | frame before → after |');
  out.push('|---|---|---|---|---|---|---|');
  for (const label of Object.keys(data.before)) {
    for (const mode of Object.keys(data.before[label].time ?? {})) {
      const b = data.before[label].time[mode],
        a = data.after[label].time[mode],
        f = (k) => `${b[k].toFixed(2)} → ${a[k].toFixed(2)}`;
      out.push(`| ${label} | ${mode} | ${f('app render')} | ${f('tvg update')} | ${f('tvg render')} | ${b['gpu wait'].toFixed(2)} → ${a['gpu wait'].toFixed(2)} | ${f('frame')} |`);
    }
  }
}
console.log(out.join('\n'));
