import { mixTone, palette, type MaterialName } from '../../../../packages/content/src/midgard-palette';
import { Product } from '../../../../packages/engine/src/building-catalog';
import { kindColours } from '../../../../packages/engine/src/kind-colours';
import type { UnitType } from '../../../../packages/engine/src/unit-types';
import { rgba, well, type Context, type Rect } from '../../../../packages/native-ui/src';
import { hudGlyph, type HudGlyph } from './hud-glyphs';
import { drawResourceIcon } from './resource-icon-hud';

const kinds: Readonly<Record<UnitType, HudGlyph>> = {
  worker: 'work', warrior: 'warrior', archer: 'bow', mage: 'staff', breaker: 'club',
};
const upgrades: Readonly<Record<string, readonly [HudGlyph, MaterialName]>> = {
  health: ['heart', 'fire'],
  blow: ['attack', 'linen'],
  pace: ['move', 'pine'],
  work: ['work', 'thatch'],
  shields: ['hold', 'bronze'],
  sweeps: ['sweep', 'gilt'],
  thrust: ['spear', 'iron'],
  burst: ['burst', 'heather'],
  arrows: ['volley', 'pine'],
  chain: ['lightning', 'gilt'],
  healing: ['heal', 'crystal'],
  stone: ['gear', 'stone'],
  iron: ['gear', 'iron'],
  'master-warrior': ['hold', 'gilt'],
  'master-archer': ['twin-arrows', 'land'],
  'master-mage': ['burst', 'rimeCrest'],
  'master-breaker': ['club', 'gilt'],
};

/** The training well uses the HUD's solid glyphs and the materials of the game world. */
export function trainingIcon(c: Context, id: string, box: Rect): void {
  const key = id.slice('units:'.length),
    drill = key.startsWith('skill-'),
    kind = (drill ? key.slice('skill-'.length) : key) as UnitType,
    [glyph, material] = upgrades[key] ?? [kinds[kind] ?? 'unit', kindColours[kind] ?? 'linen'],
    ore = key === 'stone' ? Product.Stone : key === 'iron' ? Product.IronIngot : null,
    base = palette[material],
    lit = mixTone(base.lit, palette.limewash.lit, 0.22),
    scale = Math.min(box.w, box.h) / 40,
    x = box.x + box.w / 2 - (ore === null ? 0 : 3 * scale),
    y = box.y + box.h / 2 - (ore === null ? 0 : 3 * scale);
  well(c, box);
  hudGlyph(c, glyph, x + scale, y + 1.5 * scale, rgba(...base.shade), scale);
  hudGlyph(c, glyph, x, y, rgba(lit[0], lit[1], lit[2]), scale);
  if (ore !== null) drawResourceIcon(c, ore, x + 12 * scale, y + 13 * scale, 16 * scale);
  if (drill || key.startsWith('master-')) hudGlyph(c, 'quest', x + 11 * scale, y - 12 * scale, c.theme().accent, 0.37 * scale);
}
