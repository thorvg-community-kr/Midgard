// The user, 2026-12-02: "Make the pulling off by default / always absorbed into Odin even when far away (the units'
// corpses)." A kill's experience is paid to Odin at the kill, however far off it fell.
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
it("pays a kill's experience at the kill, however far from Odin it fell", () => {
  const town = newOdinTown(5), odin = odinOf(town)!;
  let before = odin.experience + odin.level * 1e6;
  kill(town, point(odin.position.x + 3, odin.position.y));
  expect(odin.experience + odin.level * 1e6).toBeGreaterThan(before);
  before = odin.experience + odin.level * 1e6;
  kill(town, town.grid.nearestWalkable(point(odin.position.x + 11, odin.position.y)));
  expect(odin.experience + odin.level * 1e6).toBeGreaterThan(before);
});
