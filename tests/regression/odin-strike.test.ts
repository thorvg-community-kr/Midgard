import { describe, expect, it } from 'vitest';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { odinOf } from '../../packages/engine/src/odin-identity';
import { gateOrder, wayLair } from '../../packages/engine/src/gate-progression';
import { DungeonKind } from '../../packages/engine/src/world-types';
import { sendRanks } from '../../packages/engine/src/town-monsters';
import { MonsterRank } from '../../packages/engine/src/combat-events';

describe("Odin's blow", () => {
  // The user, 2026-11-29: "Odin's attack: the first enemies that come, about one blow."; then, 2026-12-03, harder from
  // day 1: a plain raider of the first day takes two of his thrusts.
  it.each([MonsterRank.Grunt, MonsterRank.Swarmer, MonsterRank.Spitter])('fells a first raider (%s) within three blows', (rank) => {
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    // The first raiders come on day 1 (`earlyRaiders`).
    town.told.push('round:1');
    sendRanks(town, gateOrder(town)[0], [rank]);
    const raider = town.beasts.at(-1)!;
    // Where his thrust's tip lands (`sweet-spot.ts`).
    raider.position = { x: odin.position.x + 0.9, y: odin.position.y };
    town.strike(odin, raider);
    if (rank === MonsterRank.Grunt) expect(raider.health).toBeGreaterThan(0);
    // Blows come oftener and lighter (`blowTempo`): a grunt takes one more.
    town.strike(odin, raider);
    if (rank === MonsterRank.Grunt && raider.health > 0) town.strike(odin, raider);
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
      [1, 15.6, 0.0696], [1, 28.08, 0.1045], [1, 7.02, 0.0448], [1, 4.68, 0.0975],
    ]);
  });

});
