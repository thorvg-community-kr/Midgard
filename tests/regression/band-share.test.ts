import { describe, expect, it } from 'vitest';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { bandMembers, dismissBand, postBand, rallyBand, setShare, stepShare } from '../../packages/engine/src/odin-band';
import { Activity, Calling, Race, Role, type Person } from '../../packages/engine/src/person';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { unitTypeOf, type UnitType } from '../../packages/engine/src/unit-types';
import { point } from '../../packages/engine/src/geometry';
import { addInventory } from '../../packages/engine/src/equipment';
import { encodeTown } from '../../packages/engine/src/save-game';
import { loadSavedTown } from '../../apps/web/src/native/game-application';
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
  spear = 'spear',
  bare = 'bare',
  axe = 'axe';
// The order is by what is held, never by calling: every stand-in is the same settler.
const worker = axe,
  guard = sword,
  thrower = spear,
  breaker = bare;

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
  it('begins at a quarter, counted down, so the first three tree children all work', () => {
    const { town, units } = shore([worker, worker, worker], 0.6, null);
    advance(town, 1);
    expect(town.band.share).toBe(0.25);
    expect(following(town, units)).toEqual([]);
    const fourth = town.makePerson(Role.Resident, Calling.Settler, units[2].position, Race.TreeBorn);
    town.folk.push(fourth);
    advance(town, 1);
    expect(town.band.members.length).toBe(1);
  });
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
  it('takes workers while there is nothing else, and swaps one out for the first fighter made', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!,
      at = (i: number) => town.grid.nearestWalkable(point(odin.position.x + 1 + i * 0.6, odin.position.y)),
      workers = [0, 1, 2, 3].map((i) => makeSprout(town, TreeSpecies.GreenFir, at(i), 'worker'));
    advance(town, 1);
    // A game begins at a quarter: of four workers one follows.
    expect(workers.filter((p) => town.band.has(p.id))).toHaveLength(1);
    const warrior = makeSprout(town, TreeSpecies.GreenFir, at(6), 'warrior');
    advance(town, 1);
    expect(town.band.members).toEqual([warrior.id]);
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
  it('keeps who follows while the count stands, and fills a loss from those at work', () => {
    const { town, odin, units } = shore([worker, worker, worker, worker, worker], 1.5);
    advance(town, 1);
    expect(following(town, units)).toEqual([0, 1]);
    // A worker now stands nearer Odin than either follower: nobody swaps.
    units[4].position = town.grid.nearestWalkable(point(odin.position.x + 0.4, odin.position.y + 0.3));
    advance(town, 2);
    expect(following(town, units)).toEqual([0, 1]);
    // One follower is lost: four are left, two of them follow, and the nearest worker is the one taken.
    town.folk = town.folk.filter((p) => p !== units[0]);
    advance(town, 1);
    expect(following(town, units)).toEqual([1, 4]);
  });
  it('sends a released follower straight back to work and brings a drafted one', () => {
    const { town, odin, units } = shore([worker, worker, guard, guard], 2.5, null);
    for (const p of units.slice(2)) p.calling = Calling.Warrior;
    setShare(town, 0.5);
    advance(town, 1);
    expect(following(town, units)).toEqual([2, 3]);
    expect(units[2].ordered && units[2].task === Activity.Moving).toBe(true);
    expect(units[0].autoMode && !units[0].ordered).toBe(true);
    // Before the player has played Odin the band stands round him: the drafted come to him.
    advance(town, 8);
    for (const i of [2, 3]) expect(Math.hypot(units[i].position.x - odin.position.x, units[i].position.y - odin.position.y)).toBeLessThan(2.5);
    setShare(town, 0);
    for (const i of [2, 3]) expect(units[i].autoMode && !units[i].ordered && units[i].task === Activity.Idle).toBe(true);
  });
  it('steps through none, a quarter, half, three quarters and all', () => {
    const { town } = shore([worker]);
    expect([stepShare(town, 1), stepShare(town, 1), stepShare(town, 1)]).toEqual([0.75, 1, 1]);
    expect([stepShare(town, -1), stepShare(town, -1), stepShare(town, -1), stepShare(town, -1), stepShare(town, -1)]).toEqual([
      0.75, 0.5, 0.25, 0, 0,
    ]);
  });
});

describe('call and post with a share', () => {
  it('a call twice over takes them all, and sending the band to work sets the share to none', () => {
    const { town, units } = shore([worker, worker, guard, guard]);
    advance(town, 1);
    expect(rallyBand(town)).toBe(2);
    expect(town.band.share).toBe(0.5);
    expect(rallyBand(town, true)).toBe(4);
    expect(town.band.share).toBe(1);
    expect(following(town, units)).toEqual([0, 1, 2, 3]);
    expect(dismissBand(town)).toBe(4);
    expect(town.band.share).toBe(0);
    advance(town, 2);
    expect(bandMembers(town)).toEqual([]);
  });
  it('a posted line takes a unit made later and holds it; a load finds the line and its share again', () => {
    const { town, odin, units } = shore([guard, guard, worker, worker]);
    advance(town, 3);
    expect(postBand(town)).toBe(2);
    advance(town, 2);
    expect(units[0].holding && units[1].holding).toBe(true);
    // Two more are made: half of six is three, and the one made with a sword joins the line where it stands.
    const made = ([guard, worker] as const).map((held) => {
      const p = town.makePerson(Role.Resident, Calling.Settler, town.grid.nearestWalkable(point(odin.position.x + 2, odin.position.y + 1.5)), Race.TreeBorn);
      p.level = 10;
      arm(p, held);
      town.folk.push(p);
      return p;
    });
    advance(town, 6);
    expect(town.band.posted).toBe(true);
    expect(made[0].holding).toBe(true);
    expect(made[1].holding).toBe(false);
    const loaded = loadSavedTown(encodeTown(town))!;
    expect(loaded.band.posted).toBe(true);
    expect(loaded.band.members.length).toBe(3);
    expect(loaded.band.share).toBe(0.5);
    advance(loaded, 2);
    expect(loaded.band.members.length).toBe(3);
  });
});
