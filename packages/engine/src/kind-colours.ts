// The colour of each kind of tree child: the dye of its clothes, and of anything else that marks a kind (its formation's
// marks on the ground). The user, 2026-12-01: "just make the clothes' colour differ by branch, to tell them apart."
// One palette material a kind: workers the plain undyed brown, the fighters strong dyes apart from each other, from the
// enemies' void, rime, ice and ember, from Odin's woad and from the meadow and the snow they stand on.
import { palette, type Material, type MaterialName } from '../../content/src/midgard-palette';
import type { UnitType } from './unit-types';

export const kindColours: Readonly<Record<UnitType, MaterialName>> = {
  worker: 'soil',
  warrior: 'madder',
  archer: 'pine',
  mage: 'heather',
  breaker: 'ochre',
};
/** A kind's colour: its material's lit and shade tones. */
export const kindColour = (type: UnitType): Material => palette[kindColours[type]];
