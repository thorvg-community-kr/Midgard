import { afterEach, describe, expect, it } from 'vitest';
import type { AesirId } from '../../packages/engine/src/aesir';
import { planBoarCharge, stepBoarCharge } from '../../packages/engine/src/aesir-boar';
import { hornGuarded } from '../../packages/engine/src/aesir-guard';
import { aesirActionSeconds, aesirCasts, aesirQuarry, aesirRules, castAesir, heroesOf } from '../../packages/engine/src/aesir-heroes';
import { surtrLine, surtrLineRules } from '../../packages/engine/src/campaign-steps';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { noteMark, round } from '../../packages/engine/src/danger-marks';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { distance, point, type Point } from '../../packages/engine/src/geometry';
import { criesLetOut, forceCry, stepCry } from '../../packages/engine/src/giant-cry';
import { odinPast } from '../../packages/engine/src/odin-identity';
import { Calling, Monster, Person, Race, Role } from '../../packages/engine/src/person';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { Town } from '../../packages/engine/src/town';
import { breedOf, monsterBite, type CombatTown } from '../../packages/engine/src/town-monsters';
import { WorldMap } from '../../packages/engine/src/world-map';
import { DungeonKind, Layer, makeTile, Terrain } from '../../packages/engine/src/world-types';

const off = Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false]));
afterEach(() => setExperiments(off));

function field(id: AesirId, ...upgrades: string[]) {
  const map = new WorldMap();
  map.columns = map.rows = 32;
  map.mapSeed = 5;
  map.tiles = Array.from({ length: 32 * 32 }, () => ({ ...makeTile(), terrain: Terrain.Grass, revealed: true }));
  map.layers = Array.from({ length: Layer.Count }, () => new Float32Array(65 * 65));
  map.layer(Layer.Land).fill(1);
  map.layer(Layer.Ridge).fill(-1);
  const town = new Town(map, 32, false, true);
  town.combatField = true;
  town.time = 10;
  const odin = new Person(town.nextPerson++, 'Odin', Role.Resident, Calling.Settler, Race.God, 0, point(16, 16));
  odin.past = odinPast;
  town.folk.push(odin);
  town.told.push('round:4', `aesir:${id}`, ...upgrades.map((key) => `aesir-up:${key}`));
  const combat = town as unknown as CombatTown;
  castAesir(combat);
  const [hero] = heroesOf(combat);
  hero.position = { ...odin.position };
  hero.skillReady = town.time;
  hero.ready = id === 'skadi' ? town.time : Infinity;
  return { town, combat, odin, hero, step: (seconds = 0) => { town.time += seconds; castAesir(combat); } };
}

function raider(town: Town, at: Point, rank = MonsterRank.Grunt): Monster {
  const beast = new Monster(town.nextMonster++, 0, at);
  beast.rank = rank;
  beast.raider = true;
  beast.health = beast.vigor = 100;
  town.beasts.push(beast);
  return beast;
}

describe('Heimdall', () => {
  it.each([[false, 3], [true, 5]] as const)('shields allies in the approaching strike (%s upgraded)', (upgraded, most) => {
    const { town, combat, odin, step } = field('heimdall', ...(upgraded ? ['heimdall-ward'] : []));
    const allies = Array.from({ length: 5 }, (_, i) => makeSprout(town, TreeSpecies.GreenFir, point(16.5 + i * 0.4, 16)));
    const safe = makeSprout(town, TreeSpecies.GreenFir, point(16, 18.5));
    noteMark(town, round(odin.position, 3), town.time + 3);
    noteMark(town, round(odin.position, 3), town.time + 0.8, true);
    step();
    expect(aesirCasts(combat).some((cast) => cast.kind === 'horn')).toBe(false);
    noteMark(town, round(odin.position, 2.25), town.time + 0.8);
    step(0.1);
    expect(aesirCasts(combat).filter((cast) => cast.kind === 'horn')).toHaveLength(1);
    const protectedAllies = [odin, ...allies, safe].filter((ally) => hornGuarded(ally, town.time));
    expect(protectedAllies).toEqual([odin, ...allies.slice(0, most - 1)]);

    const attacker = raider(town, point(15.5, 16), MonsterRank.Brute), bite = breedOf(DungeonKind.Ruin);
    const contact = () => {
      const hp = odin.health, start = odin.position;
      monsterBite(town, attacker, odin, bite);
      return { damage: hp - odin.health, shove: distance(start, odin.position) };
    };
    const guarded = contact(), exposed = contact();
    expect(guarded.damage / exposed.damage).toBeCloseTo(0.55, 3);
    expect(guarded.shove / exposed.shove).toBeCloseTo(0.55, 3);
    expect(hornGuarded(odin, town.time)).toBe(false);
  });

  it('breaks one actual war cry with Answering call', () => {
    setExperiments({ ...off, steps: true, giantCry: true });
    const { town, combat, step } = field('heimdall', 'heimdall-echo');
    // Only a giant boss cries: the frost giant lord, boss number 2.
    const giant = raider(town, point(19, 16), MonsterRank.Guardian);
    giant.level = 12;
    const otherWindup = raider(town, point(17.5, 16), MonsterRank.Brute);
    otherWindup.windupUntil = town.time + 1;
    forceCry(town, giant);
    expect(stepCry(town, giant)).toBe(true);
    step();
    const horn = aesirCasts(combat).find((cast) => cast.kind === 'horn');
    expect(horn?.to).toEqual(giant.position);
    expect(giant.windupUntil).toBe(-1);
    expect(otherWindup.windupUntil).toBe(town.time + 1);
    step(1);
    stepCry(town, giant);
    expect(criesLetOut(town)).toBe(0);
  });

  it('guards against the impact of Surtr’s marked line of fire', () => {
    const { town, odin, step } = field('heimdall');
    const boss = raider(town, point(16 + surtrLineRules.spacing * 4, 16), MonsterRank.Guardian);
    surtrLine(town, boss);
    step(surtrLineRules.first + 0.01);
    surtrLine(town, boss);
    step(0.3);
    expect(hornGuarded(odin, town.time)).toBe(true);
    step(surtrLineRules.windup - 0.29);
    surtrLine(town, boss);
    expect(odin.health).toBeCloseTo(1 - surtrLineRules.odinShare * 0.55, 5);
    expect(hornGuarded(odin, town.time)).toBe(false);
  });
});

