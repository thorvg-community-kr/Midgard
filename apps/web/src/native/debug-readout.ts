// Debug mode's readout of the invasion: a small sheet in the top left corner, under the Log (on touch under the quests).
import { Align, Rect, tag } from '../../../../packages/native-ui/src';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import { manaMost, odinMana } from '../../../../packages/engine/src/odin-mana';
import { besieged, invasionDials } from '../../../../packages/engine/src/raid-progression';
import { streamOutlook } from '../../../../packages/engine/src/town-encounters';
import { debugMode } from './debug-mode';
import type { GameHudApp } from './game-hud-contract';
import { topBarInset, topBarSize, touchHudTop } from './mobile-layout';

export function debugReadout(app: GameHudApp): void {
  const town = app.town;
  if (!debugMode() || !besieged(town) || town.isTitleAutoplay() || (app.touchMode && app.mobileQuestsExpanded)) return;
  const c = app.context,
    t = app.theme,
    outlook = streamOutlook(town),
    odin = odinOf(town),
    lines = [
      `Enemies afield ${outlook.afield}`,
      `Next group ${outlook.nextSize}`,
      !invasionDials().stream ? 'Stream off' : outlook.wait === undefined ? 'No place open' : `Sets out in ${Math.ceil(outlook.wait)} s`,
      `Stream minute ${Math.floor(outlook.minutes)}`,
      ...(odin ? [`Odin level ${odin.level}`, `Mana ${odinMana(town)} / ${manaMost(town)}`] : []),
    ],
    size = 12,
    line = 16,
    w = Math.ceil(Math.max(...lines.map((text) => c.textWidth(text, size, true)))) + 20,
    top = app.touchMode ? touchHudTop(app.viewWidth, app.timeExpanded) + topBarSize(true) + 8 : topBarInset + topBarSize(false) + 8,
    r = new Rect(topBarInset, top, w, lines.length * line + 12);
  tag(c, r, { cut: 4 });
  lines.forEach((text, i) => c.text(new Rect(r.x + 10, r.y + 6 + i * line, w - 20, line), text, t.ink, size, true, Align.Start));
}
