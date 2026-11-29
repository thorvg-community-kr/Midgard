// Odin's level choices, the kinds of tree child he gives life to, and the mana Give life costs.
import { afterEach, describe, expect, it } from 'vitest';
import { loadSavedTown } from '../../apps/web/src/native/game-application';
import { equippedItem, raisedShield } from '../../packages/engine/src/equipment';
import { distance, point } from '../../packages/engine/src/geometry';
import { actOn, performAct } from '../../packages/engine/src/odin-act';
import { manaMost, odinMana } from '../../packages/engine/src/odin-mana';
import { resetOdinDials, setOdinDials } from '../../packages/engine/src/odin-dials';
import { choosePerk, pendingPerks, perkOffer, perksOf, swapPerk, takeOffered } from '../../packages/engine/src/odin-perks';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { Calling, Monster } from '../../packages/engine/src/person';
import { encodeTown } from '../../packages/engine/src/save-game';
import { TreeSpecies, isSprout, makeSprout, sproutsPerTree } from '../../packages/engine/src/sprouts';
import type { Town } from '../../packages/engine/src/town';
import { toggleType } from '../../packages/engine/src/unit-types';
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
    const arms = [equippedItem(warrior, 'weapon')?.id, equippedItem(warrior, 'tool1')?.id];
    expect(arms.some((id) => ['wooden-spear', 'wooden-axe', 'wooden-sword'].includes(id ?? ''))).toBe(true);
    expect(choosePerk(town, 'units:shields')).toBe(true);
    expect(raisedShield(warrior)?.id).toBe('shield');
    expect(raisedShield(children(town)[0])).toBeNull();
    // Stone gear: the living warrior's arms are made stone at once.
    expect(choosePerk(town, 'units:stone')).toBe(true);
    expect(raisedShield(warrior)?.id).toBe('reinforced-shield');
    const loaded = loadSavedTown(encodeTown(town));
    expect(raisedShield(loaded.person(warrior.id)!)?.id).toBe('reinforced-shield');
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
  it('offers three choices, one swapped once, and keeps what was chosen in a save', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    expect(perkOffer(town)).toBeNull();
    odin.level = 3;
    expect(pendingPerks(town)).toBe(2);
    const offer = perkOffer(town)!;
    expect(offer.cards.length).toBe(3);
    // While only workers can be made, the first card is a new kind of unit.
    expect(offer.cards[0].kind).toBe('type');
    // Homes are offered until taken: without them room stays at twelve.
    expect(offer.cards[1].id).toBe('set:homes');
    const before = offer.cards.map((row) => row.id);
    expect(swapPerk(town, 2)).toBe(true);
    expect(swapPerk(town, 1)).toBe(false);
    const swapped = perkOffer(town)!.cards.map((row) => row.id);
    expect(swapped.slice(0, 2)).toEqual(before.slice(0, 2));
    expect(swapped[2]).not.toBe(before[2]);
    expect(new Set(swapped).size).toBe(3);
    expect(takeOffered(town, 0)).toBe(true);
    expect(pendingPerks(town)).toBe(1);
    expect(perksOf(town)).toEqual([before[0]]);
    const loaded = loadSavedTown(encodeTown(town));
    expect(perksOf(loaded)).toEqual([before[0]]);
    expect(pendingPerks(loaded)).toBe(1);
  });
  it('draws the same cards for the same seed and the same choices', () => {
    const cards = (seed: number) => {
      const town = newOdinTown(seed);
      odinOf(town)!.level = 4;
      const out: string[][] = [];
      for (let i = 0; i < 3; ++i) {
        out.push(perkOffer(town)!.cards.map((row) => row.id));
        takeOffered(town, 1);
      }
      return out;
    };
    expect(cards(11)).toEqual(cards(11));
  });
});

describe("Odin's mana", () => {
  it('is spent by Give life, refused without enough, given back a little by a kill near him and kept by a save', () => {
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
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    giveLife(town);
    giveLife(town);
    expect(odinMana(town)).toBe(60);
    town.rewardExperience(odin, odin.experienceToNextLevel());
    expect(odin.level).toBe(2);
    expect(odinMana(town)).toBe(100);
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
