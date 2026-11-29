import { Rect, Align, tag as paperTag, type Context, type Color } from '../../../../packages/native-ui/src';
import { attackDungeon } from './dungeon-attack';
import { translate } from '../../../../packages/localization/src/index';
import { Tool, toolStructure } from '../../../../packages/engine/src/game-tools';
import {
  toolAvailable,
  GoalKind,
  scoutPoint,
  unsourcedMaterial,
  type SettlementGoal,
} from '../../../../packages/engine/src/settlement-progression';
import { Structure, Product, structureSpec } from '../../../../packages/engine/src/building-catalog';
import type { Building } from '../../../../packages/engine/src/town-models';
import { Activity, Role } from '../../../../packages/engine/src/person';
import { distance, project } from '../../../../packages/engine/src/geometry';
import { f32 } from '../../../../packages/engine/src/numeric';
import { canControl, isPlayerBuilding } from '../../../../packages/engine/src/faction';
import type { Town } from '../../../../packages/engine/src/town';
import { Boon, boon, boonOfWorld, boonName, boonText, boonsHeld } from '../../../../packages/engine/src/gate-boons';
import { gateSealed, sealable } from '../../../../packages/engine/src/gate-seals';
import { gateActive } from '../../../../packages/engine/src/gate-progression';
import { dungeonAttackProblem } from '../../../../packages/engine/src/dungeon-siege';
import { DungeonKind } from '../../../../packages/engine/src/world-types';
import { DockView } from './game-app-state';
import type { GameHudApp } from './game-hud-contract';
import { buildMenuGroups, toolName, toolRequirements } from './build-menu-tools';
import { announceSet, announceUnlock } from './game-guide';
import { setOf, type BuildingSet } from '../../../../packages/engine/src/building-sets';
import { Cue, Sound } from '../../../../packages/native-audio/src/sound-types';

/** Breaks translated text into at most `lines` rows that fit `width`. */
export function wrapText(context: Context, text: string, width: number, size: number, lines = 3): string[] {
  // Translate before breaking: a line of a sentence is not a phrase the tables know.
  text = translate(text);
  const rows: string[] = [];
  let row = '',
    word = '';
  const flush = () => {
    const candidate = row ? `${row} ${word}` : word;
    if (row && context.textWidth(candidate, size) > width) {
      rows.push(row);
      row = word;
    } else row = candidate;
    word = '';
  };
  for (const c of text) {
    if (c === ' ') flush();
    else word = `${word}${c}`;
  }
  flush();
  if (row) rows.push(row);
  return rows.slice(0, lines);
}

// Unlocks: a toast once per newly available building and a "new" mark until the player has seen it.
const menuTools = (): Tool[] => buildMenuGroups.flatMap((group) => group.tools);
/** Call once per HUD frame. A new or loaded town is read silently. */
export function trackUnlocks(app: GameHudApp): void {
  const town = app.town;
  if (app.unlockTown !== town) {
    app.unlockTown = town;
    app.unlockKnown = new Set(menuTools().filter((tool) => toolAvailable(town, tool)));
    app.unlockFresh.clear();
    app.unlockViewed.clear();
    return;
  }
  // Each new building is announced by a card of its own; with cards switched off, one notice names them all.
  const told: string[] = [],
    sets = new Set<BuildingSet>();
  let opened = 0;
  for (const tool of menuTools())
    if (!app.unlockKnown.has(tool) && toolAvailable(town, tool)) {
      app.unlockKnown.add(tool);
      app.unlockFresh.add(tool);
      ++opened;
      // What a set brings is named once, with its set.
      const set = setOf(toolStructure(tool) ?? Structure.Count);
      if (set) sets.add(set);
      else if (!announceUnlock(app, tool, toolName(tool))) told.push(toolName(tool));
    }
  for (const set of sets) {
    const members = set.structures.map((kind) => structureSpec(kind).name);
    if (!announceSet(app, set.name, members)) town.notify(`Opened: ${set.name}: ${members.join(', ')}`);
  }
  if (told.length) town.notify('Unlocked: ' + told.join(', '));
  if (opened && app.cues.length < 32) app.cues.push(new Sound(Cue.Discover, 0.5, 0));
  // A kind the settlement already has a site or building of is no longer new, however it got there.
  if (app.unlockFresh.size) {
    const owned = new Set(town.buildings().filter(isPlayerBuilding).map((b) => b.kind));
    for (const tool of [...app.unlockFresh]) {
      const kind = toolStructure(tool);
      if (kind !== undefined && owned.has(kind)) {
        app.unlockFresh.delete(tool);
        app.unlockViewed.delete(tool);
      }
    }
  }
  if (app.dockView !== DockView.Build) noteBuildPage(app, []);
}
/** The build menu shows `shown` now: new tools seen on a page the player has left lose their mark. */
export function noteBuildPage(app: GameHudApp, shown: readonly Tool[]): void {
  for (const tool of [...app.unlockViewed])
    if (!shown.includes(tool)) {
      app.unlockViewed.delete(tool);
      app.unlockFresh.delete(tool);
    }
  for (const tool of shown) if (app.unlockFresh.has(tool)) app.unlockViewed.add(tool);
}
export const freshGroup = (app: GameHudApp, tools: readonly Tool[]): boolean =>
  tools.some((tool) => app.unlockFresh.has(tool));
