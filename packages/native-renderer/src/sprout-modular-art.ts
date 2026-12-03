import art from './assets/sprout-modular.json';
import { mixTone, palette } from '../../content/src/midgard-palette';
import { experiment } from '../../engine/src/experiments';
import type { UnitType } from '../../engine/src/unit-types';
import { ShapeNode, type Command, type Matrix, type Rgb } from './paint';
import { distantContour, mapped, type Cubic, type Point } from './sprout-curves';
import { bow, equipment, pack, shield } from './sprout-equipment';
import { sproutInk, type SproutLook, type SproutMake } from './sprout-appearance';
import { compactSproutTorso, gameSproutHand, longGrip, sproutBones, sproutRelativeMatrix, sproutSockets, type ModularSproutMotion, type SproutHand } from './sprout-modular-motion';
import { modularHeads, pilotPortrait, sproutPortraits } from './sprout-modular-portrait';
import { bowPinsAt, kindHem, kindOutfit, lineScale, tierCut, tierShield, varietyLine, type BowPins, type ClothInk, type GearInk, type WearLayer } from './sprout-kind-wear';

export type SproutCargo = 'load' | 'logs' | null;
type Visibility = 'shield' | 'stowed' | 'arrow';
type Binding = number | 'bow-upper' | 'bow-lower' | 'arrow';
interface Cut {
  path: Cubic;
  contour: readonly number[];
  commands: Command[];
  drape?: { joint: number; weights: readonly number[] };
}
export interface SproutModule extends Cut {
  name: string;
  binding: Binding;
  ink: Rgb;
  rank: number;
  visibility?: Visibility;
  /** Interior marks omitted from the wide crowd silhouette. */
  detail?: true;
  /** A bow string's pins when the bow is not the rig's own (`sprout-kind-wear.ts`). */
  pins?: BowPins;
}

export function sproutCubicCommands(path: Cubic): Command[] {
  const commands: Command[] = [['M', path[0], path[1]]];
  for (let i = 2; i < path.length; i += 6)
    commands.push(['C', path[i], path[i + 1], path[i + 2], path[i + 3], path[i + 4], path[i + 5]]);
  commands.push(['Z']);
  return commands;
}
function cut(path: Cubic): Cut {
  return { path, contour: distantContour(path), commands: sproutCubicCommands(path) };
}

function drape(path: Cubic, joint: number, seamY: number, freeY: number): Cut {
  const weights = path.filter((_, i) => i % 2 === 1).map(y => {
    const t = Math.max(0, Math.min(1, (y - seamY) / (freeY - seamY)));
    return t * t * (3 - 2 * t);
  });
  return { ...cut(path), drape: { joint, weights } };
}

const { hem, 'hem-facing': hemFacing, 'near-leg': nearLegArt, 'far-leg': farLegArt, ...rigidPaths } = art.paths;
// Both waist edges come from the belt. The slit opens just below it into two short panels.
const splitHem: Cubic = [
  ...rigidPaths.belt.slice(0, 14),
  30, -59, 35, -33, 39, -16,
  35, -12, 22, -9, 11, -12,
  8, -25, 7, -49, 5, -60,
  4.5, -63, 2, -63, 1, -60,
  -2, -51, -3, -28, -7, -12,
  -17, -9, -34, -11, -41, -16,
  -37, -34, -32, -59, -29, -72,
  ...rigidPaths.belt.slice(-6),
];
// The cloth inside the split ends above the opening, so the dark leg is visible only near the toe.
const splitLining: Cubic = [
  13, -17,
  10, -30, 8, -51, 6.5, -62,
  5.5, -66, 1, -66, -.5, -62,
  -3, -50, -6, -30, -9, -17,
  -3, -15, 7, -15, 13, -17,
];
export const sproutCapeSeam = rigidPaths['shoulder-cape'].slice(0, 2 + 6 * art.capeSeamCubics);
const capeSeamY = Math.max(...sproutCapeSeam.filter((_, i) => i % 2 === 1));
const capeTail = [...sproutCapeSeam, ...art.capeFold, ...sproutCapeSeam.slice(0, 2)];
const capeJoint = sproutBones.bone('cape'), torsoJoint = sproutBones.bone('torso'), hemJoint = sproutBones.bone('hem');
const cuts = {
  ...Object.fromEntries(Object.entries(rigidPaths).map(([name, path]) => [name, cut(path)])) as
    Record<keyof typeof rigidPaths, Cut>,
  'near-leg': legCut('near-leg', false),
  'far-leg': legCut('far-leg', false),
  'cape-tail': drape(capeTail, capeJoint, capeSeamY, -73),
};

