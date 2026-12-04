import { describe, expect, it } from 'vitest';
import { checkpointText } from '../../packages/engine/src/checkpoint-json';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { point } from '../../packages/engine/src/geometry';
import { Monster } from '../../packages/engine/src/person';
import { decodeTown, encodeTownPayload, playerCheckpoint, encodeTown } from '../../packages/engine/src/save-game';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { Town } from '../../packages/engine/src/town';
import { beyond } from '../../packages/engine/src/gate-progression';
import type { WorldMap } from '../../packages/engine/src/world-map';

const factory = (map: WorldMap) => new Town(map, 176, true);

describe('player slot checkpoints', () => {
  it('regenerates the world and restores the same simulation state as a full save', () => {
    const town = newOdinTown(5), odin = town.folk[0];
    const child = makeSprout(town, TreeSpecies.GreenFir, odin.position, 'archer')!;
    const raider = new Monster(town.nextMonster++, beyond, point(odin.position.x + 1, odin.position.y));
    raider.raider = true;
    town.beasts.push(raider);
    child.health = Math.fround(0.625);
    child.holding = true;
    const tree = town.world.tiles.find(tile => tile.trees > 0)!;
    --tree.trees;
    town.told.push('round:2');

    const text = checkpointText(playerCheckpoint(town));
    const data = JSON.parse(text);
    expect(data.units.find((unit: { id: number }) => unit.id === child.id)).toMatchObject({
      name: child.name, calling: child.calling, position: child.position, health: child.health,
    });
    expect(data.creatures[0]).toMatchObject({ id: raider.id, position: raider.position, rank: raider.rank });
    expect(data.buildings[0]).toMatchObject({ kind: town.placed[0].kind, center: town.placed[0].center });
    expect(data.shore.resources).toHaveLength(1);
    expect(text.length).toBeLessThan(100_000);
    const restored = decodeTown(text, factory);
    const full = decodeTown(encodeTown(town), factory);
    expect(Buffer.compare(encodeTownPayload(restored), encodeTownPayload(full))).toBe(0);
    data.units.pop();
    expect(() => decodeTown(JSON.stringify(data), factory)).toThrow();
  });

  it('loads a unit that waits until Infinity, as Odin idle does', () => {
    const town = newOdinTown(5);
    town.folk[0].until = Infinity;
    const text = checkpointText(playerCheckpoint(town));
    expect(decodeTown(text, factory).folk[0].until).toBe(Infinity);
    // Checkpoints written before the fix held null there and must still load.
    const data = JSON.parse(text);
    delete data.checksum;
    data.units[0].until = null;
    const old = checkpointText({ ...data, state: Uint8Array.from(atob(data.state), (c) => c.charCodeAt(0)) });
    expect(decodeTown(old, factory).folk[0].until).toBe(Infinity);
  });
});
