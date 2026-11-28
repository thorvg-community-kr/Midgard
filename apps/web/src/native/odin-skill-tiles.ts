// Odin's own skills on the dock of a tree-born game: one tile a skill with its glyph, a well that fills while it
// recovers, and the level that opens one still closed. The keys 1, 2 and 3 use them.
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import {
  castOdinSkill,
  odinSkillSeen,
  odinSkillViews,
  odinSkillsPlayed,
  type OdinSkillId,
  type OdinSkillView,
} from '../../../../packages/engine/src/odin-skills';
import { Align, button, ButtonStyle, Rect, well } from '../../../../packages/native-ui/src';
import { Cue } from '../../../../packages/native-audio/src/sound-types';
import type { GameCommandApp } from './game-commands';
import { tooltip } from './game-combat-hud';
import { hudGlyph, type HudGlyph } from './hud-glyphs';
import { cursorGround } from './skill-commands';

/** The word under each tile; the full names stand in the tooltip and over Odin when he uses one. */
const short: Record<OdinSkillId, string> = { gungnir: 'Gungnir', call: 'Call', roots: 'Roots' };
const glyphs: Record<OdinSkillId, HudGlyph> = { gungnir: 'spear', call: 'horn', roots: 'roots' };
const nothing: Record<OdinSkillId, string> = {
  gungnir: 'Gungnir: no enemy in reach',
  call: '',
  roots: 'Roots: no enemy in reach',
};

/** Uses the skill in `slot` (0, 1, 2). False in a game of residents, where the keys are the band's. */
export function useOdinSkill(app: GameCommandApp, slot: number): boolean {
  const town = app.town;
  if (!odinSkillsPlayed(town)) return false;
  const view = odinSkillViews(town)[slot];
  if (!view) return true;
  if (view.locked) app.status = `${short[view.id]} comes at level ${view.level}`;
  else if (!view.ready) app.status = `${short[view.id]} is ready in ${Math.ceil(view.remaining)} s`;
  // With a mouse the skill goes where the pointer is; by keys alone or on touch it aims itself.
  else if (castOdinSkill(town, view.id, app.touchMode ? undefined : cursorGround(app))) {
    app.status = '';
    app.cue(Cue.Order);
  } else app.status = odinOf(town)?.inside ? '' : nothing[view.id];
  return true;
}
/** Where the three tiles stand: left of the dock with a mouse, in a block over the Act button on touch. */
export function odinSkillTileBounds(app: Pick<GameCommandApp, 'touchMode'>, dock: Rect, w: number): Rect[] {
  if (!app.touchMode) return [0, 1, 2].map((slot) => new Rect(dock.x - 3 * 46 - 4 + slot * 46, dock.y + 8, 40, 40));
  // A block as wide as the Act button, right over it: two tiles nearest the thumb and the third above them. It
  // keeps clear of the notices beside the button and leaves the ground at Odin's side free to tap.
  const left = w - 96,
    top = dock.y - 96 - 8 - 46;
  return [new Rect(left, top, 40, 46), new Rect(left + 44, top, 40, 46), new Rect(left + 44, top - 50, 40, 46)];
}
function tile(app: GameCommandApp, view: OdinSkillView, r: Rect): void {
  const c = app.context,
    t = app.theme,
    touch = app.touchMode,
    id = 'odin/skill-' + view.id,
    usable = view.ready,
    s = button(c, id, r, '', () => useOdinSkill(app, view.slot), view.fresh && usable ? ButtonStyle.Primary : usable ? ButtonStyle.Default : ButtonStyle.Quiet),
    lift = usable ? (s.lift ?? 0) : 0,
    color = view.fresh && usable ? t.accentText : view.locked ? t.muted : t.text,
    face = new Rect(r.x + 3, r.y + 3, r.w - 6, r.h - 6);
  if (!usable) {
    // Closed or recovering: the tile is a well; recovering, it fills from the floor up.
    well(c, face);
    if (!view.locked) {
      const share = 1 - view.remaining / view.cooldown,
        height = Math.round((face.h - 2) * Math.max(0, Math.min(1, share)));
      if (height > 0) c.rect(new Rect(face.x + 1, face.y + face.h - 1 - height, face.w - 2, height), { ...t.accent, a: 120 }, 1);
    }
  }
  hudGlyph(c, glyphs[view.id], r.x + r.w / 2, r.y + r.h / 2 - 6 + lift, color, touch ? 0.95 : 0.75);
  c.text(
    new Rect(r.x + 1, r.y + r.h - 17 + lift, r.w - 2, 15),
    view.locked ? `Lv ${view.level}` : short[view.id],
    color,
    touch ? 9 : 10,
    true,
    Align.Center,
  );
  if (!touch) c.text(new Rect(r.x + 4, r.y + 2 + lift, 12, 12), String(view.slot + 1), color, 9, true);
  // Newly opened: the same dot a new building's group carries.
  if (view.fresh) c.rect(new Rect(r.x + r.w - 11, r.y + 4, 7, 7), t.danger, 3.5);
  if (s.hovered) odinSkillSeen(app.town, view.id);
  tooltip(c, id, s.hovered, [
    view.name,
    view.description,
    ...(view.locked ? [`Opens when Odin reaches level ${view.level}`] : []),
  ]);
}
/** Draws Odin's skill tiles beside `dock`. False in a game of residents, whose dock shows the band's skills. */
export function odinSkillTiles(app: GameCommandApp, dock: Rect, w: number): boolean {
  if (!odinSkillsPlayed(app.town)) return false;
  const views = odinSkillViews(app.town),
    bounds = odinSkillTileBounds(app, dock, w);
  views.forEach((view, slot) => tile(app, view, bounds[slot]));
  return true;
}
