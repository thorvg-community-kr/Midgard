// The campaign (`campaign.ts`) with a tally by variety of mage and archer (`kind-varieties.ts`): damage dealt, kills,
// health mended and songs sung, printed when the run ends. `--no-varieties` plays every mage and archer as before the
// varieties (today's bolt and arrow), for a comparison.
//   node studies/foe-families/run.mjs varieties [campaign args ...] [--no-varieties]
import { varietyOf, varietyRules } from '../../packages/engine/src/kind-varieties';
import type { Monster, Person } from '../../packages/engine/src/person';
import { healTally } from '../../packages/engine/src/sprout-healing';
import { songTally } from '../../packages/engine/src/skald-song';
import { isSprout } from '../../packages/engine/src/sprouts';
import { Town } from '../../packages/engine/src/town';
import { unitTypeOf } from '../../packages/engine/src/unit-types';

if (process.argv.includes('--no-varieties')) varietyRules.lots = {};
const tally: Record<string, { damage: number; kills: number; ids: Set<number> }> = {};
const proto = Town.prototype as unknown as { hurtCreature(this: Town, foe: Monster, damage: number, by: Person | null): boolean };
const hurt = proto.hurtCreature;
proto.hurtCreature = function (foe, damage, by) {
  const before = foe.health, result = hurt.call(this, foe, damage, by);
  if (by && isSprout(by) && foe.animal === null) {
    const key = varietyOf(this, by) ?? unitTypeOf(by),
      row = (tally[key] ??= { damage: 0, kills: 0, ids: new Set() });
    row.ids.add(by.id);
    row.damage += before - Math.max(0, foe.health);
    if (before > 0 && foe.health <= 0) ++row.kills;
  }
  return result;
};
process.on('exit', () => {
  const rows = Object.entries(tally).sort((a, b) => b[1].damage - a[1].damage)
    .map(([k, r]) => `${k}×${r.ids.size} dmg ${r.damage.toFixed(0)} kills ${r.kills}`);
  console.log(`varieties: ${rows.join(' · ')} · mended ${(healTally.mended * 100).toFixed(0)}% in ${healTally.casts} casts · songs ${songTally.songs} heartening ${songTally.heartened}`);
});
await import('./campaign');
