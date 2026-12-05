// A raider's shot or blow hurts only who is there when it lands (`foe-strikes.ts`): one who steps aside takes nothing.
import { describe, expect, it } from 'vitest';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { beyond } from '../../packages/engine/src/gate-progression';
import { point } from '../../packages/engine/src/geometry';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { makeSprout } from '../../packages/engine/src/sprouts';
import { lairBreed, sendRanks } from '../../packages/engine/src/town-monsters';
import { beginFoeBlow, landFoeShots, looseFoeShot, stepFoeBlow } from '../../packages/engine/src/foe-strikes';
import { unitsMoved } from '../../packages/engine/src/nearby-units';

function stage(rank: MonsterRank, gap: number) {
  const town = newOdinTown(5),
    odin = odinOf(town)!,
    at = town.grid.nearestWalkable(point(odin.position.x + 4, odin.position.y)),
    child = makeSprout(town, 0, at, 'worker'),
    beast = sendRanks(town, beyond, [rank])[0];
  beast.position = point(at.x - gap, at.y);
  unitsMoved(town);
  return { town, child, beast, breed: lairBreed(town.world, beast), at };
}
const later = (town: { time: number }, seconds: number) => void (town.time += seconds);

describe("a raider's", () => {
  it('shot hurts one who stands and misses one who steps two tiles aside', () => {
    for (const steps of [false, true]) {
      const { town, child, beast, breed, at } = stage(MonsterRank.Spitter, 3);
      looseFoeShot(town, beast, child, breed, 1);
      if (steps) child.position = point(at.x, at.y + 2);
      unitsMoved(town);
      later(town, 1);
      landFoeShots(town);
      if (steps) expect(child.health).toBe(1);
      else expect(child.health).toBeLessThan(1);
    }
  });
  it('blow misses a mark that steps out of reach during its wind-up', () => {
    const { town, child, beast, breed, at } = stage(MonsterRank.Grunt, 0.4);
    beginFoeBlow(town, beast, child, breed, 1);
    expect(stepFoeBlow(town, beast)).toBe(true);
    child.position = point(at.x + 1.5, at.y);
    unitsMoved(town);
    later(town, 0.5);
    stepFoeBlow(town, beast);
    expect(child.health).toBe(1);
  });
});

describe("our side's arrow", () => {
  it('takes nobody where its raider was moved aside, and still hits a raider walking steadily', async () => {
    const { looseShot, landShots, noteMotion } = await import('../../packages/engine/src/swing');
    const { landWhereGoing } = await import('../../packages/engine/src/town-tick');
    for (const walks of [false, true]) {
      const town = newOdinTown(5),
        odin = odinOf(town)!,
        at = town.grid.nearestWalkable(point(odin.position.x + 4, odin.position.y)),
        archer = makeSprout(town, 0, at, 'archer'),
        beast = sendRanks(town, beyond, [MonsterRank.Grunt])[0];
      beast.position = point(at.x + 3, at.y);
      beast.health = 100;
      // Walking at one tile a second across the shot's way, measured as the engine measures it.
      for (let i = 0; i < 30; ++i) {
        if (walks) beast.position = point(beast.position.x, beast.position.y + 1 / 60);
        town.time += 1 / 60;
        noteMotion(town);
      }
      looseShot(town, archer, beast);
      for (let i = 0; i < 60; ++i) {
        beast.position = walks ? point(beast.position.x, beast.position.y + 1 / 60) : i === 0 ? point(at.x + 3, at.y + 2) : beast.position;
        town.time += 1 / 60;
        unitsMoved(town);
        landShots(town, landWhereGoing(town));
      }
      if (walks) expect(beast.health).toBeLessThan(100);
      else expect(beast.health).toBe(100);
    }
  });
});
