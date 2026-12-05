import { sweetSpotRules } from '../../packages/engine/src/sweet-spot';
import { blowArea } from '../../packages/engine/src/blow-area';
import { describe, expect, it } from 'vitest';
import { Town } from '../../packages/engine/src/town';
import { WorldMap } from '../../packages/engine/src/world-map';
import { DungeonKind, Layer, Terrain, makeTile } from '../../packages/engine/src/world-types';
import { Activity, AnimalKind, Calling, Monster, Person, Race, Role } from '../../packages/engine/src/person';
import { Building } from '../../packages/engine/src/town-models';
import { Resources, Structure } from '../../packages/engine/src/building-catalog';
import { distance, point, type Point } from '../../packages/engine/src/geometry';
import { StrikeKind, strikeOf } from '../../packages/engine/src/strike-kind';
import { attackDamage, attackReach, itemCatalog, raisedShield } from '../../packages/engine/src/equipment';
import { choosePerk } from '../../packages/engine/src/odin-perks';
import { bear } from '../../packages/engine/src/sprout-gear';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { breedOf, monsterBite } from '../../packages/engine/src/town-monsters';
import { CombatCue } from '../../packages/engine/src/combat-events';
import type { UnitType } from '../../packages/engine/src/unit-types';
import { varietyOf, type Variety } from '../../packages/engine/src/kind-varieties';
import { chillPace } from '../../packages/engine/src/masteries';
import { burningUntil, tickMageSpells } from '../../packages/engine/src/mage-spells';
import { blowTempo, swingInterval } from '../../packages/engine/src/swing';
import { landBlow } from './fixtures/land-blow';

function fixture() {
  const map = new WorldMap();
  map.columns = map.rows = 48;
  map.mapSeed = 5;
  map.origin = { x: 12, y: 12 };
  map.tiles = Array.from({ length: 48 * 48 }, () => ({ ...makeTile(), terrain: Terrain.Grass, revealed: true }));
  map.layers = Array.from({ length: Layer.Count }, () => new Float32Array(97 * 97).fill(0.4));
  map.layer(Layer.Land).fill(1);
  map.layer(Layer.Ridge).fill(-1);
  map.sites = [{ name: 'Raid source', kind: DungeonKind.Cave, origin: { x: 38, y: 38 }, discovered: true }];
  map.reveal(24, 24, 100);
  const town = new Town(map, 48);
  town.placed.push(new Building(0, Structure.Camp, point(12, 12), 0, 0));
  town.nextId = 1;
  town.migrateSettlements();
  Object.assign(town.stock(), new Resources(200, 60, 60, 60, 0, 60, 20, 20));
  town.folk = [];
  town.nextPerson = 0;
  town.editHour(12);
  town.tick(0);
  // No crits: every blow lands as its shape says.
  town.roll = () => 0.99;
  return town;
}
function fighter(town: Town, at: Point, calling: Calling, visual: string | null) {
  const p = new Person(town.nextPerson++, `R${town.nextPerson}`, Role.Resident, calling, Race.Human, 0, { ...at });
  p.home = p.village = 0;
  p.food = p.rest = p.health = p.hydration = 1;
  p.level = 5;
  p.stress = 0;
  p.activity = p.task = Activity.Idle;
  town.folk.push(p);
  if (visual) {
    const item = itemCatalog
      .filter((i) => i.category === 'weapon' && i.visual === visual && i.minimumLevel <= p.level)
      .sort((a, b) => b.attackBonus - a.attackBonus)[0];
    p.inventory[0] = { item: item.id, quantity: 1 };
    p.equipment.weapon = 1;
  }
  return p;
}
function foe(town: Town, at: Point) {
  const m = new Monster(town.nextMonster++, 0, { ...at });
  m.home = { ...at };
  m.health = m.vigor = 100;
  m.angry = true;
  m.ready = town.clock() + 1000;
  town.beasts.push(m);
  return m;
}

function child(town: Town, type: UnitType, weapon?: string, at = point(20, 20)): Person {
  const p = makeSprout(town, TreeSpecies.GreenFir, at, type);
  if (weapon === 'wooden-axe') p.equipment.weapon = -1;
  else if (weapon) expect(bear(p, weapon, 'weapon')).toBe(true);
  return p;
}
/** A tree child of `type` born by lot as `variety` (`kind-varieties.ts`); the others made on the way are taken back. */
function born(town: Town, type: UnitType, variety: Variety, at = point(20, 20)): Person {
  for (;;) {
    const p = child(town, type, undefined, at);
    if (varietyOf(town, p) === variety) return p;
    town.folk.splice(town.folk.indexOf(p), 1);
  }
}

