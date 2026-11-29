import { Rect, Align, type Context, type Color } from '../../../../packages/native-ui/src';
import { translate } from '../../../../packages/localization/src/index';
import { Tool, toolStructure } from '../../../../packages/engine/src/game-tools';
import { toolAvailable, unsourcedMaterial } from '../../../../packages/engine/src/settlement-progression';
import { Structure, Product, structureSpec } from '../../../../packages/engine/src/building-catalog';
import type { Building } from '../../../../packages/engine/src/town-models';
import { f32 } from '../../../../packages/engine/src/numeric';
import { isPlayerBuilding } from '../../../../packages/engine/src/faction';
import { Boon, boon, boonOfWorld, boonName, boonText, boonsHeld } from '../../../../packages/engine/src/gate-boons';
import { sealable } from '../../../../packages/engine/src/gate-seals';
import { DungeonKind } from '../../../../packages/engine/src/world-types';
import { DockView } from './game-app-state';
import type { GameHudApp } from './game-hud-contract';
import { buildMenuGroups, toolName } from './build-menu-tools';
import { announceSet, announceUnlock } from './game-guide';
import { setForTool, setMembers, type BuildingSet } from '../../../../packages/engine/src/building-sets';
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
  // Each new building is a line in the Log; with cards switched off, one notice names them all.
  const told: string[] = [],
    sets = new Set<BuildingSet>();
  let opened = 0;
  for (const tool of menuTools())
    if (!app.unlockKnown.has(tool) && toolAvailable(town, tool)) {
      app.unlockKnown.add(tool);
      app.unlockFresh.add(tool);
      ++opened;
      // A group of buildings shares one Log line. A single tool keeps its own name.
      const set = setForTool(tool);
      if (set && set.tool !== tool) sets.add(set);
      else if (!announceUnlock(app, tool, toolName(tool))) told.push(toolName(tool));
    }
  for (const set of sets) {
    const members = setMembers(set);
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