function compactSleeve(name: 'near-sleeve' | 'far-sleeve', wristY: number): Cut {
  const shoulderY = sproutBones.restY[sproutBones.bone(name)];
  const [, rootY] = compactSproutTorso(0, shoulderY);
  const length = (wristY - rootY) / (wristY - shoulderY);
  return cut(mapped(rigidPaths[name], (x, y) => [compactSproutTorso(x, y)[0], rootY + (y - shoulderY) * length]));
}

function legCut(name: 'near-leg' | 'far-leg', compact: boolean): Cut {
  const x = sproutBones.restX[sproutBones.bone(name)];
  return cut(mapped(name === 'near-leg' ? nearLegArt : farLegArt, (px, y) => {
    const width = compact ? .48 + .52 * Math.max(0, Math.min(1, (y + 49) / 22)) : 1;
    // The leading edge of the same leg contour rounds forward at the sole.
    const toe = Math.max(0, px - x) * .16 * Math.max(0, Math.min(1, (y + 14) / 8));
    return [x + (px - x) * width + toe, y];
  }));
}

const compactCuts = {
  ...cuts,
  'near-leg': legCut('near-leg', true),
  'far-leg': legCut('far-leg', true),
  'near-sleeve': compactSleeve('near-sleeve', sproutSockets.near[1]),
  'far-sleeve': compactSleeve('far-sleeve', sproutSockets.far[1]),
  neck: cut(mapped(rigidPaths.neck, compactSproutTorso)),
  bodice: cut(mapped(rigidPaths.bodice, compactSproutTorso)),
  belt: cut(mapped(rigidPaths.belt, compactSproutTorso)),
  mail: cut(mapped(rigidPaths.mail, compactSproutTorso)),
  'shoulder-cape': cut(mapped(rigidPaths['shoulder-cape'], compactSproutTorso)),
  'cape-tail': drape(mapped(capeTail, compactSproutTorso), capeJoint, compactSproutTorso(0, capeSeamY)[1], -73),
};
// These tails share the shoulder cape's leading edge, right down to its cubic control points.
const mergedCapeTails = [
  [
    ...sproutCapeSeam,
    -57, -86, -56, -82, -57, -77,
    -63, -67, -58, -58, -51, -55,
    -42, -62, -40, -70, -33, -76,
    -26, -85, -21, -94, -19, -100,
    -17, -107, -14, -112, ...sproutCapeSeam.slice(0, 2),
  ],
  [
    ...sproutCapeSeam,
    -58, -86, -59, -80, -60, -74,
    -68, -63, -71, -48, -69, -38,
    -54, -40, -42, -48, -37, -59,
    -27, -72, -22, -91, -19, -100,
    -17, -107, -14, -112, ...sproutCapeSeam.slice(0, 2),
  ],
];
const mergedCape = (compact: boolean) => mergedCapeTails.map(path => drape(
  compact ? mapped(path, compactSproutTorso) : path,
  capeJoint, compact ? compactSproutTorso(0, capeSeamY)[1] : capeSeamY, -73,
));
const tierCape = { male: mergedCape(false), female: mergedCape(true) };
export const sproutPortraitInk = art.portraitInk as unknown as Record<'hair' | 'face' | 'eye', Rgb>;

const wardrobes: Record<UnitType, { flare: number; cape: boolean }> = {
  worker: { flare: 1, cape: true },
  warrior: { flare: 1.04, cape: true },
  archer: { flare: 1, cape: false },
  mage: { flare: 1.09, cape: true },
};
// A skald wears the cloak an archer goes without.
export const sproutWearsCape = (look: SproutLook): boolean => look.variety === 'skald' || wardrobes[look.type ?? 'worker'].cape;

interface LowerGarment { hem: Cut; trim?: Cut; lining?: Cut }
const splitHems = new Map<number, LowerGarment>();
const skirts = new Map<number, LowerGarment>();
function hemMap(flare: number, compact: boolean, length = 0, slant = 0) {
  return (x: number, y: number): Point => {
    const belowWaist = Math.max(0, Math.min(1, (y + 65) / 35));
    const width = x * (1 + (flare - 1) * belowWaist);
    const fall = belowWaist * (length + slant * Math.max(-1, Math.min(1, x / 44)));
    if (!compact) return [width, y + fall];
    // The belt's cubics are exact above the hips. The circular skirt opens below them.
    const [waist, fitY] = compactSproutTorso(width, y);
    const opening = Math.max(0, Math.min(1, (y + 65) / 26));
    return [waist + (width - waist) * opening, fitY + fall];
  };
}

