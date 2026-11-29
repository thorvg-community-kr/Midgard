// The flat tones particles are filled with. Every particle of one tone in one band of ground is one path, so a tone
// is an index into this table: a palette material's lit or shade tone (`fire`, `fire.shade`), a tone of the combat
// look (`fx.ochre`, kept from the effects that came before the particles), or a colour handed over by the caller
// (a stone's own deposit, a tree's own leaves). `@160` after a name gives the tone that alpha.
import { isMaterial, lit, shade } from '../../../content/src/midgard-palette';
import { tone as combatTone } from '../combat-paint';
import type { Rgb } from '../paint';

export interface Tone {
  readonly rgb: Rgb;
  readonly alpha: number;
}
const tones: Tone[] = [];
const byKey = new Map<number, number>();
/** Most tones the table holds; a colour handed over past it takes the nearest one already there. */
export const toneLimit = 1024;

function nearest(rgb: Rgb, alpha: number): number {
  let best = 0,
    gap = Infinity;
  tones.forEach((t, i) => {
    const d = (t.rgb[0] - rgb[0]) ** 2 + (t.rgb[1] - rgb[1]) ** 2 + (t.rgb[2] - rgb[2]) ** 2 + (t.alpha - alpha) ** 2;
    if (d < gap) {
      gap = d;
      best = i;
    }
  });
  return best;
}
/** The index of a colour, added to the table the first time it is asked for. */
export function toneOf(rgb: Rgb, alpha = 255): number {
  const r = Math.round(rgb[0]) & 255,
    g = Math.round(rgb[1]) & 255,
    b = Math.round(rgb[2]) & 255,
    a = Math.round(alpha) & 255,
    key = ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
  const found = byKey.get(key);
  if (found !== undefined) return found;
  if (tones.length >= toneLimit) return nearest([r, g, b], a);
  tones.push({ rgb: [r, g, b], alpha: a });
  byKey.set(key, tones.length - 1);
  return tones.length - 1;
}
/** The colour a tone's name stands for. */
export function rgbOf(name: string): Rgb {
  const [material, which] = name.split('.');
  if (material === 'fx') {
    const found = (combatTone as Record<string, Rgb>)[which];
    if (!found) throw new Error(`no combat tone ${name}`);
    return found;
  }
  if (!isMaterial(material)) throw new Error(`no material ${name}`);
  return which === 'shade' ? shade(material) : lit(material);
}
/** The index of a named tone, `name@alpha` for a see-through one. */
export function namedTone(name: string): number {
  const [base, alpha] = name.split('@');
  return toneOf(rgbOf(base), alpha === undefined ? 255 : Number(alpha));
}
export const toneAt = (index: number): Tone => tones[index];
export const toneCount = (): number => tones.length;
