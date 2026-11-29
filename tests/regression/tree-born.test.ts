// The tree-born game: Odin alone on the founding shore gives trees life, and their children are his people.
import { describe, expect, it } from 'vitest';
import { loadSavedTown } from '../../apps/web/src/native/game-application';
import { Product, Structure } from '../../packages/engine/src/building-catalog';
import { carryLimit, heldAmount } from '../../packages/engine/src/carried-resources';
import { CombatCue } from '../../packages/engine/src/combat-events';
import { armorProtection, attackDamage, attackReach, raisedShield, workEfficiency } from '../../packages/engine/src/equipment';
import { dealGear, heldGear } from '../../packages/engine/src/sprout-gear';
import { distance, point } from '../../packages/engine/src/geometry';
import { actOn, performAct } from '../../packages/engine/src/odin-act';
import { setShare } from '../../packages/engine/src/odin-band';
import { newOdinTown, odinOf, steerOdin } from '../../packages/engine/src/odin-player';
import { Activity, Calling, Monster, Race, TreeWorkKind, type Person } from '../../packages/engine/src/person';
import { sharpAnchor } from '../../packages/engine/src/road-network';
import { encodeTown } from '../../packages/engine/src/save-game';
import { choosePerk } from '../../packages/engine/src/odin-perks';
import { GoalBranch, buildingUnlock, currentGoal, everyGoal, goalProgress, toolAvailable } from '../../packages/engine/src/settlement-progression';
import { structureOpen } from '../../packages/engine/src/building-sets';
import { buildMenuGroups, toolName } from '../../apps/web/src/native/build-menu-tools';
import {
  TreeSpecies,
  isSprout,
  makeSprout,
  sproutCount,
  sproutRoom,
  sproutStyle,
  treeBornGame,
  treeSpecies,
} from '../../packages/engine/src/sprouts';
import { Town } from '../../packages/engine/src/town';
import { gateOrder, updateGateOpenings } from '../../packages/engine/src/gate-progression';
import { Building } from '../../packages/engine/src/town-models';
import { treePosition } from '../../packages/engine/src/world-map';
import { Terrain } from '../../packages/engine/src/world-types';
import { treeAt, TreeKind } from '../../packages/native-renderer/src/tree-painter';

function advance(town: Town, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 10); ++i) town.advance(0.1);
}
/** The nearest tree of a species to Odin: its cell, its foot and how far it is. */
function nearest(town: Town, species: TreeSpecies): { cell: number; foot: { x: number; y: number }; gap: number } {
  const map = town.world,
    odin = odinOf(town)!;
  let best: { cell: number; foot: { x: number; y: number }; gap: number } | null = null;
  for (let y = 0; y < map.height(); y++)
    for (let x = 0; x < map.width(); x++) {
      const trees = map.at(x, y).trees;
      if (!trees || treeSpecies(map, x, y, trees - 1) !== species) continue;
      const foot = treePosition(map, x, y, trees - 1),
        gap = distance(foot, odin.position);
      if (!best || gap < best.gap) best = { cell: y * map.width() + x, foot, gap };
    }
  return best!;
}
/** Odin stands by the nearest tree of the species and gives it life; returns the cell. */
function giveLife(town: Town, species = TreeSpecies.GreenFir): number {
  const odin = odinOf(town)!,
    tree = nearest(town, species);
  odin.position = town.grid.nearestWalkable(point(tree.foot.x + 0.6, tree.foot.y + 0.6));
  town.reveal(tree.foot.x, tree.foot.y, 3);
  const act = actOn(town, 'tree', tree.cell)!;
  expect(act.kind).toBe('wake');
  expect(performAct(town, act)).toBe(true);
  advance(town, 1.3);
  return tree.cell;
}
const quest = (town: Town) => everyGoal()[currentGoal(town, GoalBranch.Core)]?.title;
const stand = (town: Town, kind: Structure, at = town.world.camp()): Building => {
  const b = new Building(town.nextId++, kind, { ...at }, 0, 0);
  town.placed.push(b);
  if (kind === Structure.Camp) town.foundSettlement(b.id);
  return b;
};
const sproutsOf = (town: Town): Person[] => town.folk.filter((p) => isSprout(p));