function garmentCuts(compact: boolean, map: (x: number, y: number) => Point, freeY: number): LowerGarment {
  return {
    hem: drape(mapped(compact ? hem : splitHem, map), hemJoint, -65, freeY),
    trim: compact ? cut(mapped(hemFacing, map)) : undefined,
    lining: compact ? undefined : drape(mapped(splitLining, map), hemJoint, -65, freeY),
  };
}

function lowerGarment(flare: number, compact: boolean): LowerGarment {
  const garments = compact ? skirts : splitHems;
  const cached = garments.get(flare);
  if (cached) return cached;
  const shape = garmentCuts(compact, hemMap(flare, compact), compact ? -34 : -30);
  garments.set(flare, shape);
  return shape;
}

interface KindClothes extends LowerGarment { bodice: Cut[]; lower: Cut[] }
const kindClothes = new Map<string, KindClothes>();
function clothesFor(type: UnitType, compact: boolean, variety: SproutLook['variety']): KindClothes {
  const body = compact ? 'female' : 'male', key = `${type}:${body}:${variety ?? ''}`;
  const cached = kindClothes.get(key);
  if (cached) return cached;
  const outfit = kindOutfit(type, body, variety), fit = kindHem[type];
  const map = hemMap(fit.width, compact, fit.length, fit.slant);
  // The skirt facing is fully on the hem joint. Its shared outer edge is beyond this point.
  const freeY = compact ? -36 : -30;
  const clothes = {
    ...garmentCuts(compact, map, freeY),
    bodice: outfit.bodice.map(layer => cut(compact ? mapped(layer.path, compactSproutTorso) : layer.path)),
    lower: outfit.lower.map(layer => drape(mapped(layer.path, map), hemJoint, -65, freeY)),
  };
  kindClothes.set(key, clothes);
  return clothes;
}

const headCuts = (parts: (typeof modularHeads)[number]['plain']) =>
  parts.map(({ name, ink, path }) => ({ name, ink, art: cut(path) }));
const portraitCuts = modularHeads.map(({ plain, covered }) => ({
  plain: headCuts(plain), covered: headCuts(covered),
}));

const weaponBehindTorso = (item: string | null, primary: SproutHand): boolean =>
  primary === 'left' && item !== null && item !== 'bow';

export function sproutCrowdInks(look: SproutLook, item: string | null, make: SproutMake, primary: SproutHand = gameSproutHand): Rgb[] {
  const leather = sproutInk('folkLeather.shade', look), linen = sproutInk('folkOat', look);
  // Keep the rig's dye in the reduced crowd palette.
  const dye = sproutInk('cloth', look), tool = varietyTool(look) ?? sproutInk('work', look, make);
  const board = look.shield ? sproutInk('shield', look) : undefined;
  const leftWeapon = weaponBehindTorso(item, primary);
  const body = leftWeapon ? [leather, tool, linen, dye] : [leather, linen, dye, item ? tool : board ?? tool];
  const shieldInk = leftWeapon ? board : undefined;
  if (look.person === pilotPortrait)
    return [...body, sproutPortraitInk.hair, sproutPortraitInk.face,
      shieldInk ?? (look.head ? sproutInk('cap', look, look.head.make) : sproutPortraitInk.eye)];
  const hair = look.head ? sproutInk('cap', look, look.head.make)
    : sproutInk(look.person === 8 ? 'cloth' : look.person === 9 ? 'folkOat' : 'hair', look);
  return [...body, sproutInk('skin', look), hair, shieldInk ?? sproutInk('ink', look)];
}

/** The crowd's gear fill of a variety (`kind-varieties.ts`): the tone of its staff's head or its lyre, so the varieties
 * read apart in a crowd without a fill more. */
