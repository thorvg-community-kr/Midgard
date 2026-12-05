// When a dash strikes: a boss's charge and lunge against a staged line of thirty tree children with the sensible player
// (Odin steps out of every mark), and the raiders' Charge and Pounce. For every hit: how far the struck stood from the
// dashing body at that tick, and how long after the run began.
//   node studies/skill-timing/run.mjs dash [seconds] [--seed=5]
import { CombatCue } from '../../packages/engine/src/combat-events';
import { bossName, isBoss, sendBoss } from '../../packages/engine/src/boss-raids';
import { insideShape, liveMarks, markRules, waysOut } from '../../packages/engine/src/danger-marks';
import { setExperiments, experimentDefaults } from '../../packages/engine/src/experiments';
import { beyond } from '../../packages/engine/src/gate-progression';
import { distance, point } from '../../packages/engine/src/geometry';
import { newOdinTown, odinOf, walkOdin } from '../../packages/engine/src/odin-player';
import { inPlay } from '../../packages/engine/src/play-area';
import { setInvasionDials } from '../../packages/engine/src/raid-progression';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import * as patterns from '../../packages/engine/src/boss-patterns';

const args = process.argv.slice(2),
  seconds = Number(args.find((a) => /^\d+$/.test(a)) ?? 120),
  seed = Number(args.find((a) => a.startsWith('--seed='))?.slice(7) ?? 5);
setExperiments({ ...experimentDefaults(), bosses: true, steps: true, odinSkills: false });
setInvasionDials({ stream: false });
const kinds = ['warrior', 'archer', 'mage', 'warrior', 'worker'] as const;
const pct = (a: number[], q: number) => (a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(q * a.length))] : NaN);

function run(slot: number) {
  markRules.step = !args.includes('--stand');
  const town = newOdinTown(seed), odin = odinOf(town)!, home = { ...odin.position };
  for (let i = 0; i < 30; ++i)
    makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(home.x - 1.5 + (i % 6) * 0.6, home.y - 1.5 + Math.floor(i / 6) * 0.6)), kinds[i % kinds.length]);
  town.time += 600;
  sendBoss(town, beyond, slot);
  const boss = town.beasts.find(isBoss)!;
  for (const [dx, dy] of [[6, 0], [0, 6], [-6, 0], [0, -6]]) {
    const at = town.grid.nearestWalkable(point(home.x + dx, home.y + dy));
    if (inPlay(town.world, at)) { boss.position = at; break; }
  }
  boss.path = [];
  boss.vigor = boss.health = 1e6;
  const dists: number[] = [], after: number[] = [], dashes: string[] = [];
  let seenBlow = town.nextBlow, last = -1n, dashStart = -1, dashLen = 0, dashes0 = 0;
  for (let t = 0; t < seconds * 60; ++t) {
    odin.health = Math.max(odin.health, 0.6);
    for (const p of town.folk) p.health = Math.max(p.health, 0.5);
    const was = patterns.patternStateOf(boss)?.dash;
    town.advance(1 / 60);
    const dash = patterns.patternStateOf(boss)?.dash ?? was;
    if (dash && dash.start !== dashStart) { dashStart = dash.start; dashLen = distance(dash.from, dash.to); ++dashes0; dashes.push(dashLen.toFixed(1)); }
    for (const b of town.blows) {
      if (b.serial < seenBlow || !b.onPerson) continue;
      if (dashStart >= 0 && town.time - dashStart < 0.6) {
        dists.push(distance(b.to, boss.position));
        after.push(town.time - dashStart);
      }
    }
    seenBlow = town.nextBlow;
    for (const e of town.events) { if (e.serial > last) last = e.serial; void CombatCue; }
    const marks = liveMarks(town, town.time), mine = marks.find((m) => insideShape(m.shape, odin.position, 0.3));
    if (mine) {
      const goal = waysOut(mine.shape, odin.position, 0.9).find((w) => town.grid.walkable(w));
      if (goal && !(odin.path.length && distance(odin.path.at(-1)!, goal) < 0.5)) walkOdin(town, goal);
    }
  }
  const tally = (patterns as { releaseTally?: { released: number; full: number } }).releaseTally;
  return { name: bossName(town, boss), dists, after, dashes0, dashes, tally: tally ? { ...tally } : null };
}
if (args.includes('--no-release') && 'releaseRules' in patterns) (patterns as never as { releaseRules: { on: boolean } }).releaseRules.on = false;
for (const slot of [0, 1, 2, 3, 4, 5]) {
  const tally = (patterns as { releaseTally?: { released: number; full: number } }).releaseTally;
  if (tally) tally.released = tally.full = 0;
  const r = run(slot);
  if (!r.dashes0) continue;
  console.log(`${r.name}: ${r.dashes0} dashes (lengths ${r.dashes.join(' ')}), ${r.dists.length} hits; struck at body distance median ${pct(r.dists, 0.5).toFixed(2)} max ${pct(r.dists, 1).toFixed(2)}; after run start median ${(pct(r.after, 0.5) * 1000).toFixed(0)} ms max ${(pct(r.after, 1) * 1000).toFixed(0)} ms` +
    (r.tally ? `; released early ${r.tally.released}, full ${r.tally.full}` : ''));
}
