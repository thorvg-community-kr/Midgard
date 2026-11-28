// What a person is assembled from: kit parts by slot and dyes by material name. A role is a table row;
// a person's own choices (hair, beard, garment dye) are read from the likeness the saves already hold.
import type { MaterialName } from '../../content/src/midgard-palette';
import { palette } from '../../content/src/midgard-palette';
import type { Rgb } from './building-catalog';
import { likenessOf } from './character-cast';
import { equippedItem, isShield } from './equipment';
import { HairCut, JawCut, type Likeness } from './likeness';
import { isOdin } from './odin-identity';
import { Calling, type Person } from './person';
import { BodyType, Whiskers } from './person-appearance';

export const hairParts = [
  'swept', 'crop', 'bob', 'fall', 'loose', 'braid', 'twinBraids', 'ponytail', 'bun', 'topknot', 'curly',
] as const;
export type HairPart = (typeof hairParts)[number];
export const beardParts = ['chinBeard', 'beardShort', 'roundBeard', 'forkedBeard', 'beardLong', 'braidedBeard'] as const;
export type BeardPart = (typeof beardParts)[number] | 'beardGreat';
/** Headgear a person may choose when their role leaves the head bare. */
export const ownHeadgear = ['kerchief', 'circlet', 'softCap'] as const;
export type OwnHeadgear = (typeof ownHeadgear)[number];
export const garmentCuts = ['tunic', 'longRobe'] as const;
export type GarmentCut = (typeof garmentCuts)[number];
export type HeadgearPart = 'hood' | 'helmet' | 'hat' | 'seerCap' | 'cap' | OwnHeadgear;
export type TorsoPart = 'tunic' | 'cloak' | 'longRobe';
export type BackPart = 'longCloak' | 'cape' | 'pack' | 'quiver';
export type PropPart =
  | 'axe' | 'pick' | 'hammer' | 'spear' | 'sword' | 'staff' | 'lyre' | 'bow' | 'gungnir' | 'walkingStaff'
  | 'crescentStaff' | 'bowl' | 'mace' | 'hoe' | 'shovel' | 'sickle' | 'knife' | 'saw' | 'chisel' | 'wateringCan';

export const skinDyes = ['skinFair', 'skin', 'skinDeep'] as const satisfies readonly MaterialName[];
export const hairDyes = ['hairFair', 'hairRed', 'hairBrown', 'hairDark', 'hairGrey'] as const satisfies readonly MaterialName[];
export const clothDyes = ['ochre', 'madder', 'woad', 'moss', 'heather', 'linen'] as const satisfies readonly MaterialName[];
/** A garment may take any cloth dye but woad: indigo is Odin's, and the residents stay warm against the cold of their enemies. */
export const garmentDyes = ['ochre', 'madder', 'moss', 'heather', 'linen'] as const satisfies readonly MaterialName[];

export interface FigureDyes {
  skin: MaterialName;
  hair: MaterialName;
  /** The garment. */
  main: MaterialName;
  back: MaterialName;
  headgear: MaterialName;
  boots: MaterialName;
  /** The settlement's colour, carried on shields. */
  trim: MaterialName;
}
export interface FigureLook {
  hair: HairPart | null;
  beard: BeardPart | null;
  headgear: HeadgearPart | null;
  torso: TorsoPart;
  back: BackPart[];
  /** What the role carries when the hands are free; work and fights put their own tool there. */
  prop: PropPart | null;
  shield: boolean;
  dyes: FigureDyes;
  /** Size against a plain resident. */
  stature: number;
}
interface RoleRow {
  headgear: HeadgearPart | null;
  torso: TorsoPart;
  back: BackPart[];
  prop: PropPart | null;
  main: MaterialName;
  back_dye?: MaterialName;
  headgear_dye?: MaterialName;
}
/** Each role is told twice over: once by headgear or garment, once by what is carried. */
export const figureRoles: Readonly<Record<Calling, RoleRow>> = {
  [Calling.Settler]: { headgear: null, torso: 'tunic', back: [], prop: 'axe', main: 'ochre' },
  [Calling.Traveller]: { headgear: 'hood', torso: 'cloak', back: ['pack'], prop: 'walkingStaff', main: 'leather' },
  [Calling.Warrior]: { headgear: 'helmet', torso: 'tunic', back: [], prop: 'sword', main: 'madder', headgear_dye: 'iron' },
  [Calling.Ranger]: { headgear: 'hood', torso: 'cloak', back: ['quiver'], prop: 'bow', main: 'moss' },
  [Calling.Mage]: { headgear: 'seerCap', torso: 'longRobe', back: [], prop: 'crescentStaff', main: 'woad' },
  [Calling.Cleric]: { headgear: null, torso: 'longRobe', back: [], prop: 'bowl', main: 'linen' },
  [Calling.Bard]: { headgear: null, torso: 'tunic', back: ['cape'], prop: 'lyre', main: 'heather', back_dye: 'madder' },
};
/** The settlement's own colour until settlements choose one. */
export const settlementDye: MaterialName = 'woad';

