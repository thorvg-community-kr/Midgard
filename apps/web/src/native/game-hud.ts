import { runOver } from '../../../../packages/engine/src/gate-seals';
import { endingHud } from './epilogue';
import { heldSideways, turnUprightCard } from './turn-upright';
import { perkCards } from './odin-perk-hud';
import { bossFallHud } from './boss-fall-moment';
import { bossArrivalHud } from './boss-arrival-moment';
import { dayMomentsHud } from './day-moments';
import { dawnWarningHud } from './dawn-warning';
import { closeBuildMenu as closeMenu } from './build-window';
import { drawerTop } from './odin-drawer';
import { drawWindows, layoutWindows, openWindows } from './game-windows';
import { reducedMotionPreferred } from './game-theme';
import { odinBody, odinFeet } from './odin-arc';
import { footWindowTop, sheetOf } from './panel-places';
import { odinHud } from './odin-controls';
import {
  Rect,
  Align,
  ButtonStyle,
  Icon,
  button,
  tag,
  type Color,
  type Context,
} from '../../../../packages/native-ui/src';
import { Tool, toolStructure } from '../../../../packages/engine/src/game-tools';
import { noticeToast } from './notice-toast';
import { toolInfo, buildMenuGroups, type BuildGroup } from './build-menu-tools';
import { toolAvailable } from '../../../../packages/engine/src/settlement-progression';
import {
  structureSpec,
  isStore,
  describe,
} from '../../../../packages/engine/src/building-catalog';
import { project } from '../../../../packages/engine/src/geometry';
import { f32, clamp } from '../../../../packages/engine/src/numeric';
import type { Town } from '../../../../packages/engine/src/town';
import { constructionIcon } from '../../../../packages/native-renderer/src/construction-icon';
import { buildingAppearanceRevision } from '../../../../packages/native-renderer/src/building-assets';
import type { GameHudApp } from './game-hud-contract';
import { isPlayerBuilding } from '../../../../packages/engine/src/faction';
import { hudPaint } from './hud-paint';
import { type CampMarker } from './camp-resource-hud';
import { runTally } from './run-tally';
import { actionButton } from './hud-actions';
import {
  wrapText,
  trackUnlocks,
  noteBuildPage,
  freshGroup,
  freshMark,
} from './game-progress-hud';
import { topBarSize, touchHudTop } from './mobile-layout';
import { combatOverlays } from './game-combat-hud';
import { guideHud } from './game-guide-panel';
import { debugReadout } from './debug-readout';
import { buildingSets, setForTool } from '../../../../packages/engine/src/building-sets';
const tools = toolInfo;
/** Every group, in page order: a group's page number never changes while the settlement grows. */
export function buildGroups(_town: Town): BuildGroup[] {
  return [...buildMenuGroups];
}
/** The tools of a group the settlement can use now. What is still locked stays out of the menu. */
export const openTools = (town: Town, group: BuildGroup): Tool[] =>
  group.tools.filter((tool) => toolAvailable(town, tool));
/** A few groups are wide enough to carry their names; many stand as pictograms. */
const groupCell = (count: number): number => (count <= 4 ? 152 : 78);
/**
 * The page the menu shows for the page asked for. A group with nothing to build falls back to the list of
 * groups, and with a single group open its buildings are shown at once: there is nothing to choose between.
 */
export function shownPage(town: Town, page: number): number {
  const shown = openGroups(town),
    at = page > 0 && !shown.some((entry) => entry.page === page) ? 0 : page;
  return at === 0 && shown.length === 1 ? shown[0].page : at;
}
/** The groups that have something to build, each with its page number. */
export function openGroups(town: Town): { group: BuildGroup; page: number }[] {
  return buildMenuGroups
    .map((group, index) => ({ group, page: index + 1 }))
    .filter(({ group }) => openTools(town, group).length > 0);
}
/**
 * Where a building set just chosen is shown: its one placeable building to put in hand, or else the page of the
 * build menu that holds the first of its buildings that can be placed (0, the list of groups, when none can yet).
 */
