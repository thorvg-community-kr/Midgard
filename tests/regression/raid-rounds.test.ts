// The experiment `rounds`: a dawn where the world stands until the player begins the day, a battle of a fixed length
// that pours without gaps, a dusk held only once every enemy is felled, then a short night; a worker takes up no foe
// unless the player has placed it.
import { preparing } from '../../packages/engine/src/battle-state';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { dayCycle } from '../../packages/engine/src/day-cycle';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { beyond } from '../../packages/engine/src/gate-progression';
import { point } from '../../packages/engine/src/geometry';
import { guards, lineFront, placeAlong, placeGroup, placeUnit, shunsFights, slotOf } from '../../packages/engine/src/night-roles';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { resetInvasionDials } from '../../packages/engine/src/raid-progression';
import { beginDay, roundOutlook, stepRounds } from '../../packages/engine/src/raid-rounds';
import { hardnessNow, invasionDials, setInvasionDials } from '../../packages/engine/src/raid-progression';
import { canGiveLife, makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { gainExperience } from '../../packages/engine/src/level-up';
import { mergeByHand } from '../../packages/engine/src/sprout-merge';
import { isBoss } from '../../packages/engine/src/boss-raids';
import { sendRanks } from '../../packages/engine/src/town-monsters';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import type { Town } from '../../packages/engine/src/town';

const allOff = () => setExperiments(Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false])));
beforeEach(() => {
  resetInvasionDials();
  setExperiments({ ...Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false])), rounds: true });
});
afterEach(() => {
  allOff();
  resetInvasionDials();
});
const raiders = (town: Town) => town.beasts.filter((m) => m.raider && m.health > 0);
const daylight = (town: Town) => {
  const { sunrise, sunset } = dayCycle(town.yearFraction(), 0.5), hour = town.dayFraction();
  return hour > sunrise && hour < sunset;
};

