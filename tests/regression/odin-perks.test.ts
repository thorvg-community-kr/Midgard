import { payAllRemains } from '../../packages/engine/src/town-tick';
import { Building } from '../../packages/engine/src/town-models';
// Odin's level choices, the kinds of tree child he gives life to, and the mana Give life costs.
import { afterEach, describe, expect, it } from 'vitest';
import { loadSavedTown } from '../../apps/web/src/native/game-application';
import { Structure } from '../../packages/engine/src/building-catalog';
import { buildingSets, setOpen } from '../../packages/engine/src/building-sets';
import { sharpAnchor } from '../../packages/engine/src/road-network';
import { equippedItem, raisedShield } from '../../packages/engine/src/equipment';
import { distance, point } from '../../packages/engine/src/geometry';
import { actOn, performAct } from '../../packages/engine/src/odin-act';
import { lastManaChange, manaMost, odinMana, spendGiveLife } from '../../packages/engine/src/odin-mana';
import { resetOdinDials, setOdinDials } from '../../packages/engine/src/odin-dials';
import { choosePerk, pendingPerks, perkOffer, swapPerk, takeOffered, unitStatsFor } from '../../packages/engine/src/odin-perks';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { Calling, Monster } from '../../packages/engine/src/person';
import { encodeTown } from '../../packages/engine/src/save-game';
import { TreeSpecies, isSprout, makeSprout, sproutsPerTree } from '../../packages/engine/src/sprouts';
import { Town } from '../../packages/engine/src/town';
import { toggleType, unitTypes } from '../../packages/engine/src/unit-types';
import { treePosition } from '../../packages/engine/src/world-map';

function advance(town: Town, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 10); ++i) town.advance(0.1);
}
/** Odin stands by the nearest tree and Acts on it; returns the act. */
function actOnTree(town: Town) {
  const map = town.world,
    odin = odinOf(town)!;
  let best: { cell: number; foot: { x: number; y: number }; gap: number } | null = null;
  for (let y = 0; y < map.height(); y++)
    for (let x = 0; x < map.width(); x++) {
      const trees = map.at(x, y).trees;
      if (!trees) continue;
      const foot = treePosition(map, x, y, trees - 1),
        gap = distance(foot, odin.position);
      if (!best || gap < best.gap) best = { cell: y * map.width() + x, foot, gap };
    }
  odin.position = town.grid.nearestWalkable(point(best!.foot.x + 0.6, best!.foot.y + 0.6));
  town.reveal(best!.foot.x, best!.foot.y, 3);
  return actOn(town, 'tree', best!.cell)!;
}
function giveLife(town: Town): void {
  const act = actOnTree(town);
  expect(act.kind).toBe('wake');
  expect(performAct(town, act)).toBe(true);
  advance(town, 1.3);
}
const children = (town: Town) => town.folk.filter((p) => isSprout(p) && p.health > 0);

