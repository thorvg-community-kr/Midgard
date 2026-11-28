// The old ink names of the film and the shore study, each an alias of a tone of the one palette.
import { palette, type MaterialName, type Rgb } from './midgard-palette';

const alias = {
  sky: ['void', 'lit'],
  dawn: ['skinFair', 'lit'],
  sun: ['sand', 'lit'],
  ridge: ['heather', 'lit'],
  bay: ['water', 'lit'],
  offshore: ['water', 'shade'],
  reflection: ['sand', 'lit'],
  sand: ['sand', 'lit'],
  meadow: ['land', 'lit'],
  leaf: ['pine', 'lit'],
  pine: ['pine', 'shade'],
  dusk: ['void', 'lit'],
  frost: ['rime', 'shade'],
  rime: ['rime', 'lit'],
  iceGlint: ['snow', 'lit'],
  steelShade: ['iron', 'shade'],
  lapis: ['woad', 'lit'],
  madder: ['madder', 'lit'],
  ochre: ['ochre', 'lit'],
  blood: ['sea', 'lit'],
  deepBlood: ['sea', 'shade'],
  tideline: ['surf', 'lit'],
  bone: ['bone', 'lit'],
  boneShade: ['bone', 'shade'],
  glacier: ['rimeCrest', 'lit'],
  basalt: ['ash', 'lit'],
  cinder: ['wild', 'shade'],
  ember: ['fire', 'lit'],
  breath: ['rime', 'lit'],
  firstDawn: ['sky', 'lit'],
  nightSky: ['void', 'shade'],
  shoreRidge: ['stone', 'lit'],
  frozenStone: ['slate', 'lit'],
  iceCrevice: ['slate', 'shade'],
  oldSnow: ['snow', 'lit'],
} as const satisfies Record<string, readonly [MaterialName, 'lit' | 'shade']>;

export const sagaPalette = Object.fromEntries(
  Object.entries(alias).map(([name, [material, tone]]) => [name, palette[material][tone]]),
) as Readonly<Record<keyof typeof alias, Rgb>>;
