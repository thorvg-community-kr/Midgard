import { describe, expect, it } from 'vitest';
import { createFirstPeople, newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import {
  callReached,
  castOdinSkill,
  gungnirAim,
  heldByRoots,
  odinCasts,
  odinSkillViews,
  rootsAim,
  spearAway,
} from '../../packages/engine/src/odin-skills';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { distance, point, type Point } from '../../packages/engine/src/geometry';
import { Calling, Monster, Race, Role, type Person } from '../../packages/engine/src/person';
import { StrikeKind } from '../../packages/engine/src/skill-catalog';
import type { Town } from '../../packages/engine/src/town';

function advance(town: Town, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 20); ++i) town.advance(0.05);
}
/** Odin alone on the founding shore, with a straight open stretch of ground to throw along. */
function shore(level = 9): { town: Town; odin: Person; along: (far: number, aside?: number) => Point } {
  const town = newOdinTown(5),
    odin = odinOf(town)!;
  odin.level = level;
  for (let turn = 0; turn < 16; ++turn) {
    const a = (turn / 16) * Math.PI * 2,
      dir = point(Math.cos(a), Math.sin(a)),
      along = (far: number, aside = 0) => point(odin.position.x + dir.x * far - dir.y * aside, odin.position.y + dir.y * far + dir.x * aside);
    let open = true;
    for (let far = -2; far <= 11 && open; far += 0.5)
      for (const aside of [-2, 0, 2]) if (!town.grid.walkable(along(far, aside))) open = false;
    if (open) return { town, odin, along };
  }
  throw new Error('no open stretch beside Odin');
}
function monster(town: Town, at: Point, rank = MonsterRank.Grunt): Monster {
  const m = new Monster(town.nextMonster++, 0, { ...at });
  m.health = m.vigor = 4000;
  m.rank = rank;
  m.angry = true;
  m.ready = town.clock() + 1000;
  town.beasts.push(m);
  return m;
}
function treeChild(town: Town, at: Point): Person {
  const p = town.makePerson(Role.Resident, Calling.Settler, at, Race.TreeBorn);
  p.health = 0.34;
  town.folk.push(p);
  return p;
}
const spearHits = (town: Town, odin: Person) =>
  town.hits().filter((hit) => hit.attacker === odin.id && hit.strike === StrikeKind.Pierce);

describe('Gungnir', () => {
  it('strikes exactly the enemies on its line, each once, and is out of his hand meanwhile', () => {
    const { town, odin, along } = shore(),
      onLine = [monster(town, along(2)), monster(town, along(4.5, 0.3)), monster(town, along(8.5, -0.3))],
      free = odin.ready;
    // Beside the line, behind Odin and beyond the spear's range.
    for (const at of [along(4, 1.3), along(-1.5), along(10)]) monster(town, at);
    expect(castOdinSkill(town, 'gungnir', along(3))).toBe(true);
    expect(spearAway(town)).toBe(true);
    expect(odin.ready).toBeGreaterThan(free);
    advance(town, 1);
    expect(spearHits(town, odin).map((hit) => hit.creature).sort()).toEqual(onLine.map((m) => m.id).sort());
    for (const m of onLine) expect(m.health).toBeLessThan(4000);
    expect(spearAway(town)).toBe(false);
    expect(odinCasts(town)[0].total).toBe(spearHits(town, odin).reduce((sum, hit) => sum + hit.damage, 0));
  });
  it('strikes with his own blow two and a half times over, and harder with every level', () => {
    const power = (level: number) => {
      const { town, odin, along } = shore(level),
        m = monster(town, along(3));
      castOdinSkill(town, 'gungnir', along(3));
      advance(town, 1);
      return (4000 - m.health) / town.blowStrength(odin);
    };
    expect(power(2)).toBeCloseTo(2.5, 2);
    expect(power(6)).toBeCloseTo(3.5, 2);
  });
  it('aims itself along the line through the most enemies when nobody points', () => {
    const { town, odin, along } = shore();
    monster(town, along(0, 3));
    const row = [monster(town, along(3)), monster(town, along(5)), monster(town, along(7))];
    expect(castOdinSkill(town, 'gungnir')).toBe(true);
    advance(town, 1);
    expect(spearHits(town, odin).map((hit) => hit.creature).sort()).toEqual(row.map((m) => m.id).sort());
  });
  it('is not thrown by itself with nothing in reach', () => {
    const { town } = shore();
    expect(gungnirAim(town)).toBeNull();
    expect(castOdinSkill(town, 'gungnir')).toBe(false);
    expect(odinSkillViews(town)[0].ready).toBe(true);
  });
});