describe('tree-born weapon profiles and training', () => {
  it.each([
    ['archer', 'short-bow', 3], ['mage', 'wooden-staff', 3], ['warrior', 'wooden-sword', 2],
  ] as const)('drops an opening scout with a %s using %s in %i hits', (type, weapon, hits) => {
    const town = fixture(), p = child(town, type, weapon), scout = foe(town, point(20.4, 20));
    // Blows come oftener and each is as much lighter (`blowTempo`).
    scout.health = scout.vigor = 5 * blowTempo();
    for (let i = 1; i <= hits; ++i) {
      town.strike(p, scout);
      expect(scout.health > 0, `Hit ${i} with ${weapon}`).toBe(i < hits);
    }
  });

  it('cycles the sword one and a half times faster and starts a spear at one and a half sword reaches', () => {
    const town = fixture(), sword = child(town, 'warrior', 'wooden-sword'),
      spear = child(town, 'warrior', 'wooden-spear');
    expect(attackReach(spear)).toBeCloseTo(attackReach(sword) * 1.5, 6);
    const target = foe(town, point(20.86, 20));
    town.orderHold([sword.id, spear.id]);
    town.fight(sword, 0);
    town.fight(spear, 0);
    expect(sword.swing).toBeNull();
    expect(spear.swing?.foe).toBe(target.id);
    target.position = point(20.5, 20);
    town.fight(sword, 0);
    expect(sword.swing?.foe).toBe(target.id);
    expect(spear.ready - town.time).toBeCloseTo((sword.ready - town.time) * 1.5, 6);
    expect(sword.swing!.end - sword.swing!.start).toBeLessThan(spear.swing!.end - spear.swing!.start);
  });

  it("hurts the foe at a sword's sweet spot more than one at its arc's edge", () => {
    const town = fixture(), p = child(town, 'warrior', 'wooden-sword'), area = blowArea(town, p),
      spot = sweetSpotRules.sword, at = spot.at * area.reach,
      onSpot = foe(town, point(p.position.x + at, p.position.y)),
      edge = foe(town, point(p.position.x + Math.cos(area.half - 0.05) * (area.reach - 0.02), p.position.y + Math.sin(area.half - 0.05) * (area.reach - 0.02)));
    town.strike(p, onSpot);
    const best = onSpot.vigor - onSpot.health, side = edge.vigor - edge.health;
    expect(best).toBeCloseTo(attackDamage(p) * blowTempo() * spot.high, 4);
    expect(side).toBeGreaterThan(0);
    expect(best / side).toBeGreaterThan(1.3);
    expect(town.hits().find((h) => h.creature === onSpot.id)?.land).toBe('clean');
  });

  it('gives an axe a deterministic one-and-a-half damage crit', () => {
    const town = fixture(), p = child(town, 'warrior', 'wooden-axe'), target = foe(town, point(20.4, 20));
    town.strike(p, target);
    const plain = target.vigor - target.health;
    // Where it lands on the axe's sweet spot (`sweet-spot.ts`) scales both alike.
    expect(plain).toBeLessThanOrEqual(attackDamage(p) * blowTempo() * sweetSpotRules.axe.high + 1e-4);
    target.health = target.vigor;
    town.roll = () => 0;
    town.strike(p, target);
    expect(target.vigor - target.health).toBeCloseTo(plain * 1.5, 4);
    expect(town.hits().at(-1)?.crit).toBe(true);
  });

  it('pushes a surviving foe with a club at contact and keeps the hit at its original spot', () => {
    const town = fixture(), p = child(town, 'warrior', 'wooden-club'), target = foe(town, point(20.4, 20));
    const at = { ...target.position };
    town.strike(p, target);
    expect(distance(at, target.position)).toBeCloseTo(0.75, 5);
    expect(target.position.x).toBeGreaterThan(at.x);
    expect(town.hits().at(-1)?.to).toEqual(at);
  });

  it('raises shields for maul warriors too and halves any bite that gets through', () => {
    const town = fixture(), p = child(town, 'warrior', 'wooden-club'), target = foe(town, point(20.4, 20)), breed = breedOf(DungeonKind.Cave);
    expect(raisedShield(p)).toBeNull();
    monsterBite(town, target, p, breed);
    const loss = 1 - p.health;
    p.health = 1;
    expect(choosePerk(town, 'units:shields')).toBe(true);
    expect(raisedShield(p)?.id).toBe('shield');
    monsterBite(town, target, p, breed);
    expect(1 - p.health).toBeCloseTo(loss / 2, 6);
    expect(raisedShield(child(town, 'warrior', 'wooden-club'))?.id).toBe('shield');
  });

  it('runs a spear through the foe behind in its line, and farther with Longer thrusts', () => {
    const town = fixture(), p = child(town, 'warrior', 'wooden-spear');
    const target = foe(town, point(20.8, 20)), behind = foe(town, point(21.3, 20.1)), aside = foe(town, point(21.1, 20.4)),
      far = foe(town, point(21.9, 20));
    town.strike(p, target);
    expect(town.hits().at(-1)?.strike).toBe(StrikeKind.Pierce);
    expect(behind.health).toBeLessThan(100);
    expect([aside.health, far.health]).toEqual([100, 100]);
    choosePerk(town, 'type:warrior');
    expect(choosePerk(town, 'units:thrust')).toBe(true);
    town.strike(p, target);
    expect(far.health).toBeLessThan(100);
    expect(aside.health).toBe(100);
  });

  it('bursts a staff bolt over tight foes and forks it on to two beyond the burst', () => {
    const town = fixture(), mage = born(town, 'mage', 'ice');
    const target = foe(town, point(21, 20)), close = foe(town, point(21.5, 20));
    const first = foe(town, point(22.4, 20)), second = foe(town, point(23.7, 20));
    town.strike(mage, target);
    expect(close.health).toBeLessThan(100);
    expect(first.health).toBe(100);
    expect(choosePerk(town, 'units:chain')).toBe(true);
    town.strike(mage, target);
    expect(second.health).toBeLessThan(100);
    expect(town.hits().slice(-4)).toMatchObject([
      { strike: StrikeKind.Splash, primary: false, creature: close.id },
      { strike: StrikeKind.Chain, from: target.position, creature: first.id },
      { strike: StrikeKind.Chain, from: first.position, creature: second.id },
      { strike: StrikeKind.Splash, primary: true, creature: target.id },
    ]);
    first.health = second.health = 0;
    town.strike(mage, target);
    expect(town.hits().at(-1)?.strike).toBe(StrikeKind.Splash);
  });

  it('a lightning mage strikes only its mark and leaps on to two; a fire mage does not leap; an ice mage chills', () => {
    const town = fixture(), lightning = born(town, 'mage', 'lightning'), fire = born(town, 'mage', 'fire'), ice = born(town, 'mage', 'ice');
    const target = foe(town, point(21, 20)), near = foe(town, point(21.6, 20)), beyond = foe(town, point(22.4, 20));
    town.strike(lightning, target);
    expect(town.hits().slice(-3).map((h) => [h.creature, h.strike])).toEqual([
      [near.id, StrikeKind.Chain], [beyond.id, StrikeKind.Chain], [target.id, StrikeKind.Splash],
    ]);
    near.health = beyond.health = 100;
    town.strike(fire, target);
    expect(near.health).toBeLessThan(100);
    expect(beyond.health).toBe(100);
    expect(chillPace(town, target)).toBe(1);
    town.strike(ice, target);
    expect(chillPace(town, target)).toBe(0.6);
  });

  it("a fire mage's fireball leaves what it takes burning; lightning leaps farther at a higher tier; icicles deepen a chill", () => {
    const town = fixture(), fire = born(town, 'mage', 'fire'), ice = born(town, 'mage', 'ice'), lightning = born(town, 'mage', 'lightning');
    const target = foe(town, point(21, 20));
    town.strike(fire, target);
    const struck = target.health;
    expect(burningUntil(town as never, target)).toBeCloseTo(town.time + 2.5, 6);
    for (let i = 0; i < 60; i++) { town.time += 1 / 60; tickMageSpells(town as never); }
    expect(target.health).toBeLessThan(struck);
    const foes = [21.5, 22, 22.5, 23, 23.5].map((x) => foe(town, point(x, 21)));
    lightning.level = 3;
    town.strike(lightning, foes[0]);
    expect(town.hits().filter((h) => h.strike === StrikeKind.Chain && h.at === town.time).length).toBe(4);
    town.strike(ice, target);
    expect(chillPace(town, target)).toBe(0.6);
    town.strike(ice, target);
    expect(chillPace(town, target)).toBeCloseTo(0.52, 6);
  });

  it('a skald with a foe near sings, and the tree children about it swing quicker for a while', () => {
    const town = fixture(), skald = born(town, 'archer', 'skald'), warrior = child(town, 'warrior', 'wooden-sword', point(21, 20));
    foe(town, point(23.5, 20));
    const before = swingInterval(warrior);
    town.tick(0);
    expect(skald.swing?.song).toBe(true);
    landBlow(town, skald);
    expect(town.events.at(-1)).toMatchObject({ cue: CombatCue.SkaldSong, person: skald.id });
    expect(swingInterval(warrior)).toBeCloseTo(before / 1.2, 6);
    town.time += 10;
    expect(swingInterval(warrior)).toBeCloseTo(before, 6);
  });

  it('lets a healer, and only a healer, mend a living ally at the cast contact and checks range again', () => {
    const town = fixture(), fire = born(town, 'mage', 'fire', point(19, 21)), mage = born(town, 'mage', 'healer');
    const hurt = child(town, 'worker', undefined, point(20.7, 20));
    const stranger = child(town, 'worker', undefined, point(21, 20));
    hurt.health = 0.4;
    stranger.health = 0.2;
    stranger.faction = 1;
    town.tick(0);
    expect(fire.swing).toBeNull();
    expect(mage.swing?.ally).toBe(hurt.id);
    expect(hurt.health).toBe(0.4);
    landBlow(town, mage);
    expect(hurt.health).toBeCloseTo(0.54, 6);
    expect(stranger.health).toBe(0.2);
    expect(town.events.at(-1)).toMatchObject({ cue: CombatCue.SproutHeal, person: hurt.id, amount: 14 });
    // Its mend has its own cooldown: the next comes only after it.
    const cast = mage.swing!.start;
    town.time = mage.ready;
    town.tick(0);
    expect(mage.swing?.start).toBe(cast);
    town.time += 4;
    town.tick(0);
    expect(mage.swing?.start).toBeGreaterThan(cast);
    expect(mage.swing?.ally).toBe(hurt.id);
    hurt.position = point(28, 20);
    landBlow(town, mage);
    expect(mage.swing?.landed).toBe(false);
    expect(hurt.health).toBeCloseTo(0.54, 6);
  });
});

