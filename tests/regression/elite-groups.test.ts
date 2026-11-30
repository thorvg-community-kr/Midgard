// A run gets harder with the minutes held without more raiders on the field: the stream's raiders harden, and elite
// groups with a champion set out for Odin, whose fall gives him a level.
import { afterEach, describe, expect, it } from 'vitest';
import { loadSavedTown } from '../../apps/web/src/native/game-application';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { sendElite } from '../../packages/engine/src/elite-groups';
import { beyond } from '../../packages/engine/src/gate-progression';
import { isChampion } from '../../packages/engine/src/monster-ranks';
import { monsterSize } from '../../packages/engine/src/monster-size';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { resetInvasionDials } from '../../packages/engine/src/raid-progression';
import { encodeTown } from '../../packages/engine/src/save-game';
import { sendRanks } from '../../packages/engine/src/town-monsters';
import { TownState } from '../../packages/engine/src/town-state';
import type { Town } from '../../packages/engine/src/town';

const at = (town: Town, minutes: number) => {
  town.time = TownState.startingTime + minutes * 60;
};
afterEach(() => resetInvasionDials());

describe('later is harder', () => {
  it('sends tougher raiders the longer the run has held', () => {
    // Hardened a fifth a minute from minute five: minutes six and thirty bring the same kind (`wayLair`), so only the minutes held tell them apart.
    const town = newOdinTown(5);
    at(town, 6);
    const early = sendRanks(town, beyond, [MonsterRank.Grunt])[0];
    at(town, 30);
    const late = sendRanks(town, beyond, [MonsterRank.Grunt])[0];
    expect(+(late.vigor / early.vigor).toFixed(2)).toBe(79.5);
    expect(+(late.strength / early.strength).toFixed(2)).toBe(79.5);
  });
  it('sends an elite group for Odin at minute ten, whose champion gives him a level', () => {
    const town = newOdinTown(5), odin = odinOf(town)!;
    at(town, 9.9);
    expect(sendElite(town, beyond)).toBe(false);
    at(town, 10);
    expect(sendElite(town, beyond)).toBe(true);
    expect(sendElite(town, beyond)).toBe(false);
    const group = town.beasts.filter((m) => m.raider);
    expect(group.map((m) => [m.rank, isChampion(m)])).toEqual([
      [MonsterRank.Brute, true], [MonsterRank.Brute, false], [MonsterRank.Brute, false], [MonsterRank.Brute, false],
    ]);
    const [champion, brute] = group;
    expect([Math.round(champion.vigor / brute.vigor), +(monsterSize(town, champion) / monsterSize(town, brute)).toFixed(2)]).toEqual([12, 1.6]);
    // Still a champion after a load.
    expect(loadSavedTown(encodeTown(town)).beasts.filter(isChampion).length).toBe(1);
    const level = odin.level;
    champion.health = 0;
    town.tallyKill(champion);
    expect(odin.level).toBe(level + 1);
  });
});