describe('Roots', () => {
  it('hold an enemy where it stands, a guardian half as long, and let both go', () => {
    const { town, along } = shore(),
      grunt = monster(town, along(4)),
      guardian = monster(town, along(4.8, 0.5), MonsterRank.Guardian),
      outside = monster(town, along(4, 2.4)),
      stood = [grunt, guardian, outside].map((m) => ({ ...m.position }));
    expect(castOdinSkill(town, 'roots', along(4.3))).toBe(true);
    expect(odinCasts(town)[0].held.map((hold) => hold.creature).sort()).toEqual([grunt.id, guardian.id].sort());
    advance(town, 1.5);
    expect(grunt.position).toEqual(stood[0]);
    expect(guardian.position).toEqual(stood[1]);
    expect(distance(outside.position, stood[2])).toBeGreaterThan(0.3);
    advance(town, 1);
    expect(heldByRoots(town, grunt)).toBe(true);
    expect(heldByRoots(town, guardian)).toBe(false);
    advance(town, 1.5);
    expect(heldByRoots(town, grunt)).toBe(false);
    advance(town, 2);
    expect(distance(grunt.position, stood[0])).toBeGreaterThan(0.3);
  });
  it('come up under the thickest cluster when nobody points', () => {
    const { town, along } = shore();
    monster(town, along(2, -1.5));
    const cluster = [monster(town, along(5)), monster(town, along(5.5, 0.4)), monster(town, along(4.6, -0.5))];
    const at = rootsAim(town)!;
    expect(cluster.some((m) => distance(m.position, at) < 0.01)).toBe(true);
    expect(castOdinSkill(town, 'roots')).toBe(true);
    expect(odinCasts(town)[0].held).toHaveLength(3);
  });
});

describe("The Allfather's Call", () => {
  it('makes the tree children near Odin strike harder and quicker for a while, and then no more', () => {
    const { town, along } = shore(),
      near = treeChild(town, along(2)),
      far = treeChild(town, along(10)),
      plain = town.blowStrength(near);
    expect(castOdinSkill(town, 'call')).toBe(true);
    expect(town.blowStrength(near) / plain).toBeCloseTo(1.4, 5);
    expect(town.blowStrength(far)).toBe(plain);
    expect(callReached(town, near)).toBeGreaterThan(0);
    expect(callReached(town, far)).toBe(-1);
    const foe = monster(town, { ...near.position });
    near.ready = 0;
    town.strike(near, foe);
    expect(near.ready - town.clock()).toBeCloseTo(0.65, 5);
    advance(town, 8.1);
    expect(town.blowStrength(near)).toBe(plain);
    near.ready = 0;
    town.strike(near, foe);
    expect(near.ready - town.clock()).toBeCloseTo(1, 5);
  });
  it('brings a follower that fell behind back at a run', () => {
    const { town, along } = shore(),
      straggler = treeChild(town, along(3));
    town.band.members.push(straggler.id);
    straggler.position = along(10);
    const walk = town.walkingSpeed(straggler);
    castOdinSkill(town, 'call');
    expect(town.walkingSpeed(straggler) / walk).toBeCloseTo(1.6, 5);
  });
});

describe("Odin's skills open by his level and cool down", () => {
  it('opens Gungnir at 2, the call at 4 and roots at 7, with one notice each', () => {
    const { town, odin, along } = shore(1);
    monster(town, along(3));
    advance(town, 0.1);
    expect(odinSkillViews(town).map((view) => view.locked)).toEqual([true, true, true]);
    expect(castOdinSkill(town, 'gungnir', along(3))).toBe(false);
    odin.level = 2;
    advance(town, 0.1);
    expect(town.notices).toContain('Odin can now throw Gungnir.');
    expect(odinSkillViews(town).map((view) => view.locked)).toEqual([false, true, true]);
    expect(odinSkillViews(town)[0].fresh).toBe(true);
    odin.level = 7;
    advance(town, 0.1);
    expect(odinSkillViews(town).map((view) => view.locked)).toEqual([false, false, false]);
    expect(town.notices.filter((text) => text.startsWith('Odin can now'))).toHaveLength(3);
  });
  it('makes a skill wait out its cooldown', () => {
    const { town, along } = shore();
    monster(town, along(3));
    expect(castOdinSkill(town, 'gungnir', along(3))).toBe(true);
    expect(castOdinSkill(town, 'gungnir', along(3))).toBe(false);
    advance(town, 3.5);
    expect(odinSkillViews(town)[0].ready).toBe(false);
    advance(town, 0.6);
    expect(castOdinSkill(town, 'gungnir', along(3))).toBe(true);
  });
  it('leaves a settlement of residents with the band and its calling skills', () => {
    const { town, along } = shore();
    createFirstPeople(town);
    expect(odinSkillViews(town)).toEqual([]);
    expect(castOdinSkill(town, 'gungnir', along(3))).toBe(false);
  });
});