/** A "New" tag in a build card's corner, or a dot on a group button. */
export function freshMark(app: GameHudApp, bounds: Rect, tag: boolean): void {
  const c = app.context,
    t = app.theme;
  if (!tag) {
    c.rect(new Rect(f32(f32(bounds.x + bounds.w) - 11), f32(bounds.y + 4), 7, 7), t.danger, 3.5);
    return;
  }
  const w = f32(c.textWidth('New', 8, true) + 8),
    r = new Rect(f32(f32(bounds.x + bounds.w) - w - 3), f32(bounds.y + 3), w, 12);
  c.rect(r, t.danger, 6);
  c.text(r, 'New', t.accentText, 8, true, Align.Center);
}
// Quests: one useful action per goal, or none.
export interface QuestAction {
  label: string;
  run: () => void;
}
const gateDeeds = new Set(['guardiansSlain', 'partiesLed', 'largestParty', 'monstersSlain', 'floors', 'seals']);
const toolOf = (kind: Structure): Tool | undefined => {
  for (let tool = 0; tool < Tool.Count; tool++) if (toolStructure(tool) === kind) return tool;
  return undefined;
};
function look(app: GameHudApp, x: number, y: number): void {
  const p = project(x, y);
  app.camera.x = p.x;
  app.camera.y = p.y;
}
function siteAction(app: GameHudApp, site: Building): QuestAction {
  return {
    label: 'Building location',
    run: () => {
      app.selectBuilding(site.id);
      look(app, site.center.x, site.center.y);
    },
  };
}
/** Tree children need room: the answer is housing. */
function populationAction(app: GameHudApp): QuestAction | null {
  return toolAvailable(app.town, Tool.Tent) ? { label: 'Build housing', run: () => app.selectTool(Tool.Tent) } : null;
}
/**
 * Places `tool`, or, while it is still locked, leads to the first thing it waits for: the building that must
 * stand first (and what that one waits for in turn), a road, or more residents. A locked building is not in
 * the build menu, so this is how the player gets to it.
 */
