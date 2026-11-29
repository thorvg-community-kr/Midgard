// There is one kind of game: whatever the player enters, residents a save or a map still holds stand as tree children.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { loadSavedTown } from '../../apps/web/src/native/game-application';
import { Product } from '../../packages/engine/src/building-catalog';
import { addInventory } from '../../packages/engine/src/equipment';
import { packAmount } from '../../packages/engine/src/carried-resources';
import { point } from '../../packages/engine/src/geometry';
import { firstPeopleDeed } from '../../packages/engine/src/odin-identity';
import { ensureOdin } from '../../packages/engine/src/odin-player';
import { Activity, Calling, Race, Role } from '../../packages/engine/src/person';
import { encodeTown } from '../../packages/engine/src/save-game';
import { isSprout, treeBornGame } from '../../packages/engine/src/sprouts';
import { Town } from '../../packages/engine/src/town';
import { WorldMap } from '../../packages/engine/src/world-map';

const kinds = (town: Town) => town.folk.map((p) => [p.id, Race[p.race], Calling[p.calling]]);

describe('one kind of game', () => {
  it('plays a map from the map editor as a new game: Odin alone', () => {
    const town = new Town(WorldMap.generate(5));
    ensureOdin(town);
    expect(treeBornGame(town)).toBe(true);
    expect(kinds(town)).toEqual([[0, 'God', 'Settler']]);
  });

  it('loads a save with residents as tree children in their places, each a type by its calling', () => {
    const old = new Town(WorldMap.generate(5)),
      at = old.world.camp(),
      make = (calling: Calling, role = Role.Resident) => {
        const p = old.makePerson(role, calling, point(at.x + old.folk.length, at.y), Race.Human);
        old.folk.push(p);
        return p;
      };
    make(Calling.Warrior);
    make(Calling.Ranger);
    const mage = make(Calling.Mage);
    const cleric = make(Calling.Cleric);
    make(Calling.Traveller, Role.Guest);
    const fallen = make(Calling.Warrior),
      dead = make(Calling.Settler);
    addInventory(mage, 'wood', 7);
    addInventory(cleric, 'iron-mace');
    fallen.downedAt = old.time;
    fallen.health = 0.2;
    fallen.activity = Activity.Downed;
    dead.health = -1;
    dead.activity = Activity.Leaving;
    const town = loadSavedTown(encodeTown(old));
    expect(treeBornGame(town)).toBe(true);
    expect(kinds(town)).toEqual([
      [0, 'TreeBorn', 'Warrior'],
      [1, 'TreeBorn', 'Ranger'],
      [2, 'TreeBorn', 'Mage'],
      [3, 'TreeBorn', 'Settler'],
      [5, 'TreeBorn', 'Warrior'],
      [7, 'God', 'Settler'],
    ]);
    // Each stands where it stood and keeps what it carried; its gear goes and it holds what its kind is born with.
    // The fallen one stands up.
    expect(town.person(2)!.position).toEqual(point(at.x + 2, at.y));
    expect(packAmount(town.person(2)!, Product.Wood)).toBe(7);
    const held = (id: number) => town.person(id)!.inventory.flatMap((s) => (s && s.item !== 'wood' ? [s.item] : [])).sort();
    expect(held(3)).toEqual(['wooden-axe', 'wooden-mallet', 'wooden-pick', 'wooden-shovel']);
    expect(held(2)).toEqual(['wooden-axe', 'wooden-mallet', 'wooden-pick', 'wooden-shovel', 'wooden-staff']);
    expect(held(0)).not.toContain('shield');
    expect([town.person(5)!.downedAt, town.person(5)!.health]).toEqual([-1, 1]);
    // It runs as a tree-born game: nobody comes as a guest or is born at an altar.
    town.advance(60);
    expect(town.folk.every((p) => isSprout(p) || p.race === Race.God)).toBe(true);
  });

  it('loads every old save fixture without a resident left', () => {
    for (const fixture of ['native-v7', 'mixed-ranches-v24', 'outdoor-siege-v25', 'outdoor-monsters-v27']) {
      const text = gunzipSync(readFileSync(new URL(`./fixtures/${fixture}.goldfantasy.gz`, import.meta.url))).toString(),
        town = loadSavedTown(text);
      expect(treeBornGame(town), fixture).toBe(true);
      expect(town.folk.map((p) => Race[p.race]).sort(), fixture).toEqual(
        { 'native-v7': ['God', 'TreeBorn'], 'mixed-ranches-v24': ['God', 'TreeBorn'],
          'outdoor-siege-v25': ['God', 'TreeBorn', 'TreeBorn'], 'outdoor-monsters-v27': ['God', 'TreeBorn', 'TreeBorn'] }[fixture],
      );
    }
  });
});
