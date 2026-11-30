// A first look: a new game left to itself for two minutes, with three tree children made by hand.
import { it } from 'vitest';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { makeSprout } from '../../packages/engine/src/sprouts';
import { playArea, inPlay } from '../../packages/engine/src/play-area';
import { pollutedShare } from '../../packages/engine/src/pollution';
import { sagaState, Saga } from '../../packages/engine/src/gate-seals';
import { point } from '../../packages/engine/src/geometry';

it('runs a new game for a while', () => {
  for (const seed of [5]) {
    const town = newOdinTown(seed), odin = odinOf(town)!, camp = town.world.camp(), area = playArea(town.world);
    console.log('seed', seed, 'entries', JSON.stringify(area.entries), 'land', area.land, 'shore', JSON.stringify(area.shore), 'sites', town.world.sites.map((s) => `${s.name}:${s.retired ? 'retired' : 'kept'}`).join(','));
    for (let i = 0; i < 3; ++i) makeSprout(town, 0, town.grid.nearestWalkable(point(camp.x + 1 + i, camp.y + 1)));
    const t0 = performance.now();
    for (let t = 0; t < 180 * 10; ++t) {
      town.advance(0.1);
      if (t % 100 === 99) {
        const raiders = town.beasts.filter((m) => m.raider && m.health > 0);
        const inside = raiders.filter((m) => inPlay(town.world, m.position)).length;
        console.log(`t=${((t + 1) / 10).toFixed(0)}s raiders ${raiders.length} (in play ${inside}) raids ${town.raidCount} kids ${town.folk.length - 1} odin ${(odin.health * 100).toFixed(0)}% L${odin.level} felled ${town.chronicle.monstersSlain} polluted ${(pollutedShare(town) * 100).toFixed(1)}% saga ${Saga[sagaState(town)]} odin at (${(odin.position.x - camp.x).toFixed(1)},${(odin.position.y - camp.y).toFixed(1)})`);
      }
      if (sagaState(town) === Saga.Fallen) { console.log('Odin fell at', (t / 10).toFixed(1)); break; }
    }
    console.log('ms per 0.1s tick', ((performance.now() - t0) / 1800).toFixed(3));
  }
});
