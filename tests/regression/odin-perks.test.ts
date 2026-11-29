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
import { choosePerk, pendingPerks, perkOffer, perksOf, swapPerk, takeOffered, unitStatsFor } from '../../packages/engine/src/odin-perks';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { Calling, Monster } from '../../packages/engine/src/person';
import { encodeTown } from '../../packages/engine/src/save-game';
import { TreeSpecies, isSprout, makeSprout, sproutsPerTree } from '../../packages/engine/src/sprouts';
import type { Town } from '../../packages/engine/src/town';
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
    expect(choosePerk(town, 'units:shields')).toBe(false);
    expect(choosePerk(town, 'type:warrior')).toBe(true);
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
    for (const { id } of unitTypes) if (id !== 'worker') expect(choosePerk(town, 'type:' + id)).toBe(true);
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
  it('offers only Roads, then the three founding choices even when combat earns both levels before camp', () => {
    const town = newOdinTown(5), odin = odinOf(town)!;
    town.rewardExperience(odin, 25);
    expect(odin.level).toBe(3);
    expect(ids(town)).toEqual(['set:roads']);
    expect(swapPerk(town, 0)).toBe(false);
    expect(takeOffered(town, 0)).toBe(true);
    const loaded = loadSavedTown(encodeTown(town));
    expect(ids(loaded)).toEqual(['set:yards', 'life:more', 'mana:flow']);
    expect(swapPerk(loaded, 1)).toBe(false);
    expect(takeOffered(loaded, 0)).toBe(true);
    expect(pendingPerks(loaded)).toBe(0);
  });
  it('pays the missing experience at completion and never pays again on load or another road', () => {
    const town = newOdinTown(5), odin = odinOf(town)!;
    town.rewardExperience(odin, 3);
    expect(town.place(Structure.Camp, town.world.camp(), 0)).toBe(true);
    expect([odin.level, odin.experience]).toEqual([1, 3]);
    town.completeConstruction();
    expect([odin.level, odin.experience]).toEqual([2, 0]);
    takeOffered(town, 0);
    const door = town.camp()!.door();
    const path = [sharpAnchor(door), sharpAnchor(point(door.x + 4, door.y))];
    town.roads().add(path, 0.3);
    const loaded = loadSavedTown(encodeTown(town)), player = odinOf(loaded)!;
    expect([player.level, player.experience, ids(loaded)]).toEqual([2, 0, undefined]);
    loaded.completeConstruction();
    expect([player.level, player.experience, ids(loaded)]).toEqual([3, 0, ['set:yards', 'life:more', 'mana:flow']]);
    takeOffered(loaded, 2);
    loaded.rewardExperience(player, 4);
    loaded.roads().add(path, 0);
    loaded.completeConstruction();
    const saved = odinOf(loadSavedTown(encodeTown(loaded)))!;
    expect([saved.level, saved.experience]).toEqual([3, 4]);
  });
  it('still awards both construction levels when Odin learned Roads in a fight, even across a reload', () => {
    const town = newOdinTown(11), odin = odinOf(town)!;
    town.rewardExperience(odin, 8);
    takeOffered(town, 0);
    expect(town.place(Structure.Camp, town.world.camp(), 0)).toBe(true);
    town.completeConstruction();
    expect([odin.level, ids(town)]).toEqual([3, ['set:yards', 'life:more', 'mana:flow']]);
    takeOffered(town, 2);
    const door = town.camp()!.door();
    const path = [sharpAnchor(door), sharpAnchor(point(door.x + 4, door.y))];
    const road = town.roads().add(path, 0.3);
    town.completeConstruction();
    expect([odin.level, perkOffer(town)?.fixed]).toEqual([4, false]);
    town.roads().remove(road);
    const loaded = loadSavedTown(encodeTown(town));
    loaded.roads().add(path, 0.3);
    loaded.completeConstruction();
    expect(odinOf(loaded)!.level).toBe(4);
  });
  it('draws the third offer by seed, keeps Homes until chosen, and saves a single swap', () => {
    const draw = (seed: number) => {
      const town = newOdinTown(seed);
      odinOf(town)!.level = 5;
      takeOffered(town, 0);
      takeOffered(town, 0);
      return town;
    };
    const town = draw(5);
    expect(ids(town)).toEqual(['type:archer', 'set:homes', 'odin:blow']);
    expect(ids(draw(11))).not.toEqual(ids(town));
    expect(swapPerk(town, 2)).toBe(true);
    expect(swapPerk(town, 1)).toBe(false);
    const loaded = loadSavedTown(encodeTown(town));
    expect(ids(loaded)).toEqual(ids(town));
    expect(ids(loaded)![2]).not.toBe('odin:blow');
    expect(swapPerk(loaded, 0)).toBe(false);
    expect(takeOffered(loaded, 0)).toBe(true);
    expect(perksOf(loaded)).toEqual(['set:roads', 'set:yards', 'type:archer']);
    expect(ids(loaded)![1]).toBe('set:homes');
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
      expect(buildingSets.filter(set => setOpen(loaded, set)).map(set => set.id)).toEqual(['roads', 'yards']);
      expect(perkOffer(loaded)?.fixed).toBe(false);
      expect(ids(loaded)![1]).toBe('set:homes');
    }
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
    town.told.push('perk:mana:flow');
    advance(town, 5);
    expect(odinMana(town)).toBe(80);
    // Coming back to another Give life's worth shows the bar.
    expect(lastManaChange(town)?.after).toBe(80);
  });
  afterEach(resetOdinDials);
  it("takes its cost, refill, maximum and Odin's level pace from the settings, and resets to the game's own", () => {
    setOdinDials({ giveLife: 30, perKill: 5, most: 150, levels: 2 });
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    expect([odinMana(town), manaMost(town), odin.experienceToNextLevel()]).toEqual([150, 150, 4]);
    setOdinDials({ levels: 1 });
    expect(odin.experienceToNextLevel()).toBe(8);
    giveLife(town);
    expect(odinMana(town)).toBe(120);
    setOdinDials({ levels: 0.01 });
    const child = makeSprout(town, TreeSpecies.GreenFir, point(odin.position.x + 2, odin.position.y));
    const foe = new Monster(town.nextMonster++, 0, { ...child.position });
    foe.health = 1;
    town.beasts.push(foe);
    town.hurtCreature(foe, 5, child);
    expect(odinMana(town)).toBe(125);
    // Back to the game's own: what he has spent stays spent.
    resetOdinDials();
    expect([manaMost(town), odinMana(town)]).toEqual([100, 75]);
  });
});
