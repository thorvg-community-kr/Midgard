import { backpackSize, equippedItem, isShield, itemCatalog, itemSpec, lineOf, type EquipmentSlot, type ItemSpec } from './equipment';
import { hash01 } from './numeric';
import { favourOf } from './hero-favour';
import { armsVariety, workerVarietyOf, type WorkerVariety } from './kind-varieties';
import { birthMake, hasPerk } from './odin-perks';
import type { Person } from './person';
import { isTreeBorn } from './sprout-rules';
import type { TownState } from './town-state';
import { meleeUnitTypes, unitTypeOf, type UnitType } from './unit-types';

// What a tree child holds: the gear it is born with, and keeps. Nothing is crafted for it and nothing is handed
// out: the user, 2026-11-29, "Workbench: delete its function (don't delete the assets). Just have ordinary units
// carry wooden tools by default (not weapons, not clothes or boots: only the tools that really raise work
// efficiency)", then "The smithy: delete its function the same way."

export const sproutGearRules = {
  /**
   * The wooden tools a tree child has from the moment it is made: one for each work it does that a tool speeds
   * (felling, mining, building, digging). No hoe: tree children do not farm. No saw: there is no wooden one.
   */
  tools: ['wooden-axe', 'wooden-pick', 'wooden-mallet', 'wooden-shovel'] as readonly string[],
  /**
   * What each kind of tree child is born holding besides (`unit-types.ts`), as the first make of each line with its
   * share of the lot. An axe doubles as a tool and a weapon. A warrior's club makes it a maul warrior, the old breaker
   * (`kind-varieties.ts`).
   */
  arms: {
    worker: [],
    warrior: [['wooden-sword', 0.3], ['wooden-axe', 0.25], ['wooden-spear', 0.25], ['wooden-club', 0.2]],
    archer: [['short-bow', 1]],
    mage: [['wooden-staff', 1]],
  } as Record<UnitType, readonly (readonly [string, number])[]>,
  /** The kinds equipped with a shield by the Shield training choice. */
  shielded: meleeUnitTypes,
};

/** Puts `id` into a free pack slot and, for a held or worn thing, into its slot. False with no room. */
export function bear(p: Person, id: string, slot: EquipmentSlot | null = null): boolean {
  const item = itemSpec(id),
    free = p.inventory.findIndex((stack, i) => i < backpackSize && !stack);
  if (!item || item.category === 'resource' || free < 0) return false;
  p.inventory[free] = { item: id, quantity: 1 };
  if (slot && item.slots.includes(slot)) p.equipment[slot] = free + 1;
  ++p.lookRevision;
  return true;
}
/**
 * The gear a tree child is born with: today the wooden tools of work, the axe in hand. The one place where what a
 * unit is born holding is decided; a unit of another kind is armed here. Also given after a load to a tree child of
 * an older save that lacks it, so nothing is saved for it but the items themselves.
 */
export function giveBirthGear(town: TownState, p: Person): void {
  if (!isTreeBorn(p)) return;
  const make = birthMake(town),
    type = unitTypeOf(p),
    arms = sproutGearRules.arms[type];
  // Its kind's arms, unless it bears them already (a load): a warrior's by lot, at the make the choices have raised.
  if (arms.length && !arms.some(([id]) => bearsLine(p, id))) {
    const pick = armsLot(town, p)!,
      weapon = itemSpec(atMake(pick, make))!;
    bear(p, weapon.id, weapon.category === 'tool' ? 'tool1' : 'weapon');
  }
  if (sproutGearRules.shielded.includes(type) && hasPerk(town, 'units:shields') && !isShield(equippedItem(p, 'offhand'))) {
    const packed = p.inventory.findIndex((stack, i) => i < backpackSize && stack?.quantity === 1 && isShield(itemSpec(stack.item)));
    if (packed < 0) bear(p, atMake('shield', make), 'offhand');
    else {
      p.equipment.offhand = packed + 1;
      ++p.lookRevision;
    }
  }
  for (const id of sproutGearRules.tools) if (!bearsLine(p, id)) bear(p, atMake(id, make));
  // In hand the axe, or a worker born a miner the pick (`workerVarietyOf`).
  if (p.equipment.tool1 < 0 && p.equipment.weapon < 0) holdTool(p, type === 'worker' && workerVarietyAt(town, p) === 'miner' ? 1 : 0);
  raiseGear(p, make);
}
/** Puts the tool of `sproutGearRules.tools[index]`'s line, which it bears, in its hand. */
function holdTool(p: Person, index: number): void {
  const line = lineOf(itemSpec(sproutGearRules.tools[index])!),
    slot = p.inventory.findIndex((stack, i) => i < backpackSize && !!stack && lineOf(itemSpec(stack.item)!) === line);
  if (slot < 0 || p.equipment.tool1 === slot + 1) return;
  p.equipment.tool1 = slot + 1;
  ++p.lookRevision;
}
/** The share of the workers born miners; the rest are woodcutters (the user, 2026-12-04: "wood 60, stone 40"; 0.3 since
 * 2026-12-06, when a fighter came to cost wood alone). */