describe('the kinds of tree child', () => {
  it('gives life as the kind Odin has toggled and equips warriors with shields through training', () => {
    const town = newOdinTown(5);
    giveLife(town);
    expect(children(town).map((p) => p.calling)).toEqual([Calling.Settler]);
    // Warriors are open from the start (the user, 2026-12-01: "make the warrior unlocked by default"): never offered.
    expect(choosePerk(town, 'type:warrior')).toBe(false);
    toggleType(town, 'warrior');
    expect(actOnTree(town).word).toBe('Give life: warrior');
    giveLife(town);
    const warrior = children(town).at(-1)!;
    expect(warrior.calling).toBe(Calling.Warrior);
    expect(raisedShield(warrior)).toBeNull();
    expect(warrior.unitStats?.trained).toBe(false);
    const arms = [equippedItem(warrior, 'weapon')?.id, equippedItem(warrior, 'tool1')?.id];
    expect(arms.some((id) => ['wooden-spear', 'wooden-axe', 'wooden-sword'].includes(id ?? ''))).toBe(true);
    expect(choosePerk(town, 'units:shields')).toBe(true);
    expect(raisedShield(warrior)?.id).toBe('shield');
    expect(warrior.unitStats?.trained).toBe(true);
    expect(raisedShield(children(town)[0])).toBeNull();
    // Stone gear: the living warrior's arms are made stone at once.
    expect(choosePerk(town, 'units:stone')).toBe(true);
    expect(raisedShield(warrior)?.id).toBe('reinforced-shield');
    const loaded = loadSavedTown(encodeTown(town));
    expect(raisedShield(loaded.person(warrior.id)!)?.id).toBe('reinforced-shield');
    expect(loaded.person(warrior.id)?.unitStats?.trained).toBe(true);
  });
  it('marks only the kinds affected by each role upgrade as trained', () => {
    const town = newOdinTown(5);
    const trained = () => unitTypes.filter(({ id }) => unitStatsFor(town, id).trained).map(({ id }) => id);
    for (const { id } of unitTypes) if (id !== 'worker' && id !== 'warrior') expect(choosePerk(town, 'type:' + id)).toBe(true);
    expect(choosePerk(town, 'units:health')).toBe(true);
    expect(choosePerk(town, 'units:stone')).toBe(true);
    expect(trained()).toEqual([]);
    expect(choosePerk(town, 'units:sweeps')).toBe(true);
    expect(trained()).toEqual(['warrior', 'breaker']);
    expect(choosePerk(town, 'units:healing')).toBe(true);
    expect(trained()).toEqual(['warrior', 'mage', 'breaker']);
    expect(choosePerk(town, 'units:work')).toBe(true);
    expect(trained()).toEqual(['worker', 'warrior', 'mage', 'breaker']);
    expect(choosePerk(town, 'units:archer')).toBe(true);
    expect(trained()).toEqual(unitTypes.map(({ id }) => id));
  });
  it('makes one more tree child from each tree for every "One more from each tree"', () => {
    const town = newOdinTown(5);
    expect(sproutsPerTree(town)).toBe(1);
    choosePerk(town, 'life:more');
    giveLife(town);
    expect(children(town).length).toBe(2);
  });
});

