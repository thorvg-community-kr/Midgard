// The two things a new player must know, told on the screen until they have done them once (the user, 2026-12-02: "I'd
// like a quick tutorial-like hint added: hold the E key down (unit creation). And unit switching → other kinds of units
// can be summoned."). Shown whatever the guide cards' switch, since nothing else teaches them: a line on a small board
// just above Odin's menu at the foot, with a gilt chevron at what it speaks of. Each is told once and kept in
// `town.told`, so a load does not bring it back. Flat two tones, no glow; with reduced motion the chevron stands still.
import { Align, Rect, board, type Color, type Context } from '../../../../packages/native-ui/src';
import { project } from '../../../../packages/engine/src/geometry';
import { isSprout, sproutCount } from '../../../../packages/engine/src/sprouts';
import { unitTypeOf } from '../../../../packages/engine/src/unit-types';
import { palette } from '../../../../packages/content/src/midgard-palette';
import type { GameCommandApp } from './game-commands';
import { choosableTypes } from './odin-perk-hud';
import { nearestLifeTree } from './placement-mode';
import { drawerRules, formationShown, menuShown, toolInHand } from './odin-drawer';
import { formationOpen } from './formation-tool';
import { lastArc } from './odin-arc';
import { keysShown } from './key-words';
import { footWindowTop, noteWindow } from './panel-places';
import { noticeStrip } from './notice-toast';

/** What each hint keeps in `town.told` once done. */
export const hintTold = { life: 'hint:give-life', formation: 'hint:formation', kind: 'hint:switch-kind' } as const;
export const hintRules = {
  /** The chevron's size, how far it bobs and how long a bob takes. */
  chevron: 18,
  bob: 4,
  beat: 1.2,
  /** Above a tree's foot, in world pixels, where the chevron at it stands. */
  treeTop: 64,
};
/** Marks the switch of kind as done; called where the kind is chosen. */
export function kindSwitched(town: GameCommandApp['town']): void {
  if (!town.told.includes(hintTold.kind)) town.told.push(hintTold.kind);
}
/** Marks the first stroke of a formation as drawn; called where a stroke is added (`formation-tool.ts`). */
export function formationDrawn(town: GameCommandApp['town']): void {
  if (!town.told.includes(hintTold.formation)) town.told.push(hintTold.formation);
}
/** A gilt chevron pointing down with its tip at `x`, `y`. */
function chevron(c: Context, x: number, y: number, size: number): void {
  const gilt = palette.gilt,
    lit: Color = { r: gilt.lit[0], g: gilt.lit[1], b: gilt.lit[2], a: 255 },
    shade: Color = { r: gilt.shade[0], g: gilt.shade[1], b: gilt.shade[2], a: 255 },
    w = size,
    h = size * 0.7,
    t = size * 0.32;
  c.paint(JSON.stringify(['hint-chevron', Math.round(x), Math.round(y), size]), () => {
    const scene = new c.tvg.Scene(),
      v = (dy: number, color: Color) => {
        const shape = new c.tvg.Shape()
          .moveTo(x - w / 2, y - h + dy)
          .lineTo(x, y + dy)
          .lineTo(x + w / 2, y - h + dy)
          .lineTo(x + w / 2, y - h - t + dy)
          .lineTo(x, y - t + dy)
          .lineTo(x - w / 2, y - h - t + dy)
          .close()
          .fill(color.r, color.g, color.b, color.a);
        scene.add(shape);
        shape.dispose();
      };
    v(2, shade);
    v(0, lit);
    return scene;
  });
}
/**
 * The line on its card, centred on `middle` with its foot at `bottom`; its rect, for the notices to stack above. The
 * card is the notices' shape (`notice-toast.ts`: as tall, a mark at the left, the words after it) on the windows' blue,
 * its mark a gilt stud, so a hint reads as the same family as a notice and as something to do.
 */