function varietyTool(look: SproutLook): Rgb | null {
  switch (look.variety) {
    case 'fire': return palette.fire.lit;
    case 'lightning': return palette.gilt.lit;
    case 'ice': return palette.rime.lit;
    case 'healer': return palette.folkGreen.lit;
    case 'skald': return palette.bannerGold.lit;
    default: return null;
  }
}
/** Seams stay in torso space as the loose cloth follows its joint. */
export function sproutModulePath(part: SproutModule, motion: ModularSproutMotion): Cubic {
  const { path, drape } = part, { frame } = motion;
  if (!drape || (drape.joint === capeJoint && frame.turn[capeJoint] === frame.turn[torsoJoint])) return path;
  const [a, b, x, c, d, y] = sproutRelativeMatrix(frame, drape.joint, torsoJoint);
  const fitted = path.slice();
  for (let i = 0; i < drape.weights.length; i++) {
    const weight = drape.weights[i], at = i * 2;
    if (weight === 0) continue;
    const px = path[at], py = path[at + 1];
    fitted[at] += (a * px + b * py + x - px) * weight;
    fitted[at + 1] += (c * px + d * py + y - py) * weight;
  }
  return fitted;
}
type GearLayer = { name: string; ink: string; art: Cut };
const collect = (layers: GearLayer[], scale = 1) => (name: string, ink: string, path: Cubic) =>
  layers.push({ name, ink, art: cut(scale === 1 ? path : mapped(path, (x, y) => [x * scale, y * scale])) });

const weapons = new Map<string, GearLayer[]>();
const leftAxe: GearLayer[] = [];
const putLeftAxe = collect(leftAxe, .8);
const lengths = { axe: 43, pick: 57, hammer: 38, shovel: 47, club: 55, maul: 49, sword: 68, spear: 90, staff: 65 };
for (const [item, length] of Object.entries(lengths)) {
  const parts: GearLayer[] = [];
  const handAxe = item === 'axe';
  const put = collect(parts, handAxe ? .8 : 1);
  const support = handAxe ? 0 : item === 'shovel' ? -14 : -23;
  // Each swing puts the cutting edge on the leading side of its shaft.
  equipment((name, ink, path) => {
    if (handAxe) putLeftAxe(name, ink, path);
    put(name, ink, handAxe && name === 'tool-head' ? mapped(path, (x, y) => [x, -y]) : path);
  }, item, [0, 0], 0, length, support);
  weapons.set(item, parts);
}
const bowParts: GearLayer[] = [];
bow((name, ink, path) => {
  if (name === 'bow-stave') collect(bowParts)(name, ink, path);
}, [0, 0], [-32, 0], [0, -48], false);
weapons.set('bow', bowParts);

const shieldParts: GearLayer[] = [];
shield(collect(shieldParts, .69), [0, 0], 0);
const shieldGrip = ([hx, hy]: Point) => shieldParts.map(layer => ({
  ...layer,
  art: cut(mapped(layer.art.path, (x, y) => [x + hx, y + hy - 3])),
}));
const shieldHand = { left: shieldGrip(sproutSockets.near), right: shieldGrip(sproutSockets.far) };
const shieldBack = shieldParts.map(layer => ({
  ...layer,
  art: cut(mapped(layer.art.path, (x, y) => [x - 41 - y * .14, y - 91])),
}));
const cargo = new Map<string, GearLayer[]>();
for (const load of ['load', 'logs', 'quiver']) {
  const parts: GearLayer[] = [];
  pack(collect(parts, .83), [-4, -113], load === 'logs', load === 'quiver');
  cargo.set(load, parts);
}

// A bowstring segment and an arrow use a one-unit vertical rest axis. The pose
// stretches that axis between two sockets, so no part needs its path rewritten.
function strip(vertices: readonly Point[]): Cut {
  const out = [...vertices[0]];
  for (let i = 0; i < vertices.length; i++) {
    const [x, y] = vertices[i], [a, b] = vertices[(i + 1) % vertices.length];
    out.push(x, y, a, b, a, b);
  }
  return cut(out);
}
const string = strip([[-.78, 0], [.78, 0], [.78, 1], [-.78, 1]]);
const tierString = strip([[-1, 0], [1, 0], [1, 1], [-1, 1]]);
const arrow = strip([[-1.2, 0], [1.2, 0], [1.2, .8], [3.4, .8], [0, 1], [-3.4, .8], [-1.2, .8]]);