describe('a level gained', () => {
  const ids = (town: Town) => perkOffer(town)?.cards.map(card => card.id);
  it('keeps the founding offers in order when combat earns them before the first tent', () => {
    const town = newOdinTown(5), odin = odinOf(town)!;
    town.rewardExperience(odin, 250);
    expect(ids(town)).toEqual(['set:campfire']);
    expect(swapPerk(town, 0)).toBe(false);
    expect(takeOffered(town, 0)).toBe(true);
    const loaded = loadSavedTown(encodeTown(town));
    expect(ids(loaded)).toEqual(['set:roads']);
    takeOffered(loaded, 0);
    expect(ids(loaded)).toEqual(['set:yards', 'life:more', 'rune:mana']);
    takeOffered(loaded, 2);
    expect(ids(loaded)).toEqual(['set:yards', 'life:more', 'rune:mana']);
    takeOffered(loaded, 1);
    expect(ids(loaded)).toEqual(['set:yards', 'life:more', 'rune:mana']);
    expect(swapPerk(loaded, 0)).toBe(false);
    takeOffered(loaded, 0);
    expect(ids(loaded)).toEqual(['set:stores']);
  });
  it('gives one level for each first completion and deals the fifth offer by seed', () => {
    let town = newOdinTown(5);
    const at = town.map().camp();
    const build = (kind: Structure, dx: number) => {
      const b = new Building(town.nextId++, kind, point(at.x + dx, at.y), 0, 0);
      b.progress = 0.5;
      town.placed.push(b);
      town.completeConstruction();
    };
    town.rewardExperience(odinOf(town)!, 3);
    build(Structure.Tent, 0);
    expect([odinOf(town)!.level, odinOf(town)!.experience, ids(town)]).toEqual([2, 0, ['set:campfire']]);
    takeOffered(town, 0);
    build(Structure.Campfire, 2);
    expect(ids(town)).toEqual(['set:roads']);
    takeOffered(town, 0);
    const path = [sharpAnchor(point(at.x, at.y+2)), sharpAnchor(point(at.x+3, at.y+2))];
    const road = town.roads().add(path, 0.4);
    town.completeConstruction();
    expect(ids(town)).toEqual(['set:yards', 'life:more', 'rune:mana']);
    takeOffered(town, 0);
    build(Structure.Quarry, 5);
    expect(ids(town)).toEqual(['set:stores']);
    takeOffered(town, 0);
    build(Structure.WoodStore, 8);
    // Warriors are open from the start and the units' rows live at the training ground.
    expect([odinOf(town)!.level, ids(town)]).toEqual([6, ['type:breaker', 'set:homes', 'type:mage']]);
    expect(swapPerk(town, 2)).toBe(true);
    town = loadSavedTown(encodeTown(town));
    expect(swapPerk(town, 1)).toBe(false);
    takeOffered(town, 0);
    town.roads().remove(road);
    town.roads().add(path, 0.5);
    build(Structure.Tent, 11);
    build(Structure.Campfire, 13);
    build(Structure.Lumberyard, 15);
    build(Structure.Storehouse, 18);
    expect([odinOf(town)!.level, pendingPerks(town)]).toEqual([6, 0]);
    town.rewardExperience(odinOf(town)!, odinOf(town)!.experienceToNextLevel());
    expect(ids(town)![1]).toBe('set:homes');
  });
  it('still gives a construction level after Odin chose its card in combat', () => {
    const town = newOdinTown(11), odin = odinOf(town)!;
    town.rewardExperience(odin, 12);
    takeOffered(town, 0);
    expect(town.place(Structure.Tent, town.map().camp(), 0)).toBe(true);
    town.completeConstruction();
    expect([odin.level, ids(town)]).toEqual([3, ['set:roads']]);
  });
  it('loads old camp and ringfort stock into the same pouch and keeps it through clearing and reloading', () => {
    const old = new Town(5), at = old.map().camp();
    for (const [index, kind] of [Structure.Camp, Structure.Palisade].entries()) {
      const fort = new Building(old.nextId++, kind, point(at.x + index * 8, at.y), 0, 0);
      fort.village = fort.id;
      old.placed.push(fort);
      old.foundSettlement(fort.id);
      old.villages[index].stock.wood = index ? 80 : 60;
    }
    old.provisions.stock.wood = 7;
    const town = loadSavedTown(encodeTown(old));
    expect(town.placed.map(b => b.kind)).toEqual([Structure.Camp, Structure.Palisade]);
    expect(town.stock().wood).toBe(147);
    expect(town.villages.map(v => v.stock.wood)).toEqual([0, 0]);
    town.raze(town.placed[0].id);
    const loaded = loadSavedTown(encodeTown(town));
    expect(loaded.stock().wood).toBe(147);
  });
  it('keeps starting tools from an older save with a choice or an existing road', () => {
    for (const hadRoad of [false, true]) {
      const town = newOdinTown(5);
      odinOf(town)!.level = 3;
      if (hadRoad) {
        const at = town.world.camp();
        town.roads().add([sharpAnchor(at), sharpAnchor(point(at.x + 4, at.y))], 0.25);
      } else town.told.push('perk:mana:flow');
      const loaded = loadSavedTown(encodeTown(town));
      expect(buildingSets.filter(set => setOpen(loaded, set)).map(set => set.id)).toEqual(['campfire', 'roads', 'yards']);
      expect(perkOffer(loaded)?.fixed).toBe(false);
      expect(ids(loaded)![1]).toBe('set:homes');
    }
  });
});

describe('levels that keep coming', () => {
  // The user, 2026-11-30: "A level-up interval of about 15 to 20 seconds would be good." Levels go on far past a hundred.
  it('takes Odin past a hundred levels, keeps them in a save and always has three choices to offer', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    town.rewardExperience(odin, 30000);
    expect(odin.level).toBeGreaterThan(200);
    expect(loadSavedTown(encodeTown(town)).folk.find((p) => p.id === odin.id)!.level).toBe(odin.level);
    for (let i = 0; i < 150; ++i) expect(takeOffered(town, 0)).toBe(true);
    expect(perkOffer(town)?.cards).toHaveLength(3);
  });
});