describe('Skaði', () => {
  it('marks a shooter over a closer foe, releases after drawing, then passes the mark on a kill', () => {
    const { town, combat, hero, step } = field('skadi', 'skadi-trail');
    const guard = raider(town, point(17.5, 17));
    const quarry = raider(town, point(19, 16), MonsterRank.Spitter);
    const next = raider(town, point(20.5, 16.5), MonsterRank.Spitter);
    step();
    expect(aesirQuarry(combat)).toBe(quarry);
    expect(hero.struckAt).toBe(town.time);
    expect(aesirCasts(combat).some((cast) => cast.kind === 'arrow')).toBe(false);
    step(aesirRules.skadi.draw - 0.01);
    expect(aesirCasts(combat).some((cast) => cast.kind === 'arrow')).toBe(false);
    step(0.02);
    const shot = aesirCasts(combat).find((cast) => cast.kind === 'arrow')!;
    expect(shot.to).toEqual(quarry.position);
    expect(quarry.health).toBe(100);
    step(shot.span + 0.01);
    expect(quarry.health).toBeLessThan(100);
    expect(guard.health).toBe(100);
    quarry.health = 0;
    step(0.05);
    expect(aesirQuarry(combat)).toBe(next);
    hero.ready = Infinity;
    step(aesirRules.skadi.mark.lasts);
    expect(aesirQuarry(combat)).toBeNull();
  });

  it.each([[false, false], [true, true]] as const)('has a boss target two tiles farther with Long draw (%s)', (upgraded, inRange) => {
    const { town, combat, step } = field('skadi', ...(upgraded ? ['skadi-reach'] : []));
    const boss = raider(town, point(16 + aesirRules.skadi.reach + 1.5, 16), MonsterRank.Guardian);
    boss.level = 10;
    step();
    expect(aesirQuarry(combat)).toBe(inRange ? boss : null);
    step(aesirRules.skadi.draw + 0.01);
    expect(aesirCasts(combat).some((cast) => cast.kind === 'arrow')).toBe(inRange);
  });
});

describe('Freyr', () => {
  it('finishes the spear swing before taking a step or calling the boar', () => {
    const { town, combat, hero, step } = field('freyr');
    raider(town, point(19, 16));
    hero.struckAt = town.time;
    const start = { ...hero.position };
    step(aesirActionSeconds.strike - 0.01);
    expect(hero.position).toEqual(start);
    expect(aesirCasts(combat).some((cast) => cast.kind === 'boar')).toBe(false);
    step(0.02);
    expect(aesirCasts(combat).some((cast) => cast.kind === 'boar')).toBe(true);
  });

  it('sweeps the traveled lane once per foe, shoving small enemies sideways and leaving giants in place', () => {
    const { town } = field('freyr');
    const near = raider(town, point(17.5, 16.25)), far = raider(town, point(20, 15.75));
    const giant = raider(town, point(19, 16.15), MonsterRank.Brute), outside = raider(town, point(18, 17.5));
    const giantAt = { ...giant.position };
    const charge = planBoarCharge(town, point(16, 16), point(21, 16), aesirRules.freyr.boar)!;
    expect(charge.to.x).toBeCloseTo(21.5);
    const struck: Monster[] = [], strike = (beast: Monster) => { struck.push(beast); };
    town.time = charge.at + 0.28;
    expect(stepBoarCharge(town, charge, strike)).toBe(false);
    expect(struck).toEqual([near]);
    expect(near.position.y).toBeGreaterThan(17);
    town.time = charge.at + charge.span + 0.01;
    expect(stepBoarCharge(town, charge, strike)).toBe(true);
    expect(struck).toEqual([near, far, giant]);
    expect(struck).not.toContain(outside);
    expect(far.position.y).toBeLessThan(15);
    expect(giant.position).toEqual(giantAt);
  });

  it.each([[false, 5.5, 4], [true, 7.5, 7]] as const)('casts one charge with the displayed reach and cap (%s upgraded)', (upgraded, reach, most) => {
    const { town, combat, step } = field('freyr', ...(upgraded ? ['freyr-reach', 'freyr-breach'] : []));
    const foes = Array.from({ length: 8 }, (_, i) => raider(town, point(17 + i * 0.7, 16)));
    step();
    const cast = aesirCasts(combat).find((c) => c.kind === 'boar')!;
    expect(distance(cast.from, cast.to)).toBeCloseTo(reach);
    expect(foes.every((foe) => foe.health === 100)).toBe(true);
    step(cast.span + 0.01);
    expect(foes.filter((foe) => foe.health < 100)).toHaveLength(most);
    expect(aesirCasts(combat).filter((c) => c.kind === 'boar')).toHaveLength(1);
  });
});
