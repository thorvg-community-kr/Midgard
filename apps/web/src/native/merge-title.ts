// A merge's title (`sprout-merge.ts`): a moment after four fold into one, a small gilt word over the one that stood up
// names its rank ("Rank II") for two seconds, so a merge reads from afar as a deliberate step, not an accident.
import { recentMerges, rankWord } from '../../../../packages/engine/src/sprout-merge';
import { translate } from '../../../../packages/localization/src/index';
import { palette } from '../../../../packages/content/src/midgard-palette';
import { Rect } from '../../../../packages/native-ui/src';
import { floatingWords, inkOf } from './floating-words';
import type { GameCommandApp } from './game-commands';
import { shownPosition } from './presented-motion';

export const mergeTitleRules = {
  /** Seconds after the fold it stands from and to (the three run in first). */
  from: 0.32,
  to: 2.6,
};
export function mergeTitles(app: GameCommandApp): void {
  const town = app.town,
    c = app.context,
    now = town.time;
  for (const merge of recentMerges(town)) {
    const age = now - merge.at;
    if (!merge.kind || age < mergeTitleRules.from || age > mergeTitleRules.to) continue;
    const keeper = town.person(merge.keeper);
    if (!keeper || keeper.health <= 0) continue;
    const words = translate(`Rank ${rankWord(merge.tier)}`),
      w = c.textWidth(words, 13, true) + 8,
      box = app.renderer.selectionGeometry({ kind: 'person', id: keeper.id })?.bounds,
      at = app.toScreen(shownPosition(town, keeper)),
      // It rises a little as it comes.
      lift = Math.round(6 * Math.min(1, (age - mergeTitleRules.from) / 0.25)),
      r = new Rect(Math.round((box ? box.x + box.w / 2 : at.x) - w / 2), Math.round((box ? box.y : at.y - 30) - 18 - lift), w, 18);
    if (r.y < 40 || r.y > app.viewHeight - 60 || r.x < 0 || r.x + w > app.viewWidth || c.overlapsControl(r)) continue;
    floatingWords(c, r, words, inkOf(palette.gilt.lit), 13);
  }
}