/** The tones of the kind outfits' inks on this person (`sprout-kind-wear.ts`). */
function clothInk(ink: ClothInk, look: SproutLook): string | Rgb {
  switch (ink) {
    case 'dye': return 'cloth';
    case 'dyeShade': return 'cloth.shade';
    case 'dyeLight': return mixTone(palette.folkOat.lit, sproutInk('cloth', look), 0.42);
    case 'linen': return 'folkOat';
    case 'linenShade': return mixTone(palette.folkOat.lit, palette.folkOat.shade, 0.45);
    case 'pin': return 'bronze';
    case 'leather': return 'folkLeather.shade';
    case 'shearling': return 'sand';
    case 'ember': return 'fire';
    case 'soot': return 'ash';
    case 'rime': return 'rime';
    case 'rimeShade': return 'rime.shade';
    case 'lime': return 'limewash';
    case 'limeShade': return 'limewash.shade';
    case 'leaf': return 'folkGreen';
    case 'gold': return 'bannerGold';
    case 'storm': return 'bannerBlue.shade';
  }
}
/** The tones of a tier's gear: the shape is the tier's, the head's material the make's (`work`). */
function gearInk(ink: GearInk, look: SproutLook, make: SproutMake, wooden: boolean): string | Rgb {
  switch (ink) {
    case 'wood': return wooden ? 'folkWood' : 'work';
    case 'woodShade': return 'folkWood.shade';
    case 'stone':
    case 'iron': return 'work';
    case 'ironShade': return 'work.shade';
    case 'edge': return mixTone(sproutInk('work', look, make), palette.limewash.lit, 0.4);
    case 'leather': return 'folkLeather.shade';
    case 'cord': return 'folkOat';
    case 'bronze': return 'bronze';
    case 'seed': return 'crystal';
    case 'seedShade': return 'crystal.shade';
    case 'dye': return 'shield';
    case 'stain': return 'shield.shade';
    case 'birch': return 'folkWood';
    case 'ember': return 'fire';
    case 'emberShade': return 'fire.shade';
    case 'soot': return 'ash.shade';
    case 'rime': return 'rime';
    case 'rimeShade': return 'rimeCrest';
    case 'leaf': return 'folkGreen';
    case 'leafShade': return 'folkGreen.shade';
    case 'lime': return 'limewash';
    case 'gilt': return 'gilt';
    case 'storm': return 'bannerBlue.shade';
  }
}
const scaledCuts = new Map<string, Cut[]>();
function kindCut(key: string, layers: readonly WearLayer<unknown>[], map: (x: number, y: number) => [number, number]): Cut[] {
  let cuts = scaledCuts.get(key);
  if (!cuts) scaledCuts.set(key, (cuts = layers.map(layer => cut(mapped(layer.path, map)))));
  return cuts;
}

const farSleeveInk = mixTone(palette.folkOat.shade, palette.folkSlate.shade, 0.5);

