// A place of the thought attacked by stand-in tree children: how many it pours out, how many units it costs and
// whether it is purified. `node studies/scale-raids/run.mjs siege`
import { isSprout } from '../../packages/engine/src/sprouts';
import { dungeonChallenge, dungeonStatus } from '../../packages/engine/src/dungeon-siege';
import { gateOrder } from '../../packages/engine/src/gate-progression';
import { monsterEntrance } from '../../packages/engine/src/town-monsters';
import { add, point } from '../../packages/engine/src/geometry';
import { odinOf } from '../../packages/engine/src/odin-identity';
import { addStandIn, keepStandIns, ring, settlement } from './stand-ins';

function run(units: number, tier: number) {
  const { town } = settlement(5, 96, true);
  const gate = gateOrder(town)[tier - 1],
    site = town.map().dungeons()[gate],
    mouth = town.grid.nearestWalkable(monsterEntrance(site));
  site.discovered = true;
  town.open[gate] = 1;
  ring(town, add(mouth, point(0, 3)), units, 3.5, (at) => addStandIn(town, at));
  const ids = town.folk.filter(isSprout).map((p) => p.id),
    challenge = dungeonChallenge(town, gate);
  let poured = 0, known = new Set(town.beasts.map((m) => m.id)), seconds = 0, breached = -1;
  town.orderAttackDungeon(ids, gate);
  for (; seconds < 900; seconds += 0.1) {
    keepStandIns(town);
    const odin = odinOf(town);
    if (odin) odin.health = 1;
    town.advance(0.1);
    town.folk = town.folk.filter((p) => !isSprout(p) || (p.health > 0 && p.downedAt < 0));
    for (const m of town.beasts) if (m.lair === gate && !known.has(m.id)) { known.add(m.id); ++poured; }
    const status = dungeonStatus(town, gate);
    if (breached < 0 && status.phase !== 'standing') breached = seconds;
    if (status.phase === 'sealed' || !town.folk.some(isSprout)) break;
    // Whoever has no order left goes for what still stands at the mouth.
    if (Math.round(seconds * 10) % 20 === 0 && status.phase === 'standing')
      town.orderAttackDungeon(town.folk.filter((p) => isSprout(p) && !p.ordered).map((p) => p.id), gate);
  }
  const left = town.folk.filter(isSprout).length, status = dungeonStatus(town, gate);
  console.log(
    `tier ${tier} (asks ${challenge.children}) | ${String(units).padStart(3)} units | poured out ${String(poured).padStart(3)} | ` +
      `breached ${breached < 0 ? 'never' : `${Math.round(breached)} s`} | ${status.phase === 'sealed' ? `purified in ${Math.round(seconds)} s` : `not purified (${status.phase})`} | ` +
      `lost ${units - left}`,
  );
}
for (const units of [30, 40, 60, 100]) run(units, 1);
for (const units of [55, 70]) run(units, 2);
for (const units of [70]) run(units, 3);
for (const units of [100]) run(units, 5);
for (const units of [145]) run(units, 8);
