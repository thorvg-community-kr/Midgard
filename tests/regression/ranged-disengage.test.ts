// Disengage: with the card an archer pressed in melee runs off; without it it stands and shoots.
import { describe, expect, it } from 'vitest';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { beyond } from '../../packages/engine/src/gate-progression';
import { distance, point } from '../../packages/engine/src/geometry';
import { choosePerk } from '../../packages/engine/src/odin-perks';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { makeSprout } from '../../packages/engine/src/sprouts';
import { sendRanks } from '../../packages/engine/src/town-monsters';

function gapAfter(card: boolean): number {
  const town = newOdinTown(5), at = odinOf(town)!.position;
  choosePerk(town, 'type:archer');
  if (card) choosePerk(town, 'units:disengage-archer');
  const archer = makeSprout(town, 0, town.grid.nearestWalkable(point(at.x + 3, at.y)), 'archer'),
    beast = sendRanks(town, beyond, [MonsterRank.Grunt])[0];
  beast.position = town.grid.nearestWalkable(point(archer.position.x + 0.4, archer.position.y));
  // Too tough to fall, too weak to fell the archer, over two seconds; the widest gap it opens.
  beast.health = 1e6;
  beast.strength = 0;
  let most = 0;
  for (let i = 0; i < 20; ++i) {
    town.advance(0.1);
    most = Math.max(most, distance(archer.position, beast.position));
  }
  return most;
}

describe('disengage', () => {
  it('runs an archer struck up close farther from its attacker than one without the card', () => {
    const without = gapAfter(false), withCard = gapAfter(true);
    expect(withCard).toBeGreaterThan(without + 1);
  }, 60000);
});
