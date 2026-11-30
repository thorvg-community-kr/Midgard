import { Saga, sagaState } from '../../../../packages/engine/src/gate-seals';
import { endingHud } from './epilogue';
import { perkCards } from './odin-perk-hud';
import { buildWindow, openBuildMenu } from './build-window';
import { lastArc, odinBody, odinFeet } from './odin-arc';
import { footWindowTop, sheetOf } from './panel-places';
import { odinHud } from './odin-controls';
import {
  Rect,
  Align,
  ButtonStyle,
  Icon,
  button,
  frame as pictureFrame,
  tag,
  type Color,
  type Context,
} from '../../../../packages/native-ui/src';
import { Tool, toolStructure } from '../../../../packages/engine/src/game-tools';
import { noticeToast } from './notice-toast';
import { toolInfo, buildMenuGroups, type BuildGroup } from './build-menu-tools';
import { toolAvailable } from '../../../../packages/engine/src/settlement-progression';
import {
  Product,
  structureSpec,
  isStore,
  describe,
} from '../../../../packages/engine/src/building-catalog';
import { point, project, distance } from '../../../../packages/engine/src/geometry';
import { f32, clamp } from '../../../../packages/engine/src/numeric';
import type { Town } from '../../../../packages/engine/src/town';
import { structureIcon } from '../../../../packages/native-renderer/src/building-icon';
import { constructionIcon } from '../../../../packages/native-renderer/src/construction-icon';
import { buildingAppearanceRevision } from '../../../../packages/native-renderer/src/building-assets';
import type { GameHudApp } from './game-hud-contract';
import { isPlayerBuilding } from '../../../../packages/engine/src/faction';
import { hudPaint } from './hud-paint';
import { type CampMarker } from './camp-resource-hud';
import { inventoryWindow, openInventory } from './inventory-window';
import { runTally } from './run-tally';
import { actionButton } from './hud-actions';
import {
  wrapText,
  trackUnlocks,
  noteBuildPage,
  freshGroup,
  freshMark,
  progressInspector,
  type InspectorRows,
} from './game-progress-hud';
import { clearRows } from './clear-order-hud';
import { topBarSize, touchHudTop, touchPlacementHeight } from './mobile-layout';
import { combatOverlays } from './game-combat-hud';
import { guideHud } from './game-guide-panel';
import { debugReadout } from './debug-readout';
import { roomOfHome } from '../../../../packages/engine/src/sprouts';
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
  if (set.id === 'homes') return { page: openGroups(town).find(({ group }) => group.tools.includes(Tool.Tent))?.page ?? 0, tool: null };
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
  // The ending speaks alone: nothing of the game's own interface stands over it.
  if (this.ending) {
    endingHud(this as never, width, height);
    return;
  }
  this.updateContextDock(width, height);
  trackUnlocks(this);
  const c = this.context,
    t = this.theme;
  this.skyMural(width);
  // One line of guidance stands at the foot of the screen in the middle; the notice feed stacks above it.
  const warning =
      (this.status || this.current.problem) && !(this.touchMode && this.toolStructure() !== undefined)
        ? this.status || this.current.problem
        : '',
    guided = !!warning,
    right = width - 12,
    // A window standing at the foot of the screen: the line and the notices stack above it.
    window = footWindowTop(this, height),
    floor = window === null ? height - 12 : Math.min(height - 12, window - 8),
    line = new Rect(12, f32(floor - 22), f32(right - 12), 22);
  if (warning) strip(c, warning, line, t.inkDanger, 13);
  // The feed stops under the top bar, and on touch under the quests and the chip below it.
  const ceiling = this.touchMode
    ? touchHudTop(width, this.timeExpanded) + topBarSize(true) + 8
    : f32(this.skyBounds.y + this.skyBounds.h + 8);
  // Once Odin has fallen the sheet alone speaks: no notice and no arc over the end.
  const over = sagaState(this.town) === Saga.Fallen;
  // Lifted over a window at the foot, the strips stop under Odin and his buttons; the older ones wait in the Log.
  // On touch the drawer is one of those windows; only a sheet keeps the strips under Odin.
  const arc = window === null || this.touchMode ? null : lastArc(this),
    feet = arc || (window !== null && this.touchMode && sheetOf(this)) ? odinFeet(this as never) : null,
    under = feet ? Math.max(arc ? arc.box.y + arc.box.h : 0, odinBody(this, feet).y + odinBody(this, feet).h) + 4 : 0;
  if (!over) noticeToast(this, width, height, height - 12 - floor + (guided ? 28 : 0), right, Math.max(ceiling, under));
  this.timeControls(width);
  this.campSupplies(width, height);
  this.calendarDetails(width);
  runTally(this, width);
  combatOverlays(this, width, height);
  // Odin's arc, under the panels opened beside it: a panel that must cover a tile on a small screen is the one pressed.
  if (!c.inModal() && !over) odinHud(this as never, width, height);
  this.taskbar(width, height);
  // The inventory is a window of its own, over the world, whatever the dock shows (`inventory-window.ts`).
  inventoryWindow(this, width, height);
  // After the inventory, which clears the touch sheet while it is closed.
  buildWindow(this, width, height);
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
export function inspector(this: GameHudApp, panel: Rect, draw = true): number {
  const c = this.context,
    t = this.theme,
    building = this.selected >= 0 ? this.town.building(this.selected) : null;
  if (!building) return 0;
  let y = 12;
  const left = f32(panel.x + 112),
    inner = f32(panel.w - 128),
    top = panel.y,
    frame = new Rect(f32(panel.x + 12), f32(top + y), 84, 94),
    rows: (() => void)[] = [],
    textRow = (text: string, color: Color, size = 13, bold = false, lineHeight = size + 9) => {
      const at = y;
      rows.push(() => c.text(new Rect(left, f32(top + at), inner, f32(lineHeight - 1)), text, color, size, bold));
      y = f32(y + lineHeight);
    };
  if (building) {
    const spec = structureSpec(building.kind);
    textRow(spec.name, t.text, 17, true);
    if (building.faction > 0)
      textRow(`Neutral settlement #${building.faction}`, t.accent, 12, true);
    // Every store shares Odin's pouch: its button opens the same inventory as the dock's tile.
    if (isStore(building.kind) && building.built() && isPlayerBuilding(building)) {
      const at = y,
        size = this.touchMode ? 44 : 28;
      rows.push(() => button(c, 'store/inventory', new Rect(left, f32(top + at), this.touchMode ? 150 : 120, size), 'Inventory', () => openInventory(this), ButtonStyle.Primary));
      y = f32(y + size + 8);
    }
    if (building.built() && building.health < 1)
      textRow(
        `Damaged · ${Math.trunc(f32(building.health * 100))}%`,
        t.danger,
        12,
        true,
      );
    for (const line of wrap(c, spec.description, inner, 12)) textRow(line, t.muted, 12, false, 21);
    y = f32(y + 4);
    if (!building.built()) {
      textRow(`Under construction: ${Math.trunc(f32(building.progress * 100))}%`, t.accent, 13, true);
      textRow('On site: ' + describe(building.materials.delivered), t.text, 12);
      textRow('Required: ' + describe(building.materials.required), t.muted, 12);
    }
    // A home is room for tree children; nobody lives in one.
    if (roomOfHome(building.kind)) textRow(`Room for ${roomOfHome(building.kind)} tree children`, t.text);
    if (spec.jobs) {
      const at = y,
        id = building.id,
        workers = building.workers,
        hands = this.town.idle() > 0 || this.town.employed() > workers;
      rows.push(() => {
        const labelWidth = this.touchMode ? inner - 100 : 200,
          size = this.touchMode ? 44 : 30,
          rowHeight = this.touchMode ? 44 : 26;
        c.text(
          new Rect(left, f32(top + at), labelWidth, rowHeight),
          `Workers ${workers} / ${spec.jobs}`,
          t.text,
          13,
        );
        button(
          c,
          'workers-less',
          new Rect(f32(left + (this.touchMode ? inner - 94 : 200)), f32(top + at), size, rowHeight),
          '-',
          () => {
            if (isPlayerBuilding(this.town.building(id))) this.town.setWorkers(id, f32(workers - 1));
          },
          ButtonStyle.Default,
          isPlayerBuilding(building) && workers > 0,
        );
        button(
          c,
          'workers-more',
          new Rect(f32(left + (this.touchMode ? inner - 44 : 234)), f32(top + at), size, rowHeight),
          '+',
          () => {
            if (isPlayerBuilding(this.town.building(id))) this.town.setWorkers(id, f32(workers + 1));
          },
          ButtonStyle.Default,
          isPlayerBuilding(building) && workers < spec.jobs && hands,
        );
      });
      y = f32(y + (this.touchMode ? 50 : 32));
      const output = this.town.dailyOutput(building);
      if (spec.product === Product.Wood) {
        let standing = 0;
        const map = this.town.map();
        for (let y = f32(Math.trunc(building.center.y) - 5); y <= f32(Math.trunc(building.center.y) + 5); y++)
          for (
            let x = f32(Math.trunc(building.center.x) - 5);
            x <= f32(Math.trunc(building.center.x) + 5);
            x++
          )
            if (
              map.inside(x, y) &&
              distance(point(f32(x + f32(0.5)), f32(y + f32(0.5))), building.center) < f32(4.6)
            )
              standing = f32(standing + map.at(x, y).trees);
        textRow(
          standing
            ? `Nearby trees: ${standing}`
            : 'No nearby trees',
          standing ? t.success : t.danger,
          12,
        );
      } else if (!output.empty()) textRow(`Makes ${describe(output)} a day`, t.success, 12);
      else if (spec.product !== Product.None && !building.workers) textRow('Assign a worker.', t.muted, 12);
    }
    const footer: InspectorRows = { rows: [], left, inner, top, y: 0 };
    if (isPlayerBuilding(building)) clearRows(this, { kind: 'building', id: building.id }, footer);
    const progress: InspectorRows = { rows, left, inner, top, y };
    progressInspector(this, building, -1, progress);
    y = progress.y;
    // A building's growth to its next stage is not shown: the user found it information a player does not need.
    footer.top = f32(top + y);
    rows.push(...footer.rows);
    y = f32(y + footer.y);
  }
  const h = Math.max(126, f32(y + 10));
  if (!draw) return h;
  if (building) {
    pictureFrame(c, frame);
    const art = frame.inset(10),
      kind = building.kind;
    c.paint(
      `inspect-${buildingAppearanceRevision(kind)}-${kind}-${art.w}-${Math.trunc(art.x)}-${Math.trunc(art.y)}`,
      () => {
        const holder = new c.tvg.Scene(),
          icon = hudPaint(c, structureIcon(kind, art.w, art.h));
        holder.add(icon);
        icon.dispose();
        holder.translate(art.x, art.y);
        return holder;
      },
    );
  }
  for (const row of rows) row();
  return h;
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
export function placementPanelBounds(this: GameHudApp, width: number, height: number): Rect {
  const w = Math.min(this.touchMode ? 380 : 360, f32(width - 24)),
    h = this.touchMode ? touchPlacementHeight : 70;
  return new Rect(f32(f32(width - w) / 2), f32(height - 12 - h), w, h);
}
export function placementPanel(this: GameHudApp, panel: Rect): void {
  const c = this.context,
    t = this.theme;
  if (this.touchMode) {
    const kind = this.toolStructure(),
      detail =
        kind !== undefined
          ? this.current.problem || `${describe(structureSpec(kind).cost)} · Tap or drag to position`
          : this.tool === Tool.Road || this.tool === Tool.Wall
            ? 'Draw with one finger · Move or zoom with two'
            : 'Tap a target · Drag to move the map',
      y = panel.y + 56;
    c.text(new Rect(panel.x + 12, panel.y + 8, panel.w - 24, 22), tools[this.tool].label, t.text, 14, true);
    c.text(
      new Rect(panel.x + 12, panel.y + 32, panel.w - 24, 18),
      c.elideText(detail, panel.w - 24, 11),
      this.current.problem ? t.danger : t.muted,
      11,
    );
    actionButton(c, 'placement-build', new Rect(panel.x + 10, y, 44, 44), 'build', 'Buildings', () => {
      openBuildMenu(this);
    });
    if (kind !== undefined) {
      actionButton(c, 'placement-rotate', new Rect(panel.x + 62, y, 44, 44), 'rotate', 'Rotate', () =>
        this.rotate(Math.PI / 12),
      );
      button(
        c,
        'placement-confirm',
        new Rect(panel.x + 116, y, panel.w - 180, 44),
        'Place',
        () => this.confirmTouchPlacement(),
        ButtonStyle.Primary,
        !!this.touchPlacement && this.current.preview.valid,
      );
    } else
      c.text(
        new Rect(panel.x + 60, y, panel.w - 124, 44),
        'Two fingers to move / zoom',
        t.muted,
        11,
        false,
        Align.Center,
      );
    actionButton(
      c,
      'placement-cancel',
      new Rect(panel.x + panel.w - 54, y, 44, 44),
      'close',
      'Cancel placement',
      () => this.selectTool(Tool.Select),
      false,
      true,
      false,
    );
    return;
  }
  c.text(
    new Rect(f32(panel.x + 12), f32(panel.y + 9), f32(panel.w - 172), 22),
    tools[this.tool].label,
    t.text,
    14,
    true,
  );
  const kind = toolStructure(this.tool),
    detail =
      kind !== undefined
        ? `${describe(structureSpec(kind).cost)} · R rotates`
        : tools[this.tool].hint;
  c.text(
    new Rect(f32(panel.x + 12), f32(panel.y + 36), f32(panel.w - 24), 18),
    c.elideText(detail, f32(panel.w - 24), 11),
    t.muted,
    11,
  );
  button(
    c,
    'placement-build',
    new Rect(f32(f32(panel.x + panel.w) - 156), f32(panel.y + 9), 68, 24),
    'Build',
    () => {
      openBuildMenu(this);
    },
    ButtonStyle.Quiet,
  );
  button(
    c,
    'placement-cancel',
    new Rect(f32(f32(panel.x + panel.w) - 82), f32(panel.y + 9), 70, 24),
    'Cancel',
    () => this.selectTool(Tool.Select),
    ButtonStyle.Quiet,
  );
}
