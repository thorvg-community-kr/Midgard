import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resetInvasionDials, setInvasionDials } from '../../packages/engine/src/raid-progression';
import { newOdinTown, odinOf, walkOdin } from '../../packages/engine/src/odin-player';
import { setShare, bandLeash } from '../../packages/engine/src/odin-band';
import { Mode, nextMode, type Facts } from '../../packages/engine/src/unit-behaviour';
import { noteOdinInput } from '../../packages/engine/src/odin-on-his-own';
import { layLoad } from '../../packages/engine/src/ground-loads';
import { packTotal } from '../../packages/engine/src/carried-resources';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { distance, point } from '../../packages/engine/src/geometry';
import { Activity, Monster, type Person } from '../../packages/engine/src/person';
import { Product, Structure } from '../../packages/engine/src/building-catalog';
import { siteRingSpot } from '../../packages/engine/src/site-ring';
import { encodeTown } from '../../packages/engine/src/save-game';
import { loadSavedTown } from '../../apps/web/src/native/game-application';
import { createCombatTown, presetSetup } from '../../apps/web/src/native/combat-simulator';
import { CombatRecord, Outcome } from '../../apps/web/src/native/combat-record';
import type { Town } from '../../packages/engine/src/town';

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
  const town = newOdinTown(5),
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

describe('the band on its ground', () => {
  // Work, not the invasion: the relentless stream would break it off.
  beforeAll(() => setInvasionDials({ stream: false }));
  afterAll(resetInvasionDials);
  it('works what lies within the leash and brings its ones to the nearer of Odin and a store', () => {
    const { town, odin, units } = shore(6, 1);
    advance(town, 40);
    const leash = bandLeash(units.length);
    // The player held Odin once and left him be: the band's ones and his own work went into the stores through him.
    expect(town.behaviour.nextPoolMove).toBeGreaterThan(0);
    expect(odin.carrying + packTotal(odin)).toBe(0);
    for (const p of units) {
      expect(carries(p)).toBeLessThanOrEqual(1);
      expect(distance(p.position, town.band.formedAt!)).toBeLessThan(leash + 0.5);
    }
  });
  it('comes with Odin once the player has walked him away for a second, with its loads, but not for a tap', () => {
    const { town, odin, units } = shore(6, 1);
    const working = () => units.some((p) => p.activity === Activity.Felling || p.activity === Activity.Mining);
    until(town, () => units.some((p) => carries(p) > 0) && working(), 60, true);
    const ground = { ...town.band.formedAt! };
    // A tap: a step of less than a tile stirs nobody.
    walkOdin(town, town.grid.nearestWalkable(point(odin.position.x + 0.5, odin.position.y)));
    advance(town, 1, true);
    expect(town.band.formedAt).toEqual(ground);
    expect(working()).toBe(true);
    // A walk away: once it has lasted its second the band drops its work at once and comes.
    walkOdin(town, town.grid.nearestWalkable(point(ground.x - 4, ground.y + 2)));
    until(town, () => town.band.called.length > 0, 5, true);
    const held = () => units.reduce((sum, p) => sum + carries(p), town.stock().wood + town.stock().stone),
      before = held(),
      lying = town.behaviour.loads.length;
    advance(town, 0.3, true);
    for (const p of units) expect([Activity.Felling, Activity.Mining]).not.toContain(p.activity);
    // Nothing is put down: what they carried is still carried, or has flown into the stores through Odin as they came by him.
    expect(held()).toBe(before);
    expect(town.behaviour.loads.length).toBe(lying);
    until(town, () => !odin.moving(), 10, true);
    advance(town, 3, true);
    expect(distance(town.band.formedAt!, odin.position)).toBeLessThan(0.5);
    for (const p of units) expect(distance(p.position, odin.position)).toBeLessThan(bandLeash(units.length));
  });
  it('keeps working its ground while Odin, left be, stands where he is', () => {
    const { town, odin, units } = shore(6, 1);
    const working = () => units.some((p) => p.activity === Activity.Felling || p.activity === Activity.Mining);
    until(town, () => working(), 60, true);
    const ground = { ...town.band.formedAt! },
      from = { ...odin.position };
    // The user: "Make Odin not move on his own." Left be, he takes no step; the band works on round its ground.
    advance(town, 20);
    expect(distance(odin.position, from)).toBeLessThan(0.6);
    expect(town.band.formedAt).toEqual(ground);
    expect(working()).toBe(true);
  });
  it('keeps working while a raider passes beyond the common range; the one it comes near takes it up, the rest work on', () => {
    const { town, odin, units } = shore(6, 1);
    const working = () => units.some((p) => p.activity === Activity.Felling || p.activity === Activity.Mining);
    until(town, () => working(), 60, true);
    const m = new Monster(town.nextMonster++, 0, town.grid.nearestWalkable(point(odin.position.x + 11, odin.position.y + 11)));
    m.health = m.vigor = 1e6;
    m.raider = true;
    m.ready = town.time + 1000;
    town.beasts.push(m);
    advance(town, 0.5, true);
    expect(town.behaviour.foraging).toBe(true);
    const near = units.find((p) => distance(p.position, odin.position) < 8)!;
    m.position = town.grid.nearestWalkable(point(near.position.x + 3, near.position.y));
    m.path = [];
    advance(town, 0.5, true);
    // The band does not gather round anyone: the follower within range fights it from where it stood.
    expect(town.behaviour.foraging).toBe(true);
    expect(near.activity).toBe(Activity.Fighting);
  });
  it('puts down what it carries to fight', () => {
    const { town, units } = shore(6, 1);
    until(town, () => units.some((p) => carries(p) > 0), 60, true);
    const carrier = units.find((p) => carries(p) > 0)!,
      // Within the reach of the tool it holds: a foe farther off goes unnoticed.
      m = new Monster(town.nextMonster++, 0, town.grid.nearestWalkable(point(carrier.position.x + 0.7, carrier.position.y)));
    // Hardy enough that no one nearer fells it with a blow before the carrier comes to fight.
    m.health = m.vigor = 20;
    m.raider = true;
    m.ready = town.clock() + 1000;
    town.beasts.push(m);
    until(town, () => carrier.activity === Activity.Fighting, 3, true);
    expect(carries(carrier)).toBe(0);
    expect(town.behaviour.loads.length).toBeGreaterThan(0);
  });
  it('spreads back into its places round its ground after a fight, with nothing at hand to work', () => {
    // A bare field: the band chased the group together and, with nothing to fell, once stood in one heap where it ended.
    const setup = presetSetup('group-five'),
      town = createCombatTown(setup),
      record = new CombatRecord(setup.setting);
    for (let tick = 0; tick < 60 * 90 && record.outcome === Outcome.Fighting; ++tick) {
      town.advance(1 / 60, 1 / 60);
      record.observe(town);
    }
    expect(record.outcome).toBe(Outcome.Won);
    advance(town, 10);
    const band = town.band.members.map((id) => town.person(id)!);
    expect(band).toHaveLength(11);
    // The band kept its ground and fought there; it stands spread round it.
    for (const p of band) {
      expect(distance(p.position, town.band.formedAt!)).toBeLessThan(2.5);
      for (const q of band) if (q !== p) expect(distance(p.position, q.position)).toBeGreaterThan(0.3);
    }
  });
});

