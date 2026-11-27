// The film, the village renderer and the editable shore study share these sRGB inks.
import colors from '../assets/saga-palette.json';

type Rgb = readonly [number, number, number];
const rgb = ([r, g, b]: number[]): Rgb => [r, g, b];

export const sagaPalette = Object.fromEntries(
  Object.entries(colors).map(([name, value]) => [name, rgb(value)]),
) as Readonly<Record<keyof typeof colors, Rgb>>;
