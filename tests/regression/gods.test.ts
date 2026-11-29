// Thor's visits: when he comes and goes, what he does by day and night, the limits on his hunting, his storms and
// his place in a save.
import { describe, expect, it } from 'vitest';
import { Town } from '../../packages/engine/src/town';
import { WorldMap } from '../../packages/engine/src/world-map';
import { DungeonKind, Layer, Terrain, makeTile } from '../../packages/engine/src/world-types';
import { Building } from '../../packages/engine/src/town-models';
import { Structure } from '../../packages/engine/src/building-catalog';
import { Calling, Monster, Role } from '../../packages/engine/src/person';
import { add, distance, point } from '../../packages/engine/src/geometry';
import { decodeTown, encodeTown } from '../../packages/engine/src/save-game';
import { Sky, Weather } from '../../packages/engine/src/climate';
import { Thunderstorm } from '../../packages/engine/src/thunderstorm';
import { BoltKind, ThorDoing, thorRules, thunderFactor } from '../../packages/engine/src/thor-visit';
import { hasHangul, setLocale, translate } from '../../packages/localization/src/index';
import { godsPhrases } from '../../packages/localization/src/korean/gods';

const day = Town.secondsPerDay;
/** An open grass settlement with a camp; `altar` adds a finished Altar of Odin, `folk` residents. */
function settlement(folk = 4, altar = true): Town {
  const map = new WorldMap();
  map.columns = map.rows = 64;
  map.mapSeed = 5;
  map.origin = { x: 20, y: 20 };
  map.tiles = Array.from({ length: 64 * 64 }, () => ({ ...makeTile(), terrain: Terrain.Grass, revealed: true }));
  map.layers = Array.from({ length: Layer.Count }, () => new Float32Array(129 * 129).fill(0.4));
  map.layer(Layer.Land).fill(1);
  map.layer(Layer.Ridge).fill(-1);
  map.sites = [{ name: 'Cave', kind: DungeonKind.Cave, origin: { x: 56, y: 56 }, discovered: true }];
  const town = new Town(map, 64);
  town.placed.push(new Building(0, Structure.Camp, point(20, 20), 0, 0));
  if (altar) town.placed.push(new Building(1, Structure.Shrine, point(25, 18), 0, 0));
  town.nextId = 2;
  town.migrateSettlements();
  town.folk = [];
  town.nextPerson = 0;
  for (let i = 0; i < folk; ++i) {
    const p = town.makePerson(Role.Resident, Calling.Settler, point(18 + i, 22));
    p.food = p.rest = p.hydration = 1;
    town.folk.push(p);
  }
  town.stock().food = 999;
  town.summonRaid = () => {};
  town.releaseMonster = () => {};
  town.tick(0);
  return town;
}
/** Runs the town `seconds` on, keeping its residents fed, and calls `each` every game second. */
function run(town: Town, seconds: number, each?: () => void): void {
  for (let t = 0; t < seconds; t += 1) {
    for (const p of town.folk) p.food = p.hydration = Math.max(p.food, 0.8);
    town.advance(1);
    each?.();
  }
}
/** Morning of day `d`. */
const morning = (town: Town, d: number) => {
  town.days = d;
  town.time = d * day + day * 0.32;
};
function arrived(town: Town): Town {
  run(town, day * 1.5, () => {});
  expect(town.thor.present).toBe(true);
  return town;
}

