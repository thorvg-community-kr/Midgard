import { describe, expect, it } from 'vitest';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { odinOf } from '../../packages/engine/src/odin-identity';
import { gateOrder, wayLair } from '../../packages/engine/src/gate-progression';
import { DungeonKind } from '../../packages/engine/src/world-types';
import { sendRanks } from '../../packages/engine/src/town-monsters';
import { MonsterRank } from '../../packages/engine/src/combat-events';

describe("Odin's blow", () => {
  // The user, 2026-11-29: "Odin's attack: the first enemies that come, about one blow."
  it.each([MonsterRank.Grunt, MonsterRank.Swarmer, MonsterRank.Spitter])('fells a first raider (%s) with one blow', (rank) => {
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    sendRanks(town, gateOrder(town)[0], [rank]);
    const raider = town.beasts.at(-1)!;
    town.strike(odin, raider);
    expect(raider.health).toBeLessThanOrEqual(0);
  });
  it('keeps the same level and rank statistics in the stream after three purifications', () => {
    const town = newOdinTown(11), gates = gateOrder(town);
    for (const place of gates.slice(0, 3)) town.depth[place] = 3;
    town.days = 28;
    const ranks = [MonsterRank.Grunt, MonsterRank.Brute, MonsterRank.Swarmer, MonsterRank.Spitter];
    // A minute of the dead, who strike slower and so harder: as much a second as the hounds.
    while (town.world.dungeons()[wayLair(town)].kind !== DungeonKind.Crypt) town.time += 60;
    const group = sendRanks(town, gates[0], ranks);
    expect(group.map(m => [m.level, +m.health.toFixed(3), +m.strength.toFixed(4)])).toEqual([
      [1, 3.25, 0.0791], [1, 5.85, 0.1187], [1, 0.425, 0.051], [1, 0.75, 0.0554],
    ]);
  });

});
