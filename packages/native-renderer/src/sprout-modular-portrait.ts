import { mapped, type DrawingPart } from './sprout-curves';
import { portrait } from './sprout-portrait';

export const pilotPortrait = 0;

/** Keep this order stable. The world seed and person id choose an index. */
export const sproutPortraits = [
  { name: 'Swept hair', presentation: 'male' },
  { name: 'Curly crop', presentation: 'male' },
  { name: 'Braided bun', presentation: 'female' },
  { name: 'Side part', presentation: 'male' },
  { name: 'Tied hair', presentation: 'female' },
  { name: 'Grey full beard', presentation: 'male' },
  { name: 'Low knot', presentation: 'female' },
  { name: 'Flaxen hair and short beard', presentation: 'male' },
  { name: 'Raised hood', presentation: 'female' },
  { name: 'Headscarf', presentation: 'female' },
  { name: 'Elder with moustache', presentation: 'male' },
  { name: 'Long plait', presentation: 'female' },
] as const;

const smallDetails = new Set(['hair-tie', 'back-lock', 'fringe-turn', 'curl', 'hood-facing']);
const lightHair = new Set([2, 5, 7, 11]);

function headParts(index: number, equipped: boolean): readonly DrawingPart[] {
  const parts: DrawingPart[] = [];
  const feminine = sproutPortraits[index].presentation === 'female';
  // Register the existing head paths to the traced pilot's neck and eye line.
  const width = feminine ? .92 : .98;
  portrait(parts, (x, y) => [5 + width * x, -124 + .96 * y], index, equipped ? 'cap' : null);
  if (lightHair.has(index)) for (const part of parts) {
    if (part.name === 'hair' || part.name === 'beard') part.ink = 'hair';
  }
  const beard = index === 7 ? parts.find(part => part.name === 'beard') : undefined;
  if (beard) beard.path = mapped(beard.path, (x, y) => [x, -126 + (y + 126) * .75]);
  return parts.filter(part => !smallDetails.has(part.name) &&
    !(equipped && (part.name === 'headgear' || part.name === 'headgear-band')));
}

export const modularHeads = sproutPortraits.map((_, i) => ({
  plain: headParts(i, false),
  covered: headParts(i, true),
}));
