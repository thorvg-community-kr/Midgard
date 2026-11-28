// The one palette of saga, world, buildings, people, enemies and HUD: named materials, each a lit tone and a shade tone.
import materials from '../assets/midgard-palette.json';

export type Rgb = readonly [number, number, number];
export interface Material {
  readonly lit: Rgb;
  readonly shade: Rgb;
}
export type MaterialName = keyof typeof materials;

const rgb = ([r, g, b]: number[]): Rgb => [r, g, b];

export const palette = Object.fromEntries(
  Object.entries(materials).map(([name, tones]) => [name, { lit: rgb(tones.lit), shade: rgb(tones.shade) }]),
) as Readonly<Record<MaterialName, Material>>;

export const materialNames = Object.keys(materials) as MaterialName[];
export const lit = (name: MaterialName): Rgb => palette[name].lit;
export const shade = (name: MaterialName): Rgb => palette[name].shade;
export const isMaterial = (name: unknown): name is MaterialName =>
  typeof name === 'string' && Object.hasOwn(materials, name);

/** The ink every shade falls toward: dusk indigo, never black. */
export const duskInk: Rgb = palette.void.lit;
export const mixTone = (a: Rgb, b: Rgb, t: number): [number, number, number] => [
  Math.trunc(a[0] + (b[0] - a[0]) * t) & 255,
  Math.trunc(a[1] + (b[1] - a[1]) * t) & 255,
  Math.trunc(a[2] + (b[2] - a[2]) * t) & 255,
];
const shadeByLit = new Map<number, Rgb>();
for (const name of materialNames) {
  const tone = palette[name].lit,
    key = (tone[0] << 16) | (tone[1] << 8) | tone[2];
  if (!shadeByLit.has(key)) shadeByLit.set(key, palette[name].shade);
}
/**
 * The one shade rule. A material's lit tone gives the material's own shade; any other colour falls toward
 * dusk by `depth`. A `depth` given for a deliberate, lighter or deeper fold always mixes.
 */
export function shadeOf(color: Rgb, depth?: number): [number, number, number] {
  if (depth === undefined) {
    const own = shadeByLit.get((color[0] << 16) | (color[1] << 8) | color[2]);
    if (own) return [own[0], own[1], own[2]];
  }
  return mixTone(color, duskInk, depth ?? 0.34);
}
const distance = (a: Rgb, b: Rgb): number => {
  // Redmean: cheap and close enough to the eye to snap an old literal to its material.
  const mean = (a[0] + b[0]) / 2,
    dr = a[0] - b[0],
    dg = a[1] - b[1],
    db = a[2] - b[2];
  return Math.sqrt((2 + mean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - mean) / 256) * db * db);
};
/** The material among `names` whose tones lie nearest a literal pair (a lit tone alone when `shadeTone` is absent). */
export function nearestMaterial(names: readonly MaterialName[], litTone: Rgb, shadeTone?: Rgb): MaterialName {
  let best = names[0],
    least = Infinity;
  for (const name of names) {
    const d = distance(palette[name].lit, litTone) + (shadeTone ? distance(palette[name].shade, shadeTone) * 0.5 : 0);
    if (d < least) {
      least = d;
      best = name;
    }
  }
  return best;
}
