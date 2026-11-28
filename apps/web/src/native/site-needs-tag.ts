// A site says at the site itself what it still waits for: the goods that must yet be brought, on a small paper tag.
import { constructionProducts } from '../../../../packages/engine/src/construction-materials';
import { productKeys } from '../../../../packages/engine/src/building-catalog';
import { isPlayerBuilding } from '../../../../packages/engine/src/faction';
import { distance } from '../../../../packages/engine/src/geometry';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import type { Building } from '../../../../packages/engine/src/town-models';
import { translate } from '../../../../packages/localization/src/index';
import { Rect, tag } from '../../../../packages/native-ui/src';
import type { GameCommandApp } from './game-commands';

export const siteTagRules = {
  /** Only sites this near Odin are tagged, the nearest first. */
  reach: 14,
  most: 3,
};
/** The word the stores use for each good a site can ask for. */
const words: Partial<Record<string, string>> = { cutStone: 'cut stone' };
/** What a site still lacks, in the order the stores list goods: [count, word]. */
export function siteLacks(site: Building): [number, string][] {
  if (site.built()) return [];
  return constructionProducts.flatMap((product): [number, string][] => {
    const missing = Math.ceil(site.materials.missing(product) - 1e-6),
      key = productKeys[product];
    return missing > 0 && key ? [[missing, words[key] ?? key]] : [];
  });
}
export function siteNeedsTags(app: GameCommandApp): void {
  const town = app.town,
    odin = odinOf(town);
  if (!odin) return;
  const c = app.context,
    ink = app.theme.ink,
    sites = town.placed
      .filter((b) => isPlayerBuilding(b) && !b.built() && distance(b.center, odin.position) <= siteTagRules.reach)
      .sort((a, b) => distance(a.center, odin.position) - distance(b.center, odin.position) || a.id - b.id)
      .slice(0, siteTagRules.most);
  for (const site of sites) {
    const lacks = siteLacks(site);
    if (!lacks.length) continue;
    const parts = ['Needs', ...lacks.map(([count, word]) => `${count} ${translate(word)}`)],
      widths = parts.map((part, i) => c.textWidth(i ? part : translate(part), 11, true)),
      w = widths.reduce((sum, width) => sum + width, 0) + 8 * (parts.length - 1) + 16,
      box = app.renderer.selectionGeometry({ kind: 'building', id: site.id })?.bounds,
      at = app.toScreen(site.center),
      x = Math.round(Math.min(Math.max(8, (box ? box.x + box.w / 2 : at.x) - w / 2), app.viewWidth - w - 8)),
      y = Math.round((box ? box.y : at.y - 40) - 26);
    if (y < 40 || y > app.viewHeight - 120) continue;
    const r = new Rect(x, y, w, 20);
    if (c.overlapsControl(r)) continue;
    tag(c, r);
    let left = r.x + 8;
    parts.forEach((part, i) => {
      c.text(new Rect(left, r.y + 2, widths[i] + 2, 16), part, ink, 11, true);
      left += widths[i] + 8;
    });
  }
}