describe('Thor comes to Midgard', () => {
  it('only once the settlement has an altar and a few residents', () => {
    const bare = settlement(4, false);
    run(bare, day * 3);
    expect(bare.thor.present).toBe(false);
    expect(bare.thor.nextVisit).toBe(-1);
    const few = settlement(thorRules.residents - 1, true);
    run(few, day * 3);
    expect(few.thor.present).toBe(false);
    const called = settlement(thorRules.residents, true);
    run(called, day * 3);
    expect(called.thor.present).toBe(true);
    expect(called.thor.visits).toBe(1);
    expect(called.notices).toContain('Thor has come to Midgard');
    expect(called.thor.bolts.some((b) => b.kind === BoltKind.Arrival) || called.thor.arrivedDay >= 0).toBe(true);
    // He comes by day, near the fire, never in the dark.
    expect(distance(called.thor.position, point(20, 20))).toBeLessThan(10);
  });
  it('stays about a week, leaves by day and comes again some weeks later', () => {
    const town = arrived(settlement());
    const came = town.thor.arrivedDay;
    run(town, day * (thorRules.stay - 1));
    expect(town.thor.present).toBe(true);
    run(town, day * 1.5);
    expect(town.thor.present).toBe(false);
    expect(town.notices).toContain('Thor leaves Midgard');
    expect(town.days - came).toBeGreaterThanOrEqual(thorRules.stay);
    expect(town.days - came).toBeLessThanOrEqual(thorRules.stay + 1);
    expect(town.thor.nextVisit - town.days).toBeGreaterThanOrEqual(thorRules.gapLeast - 1);
    expect(town.thor.nextVisit - town.days).toBeLessThanOrEqual(thorRules.gapMost);
  });
  it('stays three nights and is away about a month of the calendar, and an older save waits no longer', () => {
    expect(thorRules.stay).toBe(3);
    expect(thorRules.month).toBe(Town.daysPerMonth);
    expect(thorRules.gapLeast).toBeLessThanOrEqual(thorRules.month);
    expect(thorRules.gapMost).toBeGreaterThanOrEqual(thorRules.month);
    const town = arrived(settlement()),
      came = town.thor.arrivedDay;
    let nights = 0,
      dark = false;
    run(town, day * 5, () => {
      const night = town.thor.present && town.thor.doing === ThorDoing.Hunting;
      if (night && !dark) ++nights;
      dark = night;
    });
    expect(nights).toBe(3);
    expect(town.notices).toContain('Thor leaves Midgard');
    expect(town.thor.present).toBe(false);
    expect(town.thor.nextVisit - came).toBeLessThanOrEqual(thorRules.stay + 1 + thorRules.gapMost);
    // A version-18 save from when visits were weeks apart.
    town.thor.nextVisit = town.days + 20;
    run(town, 1);
    expect(town.thor.nextVisit).toBeLessThanOrEqual(town.days + thorRules.gapMost);
  });
  it('enjoys the settlement by day in several ways and hunts only by night', () => {
    const town = arrived(settlement());
    town.placed.push(new Building(2, Structure.Tavern, point(15, 24), 0, 0));
    town.nextId = 3;
    const byDay = new Set<ThorDoing>(),
      byNight = new Set<ThorDoing>();
    run(town, day * 2.5, () => {
      const night = town.climate().night;
      if (night < 0.05) byDay.add(town.thor.doing);
      if (night > 0.95) byNight.add(town.thor.doing);
    });
    const pastimes = [ThorDoing.Strolling, ThorDoing.Fireside, ThorDoing.Watching, ThorDoing.Lifting, ThorDoing.Drinking];
    expect([...byDay].filter((d) => pastimes.includes(d)).length).toBeGreaterThanOrEqual(3);
    expect(byDay.has(ThorDoing.Hunting)).toBe(false);
    expect([...byNight]).toEqual([ThorDoing.Hunting]);
  });
  it('kills a monster near the settlement at night with the hammer, and no resident earns it', () => {
    const town = arrived(settlement());
    while (town.climate().night < 0.9) run(town, 5);
    const foe = new Monster(town.nextMonster++, 0, point(26, 26));
    foe.home = { ...foe.position };
    foe.health = foe.vigor = 13;
    town.beasts.push(foe);
    const xp = town.folk.map((p) => p.experience + p.level * 1000);
    let bolt = false;
    run(town, 20, () => (bolt ||= town.thor.bolts.some((b) => b.kind === BoltKind.Hammer)));
    expect(town.beasts.includes(foe)).toBe(false);
    expect(bolt).toBe(true);
    expect(town.folk.map((p) => p.experience + p.level * 1000)).toEqual(xp);
    expect(town.folk.every((p) => p.kills === 0)).toBe(true);
  });
  it('leaves monsters outside the reach of the settlement alone', () => {
    const town = arrived(settlement());
    while (town.climate().night < 0.9) run(town, 5);
    const far = new Monster(town.nextMonster++, 0, point(20 + thorRules.huntReach + 6, 20));
    far.home = { ...far.position };
    far.health = 13;
    town.beasts.push(far);
    run(town, 40, () => {
      expect(town.thor.target).not.toBe(far.id);
      expect(distance(town.thor.position, point(20, 20))).toBeLessThan(thorRules.huntReach + 3);
    });
    expect(far.health).toBe(13);
  });
  it('is no resident: he takes no orders, has no health to lose and no monster goes for him', () => {
    const town = arrived(settlement());
    expect(town.people().some((p) => p.name === 'Thor')).toBe(false);
    expect('health' in town.thor).toBe(false);
    while (town.climate().night < 0.9) run(town, 5);
    // A monster right beside him bites only residents.
    const foe = new Monster(town.nextMonster++, 0, add(town.thor.position, point(0.5, 0)));
    foe.home = { ...foe.position };
    foe.health = 1e6;
    foe.raider = true;
    town.beasts.push(foe);
    // An order to every resident moves residents only.
    town.orderMove(town.folk.map((p) => p.id), point(10, 10));
    run(town, 10);
    for (const hit of town.hits()) if (hit.onPerson) expect(town.person(hit.person)).not.toBeNull();
    expect(town.thor.present).toBe(true);
    expect(distance(town.thor.position, point(10, 10))).toBeGreaterThan(4);
  });
  it('makes lightning strike far more often in rain while he is here, and only then', () => {
    const town = arrived(settlement());
    expect(thunderFactor(town)).toBe(thorRules.thunder);
    const strikes = (weather: Weather, factor: number) => {
      const storm = new Thunderstorm(11);
      let n = 0;
      for (let t = 0; t < 3600; t += 0.1) if (storm.update(t, weather, 0.6, factor)) ++n;
      return n;
    };
    expect(strikes(Weather.Rain, 3)).toBeGreaterThan(strikes(Weather.Rain, 1) * 2.2);
    expect(strikes(Weather.Storm, 3)).toBeGreaterThan(strikes(Weather.Storm, 1) * 2);
    expect(strikes(Weather.Clear, 3)).toBe(0);
    expect(strikes(Weather.Cloudy, 3)).toBe(0);
    run(town, day * thorRules.stay);
    expect(town.thor.present).toBe(false);
    expect(thunderFactor(town)).toBe(1);
  });
  it('turns rain to storm more readily but brings no more rain', () => {
    const spells = (chance: number) => {
      const sky = new Sky(21);
      sky.stormChance = chance;
      let wet = 0,
        storms = 0,
        last = -1;
      for (let s = 0; s < day * 240; s += 10) {
        sky.advance(10, day, 0.6, (s % day) / day);
        const w = sky.now().weather,
          peak = sky.snapshot().peak;
        if (peak !== last && (w === Weather.Rain || w === Weather.Storm)) {
          ++wet;
          if (w === Weather.Storm) ++storms;
        }
        last = peak;
      }
      return { wet, storms };
    };
    const plain = spells(-1),
      thor = spells(thorRules.storm);
    // Autumn: no storms at all without him.
    expect(plain.storms).toBe(0);
    expect(thor.storms / thor.wet).toBeGreaterThan(0.45);
    expect(Math.abs(thor.wet - plain.wet)).toBeLessThanOrEqual(Math.max(3, plain.wet * 0.25));
  });
  it('keeps his visit across a save, at a new version only once he has been called', () => {
    const version = (save: string) => Number.parseInt(save.slice(17, 19), 16),
      load = (save: string) => decodeTown(save, (map) => new Town(map, 64, true));
    const quiet = settlement(4, false);
    expect(version(encodeTown(quiet))).toBeLessThan(18);
    expect(load(encodeTown(quiet)).thor).toMatchObject({ present: false, nextVisit: -1, visits: 0 });
    const town = arrived(settlement());
    run(town, 30);
    const save = encodeTown(town);
    expect(version(save)).toBe(18);
    const back = load(save);
    expect(back.thor).toMatchObject({
      present: true,
      arrivedDay: town.thor.arrivedDay,
      nextVisit: town.thor.nextVisit,
      visits: 1,
      position: town.thor.position,
    });
    // After a load he simply takes up a pastime again, and goes home on the same day.
    run(back, 5);
    expect(back.thor.present).toBe(true);
    run(back, day * (thorRules.stay + 1));
    expect(back.thor.present).toBe(false);
    // Between visits the save remembers when he is due.
    const between = load(encodeTown(back));
    expect(between.thor).toMatchObject({ present: false, visits: 1, nextVisit: back.thor.nextVisit });
  });
});

describe('the gods in Korean', () => {
  it('has Korean for every notice, name and line, in syllables the font carries', () => {
    setLocale('KR');
    try {
      for (const text of ['Thor', 'Thor has come to Midgard', 'Thor leaves Midgard']) {
        expect(hasHangul(translate(text)), text).toBe(true);
        expect(translate(text).match(/[A-Za-z]{2,}/g) ?? [], text).toEqual([]);
      }
    } finally {
      setLocale('ENG');
    }
    const decoder = new TextDecoder('euc-kr'),
      carried = new Set<string>();
    for (let lead = 0xb0; lead < 0xc9; ++lead)
      for (let trail = 0xa1; trail < 0xff; ++trail) carried.add(decoder.decode(new Uint8Array([lead, trail])));
    const used = [...Object.values(godsPhrases).join('')].filter((c) => /[\uac00-\ud7a3]/.test(c));
    expect(used.filter((c) => !carried.has(c))).toEqual([]);
  });
});