function strip(app: GameCommandApp, words: string, middle: number, bottom: number): Rect {
  const c = app.context,
    t = app.theme,
    // Under 14 pixels the bold face stays the reading face, not the capitals of the titles.
    size = 13,
    h = app.touchMode ? 34 : noticeStrip,
    w = Math.min(app.viewWidth - 16, Math.ceil(c.textWidth(words, size, true)) + 50),
    x = Math.round(Math.max(8, Math.min(app.viewWidth - 8 - w, middle - w / 2))),
    r = new Rect(x, Math.round(bottom - h), w, h);
  board(c, r, { cut: 5 });
  hintStud(c, r.x + 18, r.y + r.h / 2);
  c.text(new Rect(r.x + 32, r.y, r.w - 42, r.h), c.elideText(words, w - 44, size, true), t.text, size, true, Align.Start);
  return r;
}
/** The hint's mark: a small gilt diamond, two flat tones. */
function hintStud(c: Context, x: number, y: number): void {
  const gilt = palette.gilt;
  c.paint(JSON.stringify(['hint-stud', Math.round(x), Math.round(y)]), () => {
    const scene = new c.tvg.Scene(),
      piece = (dy: number, tone: readonly number[]) => {
        const shape = new c.tvg.Shape()
          .moveTo(x, y - 5 + dy)
          .lineTo(x + 5, y + dy)
          .lineTo(x, y + 5 + dy)
          .lineTo(x - 5, y + dy)
          .close()
          .fill(tone[0], tone[1], tone[2], 255);
        scene.add(shape);
        shape.dispose();
      };
    piece(1, gilt.shade);
    piece(0, gilt.lit);
    return scene;
  });
}
/**
 * Once a frame, after Odin's menu: the one hint due, if any, in this order: give life; then, once a fighter stands and
 * Formation is in the menu, draw a formation (the user, 2026-12-02: "a tutorial for Formation in a similar way"); then
 * choose another kind. Each stands over what stands at the foot (the menu, the formation's bar, a window there).
 */
export function firstHints(app: GameCommandApp): void {
  const town = app.town,
    c = app.context,
    told = (key: string) => town.told.includes(key);
  noteWindow(app, 'hint', null);
  if (toolInHand(app)) return;
  if (sproutCount(town) > 0 && !told(hintTold.life)) town.told.push(hintTold.life);
  const bob = app.theme.reducedMotion ? 0 : Math.abs(Math.sin((Math.PI * c.time()) / hintRules.beat)) * hintRules.bob,
    // Over what stands at the foot; the menu's own rect already keeps its gap above the board.
    bottom = (footWindowTop(app, app.viewHeight) ?? app.viewHeight) - 6,
    show = (words: string, middle: number, foot = bottom): Rect => {
      const r = strip(app, words, middle, foot);
      noteWindow(app, 'hint', new Rect(r.x, r.y - drawerRules.above, r.w, app.viewHeight - r.y + drawerRules.above));
      return r;
    },
    keys = keysShown(app),
    arc = lastArc(app);
  if (!told(hintTold.life)) {
    // Mashing is the way (the user, 2026-12-02: "tap-tap-tap mashing creates units").
    const r = show(keys ? 'Tap Shift again and again to give the nearest tree life' : 'Tap a tree again and again to give it life', app.viewWidth / 2);
    const tree = nearestLifeTree(town);
    if (tree) {
      const at = app.camera.toScreen(project(tree.at.x, tree.at.y, hintRules.treeTop), app.viewWidth, app.viewHeight);
      if (at.x > 0 && at.x < app.viewWidth && at.y > 0 && at.y < r.y) chevron(c, at.x, at.y - bob, hintRules.chevron);
    }
    return;
  }
  const fighters = town.folk.some((p) => isSprout(p) && p.health > 0 && unitTypeOf(p) !== 'worker');
  if (!told(hintTold.formation) && fighters && formationShown(town)) {
    if (formationOpen(town)) {
      show(keys ? 'Drag on the ground to draw where they stand' : 'Drag a finger on the ground to draw where they stand', app.viewWidth / 2);
      return;
    }
    const button = arc?.track;
    if (button && button.w > 0 && menuShown(app)) {
      const middle = button.x + button.w / 2;
      show(keys ? 'Press F and draw a line for your fighters' : 'Tap Formation and draw a line for your fighters', middle, bottom - hintRules.chevron);
      chevron(c, middle, button.y - 3 - bob, hintRules.chevron);
      return;
    }
    if (app.touchMode) {
      show('Tap Formation and draw a line for your fighters', app.viewWidth / 2);
      return;
    }
  }
  const kinds = arc?.kinds ?? [];
  if (told(hintTold.kind) || choosableTypes(town).length < 2 || !kinds.length || !menuShown(app)) return;
  // The fighter's tile, the second: its cost stands on its top edge, so the chevron stands over that.
  const tile = kinds[1] ?? kinds[0],
    middle = tile.x + tile.w / 2;
  show(keys ? 'Choose Fighter: 2' : 'Tap Fighter', middle, bottom - hintRules.chevron);
  chevron(c, middle, tile.y - 9 - bob, hintRules.chevron);
}