function placeAction(app: GameHudApp, tool: Tool, depth = 0): QuestAction | null {
  const town = app.town,
    missing = toolRequirements(town, tool).find((need) => !need.done);
  if (!missing) return { label: 'Place ' + toolName(tool), run: () => app.selectTool(tool) };
  if (depth > 4) return null;
  if (missing.facility !== undefined) {
    const kind = missing.facility,
      site = town.buildings().find((b) => b.kind === kind && !b.built() && isPlayerBuilding(b)),
      next = toolOf(kind);
    return site ? siteAction(app, site) : next === undefined ? null : placeAction(app, next, depth + 1);
  }
  if (missing.road)
    return toolAvailable(town, Tool.Road) ? { label: 'Draw a road', run: () => app.selectTool(Tool.Road) } : null;
  if (missing.residents) return populationAction(app);
  // What a building set waits for is Odin's choice, which comes by itself at a level gained.
  return null;
}
/** What a building or tool still waits for, as one line for the quest panel; '' when it can be placed. */
export function lockedLine(town: Town, tool: Tool): string {
  const missing = toolRequirements(town, tool).filter((need) => !need.done);
  return missing.length ? 'Locked: ' + missing.map((need) => need.text).join(' · ') : '';
}
/** The tool that places `kind`, if the build menu has one. */
export const buildingTool = (kind: Structure): Tool | undefined => toolOf(kind);
/** Orders an assault on a discovered dungeon and brings it into view. */
export function jumpToGate(app: GameHudApp): void {
  const town = app.town,
    from = town.camp()?.center ?? town.map().camp();
  let best = -1,
    nearest = Infinity, bestPriority = -1;
  town
    .map()
    .dungeons()
    .forEach((site, index) => {
      const gap = Math.hypot(site.origin.x + 1 - from.x, site.origin.y + 1 - from.y);
      if (!site.discovered || !sealable(site) || gateSealed(town, index)) return;
      // Prefer a dungeon the party can strike, then one that is sending raiders.
      const priority = dungeonAttackProblem(town, index) ? 0 : gateActive(town, index) ? 2 : 1;
      if (priority < bestPriority || (priority === bestPriority && gap >= nearest)) return;
      bestPriority = priority;
      best = index;
      nearest = gap;
    });
  if (best < 0) {
    app.status = 'Explore to discover a gate';
    return;
  }
  const site = town.map().dungeons()[best];
  look(app, f32(site.origin.x + 1), f32(site.origin.y + 1));
  app.selectTool(Tool.Select);
  attackDungeon(app, best);
}
/** A deed done at a building: build it, then open it. */
function stationAction(app: GameHudApp, goal: SettlementGoal): QuestAction | null {
  const camp = app.town.camp(),
    kind = goal.building,
    bench = camp
      ? (app.town.buildings().filter((b) => b.kind === kind && b.built() && isPlayerBuilding(b))
          .sort((a, b) => distance(a.center, camp.center) - distance(b.center, camp.center) || a.id - b.id)[0] ?? null)
      : null;
  if (!bench) {
    const site = app.town
      .buildings()
      .find((b) => b.kind === kind && !b.built() && isPlayerBuilding(b));
    if (site) return siteAction(app, site);
    const tool = toolOf(kind);
    return app.town.camp() && tool !== undefined ? placeAction(app, tool) : placeAction(app, Tool.Camp);
  }
  return {
    label: `Open the ${structureSpec(kind).name.toLowerCase()}`,
    run: () => {
      app.selectBuilding(bench.id);
      look(app, bench.center.x, bench.center.y);
    },
  };
}
/** Sends the selected resident, or the nearest idle one, onto unexplored ground near the camp. */
export function scout(app: GameHudApp): void {
  const town = app.town,
    camp = town.camp(),
    able = town.people().filter((p) => p.role === Role.Resident && canControl(p)),
    from = camp?.center ?? able[0]?.position;
  if (!from) return;
  const p =
    able
      .slice()
      .sort(
        (a, b) =>
          Number(a.task !== Activity.Idle) - Number(b.task !== Activity.Idle) ||
          distance(a.position, from) - distance(b.position, from),
      )[0],
    at = p ? scoutPoint(town, p.position) : null;
  if (!p || !at) {
    app.status = 'Nothing left to explore nearby';
    return;
  }
  town.orderMove([p.id], at);
  look(app, at.x, at.y);
}
export function questAction(app: GameHudApp, goal: SettlementGoal): QuestAction | null {
  const town = app.town;
  switch (goal.kind) {
    case GoalKind.Building: {
      const site = town.buildings().find((b) => b.kind === goal.building && !b.built() && isPlayerBuilding(b));
      const lacking = site ? unsourcedMaterial(town, site) : null;
      if (site && lacking !== null)
        return { label: lacking === Product.Stone ? 'Scout for stone' : 'Scout for trees', run: () => scout(app) };
      if (site) return siteAction(app, site);
      const tool = toolOf(goal.building);
      return tool === undefined ? null : placeAction(app, tool);
    }
    case GoalKind.Road:
      return toolAvailable(town, Tool.Road)
        ? { label: 'Draw a road', run: () => app.selectTool(Tool.Road) }
        : placeAction(app, Tool.Road);
    // A deed done at a station: build it, then open it.
    case GoalKind.Told:
      return goal.building === Structure.Count ? null : stationAction(app, goal);
    case GoalKind.Population:
      return populationAction(app);
    case GoalKind.Seal:
      return { label: 'Attack dungeon', run: () => jumpToGate(app) };
    case GoalKind.Deed:
      if (gateDeeds.has(goal.deed)) return { label: 'Attack dungeon', run: () => jumpToGate(app) };
      return null;
    default:
      return null;
  }
}
/** Boons held, for a hover list beside the gates counter. */
export function boonTip(app: GameHudApp, anchor: Rect): void {
  const held = boonsHeld(app.town);
  const c = app.context,
    t = app.theme;
  c.deferOverlay(
    (area) => {
      const lines = held.map((b) => `${boonName(b)}: ${boonText(b)}`),
        w = Math.min(f32(area.w - 8), 320),
        top = held.length ? 23 : 0,
        h = f32(28 + top + 17 * lines.length),
        box = new Rect(
          Math.max(f32(area.x + 4), Math.min(f32(anchor.x + anchor.w - w), f32(f32(area.x + area.w) - w - 4))),
          f32(anchor.y + anchor.h + 4),
          w,
          h,
        );
      paperTag(c, box);
      c.text(new Rect(f32(box.x + 10), f32(box.y + 6), f32(w - 20), 16), 'Places where Ymir’s thought lingers.', t.ink, 10);
      if (held.length)
        c.text(new Rect(f32(box.x + 10), f32(box.y + 5 + top), f32(w - 20), 16), 'Boons of the purified places', t.inkAccent, 10, true);
      lines.forEach((line, i) =>
        c.text(
          new Rect(f32(box.x + 10), f32(box.y + 23 + top + 17 * i), f32(w - 20), 16),
          c.elideText(line, f32(w - 20), 10),
          t.ink,
          10,
        ),
      );
    },
    'quest-boons',
    1,
  );
}

