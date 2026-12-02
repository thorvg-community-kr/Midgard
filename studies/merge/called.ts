// The scripted campaign (`studies/foe-families/campaign.ts`) with the merges left to the calls (`sprout-merge.ts`):
// every merge is logged with the day, the phase, how many raiders stood within ten tiles of it and the tree children by
// tier, and a summary by day at the end.
//   node studies/merge/run.mjs called 5 11 --user --no-merge [campaign flags]
// (`--no-merge` stops the scripted hand merge at dawn; `--user` keeps the merge switch on, so only the calls merge.)
import { distance } from '../../packages/engine/src/geometry';
import { recentMerges, sproutTier } from '../../packages/engine/src/sprout-merge';
import { roundOutlook } from '../../packages/engine/src/raid-rounds';
import { isSprout } from '../../packages/engine/src/sprouts';
import type { Town } from '../../packages/engine/src/town';
import { TownState } from '../../packages/engine/src/town-state';
import { unitTypeOf } from '../../packages/engine/src/unit-types';

const notify = TownState.prototype.notify;
const days = new Map<string, { merges: number; phases: Map<string, number>; tiers: string }>();
let begun = -1;
TownState.prototype.notify = function (this: TownState, text: string) {
  if (text.startsWith('Merged:')) {
    const town = this as unknown as Town,
      merge = recentMerges(town).at(-1),
      at = merge ? town.person(merge.keeper)?.position : undefined,
      o = roundOutlook(town),
      near = at ? town.beasts.filter((m) => m.raider && m.health > 0 && distance(m.position, at) <= 10).length : -1,
      kids = town.folk.filter((p) => isSprout(p) && p.health > 0),
      byTier = [1, 2, 3].map((t) => kids.filter((p) => sproutTier(p) === t).length).join('/'),
      kinds = [...new Set(kids.map(unitTypeOf))].map((k) => `${k[0]}${[1, 2, 3].map((t) => kids.filter((p) => unitTypeOf(p) === k && sproutTier(p) === t).length).join('.')}`).join(' ');
    if (begun < 0) begun = town.time;
    const key = `s${town.world.seed()} day ${o?.round ?? 0}`,
      day = days.get(key) ?? { merges: 0, phases: new Map(), tiers: '' };
    day.merges++;
    day.phases.set(o?.phase ?? '-', (day.phases.get(o?.phase ?? '-') ?? 0) + 1);
    day.tiers = `${byTier} (${kinds})`;
    days.set(key, day);
    if (process.argv.includes('--merge-log'))
      console.log(`  ${key} ${o?.phase} t${(town.time - begun).toFixed(0)}s ${text} raiders within 10: ${near} tiers ${byTier}`);
  }
  return notify.call(this, text);
};
process.on('exit', () => {
  for (const [key, d] of days)
    console.log(`${key}: ${d.merges} merges (${[...d.phases].map(([p, n]) => `${p} ${n}`).join(', ')}), after: tiers 1/2/3 ${d.tiers}`);
});
await import('../foe-families/campaign');
