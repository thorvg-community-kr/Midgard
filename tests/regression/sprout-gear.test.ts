// What a tree child holds: the wooden tools of work it is born with, kept; nothing is crafted or handed out.
import { describe, expect, it } from 'vitest';
import { loadSavedTown } from '../../apps/web/src/native/game-application';
import { attackDamage, backpackSize, combatItem, workEfficiency } from '../../packages/engine/src/equipment';
import { setShare } from '../../packages/engine/src/odin-band';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { Activity, type Person } from '../../packages/engine/src/person';
import { encodeTown } from '../../packages/engine/src/save-game';
import { heldGear } from '../../packages/engine/src/sprout-gear';
import { TreeSpecies, makeSprout } from '../../packages/engine/src/sprouts';
import type { Town } from '../../packages/engine/src/town';

const held = (p: Person): string[] => heldGear(p).map((item) => item.id).sort();
function child(town: Town): Person {
  const p = makeSprout(town, TreeSpecies.GreenFir, odinOf(town)!.position);
  p.autoMode = false;
  return p;
}

describe('a tree child', () => {
  it('is born with the wooden tools of every work a tool speeds, and no weapon, shield, armour or pack', () => {
    const town = newOdinTown(5),
      p = child(town);
    expect(held(p)).toEqual(['wooden-axe', 'wooden-mallet', 'wooden-pick', 'wooden-shovel']);
    expect(odinOf(town)!.inventory).toHaveLength(backpackSize);
    // A born worker's quicker hands (0.3) take half again of the 0.1 a wooden tool adds, at each of its works.
    expect(['woodcutting', 'mining', 'construction', 'digging'].map((work) => +workEfficiency(p, work as 'mining').toFixed(6))).toEqual([0.45, 0.45, 0.45, 0.45]);
    p.activity = Activity.Roadwork;
    expect(+workEfficiency(p, 'construction').toFixed(6)).toBe(0.45);
  });
  it('keeps what it is born with whether it follows or works, and fights with a tool', () => {
    const town = newOdinTown(5),
      [a, b] = [child(town), child(town)];
    setShare(town, 1);
    a.activity = Activity.Felling;
    town.advance(0.1);
    expect([a, b].map(held)).toEqual([
      ['wooden-axe', 'wooden-mallet', 'wooden-pick', 'wooden-shovel'],
      ['wooden-axe', 'wooden-mallet', 'wooden-pick', 'wooden-shovel'],
    ]);
    expect(combatItem(b)?.id).toBe('wooden-axe');
    expect(attackDamage(b)).toBeCloseTo(0.45, 6);
  });
});

describe('saves', () => {
  it('give a tree child of an older save its tools, and leave what an older stock held where it lay', () => {
    const town = newOdinTown(5),
      p = child(town);
    p.inventory.fill(null);
    p.equipment.tool1 = -1;
    odinOf(town)!.inventory.push({ item: 'wooden-sword', quantity: 1 });
    const loaded = loadSavedTown(encodeTown(town));
    expect(held(loaded.folk[1])).toEqual(['wooden-axe', 'wooden-mallet', 'wooden-pick', 'wooden-shovel']);
    expect(odinOf(loaded)!.inventory.slice(backpackSize)).toEqual([{ item: 'wooden-sword', quantity: 1 }]);
  });
});
