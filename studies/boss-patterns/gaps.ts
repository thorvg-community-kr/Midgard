// How often the day-2 boss (the Fragment of Ymir, slot 0) attacks: staged as judge.ts stages it, kept alive at a share of
// its health, Odin standing within reach. Prints each attack (pattern, start, end) and the gaps from one's end to the
// next's start, for phase one (full health) and phase two (40%).
//   node studies/defence/run.mjs ../boss-patterns/gaps [seconds] [--slot=0]
import { isBoss, sendBoss } from '../../packages/engine/src/boss-raids';
import { patternStateOf } from '../../packages/engine/src/boss-patterns';
import { setExperiments, experimentDefaults } from '../../packages/engine/src/experiments';
import { beyond } from '../../packages/engine/src/gate-progression';
import { point } from '../../packages/engine/src/geometry';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { inPlay } from '../../packages/engine/src/play-area';
import { setInvasionDials } from '../../packages/engine/src/raid-progression';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { markRules } from '../../packages/engine/src/danger-marks';

const args = process.argv.slice(2),
  seconds = Number(args.find((a) => /^\d+$/.test(a)) ?? 120),
  slot = Number(args.find((a) => a.startsWith('--slot='))?.slice(7) ?? 0);
setExperiments({ ...experimentDefaults(), bosses: true, steps: true, odinSkills: false });
setInvasionDials({ stream: false });
markRules.step = false;
for (const share of [1, 0.4]) {
  const town = newOdinTown(5), odin = odinOf(town)!, home = { ...odin.position };
  for (let i = 0; i < 20; ++i)
    makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(home.x - 1.5 + (i % 5) * 0.6, home.y - 1.5 + Math.floor(i / 5) * 0.6)), (['warrior', 'archer', 'mage', 'breaker'] as const)[i % 4]);
  town.time += 600;
  sendBoss(town, beyond, slot);
  const boss = town.beasts.find(isBoss)!;
  for (const [dx, dy] of [[4, 0], [0, 4], [-4, 0], [0, -4]]) {
    const at = town.grid.nearestWalkable(point(home.x + dx, home.y + dy));
    if (inPlay(town.world, at)) { boss.position = at; break; }
  }
  boss.path = [];
  boss.vigor = 1e6;
  boss.health = boss.vigor * share;
  const attacks: { id: string; start: number; end: number }[] = [];
  let busy = false;
  const t0 = town.time;
  for (let t = 0; t < seconds * 60; ++t) {
    odin.health = Math.max(odin.health, 0.6);
    for (const p of town.folk) p.health = Math.max(p.health, 0.5);
    boss.health = Math.max(boss.health, boss.vigor * share * 0.99);
    town.advance(1 / 60);
    const s = patternStateOf(boss);
    if (!s) continue;
    if (process.env.DEBUG && t % 120 === 0) console.log(t / 60, s.pattern, s.steps.length, s.strikes.map((k) => k.lands.toFixed(1) + k.pattern), s.rootUntil.toFixed(1), !!s.dash, town.time.toFixed(1), s.next.toFixed(1), boss.position, odin.position);
    const now = !!s.steps.length || !!s.strikes.length || town.time < s.rootUntil || !!s.dash;
    if (now && !busy) attacks.push({ id: s.pattern ?? '?', start: town.time - t0, end: -1 });
    if (!now && busy) attacks.at(-1)!.end = town.time - t0;
    busy = now;
  }
  const gaps = attacks.slice(1).map((a, i) => a.start - attacks[i].end).filter((g) => attacks[0].end >= 0);
  console.log(`phase ${share < 0.5 ? 2 : 1}: ${attacks.length} attacks in ${seconds} s (${(attacks.length * 60 / seconds).toFixed(1)} a minute)`);
  console.log('  ' + attacks.map((a) => `${a.id} ${a.start.toFixed(1)}-${a.end.toFixed(1)}`).join(', '));
  console.log(`  gaps end->start: min ${Math.min(...gaps).toFixed(2)} s, mean ${(gaps.reduce((a, b) => a + b, 0) / gaps.length).toFixed(2)} s; start->start mean ${((attacks.at(-1)!.start - attacks[0].start) / Math.max(1, attacks.length - 1)).toFixed(2)} s`);
}