describe('a blow of Odin or a tree child is an area', () => {
  it("hits both enemies standing in a sword's arc, and not the one behind", () => {
    const town = fixture(), p = child(town, 'warrior', 'wooden-sword');
    const target = foe(town, point(20.5, 20)), beside = foe(town, point(20.45, 20.3)), back = foe(town, point(19.6, 20));
    town.strike(p, target);
    expect(target.health).toBeLessThan(100);
    expect(beside.health).toBe(target.health);
    expect(back.health).toBe(100);
    expect(town.hits().filter((hit) => hit.attacker === p.id).map((hit) => hit.primary)).toEqual([false, true]);
  });

  it('lands a swing whose first enemy died on the one beside it', () => {
    const town = fixture(), p = child(town, 'warrior', 'wooden-sword');
    const target = foe(town, point(20.5, 20)), other = foe(town, point(19.55, 20.35));
    town.orderHold([p.id]);
    town.fight(p, 0);
    expect(p.swing?.foe).toBe(target.id);
    target.health = 0;
    landBlow(town, p);
    expect(p.swing?.landed).toBe(true);
    expect(other.health).toBeLessThan(100);
    expect(town.hits().at(-1)).toMatchObject({ creature: other.id, primary: true });
  });

  it('sends two archers with two groups in range at different groups', () => {
    const town = fixture(), a = child(town, 'archer', 'short-bow', point(20, 20)), b = child(town, 'archer', 'short-bow', point(20.4, 20));
    const east = [foe(town, point(22.1, 20.1)), foe(town, point(22.3, 20.3)), foe(town, point(22.2, 19.9))],
      south = [foe(town, point(20.1, 22.3)), foe(town, point(20.3, 22.5)), foe(town, point(19.9, 22.45))];
    town.orderHold([a.id, b.id]);
    town.fight(a, 0);
    town.fight(b, 0);
    const group = (id: number | undefined) => (east.some((m) => m.id === id) ? 'east' : south.some((m) => m.id === id) ? 'south' : 'none');
    expect(group(a.swing?.foe)).not.toBe('none');
    expect(group(b.swing?.foe)).not.toBe('none');
    expect(group(a.swing?.foe)).not.toBe(group(b.swing?.foe));
  });

  it('widens the arc with Wider sweeps', () => {
    const town = fixture(), p = child(town, 'warrior', 'wooden-sword');
    // Seventy degrees off the blow: outside a sword's sixty, inside seventy-five once swept wider.
    const target = foe(town, point(20.5, 20)), side = foe(town, point(20.205, 20.564));
    town.strike(p, target);
    expect(side.health).toBe(100);
    choosePerk(town, 'type:warrior');
    expect(choosePerk(town, 'units:sweeps')).toBe(true);
    town.strike(p, target);
    expect(side.health).toBeLessThan(100);
  });
});

