// Masteries change how a kind fights, offered once its strength has been chosen a few times; and the last stand: with
// the settlement gone, the horde turns on Odin.
import { describe, expect, it } from 'vitest';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { beyond } from '../../packages/engine/src/gate-progression';
import { boundForOdin } from '../../packages/engine/src/monster-navigation';
import { canTake, choosePerk, perkSpec, canTrain } from '../../packages/engine/src/odin-perks';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { makeSprout } from '../../packages/engine/src/sprouts';
import { lairBreed, monsterBite, sendRanks } from '../../packages/engine/src/town-monsters';
import { TownState } from '../../packages/engine/src/town-state';
import { point } from '../../packages/engine/src/geometry';

describe('masteries', () => {
  it('trains a kind\'s mastery only once its strength has been raised three times', () => {
    const town = newOdinTown(5), row = perkSpec('units:master-warrior')!;
    expect(canTrain(town, row)).toBe(false);
    choosePerk(town, 'type:warrior');
    choosePerk(town, 'units:shields');
    for (let i = 0; i < 2; ++i) choosePerk(town, 'units:warrior');
    expect(canTrain(town, row)).toBe(false);
    choosePerk(town, 'units:warrior');
    expect(canTrain(town, row)).toBe(true);
    expect(choosePerk(town, 'units:master-warrior', true)).toBe(true);
    // Never more than once, and a rare pick never doubles it.
    expect([canTrain(town, row), town.told.filter((entry) => entry.endsWith('master-warrior')).length]).toEqual([false, 1]);
  });
  it("turns a mastered warrior's first blow of each fight with its shield", () => {
    const town = newOdinTown(5), at = odinOf(town)!.position;
    for (const id of ['type:warrior', 'units:shields', 'units:warrior', 'units:warrior', 'units:warrior', 'units:master-warrior']) choosePerk(town, id);
    const warrior = makeSprout(town, 0, town.grid.nearestWalkable(point(at.x + 1, at.y)), 'warrior'),
      beast = sendRanks(town, beyond, [MonsterRank.Grunt])[0],
      blocked = () => town.blows.at(-1)!.blocked === true,
      bite = () => {
        monsterBite(town, beast, warrior, lairBreed(town.world, beast));
        return blocked();
      };
    const fight = [bite(), bite(), bite(), bite()];
    town.time += 7;
    expect([fight[0], bite()]).toEqual([true, true]);
  });
});

describe('the last stand', () => {
  it('sends the horde at Odin once fewer than ten tree children stand past the tenth minute', () => {
    const town = newOdinTown(5);
    town.time = TownState.startingTime + 12 * 60;
    for (let i = 0; i < 10; ++i) makeSprout(town, 0, odinOf(town)!.position);
    expect(sendRanks(town, beyond, [MonsterRank.Grunt]).some(boundForOdin)).toBe(false);
    town.folk.find((p) => p !== odinOf(town))!.health = 0;
    expect(sendRanks(town, beyond, [MonsterRank.Grunt]).every(boundForOdin)).toBe(true);
  });
});
