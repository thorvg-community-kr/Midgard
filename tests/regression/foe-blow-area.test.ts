// An enemy's blow takes what its weapon and body reach, as Odin's side's does: a brute's round catches a packed
// knot of tree children, a swarm creature's nip only the one it bites.
import { describe, expect, it } from 'vitest';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { beyond } from '../../packages/engine/src/gate-progression';
import { point } from '../../packages/engine/src/geometry';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { makeSprout } from '../../packages/engine/src/sprouts';
import { lairBreed, monsterBite, sendRanks } from '../../packages/engine/src/town-monsters';

function knot(rank: MonsterRank): number[] {
  const town = newOdinTown(5),
    odin = odinOf(town)!,
    at = town.grid.nearestWalkable(point(odin.position.x + 4, odin.position.y)),
    first = makeSprout(town, 0, at, 'worker'),
    second = makeSprout(town, 0, point(at.x + 0.3, at.y + 0.2), 'worker'),
    beast = sendRanks(town, beyond, [rank])[0];
  beast.position = point(at.x - 0.5, at.y);
  monsterBite(town, beast, first, lairBreed(town.world, beast));
  return [first, second].map((p) => p.health);
}
describe("an enemy's blow", () => {
  it('of a brute takes every tree child packed where it lands', () => {
    const [first, second] = knot(MonsterRank.Brute);
    expect(first).toBeLessThan(1);
    expect(second).toBe(first);
  });
  it('of a swarm creature takes only the one it bites', () => {
    const [first, second] = knot(MonsterRank.Swarmer);
    expect(first).toBeLessThan(1);
    expect(second).toBe(1);
  });
});
