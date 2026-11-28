import { Structure } from './building-catalog';
import {
  backpackSize,
  equipmentSlots,
  isShield,
  itemCatalog,
  itemSpec,
  type EquipmentSlot,
  type ItemSpec,
  type WorkKind,
} from './equipment';
import { odinOf } from './odin-identity';
import { Activity, type Person } from './person';
import { isTreeBorn } from './sprout-rules';
import type { TownState } from './town-state';
import { activeHarvestDuration, retimeHarvest } from './work-timing';

// Odin's stock: the settlement's gear, counted by item, and the rule that hands it to the tree children.
// It lies in Odin's own inventory past the pack's slots, one stack an item, so saves carry it as they carry any pack.

export const stockRules = {
  /** What a new game gives Odin: tools for the first few to fell, mine, build and dig, and two plain weapons. */
  kit: { 'wooden-axe': 2, 'wooden-pick': 1, 'wooden-mallet': 2, 'wooden-shovel': 2, 'wooden-sword': 1, 'short-bow': 1 } as Record<string, number>,
};
/** Told the first time a tree child is handed a tool, and a weapon. */
export const firstToolDeed = 'stock-first-tool',
  firstWeaponDeed = 'stock-first-weapon';
/** Told once a station has made a tool, and a weapon or shield, for the stock. */
export const madeToolDeed = 'stock-made-tool',
  madeWeaponDeed = 'stock-made-weapon';

const stacks = (odin: Person | null) => (odin ? odin.inventory.slice(backpackSize) : []);
/** How many of an item lie in the stock. */
export function stockCount(town: TownState, id: string): number {
  for (const stack of stacks(odinOf(town))) if (stack?.item === id) return stack.quantity;
  return 0;
}
/** Puts gear into the stock. Whoever waits for it gets it by `restock`. */
export function addStock(town: TownState, id: string, count = 1): boolean {
  const odin = odinOf(town),
    item = itemSpec(id);
  if (!odin || !item || item.maximumStack !== 1 || count < 1) return false;
  const stack = stacks(odin).find((s) => s?.item === id);
  if (stack) stack.quantity += count;
  else odin.inventory.push({ item: id, quantity: count });
  // Gear moves nothing on the map: `town.changes` would rebuild the walk grid and the world's objects.
  return true;
}
/** Takes one of an item out of the stock. */
export function takeStock(town: TownState, id: string): boolean {
  const odin = odinOf(town),
    index = odin ? odin.inventory.findIndex((s, i) => i >= backpackSize && s?.item === id) : -1;
  if (!odin || index < 0) return false;
  const stack = odin.inventory[index]!;
  if (--stack.quantity <= 0) odin.inventory.splice(index, 1);
  return true;
}
/** Empties the stock: a game with residents has none. */
export function clearStock(town: TownState): void {
  const odin = odinOf(town);
  if (odin) odin.inventory.length = backpackSize;
}
export function giveStartingKit(town: TownState): void {
  for (const [id, count] of Object.entries(stockRules.kit)) addStock(town, id, count);
}

/** What a tree child holds and wears: one thing a slot, each in its own pack slot. */
export function heldGear(p: Person): ItemSpec[] {
  const out: ItemSpec[] = [];
  for (let slot = 0; slot < backpackSize; ++slot) {
    const item = p.inventory[slot] && itemSpec(p.inventory[slot]!.item);
    if (item && item.category !== 'resource') out.push(item);
  }
  return out;
}
/** The thing in its hand: the weapon, else the tool. */
export function heldInHand(p: Person): ItemSpec | null {
  const gear = heldGear(p);
  return gear.find((item) => item.category === 'weapon') ?? gear.find((item) => item.category === 'tool') ?? null;
}
export interface StockRow {
  item: ItemSpec;
  /** Lying in the stock, and in the hands or on the bodies of tree children. */
  stock: number;
  hands: number;
}
/** Every item the settlement has, by make, in the catalog's order. */
export function stockRows(town: TownState): StockRow[] {
  const hands = new Map<string, number>();
  for (const p of town.folk)
    if (isTreeBorn(p) && p.health > 0) for (const item of heldGear(p)) hands.set(item.id, (hands.get(item.id) ?? 0) + 1);
  const out: StockRow[] = [];
  for (const item of itemCatalog) {
    const stock = stockCount(town, item.id),
      held = hands.get(item.id) ?? 0;
    if (stock || held) out.push({ item, stock, hands: held });
  }
  return out;
}
/** How many of an item the settlement has, in stock and in hands. */
export function ownedCount(town: TownState, id: string): number {
  const row = stockRows(town).find((r) => r.item.id === id);
  return row ? row.stock + row.hands : 0;
}

