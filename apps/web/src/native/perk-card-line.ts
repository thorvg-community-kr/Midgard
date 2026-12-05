// A level card's one short line, with the number the card adds where it has one (the user, 2026-12-05: "'Attack +2',
// 'Reach +1', 'Building added' — simple like this."). Numbers are read from the rules, so they cannot drift.
import { perkRules, type PerkSpec } from '../../../../packages/engine/src/odin-perks';
import { runeRules } from '../../../../packages/engine/src/odin-runes';
import { manaRules } from '../../../../packages/engine/src/odin-mana';
import { rangeRules } from '../../../../packages/engine/src/sprout-rules';
import { skillRules } from '../../../../packages/engine/src/odin-skills';

const pct = (share: number): string => `+${Math.max(1, Math.round(share * 100))}%`;
/** What the `level`th pick of a row that closes `close` of what is left toward `most` adds. */
const closing = (most: number, close: number, level: number): number => most * (1 - close) ** (level - 1) * close;

/** The card's line for the level it would bring. */
export function cardLine(row: PerkSpec, level: number): string {
  const r = perkRules, id = row.id;
  if (id.startsWith('units:tough-')) return `Health ${pct(r.kindHealth)}`;
  if (id.startsWith('units:pace-')) return `Speed ${pct(closing(r.paceMost, r.close, level))}`;
  if (id.startsWith('units:quick-')) return `Attack speed ${pct(closing(r.quickMost, r.close, level))}`;
  if (['units:warrior', 'units:archer', 'units:mage'].includes(id))
    return `Attack ${pct(r.typeBlow)}, Health ${pct(r.typeHealth)}`;
  switch (id) {
    case 'units:health': return `Health ${pct(r.unitHealth)}`;
    case 'units:blow': return `Attack ${pct(r.unitBlow)}`;
    case 'units:pace': return `Speed ${pct(closing(r.unitPaceMost, r.unitPaceClose, level))}`;
    case 'units:work': return `Work ${pct(closing(r.workerWork, r.close, level))}`;
    case 'units:reach': return `Range ${pct((rangeRules.enemyOver - 1) / rangeRules.levels)}`;
    case 'units:born-2': return `Tier 2 ${pct(r.bornStout)}`;
    case 'units:born-3': return `Tier 3 ${pct(r.bornMighty)}`;
    case 'rune:healing': case 'odin:health': return `Health ${pct(r.odinHealth)}`;
    case 'rune:might': case 'odin:blow': return `Attack ${pct(r.odinBlow)}`;
    case 'rune:quick': return `Attack speed ${pct(runeRules.quick)}`;
    case 'rune:swift': case 'odin:pace': return `Speed ${pct(r.odinPace)}`;
    case 'rune:mana': case 'mana:most': return `Mana +${manaRules.mostPerk}`;
    case 'odinskill:chain': {
      const leaps = skillRules.chain.leaps;
      return `Chain ×${leaps[Math.min(leaps.length, Math.max(1, level)) - 1]}`;
    }
    case 'odinskill:ravens': {
      const { feathers, every } = skillRules.ravens, at = Math.min(feathers.length, Math.max(1, level)) - 1;
      if (at === 0) return 'Two ravens';
      return feathers[at] > feathers[at - 1] ? 'Feathers +1' : every[at] < every[at - 1] ? 'Throw faster' : 'Ravens stronger';
    }
    case 'odinskill:wolves': return level <= 1 ? 'Two wolves' : 'Wolves stronger';
    default: return row.line;
  }
}
