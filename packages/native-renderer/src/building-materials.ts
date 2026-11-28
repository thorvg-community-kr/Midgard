// Which materials of the one palette a building may be made of, what each kind of building is roofed with,
// and how an old asset of literal colours is read as materials.
import { nearestMaterial, type MaterialName, type Rgb } from '../../content/src/midgard-palette';

/** Walls of a room. */
export const roomMaterials: readonly MaterialName[] = ['wood', 'plaster', 'stone'];
/** Everything a block may be made of: rooms, and the crates, hearths, troughs and stones beside them. */
export const wallMaterials: readonly MaterialName[] = [
  'wood', 'plaster', 'stone', 'beam', 'canvas', 'thatch', 'shingle', 'roofSlate', 'turf', 'soil', 'sand', 'bone', 'fire', 'water', 'ash',
];
/** Roofing carries meaning, so the set is small. */
export const roofMaterials: readonly MaterialName[] = ['turf', 'thatch', 'shingle', 'roofSlate', 'canvas'];
export const accentMaterials: readonly MaterialName[] = ['bannerRed', 'bannerGold', 'bannerBlue', 'bannerGreen', 'crystal'];
const banners = accentMaterials.filter((name) => name !== 'crystal');
export const groundMaterials: readonly MaterialName[] = ['soil', 'sand', 'land', 'turf', 'thatch', 'stone', 'wood', 'water'];

const roofs: Readonly<Record<string, MaterialName>> = {
  // Homes are turfed.
  cottage: 'turf', townhouse: 'turf', manor: 'turf',
  // Tents and awnings are canvas.
  camp: 'canvas', tent: 'canvas', 'market-stalls': 'canvas',
  // Stores and yards are shingled.
  storehouse: 'shingle', 'wood-store': 'shingle', granary: 'shingle', 'stone-store': 'shingle', 'market-hall': 'shingle', bazaar: 'shingle',
  // Halls of faith and craft are slated; the fort's halls and the stave tower are shingled like the stores.
  shrine: 'roofSlate', chapel: 'roofSlate', 'mage-tower': 'shingle', portal: 'roofSlate', runestone: 'roofSlate',
  weaponsmith: 'roofSlate', armorer: 'roofSlate', apothecary: 'roofSlate', foundry: 'roofSlate', guild: 'roofSlate', 'guild-hall': 'roofSlate',
  palisade: 'shingle', keep: 'shingle', castle: 'shingle',
};
/** The roofing a building of this asset id wears; work buildings, and anything unknown, are thatched. */
export const roofOf = (id: string): MaterialName => roofs[id] ?? 'thatch';

export interface LiteralBlock {
  flat: boolean;
  room: boolean;
  crenels: boolean;
  wallLit: Rgb;
  roofLit: Rgb;
  accent: Rgb;
  crystal: boolean;
}
/** What an old literal colour was painted to be, told by its hue, strength and lightness. */
function kin([r, g, b]: Rgb): MaterialName {
  const strength = Math.max(r, g, b) - Math.min(r, g, b),
    light = (r + g + b) / 3;
  if (strength < 28) return light < 100 ? 'ash' : 'stone';
  if (b > r && b >= g - 8) return g > r + 12 ? 'water' : r > g ? 'canvas' : 'stone';
  if (g > r && g > b) return 'turf';
  // Warm from here on: flame, cloth and brick, straw, pale daub, then timber by darkness.
  if (r > 190 && r - b > 110) return g < 180 ? 'fire' : 'thatch';
  if (r - g > 70) return 'fire';
  if (light > 195) return 'plaster';
  if (light > 168 && b > 125) return 'canvas';
  if (light > 148) return 'thatch';
  return light < 82 ? 'beam' : 'wood';
}
/** An asset written before materials (a stored browser copy, an export) names the material each face was painted as. */
export function blockMaterials(id: string, b: LiteralBlock): { wall: MaterialName; roof: MaterialName; accent: MaterialName } {
  const painted = kin(b.wallLit),
    tent = roofOf(id) === 'canvas' && !b.flat,
    // A room is timber, daub or stone, whatever tint it once had.
    wall: MaterialName = b.crenels
      ? 'stone'
      : tent
        ? 'canvas'
        : !b.room
          ? painted
          : painted === 'plaster' || painted === 'stone'
            ? painted
            : painted === 'ash' || painted === 'water'
              ? 'stone'
              : 'wood';
  return {
    wall,
    // A flat top is the lid of the thing itself; a pitched roof says what the building is for.
    roof: b.flat ? (b.crenels ? 'stone' : kin(b.roofLit)) : roofOf(id),
    accent: b.crystal ? 'crystal' : nearestMaterial(banners, b.accent),
  };
}
export function groundMaterial(color: Rgb): MaterialName {
  const painted = kin(color);
  return painted === 'turf' ? 'land' : painted === 'stone' || painted === 'ash' ? 'stone' : color[0] > 195 ? 'thatch' : 'soil';
}

const labels: Partial<Record<MaterialName, string>> = {
  wood: 'Timber', plaster: 'Plaster', stone: 'Stone', beam: 'Dark beam', canvas: 'Canvas', thatch: 'Thatch', shingle: 'Wooden shingle',
  roofSlate: 'Slate', turf: 'Turf', soil: 'Soil', sand: 'Sand', bone: 'Bone', fire: 'Fire', water: 'Water', ash: 'Ash', land: 'Grass',
  bannerRed: 'Red banner', bannerGold: 'Gold banner', bannerBlue: 'Blue banner', bannerGreen: 'Green banner', crystal: 'Crystal',
};
/** What the Building Studio calls a material. */
export const materialLabel = (name: MaterialName): string => labels[name] ?? name;