describe('the weapon in hand shapes the blow', () => {
  it('maps weapon shapes to strikes, and tools or bare hands to one target', () => {
    expect(strikeOf('sword').kind).toBe(StrikeKind.Single);
    expect(strikeOf('mace').kind).toBe(StrikeKind.Crush);
    expect(strikeOf('bow').kind).toBe(StrikeKind.Single);
    expect(strikeOf('staff').kind).toBe(StrikeKind.Splash);
    expect(strikeOf('axe').kind).toBe(StrikeKind.Single);
    expect(strikeOf(null).kind).toBe(StrikeKind.Single);
  });
  it.each(['sword', 'spear', 'mace', 'bow'])('hits only the marked foe in a crowd with a %s', (weapon) => {
    const town = fixture(),
      p = fighter(town, point(20, 20), Calling.Warrior, weapon),
      beside = foe(town, point(20.7, 20.3)),
      target = foe(town, point(20.8, 20)),
      behind = foe(town, point(21, 20));
    town.strike(p, target);
    expect(100 - target.health).toBeCloseTo(town.blowStrength(p) * blowTempo(), 4);
    expect([beside.health, behind.health]).toEqual([100, 100]);
    expect(town.hits().filter(hit => hit.attacker === p.id)).toHaveLength(1);
    expect(p.swingAt).toBe(town.clock());
  });
  it('lets a mace stagger its target, delaying its next bite', () => {
    const town = fixture(),
      p = fighter(town, point(20, 20), Calling.Cleric, 'mace'),
      target = foe(town, point(20.8, 20)),
      other = foe(town, point(20.8, 20.6));
    target.ready = other.ready = town.clock();
    town.strike(p, target);
    expect(target.ready).toBeCloseTo(town.clock() + strikeOf('mace').stagger, 5);
    expect(other.health).toBe(100);
    expect(town.hits().at(-1)).toMatchObject({ strike: StrikeKind.Crush, primary: true });
  });
  it('lets a staff bolt splash those around its target', () => {
    const town = fixture(),
      p = fighter(town, point(20, 20), Calling.Mage, 'staff'),
      target = foe(town, point(22, 20)),
      around = [foe(town, point(22.6, 20)), foe(town, point(22, 20.7)), foe(town, point(21.5, 19.5))],
      beyond = foe(town, point(23.5, 20));
    town.strike(p, target);
    expect(around.every((m) => m.health < 100)).toBe(true);
    expect(beyond.health).toBe(100);
    for (const m of around) expect(100 - m.health).toBeCloseTo(town.blowStrength(p) * strikeOf('staff').share * blowTempo(), 4);
  });
  it('lets bare hands and tools strike one target', () => {
    const town = fixture(),
      p = fighter(town, point(20, 20), Calling.Settler, null),
      target = foe(town, point(20.6, 20)),
      beside = foe(town, point(20.6, 20.5));
    town.strike(p, target);
    expect(beside.health).toBe(100);
    expect(town.hits().at(-1)).toMatchObject({ strike: StrikeKind.Single, primary: true });
  });
  it.each([
    [null, 0.55, 0.25], ['mace', 0.75, 0.45], ['sword', 0.8, 0.55], ['spear', 1.2, 0.7],
    ['bow', 3.5, 2.1], ['staff', 3.2, 2.1],
  ] as const)('holds fire until the target is within reach of %s', (weapon, far, near) => {
    const town = fixture(), p = fighter(town, point(20, 20), Calling.Warrior, weapon);
    // Across the screen, a tile is at its widest and a gap between the two bodies is easiest to see.
    const at = (gap: number) => point(20 + gap / Math.SQRT2, 20 - gap / Math.SQRT2);
    const target = foe(town, at(far));
    town.orderHold([p.id]);
    town.fight(p, 0.05);
    expect(target.health).toBe(100);
    expect(p.swingAt).toBe(-1);
    target.position = at(near);
    town.fight(p, 0.05);
    landBlow(town, p);
    expect(target.health).toBeLessThan(100);
  });
  it.each(['bow', 'staff'])('stops a Move to shoot with a %s and resumes when the target leaves reach', (weapon) => {
    const town = fixture(), start = point(20, 20), goal = point(28, 20);
    const p = fighter(town, start, Calling.Settler, weapon), reach = attackReach(p);
    const target = foe(town, point(start.x + reach + 0.25, start.y));
    town.orderMove([p.id], goal);
    town.fight(p, 0.05);
    expect(p.activity).toBe(Activity.Moving);
    expect(target.health).toBe(100);
    town.walk(p, 0.5);
    const firingSpot = { ...p.position };
    town.fight(p, 0.05);
    landBlow(town, p);
    expect(p.activity).toBe(Activity.Fighting);
    expect(p.moving()).toBe(false);
    expect(town.hits().at(-1)).toMatchObject({ creature: target.id, ranged: true });
    expect(p.task).toBe(Activity.Moving);
    expect(p.goal).toEqual(goal);
    target.position = point(firingSpot.x, firingSpot.y + reach + 0.25);
    town.fight(p, 0.05);
    expect(p.activity).toBe(Activity.Moving);
    expect(p.path.at(-1)).toEqual(goal);
    expect(p.position).toEqual(firingSpot);
  });
  it('passes hidden enemies and livestock during a ranged Move', () => {
    const town = fixture(), p = fighter(town, point(20, 20), Calling.Settler, 'bow');
    town.world.seen = [];
    town.reveal(20, 20, 1);
    const hidden = foe(town, point(22, 20));
    const cow = new Monster(town.nextMonster++, -1, point(20.7, 20));
    cow.animal = AnimalKind.Cow;
    cow.angry = true;
    cow.pen = 1;
    town.animals.push(cow);
    town.orderMove([p.id], point(28, 20));
    town.fight(p, 0.05);
    expect(p.activity).toBe(Activity.Moving);
    expect(town.hits()).toHaveLength(0);
    town.reveal(22, 20, 1);
    town.fight(p, 0.05);
    expect(p.foe).toBe(hidden.id);
  });
  it('lets a shooting resident break contact with a fresh Move and engage again beyond the skirmish', () => {
    const town = fixture(), start = point(22, 20), goal = point(31, 20);
    const p = fighter(town, start, Calling.Ranger, 'bow'), reach = attackReach(p);
    const oldFoe = foe(town, point(start.x - reach + 0.2, start.y));
    town.orderMove([p.id], goal);
    town.fight(p, 0.05);
    expect(p.foe).toBe(oldFoe.id);
    const firstHit = oldFoe.health;
    town.orderMove([p.id], goal);
    town.fight(p, 0.05);
    expect(p.activity).toBe(Activity.Moving);
    expect(p.moving()).toBe(true);
    town.walk(p, 0.5);
    const next = foe(town, point(p.position.x + reach - 0.1, p.position.y));
    p.ready = town.clock();
    town.fight(p, 0.05);
    landBlow(town, p);
    expect(p.foe).toBe(next.id);
    expect(p.activity).toBe(Activity.Fighting);
    expect(next.health).toBeLessThan(100);
    expect(oldFoe.health).toBe(firstHit);
  });
  it('marks every bite with the monster’s swing time', () => {
    const town = fixture(),
      p = fighter(town, point(20, 20), Calling.Warrior, 'sword'),
      m = foe(town, point(20.65, 20));
    m.raider = true;
    m.ready = 0;
    town.orderHold([p.id]);
    p.ready = Infinity;
    town.advance(0.1);
    expect(m.swingAt).toBe(-1);
    for (let tick = 0; tick < 30 && m.swingAt < 0; ++tick) town.advance(0.05);
    expect(m.swingAt).toBeGreaterThan(0);
    expect(town.hits().some((hit) => hit.onPerson && hit.person === p.id)).toBe(true);
  });
});
