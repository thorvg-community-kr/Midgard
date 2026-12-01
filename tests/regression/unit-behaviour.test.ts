import { describe, expect, it } from 'vitest';
import { resetInvasionDials, setInvasionDials } from '../../packages/engine/src/raid-progression';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { setShare } from '../../packages/engine/src/odin-band';
import { Mode, nextMode, type Facts } from '../../packages/engine/src/unit-behaviour';
import { noteOdinInput } from '../../packages/engine/src/odin-on-his-own';
import { packTotal } from '../../packages/engine/src/carried-resources';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { distance, point } from '../../packages/engine/src/geometry';
import { Activity, type Person } from '../../packages/engine/src/person';
import { Structure } from '../../packages/engine/src/building-catalog';
import { siteRingSpot } from '../../packages/engine/src/site-ring';
import type { Town } from '../../packages/engine/src/town';
/** A new game without the fire it is given (`first-fire.ts`): what this file tests stands on bare ground. */
const bareTown = (seed: number) => {
  const town = newOdinTown(seed);
  town.placed.length = 0;
  ++town.changes;
  return town;
};

/** With `played`, the player keeps a hand on Odin, so that he takes nothing up himself and only the band is watched. */
function advance(town: Town, seconds: number, played = false): void {
  for (let i = 0; i < Math.round(seconds * 10); ++i) {
    if (played) noteOdinInput(town);
    town.advance(0.1);
  }
}
function until(town: Town, done: () => boolean, seconds: number, played = false): void {
  for (let i = 0; i < seconds * 10 && !done(); ++i) {
    if (played) noteOdinInput(town);
    town.advance(0.1);
  }
  expect(done()).toBe(true);
}
/** Odin on the founding shore with his camp and `count` tree children round him. */
function shore(count: number, share: number, camp = true): { town: Town; odin: Person; units: Person[] } {
  const town = bareTown(5),
    odin = odinOf(town)!;
  if (camp) expect(town.place(Structure.Tent, town.world.camp(), 0)).toBe(true);
  const units = Array.from({ length: count }, (_, i) =>
    makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(odin.position.x + 1 + (i % 3) * 0.5, odin.position.y + Math.floor(i / 3) * 0.5))),
  );
  setShare(town, share);
  // The player has played Odin once; from here he stands without input.
  noteOdinInput(town);
  return { town, odin, units };
}
const carries = (p: Person): number => p.carrying + packTotal(p);

describe('the table of a tree child', () => {
  const rest: Facts = { member: true, posted: false, called: false, onGround: false, inLeash: true, fighting: false, claimed: false };
  it('works round a still Odin, follows him when he moves or calls, holds when posted', () => {
    expect(nextMode(Mode.Follow, { ...rest, onGround: true })).toBe(Mode.Forage);
    expect(nextMode(Mode.Forage, rest)).toBe(Mode.Follow);
    expect(nextMode(Mode.Forage, { ...rest, onGround: true, called: true })).toBe(Mode.Follow);
    expect(nextMode(Mode.Forage, { ...rest, onGround: true, inLeash: false })).toBe(Mode.Follow);
    expect(nextMode(Mode.Forage, { ...rest, onGround: true, posted: true })).toBe(Mode.Hold);
    expect(nextMode(Mode.Hold, { ...rest, onGround: true })).toBe(Mode.Forage);
  });
  it('fights whatever it was about, and settles back by the band afterwards', () => {
    for (const mode of [Mode.Work, Mode.Glean, Mode.Follow, Mode.Forage, Mode.Hold])
      expect(nextMode(mode, { ...rest, fighting: true })).toBe(Mode.Fight);
    expect(nextMode(Mode.Fight, { ...rest, onGround: true })).toBe(Mode.Forage);
    expect(nextMode(Mode.Fight, { ...rest, member: false })).toBe(Mode.Work);
  });
  it('joins and leaves the band, and gleans only at work', () => {
    const work = { ...rest, member: false };
    expect(nextMode(Mode.Work, rest)).toBe(Mode.Follow);
    expect(nextMode(Mode.Forage, work)).toBe(Mode.Work);
    expect(nextMode(Mode.Work, { ...work, claimed: true })).toBe(Mode.Glean);
    expect(nextMode(Mode.Glean, work)).toBe(Mode.Work);
    expect(nextMode(Mode.Glean, { ...rest, claimed: true })).toBe(Mode.Follow);
  });
});


describe('builders round a site', () => {
  it('each take an own place round the whole outline, the nearest free one first', () => {
    const { town, units } = shore(12, 0),
      at = town.grid.nearestWalkable(point(town.world.camp().x + 6, town.world.camp().y + 2));
    expect(town.place(Structure.Tent, at, 0)).toBe(true);
    const site = town.placed[town.placed.length - 1];
    for (const p of units) {
      p.task = Activity.Building;
      p.taskSite = site.id;
    }
    const spots = units.map((p) => siteRingSpot(town, p, site)!);
    expect(new Set(spots.map((s) => `${s.x},${s.y}`)).size).toBe(units.length);
    // All four sides of the footprint have someone.
    const sides = new Set(
      spots.map((s) => {
        const dx = s.x - site.center.x,
          dy = s.y - site.center.y;
        return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'e' : 'w') : dy > 0 ? 's' : 'n';
      }),
    );
    expect(sides.size).toBe(4);
    // A place once taken is kept.
    expect(siteRingSpot(town, units[3], site)).toEqual(spots[3]);
  });
  it('bring what they fetch to their own place, not to the door they all share', () => {
    setInvasionDials({ stream: false });
    const { town, odin, units } = shore(8, 0),
      at = town.grid.nearestWalkable(point(town.world.camp().x + 6, town.world.camp().y + 2));
    town.beasts.length = 0;
    town.placed[0].progress = 1;
    town.stock().wood = 50;
    expect(town.place(Structure.Tent, at, 0)).toBe(true);
    const site = town.placed[town.placed.length - 1];
    odin.position = town.grid.nearestWalkable(point(site.center.x - 3, site.center.y + 1));
    let off = 0,
      deliveries = 0;
    const was = new Map(units.map((p) => [p.id, { carrying: 0, activity: Activity.Idle }]));
    for (let i = 0; i < 20 * 60 && !site.built(); ++i) {
      noteOdinInput(town);
      town.advance(1 / 60);
      for (const p of units) {
        const before = was.get(p.id)!;
        if (before.activity === Activity.DeliveringMaterials && before.carrying > p.carrying) {
          ++deliveries;
          off = Math.max(off, distance(p.position, siteRingSpot(town, p, site)!));
        }
        was.set(p.id, { carrying: p.carrying, activity: p.activity });
      }
    }
    resetInvasionDials();
    expect(site.built()).toBe(true);
    expect(deliveries).toBeGreaterThan(0);
    expect(off).toBeLessThan(0.05);
  });
  it('sent by an order go straight to their own places', () => {
    const { town, units } = shore(8, 0),
      at = town.grid.nearestWalkable(point(town.world.camp().x + 6, town.world.camp().y + 2));
    expect(town.place(Structure.Tent, at, 0)).toBe(true);
    const site = town.placed[town.placed.length - 1];
    site.materials.delivered.wood = 99;
    expect(town.orderBuild(units.map((p) => p.id), site.id)).toBe(true);
    for (const p of units) expect(p.goal).toEqual(siteRingSpot(town, p, site));
  });
});