export const minerShare = 0.3;
/**
 * The variety a worker is born as: a miner while that keeps the miners within `minerShare` of the living workers, else a
 * woodcutter, so the split holds however few there are and the first born are woodcutters, since the first tent wants wood.
 */
export function workerVarietyAt(town: TownState, p: Person): WorkerVariety {
  let miners = 0,
    woodcutters = 0;
  for (const q of town.folk)
    if (q !== p && q.health > 0 && isTreeBorn(q))
      if (workerVarietyOf(q) === 'miner') ++miners;
      else if (workerVarietyOf(q) === 'woodcutter') ++woodcutters;
  return miners + 1 <= minerShare * (miners + woodcutters + 1) + 1e-9 ? 'miner' : 'woodcutter';
}
/** The arms of its kind a tree child is born to by lot (its first make), null for a kind born with none. */
export function armsLot(town: TownState, p: Person): string | null {
  const arms = sproutGearRules.arms[unitTypeOf(p)];
  if (!arms.length) return null;
  // A warrior's weapons each weighted by the favour of the gods joined (`hero-favour.ts`); none joined, the lot alone.
  const weighed = arms.map(([id, share]) => [id, share * (unitTypeOf(p) === 'warrior' ? favourOf(town, armsVariety(id)) : 1)] as const);
  let roll = hash01(town.world.seed(), p.id, arms.length, 0x7a11) * weighed.reduce((sum, [, w]) => sum + w, 0);
  for (const [id, share] of weighed) {
    if (roll < share) return id;
    roll -= share;
  }
  return arms[arms.length - 1][0];
}
/** Bears an item of `id`'s line, of any make. */
const bearsLine = (p: Person, id: string): boolean => {
  const line = lineOf(itemSpec(id)!);
  return p.inventory.some((stack, i) => i < backpackSize && !!stack && !!itemSpec(stack.item) && lineOf(itemSpec(stack.item)!) === line);
};
/** Makes: 0 wood, 1 stone, 2 iron. The item of `id`'s line that many makes up, or `id` itself when the line has none. */
export function atMake(id: string, make: number): string {
  const item = itemSpec(id);
  if (!item || make <= 0) return id;
  const tier = Math.min(3, item.tier + make),
    line = lineOf(item);
  return itemCatalog.find((other) => other.tier === tier && lineOf(other) === line && other.workshop !== null)?.id ?? id;
}
/** The first make of an item's line. */
function lineBase(item: ItemSpec): ItemSpec {
  const line = lineOf(item);
  let best = item;
  for (const other of itemCatalog) if (other.tier > 0 && other.tier < best.tier && lineOf(other) === line) best = other;
  return best;
}
/** Every piece of gear a tree child has is made at least `make`: the same item, a better make, in its own place. */
export function raiseGear(p: Person, make: number): boolean {
  let changed = false;
  for (let slot = 0; slot < backpackSize; ++slot) {
    const stack = p.inventory[slot],
      item = stack && itemSpec(stack.item);
    if (!stack || !item || item.category === 'resource' || item.tier <= 0) continue;
    const better = atMake(lineBase(item).id, make);
    if (better !== stack.item && (itemSpec(better)?.tier ?? 0) > item.tier) {
      stack.item = better;
      changed = true;
    }
  }
  if (changed) ++p.lookRevision;
  return changed;
}
/**
 * After a load: a tree child of an older save gets the gear it would have been born with. What an older save kept in
 * Odin's stock (past his pack's slots) stays there untouched: it weighs nothing and nothing reads it.
 */
