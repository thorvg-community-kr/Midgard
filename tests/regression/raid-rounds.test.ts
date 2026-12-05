// The experiment `rounds`: a dawn where the world stands until the player begins the day, a battle of a fixed length
// that pours without gaps, a dusk held only once every enemy is felled, then a short night; a worker takes up no foe
// unless the player has placed it.
import { preparing } from '../../packages/engine/src/battle-state';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { dayCycle } from '../../packages/engine/src/day-cycle';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { beyond } from '../../packages/engine/src/gate-progression';
import { point } from '../../packages/engine/src/geometry';
import { guards, shunsFights, slotOf } from '../../packages/engine/src/night-roles';
import { paintable, paintCells } from '../../packages/engine/src/formation-paint';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { resetInvasionDials } from '../../packages/engine/src/raid-progression';
import { battleLength, callRound, lastRoundBoundary, restoreRoundBoundary, roundOutlook, roundReached, stepRounds } from '../../packages/engine/src/raid-rounds';
import { hardnessNow, setInvasionDials } from '../../packages/engine/src/raid-progression';
import { canGiveLife, makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { gainExperience } from '../../packages/engine/src/level-up';
import { mergeAll } from '../../packages/engine/src/sprout-merge';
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
/** The days begun in a new game: its first night, which `callRound` cuts short. */
const dawnNow = (town: Town) => stepRounds(town, beyond);
/** Steps the rounds `seconds` on, two seconds at a time, as the town's tick would. */
const run = (town: Town, seconds: number) => {
  for (let t = 0; t < seconds; t += 2) {
    town.time += 2;
    stepRounds(town, beyond);
  }
};
/** `n` paintable tiles in a row near Odin, `skip` rows down from him. */
function rowOf(town: Town, n: number, skip = 2): number[] {
  const odin = odinOf(town)!, width = town.world.width();
  for (let dy = skip; dy < skip + 20; ++dy)
    for (let dx = -8; dx < 8; ++dx) {
      const y = Math.floor(odin.position.y) + dy, x0 = Math.floor(odin.position.x) + dx,
        cells = Array.from({ length: n }, (_, i) => y * width + x0 + i);
      if (cells.every((cell) => paintable(town, cell))) return cells;
    }
  throw new Error('no row');
}
describe('the day in rounds', () => {
  it('sets checkpoints only on a real start or clear and resumes the saved phase without repeating either edge', () => {
    const town = newOdinTown(5);
    stepRounds(town, beyond);
    expect(lastRoundBoundary(town)).toBeUndefined();
    expect(callRound(town)).toBe(true);
    const start = lastRoundBoundary(town);
    expect(start).toEqual({ round: 1, phase: 'round' });
    const loaded = newOdinTown(5);
    loaded.told.push('round:1');
    restoreRoundBoundary(loaded, { round: 2, phase: 'round' });
    expect(roundOutlook(loaded)).toBeUndefined();
    restoreRoundBoundary(loaded, start);
    expect(roundOutlook(loaded)).toMatchObject({ round: 1, phase: 'round', wait: battleLength(1), left: 0 });
    expect(lastRoundBoundary(loaded)).toBeUndefined();
    stepRounds(loaded, beyond);
    stepRounds(town, beyond);
    expect(raiders(loaded).length).toBe(raiders(town).length);
    expect(raiders(loaded).length).toBeGreaterThan(0);
    town.time += battleLength(1) + 1;
    stepRounds(town, beyond);
    expect(roundOutlook(town)?.phase).toBe('dusk');
    expect(lastRoundBoundary(town)).toBe(start);
    for (const m of raiders(town)) m.health = 0;
    town.time += 1;
    stepRounds(town, beyond);
    const end = lastRoundBoundary(town);
    expect(end).toEqual({ round: 1, phase: 'night', nightLeft: roundOutlook(town)!.wait });
    const atNight = newOdinTown(5);
    atNight.told.push('round:1');
    restoreRoundBoundary(atNight, end);
    expect(roundOutlook(atNight)).toMatchObject({ round: 1, phase: 'night', wait: roundOutlook(town)!.wait });
    expect(lastRoundBoundary(atNight)).toBeUndefined();
    stepRounds(town, beyond);
    expect(lastRoundBoundary(town)).toBe(end);
  });
  it('reads the first valid saved day when entries are replaced or removed in place', () => {
    const town = { told: ['perk:life:more', 'round:invalid', 'round:04', 'round:8'] } as Town;
    expect(roundReached(town)).toBe(4);
    town.told[0] = 'round:3';
    expect(roundReached(town)).toBe(3);
    town.told.splice(0, 3);
    expect(roundReached(town)).toBe(8);
    town.told.length = 0;
    expect(roundReached(town)).toBe(0);
  });
  // The user, 2026-12-02: "Remove the start button we press. Just: round end → spending the night, with a time limit"
  it('opens in a timed first night, begins each day by itself, pours until dusk, and is held only once all are felled', () => {
    const town = newOdinTown(5);
    stepRounds(town, beyond);
    // A new game opens in its first night, a timed preparation by starlight.
    expect(roundOutlook(town)).toMatchObject({ round: 0, phase: 'night' });
    town.dayFraction();
    expect(daylight(town)).toBe(false);
    run(town, 130);
    expect(roundOutlook(town)).toMatchObject({ round: 0, phase: 'night' });
    expect(raiders(town).length).toBe(0);
    // 135 seconds in (`firstNightLength`), day 1 begins by itself.
    run(town, 6);
    expect(roundOutlook(town)).toMatchObject({ round: 1, phase: 'round' });
    expect(town.told).toContain('round:1');
    const begun = town.time - roundOutlook(town)!.since;
    // Day 1 lasts sixty seconds (`dayLength`).
    run(town, Math.ceil((begun + 56 - town.time) / 2) * 2);
    expect(roundOutlook(town)?.phase).toBe('round');
    // Felling them all ends nothing: the day lasts until dusk.
    for (const m of raiders(town)) m.health = 0;
    run(town, 6);
    expect(roundOutlook(town)?.phase).toBe('dusk');
    // At dusk the flow has stopped, and the day is held once the last is felled.
    makeRaider(town);
    run(town, 2);
    expect(roundOutlook(town)?.phase).toBe('dusk');
    for (const m of raiders(town)) m.health = 0;
    run(town, 2);
    expect(roundOutlook(town)).toMatchObject({ round: 1, phase: 'night' });
    run(town, 150);
    expect(roundOutlook(town)).toMatchObject({ round: 2, phase: 'round' });
  });
  it('runs the sky to the evening through the day', () => {
    const town = newOdinTown(5);
    dawnNow(town);
    callRound(town);
    // Nine tenths of day 1's sixty seconds.
    run(town, 54);
    town.dayFraction();
    expect(daylight(town)).toBe(true);
    expect(town.dayFraction()).toBeGreaterThan(0.5);
  });
  it('keeps a worker out of fights: it is never painted into the formation; a painted warrior guards its place by day', () => {
    const town = newOdinTown(5), odin = odinOf(town)!;
    const worker = makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(odin.position.x + 2, odin.position.y)), 'worker'),
      warrior = makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(odin.position.x + 2, odin.position.y + 1)), 'warrior');
    dawnNow(town);
    const cells = rowOf(town, 3);
    expect(paintCells(town, 'worker', cells)).toBe(0);
    expect(paintCells(town, 'warrior', cells)).toBe(3);
    expect(shunsFights(town, worker)).toBe(true);
    callRound(town);
    stepRounds(town, beyond);
    expect(guards(town, warrior)).toBe(true);
    expect(guards(town, worker)).toBe(false);
  });
  it('gives Odin what he learns at once in the battle, and pays what an older save banked through a day on load', () => {
    const town = newOdinTown(5), odin = odinOf(town)!;
    town.told.push('lore:30');
    const level = odin.level, experience = odin.experience;
    stepRounds(town, beyond);
    expect(odin.level * 1000 + odin.experience).toBeGreaterThan(level * 1000 + experience);
    expect(town.told.some((entry) => entry.startsWith('lore:'))).toBe(false);
    run(town, 6);
    callRound(town);
    stepRounds(town, beyond);
    const before = odin.level * 1000 + odin.experience;
    gainExperience(town, odin, 5);
    expect(odin.level * 1000 + odin.experience).toBeGreaterThan(before);
  });
  // The user, 2026-12-02: "Let the user keep using buildings and other options during battle too"
  it('gives life in every phase, the battle too, free of mana', () => {
    const town = newOdinTown(5);
    const cell = Array.from({ length: town.world.width() * town.world.width() }, (_, i) => i).find((i) => canGiveLife(town, i))!;
    expect(cell).toBeGreaterThanOrEqual(0);
    dawnNow(town);
    expect(canGiveLife(town, cell)).toBe(true);
    callRound(town);
    stepRounds(town, beyond);
    expect(roundOutlook(town)?.phase).toBe('round');
    expect(canGiveLife(town, cell)).toBe(true);
  });
  it("merges every three of a kind and tier by the formation tool's Merge, in the player's time", () => {
    setExperiments({ ...Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false])), rounds: true, merge: true });
    const town = newOdinTown(5), odin = odinOf(town)!;
    const at = (i: number) => town.grid.nearestWalkable(point(odin.position.x + 2 + i * 0.4, odin.position.y));
    for (let i = 0; i < 2; ++i) makeSprout(town, TreeSpecies.GreenFir, at(i), 'worker');
    stepRounds(town, beyond);
    expect(mergeAll(town)).toBe(0);
    // Born eight woodcutters to four miners, which merge each with their own: two threes and one.
    for (let i = 2; i < 12; ++i) makeSprout(town, TreeSpecies.GreenFir, at(i), 'worker');
    expect(mergeAll(town)).toBe(3);
    // The three threes are called together and fold into one each once they stand in their rings; three stay apart.
    for (let i = 0; i < 300 && town.folk.filter((p) => p.health > 0 && p.id !== odin.id).length > 6; ++i) town.advance(1 / 60);
    expect(town.folk.filter((p) => p.health > 0 && p.id !== odin.id).length).toBe(6);
  });
  it("sends the fifth day's boss in its second half; past dusk the flow goes on while it lives and stops at its fall", () => {
    setExperiments({ ...Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false])), rounds: true, bosses: true });
    const town = newOdinTown(5);
    town.told.push('round:4');
    // A tree child stands with Odin: alone in the battle, the run would end (`stepAlone`).
    makeSprout(town, TreeSpecies.GreenFir, odinOf(town)!.position, 'worker');
    stepRounds(town, beyond);
    callRound(town);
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
  it('hardens the raiders by the day reached, not by the minutes: 15% a day from day 5', () => {
    const town = newOdinTown(5);
    town.told.push('round:15');
    expect(+hardnessNow(town).toFixed(3)).toBe(4.046);
    town.time += 3600;
    expect(+hardnessNow(town).toFixed(3)).toBe(4.046);
  });
  // The user, 2026-12-01: "If they cannot be divided suitably, put them in from the middle. And if [the drawn formation]
  // is too large for the number of units, calculate the ratio and place the units sparsely."
  it('spreads a kind evenly over its painted tiles, packs the extra in from the middle, and lets a newcomer in without moving the others far', () => {
    const town = newOdinTown(5), odin = odinOf(town)!;
    const near = (i: number) => town.grid.nearestWalkable(point(odin.position.x + 2 + (i % 3) * 0.5, odin.position.y + Math.floor(i / 3) * 0.5));
    const warriors = [0, 1, 2].map((i) => makeSprout(town, TreeSpecies.GreenFir, near(i), 'warrior'));
    stepRounds(town, beyond);
    const cells = rowOf(town, 9);
    paintCells(town, 'warrior', cells);
    // Three over nine tiles: every third, from the second.
    const width = town.world.width(), tileOf = (id: number) => { const q = slotOf(town, id)!.at; return Math.floor(q.y) * width + Math.floor(q.x); };
    expect(warriors.map((p) => tileOf(p.id)).sort((a, b) => a - b)).toEqual([cells[1], cells[4], cells[7]].sort((a, b) => a - b));
    const before = warriors.map((p) => ({ ...slotOf(town, p.id)!.at }));
    // A fourth: the others move at most a tile, and it has a place on the painted row.
    const newcomer = makeSprout(town, TreeSpecies.GreenFir, near(3), 'warrior');
    for (let i = 0; i < 15; ++i) town.advance(0.1);
    warriors.forEach((p, i) => expect(Math.hypot(slotOf(town, p.id)!.at.x - before[i].x, slotOf(town, p.id)!.at.y - before[i].y)).toBeLessThanOrEqual(1.01));
    expect(cells).toContain(tileOf(newcomer.id));
    // More than tiles: six archers on one tile stand in it and round it, none farther than a tile from its middle.
    const archers = [0, 1, 2, 3, 4, 5].map((i) => makeSprout(town, TreeSpecies.GreenFir, near(i), 'archer'));
    const one = rowOf(town, 1, 3)[0], middle = point((one % width) + 0.5, Math.floor(one / width) + 0.5);
    paintCells(town, 'archer', [one]);
    for (const p of archers) expect(Math.hypot(slotOf(town, p.id)!.at.x - middle.x, slotOf(town, p.id)!.at.y - middle.y)).toBeLessThanOrEqual(1.1);
    expect(new Set(archers.map((p) => `${slotOf(town, p.id)!.at.x},${slotOf(town, p.id)!.at.y}`)).size).toBe(6);
  });
  // The user, 2026-12-02: "Apart from level-ups, let the play continue linearly."
  it('fights on in the day\'s last light when the field is not clear at dusk, and begins the next day on time if it is not clear by then', () => {
    // A night shorter than the withdrawal of what reaches nobody (`withdraw`), so the field is not clear by its end.
    setInvasionDials({ roundBreather: 40 });
    const town = newOdinTown(5);
    dawnNow(town);
    callRound(town);
    run(town, 60);
    expect(roundOutlook(town)?.phase).toBe('dusk');
    const left = raiders(town).length;
    expect(left).toBeGreaterThan(0);
    // The fight goes on in the day's last light (the user, 2026-12-03: "keep it day all through the battle"): nothing
    // withdraws.
    run(town, 30);
    town.dayFraction();
    expect(daylight(town)).toBe(true);
    expect(roundOutlook(town)?.phase).toBe('dusk');
    expect(raiders(town).length).toBe(left);
    // Not clear when the night ends: the next day begins all the same, what is left fighting on.
    run(town, 12);
    expect(roundOutlook(town)).toMatchObject({ round: 2, phase: 'round' });
    expect(raiders(town).length).toBeGreaterThan(0);
  });
  it("ends a boss day when its boss falls: the rest of the horde crumbles, counted as felled, and the day is held", () => {
    setExperiments({ ...Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false])), rounds: true, bosses: true });
    const town = newOdinTown(5);
    town.told.push('round:4');
    // A tree child stands with Odin: alone in the battle, the run would end (`stepAlone`).
    makeSprout(town, TreeSpecies.GreenFir, odinOf(town)!.position, 'worker');
    stepRounds(town, beyond);
    callRound(town);
    run(town, 60);
    const boss = town.beasts.find(isBoss)!, others = raiders(town).filter((m) => m !== boss);
    expect(others.length).toBeGreaterThan(0);
    boss.health = 0;
    run(town, 6);
    expect(raiders(town).length).toBe(0);
    expect(roundOutlook(town)?.phase).toBe('night');
  });
});