/**
 * The kit's hair for every saved cut. A part's own cut (the first that names it) is what choosing that part saves,
 * so a look made from the kit comes back from a save or a code as the same parts.
 */
const cutParts: Readonly<Record<HairCut, HairPart | null>> = {
  [HairCut.SidePart]: 'swept', [HairCut.LongWaves]: 'loose', [HairCut.SideFringe]: 'swept', [HairCut.WindSwept]: 'swept',
  [HairCut.CurlyCrown]: 'curly', [HairCut.FlippedBob]: 'bob', [HairCut.LongCentrePart]: 'fall', [HairCut.SpikyCrop]: 'crop',
  [HairCut.SoftBob]: 'bob', [HairCut.TwinLoops]: 'bun', [HairCut.Shag]: 'fall', [HairCut.Braids]: 'twinBraids',
  [HairCut.LongLocks]: 'loose', [HairCut.ShortCentrePart]: 'crop', [HairCut.WildTuft]: 'curly',
  [HairCut.ShortTwinTails]: 'ponytail', [HairCut.HighBun]: 'bun', [HairCut.LightCrop]: 'crop', [HairCut.TwinBuns]: 'bun',
  [HairCut.Bald]: null, [HairCut.Topknot]: 'topknot', [HairCut.WarBraid]: 'braid', [HairCut.CrownBraid]: 'bun',
  [HairCut.SideBraid]: 'braid', [HairCut.Mane]: 'loose',
};
const partCuts: Readonly<Record<HairPart, HairCut>> = {
  swept: HairCut.SidePart, crop: HairCut.LightCrop, bob: HairCut.SoftBob, fall: HairCut.LongCentrePart,
  loose: HairCut.LongLocks, braid: HairCut.SideBraid, twinBraids: HairCut.Braids, ponytail: HairCut.ShortTwinTails,
  bun: HairCut.HighBun, topknot: HairCut.Topknot, curly: HairCut.CurlyCrown,
};
export const hairPartOf = (cut: HairCut): HairPart | null => (cut in cutParts ? cutParts[cut] : 'swept');
/**
 * Saved whiskers give a beard's length; the saved jaw, which the kit's one head has no use for, gives its cut.
 * Stubble and a moustache alone are too small for a figure and become the small chin beard.
 */
const beardCodes: Readonly<Record<Exclude<BeardPart, 'beardGreat'>, readonly [Whiskers, JawCut | null]>> = {
  chinBeard: [Whiskers.Moustache, null], beardShort: [Whiskers.Beard, JawCut.Soft], roundBeard: [Whiskers.Beard, JawCut.Round],
  forkedBeard: [Whiskers.Beard, JawCut.Square], beardLong: [Whiskers.LongBeard, JawCut.Soft],
  braidedBeard: [Whiskers.LongBeard, JawCut.Square],
};
export function beardPartOf(whiskers: Whiskers, jaw: JawCut = JawCut.Soft): BeardPart | null {
  if (whiskers === Whiskers.None) return null;
  if (whiskers === Whiskers.Stubble || whiskers === Whiskers.Moustache) return 'chinBeard';
  if (whiskers === Whiskers.LongBeard) return jaw === JawCut.Square ? 'braidedBeard' : 'beardLong';
  return jaw === JawCut.Round ? 'roundBeard' : jaw === JawCut.Square ? 'forkedBeard' : 'beardShort';
}

