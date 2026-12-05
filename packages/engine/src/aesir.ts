// The Æsir who answer a boss's fall. The user, 2026-12-03: "When you kill a boss you can choose a hero / relic,
// something special (but with an added cost): Thor: pay 50 wood; ... the first boss (I mean when you kill day 3's
// boss). And these can be strengthened on day 6 (three choices: Thor: lightning comes down and deals damage | Loki: ...
// | Thor: the hammer Mjölnir ...)".
// So when the step's boss of day 3 falls, three of the Æsir are offered as cards, each paid from the stores; the one
// taken fights beside Odin by itself (`aesir-heroes.ts`). When day 6's boss falls, three more cards: two strengthenings
// of the god taken and one more god, dearer. A card the stores cannot pay is greyed; Later puts the offer by until the
// next day's battle has ended. Everything is one entry of `town.told`: `aesir:<id>` a god who has joined,
// `aesir-up:<id>` a strengthening, `aesir-later:<day>` an offer put by, `boss-day:<day>` a day whose boss fell.
// Nothing more is saved.
import { Product } from './building-catalog';
import { dayPhase, roundReached } from './battle-state';
import { experiment } from './experiments';
import { hash01 } from './numeric';
import { fromPool } from './odin-pouch';
import type { Town } from './town';
import type { TownState } from './town-state';

export type AesirId = 'thor' | 'loki' | 'freyja' | 'tyr' | 'heimdall' | 'skadi' | 'freyr';
export interface AesirCost {
  wood: number;
  stone: number;
}
export interface AesirCard {
  /** `aesir:<god>` or `aesir-up:<strengthening>`. */
  id: string;
  god: AesirId;
  name: string;
  line: string;
  cost: AesirCost;
}
interface God {
  id: AesirId;
  name: string;
  cost: AesirCost;
  ups: readonly { id: string; name: string; line: string; cost: AesirCost }[];
}
export const aesirGods: readonly God[] = [
  {
    id: 'thor', name: 'Thor',
    cost: { wood: 50, stone: 0 },
    ups: [
      { id: 'thor-storm', name: 'Thor: Thunderstorm', line: 'Lightning ×3', cost: { wood: 90, stone: 30 } },
      { id: 'thor-mjolnir', name: 'Thor: Mjölnir thrown', line: 'Hammer throw', cost: { wood: 80, stone: 40 } },
      { id: 'thor-girdle', name: 'Thor: Megingjörð', line: 'Attack, health up', cost: { wood: 60, stone: 60 } },
    ],
  },
  {
    id: 'loki', name: 'Loki',
    cost: { wood: 30, stone: 25 },
    ups: [
      { id: 'loki-bewilder', name: 'Loki: Bewilder', line: 'Fire stuns', cost: { wood: 70, stone: 50 } },
      { id: 'loki-twin', name: 'Loki: Twin fires', line: 'Fires ×2', cost: { wood: 90, stone: 30 } },
      { id: 'loki-logi', name: 'Loki: Wildfire', line: 'Fire wider, longer', cost: { wood: 60, stone: 60 } },
    ],
  },
  {
    id: 'freyja', name: 'Freyja',
    cost: { wood: 20, stone: 40 },
    ups: [
      { id: 'freyja-valkyries', name: 'Freyja: Valkyries', line: 'Spears from above', cost: { wood: 90, stone: 40 } },
      { id: 'freyja-necklace', name: 'Freyja: Brísingamen', line: 'Healing up', cost: { wood: 50, stone: 70 } },
      { id: 'freyja-falcon', name: 'Freyja: Falcon cloak', line: 'Attack speed ×2', cost: { wood: 70, stone: 50 } },
    ],
  },
  {
    id: 'tyr', name: 'Týr',
    cost: { wood: 40, stone: 20 },
    ups: [
      { id: 'tyr-oath', name: "Týr: Warrior's oath", line: 'Wider aura', cost: { wood: 80, stone: 40 } },
      { id: 'tyr-gleipnir', name: 'Týr: Gleipnir', line: 'Sweep binds', cost: { wood: 70, stone: 50 } },
      { id: 'tyr-shield', name: 'Týr: Shield of the brave', line: 'Health, sweeps up', cost: { wood: 60, stone: 60 } },
    ],
  },
  {
    id: 'heimdall', name: 'Heimdall',
    cost: { wood: 40, stone: 25 },
    ups: [
      { id: 'heimdall-ward', name: 'Heimdall: Hold the line', line: 'Shields 5 allies', cost: { wood: 70, stone: 45 } },
      { id: 'heimdall-echo', name: 'Heimdall: Answering call', line: 'Breaks war cries', cost: { wood: 55, stone: 65 } },
    ],
  },
  {
    id: 'skadi', name: 'Skaði',
    cost: { wood: 35, stone: 30 },
    ups: [
      { id: 'skadi-trail', name: 'Skaði: Follow the trail', line: 'Mark passes on', cost: { wood: 80, stone: 35 } },
      { id: 'skadi-reach', name: 'Skaði: Long draw', line: 'Range +2', cost: { wood: 55, stone: 55 } },
    ],
  },
  {
    id: 'freyr', name: 'Freyr',
    cost: { wood: 50, stone: 20 },
    ups: [
      { id: 'freyr-reach', name: 'Freyr: Far charge', line: 'Charge +2', cost: { wood: 90, stone: 30 } },
      { id: 'freyr-breach', name: 'Freyr: Open the way', line: 'Pushes 3 more', cost: { wood: 60, stone: 55 } },
    ],
  },
];
const joinMark = 'aesir:', upMark = 'aesir-up:', laterMark = 'aesir-later:', bossMark = 'boss-day:';
/** The days whose bosses bring an offer: the campaign's first and second step's boss, else the first two bosses. */
export const aesirDays = (): readonly [number, number] => (experiment('steps') ? [3, 6] : [5, 10]);
/** The gods who have joined, in the order they came. */
export const aesirJoined = (town: TownState): AesirId[] =>
  town.told.filter((e) => e.startsWith(joinMark)).map((e) => e.slice(joinMark.length) as AesirId);
