// Each boss's patterns against a staged line: Odin and thirty tree children of every kind, the stream off, the boss set
// down six tiles off and kept alive. For every pattern: how often it came, how many of Odin's stood in its marks when they
// landed, and whether Odin was caught; with the sensible player (Odin walks out of every mark, then Act on the boss) and
// the tree children stepping out, against neither.
//   node studies/defence/run.mjs ../boss-patterns/judge [seconds] [--seed=5]
import { CombatCue } from '../../packages/engine/src/combat-events';
import { bossName, isBoss, sendBoss } from '../../packages/engine/src/boss-raids';
import { insideShape, liveMarks, markRules, round, waysOut } from '../../packages/engine/src/danger-marks';
import { setExperiments, experimentDefaults } from '../../packages/engine/src/experiments';
import { beyond } from '../../packages/engine/src/gate-progression';
import { point } from '../../packages/engine/src/geometry';
import { newOdinTown, odinOf, walkOdin } from '../../packages/engine/src/odin-player';
import { inPlay } from '../../packages/engine/src/play-area';
import { setInvasionDials } from '../../packages/engine/src/raid-progression';
import { isSprout, makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { summonerOf } from '../../packages/engine/src/boss-patterns';

const args = process.argv.slice(2),
  seconds = Number(args.find((a) => /^\d+$/.test(a)) ?? 100),
  seed = Number(args.find((a) => a.startsWith('--seed='))?.slice(7) ?? 5);
setExperiments({ ...experimentDefaults(), bosses: true, steps: true, odinSkills: false });
setInvasionDials({ stream: false });
const kinds = ['warrior', 'archer', 'mage', 'breaker', 'worker'] as const;

function run(slot: number, sensible: boolean, share = 1) {
  markRules.step = sensible;
  const town = newOdinTown(seed), odin = odinOf(town)!, home = { ...odin.position };
  for (let i = 0; i < 30; ++i) {
    const at = town.grid.nearestWalkable(point(home.x - 1.5 + (i % 6) * 0.6, home.y - 1.5 + Math.floor(i / 6) * 0.6));
    makeSprout(town, TreeSpecies.GreenFir, at, kinds[i % kinds.length]);
  }
  town.time += 600;
  sendBoss(town, beyond, slot);
  const boss = town.beasts.find(isBoss)!;
  let spot = home;
  for (const [dx, dy] of [[6, 0], [0, 6], [-6, 0], [0, -6], [4, 4], [-4, -4]]) {
    const at = town.grid.nearestWalkable(point(home.x + dx, home.y + dy));
    if (inPlay(town.world, at)) { spot = at; break; }
  }
  boss.position = spot;
  boss.path = [];
  boss.vigor = 1e6;
  boss.health = boss.vigor * share;
  const kids0 = town.folk.filter((p) => isSprout(p) && p.health > 0).length;
  const seen = new Map<string, { n: number; caught: number; odin: number }>();
  let last = -1n, summoned = 0;
  const causes = new Map<string, number>();
  for (let t = 0; t < seconds * 10; ++t) {
    // Odin is kept standing (his own fall would stop the world); what the patterns take of him is counted instead.
    odin.health = Math.max(odin.health, 0.6);
    town.advance(0.1);
    for (const e of town.events) {
      if (e.serial <= last) continue;
      last = e.serial;
      if (e.cue === CombatCue.SproutLost) causes.set(e.text, (causes.get(e.text) ?? 0) + 1);
      if (e.cue !== CombatCue.Slam || (e.creature !== boss.id && !e.text.startsWith('boss:'))) continue;
      const name = e.text ? e.text.slice(5) : 'slam', shape = e.mark ?? round(e.position, e.radius);
      const row = seen.get(name) ?? { n: 0, caught: 0, odin: 0 };
      ++row.n;
      if (!['graves', 'pull'].includes(name)) {
        row.caught += town.folk.filter((p) => p.health > 0 && p !== odin && insideShape(shape, p.position)).length;
        if (insideShape(shape, odin.position)) ++row.odin;
      }
      seen.set(name, row);
    }
    summoned = Math.max(summoned, town.beasts.filter((m) => m.health > 0 && summonerOf(m) === boss.id).length);
    if (!sensible) continue;
    const marks = liveMarks(town, town.time), mine = marks.find((m) => insideShape(m.shape, odin.position, 0.3));
    if (mine) {
      const ways = waysOut(mine.shape, odin.position, 0.9), goal = ways.find((w) => town.grid.walkable(w) && !marks.some((m) => insideShape(m.shape, w, 0.2)));
      if (goal && !(odin.path.length && Math.hypot(odin.path.at(-1)!.x - goal.x, odin.path.at(-1)!.y - goal.y) < 0.5)) walkOdin(town, goal);
    } else if (!odin.moving() && t % 5 === 0) {
      // Between patterns the player keeps Odin a few tiles off the boss, behind his line, out of its bite.
      const gap = Math.hypot(odin.position.x - boss.position.x, odin.position.y - boss.position.y);
      if (gap < 2.6) {
        const a = Math.atan2(odin.position.y - boss.position.y, odin.position.x - boss.position.x);
        walkOdin(town, town.grid.nearestWalkable(point(boss.position.x + Math.cos(a) * 4, boss.position.y + Math.sin(a) * 4)));
      }
    }
  }
  const kids = town.folk.filter((p) => isSprout(p) && p.health > 0).length;
  return { name: bossName(town, boss), causes, seen, lost: kids0 - kids, odin: odin.health, summoned };
}
for (const [slot, share] of [[0, 1], [1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [5, 0.3]] as const) {
  for (const sensible of [true, false]) {
    const r = run(slot, sensible, share);
    const rows = [...r.seen.entries()].map(([k, v]) => `${k} ${v.n}x (${(v.caught / Math.max(1, v.n)).toFixed(1)} caught, Odin ${v.odin})`);
    console.log(`${r.name}${share < 1 ? ' (at 30%)' : ''} ${sensible ? 'answered' : 'unanswered'}: ${rows.join('; ')} | ${r.lost} of 30 lost (${[...r.causes].map(([k, v]) => `${k} ${v}`).join(', ')})${r.summoned ? `, ${r.summoned} raised` : ''}`);
  }
}
