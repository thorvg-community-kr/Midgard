// One picker for a person's look, shared by the resident creator and the Character Studio: kit parts by slot
// and dyes by material name. Every tile is the kit figure itself wearing that choice.
import { palette, type MaterialName } from '../../content/src/midgard-palette';
import {
  beardParts,
  clothDyes,
  figureRoles,
  garmentCuts,
  garmentDyes,
  hairDyes,
  hairParts,
  kitChoice,
  ownHeadgear,
  skinDyes,
  withKitChoice,
  type KitChoice,
} from '../../engine/src/figure-look';
import type { Likeness } from '../../engine/src/likeness';
import { Calling } from '../../engine/src/person';
import { ButtonStyle, Context, Rect, button } from '../../native-ui/src';

/** `head` frames the head for a slot tile, `whole` fits the figure, `world` draws it at the usual zoom on grass. */
export type FigureView = 'head' | 'whole' | 'world';
export interface LookPickerHost {
  /** Draws the kit figure wearing `look` into `bounds`. */
  figure(id: string, bounds: Rect, look: Likeness, view: FigureView): void;
}
export interface PickedLook {
  calling: Calling;
  look: Likeness;
  set(look: Likeness): void;
}
export const partNames: Readonly<Record<string, string>> = {
  swept: 'Swept', crop: 'Crop', bob: 'Bob', fall: 'Parted', loose: 'Loose', braid: 'Braid', twinBraids: 'Two braids',
  ponytail: 'Ponytail', bun: 'Bun', topknot: 'Topknot', curly: 'Curly',
  chinBeard: 'Chin beard', beardShort: 'Short beard', roundBeard: 'Round beard', forkedBeard: 'Forked beard',
  beardLong: 'Long beard', braidedBeard: 'Braided beard',
  kerchief: 'Kerchief', circlet: 'Circlet', softCap: 'Cap', tunic: 'Tunic', longRobe: 'Long robe',
};
export const dyeNames: Readonly<Partial<Record<MaterialName, string>>> = {
  skinFair: 'Fair', skin: 'Tan', skinDeep: 'Deep',
  hairFair: 'Flax', hairRed: 'Red', hairBrown: 'Brown', hairDark: 'Dark', hairGrey: 'Grey',
  ochre: 'Ochre', madder: 'Madder', woad: 'Woad', moss: 'Moss', heather: 'Heather', linen: 'Linen',
};
interface Option {
  key: string;
  name: string;
  change: Partial<KitChoice>;
  chosen: boolean;
  dye?: MaterialName;
  view?: FigureView;
}
interface Row {
  id: string;
  label: string;
  options: Option[];
}

/** The slots this person may choose: a role keeps its own headgear and garment. */
export function lookRows(calling: Calling, look: Likeness): Row[] {
  const now = kitChoice(look),
    role = figureRoles[calling] ?? figureRoles[Calling.Settler],
    part = <K extends 'hair' | 'beard' | 'headgear'>(slot: K, parts: readonly string[]): Option[] => [
      { key: 'none', name: 'None', change: { [slot]: null }, chosen: now[slot] === null },
      ...parts.map((name) => ({ key: name, name: partNames[name], change: { [slot]: name }, chosen: now[slot] === name })),
    ],
    dye = <K extends 'skin' | 'hairDye' | 'cloth' | 'trim'>(slot: K, dyes: readonly MaterialName[]): Option[] =>
      dyes.map((name) => ({ key: name, name: dyeNames[name] ?? name, change: { [slot]: name }, chosen: now[slot] === name, dye: name })),
    rows: Row[] = [
      { id: 'hair', label: 'Hair', options: part('hair', hairParts) },
      { id: 'beard', label: 'Beard', options: part('beard', beardParts) },
    ];
  if (!role.headgear) rows.push({ id: 'headgear', label: 'Headgear', options: part('headgear', ownHeadgear) });
  if (calling === Calling.Settler)
    rows.push({
      id: 'garment',
      label: 'Garment',
      options: garmentCuts.map((name) => ({
        key: name, name: partNames[name], change: { garment: name }, chosen: now.garment === name, view: 'whole' as const,
      })),
    });
  rows.push({ id: 'skin', label: 'Skin', options: dye('skin', skinDyes) });
  rows.push({ id: 'hair-dye', label: 'Hair colour', options: dye('hairDye', hairDyes) });
  if (calling === Calling.Settler) rows.push({ id: 'cloth', label: 'Cloth', options: dye('cloth', garmentDyes) });
  if (!role.headgear && (now.headgear === 'kerchief' || now.headgear === 'softCap'))
    rows.push({ id: 'trim', label: 'Trim', options: dye('trim', clothDyes) });
  return rows;
}

/** Lays the rows out in `area` and draws them; tiles shrink until every row fits. */
export function renderLookPicker(c: Context, prefix: string, picked: PickedLook, host: LookPickerHost, area: Rect): void {
  const t = c.theme(),
    rows = lookRows(picked.calling, picked.look),
    stacked = area.w < 420,
    labelW = stacked ? 0 : Math.min(104, area.w * 0.24),
    titleH = stacked ? 17 : 0,
    gap = 3,
    across = area.w - labelW;
  let tile = 46,
    between = 8;
  const linesOf = (count: number, size: number) => Math.ceil(count / Math.max(1, Math.floor((across + gap) / (size + gap)))),
    heightOf = (size: number, space: number) =>
      rows.reduce((sum, row) => sum + titleH + linesOf(row.options.length, size) * (size + gap) - gap + space, -space);
  while (tile > 20 && heightOf(tile, between) > area.h) {
    tile -= 2;
    between = tile > 32 ? 8 : 5;
  }
  let y = area.y;
  for (const row of rows) {
    const chosen = row.options.find((option) => option.chosen),
      perLine = Math.max(1, Math.floor((across + gap) / (tile + gap))),
      lines = linesOf(row.options.length, tile);
    if (stacked) {
      c.text(new Rect(area.x, y, area.w * 0.4, titleH), row.label, t.text, 12, true);
      c.text(new Rect(area.x + area.w * 0.4, y, area.w * 0.6, titleH), chosen?.name ?? '', t.muted, 11);
      y += titleH;
    } else {
      c.text(new Rect(area.x, y, labelW - 6, Math.min(tile, 20)), row.label, t.text, 13, true);
      if (tile >= 34) c.text(new Rect(area.x, y + 18, labelW - 6, 16), chosen?.name ?? '', t.muted, 11);
    }
    row.options.forEach((option, i) => {
      const r = new Rect(area.x + labelW + (i % perLine) * (tile + gap), y + Math.floor(i / perLine) * (tile + gap), tile, tile),
        id = `${prefix}-${row.id}-${option.key}`,
        pick = () => picked.set(withKitChoice(picked.look, option.change));
      if (option.dye) {
        const [red, green, blue] = palette[option.dye].lit,
          fill = { r: red, g: green, b: blue, a: 255 };
        button(c, id, r, '', pick, ButtonStyle.Default, true, undefined, option.chosen, { fill, activeFill: fill, focusRing: true });
        if (option.chosen) c.rect(new Rect(r.x + 5, r.y + r.h - 7, r.w - 10, 3), t.text);
        return;
      }
      button(c, id, r, '', pick, ButtonStyle.Quiet, true, undefined, option.chosen);
      host.figure(id + '-art', r.inset(2), withKitChoice(picked.look, option.change), option.view ?? 'head');
    });
    y += lines * (tile + gap) - gap + between;
  }
}
