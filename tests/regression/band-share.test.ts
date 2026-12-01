import { describe, expect, it } from 'vitest';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { setShare, stepShare } from '../../packages/engine/src/odin-band';
import { Calling, Race, Role, type Person } from '../../packages/engine/src/person';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { unitTypeOf, type UnitType } from '../../packages/engine/src/unit-types';
import { point } from '../../packages/engine/src/geometry';
import { addInventory } from '../../packages/engine/src/equipment';
import type { Town } from '../../packages/engine/src/town';

type Held = 'sword' | 'spear' | 'bare' | 'axe';
/** A stand-in tree child is told by what it holds: an iron sword, a wooden spear, nothing, or a felling axe. */
function arm(p: Person, held: Held): void {
  const item = { sword: 'sword', spear: 'wooden-spear', axe: 'wooden-axe', bare: '' }[held];
  if (!item) return;
  expect(addInventory(p, item)).toBe(true);
  p.equipment[held === 'axe' ? 'tool1' : 'weapon'] = p.inventory.findIndex((stack) => stack?.item === item) + 1;
}
const sword = 'sword',
  axe = 'axe';
// The order is by what is held, never by calling: every stand-in is the same settler.
const worker = axe,
  guard = sword;

/** Odin on the founding shore with stand-in tree children east of him, each `gap` tiles farther than the one before. */
function shore(kinds: Held[], gap = 0.6, share: number | null = 0.5): { town: Town; odin: Person; units: Person[] } {
  const town = newOdinTown(5),
    odin = odinOf(town)!,
    units = kinds.map((held, i) => {
      const at = town.grid.nearestWalkable(point(odin.position.x + 1 + i * gap, odin.position.y)),
        p = town.makePerson(Role.Resident, Calling.Settler, at, Race.TreeBorn);
      p.level = 10;
      arm(p, held);
      town.folk.push(p);
      return p;
    });
  if (share !== null) setShare(town, share);
  return { town, odin, units };
}
const advance = (town: Town, seconds: number) => {
  for (let i = 0; i < Math.round(seconds * 10); ++i) town.advance(0.1);
};
const following = (town: Town, units: Person[]) => units.map((p, i) => (town.band.has(p.id) ? i : -1)).filter((i) => i >= 0);

describe('the share of the tree children that follows Odin', () => {
  // The user, 2026-11-30: "And the share → have it take the other types of unit evenly (leaving out the worker type;
  // the worker type goes in when there are no other units)."
  it('takes the fighting kinds evenly, and workers only when no fighter is left', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!,
      kinds: UnitType[] = ['warrior', 'warrior', 'warrior', 'warrior', 'archer', 'archer', 'archer', 'archer', ...Array<UnitType>(8).fill('worker')];
    // The workers stand nearest Odin, the archers farthest.
    const units = [...kinds].reverse().map((kind, i) => makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(odin.position.x + 1 + i * 0.4, odin.position.y)), kind)).reverse();
    const kindsFollowing = () => units.filter((p) => town.band.has(p.id)).map((p) => unitTypeOf(p)).sort();
    setShare(town, 0.5);
    expect(kindsFollowing()).toEqual(['archer', 'archer', 'archer', 'archer', 'warrior', 'warrior', 'warrior', 'warrior']);
    setShare(town, 0.25);
    expect(kindsFollowing()).toEqual(['archer', 'archer', 'warrior', 'warrior']);
    setShare(town, 0.75);
    expect(kindsFollowing().filter((k) => k === 'worker')).toHaveLength(4);
  });
  it('takes the nearest of equals and lets the farthest go', () => {
    const { town, units } = shore([worker, worker, worker, worker], 1.5);
    setShare(town, 0.25);
    expect(following(town, units)).toEqual([0]);
    setShare(town, 0.75);
    expect(following(town, units)).toEqual([0, 1, 2]);
    // They have not walked yet: the third is still the farthest of the three.
    setShare(town, 0.5);
    expect(following(town, units)).toEqual([0, 1]);
  });
  it('steps through none, a quarter, half, three quarters and all', () => {
    const { town } = shore([worker]);
    expect([stepShare(town, 1), stepShare(town, 1), stepShare(town, 1)]).toEqual([0.75, 1, 1]);
    expect([stepShare(town, -1), stepShare(town, -1), stepShare(town, -1), stepShare(town, -1), stepShare(town, -1)]).toEqual([
      0.75, 0.5, 0.25, 0, 0,
    ]);
  });
});