describe('a new game', () => {
  it('starts with Odin alone and no residents', () => {
    const town = newOdinTown(5);
    expect(town.folk.map((p) => p.name)).toEqual(['Odin']);
    expect(treeBornGame(town)).toBe(true);
    expect(quest(town)).toBe('Give a tree life');
  });
});

describe('a tree child', () => {
  it('is one unit: its own fixed numbers plus the numbers of what it is handed, and nothing else', () => {
    const town = newOdinTown(5),
      at = odinOf(town)!.position,
      fighter = makeSprout(town, TreeSpecies.GreenFir, at),
      worker = makeSprout(town, TreeSpecies.Snag, at);
    // The tree gives a style and nothing more: both hold their own wooden tools and are the same. Born workers, they
    // have quicker hands and take half again of what a wooden tool gives a resident over bare hands (0.1); held as a
    // weapon the axe adds a fifth of its 1.
    expect([fighter, worker].map(sproutStyle)).toEqual([TreeSpecies.GreenFir, TreeSpecies.Snag]);
    for (const p of [fighter, worker]) {
      expect(heldGear(p).map((item) => item.id)).toEqual(['wooden-axe', 'wooden-pick', 'wooden-mallet', 'wooden-shovel']);
      expect(+p.vitalityMultiplier().toFixed(2)).toBe(0.4);
      expect([+attackDamage(p).toFixed(6), attackReach(p), armorProtection(p)]).toEqual([0.45, 0.45, 0]);
      expect(+workEfficiency(p, 'woodcutting').toFixed(6)).toBe(0.45);
      expect(+workEfficiency(p, 'mining').toFixed(6)).toBe(0.45);
      // What it holds does not count against what it gathers.
      expect(carryLimit(p)).toBe(19);
    }
    // An iron sword upgrades the wooden sword's damage with its item tier. A tree child uses no levels or attributes.
    dealGear([fighter], { sword: 1, 'iron-shield': 1, 'mail-armor': 1 });
    const ironBlow = 3.34 * (0.25 + 3 * 0.2) / (0.25 + 0.2);
    expect(attackDamage(fighter)).toBeCloseTo(ironBlow, 6);
    expect([attackReach(fighter), armorProtection(fighter), raisedShield(fighter)?.block]).toEqual([0.62, 0.2, 0.32]);
    // No level: nothing is learned, and a level would change nothing.
    expect(fighter.gainExperience(10000)).toBe(0);
    fighter.level = 40;
    expect(attackDamage(fighter)).toBeCloseTo(ironBlow, 6);
    expect(+fighter.vitalityMultiplier().toFixed(2)).toBe(0.4);
  });
  it('musters an opening scout that takes three ranged hits or two wooden sword strikes', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    expect(town.place(Structure.Camp, town.world.camp(), 0)).toBe(true);
    town.placed[0].progress = 1;
    // The first tree child wakes the nearest place.
    makeSprout(town, TreeSpecies.GreenFir, odin.position);
    updateGateOpenings(town);
    expect(town.sendPack(gateOrder(town)[0])).toBe(1);
    const raider = town.beasts.at(-1)!,
      blows = (id: string | null) => {
        const p = makeSprout(town, TreeSpecies.GreenFir, odin.position);
        if (id) dealGear([p], { [id]: 1 });
        return Math.ceil(raider.health / attackDamage(p));
      };
    expect(raider.health).toBe(5);
    // The worker's fallback tool stays light. Fighters and better gear do more damage.
    expect([null, 'short-bow', 'wooden-staff', 'wooden-sword', 'sword'].map(blows)).toEqual([12, 3, 3, 2, 1]);
  });
  it('has no needs: a day of work leaves it fed, rested, homeless and unpaid, and it never lies down', () => {
    const town = newOdinTown(5);
    stand(town, Structure.Camp);
    stand(town, Structure.Tent, point(town.world.camp().x + 3, town.world.camp().y));
    const p = makeSprout(town, TreeSpecies.GreenFir, odinOf(town)!.position);
    p.health = 0.3;
    let slept = false;
    for (let i = 0; i < 3200; ++i) {
      town.advance(0.1);
      // A day of work, not a fight: no raider is let near it.
      town.beasts = town.beasts.filter((m) => !m.raider);
      slept ||= p.activity === Activity.Sleeping || p.activity === Activity.Eating || p.activity === Activity.Drinking;
    }
    expect(town.days).toBe(1);
    expect(slept).toBe(false);
    expect([p.food, p.hydration, p.rest, p.stress]).toEqual([1, 1, 1, 0]);
    expect([p.home, p.purse, p.unpaid]).toEqual([-1, 0, false]);
    expect(p.autoMode).toBe(true);
    expect(town.stock().wood + heldAmount(p, Product.Wood)).toBeGreaterThan(0);
  });
  it('is gone at once when struck down: no fall, no notice, nobody remembered, and a cue for the picture', () => {
    const town = newOdinTown(5),
      p = makeSprout(town, TreeSpecies.RussetFir, odinOf(town)!.position);
    // The first tree child wakes the nearest place, which is told: count from after that.
    town.advance(0.1);
    const notices = town.notices.length;
    p.health = 0;
    town.strikeDown(p, 'Killed by monsters');
    expect(p.downedAt).toBe(-1);
    const cue = town.events.at(-1)!;
    expect([cue.cue, cue.person, cue.amount]).toEqual([CombatCue.SproutLost, p.id, TreeSpecies.RussetFir]);
    town.advance(0.1);
    expect(town.folk.map((q) => q.name)).toEqual(['Odin']);
    expect(town.fallen).toEqual([]);
    expect(town.notices.length).toBe(notices);
  });
});

