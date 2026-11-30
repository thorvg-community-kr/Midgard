// Assemble the offline review after the rig board and game capture runs.
import assert from 'node:assert/strict';
import { access, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../../artifacts/tree-child-modules');
const source = 'game-review';
const load = async (name) => JSON.parse(await readFile(resolve(root, source, name), 'utf8'));
const sides = ['before', 'after'];
const modes = ['reference', ...sides];
const boards = Object.fromEntries(await Promise.all(modes.map(async key => [key, await load(`boards/${key}.json`)])));
const world = Object.fromEntries(await Promise.all(sides.map(async key => [
  key, await load(`${key}-world/index-figures-skills-crowd.json`),
])));
const perf = await load('frame-cost.json').catch(error => {
  if (error.code !== 'ENOENT') throw error;
  return null;
});
if (perf) {
  assert.deepEqual(Object.keys(perf.before), Object.keys(perf.after));
  for (const side of sides) {
    for (const run of Object.values(perf[side])) {
      for (const roster of [run.before, run.after]) {
        assert.equal(roster.units, 160);
        assert.equal(roster.monsters, 240);
        assert.equal(roster.zoom, 1.4);
      }
    }
  }
}
const kinds = [
  ['Worker', 'A dyed bib and an apron over the working side.'],
  ['Warrior', 'A dipped yoke and overlapping guard panels. Shield training equips the round shield.'],
  ['Archer', 'A diagonal wool wrap and an angled hem beside the bow and quiver.'],
  ['Mage', 'Long woven facings and a narrower robe under the staff.'],
  ['Breaker', 'A turned shearling collar, dyed sleeve and a wide coat under the mace.'],
];
const gear = ['Axe', 'Pick', 'Hammer', 'Shovel', 'Spear', 'Sword', 'Club and mace', 'Staff', 'Bow', 'Shield'];
const skills = {
  charge: 'Piercing charge', glide: 'Passing thrust', riposte: 'Guard riposte', leap: 'Leaping chop',
  slam: 'Leaping slam', lift: 'Rising blow', pin: 'Pinning shot', storm: 'Arrow storm',
  runner: 'Fire runner', hammer: 'Thor’s hammer', timber: 'Timber rhythm',
};
for (const [mode, { items }] of Object.entries(boards)) {
  for (const item of items) await access(resolve(root, source, 'boards', item.file));
  for (const plate of ['figures', 'gear']) {
    for (const cut of ['large', 'usual', 'crowd']) {
      if (mode === 'reference' && plate === 'figures' && cut === 'crowd') continue;
      for (const tree of [0, 1]) {
        assert(items.some(item => item.plate === plate && item.cut === cut && item.tree === tree && item.enabled), `Missing ${mode} ${plate} ${cut} ${tree}`);
      }
    }
  }
}
for (const [side, { skills: strips, crowd }] of Object.entries(world)) {
  assert.equal(strips.length, 22, `${side} skill captures`);
  for (const { skill, strip } of strips) {
    assert(skills[skill]);
    assert.equal(strip.length, 5);
    for (const { file } of strip) await access(resolve(root, source, `${side}-world`, file));
  }
  assert.equal(crowd.filter(frame => frame.on).length, 8);
  for (const { file } of crowd) await access(resolve(root, source, `${side}-world`, file));
}
const art = {
  boards: Object.fromEntries(modes.map(mode => [mode, boards[mode].items])),
  world, kinds, gear, skills,
};

const timing = perf ? Object.entries(perf.before).map(([key, before]) => {
  const after = perf.after[key];
  if (!after) return '';
  const cells = ['mean', 'median', 'p95'].flatMap(stat => [before.driven.frame[stat], after.driven.frame[stat]]);
  const zoom = after.before.zoom + '×';
  const turn = key.split('#')[1];
  return `<tr><th scope="row">${zoom} · Trial ${turn ? Number(turn) + 1 : 1}</th>${cells.map(value => `<td>${Number(value).toFixed(2)}</td>`).join('')}</tr>`;
}).join('') : '';

await writeFile(resolve(root, 'in-game.html'), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tree-child rig review · Midgard</title>
<style>
  :root { color-scheme: light; --ink: #292f28; --quiet: #535e50; --line: #d4d5c9; --paper: #f8f7f0; --mat: #9faf90; --accent: #345b45; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--paper); color: var(--ink); font: 15px/1.55 system-ui, sans-serif; }
  main, .header-content { max-width: 1470px; margin: auto; padding-inline: clamp(18px, 4vw, 54px); }
  header { padding-block: 30px 24px; background: #ebedde; border-bottom: 1px solid var(--line); }
  h1, h2 { margin: 0; font: 500 clamp(29px, 4vw, 44px)/1.1 Georgia, serif; }
  h2 { font-size: clamp(24px, 3vw, 34px); }
  h3 { margin: 0; font: 600 21px/1.3 Georgia, serif; }
  p { margin: 8px 0 0; max-width: 76ch; color: var(--quiet); }
  a { color: var(--accent); text-underline-offset: 3px; }
  nav { margin-top: 18px; display: flex; flex-wrap: wrap; gap: 5px 18px; }
  section { padding-block: 30px; border-bottom: 1px solid var(--line); }
  .controls { display: flex; align-items: end; flex-wrap: wrap; gap: 10px 16px; margin-block: 16px; }
  label { display: grid; gap: 4px; font-size: 13px; color: var(--quiet); }
  label.check { display: flex; align-items: center; gap: 7px; min-height: 34px; }
  select, input { accent-color: var(--accent); }
  select { min-height: 34px; border: 1px solid #aeb6a4; border-radius: 5px; padding: 4px 8px; background: #fdfcf7; color: var(--ink); font: inherit; }
  .inspection { overflow-x: auto; padding: 0 3px 10px; }
  article { margin: 15px 0 20px; }
  article > p { margin: 3px 0 10px; }
  .columns { display: grid; gap: 10px; grid-template-columns: repeat(3, max-content); }
  .card { min-width: 189px; padding: 9px; border: 1px solid var(--line); background: #fcfbf6; border-radius: 6px; }
  .card.after { border-color: #8b9e85; }
  .card h4 { margin: 0 0 6px; font-size: 14px; }
  .tier-row, .swatches { display: grid; grid-template-columns: repeat(3, 1fr); text-align: center; }
  .tier-row, .body, figcaption { font-size: 12px; color: var(--quiet); }
  .body { padding-top: 4px; }
  .swatches { grid-template-columns: repeat(3, max-content); background: var(--mat); border-radius: 4px; overflow: hidden; justify-content: center; }
  .sprite { display: block; background-repeat: no-repeat; box-shadow: inset -1px 0 #26362226; }
  .sprite:last-child { box-shadow: none; }
  .pixelated { image-rendering: pixelated; }
  .strips { min-width: 700px; display: grid; gap: 8px; margin-top: 10px; }
  .strip { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 5px; }
  figure { margin: 0; min-width: 0; }
  figure img { max-width: 100%; width: 100%; height: auto; display: block; border-radius: 4px; background: var(--mat); }
  .strip img { aspect-ratio: 5/3; object-fit: contain; }
  .crowd-pair { display: grid; gap: 12px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .crowd-pair img { aspect-ratio: 16/10; object-fit: contain; }
  .motion-list { display: grid; gap: 10px; }
  .motion-list img { width: min(100%, 1050px); }
  .tests { margin-top: 20px; }
  table { width: 100%; max-width: 700px; border-collapse: collapse; margin-top: 12px; font-variant-numeric: tabular-nums; }
  th, td { padding: 5px 8px; text-align: right; border-bottom: 1px solid var(--line); }
  th:first-child { text-align: left; }
  li { margin-block: 6px; }
  footer { padding-block: 16px 24px; }
  label[hidden] { display: none; }
  @media (max-width: 620px) { .crowd-pair { grid-template-columns: 1fr; } header { padding-block: 22px; } }
</style>
</head>
<body>
<header><div class="header-content">
  <h1>Tree-child rig review</h1>
  <p>Compare the original outfit and equipment designs with the game before and after the revision.</p>
  <nav aria-label="Review sections">
    <a href="#figures">Figures</a><a href="#gear">Gear</a><a href="#motion">Rig and skill poses</a><a href="#crowd">Crowd</a><a href="#checks">Checks</a>
  </nav>
</div></header>
<main>
<section id="figures">
  <h2>Figures by kind</h2>
  <p>The game columns use the same seeded portraits and wooden gear across the three tiers. Green and russet come from the trees. The original board uses its own portraits and three material makes.</p>
  <div class="controls">
    <label>Tree dye <select id="tree"><option value="0">Green fir</option><option value="1">Russet fir</option></select></label>
    <label>Scale <select id="cut"><option value="large">Large · 6×</option><option value="usual">Game scale · 1.4×</option><option value="crowd">Crowd cut · 1.4×</option></select></label>
    <label class="check" id="figure-mag-label" hidden><input type="checkbox" id="figure-mag"> Magnify 3×</label>
  </div>
  <p id="scale-note" aria-live="polite"></p>
  <div id="kit" class="inspection" tabindex="0" aria-label="Figure comparisons"></div>
</section>
<section id="gear">
  <h2>Equipment across upgrades</h2>
  <p>Wood, stone and iron are shown at tiers I, II and III. The game also supports keeping the same material while a merge changes the cut.</p>
  <div class="controls">
    <label>Display <select id="gear-cut"><option value="large">Large</option><option value="usual">Game scale · 1.4×</option><option value="crowd">Held in the crowd · 1.4×</option></select></label>
    <label>Tree dye <select id="gear-tree"><option value="0">Green fir</option><option value="1">Russet fir</option></select></label>
    <label class="check" id="gear-mag-label" hidden><input type="checkbox" id="gear-mag"> Magnify 3×</label>
  </div>
  <div id="shapes" class="inspection" tabindex="0" aria-label="Equipment comparisons"></div>
</section>
<section id="motion">
  <h2>Rig and skill poses</h2>
  <details class="tests">
    <summary>Run, hop, bow draw and swings</summary>
    <p>Four samples of the same rig cycle per body cut. Rows show the worker run, warrior run, archer draw, axe swing, mace swing and mage hop.</p>
    <div class="motion-list" id="rig-motion"></div>
  </details>
  <div class="controls"><label>Skill capture scale <select id="skill-cut"><option value="close">Close</option><option value="usual">Usual</option></select></label></div>
  <p>The strips are actual casts from the game. Guard riposte resolves on the contact tick, so its first samples share the earliest captured pose.</p>
  <div id="casts" class="inspection" tabindex="0" aria-label="Skill pose comparisons"></div>
</section>
<section id="crowd">
  <h2>160 tree children and 240 raiders</h2>
  <p>The same encounter and clock step in both game builds. Each starts with 160 tree children and 240 raiders.</p>
  <div class="controls">
    <label>Camera <select id="crowd-cut"><option value="usual">Closer</option><option value="wide" selected>Wide</option></select></label>
    <label>Moment <select id="crowd-moment"><option value="0">0.8 s</option><option value="1" selected>1.6 s</option><option value="2">2.4 s</option><option value="3">3.2 s</option></select></label>
  </div>
  <div id="battle" class="crowd-pair"></div>
</section>
<section id="checks">
  <h2>Checks</h2>
  <p>At game scale, the role cues are the broad cloth shapes and the gear silhouette. The bronze pins, shield boss, stone studs, fine edges and bowstring need a closer view.</p>
  <ul>
    <li>All 12 seeded heads checked across the five kinds and three tiers.</li>
    <li>Shared belt and cape paths checked at 24 samples through run, hop, axe swing, bow draw and mace swing.</li>
    <li>All bow tip pairs checked inside the staves. At full draw, both string segments and the arrow share the drawing hand.</li>
    <li>The two isolated crowd and ordinary switch-off boards and all three switch-off world lineup images match byte for byte.</li>
  </ul>
  ${timing ? `<p>Headless WebGL frame timings in milliseconds. Each paired trial drove ${Object.values(perf.before)[0].driven.n} frames after warmup. Merges and casualties are held for timing so all 160 children and 240 raiders stay in the scene.</p>
  <table><thead><tr><th rowspan="2" scope="col">Camera and trial</th><th colspan="2" scope="colgroup">Mean</th><th colspan="2" scope="colgroup">Median</th><th colspan="2" scope="colgroup">p95</th></tr>
  <tr><th>Before</th><th>After</th><th>Before</th><th>After</th><th>Before</th><th>After</th></tr></thead><tbody>${timing}</tbody></table>
  <p><a href="game-review/frame-cost.json">Full timing data</a></p>` : ''}
  <p>Original study pages <a href="class-upgrades.html">Outfits and equipment</a> · <a href="skills.html">Skill designs</a></p>
</section>
<footer>Midgard · Tree-child rig</footer>
</main>
<script>
const art = ${JSON.stringify(art)};
const names = { reference: 'Original design', before: 'Game before', after: 'Game after' };
const modes = ['reference', 'before', 'after'];
const tiers = ['I', 'II', 'III'];
const at = id => document.getElementById(id);
const pick = id => at(id).value;
const frame = (side, file) => '${source}/' + side + '-world/' + file;
const boardPath = file => '${source}/boards/' + file;
const escape = text => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
const board = (mode, plate, cut, tree) => art.boards[mode].find(item =>
  item.plate === plate && item.cut === (mode === 'reference' && plate === 'figures' && cut === 'crowd' ? 'usual' : cut) && item.tree === tree && item.enabled
);
const shot = (url, alt) => '<img loading="lazy" src="' + url + '" alt="' + escape(alt) + '">';
function tileScale(panel, cut, magnification, plate) {
  if (cut !== 'large') return magnification;
  const available = Math.max(720, at(panel).clientWidth);
  return Math.min(1, Math.floor((available - 90) / 9) / plate.stepX);
}
function sprite(plate, row, column, caption, magnification) {
  const width = plate.stepX * magnification, height = plate.stepY * magnification;
  const layout = [
    'width:' + width + 'px', 'height:' + height + 'px', 'background-image:url(' + boardPath(plate.file) + ')',
    'background-size:' + (plate.columns * width) + 'px ' + (plate.rows * height) + 'px',
    'background-position:' + (-column * width) + 'px ' + (-row * height) + 'px',
  ];
  return '<span class="sprite' + (magnification > 1 ? ' pixelated' : '') + '" role="img" aria-label="' + escape(caption) +
    '" title="' + escape(caption) + '" style="' + layout.join(';') + '"></span>';
}
const tierLabels = '<div class="tier-row">' + tiers.map(tier => '<span>' + tier + '</span>').join('') + '</div>';

function figures() {
  const cut = pick('cut'), tree = +pick('tree'), mag = cut !== 'large' && at('figure-mag').checked ? 3 : 1;
  at('figure-mag-label').hidden = cut === 'large';
  at('scale-note').textContent = {
    large: 'Full path rendering. Tier II wears a shoulder mantle, and tier III adds a longer fall behind the arm.',
    usual: 'Native game scale. A first-tier figure stands about 16 pixels tall.',
    crowd: 'Game silhouettes packed in up to seven fills at 1.4×. The original design is shown at the same scale.',
  }[cut];
  at('kit').innerHTML = art.kinds.map(([name, cue], row) =>
    '<article><h3>' + name + '</h3><p>' + cue + '</p><div class="columns">' +
    modes.map(mode => {
      const plate = board(mode, 'figures', cut, tree);
      const scale = tileScale('kit', cut, mag, plate);
      return '<div class="card ' + mode + '"><h4>' + names[mode] + '</h4>' + tierLabels +
        ['Male', 'Female'].map((body, index) => '<div class="body">' + body + '</div><div class="swatches">' +
          tiers.map((tier, col) => sprite(plate, row, col + index * 3, body + ' ' + name + ' · Tier ' + tier, scale)).join('') + '</div>').join('') +
        '</div>';
    }).join('') + '</div></article>'
  ).join('');
}

function equipment() {
  const cut = pick('gear-cut'), tree = +pick('gear-tree'), mag = cut !== 'large' && at('gear-mag').checked ? 3 : 1;
  at('gear-mag-label').hidden = cut === 'large';
  at('shapes').innerHTML = art.gear.map((name, row) =>
    '<article><h3>' + name + '</h3><div class="columns">' +
    modes.map(mode => {
      const plate = board(mode, 'gear', cut, tree);
      const scale = tileScale('shapes', cut, mag, plate);
      return '<div class="card ' + mode + '"><h4>' + names[mode] + '</h4>' + tierLabels + '<div class="swatches">' +
        tiers.map((tier, col) => sprite(plate, row, col, name + ' · Tier ' + tier, scale)).join('') + '</div></div>';
    }).join('') + '</div></article>'
  ).join('');
}

function casts() {
  const zoom = pick('skill-cut');
  at('casts').innerHTML = Object.entries(art.skills).map(([id, name]) => {
    const strips = ['before', 'after'].map(mode => {
      const description = art.world[mode].skills.find(clip => clip.zoom === zoom && clip.skill === id);
      let sampled = 0;
      return [description.tier, '<div><h4>' + names[mode] + '</h4><div class="strip">' + description.strip.map(({ file, t }, i) => {
        sampled = Math.max(sampled, t);
        return '<figure><a href="' + frame(mode, file) + '">' + shot(frame(mode, file), name + ' pose ' + (i + 1)) +
          '</a><figcaption>' + sampled.toFixed(2) + ' s</figcaption></figure>';
      }).join('') + '</div></div>'];
    });
    return '<article><h3>' + name + ' · Tier ' + tiers[strips[0][0] - 1] + '</h3><div class="strips">' +
      strips.map(([, strip]) => strip).join('') + '</div></article>';
  }).join('');
}

function crowd() {
  const zoom = pick('crowd-cut'), k = +pick('crowd-moment');
  at('battle').innerHTML = ['before', 'after'].map(mode => {
    const { file } = art.world[mode].crowd.find(frame => frame.on && frame.zoom === zoom && frame.k === k);
    return '<figure><a href="' + frame(mode, file) + '">' + shot(frame(mode, file), names[mode] + ' battle') +
      '</a><figcaption>' + names[mode] + '</figcaption></figure>';
  }).join('');
}

at('rig-motion').innerHTML = modes.map(mode => {
  const plate = board(mode, 'motion', 'large', 0);
  const url = boardPath(plate.file);
  return '<figure><a href="' + url + '">' + shot(url, names[mode] + ' rig motion snapshots') + '</a><figcaption>' + names[mode] + '</figcaption></figure>';
}).join('');
for (const [ids, render] of [
  [['cut', 'tree', 'figure-mag'], figures], [['gear-cut', 'gear-tree', 'gear-mag'], equipment],
  [['skill-cut'], casts], [['crowd-cut', 'crowd-moment'], crowd],
]) {
  for (const id of ids) at(id).addEventListener('change', render);
  render();
}
window.addEventListener('resize', () => { figures(); equipment(); });
</script>
</body>
</html>
`);