export function setBuildPage(town: Town, setId: string): { page: number; tool: Tool | null } {
  const set = buildingSets.find((entry) => entry.id === setId);
  if (!set) return { page: 0, tool: null };
  const tools = buildMenuGroups.flatMap(group => group.tools.filter(tool => setForTool(tool) === set && toolAvailable(town, tool)));
  if (tools.length === 1) return { page: 0, tool: tools[0] };
  const page = openGroups(town).find(({ group }) => tools.length > 0 && group.tools.includes(tools[0]))?.page ?? 0;
  return { page, tool: null };
}
const wrap = wrapText;
/** A line of guidance on a strip of paper, so it reads over any ground. */
function strip(c: Context, text: string, area: Rect, ink: Color, size: number, centred = true): void {
  if (!text) return;
  const w = Math.min(area.w, f32(c.textWidth(text, size, true) + 28)),
    r = new Rect(centred ? f32(area.x + f32((area.w - w) / 2)) : area.x, area.y, w, area.h);
  tag(c, r, { cut: 4 });
  c.text(new Rect(f32(r.x + 10), r.y, f32(r.w - 20), r.h), c.elideText(text, f32(r.w - 20), size, true), ink, size, true, Align.Center);
}
export function hud(this: GameHudApp, width: number, height: number): void {
  // A phone held sideways is asked to turn upright; nothing of the game is laid out for it, and it stands still.
  if (heldSideways(this)) {
    turnUprightCard(this, width, height);
    return;
  }
  // The ending speaks alone: nothing of the game's own interface stands over it.
  if (this.ending) {
    endingHud(this as never, width, height);
    return;
  }
  // The windows are laid out first, so everything that keeps clear of them knows where they stand this frame.
  layoutWindows(this, width, height);
  trackUnlocks(this);
  const c = this.context,
    t = this.theme;
  this.skyMural(width);
  // One line of guidance stands at the foot of the screen in the middle; the notice feed stacks above it.
  // Why a spot is refused stands on the tool's strip, not here.
  const warning = this.status && !(this.touchMode && this.toolStructure() !== undefined) ? this.status : '',
    guided = !!warning,
    right = width - 12,
    // A window standing at the foot of the screen: the line and the notices stack above it.
    // Above Odin's menu at the foot, which would cover the line (a road's refusal went unseen under it).
    base = Math.min(height - 12, drawerTop(this as never) - 8),
    window = footWindowTop(this, base + 12),
    floor = window === null ? base : Math.min(base, window - 8),
    line = new Rect(12, f32(floor - 22), f32(right - 12), 22);
  if (warning) strip(c, warning, line, t.inkDanger, 13);
  // The feed stops under the top bar, and on touch under the quests and the chip below it.
  const ceiling = this.touchMode
    ? touchHudTop(width, this.timeExpanded) + topBarSize(true) + 8
    : f32(this.skyBounds.y + this.skyBounds.h + 8);
  // Once Odin has fallen the sheet alone speaks: no notice and no arc over the end.
  const over = runOver(this.town);
  // Lifted over a window at the foot, the strips stop under Odin; the older ones wait in the Log. Odin's menu at the
  // foot is one of those windows, and only a window over it (on touch a sheet) keeps the strips under Odin.
  const overMenu = window !== null && (openWindows(this).length > 0),
    feet = overMenu ? odinFeet(this as never) : null,
    under = feet ? odinBody(this, feet).y + odinBody(this, feet).h + 4 : 0;
  if (!over) noticeToast(this, width, height, height - 12 - floor + (guided ? 28 : 0), right, Math.max(ceiling, under));
  this.timeControls(width);
  this.campSupplies(width, height);
  this.calendarDetails(width);
  runTally(this, width);
  combatOverlays(this, width, height);
  // A day's card, a day held's summary and a boss coming into view (`day-moments.ts`, `boss-arrival-moment.ts`).
  dayMomentsHud(this as never, width, height);
  bossArrivalHud(this as never, width, height);
  // The night's last seconds counted down large (`dawn-warning.ts`), under the windows and the level's cards.
  if (!over) dawnWarningHud(this, width, height);
  // A boss's fall: its name, and a press to cut the moment short (`boss-fall-moment.ts`).
  bossFallHud(this as never, width, height);
  // Odin's menu at the foot, under the windows.
  if (!c.inModal() && !over) odinHud(this as never, width, height);
  // The windows, in one layer over the world and Odin's buttons (`game-windows.ts`).
  drawWindows(this);
  debugReadout(this);
  guideHud(this, width, height);
  perkCards(this, width, height);
  if (!c.inModal()) this.sagaBanner(width, height);
}
export function campSupplies(this: GameHudApp, width: number, height: number): void {
  const markers: CampMarker[] = [];
  for (const b of this.town.buildings())
    if (isPlayerBuilding(b) && isStore(b.kind) && this.town.map().revealed(b.center)) {
      const roof = this.camera.toScreen(
        this.renderer.buildingRoof(b) ?? project(b.center.x, b.center.y, 32),
        width,
        height,
      );
      if (roof.x < -48 || roof.x > f32(width + 48) || roof.y < 0 || roof.y > f32(height + 48)) continue;
      markers.push({ camp: b.id, roof });
    }
  let hovered = -1;
  if (
    !this.touchMode &&
    this.tool === Tool.Select &&
    !this.context.controlAt(this.mouse.x, this.mouse.y) &&
    this.personAt(this.mouse) < 0
  ) {
    const b = this.town.building(this.buildingAtScreen(this.mouse));
    if (isPlayerBuilding(b) && isStore(b.kind)) hovered = b.id;
  }
  const top = width < 900 && this.timeExpanded ? 100 : 60;
  this.campResources.draw(
    this.context,
    this.theme,
    this.town,
    markers,
    hovered,
    new Rect(
      12,
      top,
      f32(width - 24),
      Math.max(0, f32(f32(height - 12) - top)),
    ),
    this.reducedMotion(),
  );
}
export function reducedMotion(): boolean {
  return reducedMotionPreferred();
}
/** Closes the build menu (`build-window.ts`), which every close goes through. */
export function closeBuildMenu(this: GameHudApp): void {
  closeMenu(this);
}
export function buildMenuBounds(this: GameHudApp, width: number, height: number): Rect {
  const groups = buildGroups(this.town),
    page = shownPage(this.town, clamp(this.globalCard, 0, groups.length)),
    count = Math.max(1, page === 0 ? openGroups(this.town).length : openTools(this.town, groups[f32(page - 1)]).length),
    cell = page === 0 ? groupCell(count) : 86,
    // Beside Odin's arc the menu stays narrow: more rows rather than a wide board; on touch, at the foot of the screen,
    // it may take the screen's width.
    available = this.touchMode ? Math.max(160, f32(width - 24)) : Math.max(160, Math.min(f32(width - 24), 380)),
    columns = Math.max(1, Math.min(count, Math.trunc(f32(f32(available - 18) / f32(cell + 6))))),
    w = Math.min(available, Math.max(244, f32(f32(f32(columns * cell) + f32(f32(columns - 1) * 6)) + 24))),
    rows = Math.trunc(f32(f32(f32(count + columns) - 1) / columns)),
    h = f32(
      f32(
        f32((this.touchMode ? 60 : 48) + f32(rows * (page === 0 ? (this.touchMode ? 44 : 32) : 64))) +
          f32(f32(rows - 1) * 6),
      ) + (page === 0 ? 6 : 30),
    );
  return new Rect(f32(f32(width - w) / 2), f32(f32(height - 56) - h), w, h);
}
export function commandCard(
  this: GameHudApp,
  area: Rect,
  scale = 1,
): void {
  const c = this.context,
    t = this.theme,
    appearance = { fontSize: f32(12 * scale), radius: f32(t.radius * scale) },
    drawButton = (
      id: string,
      bounds: Rect,
      label: string,
      activate: () => void,
      style = ButtonStyle.Default,
      enabled = true,
      look: { fill?: Color; border?: Color; borderWidth?: number } = {},
    ) => {
      button(
        c,
        `global/${id}`,
        bounds,
        label,
        activate,
        style,
        enabled,
        Icon.None,
        false,
        { ...appearance, ...look },
      );
    };
  const groups = buildGroups(this.town),
    chosen = clamp(this.globalCard, 0, groups.length),
    page = shownPage(this.town, chosen),
    setPage = (next: number) => {
      this.globalCard = next;
    },
    shown = openGroups(this.town),
    open = page === 0 ? [] : openTools(this.town, groups[f32(page - 1)]);
  noteBuildPage(this, open);
  actionButton(
    c,
    'global/card-back',
    new Rect(f32(area.x + 10), f32(area.y + 5), this.touchMode ? 44 : 34, this.touchMode ? 44 : 32),
    'back',
    'Back',
    () => {
      // Back leads to the groups, or out of the menu when this page stands in for them.
      if (page > 0 && chosen > 0 && shown.length > 1) setPage(0);
      else this.closeBuildMenu();
    },
    false,
    true,
    false,
  );
  const title = page === 0 ? 'Build' : groups[f32(page - 1)].name;
  c.text(
    new Rect(f32(area.x + 64), f32(area.y + 10), f32(area.w - 76), 22),
    c.elideText(title, f32(area.w - 76), 13, true),
    t.text,
    13,
    true,
  );
  const count = page === 0 ? shown.length : open.length,
    preferred = page === 0 ? groupCell(count) : 86,
    columns = Math.max(1, Math.min(count, Math.trunc(f32(f32(area.w - 18) / f32(preferred + 6))))),
    w = f32(f32(f32(area.w - 24) - f32(f32(columns - 1) * 6)) / columns),
    h = page === 0 ? (this.touchMode ? 44 : 32) : 64,
    cell = (i: number) =>
      new Rect(
        f32(f32(area.x + 12) + f32((i % columns) * f32(w + 6))),
        f32(f32(area.y + (this.touchMode ? 54 : 40)) + f32(Math.trunc(f32(i / columns)) * f32(h + 6))),
        w,
        h,
      );
  if (page === 0) {
    for (let i = 0; i < count; i++) {
      const { name, glyph, tools: members } = shown[i].group,
        to = shown[i].page;
      actionButton(c, `global/card-group-${name}`, cell(i), glyph, name, () => setPage(to), false, true, true, w >= 150);
      if (freshGroup(this, members)) freshMark(this, cell(i), false);
    }
    return;
  }
  let detail = 'Choose a building';
  // A building just opened is ringed in ochre until the player has looked at it.
  const beat = t.reducedMotion ? 1 : f32(0.6 + 0.4 * Math.sin(c.time() * 5));
  for (let i = 0; i < count; i++) {
    const id = open[i],
      bounds = cell(i),
      kind = toolStructure(id),
      hasIcon = kind !== undefined || id === Tool.Road || id === Tool.Pave,
      fresh = this.unlockFresh.has(id);
    drawButton(
      'card-pick-' + tools[id].label,
      bounds,
      hasIcon ? '' : tools[id].label,
      () => this.selectTool(id),
      this.tool === id ? ButtonStyle.Primary : ButtonStyle.Default,
      true,
      fresh ? { border: { ...t.accent, a: Math.round(255 * beat) }, borderWidth: 2 } : {},
    );
    if (hasIcon) {
      const art = new Rect(f32(bounds.x + 6), f32(bounds.y + 3), f32(bounds.w - 12), f32(bounds.h - 23));
      c.paint(
        `card-icon-${kind === undefined ? 0n : buildingAppearanceRevision(kind)}${JSON.stringify([id, art])}`,
        () => {
          const holder = new c.tvg.Scene(),
            icon = hudPaint(c, constructionIcon(id, art.w, art.h));
          holder.add(icon);
          icon.dispose();
          holder.translate(art.x, art.y);
          return holder;
        },
      );
      c.text(
        new Rect(f32(bounds.x + 3), f32(f32(bounds.y + bounds.h) - 21), f32(bounds.w - 6), 18),
        tools[id].label,
        t.text,
        11,
        false,
        Align.Center,
      );
    }
    if (fresh) {
      freshMark(this, bounds, true);
      if (!t.reducedMotion) c.requestAnimationFrame();
    }
    if (bounds.contains(this.mouse.x, this.mouse.y))
      detail =
        kind !== undefined
          ? [describe(structureSpec(kind).cost), tools[id].key].filter(Boolean).join(' · ')
          : tools[id].hint;
  }
  c.text(
    new Rect(f32(area.x + 12), f32(f32(area.y + area.h) - 26), f32(area.w - 24), 18),
    c.elideText(detail, f32(area.w - 24), 11),
    t.muted,
    11,
  );
}
