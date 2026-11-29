// Plays a tree-born game headless on seeds and writes the minute logs.
// `node studies/play/run.mjs [seed ...] [--minutes=N] [--lazy] [--out=dir] [--probe=minute]`; `--lazy` builds no
// tower, orders one weapon and keeps the starting share (the player who ignores towers and weapons).
import { writeFileSync, mkdirSync } from 'node:fs';
import { Product, Structure } from '../../packages/engine/src/building-catalog';
import { Activity } from '../../packages/engine/src/person';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { isSprout } from '../../packages/engine/src/sprouts';
import { heldGear } from '../../packages/engine/src/sprout-gear';
import { scoutPoint, unsourcedMaterial } from '../../packages/engine/src/settlement-progression';
import { isPlayerBuilding } from '../../packages/engine/src/faction';
import type { Town } from '../../packages/engine/src/town';
import { commands, startPlay } from './player';

const args = process.argv.slice(2),
  flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1],
  seeds = args.filter((a) => !a.startsWith('--')).map(Number),
  minutes = Number(flag('minutes') ?? 40),
  lazy = args.includes('--lazy'),
  outDir = flag('out') ?? 'artifacts/refactor/opus-play/logs';
const dt = 0.1;

function playSeed(seed: number) {
  const town = newOdinTown(seed),
    app = commands(town),
    play = startPlay(town, app, lazy),
    begun = town.time;
  for (let t = 0; t < Math.round((minutes * 60) / dt); ++t) {
    town.advance(dt);
    app.dispatchWork();
    if (!play.step(dt)) break;
    if (flag('probe') && Math.abs(town.time - begun - Number(flag('probe')) * 60) < dt / 2) probe(town);
  }
  play.finish();
  return { ...play, behaviour: town.behaviour.tally };
}
function probe(town: Town): void {
  const site = town.placed.find((b) => isPlayerBuilding(b) && !b.built());
  console.log('probe', site && Structure[site.kind], site && unsourcedMaterial(town, site), site && town.resourceNearby(site.center, 300, Product.Stone), site && scoutPoint(town, site.center), site?.center);
  for (const p of town.folk.filter((q) => isSprout(q) && !town.band.has(q.id)))
    console.log(p.id, Activity[p.activity], Activity[p.task], 'held', heldGear(p).map((i) => i.id).join('+'), 'auto', p.autoMode, 'until', +(p.until - town.time).toFixed(1), 'carry', p.carrying, Product[p.carriedProduct]);
}
mkdirSync(outDir, { recursive: true });
for (const seed of seeds.length ? seeds : [5, 11, 42]) {
  const started = Date.now(),
    { log, marks, tally, behaviour, quiet } = playSeed(seed),
    name = `seed-${seed}${lazy ? '-lazy' : ''}`;
  const summary = `seed ${seed}${lazy ? ' (lazy)' : ''}: ${Object.entries(marks).map(([k, v]) => `${k} ${v}m`).join(', ')}; lost ${tally.lost}; quiet longest ${quiet.longest.toFixed(0)} s (at ${quiet.longestAt.toFixed(1)}m), total ${quiet.total.toFixed(0)} s, over 30 s ${quiet.over30}; seat lowest ${tally.seatLowest}%; behaviour ${JSON.stringify(behaviour)}; ${((Date.now() - started) / 1000).toFixed(0)} s`;
  writeFileSync(`${outDir}/${name}.log`, [summary, ...log].join('\n') + '\n');
  console.log(summary);
}