describe('Odin', () => {
  it('cannot die: struck down he lies a moment and stands again at the seat, whole, with one line and no alert', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!,
      camp = stand(town, Structure.Camp);
    odin.position = town.grid.nearestWalkable(point(camp.center.x + 9, camp.center.y + 2));
    const follower = makeSprout(town, TreeSpecies.RussetFir, odin.position);
    setShare(town, 1);
    expect(town.band.members).toEqual([follower.id]);
    odin.health = 0;
    town.strikeDown(odin, 'Killed by monsters');
    expect(town.notices.at(-1)).toBe('Odin has fallen. He will stand again at the camp.');
    // His band goes back to work while he lies; the share stays as the player set it.
    expect(town.band.members).toEqual([]);
    advance(town, 5);
    expect(odin.downedAt).toBeGreaterThanOrEqual(0);
    expect(town.band.members).toEqual([]);
    advance(town, 1.5);
    expect(odin.downedAt).toBe(-1);
    expect(odin.health).toBe(1);
    expect(distance(odin.position, camp.threshold())).toBeLessThan(1.5);
    // Standing again, the same share follows him.
    advance(town, 0.5);
    expect([town.band.share, town.band.members]).toEqual([1, [follower.id]]);
  });
  it('learns from what his tree children kill near him', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!,
      near = makeSprout(town, TreeSpecies.RussetFir, point(odin.position.x + 3, odin.position.y)),
      far = makeSprout(town, TreeSpecies.RussetFir, point(odin.position.x + 20, odin.position.y));
    const foe = (at: Person) => {
      const m = new Monster(town.nextMonster++, 0, { ...at.position });
      m.health = 1;
      town.beasts.push(m);
      return m;
    };
    town.hurtCreature(foe(far), 5, far);
    expect(odin.experience).toBe(0);
    town.hurtCreature(foe(near), 5, near);
    expect(odin.experience).toBeGreaterThan(0);
    expect(near.experience).toBe(0);
  });
});