/** One raider of the stream's make set out now. */
const makeRaider = (town: Town) => sendRanks(town, beyond, [MonsterRank.Grunt])[0];
/** A new game begins in a short night; this lets it run out to the first dawn. */
const dawnNow = (town: Town) => {
  stepRounds(town, beyond);
  run(town, 6);
};
/** Steps the rounds `seconds` on, two seconds at a time, as the town's tick would. */
const run = (town: Town, seconds: number) => {
  for (let t = 0; t < seconds; t += 2) {
    town.time += 2;
    stepRounds(town, beyond);
  }
};
describe('the day in rounds', () => {
  it('stands at dawn until the player begins the day, pours until dusk, and is held only once all are felled', () => {
    const town = newOdinTown(5);
    stepRounds(town, beyond);
    // A new game begins in the first night's preparation, the placement by starlight, for as long as the player likes.
    expect(roundOutlook(town)).toMatchObject({ round: 0, phase: 'dawn' });
    town.dayFraction();
    expect(daylight(town)).toBe(false);
    expect(preparing(town)).toBe(true);
    run(town, 300);
    expect(roundOutlook(town)?.phase).toBe('dawn');
    expect(raiders(town).length).toBe(0);
    expect(beginDay(town)).toBe(true);
    expect(town.told).toContain('round:1');
    // The battle is not the player's time: nothing is staked or given life until the night.
    expect(preparing(town)).toBe(false);
    run(town, 96);
    expect(roundOutlook(town)?.phase).toBe('round');
    // Felling them all ends nothing: the day lasts until dusk.
    for (const m of raiders(town)) m.health = 0;
    run(town, 2);
    expect(roundOutlook(town)?.phase).toBe('round');
    run(town, 2);
    expect(roundOutlook(town)?.phase).toBe('dusk');
    // At dusk the flow has stopped, and the day is held once the last is felled.
    makeRaider(town);
    run(town, 2);
    expect(roundOutlook(town)?.phase).toBe('dusk');
    for (const m of raiders(town)) m.health = 0;
    run(town, 2);
    expect(roundOutlook(town)).toMatchObject({ round: 1, phase: 'night' });
    expect(preparing(town)).toBe(true);
    run(town, 75);
    expect(roundOutlook(town)).toMatchObject({ round: 1, phase: 'dawn' });
  });
  it('stands the sky at dawn and runs it to the evening through the day', () => {
    const town = newOdinTown(5);
    dawnNow(town);
    for (let i = 0; i < 10; ++i) {
      town.time += 1;
      town.dayFraction();
    }
    const before = town.dayFraction();
    for (let i = 0; i < 60; ++i) {
      town.time += 1;
      town.dayFraction();
    }
    expect(town.dayFraction()).toBe(before);
    beginDay(town);
    run(town, 90);
    town.dayFraction();
    expect(daylight(town)).toBe(true);
    expect(town.dayFraction()).toBeGreaterThan(0.6);
  });
  it('keeps a worker out of fights unless it is placed, and a placed one guards its place by day', () => {
    const town = newOdinTown(5), odin = odinOf(town)!;
    const worker = makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(odin.position.x + 2, odin.position.y)), 'worker');
    dawnNow(town);
    expect(shunsFights(town, worker)).toBe(true);
    expect(placeUnit(town, worker.id, point(odin.position.x + 3, odin.position.y + 1))).toBe(true);
    expect(shunsFights(town, worker)).toBe(false);
    beginDay(town);
    stepRounds(town, beyond);
    expect(guards(town, worker)).toBe(true);
  });
  it('gives Odin what he learns at once in the battle, and pays what an older save banked through a day on load', () => {
    const town = newOdinTown(5), odin = odinOf(town)!;
    town.told.push('lore:30');
    const level = odin.level, experience = odin.experience;
    stepRounds(town, beyond);
    expect(odin.level * 1000 + odin.experience).toBeGreaterThan(level * 1000 + experience);
    expect(town.told.some((entry) => entry.startsWith('lore:'))).toBe(false);
    run(town, 6);
    beginDay(town);
    stepRounds(town, beyond);
    const before = odin.level * 1000 + odin.experience;
    gainExperience(town, odin, 5);
    expect(odin.level * 1000 + odin.experience).toBeGreaterThan(before);
  });
  // The user, 2026-12-01: "Let buildings also be built only in the placement time: in the placement time, or at night."
  it('gives life and stakes in the placement and the night, never in the battle, free of mana', () => {
    const town = newOdinTown(5);
    const cell = Array.from({ length: town.world.width() * town.world.width() }, (_, i) => i).find((i) => canGiveLife(town, i))!;
    expect(cell).toBeGreaterThanOrEqual(0);
    dawnNow(town);
    expect(canGiveLife(town, cell)).toBe(true);
    beginDay(town);
    stepRounds(town, beyond);
    expect(canGiveLife(town, cell)).toBe(false);
    run(town, 100);
    for (const m of raiders(town)) m.health = 0;
    run(town, 2);
    expect(roundOutlook(town)?.phase).toBe('night');
    expect(canGiveLife(town, cell)).toBe(true);
  });
  it('merges by hand only four of a kind and tier', () => {
    setExperiments({ ...Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false])), rounds: true, merge: true });
    const town = newOdinTown(5), odin = odinOf(town)!;
    const at = (i: number) => town.grid.nearestWalkable(point(odin.position.x + 2 + i * 0.4, odin.position.y));
    const three = [0, 1, 2].map((i) => makeSprout(town, TreeSpecies.GreenFir, at(i), 'worker'));
    expect(mergeByHand(town, three[0].id, three[1].id)).toBe('needs four');
    makeSprout(town, TreeSpecies.GreenFir, at(3), 'worker');
    expect(mergeByHand(town, three[0].id, three[1].id)).toBe('merged');
    expect(town.folk.filter((p) => p.health > 0 && p.id !== odin.id).length).toBe(1);
  });
  it("sends the fifth day's boss in its second half; past dusk the flow goes on while it lives and stops at its fall", () => {
    setExperiments({ ...Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false])), rounds: true, bosses: true });
    const town = newOdinTown(5);
    town.told.push('round:4');
    // A tree child stands with Odin: alone in the battle, the run would end (`stepAlone`).
    makeSprout(town, TreeSpecies.GreenFir, odinOf(town)!.position, 'worker');
    stepRounds(town, beyond);
    beginDay(town);
    run(town, 40);
    expect(town.beasts.find(isBoss)).toBeUndefined();
    run(town, 20);
    const boss = town.beasts.find(isBoss)!;
    expect(boss).toBeDefined();
    run(town, 50);
    // Past dusk with the boss alive: still the battle, and groups still set out.
    const sentAtDusk = town.raidCount;
    for (let i = 0; i < 8; ++i) {
      for (const m of raiders(town)) if (m !== boss) m.health = 0;
      run(town, 2);
    }
    expect(roundOutlook(town)?.phase).toBe('round');
    expect(town.raidCount).toBeGreaterThan(sentAtDusk + 3);
    boss.health = 0;
    run(town, 6);
    const sentAtFall = town.raidCount;
    run(town, 6);
    expect(town.raidCount).toBe(sentAtFall);
    expect(raiders(town).length).toBe(0);
    expect(roundOutlook(town)?.phase).toBe('night');
  });
  it('hardens the raiders by the day reached, not by the minutes: a quarter a day from day 5', () => {
    const town = newOdinTown(5);
    town.told.push('round:15');
    expect(+hardnessNow(town).toFixed(3)).toBe(9.313);
    town.time += 3600;
    expect(+hardnessNow(town).toFixed(3)).toBe(9.313);
    expect(invasionDials().roundDay).toBe(100);
  });
  it('places a selection in ranks facing the way in: blades in front, bows behind, workers last, each a slot of its kind', () => {
    const town = newOdinTown(5), odin = odinOf(town)!;
    const near = (i: number) => town.grid.nearestWalkable(point(odin.position.x + 2 + (i % 3) * 0.5, odin.position.y + Math.floor(i / 3) * 0.5));
    const kinds = ['worker', 'archer', 'warrior', 'worker', 'archer', 'warrior'] as const,
      units = kinds.map((kind, i) => makeSprout(town, TreeSpecies.GreenFir, near(i), kind));
    stepRounds(town, beyond);
    const at = town.grid.nearestWalkable(point(odin.position.x + 4, odin.position.y + 4)),
      toward = point(at.x + 10, at.y);
    expect(placeGroup(town, units.map((p) => p.id), at, toward)).toBe(6);
    const depth = (id: number) => +(slotOf(town, id)!.at.x - at.x).toFixed(2);
    expect(units.map((p) => [slotOf(town, p.id)!.kind, depth(p.id)])).toEqual([
      ['worker', -1.04], ['archer', -0.52], ['warrior', 0], ['worker', -1.04], ['archer', -0.52], ['warrior', 0],
    ]);
  });
  it('fights on into the night when the field is not clear at dusk, and makes the next day a rest day if it is not clear by dawn', () => {
    // A night shorter than the withdrawal of what reaches nobody (`withdraw`), so the field is not clear by its end.
    setInvasionDials({ roundBreather: 40 });
    const town = newOdinTown(5);
    dawnNow(town);
    beginDay(town);
    run(town, 100);
    expect(roundOutlook(town)?.phase).toBe('dusk');
    const left = raiders(town).length;
    expect(left).toBeGreaterThan(0);
    // Under the night sky the fight goes on: nothing withdraws.
    run(town, 30);
    town.dayFraction();
    expect(daylight(town)).toBe(false);
    expect(roundOutlook(town)?.phase).toBe('dusk');
    expect(raiders(town).length).toBe(left);
    // Not clear when the night ends: a day of rest, with no round; the day counted stays.
    run(town, 12);
    expect(roundOutlook(town)).toMatchObject({ round: 1, phase: 'rest' });
    expect(beginDay(town)).toBe(false);
    for (const m of raiders(town)) m.health = 0;
    run(town, 100);
    expect(roundOutlook(town)).toMatchObject({ round: 1, phase: 'night' });
    run(town, 40);
    expect(roundOutlook(town)).toMatchObject({ round: 1, phase: 'dawn' });
    expect(beginDay(town)).toBe(true);
    expect(roundOutlook(town)?.round).toBe(2);
  });
  it("ends a boss day when its boss falls: the rest of the horde crumbles, counted as felled, and the day is held", () => {
    setExperiments({ ...Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false])), rounds: true, bosses: true });
    const town = newOdinTown(5);
    town.told.push('round:4');
    // A tree child stands with Odin: alone in the battle, the run would end (`stepAlone`).
    makeSprout(town, TreeSpecies.GreenFir, odinOf(town)!.position, 'worker');
    stepRounds(town, beyond);
    beginDay(town);
    run(town, 60);
    const boss = town.beasts.find(isBoss)!, others = raiders(town).filter((m) => m !== boss);
    expect(others.length).toBeGreaterThan(0);
    boss.health = 0;
    run(town, 6);
    expect(raiders(town).length).toBe(0);
    expect(roundOutlook(town)?.phase).toBe('night');
  });
  it('forms a selection along a line drawn by a drag, facing forward from it, blades in front', () => {
    const town = newOdinTown(5), odin = odinOf(town)!;
    const near = (i: number) => town.grid.nearestWalkable(point(odin.position.x + 2 + (i % 3) * 0.5, odin.position.y + Math.floor(i / 3) * 0.5));
    const kinds = ['archer', 'warrior', 'archer', 'warrior'] as const,
      units = kinds.map((kind, i) => makeSprout(town, TreeSpecies.GreenFir, near(i), kind));
    dawnNow(town);
    // Drawn toward +x of the world (down and to the right on the screen): its front is -y, up and to the right.
    const front = lineFront(point(1, 0));
    expect([front.x + 0, front.y]).toEqual([0, -1]);
    const a = town.grid.nearestWalkable(point(odin.position.x + 2, odin.position.y + 4)), b = point(a.x + 2, a.y);
    expect(placeAlong(town, units.map((p) => p.id), a, b)).toBe(4);
    const rows = units.map((p) => [slotOf(town, p.id)!.kind, +(slotOf(town, p.id)!.at.y - a.y).toFixed(2)]);
    expect(rows).toEqual([['archer', 0.52], ['warrior', 0], ['archer', 0.52], ['warrior', 0]]);
  });
});