// Inspector sections for the market, mage tower, runestone, watchtower, training yard and gates.
export interface InspectorRows {
  rows: (() => void)[];
  left: number;
  inner: number;
  top: number;
  y: number;
  /** Last available row coordinate above the inspector footer, in panel space. */
  bottom?: number;
}
function textLine(app: GameHudApp, out: InspectorRows, text: string, color: Color, size = 12, bold = false): void {
  const at = out.y,
    { left, inner, top } = out,
    c = app.context;
  out.rows.push(() =>
    c.text(new Rect(left, f32(top + at), inner, f32(size + 8)), c.elideText(text, inner, size, bold), color, size, bold),
  );
  out.y = f32(out.y + f32(size + 9));
}
function wrappedLines(app: GameHudApp, out: InspectorRows, text: string, color: Color, size = 12, lines = 3): void {
  for (const line of wrapText(app.context, text, out.inner, size, lines)) textLine(app, out, line, color, size);
}
function gateRows(app: GameHudApp, gate: number, out: InspectorRows): void {
  const t = app.theme,
    town = app.town,
    site = town.map().dungeons()[gate];
  if (!site || site.kind === DungeonKind.Return || !sealable(site)) return;
  const gift = boonOfWorld(town.map().destination(site)),
    held = boon(town, gift);
  out.y = f32(out.y + 4);
  textLine(
    app,
    out,
    held ? `Boon held: ${boonName(gift)}` : `Purifying grants the boon of ${boonName(gift)}`,
    held ? t.success : t.accent,
    12,
    true,
  );
  wrappedLines(app, out, boonText(gift), t.muted, 11, 2);
  const others = boonsHeld(town).filter((b) => b !== gift);
  if (others.length) textLine(app, out, 'Also held: ' + others.map(boonName).join(', '), t.muted, 11);
}
/** Adds the rows of the newer building and gate systems to the inspector; `out.y` advances. */
export function progressInspector(app: GameHudApp, building: Building | null, gate: number, out: InspectorRows): void {
  if (!building) {
    if (gate >= 0) gateRows(app, gate, out);
    return;
  }
  if (!building.built()) {
    const lacking = isPlayerBuilding(building) ? unsourcedMaterial(app.town, building) : null;
    if (lacking === null) return;
    out.y = f32(out.y + 4);
    textLine(app, out, lacking === Product.Stone ? 'No rock in sight' : 'No trees in sight', app.theme.danger, 12, true);
    return;
  }
  if (building.kind === Structure.Watchtower && boon(app.town, Boon.Bulwark))
    textLine(app, out, 'Bulwark: its arrows strike harder', app.theme.accent, 11);
}
