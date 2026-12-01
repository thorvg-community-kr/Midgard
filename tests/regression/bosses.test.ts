// Bosses, an experiment behind `bosses` (`boss-raids.ts`): from minute five a boss walks in for Odin, telegraphs its
// slam with a mark that a step out of escapes, and felled makes his next offer rare.
import { afterEach, describe, expect, it } from 'vitest';
import { loadSavedTown } from '../../apps/web/src/native/game-application';
import { bossBoon, bossRules, bossStep, isBoss, sendBoss } from '../../packages/engine/src/boss-raids';
import { CombatCue, MonsterRank } from '../../packages/engine/src/combat-events';
import { isChampion } from '../../packages/engine/src/monster-ranks';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { beyond } from '../../packages/engine/src/gate-progression';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { perkOffer } from '../../packages/engine/src/odin-perks';
import { encodeTown } from '../../packages/engine/src/save-game';
import { resetInvasionDials, setInvasionDials } from '../../packages/engine/src/raid-progression';
import { TownState } from '../../packages/engine/src/town-state';
import type { Town } from '../../packages/engine/src/town';
import { lairKind } from '../../packages/engine/src/town-monsters';
import { thoughtName } from '../../packages/engine/src/thought-names';
import { DungeonKind } from '../../packages/engine/src/world-types';

const at = (town: Town, minutes: number) => {
  town.time = TownState.startingTime + minutes * 60;
};
/** Every experiment off but the ones named, as the suite's setup (`experiments-off.ts`) leaves them. */
const only = (on: Record<string, boolean> = {}) =>
  setExperiments({ ...Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false])), ...on });
afterEach(() => {
  only();
  resetInvasionDials();
});

describe('bosses', () => {
  it('sends one boss at minute five, a raider of the guardian rank that is still a boss after a load', () => {
    only({ bosses: true });
    const town = newOdinTown(5);
    at(town, 4.9);
    expect(sendBoss(town, beyond)).toBe(false);
    at(town, 5);
    expect(sendBoss(town, beyond)).toBe(true);
    expect(sendBoss(town, beyond)).toBe(false);
    const bosses = town.beasts.filter(isBoss);
    expect(bosses.map((m) => [m.rank, m.raider, m.vigor])).toEqual([[MonsterRank.Guardian, true, 150]]);
    expect(loadSavedTown(encodeTown(town)).beasts.filter(isBoss).length).toBe(1);
  });
  it('hardens a boss with the minutes as every raider, besides its own growth', () => {
    only({ bosses: true });
    setInvasionDials({ harden: 0.1, hardenFrom: 10 });
    const town = newOdinTown(5);
    at(town, 15);
    expect(sendBoss(town, beyond)).toBe(true);
    // The third boss: 150 grown by half twice, hardened by a tenth for each of five minutes.
    expect(town.beasts.find(isBoss)!.vigor).toBeCloseTo(543.55, 1);
  });
  it('slams where Odin stood: inside the mark he is hurt and thrown back, a step out he is not', () => {
    only({ bosses: true });
    for (const dodge of [false, true]) {
      const town = newOdinTown(5), odin = odinOf(town)!;
      at(town, 5);
      sendBoss(town, beyond);
      const boss = town.beasts.find(isBoss)!;
      boss.position = town.grid.nearestWalkable({ x: odin.position.x + 3, y: odin.position.y });
      // It comes on a moment before its first slam.
      expect(bossStep(town as never, boss)).toBe(false);
      town.time += bossRules.first;
      expect(bossStep(town as never, boss)).toBe(true);
      const mark = town.events.find((e) => e.cue === CombatCue.Telegraph && e.creature === boss.id)!;
      expect(mark.radius).toBe(2.4);
      const from = { ...odin.position };
      if (dodge) odin.position = town.grid.nearestWalkable({ x: from.x - 3, y: from.y });
      town.time += bossRules.windup;
      bossStep(town as never, boss);
      expect(+odin.health.toFixed(2)).toBe(dodge ? 1 : 0.7);
      if (!dodge) expect(Math.hypot(odin.position.x - from.x, odin.position.y - from.y)).toBeGreaterThan(1);
    }
  });
  it('felled, gives a level and makes every card of the next drawn offer that can be taken again rare', () => {
    only({ bosses: true });
    const town = newOdinTown(5), odin = odinOf(town)!;
    // Past the founding lessons, so the offer is drawn.
    for (const id of ['set:campfire', 'set:roads', 'set:yards', 'set:stores']) town.told.push('perk:' + id);
    odin.level = 6;
    at(town, 5);
    sendBoss(town, beyond);
    const boss = town.beasts.find(isBoss)!, level = odin.level;
    boss.health = 0;
    town.tallyKill(boss);
    expect(odin.level).toBe(level + 1);
    expect(town.told.filter((entry) => entry === bossBoon).length).toBe(1);
    const offer = perkOffer(town)!;
    expect(offer.cards[2].rare).toBe(true);
    expect(offer.cards.every((card) => card.rare === (card.most === Infinity ? true : undefined))).toBe(true);
  });
  it("takes the five-minute elite group's place: at minute ten a boss sets out and no champion", () => {
    only({ bosses: true });
    const town = newOdinTown(5), odin = odinOf(town)!;
    // A settlement standing, so this is no last stand (whose elite groups still come).
    for (let i = 0; i < 12; ++i) makeSprout(town, TreeSpecies.GreenFir, { ...odin.position }, 'worker');
    at(town, 10);
    town.advance(0.1);
    expect([town.beasts.some(isBoss), town.beasts.some(isChampion)]).toEqual([true, false]);
  });
  it('makes the second boss the Rime giant of the giants\' kind on a map where no giants\' hall stands', () => {
    only({ bosses: true });
    const town = newOdinTown(5);
    for (const site of town.world.dungeons()) site.kind = DungeonKind.Cave;
    at(town, 10);
    expect(sendBoss(town, beyond)).toBe(true);
    const boss = town.beasts.find(isBoss)!;
    expect([thoughtName(town.world.dungeons(), boss), lairKind(town.world, boss)]).toEqual(['Rime giant', DungeonKind.GiantHall]);
  });
  it('sends no boss with the experiment off', () => {
    only({ bosses: false });
    const town = newOdinTown(5);
    at(town, 5);
    town.advance(0.1);
    expect(town.beasts.some(isBoss)).toBe(false);
  });
});