export function restoreBirthGear(town: TownState): void {
  const trained = hasPerk(town, 'units:shields');
  for (const p of town.folk) {
    if (p.health <= 0 || !isTreeBorn(p)) continue;
    // Before training, keep shields from older saves in the pack for when the unit can equip them.
    if (!trained && sproutGearRules.shielded.includes(unitTypeOf(p)) && isShield(equippedItem(p, 'offhand'))) {
      p.equipment.offhand = -1;
      ++p.lookRevision;
    }
    giveBirthGear(town, p);
  }
  // An older save's workers all hold the axe: by id, the same split as births (`minerShare`).
  const workers = town.folk.filter((p) => p.health > 0 && workerVarietyOf(p) !== null).sort((a, b) => a.id - b.id);
  if (workers.length >= 2 && workers.every((p) => workerVarietyOf(p) === 'woodcutter'))
    workers.forEach((p, i) => Math.floor((i + 1) * minerShare + 1e-9) > Math.floor(i * minerShare + 1e-9) && holdTool(p, 1));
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
function holding(p: Person, slot: EquipmentSlot): ItemSpec | null {
  const stack = p.inventory[p.equipment[slot] - 1];
  return stack ? itemSpec(stack.item) : null;
}
/** The thing in its hand: the weapon, else the tool it holds, else any tool it has. */
export function heldInHand(p: Person): ItemSpec | null {
  const weapon = holding(p, 'weapon'),
    tool = holding(p, 'tool1');
  if (weapon?.category === 'weapon') return weapon;
  if (tool?.category === 'tool') return tool;
  const gear = heldGear(p);
  return gear.find((item) => item.category === 'weapon') ?? gear.find((item) => item.category === 'tool') ?? null;
}

/** Blades, clubs and spears first, then bows, then staffs; the better make first. */
const weaponOrder = (a: ItemSpec, b: ItemSpec): number => {
  const kind = (item: ItemSpec) => (item.visual === 'bow' ? 1 : item.visual === 'staff' ? 2 : 0);
  return kind(a) - kind(b) || b.attackBonus - a.attackBonus || b.reach - a.reach;
};
/**
 * Deals `gear`, counted by item id, among `kids` in their order, as the Combat Simulator and the studies arm a field:
 * a weapon each in that order, a shield beside a one-handed weapon, armour to the best armed first, and a better tool
 * to whoever has no weapon.
 */
export function dealGear(kids: readonly Person[], gear: Record<string, number>): void {
  const items = Object.entries(gear).flatMap(([id, n]) => Array.from({ length: Math.max(0, n) }, () => itemSpec(id)!).filter(Boolean)),
    of = (test: (item: ItemSpec) => boolean, by: (a: ItemSpec, b: ItemSpec) => number) => items.filter(test).sort(by),
    weapons = of((item) => item.category === 'weapon', weaponOrder);
  weapons.forEach((item, i) => kids[i] && bear(kids[i], item.id, 'weapon'));
  const armed = kids.slice(0, weapons.length),
    wields = (i: number) => (i < weapons.length ? weapons[i] : null);
  const shields = of(isShield, (a, b) => b.block - a.block);
  armed.forEach((p, i) => {
    if (wields(i)?.hands === 1 && shields.length) bear(p, shields.shift()!.id, 'offhand');
  });
  for (const slot of ['body', 'head', 'feet'] as EquipmentSlot[]) {
    const pieces = of((item) => item.category === 'armor' && !isShield(item) && item.slots[0] === slot, (a, b) => b.defense - a.defense);
    kids.forEach((p) => pieces.length && bear(p, pieces.shift()!.id, slot));
  }
  const tools = of((item) => item.category === 'tool', (a, b) => b.attackBonus - a.attackBonus);
  kids.slice(weapons.length).forEach((p) => tools.length && bear(p, tools.shift()!.id, 'tool1'));
}
