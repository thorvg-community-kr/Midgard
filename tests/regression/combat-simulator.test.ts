import { describe, expect, it, vi } from 'vitest';
import { combatScenarios, createCombatTown, frameCombat, type CombatScenario } from '../../apps/web/src/native/combat-simulator';
import { equippedItem } from '../../packages/engine/src/equipment';
import { Camera, project } from '../../packages/engine/src/geometry';
import type { Town } from '../../packages/engine/src/town';

function play(town: Town) {
  const serial = town.nextBlow;
  for (let i = 0; i < 200 && town.nextBlow === serial; ++i) town.advance(0.05);
  return town.hits().map(hit => [hit.at, hit.attacker, hit.creature, hit.person, hit.damage]);
}

describe('the combat simulator', () => {
  it.each(Object.keys(combatScenarios) as CombatScenario[])('plays the %s encounter using real combat', scenario => {
    const town = createCombatTown(scenario), { residents, monsters } = combatScenarios[scenario];
    expect(town.population()).toBe(residents);
    expect(town.monsters()).toHaveLength(monsters);
    expect(town.people().every(p => p.aggressive && equippedItem(p, 'weapon'))).toBe(true);
    for (const unit of [...town.people(), ...town.monsters()]) {
      expect(town.grid.walkable(unit.position)).toBe(true);
      expect(town.map().revealed(unit.position)).toBe(true);
    }
    expect(play(town).length).toBeGreaterThan(0);
    expect(town.inCombat()).toBe(true);
    const finished = () => town.monsters().length === 0 || !town.people().some(p => p.health > 0 && p.downedAt < 0);
    for (let i = 0; i < 1200 && !finished(); ++i) town.advance(0.1);
    expect(finished()).toBe(true);
    expect(town.raids()).toBe(0);
    expect(town.guests()).toBe(0);
  });

  it('replays from the same initial state in an independent town', () => {
    const original = createCombatTown(), replay = createCombatTown();
    const ready = replay.clock(), firstBlows = play(original);
    expect(replay.clock()).toBe(ready);
    expect(replay.hits()).toHaveLength(0);
    expect(play(replay)).toEqual(firstBlows);
  });

  it.each(Object.keys(combatScenarios) as CombatScenario[])('keeps the %s sprites below the controls after a resize', scenario => {
    const town = createCombatTown(scenario);
    const game = { state: () => town, selectPeople: vi.fn(), setView: vi.fn() };
    for (const [width, height] of [[320, 568], [568, 320], [1280, 800]]) {
      frameCombat(game, width, height);
      const { x, y, zoom } = game.setView.mock.lastCall![0], view = new Camera(x, y, zoom);
      for (const { position } of [...town.people(), ...town.monsters()]) {
        const at = view.toScreen(project(position.x, position.y), width, height);
        expect(at.x - 14 * zoom).toBeGreaterThanOrEqual(12 - 0.01);
        expect(at.x + 14 * zoom).toBeLessThanOrEqual(width - 12 + 0.01);
        expect(at.y - 31 * zoom).toBeGreaterThanOrEqual(104 - 0.01);
        expect(at.y + 5 * zoom).toBeLessThanOrEqual(height - 12 + 0.01);
      }
    }
    expect(game.selectPeople).not.toHaveBeenCalled();
  });

  it('preserves the camera when an empty field is resized', () => {
    const town = createCombatTown(), setView = vi.fn();
    town.folk = [];
    town.beasts = [];
    frameCombat({ state: () => town, setView }, 568, 320);
    expect(setView).not.toHaveBeenCalled();
  });
});
