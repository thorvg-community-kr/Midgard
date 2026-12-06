// Each boss's own patterns (`boss-patterns.ts`): a pattern strikes exactly whom its marks covered, by their shape, and
// what the skeleton king raised are enemies that crumble when he falls.
import { afterEach, describe, expect, it } from 'vitest';
import { bossStep, isBoss, sendBoss } from '../../packages/engine/src/boss-raids';
import { BossKind, bossKind, forcePattern, kindPatterns, summonerOf, type PatternId } from '../../packages/engine/src/boss-patterns';
import { CombatCue } from '../../packages/engine/src/combat-events';
import { bossMotion } from '../../packages/engine/src/boss-motion';
import { insideShape, markRules, round, type MarkShape } from '../../packages/engine/src/danger-marks';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { beyond } from '../../packages/engine/src/gate-progression';
import { point, type Point } from '../../packages/engine/src/geometry';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { inPlay } from '../../packages/engine/src/play-area';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { TownState } from '../../packages/engine/src/town-state';
import { treePosition } from '../../packages/engine/src/world-map';
import type { Town } from '../../packages/engine/src/town';

const only = (on: Record<string, boolean> = {}) =>
  setExperiments({ ...Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false])), ...on });
afterEach(() => {
  only();
  markRules.step = true;
});
/** A town with boss `slot` three tiles off Odin (by a tree for the Rime giant) and a block of tree children about. */
function staged(slot: number) {
  only({ bosses: true, steps: true });
  const town = newOdinTown(5), odin = odinOf(town)!, home = { ...odin.position };
  town.time = TownState.startingTime + 600;
  sendBoss(town, beyond, slot);
  const boss = town.beasts.find(isBoss)!;
  let spot: Point | null = null;
  if (slot === 1)
    for (let y = Math.floor(home.y - 5); y <= home.y + 5 && !spot; ++y)
      for (let x = Math.floor(home.x - 5); x <= home.x + 5 && !spot; ++x) {
        if (town.world.at(x, y).trees <= 0) continue;
        const foot = treePosition(town.world, x, y, town.world.at(x, y).trees - 1), at = town.grid.nearestWalkable(point(foot.x + 0.8, foot.y));
        if (inPlay(town.world, at) && Math.hypot(at.x - home.x, at.y - home.y) > 2.5) spot = at;
      }
  for (const [dx, dy] of [[3, 0], [0, 3], [-3, 0], [0, -3]]) {
    const at = town.grid.nearestWalkable(point(home.x + dx, home.y + dy));
    if (!spot && inPlay(town.world, at)) spot = at;
  }
  boss.position = spot!;
  boss.vigor = boss.health = 1e6;
  for (let i = 0; i < 64; ++i)
    makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(home.x - 4 + (i % 8) * 1.1, home.y - 4 + Math.floor(i / 8) * 1.1)), 'worker');
  return { town, boss, odin };
}
/** Steps only the boss's pattern until it has run its course; at every strike, who lost health against whom its marks
 * covered. */
function play(town: Town, boss: ReturnType<typeof staged>['boss'], id: PatternId) {
  forcePattern(town, boss, id);
  let from = town.events.at(-1)?.serial ?? -1n, landed = 0;
  const pairs: { struck: number[]; covered: number[] }[] = [];
  for (let k = 0; k < 60 * 9; ++k) {
    town.time += 1 / 60;
    const before = new Map(town.folk.map((p) => [p, p.health])), at = new Map(town.folk.map((p) => [p, { ...p.position }]));
    bossStep(town as never, boss);
    const shapes: MarkShape[] = [];
    for (const e of town.events) {
      if (e.serial <= from) continue;
      from = e.serial;
      // A charge's or a lunge's lane is struck by its body after the landing (the next pattern may come within the window).
      if (e.cue === CombatCue.Slam && !['boss:graves', 'boss:pull', 'boss:charge', 'boss:lunge'].includes(e.text)) shapes.push(e.mark ?? round(e.position, e.radius));
    }
    if (!shapes.length) continue;
    landed += shapes.length;
    pairs.push({
      struck: town.folk.filter((p) => p.health < before.get(p)!).map((p) => p.id),
      // Where they stood when it landed (a strike throws them after).
      covered: town.folk.filter((p) => before.get(p)! > 0 && shapes.some((s) => insideShape(s, at.get(p)!))).map((p) => p.id),
    });
  }
  return { pairs, landed };
}