describe('loads on the ground', () => {
  it('are claimed by one idle unit at a time and picked up, one each, the rest lying on', () => {
    const { town, odin, units } = shore(2, 0, false);
    advance(town, 3);
    const [a, b] = units;
    // Odin stands off, beyond the reach his pack draws from.
    odin.position = town.grid.nearestWalkable(point(a.position.x - 9, a.position.y));
    odin.path = [];
    layLoad(town, town.grid.nearestWalkable(point(a.position.x + 1, a.position.y)), Product.Wood, 3);
    // Both come to the end of what they did: a load lying near comes before the next tree.
    for (const p of [a, b]) {
      p.task = p.activity = Activity.Idle;
      p.tree = -1;
      p.path = [];
      p.scheduleAt = town.time;
    }
    town.advance(0.1);
    expect(town.behaviour.claims.size).toBe(1);
    town.advance(0.1);
    expect(town.behaviour.claims.size).toBe(1);
    const gleaner = [a, b].find((p) => town.behaviour.modes.get(p.id) === Mode.Glean)!;
    expect([a, b].filter((p) => town.behaviour.modes.get(p.id) === Mode.Glean).length).toBe(1);
    // A tree child takes up one; the rest lies on.
    until(town, () => carries(gleaner) > 0, 20, true);
    expect(carries(gleaner)).toBe(1);
    expect(town.behaviour.loads.map((load) => load.amount)).toEqual([2]);
  });
  it('are taken up by a worker with a raider standing near, as a raider stops no felling', () => {
    const { town, odin, units } = shore(1, 0, false);
    advance(town, 3);
    const [a] = units;
    odin.position = town.grid.nearestWalkable(point(a.position.x - 9, a.position.y));
    odin.path = [];
    const m = new Monster(town.nextMonster++, 0, town.grid.nearestWalkable(point(a.position.x, a.position.y + 4)));
    m.health = m.vigor = 1e6;
    m.raider = true;
    m.ready = town.time + 1000;
    town.beasts.push(m);
    layLoad(town, town.grid.nearestWalkable(point(a.position.x + 1, a.position.y)), Product.Wood, 2);
    a.task = a.activity = Activity.Idle;
    a.tree = -1;
    a.path = [];
    a.scheduleAt = town.time;
    town.advance(0.1);
    expect(town.behaviour.claims.get(town.behaviour.loads[0].id)).toBe(a.id);
  });
  it('go into the settlement\'s stores when the game is saved', () => {
    const { town } = shore(0, 0);
    const before = town.stock().wood;
    layLoad(town, town.world.camp(), Product.Wood, 5);
    const loaded = loadSavedTown(encodeTown(town));
    expect(loaded.stock().wood).toBe(before + 5);
    expect(loaded.behaviour.loads.length).toBe(0);
    expect(town.stock().wood).toBe(before);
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