describe('trees', () => {
  it.each([5, 11, 42])('grow green firs at hand and russet firs a short walk off on the founding shore (seed %i)', (seed) => {
    const town = newOdinTown(seed);
    expect(nearest(town, TreeSpecies.GreenFir).gap).toBeLessThan(4);
    expect(nearest(town, TreeSpecies.RussetFir).gap).toBeLessThan(12);
  });
  it('have their species from the land, and look like what they give', () => {
    const map = newOdinTown(5).world;
    let checked = 0;
    for (let y = 0; y < map.height(); y++)
      for (let x = 0; x < map.width(); x++) {
        const tile = map.at(x, y);
        if (!tile.trees) continue;
        const species = treeSpecies(map, x, y, 0),
          drawn = treeAt(map, x, y, 0);
        if (tile.terrain === Terrain.Frost) expect(species).toBe(TreeSpecies.SnowTree);
        if (tile.terrain === Terrain.Ash) expect(species).toBe(TreeSpecies.Snag);
        expect(drawn.kind).toBe(
          species === TreeSpecies.SnowTree ? TreeKind.SnowySpruce : species === TreeSpecies.Snag ? TreeKind.Snag : TreeKind.Fir,
        );
        // A green fir is drawn plainly green, a russet fir plainly russet.
        if (species === TreeSpecies.GreenFir) expect(drawn.shoreLife).toBeGreaterThanOrEqual(0.7);
        if (species === TreeSpecies.RussetFir) expect(drawn.shoreLife).toBeLessThanOrEqual(0.3);
        ++checked;
      }
    expect(checked).toBeGreaterThan(1000);
  });
});

describe('Give life', () => {
  it('turns a tree into a tree child in its style, with no wood, and walking away gives nothing', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!,
      tree = nearest(town, TreeSpecies.GreenFir),
      before = town.world.tiles[tree.cell].trees;
    odin.position = town.grid.nearestWalkable(point(tree.foot.x + 0.6, tree.foot.y + 0.6));
    expect(performAct(town, actOn(town, 'tree', tree.cell)!)).toBe(true);
    advance(town, 0.5);
    steerOdin(town, point(1, 0));
    advance(town, 2);
    steerOdin(town, point());
    expect(sproutCount(town)).toBe(0);
    expect(town.world.tiles[tree.cell].trees).toBe(before);
    const cell = giveLife(town);
    expect(sproutsOf(town).map((p) => p.name)).toEqual(['Tree child']);
    expect(distance(sproutsOf(town)[0].position, odin.position)).toBeLessThan(2);
    const made = town.timberEvents.at(-1)!;
    expect([made.kind, made.cell, made.units, made.species]).toEqual([TreeWorkKind.Wake, cell, 1, TreeSpecies.GreenFir]);
    expect(town.stock().wood).toBe(0);
    giveLife(town, TreeSpecies.RussetFir);
    expect(sproutsOf(town).map((p) => [p.name, sproutStyle(p), p.calling])).toEqual([
      ['Tree child', TreeSpecies.GreenFir, Calling.Settler],
      ['Tree child', TreeSpecies.RussetFir, Calling.Settler],
    ]);
  });
  it('gives two from one tree with one "One more from each tree", and never more than there is room for', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    choosePerk(town, 'life:more');
    giveLife(town);
    expect(sproutCount(town)).toBe(2);
    for (let i = 0; i < 9; ++i) makeSprout(town, TreeSpecies.GreenFir, odin.position);
    expect(sproutCount(town)).toBe(11);
    giveLife(town);
    expect(sproutCount(town)).toBe(12);
    expect(town.timberEvents.at(-1)!.units).toBe(1);
  });
  it('fells the tree for wood when there is no room, and the prompt says so', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    for (let i = 0; i < 12; ++i) makeSprout(town, TreeSpecies.GreenFir, odin.position);
    const tree = nearest(town, TreeSpecies.GreenFir);
    town.reveal(tree.foot.x, tree.foot.y, 3);
    const act = actOn(town, 'tree', tree.cell)!;
    expect([act.kind, act.word, act.note]).toEqual(['fell', 'Fell', 'No room: build homes']);
  });
});

