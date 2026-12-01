// The two things a new player must know, told on the screen until they have done them once (the user, 2026-12-02: "I'd
// like a quick tutorial-like hint added: hold the E key down (unit creation). And unit switching → other kinds of units
// can be summoned."). Shown whatever the guide cards' switch, since nothing else teaches them: a line on a small board
// just above Odin's menu at the foot, with a gilt chevron at what it speaks of. Each is told once and kept in
// `town.told`, so a load does not bring it back. Flat two tones, no glow; with reduced motion the chevron stands still.
import { Align, Rect, board, type Color, type Context } from '../../../../packages/native-ui/src';
import { project } from '../../../../packages/engine/src/geometry';
import { sproutCount } from '../../../../packages/engine/src/sprouts';
import { palette } from '../../../../packages/content/src/midgard-palette';
import type { GameCommandApp } from './game-commands';
import { choosableTypes } from './odin-perk-hud';
import { nearestLifeTree } from './placement-mode';
import { drawerRules, drawerTop } from './odin-drawer';
import { lastArc } from './odin-arc';
import { keysShown } from './key-words';
import { noteWindow } from './panel-places';

/** What each hint keeps in `town.told` once done. */
export const hintTold = { life: 'hint:give-life', kind: 'hint:switch-kind' } as const;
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
/** The line on its board, centred on `middle` with its foot at `bottom`; its rect, for the notices to stack above. */
function strip(app: GameCommandApp, words: string, middle: number, bottom: number): Rect {
  const c = app.context,
    t = app.theme,
    size = app.touchMode ? 15 : 14,
    h = app.touchMode ? 34 : 30,
    w = Math.ceil(c.textWidth(words, size, true)) + 32,
    x = Math.round(Math.max(8, Math.min(app.viewWidth - 8 - w, middle - w / 2))),
    r = new Rect(x, Math.round(bottom - h), w, h);
  board(c, r);
  c.text(r, words, t.text, size, true, Align.Center);
  return r;
}
/** Once a frame, after Odin's menu: the hint due, if any. */
export function firstHints(app: GameCommandApp): void {
  const town = app.town,
    c = app.context;
  noteWindow(app, 'hint', null);
  if (sproutCount(town) > 0 && !town.told.includes(hintTold.life)) town.told.push(hintTold.life);
  const bob = app.theme.reducedMotion ? 0 : Math.abs(Math.sin((Math.PI * c.time()) / hintRules.beat)) * hintRules.bob,
    // Over the menu, with the gap the notices keep (on touch over the drawer's handle).
    bottom = drawerTop(app as never) - drawerRules.above;
  if (!town.told.includes(hintTold.life)) {
    const r = strip(app, keysShown(app) ? 'Hold E on a tree to give it life' : 'Hold a finger on a tree to give it life', app.viewWidth / 2, bottom);
    noteWindow(app, 'hint', new Rect(r.x, r.y - drawerRules.above, r.w, app.viewHeight - r.y + drawerRules.above));
    const tree = nearestLifeTree(town);
    if (tree) {
      const at = app.camera.toScreen(project(tree.at.x, tree.at.y, hintRules.treeTop), app.viewWidth, app.viewHeight);
      if (at.x > 0 && at.x < app.viewWidth && at.y > 0 && at.y < r.y) chevron(c, at.x, at.y - bob, hintRules.chevron);
    }
    return;
  }
  const kinds = lastArc(app)?.kinds ?? [];
  if (town.told.includes(hintTold.kind) || choosableTypes(town).length < 2 || !kinds.length || !app.arcOpen) return;
  const left = kinds[0].x,
    right = kinds[kinds.length - 1].x + kinds[kinds.length - 1].w,
    top = kinds[0].y,
    above = drawerTop(app as never) - drawerRules.above - hintRules.chevron,
    r = strip(app, keysShown(app) ? `Choose another kind: 1–${kinds.length}` : 'Tap another kind', (left + right) / 2, above);
  noteWindow(app, 'hint', new Rect(r.x, r.y - drawerRules.above, r.w, app.viewHeight - r.y + drawerRules.above));
  chevron(c, (left + right) / 2, top - 3 - bob, hintRules.chevron);
}