/** What a tree child is equipped for. 0: nothing at hand, it keeps its tool. */
export enum GearNeed {
  None,
  Arms,
  Felling,
  Mining,
  Building,
  Digging,
  Sawing,
}
const workOf: Partial<Record<GearNeed, WorkKind>> = {
  [GearNeed.Felling]: 'woodcutting',
  [GearNeed.Mining]: 'mining',
  [GearNeed.Building]: 'construction',
  [GearNeed.Digging]: 'digging',
  [GearNeed.Sawing]: 'sawing',
};
/** Following Odin it needs arms; at work, the tool of the work it has just begun. */
export function gearNeed(town: TownState, p: Person): GearNeed {
  if (town.band.has(p.id)) return GearNeed.Arms;
  switch (p.activity) {
    case Activity.Felling:
      return GearNeed.Felling;
    case Activity.Mining:
      return GearNeed.Mining;
    case Activity.Building:
    case Activity.Crafting:
      return GearNeed.Building;
    case Activity.Roadwork:
      return GearNeed.Digging;
    case Activity.Working:
      return town.building(p.job)?.kind === Structure.Sawmill ? GearNeed.Sawing : GearNeed.None;
    default:
      return GearNeed.None;
  }
}

type Rank = (item: ItemSpec) => number;
const slotOf = (item: ItemSpec): EquipmentSlot => (item.category === 'tool' ? 'tool1' : item.slots[0]);
function holding(p: Person, slot: EquipmentSlot): ItemSpec | null {
  const stack = p.inventory[p.equipment[slot] - 1];
  return stack ? itemSpec(stack.item) : null;
}
function touched(town: TownState, p: Person): void {
  p.gearedAt = town.time;
  ++p.lookRevision;
}
function giveBack(town: TownState, p: Person, slot: EquipmentSlot): boolean {
  const index = p.equipment[slot] - 1,
    stack = p.inventory[index];
  if (!stack) return false;
  p.inventory[index] = null;
  p.equipment[slot] = -1;
  addStock(town, stack.item);
  touched(town, p);
  return true;
}
function take(town: TownState, p: Person, item: ItemSpec): boolean {
  const slot = slotOf(item),
    free = p.inventory.findIndex((stack, i) => i < backpackSize && !stack);
  if (free < 0 || !takeStock(town, item.id)) return false;
  p.inventory[free] = { item: item.id, quantity: 1 };
  p.equipment[slot] = free + 1;
  touched(town, p);
  const deed = item.category === 'tool' ? firstToolDeed : item.category === 'weapon' ? firstWeaponDeed : '';
  if (deed && !town.told.includes(deed)) town.told.push(deed);
  return true;
}
/** The best of the stock by `rank` (0 and below: not wanted), the catalog's order breaking ties. */
function bestInStock(town: TownState, rank: Rank): ItemSpec | null {
  let best: ItemSpec | null = null;
  for (const stack of stacks(odinOf(town))) {
    const item = stack && itemSpec(stack.item);
    if (item && rank(item) > 0 && (!best || rank(item) > rank(best))) best = item;
  }
  return best;
}
/** Holds the best the stock has for a slot: swaps only for something strictly better. True when anything changed. */
function fill(town: TownState, p: Person, slot: EquipmentSlot, rank: Rank): boolean {
  const held = holding(p, slot),
    best = bestInStock(town, (item) => (slotOf(item) === slot ? rank(item) : 0));
  if (!best || (held && rank(held) >= rank(best))) return false;
  if (held) giveBack(town, p, slot);
  return take(town, p, best);
}
/**
 * Who follows is armed in this order: blades, clubs and spears first, beside them a shield where a hand is free;
 * then bows; then the other two-handed arms (staffs). Within each, the better make first.
 */
export const weaponClass = (item: ItemSpec): number => (item.visual === 'bow' ? 1 : item.visual === 'staff' ? 2 : 0);
const weaponRank: Rank = (item) =>
  item.category === 'weapon' ? (3 - weaponClass(item)) * 1000 + item.attackBonus * 100 + item.reach : 0,
  shieldRank: Rank = (item) => (isShield(item) ? item.block : 0),
  armourRank: Rank = (item) => (item.category === 'armor' && !isShield(item) ? item.defense + item.walkBonus * 0.01 : 0),
  packRank: Rank = (item) => item.carry,
  toolRank = (work: WorkKind): Rank => (item) => (item.category === 'tool' && item.work.includes(work) ? item.rate : 0);
