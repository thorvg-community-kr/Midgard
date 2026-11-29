import { describe, expect, it } from 'vitest';
import { encodeTown } from '../../packages/engine/src/save-game';
import { loadSavedTown } from '../../apps/web/src/native/game-application';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { gateOrder, updateGateOpenings } from '../../packages/engine/src/gate-progression';
import { gateSealed, sealable, sealFloors, sealProgress } from '../../packages/engine/src/gate-seals';
import { dungeonChallenge } from '../../packages/engine/src/dungeon-siege';
import { placeName } from '../../packages/engine/src/thought-names';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { DungeonKind, Terrain, type Dungeon } from '../../packages/engine/src/world-types';
import { landRenewal } from '../../packages/engine/src/purified-land';
import { Monster } from '../../packages/engine/src/person';

const names = (town: ReturnType<typeof newOdinTown>) => gateOrder(town).map((gate) => town.world.sites[gate].name);

describe('the four places of the thought', () => {
  it('keeps the first, the two of the volcano and the left, and the last in the snowy mountains', () => {
    const five = newOdinTown(5);
    expect(five.world.sites.filter(sealable)).toHaveLength(4);
    expect(names(five)).toEqual(['The Howling Cleft', 'Draugmound', 'The Burning Hall', 'The Mist Gate']);
    expect(placeName(five, gateOrder(five)[3])).toBe("Ymir's Thought");
    expect(gateOrder(five).map((gate) => dungeonChallenge(five, gate).children)).toEqual([40, 55, 55, 70]);
    // No old place stands in the snow on seed 11: the last is set there.
    const eleven = newOdinTown(11),
      last = eleven.world.sites[gateOrder(eleven)[3]];
    expect(names(eleven)).toEqual(['Wargmaw', 'Draugmound', 'The Cinder Rift', 'The Weeping Gate']);
    expect(last.origin).toEqual({ x: 59, y: 50 });
    expect(eleven.world.at(60, 51).terrain).toBe(Terrain.Frost);
    expect(eleven.grid.path(eleven.world.camp(), { x: 60, y: 52.3 }, true).length).toBeGreaterThan(1);
  });
  it('opens the second tier together when the first is purified, and the last only when both are', () => {
    const town = newOdinTown(5),
      [first, a, b, last] = gateOrder(town);
    makeSprout(town, TreeSpecies.GreenFir, odinOf(town)!.position);
    updateGateOpenings(town);
    expect([first, a, b, last].map((gate) => town.opened(gate))).toEqual([true, false, false, false]);
    town.depth[first] = sealFloors;
    updateGateOpenings(town);
    expect([a, b, last].map((gate) => town.opened(gate))).toEqual([true, true, false]);
    town.depth[a] = sealFloors;
    updateGateOpenings(town);
    expect(town.opened(last)).toBe(false);
    town.depth[b] = sealFloors;
    updateGateOpenings(town);
    expect(town.opened(last)).toBe(true);
  });
  it('reads an older world of eight places: seals keep their places and a retired place keeps its freed land', () => {
    const old = newOdinTown(5),
      place = (name: string, kind: DungeonKind, x: number, y: number): Dungeon => ({ name, kind, origin: { x, y }, discovered: true });
    // Seed 5 as it was laid out before: eight places, then the two halls.
    old.world.sites = [
      place('The Howling Cleft', DungeonKind.Cave, 118, 74),
      place('Draugmound', DungeonKind.Crypt, 79, 98),
      place('The Mist Gate', DungeonKind.Portal, 54, 68),
      place('The Burning Hall', DungeonKind.Ruin, 148, 107),
      place('Tower of Ravens', DungeonKind.Ruin, 35, 111),
      place('The Elfhame Door', DungeonKind.Portal, 105, 130),
      place('The Golden Glade', DungeonKind.Portal, 64, 137),
      place('The Deep Delving', DungeonKind.Cave, 139, 154),
      place('Eastshore Stone Hall', DungeonKind.GiantHall, 77, 54),
      place('The Tideworn Hall', DungeonKind.GiantHall, 133, 85),
    ];
    for (const tile of old.world.tiles) tile.dungeon = -1;
    old.world.sites.forEach((site, i) => {
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) old.world.at(site.origin.x + dx, site.origin.y + dy).dungeon = i;
    });
    old.open = new Uint8Array(10);
    old.open[0] = old.open[4] = 1;
    old.depth = [sealFloors, sealFloors, 0, 0, sealFloors];
    const raider = new Monster(old.nextMonster++, 4, { x: 40, y: 112 });
    old.beasts.push(raider);
    const town = loadSavedTown(encodeTown(old));
    expect(town.world.sites).toHaveLength(10);
    expect(gateOrder(town)).toEqual([0, 1, 3, 2]);
    expect([0, 1, 2, 3, 4].map((gate) => gateSealed(town, gate))).toEqual([true, true, false, false, false]);
    expect(sealProgress(town)).toEqual({ sealed: 2, total: 4 });
    expect(placeName(town, 2)).toBe("Ymir's Thought");
    expect(town.beasts.some((m) => m.lair === 4)).toBe(false);
    expect(town.world.at(35, 111).dungeon).toBe(-1);
    // Tower of Ravens was purified before it left the game: its country stays freed.
    expect(landRenewal(town.world.purifiedLand, 36, 112)).toBe(1);
    expect(town.world.purifiedLand.map((region) => region.gate)).toEqual([0, 1, 4]);
  });
});