/** Module order is painter order. Clothes cover hip and shoulder pivots even when a limb turns. */
export function sproutModules(
  look: SproutLook,
  item: string | null,
  make: SproutMake,
  load: SproutCargo,
  cape = sproutWearsCape(look),
  primary: SproutHand = gameSproutHand,
): SproutModule[] {
  const parts: SproutModule[] = [];
  const compact = sproutPortraits[look.person].presentation === 'female';
  const body = compact ? compactCuts : cuts;
  const add = (name: string, art: Cut, bone: string, ink: string | Rgb, rank: number, visibility?: Visibility, tier = make, detail?: true) => {
    const binding = bone === 'bow-upper' || bone === 'bow-lower' || bone === 'arrow' ? bone : sproutBones.bone(bone);
    parts.push({ ...art, name, binding, ink: typeof ink === 'string' ? sproutInk(ink, look, tier) : ink, rank, visibility, detail });
  };
  const part = (name: keyof typeof cuts, bone: string, ink: string | Rgb, rank: number, tier?: SproutMake) =>
    add(name, body[name], bone, ink, rank, undefined, tier);
  const gear = (layers: GearLayer[] | undefined, bone: string, rank: number, visibility?: Visibility, tier?: SproutMake) => {
    for (const layer of layers ?? []) add(layer.name, layer.art, bone, layer.ink, rank, visibility, tier);
  };
  const pilot = look.person === pilotPortrait;
  const portrait = pilot ? [] : portraitCuts[look.person][look.head ? 'covered' : 'plain'];
  const skinRank = pilot ? 5 : 4;
  const type = look.type ?? 'worker', bodyCut = compact ? 'female' : 'male', wardrobe = wardrobes[type];
  // Merged gear and kind clothes (`sprout-kind-wear.ts`), an experiment behind `kindUpgrades`.
  const kinded = experiment('kindUpgrades'), tier = Math.max(1, Math.min(3, look.tier ?? 1));
  const outfit = kinded ? kindOutfit(type, bodyCut, look.variety) : null;
  const clothes = kinded ? clothesFor(type, compact, look.variety) : null;
  // A variety's own staff or lyre is cut by tier with or without the experiment (`kind-varieties.ts`).
  const line = varietyLine(item, look.variety), own = line !== item, lyre = line === 'lyre';
  const tierGear = (kinded || own) && line ? tierCut(line, kinded ? tier : 1) : null;
  const shieldCut = kinded && look.shield ? tierShield(tier) : null;
  const garment = clothes ?? lowerGarment(wardrobe.flare + (compact ? .05 : 0), compact);
  const leftWeapon = weaponBehindTorso(item, primary);
  const skirtRank = leftWeapon ? 2 : 1, clothRank = leftWeapon ? 3 : 2;
  const supportingHand = item === 'bow' || longGrip(item, !!look.shield);
  const shieldArm = primary === 'left' ? 'near-hand' : 'far-hand';
  const hand = (name: 'near-hand' | 'far-hand', ink: string, rank: number) =>
    add(name, cuts[name], name, ink, rank, look.shield && name === shieldArm ? 'stowed' : undefined);
  const heldGear = (rank: number) => {
    if (item === 'bow' && !lyre) {
      const pins = tierGear ? bowPinsAt(tier) : undefined;
      add('upper string', pins ? tierString : string, 'bow-upper', 'folkSlate.shade', rank, undefined, make, pins && true);
      add('lower string', pins ? tierString : string, 'bow-lower', 'folkSlate.shade', rank, undefined, make, pins && true);
      if (pins) parts.at(-1)!.pins = parts.at(-2)!.pins = pins;
      add('arrow', arrow, 'arrow', 'folkWood', rank, 'arrow');
    }
    if (tierGear && item) {
      const scale = lineScale[item] ?? 1, wooden = item === 'bow' || item === 'staff';
      kindCut(`${line}${kinded ? tier : 1}`, tierGear, (x, y) => [x - Math.max(0, x - 6) * (1 - scale), y]).forEach((art, i) =>
        add(tierGear[i].name, art, 'tool', gearInk(tierGear[i].ink, look, make, wooden), rank, undefined, make, tierGear[i].detail));
    } else if (item) gear(item === 'axe' && leftWeapon ? leftAxe : weapons.get(item), 'tool', rank);
  };
  const shieldLayers = (held: boolean, rank: number, visibility: Visibility) => {
    const [hx, hy] = sproutSockets[primary === 'left' ? 'near' : 'far'], k = 0.85;
    kindCut(`shield${tier}${held ? primary : 'back'}`, shieldCut!, held
      ? (x, y) => [x * k + hx - 1, y * k + hy + 5]
      : (x, y) => [x * k - 33 - y * k * 0.15, y * k - 87]).forEach((art, i) =>
      add(shieldCut![i].name, art, held ? shieldArm : 'torso', gearInk(shieldCut![i].ink, look, look.shield!, true), rank, visibility, look.shield!, shieldCut![i].detail));
  };
  const wear = (layers: WearLayer<ClothInk>[], cuts: Cut[], rank = clothRank) => {
    layers.forEach((layer, i) => add(
      layer.name, cuts[i], 'torso', clothInk(layer.ink, look), rank, undefined, make, layer.detail,
    ));
  };
  gear(cargo.get(load ?? (item === 'bow' && !lyre ? 'quiver' : item === 'load' ? 'load' : '')), 'torso', 0);
  if (shieldCut) shieldLayers(false, 0, 'stowed');
  else if (look.shield) gear(shieldBack, 'torso', 0, 'stowed', look.shield);
  for (const head of portrait) if (head.name === 'nape') add(head.name, head.art, 'head', head.ink, 0);
  part('far-leg', 'far-leg', 'folkLeather.shade', 0);
  part('near-leg', 'near-leg', 'folkBoot', 0);
  if (kinded && cape && tier > 1) add('cape-tail', tierCape[bodyCut][tier - 2], 'torso', 'cloth.shade', 0);
  if (!supportingHand && !leftWeapon) hand('far-hand', 'skin.shade', 1);
  part('far-sleeve', 'far-sleeve', farSleeveInk, leftWeapon ? 0 : 1);
  if (leftWeapon) {
    hand('far-hand', 'skin.shade', 0);
    heldGear(1);
  }
  if (garment.lining) add('hem-lining', garment.lining, 'torso', 'folkOat.shade', skirtRank);
  add('hem', garment.hem, 'torso', 'folkOat', skirtRank);
  if (outfit && clothes) wear(outfit.lower, clothes.lower);
  if (garment.trim) add('hem-facing', garment.trim, 'hem', 'cloth.shade', clothRank);
  part('neck', 'torso', 'skin.shade', skinRank);
  if (outfit && clothes) {
    part('bodice', 'torso', 'folkOat', skirtRank);
    wear(outfit.bodice, clothes.bodice);
  } else part('bodice', 'torso', 'cloth', clothRank);
  if (look.mail) part('mail', 'torso', 'mail', 3);
  part('belt', 'torso', 'folkBoot', clothRank);
  if (outfit?.cuffs) add('near-sleeve', body['near-sleeve'], 'near-sleeve', clothInk(outfit.cuffs, look), clothRank);
  else part('near-sleeve', 'near-sleeve', 'folkOat', skirtRank);
  if (cape) {
    if (!kinded || tier === 1) part('cape-tail', 'torso', 'cloth.shade', clothRank);
    part('shoulder-cape', 'torso', outfit ? 'cloth' : 'cloth.shade', clothRank);
  }
  if (!leftWeapon && item === 'bow') heldGear(3);
  if (pilot) {
    // The traced face fits over the solid hair underlay.
    part('hair', 'head', sproutPortraitInk.hair, 4);
    part('face', 'head', sproutPortraitInk.face, 5);
    part('eye', 'head', sproutPortraitInk.eye, 6);
  } else {
    for (const head of portrait) {
      if (head.name === 'nape') continue;
      const rank = head.name === 'eye' ? 6 : head.ink === 'skin' ? skinRank : 5;
      add(head.name, head.art, 'head', head.ink, rank);
    }
  }
  if (look.head) part(look.head.part, 'head', 'cap', pilot ? 6 : 5, look.head.make);
  if (shieldCut) shieldLayers(true, leftWeapon ? 6 : 3, 'shield');
  else if (look.shield) gear(shieldHand[primary], shieldArm, leftWeapon ? 6 : 3, 'shield', look.shield);
  if (!leftWeapon && item !== 'bow') heldGear(3);
  if (supportingHand && !leftWeapon) hand('far-hand', 'skin.shade', skinRank);
  hand('near-hand', 'skin', skinRank);
  return parts;
}

