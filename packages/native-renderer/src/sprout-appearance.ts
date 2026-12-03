import type { Variety } from '../../engine/src/kind-varieties';
import { duskInk, mixTone, palette, type MaterialName } from '../../content/src/midgard-palette';
import type { UnitType } from '../../engine/src/unit-types';
import { kindColours } from '../../engine/src/kind-colours';
import { experiment } from '../../engine/src/experiments';
import type { Rgb } from './paint';
import data from './assets/sprout-metadata.json';

export type SproutDetail = 'fine' | 'middle' | 'coarse' | 'crowd';
export type SproutMake = 'wood' | 'stone' | 'iron';
const kit = data as typeof data & {
  looks: Record<string, string | readonly string[]>;
};
/** A tree child stands this tall in world units: a third of Odin, sixteen pixels at the usual zoom. */
export const sproutHeight = 11.4;
/** The heights on screen, in pixels, from which the full figure and the middle cut are drawn. */
export const sproutCuts = { fine: 36, middle: 22 };
/** The cut for a figure `pixels` tall; `crowded` when many are about. */
export const sproutCut = (pixels: number, crowded: boolean): SproutDetail => pixels >= sproutCuts.fine ? 'fine' : crowded ? 'crowd' : pixels >= sproutCuts.middle ? 'middle' : 'coarse';
export const crowdSize = 40;
export const sproutViewCut = (zoom: number, count: number): SproutDetail => sproutCut(zoom * sproutHeight, zoom < 1 || count > crowdSize);
/** Share of a cut's height a zoom must pass it by before the cut changes, so a zoom resting on it never flickers. */
export const sproutCutBand = 0.06;
/** The view's cut, kept as `held` while the figures' height stays within the band round the line between them. */
export function sproutViewCutHeld(zoom: number, count: number, held: SproutDetail | null): SproutDetail {
  const pixels = zoom * sproutHeight,
    crowded = zoom < 1 || count > crowdSize,
    finer = sproutCut(pixels * (1 + sproutCutBand), crowded),
    coarser = sproutCut(pixels * (1 - sproutCutBand), crowded);
  return held && (held === finer || held === coarser) ? held : sproutCut(pixels, crowded);
}
/** How a held thing is used at work and in a fight. */
export type SproutUse = 'axe' | 'pick' | 'hammer' | 'cut' | 'maul' | 'thrust' | 'shoot' | 'club' | 'cast' | 'dig';
const uses: Record<string, SproutUse> = {
  axe: 'axe',
  pick: 'pick',
  hammer: 'hammer',
  club: 'club',
  sword: 'cut',
  spear: 'thrust',
  bow: 'shoot',
  maul: 'maul',
  staff: 'cast',
  shovel: 'dig',
};
const makeTiers: readonly SproutMake[] = ['wood', 'stone', 'iron'];
/** The make an item's working face is painted in: wood or bone, stone, iron and better. */
export const sproutMake = (tier: number): SproutMake => makeTiers[Math.min(2, Math.max(0, tier - 1))];
/** The part that shows an item look of the engine (`axe`, `sword`, `logs`) in a make, or null when the kit has none. */
export function sproutItem(visual: string | null | undefined, make: SproutMake = 'wood'): string | null {
  if (visual === 'staff' || visual === 'shovel') return visual;
  const part = visual ? kit.looks[visual] : null;
  return !part ? null : typeof part === 'string' ? part : part[makeTiers.indexOf(make)];
}
export const sproutUse = (item: string | null): SproutUse | null => (item && uses[item]) || null;
/** The seeded portrait, the unit type (which dyes the cloth, `kindColours`), and its worn gear. */
export interface SproutLook {
  person: number;
  type?: UnitType;
  head?: {
    part: 'cap' | 'helmet';
    make: SproutMake;
  } | null;
  mail?: SproutMake | null;
  shield?: SproutMake | null;
  /** A merged unit's tier (`sprout-merge.ts`): it is drawn larger by it (`tierLook`), in its own colours. */
  tier?: number;
  /** The variety a mage or an archer was born as (`kind-varieties.ts`): its own staff or lyre and accents. */
  variety?: Variety | null;
}
export const sproutChoices = { people: kit.cast.length };
export const sproutLookKey = (l: SproutLook): string => `${l.person}/${l.type ?? 'worker'}${l.variety ? ':' + l.variety : ''}|${l.head ? l.head.part + l.head.make : ''}|${l.mail ?? ''}|${l.shield ?? ''}${experiment('kindUpgrades') ? `|k${l.tier ?? 1}` : ''}`;
const tone = (name: string): Rgb => {
  const [material, shade] = name.split('.'), found = palette[material as MaterialName];
  if (!found)
    throw new Error(`The tree children name an unknown material '${name}'`);
  return shade === 'shade' ? found.shade : found.lit;
};
const archerCloth = palette[kindColours.archer].shade;
const archerClothShade = mixTone(archerCloth, duskInk, 0.32);
/** The palette tone a piece's ink stands for on this person, in the make `make`. */
export function sproutInk(ink: string, look: SproutLook, make: SproutMake = 'iron'): Rgb {
  const [role, shade] = ink.split('.'), tail = shade ? '.shade' : '';
  const person = kit.cast[look.person], dye = kindColours[look.type ?? 'worker'];
  const fabric = (key: string): Rgb => tone((key === 'cloth' ? dye : key.split('.')[0]) + (shade ? '.shade' : ''));
  switch (role) {
    case 'skin':
      return fabric(person.skin);
    case 'hair':
      return fabric(person.hair);
    case 'sleeve':
      return fabric(person.sleeve);
    case 'cuff':
      return fabric(person.cuff);
    case 'cloth':
      if (look.type === 'archer') return shade ? archerClothShade : archerCloth;
      return fabric('cloth');
    case 'shield':
      return mixTone(shade ? palette.folkLeather.shade : palette.folkOat.shade,
        tone(dye + '.shade'), .72);
    case 'work':
      return tone(kit.inks.makes[make] + tail);
    case 'mail':
      return tone(kit.inks.makes[look.mail ?? make] + tail);
    case 'cap':
      return tone((make === 'wood' ? 'folkLeather' : kit.inks.makes[make]) + tail);
    default:
      return tone(ink);
  }
}
