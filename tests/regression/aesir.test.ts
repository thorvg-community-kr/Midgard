// The opening choice of a new game and the Æsir who answer the bosses of days 3 and 6 (`odin-perks.ts`, `aesir.ts`).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadSavedTown } from '../../apps/web/src/native/game-application';
import { aesirGods, aesirJoined, aesirUp, deferAesir } from '../../packages/engine/src/aesir';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { pendingPerks, perkOffer, takeOffered } from '../../packages/engine/src/odin-perks';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { encodeTown } from '../../packages/engine/src/save-game';

describe('the opening choice', () => {
  it('offers Resource yards (Roads being given), a strength row of one kind and Busy workers once, and spends no level on it', () => {
    let town = newOdinTown(5);
    expect(perkOffer(town)?.kind).toBe('opening');
    expect(perkOffer(town)!.cards.map((card) => card.id)).toEqual(['set:yards', 'units:archer', 'units:work']);
    expect(takeOffered(town, 1)).toBe(true);
    expect(pendingPerks(town)).toBe(0);
    town = loadSavedTown(encodeTown(town));
    expect(perkOffer(town)).toBe(null);
    odinOf(town)!.level = 2;
    expect([pendingPerks(town), perkOffer(town)?.kind]).toEqual([1, 'level']);
  });
});

describe('the Æsir', () => {
  // The campaign's days (3 and 6); every other switch off, as the suite has them.
  const off = Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false]));
  beforeAll(() => setExperiments({ ...off, steps: true }));
  afterAll(() => setExperiments(off));
  it('answer day 3 at a price from the stores, and day 6 with strengthenings and a dearer god', () => {
    const town = newOdinTown(4);
    takeOffered(town, 2);
    town.told.push('boss-day:3');
    const offer = perkOffer(town)!;
    expect(offer.kind).toBe('aesir');
    expect(offer.cards.map((card) => [card.id, card.cost])).toEqual([
      ['aesir:heimdall', { wood: 40, stone: 25 }], ['aesir:loki', { wood: 30, stone: 25 }], ['aesir:thor', { wood: 50, stone: 0 }],
    ]);
    // Not payable: nothing is taken; put by, it waits.
    expect(takeOffered(town, 2)).toBe(false);
    deferAesir(town);
    expect(perkOffer(town)).toBe(null);
    town.told = town.told.filter((entry) => !entry.startsWith('aesir-later:'));
    town.stock().wood += 60;
    expect(takeOffered(town, 2)).toBe(true);
    expect([town.stock().wood, town.told.includes('aesir:thor'), pendingPerks(town)]).toEqual([10, true, 0]);
    town.told.push('boss-day:6');
    const ids = perkOffer(town)!.cards.map((card) => card.id);
    expect(ids.filter((id) => id.startsWith('aesir-up:thor-'))).toHaveLength(2);
    expect(perkOffer(town)!.cards[2].cost).toEqual({ wood: 40, stone: 80 });
  });

  it.each([
    [1, 'heimdall', ['heimdall-ward', 'heimdall-echo']],
    [2, 'skadi', ['skadi-trail', 'skadi-reach']],
    [5, 'freyr', ['freyr-reach', 'freyr-breach']],
  ] as const)('offers and saves a recruit from seed %i (%s) and their upgrades', (seed, id, upgradeIds) => {
    const town = newOdinTown(seed);
    expect(takeOffered(town, 2)).toBe(true);
    town.told.push('boss-day:3');
    const join = perkOffer(town)!.cards.findIndex((card) => card.id === `aesir:${id}`);
    const god = aesirGods.find((g) => g.id === id)!;
    expect(join).toBeGreaterThanOrEqual(0);
    const stock = town.stock();
    stock.wood = stock.stone = 200;
    expect(takeOffered(town, join)).toBe(true);
    expect([stock.wood, stock.stone]).toEqual([200 - god.cost.wood, 200 - god.cost.stone]);
    town.told.push('boss-day:6');
    const upgrades = perkOffer(town)!.cards.slice(0, 2);
    expect(upgrades.map(({ id }) => id).sort()).toEqual(upgradeIds.map((id) => `aesir-up:${id}`).sort());
    expect(takeOffered(town, 0)).toBe(true);
    const saved = loadSavedTown(encodeTown(town));
    expect(aesirJoined(saved)).toEqual([id]);
    expect(aesirUp(saved, upgrades[0].id.slice('aesir-up:'.length))).toBe(true);
    expect(perkOffer(saved)).toBeNull();
  });
});