const arms: readonly EquipmentSlot[] = ['weapon', 'offhand', 'body', 'head', 'feet'];
/**
 * Hands one tree child what it needs now and takes back what it does not. Whoever follows Odin holds the best
 * weapon of the stock, a shield beside a one-handed weapon, and armour; whoever works holds the tool of the work
 * it has begun, kept until it begins another, and a pack basket. Changing between the two gives back the one and takes the other. True when anything went
 * back to the stock, which may now serve someone else (`restock`).
 */
export function handOut(town: TownState, p: Person, need = gearNeed(town, p)): boolean {
  if (!isTreeBorn(p) || p.health <= 0 || !odinOf(town)) return false;
  const harvestBefore = activeHarvestDuration(p);
  let returned = false;
  p.gearedFor = need;
  if (need === GearNeed.Arms) {
    fill(town, p, 'weapon', weaponRank);
    // With no weapon for it, a follower fights with the work tool it holds: poor, but better than bare hands.
    const weapon = holding(p, 'weapon'),
      tool = weapon ? null : holding(p, 'tool1');
    returned = giveBack(town, p, 'accessory') || returned;
    if (!tool) returned = giveBack(town, p, 'tool1') || returned;
    if ((weapon ?? tool)?.hands === 2) returned = giveBack(town, p, 'offhand') || returned;
    else fill(town, p, 'offhand', shieldRank);
    for (const slot of ['body', 'head', 'feet'] as const) fill(town, p, slot, armourRank);
  } else {
    for (const slot of arms) returned = giveBack(town, p, slot) || returned;
    const work = workOf[need];
    if (work) {
      const rank = toolRank(work),
        best = bestInStock(town, rank);
      let held = holding(p, 'tool1');
      // A tool of another work goes back as this work begins, so that it does not lie idle in a wrong hand.
      if (held && rank(held) <= 0) {
        returned = giveBack(town, p, 'tool1') || returned;
        held = null;
      }
      if (best && (!held || rank(best) > rank(held))) {
        if (held) returned = giveBack(town, p, 'tool1') || returned;
        take(town, p, best);
      } else if (!best && !held) {
        // The stock has none: a tool for this work that lies idle in the hand of one at a loose end comes here.
        const idleTool = (q: Person) => {
          const tool = holding(q, 'tool1');
          return !!tool && rank(tool) > 0;
        };
        const donor = town.folk.find(
          (q) => q !== p && isTreeBorn(q) && q.health > 0 && !town.band.has(q.id) && gearNeed(town, q) === GearNeed.None && idleTool(q),
        );
        if (donor) {
          const tool = holding(donor, 'tool1')!;
          giveBack(town, donor, 'tool1');
          take(town, p, tool);
        }
      }
      fill(town, p, 'accessory', packRank);
    }
  }
  retimeHarvest(p, town.time, harvestBefore);
  return returned;
}
/**
 * The stock has gained something: those who follow take what betters them, in the band's order, then those at work.
 * Runs when an item is made, given back or left by a unit that is gone: never every tick.
 */
export function restock(town: TownState): void {
  if (!stacks(odinOf(town)).length) return;
  const byId = new Map<number, Person>();
  for (const p of town.folk) if (isTreeBorn(p) && p.health > 0) byId.set(p.id, p);
  for (const id of town.band.members) {
    const p = byId.get(id);
    if (p) handOut(town, p, GearNeed.Arms);
    byId.delete(id);
  }
  for (const p of byId.values()) if (p.gearedFor > GearNeed.Arms) handOut(town, p, p.gearedFor);
}
/** Each tick, for one tree child: has what it needs changed? Only then is anything handed. */
export function noteGearNeed(town: TownState, p: Person): void {
  const need = gearNeed(town, p);
  if (need === p.gearedFor || (need === GearNeed.None && p.gearedFor !== GearNeed.Arms && p.gearedFor >= 0)) return;
  if (handOut(town, p, need)) restock(town);
}
/** A unit that is gone leaves what it held to the stock. */
export function returnGear(town: TownState, p: Person): void {
  let any = false;
  for (const slot of equipmentSlots) any = giveBack(town, p, slot) || any;
  if (any) restock(town);
}
/** The best tool for a work that this tree child holds or could be handed now: what the gates of a work ask. */
export function toolInReach(p: Person, work: WorkKind): ItemSpec | null {
  const rank = toolRank(work);
  let best: ItemSpec | null = null;
  for (const stack of [...p.inventory.slice(0, backpackSize), ...stacks(p.stockOf)]) {
    const item = stack && itemSpec(stack.item);
    if (item && rank(item) > 0 && (!best || rank(item) > rank(best))) best = item;
  }
  return best;
}
