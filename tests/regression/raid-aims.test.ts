import { describe, expect, it } from 'vitest';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { point } from '../../packages/engine/src/geometry';
import { Structure } from '../../packages/engine/src/building-catalog';
import { gateOrder, updateGateOpenings } from '../../packages/engine/src/gate-progression';
import { raidAim } from '../../packages/engine/src/monster-navigation';

describe('the stream of raids', () => {
  it('sends its groups for different things of Odin\'s, not always the seat', () => {
    // The user: "The problem is that the enemies try to attack only the seat, too much."
    const town = newOdinTown(5),
      odin = odinOf(town)!,
      camp = town.world.camp();
    expect(town.place(Structure.Camp, camp, 0)).toBe(true);
    const seat = town.placed[0];
    seat.progress = 1;
    seat.village = 0;
    town.foundSettlement(seat.id);
    for (const [dx, dy] of [[5, 0], [-5, 1], [1, 5]])
      if (town.place(Structure.Campfire, town.grid.nearestWalkable(point(camp.x + dx, camp.y + dy)), 0)) {
        const b = town.placed.at(-1)!;
        b.progress = 1;
        b.village = 0;
      }
    ++town.changes;
    for (let i = 0; i < 6; ++i) makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(odin.position.x + 1 + i * 0.5, odin.position.y)), 'worker');
    updateGateOpenings(town);
    const gate = gateOrder(town)[0],
      aims = new Set<string>();
    for (let group = 0; group < 8; ++group) {
      const before = town.beasts.length;
      expect(town.sendPack(gate)).toBeGreaterThan(0);
      const sent = town.beasts.slice(before);
      // One group, one aim.
      expect(new Set(sent.map((m) => JSON.stringify(raidAim(m)))).size).toBe(1);
      aims.add(JSON.stringify(raidAim(sent[0])));
    }
    expect(aims.size).toBeGreaterThan(1);
    expect([...aims].some((aim) => aim !== JSON.stringify({ building: seat.id }))).toBe(true);
  });
});
