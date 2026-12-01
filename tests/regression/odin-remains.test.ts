// The user, 2026-12-01: "And right now it looks as if experience comes in at once when a unit is killed, rather than
// accumulating only when the corpses are absorbed." A kill's experience is paid when its remains reach Odin.
import { afterEach, beforeEach, expect, it } from 'vitest';
import { point } from '../../packages/engine/src/geometry';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { Monster } from '../../packages/engine/src/person';
import { resetInvasionDials, setInvasionDials } from '../../packages/engine/src/raid-progression';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import type { Town } from '../../packages/engine/src/town';
import type { CombatTown } from '../../packages/engine/src/town-monsters';

beforeEach(() => setInvasionDials({ stream: false }));
afterEach(() => resetInvasionDials());
/** A raider felled by a tree child at `at`. */
function kill(town: Town, at: { x: number; y: number }): void {
  const child = makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(at), 'warrior'),
    foe = new Monster(town.nextMonster++, 0, town.grid.nearestWalkable(at));
  foe.raider = true;
  foe.health = foe.vigor = 1;
  town.beasts.push(foe);
  (town as unknown as CombatTown).hurtCreature(foe, 5, child);
}
const run = (town: Town, seconds: number) => {
  for (let i = 0; i < seconds * 10; ++i) town.advance(0.1);
};
it("pays a kill's experience when its remains reach Odin, not at the kill", () => {
  const town = newOdinTown(5), odin = odinOf(town)!;
  const before = odin.experience + odin.level * 1e6;
  kill(town, point(odin.position.x + 3, odin.position.y));
  expect(odin.experience + odin.level * 1e6).toBe(before);
  run(town, 1);
  expect(odin.experience + odin.level * 1e6).toBe(before);
  run(town, 2);
  expect(odin.experience + odin.level * 1e6).toBeGreaterThan(before);
});
it('leaves remains far from Odin lying until he walks up to them', () => {
  const town = newOdinTown(5), odin = odinOf(town)!;
  const before = odin.experience + odin.level * 1e6,
    at = town.grid.nearestWalkable(point(odin.position.x + 11, odin.position.y));
  kill(town, at);
  run(town, 8);
  expect(odin.experience + odin.level * 1e6).toBe(before);
  odin.position = town.grid.nearestWalkable(point(at.x - 2, at.y));
  run(town, 1);
  expect(odin.experience + odin.level * 1e6).toBeGreaterThan(before);
});
