import { describe, expect, it, vi } from 'vitest';
import { createCombatTown, frameCombat, presetOf, presetSetup } from '../../apps/web/src/native/combat-simulator';
import { CombatRecord, Outcome } from '../../apps/web/src/native/combat-record';
import { Structure } from '../../packages/engine/src/building-catalog';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { Camera, project } from '../../packages/engine/src/geometry';
import { heldGear, sproutGearRules } from '../../packages/engine/src/sprout-gear';
import { isSprout } from '../../packages/engine/src/sprouts';
import type { Town } from '../../packages/engine/src/town';

/** Plays a field to its end, reading it as the simulator's sheet does. */
function fight(town: Town, record: CombatRecord, most = 60 * 120) {
  for (let tick = 0; tick < most && record.outcome === Outcome.Fighting; ++tick) {
    town.advance(1 / 60, 1 / 60);
    if (tick % 6 === 0) record.observe(town);
  }
  record.observe(town);
  return record;
}
/** What each holds beyond the wooden tools it is born with. */
const kit = (town: Town) =>
  town.folk
    .filter(isSprout)
    .map((p) => heldGear(p).map((item) => item.id).filter((id) => !sproutGearRules.tools.includes(id)).sort().join('+') || 'hands')
    .sort();

describe('the combat simulator', () => {
  it('fields a group of the stream at a seat against tree children armed in the band order', () => {
    const town = createCombatTown(presetSetup('group-five'));
    // Blades and spears first, a shield beside a one-handed blade, then bows; the rest hold only their own tools.
    expect(kit(town)).toEqual([
      'flint-sword+shield+wooden-armor', 'flint-sword+shield+wooden-armor', 'flint-sword+shield+wooden-armor',
      'hands', 'hands', 'hands', 'hands',
      'short-bow', 'short-bow', 'short-bow+wooden-armor',
      'wooden-armor+wooden-spear', 'wooden-armor+wooden-spear',
    ]);
    expect(town.band.members).toHaveLength(12);
    expect(town.monsters().map((m) => m.rank).sort()).toEqual(
      [MonsterRank.Brute, MonsterRank.Swarmer, MonsterRank.Swarmer, MonsterRank.Swarmer, MonsterRank.Spitter].sort());
    expect(town.monsters().every((m) => m.raider)).toBe(true);
    expect(town.buildings().map((b) => b.kind).sort()).toEqual([Structure.Tent, Structure.Watchtower].sort());
  });

  it('keeps the stream away: only the fight it was set up with comes', () => {
    const town = createCombatTown(presetSetup('first-one'));
    for (let tick = 0; tick < 60 * 40; ++tick) town.advance(1 / 60, 1 / 60);
    expect(town.raids()).toBe(0);
    expect(town.monsters()).toHaveLength(0);
  });

  it('plays the same seed to the same end, and tells every kill', () => {
    const play = () => {
      const setup = presetSetup('first-three'), town = createCombatTown(setup);
      return fight(town, new CombatRecord(setup.setting));
    };
    const first = play(), again = play();
    expect(first.outcome).toBe(Outcome.Won);
    expect(again.gearRows()).toEqual(first.gearRows());
    expect(again.foeRowsList()).toEqual(first.foeRowsList());
    expect(first.gearRows().reduce((n, row) => n + row.kills, 0)).toBe(3);
  });

  it('begins a hostile place at its collapse with the guardian and its last wave', () => {
    const setup = presetSetup('guardian'), town = createCombatTown(setup);
    expect(town.monsters()).toHaveLength(0);
    for (let tick = 0; tick < 90 && !town.monsters().length; ++tick) town.advance(1 / 60, 1 / 60);
    expect(town.monsters().filter((m) => m.rank === MonsterRank.Guardian)).toHaveLength(1);
    expect(town.monsters()).toHaveLength(39);
  });

  it('maps an old scenario name to the nearest preset', () => {
    expect(presetOf('duel').id).toBe('first-one');
    expect(presetOf('horde').id).toBe('crowd');
  });

  it.each(['first-three', 'group-five'])('frames the %s field inside the room the controls leave', (preset) => {
    const town = createCombatTown(presetSetup(preset));
    const game = { state: () => town, setView: vi.fn() };
    for (const [width, height, free] of [
      [1280, 800, { x: 376, y: 100, w: 904, h: 700 }],
      [390, 844, { x: 0, y: 160, w: 390, h: 684 }],
    ] as const) {
      frameCombat(game, width, height, free, 0.1);
      const { x, y, zoom } = game.setView.mock.lastCall![0], view = new Camera(x, y, zoom);
      for (const { position } of [...town.people(), ...town.monsters()]) {
        if (position.x < 10 && position.y < 10) continue;
        const at = view.toScreen(project(position.x, position.y), width, height);
        expect(at.x).toBeGreaterThanOrEqual(free.x);
        expect(at.x).toBeLessThanOrEqual(free.x + free.w);
        expect(at.y).toBeGreaterThanOrEqual(free.y);
        expect(at.y).toBeLessThanOrEqual(free.y + free.h);
      }
    }
  });
});