export const aesirUp = (town: TownState, id: string): boolean => town.told.includes(upMark + id);
/** A boss has fallen: its day is told, so its offer is due (`campaign-steps.ts` `bossFelled`). */
export function noteBossDay(town: TownState): void {
  const mark = bossMark + roundReached(town);
  if (!town.told.includes(mark)) town.told.push(mark);
}
const reached = (town: TownState, day: number): boolean => town.told.includes(bossMark + day) || roundReached(town) > day;
/** The choices of the Æsir made so far. */
const made = (town: TownState): number => town.told.filter((e) => e.startsWith(joinMark) || e.startsWith(upMark)).length;
/** Offers the bosses have brought so far: one for each of the two days reached. */
const brought = (town: TownState): number => aesirDays().filter((day) => reached(town, day)).length;
/** Put by: until the next day's battle is over (`dayPhase` past its battle on a later day). */
function putBy(town: TownState): boolean {
  const entry = town.told.find((e) => e.startsWith(laterMark));
  if (!entry) return false;
  const day = Number(entry.slice(laterMark.length)), phase = dayPhase(town);
  return roundReached(town) <= day || phase === 'round' || phase === 'dawn';
}
/** An offer of the Æsir waits to be dealt. */
export const aesirDue = (town: TownState): boolean => made(town) < brought(town) && !putBy(town);
const card = (god: God, cost: AesirCost, up?: God['ups'][number]): AesirCard =>
  up ? { id: upMark + up.id, god: god.id, name: up.name, line: up.line, cost: up.cost }
    : { id: joinMark + god.id, god: god.id, name: god.name, line: `Summon ${god.name}`, cost };
/** The three cards of the offer waiting: three gods while none has joined, else two strengthenings of those who have and
 * one more god, its price doubled for each god already come. Drawn from the world's seed and the choices made. */
export function aesirOffer(town: TownState): AesirCard[] | null {
  if (!aesirDue(town)) return null;
  const seed = town.world.seed(), n = made(town), joined = aesirJoined(town),
    order = <T>(list: readonly T[], salt: number) =>
      list.map((item, i) => [hash01(seed, n, i, salt), item] as const).sort((a, b) => a[0] - b[0]).map(([, item]) => item);
  const newGods = order(aesirGods.filter((g) => !joined.includes(g.id)), 0xae51),
    price = (g: God): AesirCost => ({ wood: g.cost.wood * (1 + joined.length), stone: g.cost.stone * (1 + joined.length) });
  if (!joined.length) return newGods.slice(0, 3).map((g) => card(g, price(g)));
  const ups = order(aesirGods.filter((g) => joined.includes(g.id)).flatMap((g) => g.ups.filter((u) => !aesirUp(town, u.id)).map((u) => card(g, g.cost, u))), 0xae52),
    cards = [...ups.slice(0, 2), ...newGods.slice(0, 1).map((g) => card(g, price(g)))];
  for (const extra of [...ups.slice(2), ...newGods.slice(1).map((g) => card(g, price(g)))]) if (cards.length < 3) cards.push(extra);
  return cards.length ? cards : null;
}
/** What the stores lack of a card's cost, or null when they hold it. */
export function aesirLacks(town: Town, cost: AesirCost): AesirCost | null {
  const stock = town.stock(), wood = Math.max(0, cost.wood - stock.wood), stone = Math.max(0, cost.stone - stock.stone);
  return wood || stone ? { wood, stone } : null;
}
/** Takes a card of the offer waiting: pays from the stores and tells it. False when it cannot be paid or is not offered. */
export function takeAesir(town: Town, id: string): boolean {
  const chosen = aesirOffer(town)?.find((c) => c.id === id);
  if (!chosen || aesirLacks(town, chosen.cost)) return false;
  fromPool(town, Product.Wood, chosen.cost.wood);
  fromPool(town, Product.Stone, chosen.cost.stone);
  town.told = town.told.filter((e) => !e.startsWith(laterMark));
  town.told.push(id);
  const god = aesirGods.find((g) => g.id === chosen.god)!;
  town.notify(id.startsWith(joinMark) ? `${god.name} joins the defence.` : `${chosen.name.slice(god.name.length + 2)}: ${god.name} grows stronger.`);
  return true;
}
/** Puts the offer by until the next day's battle is over. */
export function deferAesir(town: TownState): void {
  if (!aesirDue(town)) return;
  town.told = town.told.filter((e) => !e.startsWith(laterMark));
  town.told.push(laterMark + roundReached(town));
}