describe("Odin's mana", () => {
  it('is spent by Give life, refused without enough, given back a little by a kill near him and kept by a save', () => {
    // What comes back with time is held here: its own test is below.
    setOdinDials({ perSecond: 0 });
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    expect(odinMana(town)).toBe(100);
    giveLife(town);
    expect(odinMana(town)).toBe(80);
    for (let i = 0; i < 4; ++i) giveLife(town);
    expect(odinMana(town)).toBe(0);
    const act = actOnTree(town);
    expect([act.kind, act.note]).toEqual(['fell', 'Not enough mana']);
    // A level gained would fill the mana: keep the next level out of this kill's reach.
    setOdinDials({ levels: 0.01 });
    const child = makeSprout(town, TreeSpecies.GreenFir, point(odin.position.x + 2, odin.position.y));
    const foe = new Monster(town.nextMonster++, 0, { ...child.position });
    foe.health = 1;
    town.beasts.push(foe);
    town.hurtCreature(foe, 5, child);
    payAllRemains(town);
    expect(odin.level).toBe(1);
    expect(odinMana(town)).toBe(2);
    expect(odinMana(loadSavedTown(encodeTown(town)))).toBe(2);
  });
  // The user, 2026-11-29: "When he levels up, fill the mana completely."
  it('fills up when Odin gains a level', () => {
    // What comes back with time is held here: its own test is below.
    setOdinDials({ perSecond: 0 });
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    giveLife(town);
    giveLife(town);
    expect(odinMana(town)).toBe(60);
    town.rewardExperience(odin, odin.experienceToNextLevel());
    expect(odin.level).toBe(2);
    expect(odinMana(town)).toBe(100);
  });
  it('comes back with time, one a second and one more for each Welling mana, the bar only at a Give life\'s worth', () => {
    const town = newOdinTown(5);
    expect(spendGiveLife(town) && spendGiveLife(town)).toBe(true);
    expect(odinMana(town)).toBe(60);
    const spent = lastManaChange(town);
    // Ten seconds and a half give back ten, quietly.
    advance(town, 10.5);
    expect(odinMana(town)).toBe(70);
    expect(lastManaChange(town)).toBe(spent);
    // The Rune of Mana (Welling mana is one of its rows now): a larger maximum fills what it adds, and one more a second.
    town.told.push('perk:rune:mana');
    advance(town, 5);
    expect(odinMana(town)).toBe(120);
    expect(lastManaChange(town)?.after).toBe(120);
  });
  afterEach(resetOdinDials);
  it("takes its cost, refill, maximum and Odin's level pace from the settings, and resets to the game's own", () => {
    setOdinDials({ giveLife: 30, perKill: 5, most: 150, levels: 2 });
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    expect([odinMana(town), manaMost(town), odin.experienceToNextLevel()]).toEqual([150, 150, 5]);
    setOdinDials({ levels: 1 });
    expect(odin.experienceToNextLevel()).toBe(10);
    giveLife(town);
    expect(odinMana(town)).toBe(120);
    setOdinDials({ levels: 0.01 });
    const child = makeSprout(town, TreeSpecies.GreenFir, point(odin.position.x + 2, odin.position.y));
    const foe = new Monster(town.nextMonster++, 0, { ...child.position });
    foe.health = 1;
    town.beasts.push(foe);
    town.hurtCreature(foe, 5, child);
    payAllRemains(town);
    expect(odinMana(town)).toBe(125);
    // Back to the game's own: what he has spent stays spent.
    resetOdinDials();
    expect([manaMost(town), odinMana(town)]).toEqual([100, 75]);
  });
});

describe('the offers after the founding', () => {
  /** A town past the founding sets and Homes, with Workshops the one set left to open and `levels` choices waiting. */
  function pastHomes(levels: number): Town {
    const town = newOdinTown(5);
    for (const id of ['set:campfire', 'set:roads', 'set:yards', 'set:stores', 'set:homes', 'set:training', 'set:defence']) town.told.push('perk:' + id);
    odinOf(town)!.level = 1 + 7 + levels;
    return town;
  }
  it('does not hold a building set the player passes over in every offer', () => {
    const town = pastHomes(12), offered: boolean[] = [];
    for (let i = 0; i < 12; ++i) {
      const cards = perkOffer(town)!.cards.map((card) => card.id);
      offered.push(cards.includes('set:workshops'));
      expect(takeOffered(town, cards.indexOf('set:workshops') === 0 ? 1 : 0)).toBe(true);
    }
    // Eight of twelve since the tree children's rows left the cards (2026-12-02): still not every offer.
    expect(offered.filter(Boolean).length).toBe(8);
  });
  it('counts a rare card twice and takes only one choice for it', () => {
    const town = pastHomes(2);
    expect(choosePerk(town, 'units:blow', true)).toBe(true);
    expect([unitStatsFor(town, 'worker').blow / unitStatsFor(newOdinTown(5), 'worker').blow, pendingPerks(town)]).toEqual([1.4, 1]);
    // A row that can be chosen only so often is never counted twice.
    expect(choosePerk(town, 'odin:pace', true)).toBe(true);
    expect(town.told.filter((entry) => entry.endsWith('odin:pace')).length).toBe(1);
  });
});