describe('room', () => {
  it('is 12 with nothing, more with every home and every place purified, and never above 160', () => {
    const town = newOdinTown(5),
      at = town.world.camp();
    expect(sproutRoom(town)).toBe(12);
    stand(town, Structure.Camp);
    expect(sproutRoom(town)).toBe(12);
    stand(town, Structure.Tent, point(at.x + 3, at.y));
    expect(sproutRoom(town)).toBe(16);
    stand(town, Structure.Cottage, point(at.x + 6, at.y));
    stand(town, Structure.Townhouse, point(at.x + 9, at.y));
    stand(town, Structure.Manor, point(at.x + 12, at.y));
    expect(sproutRoom(town)).toBe(52);
    // An unfinished home gives none.
    stand(town, Structure.Tent, point(at.x + 3, at.y + 4)).progress = 0.5;
    expect(sproutRoom(town)).toBe(52);
    town.depth[0] = 99;
    expect(sproutRoom(town)).toBe(60);
    for (let i = 0; i < 12; ++i) stand(town, Structure.Manor, point(at.x + i, at.y + 8));
    expect(sproutRoom(town)).toBe(160);
  });
});

describe('the founding chain of a tree-born game', () => {
  // What the build menu offers: every tool of its groups that can be used now.
  const menu = (town: Town): string[] =>
    buildMenuGroups.flatMap((group) => group.tools).filter((tool) => toolAvailable(town, tool)).map(toolName);
  /** The current quest of each branch (the panel shows the others once the founding chain is done), each with its building open. */
  const quests = (town: Town): string[] =>
    [GoalBranch.Core, GoalBranch.Trade, GoalBranch.Arms, GoalBranch.Saga].flatMap((branch) => {
      const goal = everyGoal()[currentGoal(town, branch)];
      if (!goal) return [];
      if (goal.building !== Structure.Count) expect(structureOpen(town, goal.building), goal.title).toBe(true);
      return [goal.title];
    });
  it('opens with the road, the seat and the campfire, and a set opens all of its buildings at once', () => {
    const town = newOdinTown(5);
    expect(menu(town)).toEqual(['Camp']);
    stand(town, Structure.Camp);
    expect(menu(town)).toEqual(['Road', 'Camp', 'Campfire']);
    expect(buildingUnlock(town, Structure.Lumberyard).reason).toBe('Complete a road');
    town.told.push('perk:set:homes', 'perk:set:defence');
    expect(menu(town)).toEqual(['Road', 'Torch', 'Camp', 'Tent', 'Campfire', 'Watchtower']);
    expect([Structure.Cottage, Structure.Manor].map((kind) => structureOpen(town, kind))).toEqual([true, true]);
    // The yards are open from the start but haul along a road, so they wait for one; the workbench and the smithy are
    // in no set.
    town.told.push('perk:set:stores', 'perk:set:workshops');
    expect(buildingUnlock(town, Structure.Quarry).reason).toBe('Complete a road');
    expect(menu(town)).toEqual(['Road', 'Torch', 'Camp', 'Tent', 'Campfire', 'Sawmill', 'Stoneworks', 'Storehouse',
      'Timber store', 'Stone store', 'Watchtower']);
    for (const kind of [Structure.Workbench, Structure.Weaponsmith, Structure.Foundry, Structure.Shrine, Structure.Well,
      Structure.Tavern, Structure.Chapel, Structure.Apothecary, Structure.Guild, Structure.TrainingYard, Structure.Hostel,
      Structure.Farm, Structure.ChickenCoop, Structure.Cowshed, Structure.Armorer])
      expect(buildingUnlock(town, kind).reason, Structure[kind]).toBe('Not for the tree children');
  });
  it('teaches one thing a quest and never asks for a building that is not open', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!,
      at = town.world.camp(),
      steps: string[][] = [];
    const step = () => steps.push(quests(town));
    step();
    giveLife(town);
    step();
    const camp = stand(town, Structure.Camp);
    step();
    const road = town.roads().add([sharpAnchor(point(at.x, at.y + 2)), sharpAnchor(point(at.x + 4, at.y + 2))], 1);
    town.roads().road(road)!.village = camp.id;
    step();
    stand(town, Structure.Campfire, point(at.x + 3, at.y - 3));
    step();
    // A choice of another kind passes the lesson; the tent waits for its set and comes back when it opens.
    odin.level = 2;
    expect(goalProgress(town, everyGoal()[currentGoal(town, GoalBranch.Core)]).label).toBe('Choose what comes');
    town.told.push('perk:odin:speed');
    step();
    const sprouts = Array.from({ length: 4 }, () => makeSprout(town, TreeSpecies.RussetFir, odin.position));
    town.band.members = sprouts.map((p) => p.id);
    step();
    town.told.push('perk:set:homes');
    step();
    stand(town, Structure.Tent, point(at.x + 6, at.y - 3));
    step();
    // Six behind him at the mouth of a place of the thought.
    const cave = town.world.dungeons()[0],
      mouth = town.grid.nearestWalkable(point(cave.origin.x + 1, cave.origin.y + 2.3));
    odin.position = mouth;
    const band = Array.from({ length: 6 }, () => makeSprout(town, TreeSpecies.RussetFir, mouth));
    town.band.members = band.map((p) => p.id);
    town.advance(0.1);
    step();
    town.depth[0] = 99;
    step();
    // The yards are open from the start, so the trade branch's first quest is current from the first step.
    expect(steps).toEqual([
      ['Give a tree life', 'Build a lumberyard', 'Beat off a raid', "Lay Ymir's thought to rest"],
      ['Found a camp', 'Build a lumberyard', 'Beat off a raid', "Lay Ymir's thought to rest"],
      ['Lay a road', 'Build a lumberyard', 'Beat off a raid', "Lay Ymir's thought to rest"],
      ['Build a campfire', 'Build a lumberyard', 'Beat off a raid', "Lay Ymir's thought to rest"],
      ['Gain a level', 'Build a lumberyard', 'Beat off a raid', "Lay Ymir's thought to rest"],
      ['Grow the band', 'Build a lumberyard', 'Beat off a raid', "Lay Ymir's thought to rest"],
      ['Lead a band to the cave', 'Build a lumberyard', 'Beat off a raid', "Lay Ymir's thought to rest"],
      ['Build a tent', 'Build a lumberyard', 'Beat off a raid', "Lay Ymir's thought to rest"],
      ['Lead a band to the cave', 'Build a lumberyard', 'Beat off a raid', "Lay Ymir's thought to rest"],
      ['Purify the cave', 'Build a lumberyard', 'Beat off a raid', "Lay Ymir's thought to rest"],
      ['Build a lumberyard', 'Beat off a raid', "Lay Ymir's thought to rest"],
    ]);
  });
});

describe('saves', () => {
  it('carry a tree-born game through a load: the kind of game, its tree children and a tree just given life', () => {
    const town = newOdinTown(5);
    choosePerk(town, 'life:more');
    const cell = giveLife(town, TreeSpecies.RussetFir);
    const loaded = loadSavedTown(encodeTown(town));
    expect(treeBornGame(loaded)).toBe(true);
    expect(loaded.folk.map((p) => [p.name, p.race, isSprout(p) ? sproutStyle(p) : null])).toEqual([
      ['Odin', Race.God, null],
      ['Tree child', Race.TreeBorn, TreeSpecies.RussetFir],
      ['Tree child', Race.TreeBorn, TreeSpecies.RussetFir],
    ]);
    const made = loaded.timberEvents.at(-1)!;
    expect([made.kind, made.cell, made.units, made.species]).toEqual([TreeWorkKind.Wake, cell, 2, TreeSpecies.RussetFir]);
    expect(quest(loaded)).toBe('Found a camp');
    // A game without tree children is written as it always was.
    const residents = new Town(5);
    expect(Number.parseInt(encodeTown(residents).slice(17, 19), 16)).toBeLessThan(17);
  });
});