describe('boss patterns', () => {
  it('plays the axe contact even when nobody is inside the swing', () => {
    const { town, boss, odin } = staged(3);
    town.folk = [odin];
    forcePattern(town, boss, 'axe');
    bossStep(town as never, boss);
    const motion = bossMotion(boss)!;
    const mark = town.events.find(event => event.cue === CombatCue.Telegraph && event.text === 'boss:axe')!;
    expect(motion.swing).toBe(true);
    expect(motion.contact).toBeCloseTo(mark.at + mark.duration);
    odin.position = point(boss.position.x + 30, boss.position.y);
    town.time = motion.contact;
    const health = odin.health;
    bossStep(town as never, boss);
    expect(odin.health).toBe(health);
    expect(town.events.some(event => event.cue === CombatCue.Slam && event.text === 'boss:axe')).toBe(true);
    expect(bossMotion(boss)).toBe(motion);
  });

  it('strikes exactly the units its marks covered, by their shape, for every pattern of every boss', () => {
    markRules.step = false;
    const kinds = [BossKind.Fragment, BossKind.RimeGiant, BossKind.Lord, BossKind.King, BossKind.Captain, BossKind.Surtr];
    for (const [slot, kind] of kinds.entries()) {
      for (const id of [...kindPatterns[kind], ...(kind === BossKind.Surtr ? ['eruption' as const] : [])]) {
        // A charge's or a lunge's lane is struck by its body as it runs after the landing, not at it.
        if (id === 'graves' || id === 'charge' || id === 'lunge') continue;
        const { town, boss } = staged(slot);
        expect(bossKind(town, boss)).toBe(kind);
        const { pairs, landed } = play(town, boss, id);
        expect(landed, `${BossKind[kind]} ${id} landed`).toBeGreaterThan(0);
        expect(pairs.some((pair) => pair.struck.length > 0), `${BossKind[kind]} ${id} struck someone`).toBe(true);
        for (const pair of pairs) expect(pair.struck.sort(), `${BossKind[kind]} ${id}`).toEqual(pair.covered.sort());
      }
    }
  });
  it('aims at the thickest knot of the line rather than Odin, and keeps its heavy pattern for its second phase', () => {
    const { town, boss, odin } = staged(0);
    // Only a knot of six on the boss's far side; Odin stands apart.
    town.folk = town.folk.filter((p) => p === odin);
    const knot = town.grid.nearestWalkable(point(boss.position.x + 2, boss.position.y));
    for (let i = 0; i < 6; ++i) makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(knot.x + (i % 3) * 0.4, knot.y + Math.floor(i / 3) * 0.4)), 'warrior');
    odin.position = town.grid.nearestWalkable(point(boss.position.x - 3, boss.position.y));
    const seen: string[] = [];
    let from = town.events.at(-1)?.serial ?? -1n, slamAt: Point | null = null;
    const run = (seconds: number) => {
      for (let k = 0; k < 60 * seconds; ++k) {
        town.time += 1 / 60;
        bossStep(town as never, boss);
        for (const e of town.events) {
          if (e.serial <= from) continue;
          from = e.serial;
          if (e.cue !== CombatCue.Telegraph || (e.radius <= 0 && e.text !== 'boss:roar')) continue;
          seen.push(e.text || 'slam');
          if (!e.text && !slamAt) slamAt = e.position;
        }
      }
    };
    run(20);
    // The slam fell on the knot, not on Odin; the shockwave never came while the boss stood whole.
    expect(Math.hypot(slamAt!.x - knot.x, slamAt!.y - knot.y)).toBeLessThan(1.2);
    expect(seen.includes('boss:shockwave')).toBe(false);
    boss.health = boss.vigor * 0.45;
    seen.length = 0;
    run(20);
    // A storm call under way when the health fell lays its last marks first.
    expect(seen.filter((t) => t !== 'boss:storm')[0]).toBe('boss:roar');
    expect(seen.includes('boss:shockwave')).toBe(true);
  });
  it("raises the skeleton king's dead as enemies that hunt Odin and crumble when he falls", () => {
    const { town, boss } = staged(3);
    forcePattern(town, boss, 'graves');
    for (let k = 0; k < 60 * 3; ++k) {
      town.time += 1 / 60;
      bossStep(town as never, boss);
    }
    const raised = town.beasts.filter((m) => summonerOf(m) === boss.id);
    expect(raised.length).toBe(8);
    expect(raised.every((m) => m.raider && m.health > 0 && !isBoss(m))).toBe(true);
    const felled = town.chronicle.monstersSlain;
    boss.health = 0;
    // The boss is counted with the next tick, and what it raised crumbles with it and is counted as felled.
    town.advance(1 / 60);
    town.advance(1 / 60);
    expect(raised.every((m) => m.health <= 0)).toBe(true);
    expect(town.chronicle.monstersSlain - felled).toBe(8 + 1);
  });
});
