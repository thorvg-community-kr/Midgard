import { describe, expect, it } from 'vitest';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { odinOf } from '../../packages/engine/src/odin-identity';
import { gateOrder } from '../../packages/engine/src/gate-progression';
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
});
