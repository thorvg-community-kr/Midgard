// How the horde walks in on Ymir's brow, with the scripted player of `studies/play` over fifteen minutes: where raiders
// walk (sampled for the first three minutes, for `draw-march.py`), raiders with a way to walk standing still more
// than five seconds with none of Odin's within two tiles, tree children standing still more than five seconds with a path to walk, and the
// spread across the way (in tiles, the middle 80% of where raiders cross the rim at the gate) and how many abreast.
// `node studies/defence/run.mjs ../arena/march 5 11 42 [--minutes=15] [--out=DIR]`
import { mkdirSync, writeFileSync } from 'node:fs';
import { setExperiments, experimentDefaults } from '../../packages/engine/src/experiments';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { inPlay, playArea } from '../../packages/engine/src/play-area';
import { isSprout } from '../../packages/engine/src/sprouts';
import { Activity } from '../../packages/engine/src/person';
import { commands, startPlay } from '../play/player';

const args = process.argv.slice(2),
  flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1],
  seeds = args.filter((a) => /^\d+$/.test(a)).map(Number),
  minutes = Number(flag('minutes') ?? 15),
  out = flag('out') ?? 'artifacts/refactor/brow-way/march',
  dt = 0.1;
setExperiments({ ...experimentDefaults(), arena: true });
mkdirSync(out, { recursive: true });
for (const seed of seeds.length ? seeds : [5, 11, 42]) {
  const town = newOdinTown(seed), app = commands(town), play = startPlay(town, app), area = playArea(town.world), way = area.entries[area.way];
  const still = new Map<number, { x: number; y: number; since: number; told: boolean }>(), trail: [number, number][] = [];
  const crossed = new Set<number>(), laterals: number[] = [], abreast: number[] = [];
  let stuckRaiders = 0, stuckChildren = 0, atRim = 0;
  const why = new Map<string, number>();
  // Across the way: perpendicular to the line from the gate to the mouth.
  const ax = way.mouth.x - way.gate.x, ay = way.mouth.y - way.gate.y, al = Math.hypot(ax, ay) || 1, nx = -ay / al, ny = ax / al;
  const steps = Math.round((minutes * 60) / dt);
  for (let t = 1; t <= steps; ++t) {
    town.advance(dt);
    app.dispatchWork();
    play.step(dt);
    if (t % 5) continue;
    const now = town.time;
    let wave = 0;
    for (const m of town.beasts) {
      if (!m.raider || m.health <= 0) continue;
      if (t * dt < 180 && t % 5 === 0) trail.push([+m.position.x.toFixed(2), +m.position.y.toFixed(2)]);
      // Crossing the rim at the gate: within three tiles of it, coming into play.
      if (!crossed.has(m.id) && inPlay(town.world, m.position) && Math.hypot(m.position.x - way.gate.x, m.position.y - way.gate.y) < 4) {
        crossed.add(m.id);
        laterals.push((m.position.x - way.gate.x) * nx + (m.position.y - way.gate.y) * ny);
      }
      if (Math.hypot(m.position.x - way.gate.x, m.position.y - way.gate.y) < 2.5) ++wave;
      // Stuck: a raider with a way to walk that has not moved, and none of Odin's near (tearing at a wall is not stuck).
      const s = still.get(m.id), busy = !m.path.length || town.folk.some((p) => p.health > 0 && Math.hypot(p.position.x - m.position.x, p.position.y - m.position.y) < 2);
      if (!s || Math.hypot(s.x - m.position.x, s.y - m.position.y) > 0.3 || busy) still.set(m.id, { x: m.position.x, y: m.position.y, since: now, told: false });
      else if (!s.told && now - s.since > 5) { s.told = true; ++stuckRaiders; }
    }
    if (wave) abreast.push(wave);
    for (const p of town.folk) {
      if (!isSprout(p) || p.health <= 0 || !p.path.length) continue;
      const key = -1 - p.id, s = still.get(key);
      if (!s || Math.hypot(s.x - p.position.x, s.y - p.position.y) > 0.3) still.set(key, { x: p.position.x, y: p.position.y, since: now, told: false });
      else if (!s.told && now - s.since > 5) {
        s.told = true; ++stuckChildren;
        // What it was about and what stood near: its activity, and a building, a site or Odin within two tiles.
        const near = town.placed.some((b) => Math.hypot(b.center.x - p.position.x, b.center.y - p.position.y) < 2.5) ? 'by a building'
          : Math.hypot(odinOf(town)!.position.x - p.position.x, odinOf(town)!.position.y - p.position.y) < 3 ? 'by Odin' : 'in the open';
        const key = `${Activity[p.activity]} ${near}`;
        why.set(key, (why.get(key) ?? 0) + 1);
        // At the range's edge: ground out of play within a tile and a half.
        if ([[1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]].some(([dx, dy]) => !inPlay(town.world, { x: p.position.x + dx, y: p.position.y + dy }))) ++atRim;
      }
    }
  }
  play.finish();
  laterals.sort((a, b) => a - b);
  const spread = laterals.length ? laterals[Math.floor(laterals.length * 0.9)] - laterals[Math.floor(laterals.length * 0.1)] : 0;
  abreast.sort((a, b) => a - b);
  const result = {
    seed, felled: town.chronicle.monstersSlain, stuckRaiders, stuckChildren, atRim, crossed: laterals.length,
    spread: +spread.toFixed(1), abreastMedian: abreast[Math.floor(abreast.length / 2)] ?? 0, gate: way.gate, mouth: way.mouth,
    why: [...why].sort((a, b) => b[1] - a[1]).slice(0, 6),
  };
  writeFileSync(`${out}/march-${seed}.json`, JSON.stringify({ ...result, trail }));
  console.log(JSON.stringify(result));
}