/** The dye of `dyes` whose lit tone lies nearest a saved colour. */
export function nearestDye<Name extends MaterialName>(color: Rgb, dyes: readonly Name[]): Name {
  let best = dyes[0],
    least = Infinity;
  for (const name of dyes) {
    const [r, g, b] = palette[name].lit,
      // Red and green weigh more than blue to the eye.
      distance = 3 * (r - color.r) ** 2 + 4 * (g - color.g) ** 2 + 2 * (b - color.b) ** 2;
    if (distance < least) {
      least = distance;
      best = name;
    }
  }
  return best;
}
/** What a person chooses for themselves: parts by slot and dyes by material name. */
export interface KitChoice {
  hair: HairPart | null;
  beard: BeardPart | null;
  headgear: OwnHeadgear | null;
  garment: GarmentCut;
  skin: (typeof skinDyes)[number];
  hairDye: (typeof hairDyes)[number];
  cloth: (typeof garmentDyes)[number];
  /** The dye of a kerchief or a cap. */
  trim: (typeof clothDyes)[number];
}
const rgbOf = (name: MaterialName): Rgb => {
  const [r, g, b] = palette[name].lit;
  return { r, g, b };
};
/** The choice a saved likeness stands for: nothing is stored for the kit beyond what saves already hold. */
export function kitChoice(look: Likeness): KitChoice {
  return {
    hair: hairPartOf(look.cut),
    beard: beardPartOf(look.whiskers, look.jaw),
    headgear: look.kerchief ? (look.band ? 'softCap' : 'kerchief') : look.band ? 'circlet' : null,
    garment: look.body === BodyType.Female ? 'longRobe' : 'tunic',
    skin: nearestDye(look.skin, skinDyes),
    hairDye: nearestDye(look.hair, hairDyes),
    cloth: look.wool ? nearestDye(look.wool, garmentDyes) : 'ochre',
    trim: look.kerchief ? nearestDye(look.kerchief, clothDyes) : 'madder',
  };
}
/** A likeness that stands for `change` laid over its present choice, in the fields saves and codes already carry. */
export function withKitChoice(look: Likeness, change: Partial<KitChoice>): Likeness {
  const choice = { ...kitChoice(look), ...change },
    beard = choice.beard && choice.beard !== 'beardGreat' ? beardCodes[choice.beard] : null,
    covered = choice.headgear === 'kerchief' || choice.headgear === 'softCap';
  return {
    ...look,
    cut: choice.hair ? partCuts[choice.hair] : HairCut.Bald,
    whiskers: beard ? beard[0] : Whiskers.None,
    jaw: beard?.[1] ?? look.jaw,
    band: choice.headgear === 'circlet' || choice.headgear === 'softCap',
    kerchief: covered ? rgbOf(choice.trim) : null,
    body: choice.garment === 'longRobe' ? BodyType.Female : BodyType.Male,
    skin: rgbOf(choice.skin),
    hair: rgbOf(choice.hairDye),
    wool: rgbOf(choice.cloth),
  };
}

/** `likeness` stands in for the person's own while a look is being chosen. */
export function figureLook(person: Person, likeness: Likeness = likenessOf(person)): FigureLook {
  const own = kitChoice(likeness);
  if (isOdin(person))
    return {
      hair: null, beard: 'beardGreat', headgear: 'hat', torso: 'longRobe', back: ['longCloak'], prop: 'gungnir',
      shield: false, stature: 1.3,
      dyes: { skin: 'skinFair', hair: 'hairGrey', main: 'woad', back: 'woad', headgear: 'woad', boots: 'void', trim: settlementDye },
    };
  const row = figureRoles[person.calling] ?? figureRoles[Calling.Settler],
    settler = person.calling === Calling.Settler,
    worn = equippedItem(person, 'head')?.id,
    // Worn armour first, then the role's own headgear, then what a bare-headed role chose for itself.
    headgear: HeadgearPart | null = worn === 'helmet' ? 'helmet' : worn === 'cap' ? 'cap' : (row.headgear ?? own.headgear),
    chosen = !worn && !row.headgear && !!own.headgear,
    main = settler ? own.cloth : row.main,
    scale = person.customLook ? Math.min(1.12, Math.max(0.9, person.customLook.bodyHeight)) : 1;
  return {
    hair: own.hair,
    beard: own.beard,
    headgear,
    // A settler may wear the long cut; every other role keeps its garment.
    torso: settler ? own.garment : row.torso,
    back: row.back,
    prop: row.prop,
    shield: isShield(equippedItem(person, 'offhand')) || person.calling === Calling.Warrior,
    stature: scale,
    dyes: {
      skin: own.skin,
      hair: own.hairDye,
      main,
      back: row.back_dye ?? main,
      headgear:
        worn === 'helmet' ? 'iron' : worn === 'cap' ? 'leather' : chosen ? (own.headgear === 'circlet' ? 'bronze' : own.trim) : (row.headgear_dye ?? main),
      boots: 'leather',
      trim: settlementDye,
    },
  };
}
