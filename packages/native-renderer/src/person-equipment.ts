import { sagaPalette as saga } from '../../content/src/saga-palette';
import { Calling } from '../../engine/src/person';
import { Structure } from '../../engine/src/building-catalog';
import type { ItemMaterial, ItemSpec } from '../../engine/src/equipment';
import { point } from '../../engine/src/geometry';
import { palette } from '../../content/src/midgard-palette';
import { holdProp, raiseShield, type PersonParts } from './person-figure';

export const heldTools = [
  'axe',
  'pickaxe',
  'hammer',
  'sword',
  'bow',
  'staff',
  'mace',
  'hoe',
  'wateringCan',
  'saw',
  'shovel',
  'sickle',
  'knife',
  'spear',
] as const;
export type HeldTool = (typeof heldTools)[number];
/** What a tool's head or blade is made of; the haft is always wood. */
export type ToolMaterial = ItemMaterial;
const materials: readonly ToolMaterial[] = ['wood', 'bone', 'stone', 'iron', 'embersteel', 'frostwood'];
const isMaterial = (value: unknown): value is ToolMaterial => materials.some((m) => m === value);
const woodenHead = { base: 5.8, top: 8.6, half: 3.4 },
  narrowHead = { base: 5.8, top: 8, half: 2.7 };
/** Dimensions along and across the haft, shared by the drawing and its point of contact. */
export const hammerHead = (material: ToolMaterial) => (material === 'wood' ? woodenHead : narrowHead);
/** The blade's point from the wrist of a resting hand (see the sword in studies/figure-kit). */
export const swordPoint = point(7.98, -10.64);

/** An item's material: its own `material` once the catalogue states one, otherwise read from its id. */
export function materialOf(item: ItemSpec | null): ToolMaterial {
  if (!item) return 'iron';
  if ('material' in item && isMaterial(item.material)) return item.material;
  if (item.id.startsWith('wooden-') || item.workshop === Structure.Camp) return 'wood';
  if (item.id.startsWith('stone-')) return 'stone';
  return item.visual === 'bow' || item.visual === 'staff' ? 'wood' : 'iron';
}

export function callingEquipment(calling: Calling): HeldTool | null {
  switch (calling) {
    case Calling.Warrior:
      return 'sword';
    case Calling.Ranger:
      return 'bow';
    case Calling.Mage:
    case Calling.Traveller:
      return 'staff';
    case Calling.Cleric:
      return 'mace';
    default:
      return null;
  }
}

/**
 * Puts a tool in the hand, built from the kit when it is shown. With no tool and `atRest`, the role's own
 * prop is carried and its shield hangs on the far arm: a person is told by what they carry.
 */
export function showEquipment(
  parts: PersonParts,
  tool: HeldTool | null,
  material: ToolMaterial = 'iron',
  shieldReady = false,
  atRest = false,
): void {
  if (tool === 'sword') {
    const glint = material === 'embersteel' ? saga.dawn : material === 'bone' ? saga.bone : material === 'wood' ? saga.sand : saga.rime;
    if (!glint.every((channel, i) => channel === parts.swordTrail.color?.[i])) parts.swordTrail.fill(...glint);
  } else parts.clearSwordTrail();
  const shield = !!parts.look?.shield && (shieldReady || (atRest && !tool));
  raiseShield(parts, shield);
  parts.arms[0].free = !shield;
  holdProp(parts, tool ?? (atRest ? (parts.look?.prop ?? null) : null), material);
  if (parts.bowString) poseBow(parts, 0);
}

export function poseBow(parts: PersonParts, draw: number): void {
  const wrist = parts.arms[1].wrist;
  parts.bowString
    ?.reset()
    .moveTo(wrist.x - 0.7, wrist.y - 6.5)
    .lineTo(wrist.x - 0.7 - draw * 3, wrist.y)
    .lineTo(wrist.x - 0.7, wrist.y + 6.5)
    .strokeWidth(0.5)
    .strokeFill(...palette.linen.lit);
  parts.arrow?.translate(-draw * 3, 0);
}