export function showSproutModule(part: SproutModule, motion: ModularSproutMotion): boolean {
  switch (part.visibility) {
    case 'arrow': return motion.bowDrawn;
    case 'shield': return !motion.shieldBack;
    case 'stowed': return motion.shieldBack;
    default: return true;
  }
}

function axis(ax: number, ay: number, bx: number, by: number): Matrix {
  const dx = bx - ax, dy = by - ay, length = Math.hypot(dx, dy) || 1;
  return [dy / length, dx, ax, -dx / length, dy, ay, 0, 0, 1];
}

export function sproutModuleMatrix(binding: Binding, motion: ModularSproutMotion, pins?: BowPins): Matrix {
  const { frame } = motion;
  if (typeof binding === 'number') return frame.matrix(binding);
  const bow = sproutSockets.tool;
  const grip = motion.bowDrawn ? frame.joint(sproutBones.bone('near-hand')) : frame.carry(bow, -27, 0);
  if (binding === 'arrow') {
    const tip = frame.carry(bow, 35, 0);
    return axis(grip.x, grip.y, tip.x, tip.y);
  }
  if (pins) {
    const tip = frame.carry(bow, pins.tip, binding === 'bow-upper' ? -pins.span : pins.span),
      nock = motion.bowDrawn ? grip : frame.carry(bow, pins.tip, 0);
    return axis(tip.x, tip.y, nock.x, nock.y);
  }
  const tip = frame.carry(bow, -27, binding === 'bow-upper' ? -48 : 48);
  return axis(tip.x, tip.y, grip.x, grip.y);
}

export function sproutModuleNode(part: SproutModule): ShapeNode {
  const shape = new ShapeNode().fill(...part.ink);
  shape.commands = part.commands;
  return shape;
}
