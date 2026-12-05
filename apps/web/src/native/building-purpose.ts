// What a building's window says, in plain words: its state now and what it does in the present game, the defence of
// the shore by Odin and his tree children. Nothing of the residents' game is told (see "One kind of game"): no
// wages, goods a day, lodging or worship.
import { Structure, isStore, structureSpec } from '../../../../packages/engine/src/building-catalog';
import { servesResidentsOnly, unsourcedMaterial } from '../../../../packages/engine/src/settlement-progression';
import { Product } from '../../../../packages/engine/src/building-catalog';
import { isPlayerBuilding } from '../../../../packages/engine/src/faction';
import { ownHomes } from '../../../../packages/engine/src/own-home';
import { roomOfHome, sproutRoom } from '../../../../packages/engine/src/sprouts';
import { sproutRules } from '../../../../packages/engine/src/sprout-rules';
import { distance, point } from '../../../../packages/engine/src/geometry';
import type { Building } from '../../../../packages/engine/src/town-models';
import type { Town } from '../../../../packages/engine/src/town';
import { siteLacks } from './site-needs-tag';

export type Tone = 'text' | 'muted' | 'good' | 'danger' | 'accent';
export interface Line {
  text: string;
  tone: Tone;
  bold?: boolean;
}
/** A share shown as a bar under a line of the state: how far it is built, or how whole it stands. */
export interface Gauge {
  share: number;
  tone: Tone;
}
export interface BuildingState {
  lines: Line[];
  gauge: Gauge | null;
}
const percent = (share: number): number => Math.trunc(Math.fround(share * 100));
/** Being built and with what it still waits for, damaged and being mended, or nothing while it stands whole. */
export function buildingState(town: Town, b: Building): BuildingState {
  if (!b.built()) {
    const lacks = siteLacks(b),
      lines: Line[] = [{ text: `Being built · ${percent(b.progress)}%`, tone: 'accent', bold: true }];
    if (lacks.length) lines.push({ text: `Still needs ${lacks.map(([count, word]) => `${count} ${word}`).join(', ')}`, tone: 'text' });
    else lines.push({ text: 'Everything it needs is here', tone: 'muted' });
    const missing = isPlayerBuilding(b) ? unsourcedMaterial(town, b) : null;
    if (missing !== null) lines.push({ text: missing === Product.Stone ? 'No rock in sight' : 'No trees in sight', tone: 'danger' });
    return { lines, gauge: { share: b.progress, tone: 'accent' } };
  }
  if (b.health < 1) {
    const lines: Line[] = [{ text: `Damaged · ${percent(b.health)}%`, tone: 'danger', bold: true }];
    if (b.repairPending || b.repairCredit > 0) lines.push({ text: 'Being mended', tone: 'accent' });
    return { lines, gauge: { share: b.health, tone: 'danger' } };
  }
  return { lines: [], gauge: null };
}
/** Living trees within the reach a lumberyard's workers fell in. */
function treesNear(town: Town, b: Building): number {
  const map = town.map();
  let standing = 0;
  for (let y = Math.trunc(b.center.y) - 5; y <= Math.trunc(b.center.y) + 5; y++)
    for (let x = Math.trunc(b.center.x) - 5; x <= Math.trunc(b.center.x) + 5; x++)
      if (map.inside(x, y) && distance(point(x + 0.5, y + 0.5), b.center) < 4.6) standing += map.at(x, y).trees;
  return standing;
}
/** What the building does in the present game, in plain words. */
export function buildingPurpose(town: Town, b: Building): Line[] {
  const kind = b.kind,
    room = roomOfHome(kind);
  if (servesResidentsOnly(kind)) return [{ text: 'Not for the tree children', tone: 'muted' }, { text: 'It stands from earlier days.', tone: 'muted' }];
  if (room) {
    let living = 0;
    for (const home of ownHomes(town).values()) if (home.id === b.id) ++living;
    return [
      { text: 'Tree children who live here rest and mend in it.', tone: 'text' },
      { text: `Room for ${room} tree children`, tone: 'text' },
      // Past the cap a home adds nothing: say so rather than let it be built for nothing.
      ...(sproutRoom(town) >= sproutRules.mostRoom ? [{ text: `Cap: ${sproutRules.mostRoom}`, tone: 'muted' as const }] : []),
      ...(b.built() ? [{ text: living ? `Home of ${living} tree children` : 'Nobody lives here yet', tone: 'muted' as const }] : []),
    ];
  }
  if (isStore(kind)) return [{ text: structureSpec(kind).description, tone: 'text' }];
  switch (kind) {
    case Structure.Campfire:
      return [
        { text: 'Odin mends quickly beside it while no foe is near.', tone: 'text' },
        { text: 'Hurt tree children without a home rest here.', tone: 'text' },
      ];
    case Structure.Lumberyard: {
      const trees = b.built() ? treesNear(town, b) : -1;
      return [
        { text: 'Tree children who work here fell the trees round it.', tone: 'text' },
        ...(trees < 0 ? [] : [{ text: trees ? `Nearby trees: ${trees}` : 'No nearby trees', tone: trees ? ('good' as const) : ('danger' as const) }]),
      ];
    }
    case Structure.Quarry:
      return [{ text: 'Tree children who work here quarry the rock round it.', tone: 'text' }];
    case Structure.Sawmill:
      return [{ text: 'Tree children who work here saw wood into planks.', tone: 'text' }];
    case Structure.Stoneworks:
      return [{ text: 'Tree children who work here dress stone.', tone: 'text' }];
    case Structure.Watchtower:
      return [{ text: 'Shoots at raiders that come near.', tone: 'text' }];
    case Structure.Torch:
      return [{ text: 'Lights the night round it.', tone: 'text' }];
    default:
      return [{ text: structureSpec(kind).description, tone: 'text' }];
  }
}
/** Whether its window offers the count of tree children who work there: the yards and the workshops. */
export const hasWorkers = (b: Building): boolean =>
  b.built() && isPlayerBuilding(b) && structureSpec(b.kind).jobs > 0 && !servesResidentsOnly(b.kind);
