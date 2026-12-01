// Writes `artifacts/refactor/boss-patterns/gallery.html` from the strips `capture.browser.mjs` shot.
//   node studies/boss-patterns/gallery.mjs [--out DIR]
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const args = process.argv.slice(2), i = args.indexOf('--out'),
  out = resolve(i < 0 ? 'artifacts/refactor/boss-patterns' : args[i + 1]),
  strips = JSON.parse(await readFile(resolve(out, 'strips.json'), 'utf8')),
  before = await readFile(resolve(out, 'before.json'), 'utf8').then(JSON.parse, () => []);
const words = {
  slam: 'Slam: a round under Odin fills 1.6 s, then hurts and throws back all inside.',
  hammer: 'Hammer blow: a short narrow wedge in front (3.1 tiles, 48 degrees) fills 1.3 s; heavier than the slam (1.35x), throws 2.1 tiles.',
  shockwave: 'Shockwave: a line of five pieces from its feet through Odin, 8.4 tiles long, rolling out one after another (1.2 s, then 0.14 s apart).',
  uproot: 'Uproots a real tree near it (the tile keeps a stump), swings it two or three times in a wide arc (3.3 tiles, 132 degrees), then throws it along a line or breaks it on the last swing.',
  throw: 'Lifts a loose rock of the land (or tears a boulder out of the ground) and throws it in an arc at the group of Odin\'s it would catch most, archers and mages weighed more: a round of 1.35 tiles fills 1.9 s.',
  breath: 'Frost breath: a cone (4.3 tiles, 57 degrees) fills 1.3 s; the struck all but freeze (a fifth of their pace) for 1.4 s besides the frost\'s chill.',
  shards: 'Ice shards: five narrow lines fanned over 57 degrees, 7.2 tiles long, fill 1.1 s; the shards fly as they fill and break at the ends.',
  graves: 'Raises the dead: eight graves open in a ring round him over 1.4 s and frost skeleton soldiers (one in four an archer) climb out and go for Odin; they crumble when he falls.',
  charge: 'Charge: a straight line from it through Odin and 2.2 tiles past, 1.5 tiles wide, fills 1.2 s; then it crashes along it in 0.4 s, throwing aside all on it.',
  axe: 'Great axe swing: an arc in front (3 tiles, 115 degrees) fills 1.2 s.',
  firebreath: 'Fire breath: a cone (4.4 tiles, 57 degrees) fills 1.3 s, burns the struck and leaves the ground burning for 3 s.',
  boulder: 'Molten boulder: thrown as the rock is; where it lands the ground burns for 2.5 s.',
  sweep: 'Great sword sweep: a wide arc in front (3.8 tiles, 160 degrees) fills 1.3 s.',
  rain: 'Meteor storm: seven small rounds over the field, the first on Odin, the rest at least 2.2 tiles off him; on each a shadow grows and a burning rock falls in at a slant with a flame tail, landing in a short pillar of fire, molten chunks and a ring of sinking flames, one after another; Surtr walks on.',
  pillars: 'Pillars of fire: a round under Odin and a ring of six about him 2.7 tiles out with room to stand between them fill 1.6 s, then columns of fire burst up from all of them; the ground burns a moment.',
  roar: 'The roar into its second phase at half its health: it stands a moment while its family\'s breath bursts off it; from then flames or rime keep coming off it, its heavy pattern joins the turn and its patterns come a little more often.',
  eruption: 'Eruption, once below a third of his health: a round of 3.6 tiles about himself fills 2.4 s while pillars of fire burst up round its rim one after another, then the blast: a great pillar at his feet, a ring of pillars thrown outward, molten rock flung wide; the ground burns for 3 s.',
};
const bosses = [...new Set(strips.map((s) => s.boss))];
const row = (frames, boss, pattern) => `<div class="strip">${frames.map((f) => `<figure><a href="${f.file}"><img src="${f.file}" alt="${boss} ${pattern} at ${f.offset.toFixed(2)} s" loading="lazy"></a><figcaption>${f.offset.toFixed(2)} s</figcaption></figure>`).join('')}</div>`;
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Boss patterns</title><style>
:root{--bg:#1d1b26;--ink:#ece6d6;--dim:#a59d8c;--rule:#3a3646}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.45 system-ui,sans-serif;padding:16px}
h1{font-size:22px;margin:0 0 4px} h2{font-size:18px;margin:28px 0 8px;border-bottom:1px solid var(--rule);padding-bottom:4px}
h3{font-size:15px;margin:16px 0 2px} p{margin:0 0 8px;color:var(--dim);max-width:70em}
.strip{display:flex;gap:6px;overflow-x:auto;padding-bottom:6px} figure{margin:0;flex:0 0 auto}
img{width:360px;height:230px;display:block;border-radius:3px} figcaption{font-size:12px;color:var(--dim)}
</style></head><body><h1>Boss patterns</h1>
<p>Each boss's own patterns drawn by the real renderer at the usual zoom (seed 5, the stream off, a handful of tree children by Odin). Each strip runs from the moment the pattern begins; the captions give seconds from then. Click a frame for its full size.</p>
${bosses.map((boss) => `<h2>${boss}</h2>${strips.filter((s) => s.boss === boss).map((s) => `<h3>${s.pattern}</h3><p>${words[s.pattern] ?? ''}</p>
${row(s.frames, boss, s.pattern)}${s.close ? `<p>Close in:</p>${row(s.close, boss, s.pattern)}` : ''}${before.filter((b) => b.boss === boss && b.pattern === s.pattern).map((b) => `<p>Before (the plain fire rain and eruption):</p>${row(b.frames, boss, s.pattern)}`).join('')}`).join('\n')}`).join('\n')}
</body></html>`;
await writeFile(resolve(out, 'gallery.html'), html);
console.log(resolve(out, 'gallery.html'));
