// How raiders hold their mark in a fight: `node studies/scale-raids/run.mjs engage`.
// A ring of stand-ins by the seat meets a mixed group (swarm, plain, brutes, spitters). Per monster in contact it
// counts mark changes, the side it faces flipping (the screen's left and right: the sign of dx - dy toward its mark),
// and how far it is shoved each tick while planted; per spitter, how often it turns between closing in and backing off.
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { add, distance, point, rotated } from '../../packages/engine/src/geometry';
import { meleeContact } from '../../packages/engine/src/monster-engagement';
import type { Monster } from '../../packages/engine/src/person';
import { addRaider, addStandIn, firstPlace, keepStandIns, ring, settlement } from './stand-ins';

const dt = 0.1;
function trial(seed: number) {
  const { town, camp } = settlement(seed, 96, true),
    gate = firstPlace(town);
  ring(town, camp.center, 12, 3, (at) => addStandIn(town, at));
  const ranks = [
    ...Array<MonsterRank>(16).fill(MonsterRank.Swarmer),
    ...Array<MonsterRank>(4).fill(MonsterRank.Grunt),
    ...Array<MonsterRank>(3).fill(MonsterRank.Brute),
    ...Array<MonsterRank>(6).fill(MonsterRank.Spitter),
  ];
  ranks.forEach((rank, i) => addRaider(town, gate, add(camp.center, rotated(point(8 + (i % 3), 0), 0.4 + i * 0.05)), camp, rank));
  const melee = { planted: 0, switches: 0, flips: 0, shove: 0, shoves: 0, swings: 0, turned: 0 },
    swung = new Map<Monster, { at: number; mark: number; side: number }>(),
    spit = { ticks: 0, turns: 0, bites: 0, inReach: 0 },
    last = new Map<Monster, { mark: number; side: number; x: number; y: number; gap: number; way: number }>();
  for (let t = 0; t < 30 / dt; ++t) {
    keepStandIns(town);
    town.advance(dt);
    for (const m of town.beasts) {
      if (m.health <= 0) continue;
      const before = last.get(m);
      if (m.rank === MonsterRank.Spitter) {
        const mark = town.folk.filter((p) => p.health > 0 && p.downedAt < 0).sort((a, b) => distance(a.position, m.position) - distance(b.position, m.position))[0];
        if (!mark) continue;
        // Its own step along the line from its mark: out (+1), in (-1), or standing (0).
        const gap = distance(mark.position, m.position),
          step = before ? ((m.position.x - before.x) * (m.position.x - mark.position.x) + (m.position.y - before.y) * (m.position.y - mark.position.y)) / Math.max(gap, 0.01) : 0,
          way = Math.abs(step) < 0.01 ? 0 : Math.sign(step);
        ++spit.ticks;
        if (gap <= 4.5) ++spit.inReach;
        if (before && way && before.way && way !== before.way) ++spit.turns;
        last.set(m, { mark: mark.id, side: 0, x: m.position.x, y: m.position.y, gap, way: way || before?.way || 0 });
        continue;
      }
      const held = meleeContact(m);
      // The side its blows are drawn facing: a turn between two blows on the same mark is a jerk left and right.
      if (held && m.swingHeading && m.swingAt !== swung.get(m)?.at) {
        const lean = m.swingHeading.x - m.swingHeading.y,
          side = Math.abs(lean) > 2 / 32 ? Math.sign(lean) : 0,
          was = swung.get(m);
        ++melee.swings;
        if (was && was.mark === held.id && side && was.side && side !== was.side) ++melee.turned;
        swung.set(m, { at: m.swingAt, mark: held.id, side: side || was?.side || 0 });
      }
      if (!held) {
        last.delete(m);
        continue;
      }
      // The renderer turns a striking figure only past this much of a lean (2 / tileHalfWidth).
      const lean = held.position.x - m.position.x - (held.position.y - m.position.y),
        side = Math.abs(lean) > 2 / 32 ? Math.sign(lean) : 0;
      ++melee.planted;
      if (before) {
        if (before.mark !== held.id) ++melee.switches;
        else if (side && before.side && side !== before.side) ++melee.flips;
        melee.shove += Math.hypot(m.position.x - before.x, m.position.y - before.y);
        ++melee.shoves;
      }
      last.set(m, { mark: held.id, side: side || before?.side || 0, x: m.position.x, y: m.position.y, gap: 0, way: 0 });
    }
  }
  const seconds = (n: number) => n * dt;
  console.log(
    `seed ${seed}: planted ${seconds(melee.planted).toFixed(0)} monster-s, mark changes ${(melee.switches / seconds(melee.planted)).toFixed(3)}/s, ` +
      `side flips ${(melee.flips / seconds(melee.planted)).toFixed(3)}/s, shove ${(melee.shove / Math.max(1, melee.shoves)).toFixed(4)} tiles/tick, blows turned ${melee.turned}/${melee.swings}; ` +
      `spitters ${seconds(spit.ticks).toFixed(0)} s, in reach ${((100 * spit.inReach) / Math.max(1, spit.ticks)).toFixed(0)}%, turns ${(spit.turns / Math.max(1, seconds(spit.ticks))).toFixed(3)}/s`,
  );
}
for (const seed of [5, 11, 42]) trial(seed);
