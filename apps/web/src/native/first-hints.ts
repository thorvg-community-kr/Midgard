// The two things a new player must know, told on the screen until they have done them once (the user, 2026-12-02: "I'd
// like a quick tutorial-like hint added: hold the E key down (unit creation). And unit switching → other kinds of units
// can be summoned."). Shown whatever the guide cards' switch, since nothing else teaches them: a line on a small board
// just above Odin's menu at the foot, with a gilt arrow at what it speaks of and the key or the touch to use on a paper
// chip behind it (the user, 2026-12-04: "on the tree a 'Tap' arrow"). A tree out of view is pointed at from the edge of
// the screen. Each is told once and kept in `town.told`, so a load does not bring it back. Flat two tones, no glow;
// with reduced motion the arrow stands still. In the first night they go in order: give life (and the first child's
// moment, `first-life-moment.ts`), build a tent, choose Fighter, draw a formation.
import { Align, Rect, board, tag, type Color, type Context } from '../../../../packages/native-ui/src';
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
import { birthShort } from '../../../../packages/engine/src/fighter-births';
import { homeUpgradeRules } from '../../../../packages/engine/src/home-upgrade';
import { topBand } from './game-windows';
import { firstLifeCard, firstLifeShowing } from './first-life-moment';
import { wrapText } from './game-combat-hud';

/** What each hint keeps in `town.told` once done. */
export const hintTold = { life: 'hint:give-life', tent: 'hint:tent', formation: 'hint:formation', kind: 'hint:switch-kind' } as const;
export const hintRules = {
  /** The chevron's size, how far it bobs and how long a bob takes. */
  chevron: 18,
  bob: 4,
  beat: 1.2,
  /** Above a tree's foot, in world pixels, where the chevron at it stands. */
  treeTop: 64,
  /** A tree out of view is pointed at from this far inside the screen's edge. */
  edge: 34,
  /** How far above the top a crown may rise and still be pointed at over its tree, in screen pixels. */
  crown: 160,
};
/** Marks the switch of kind as done; called where the kind is chosen. */
export function kindSwitched(town: GameCommandApp['town']): void {
  if (!town.told.includes(hintTold.kind)) town.told.push(hintTold.kind);
}
/** Marks the first stroke of a formation as drawn; called where a stroke is added (`formation-tool.ts`). */
export function formationDrawn(town: GameCommandApp['town']): void {
  if (!town.told.includes(hintTold.formation)) town.told.push(hintTold.formation);
}
/** A gilt chevron with its tip at `x`, `y`, pointing along `angle` (screen radians; down is a quarter turn). */
function chevron(c: Context, x: number, y: number, size: number, angle = Math.PI / 2): void {
  const gilt = palette.gilt,
    lit: Color = { r: gilt.lit[0], g: gilt.lit[1], b: gilt.lit[2], a: 255 },
    shade: Color = { r: gilt.shade[0], g: gilt.shade[1], b: gilt.shade[2], a: 255 },
    w = size,
    h = size * 0.7,
    t = size * 0.32,
    ux = Math.cos(angle),
    uy = Math.sin(angle),
    // Across the way it points, and the outline in that frame: (across, along) with the tip at the origin.
    vx = uy,
    vy = -ux,
    outline: [number, number][] = [[-w / 2, -h], [0, 0], [w / 2, -h], [w / 2, -h - t], [0, -t], [-w / 2, -h - t]];
  c.paint(JSON.stringify(['hint-chevron', Math.round(x), Math.round(y), size, Math.round(angle * 100)]), () => {
    const scene = new c.tvg.Scene(),
      v = (dy: number, color: Color) => {
        const shape = new c.tvg.Shape();
        outline.forEach(([across, along], i) => {
          const px = x + across * vx + along * ux, py = y + dy + across * vy + along * uy;
          if (i) shape.lineTo(px, py);
          else shape.moveTo(px, py);
        });
        shape.close().fill(color.r, color.g, color.b, color.a);
        scene.add(shape);
        shape.dispose();
      };
    v(2, shade);
    v(0, lit);
    return scene;
  });
}
/**
 * What points at a thing: the gilt chevron with its tip at `x`, `y` and, behind it, a paper chip naming the key or the
 * touch ("Shift", "Tap"). `angle` is the way it points; it bobs along it.
 */
function pointer(app: GameCommandApp, x: number, y: number, label: string, bob: number, angle = Math.PI / 2): void {
  const c = app.context,
    size = hintRules.chevron,
    ux = Math.cos(angle),
    uy = Math.sin(angle),
    tx = x - ux * bob,
    ty = y - uy * bob;
  chevron(c, tx, ty, size, angle);
  if (!label) return;
  const font = 12,
    w = Math.ceil(c.textWidth(label, font, true)) + 14,
    h = 20,
    // Behind the chevron, along the way back from its tip.
    back = size * 1.05 + 4 + Math.abs(ux) * (w / 2) + Math.abs(uy) * (h / 2),
    cx = tx - ux * back,
    cy = ty - uy * back,
    r = new Rect(Math.round(cx - w / 2), Math.round(cy - h / 2), w, h);
  tag(c, r, { cut: 3, lip: 2 });
  c.text(r, label, app.theme.ink, font, true, Align.Center);
}
/**
 * Points at a place in the world (screen `at`): over it when it is in view (`floor` the lowest it may stand), else from
 * the edge of the screen toward it.
 */
export function pointAtWorld(app: GameCommandApp, at: { x: number; y: number }, label: string, bob: number, floor: number): void {
  const top = topBand(app) + 8;
  // A crown that rises past the top while its foot stands in view is pointed at from just under the top.
  if (at.x > 12 && at.x < app.viewWidth - 12 && at.y > top - hintRules.crown && at.y < floor) {
    pointer(app, at.x, Math.max(at.y, top + 44), label, bob);
    return;
  }
  const m = hintRules.edge,
    cx = app.viewWidth / 2,
    cy = (top + floor) / 2,
    dx = at.x - cx,
    dy = at.y - cy,
    halfW = Math.max(1, cx - m),
    halfH = Math.max(1, (floor - top) / 2 - m),
    k = Math.min(halfW / Math.max(1e-3, Math.abs(dx)), halfH / Math.max(1e-3, Math.abs(dy)), 1);
  pointer(app, cx + dx * k, cy + dy * k, label, bob, Math.atan2(dy, dx));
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
    // On a narrow phone the line breaks onto a second line rather than being cut.
    rows = wrapText(c, words, app.viewWidth - 16 - 44, size, 2, true),
    h = Math.max(app.touchMode ? 34 : noticeStrip, rows.length * 16 + 12),
    w = Math.min(app.viewWidth - 16, Math.ceil(Math.max(...rows.map((row) => c.textWidth(row, size, true)))) + 50),
    x = Math.round(Math.max(8, Math.min(app.viewWidth - 8 - w, middle - w / 2))),
    r = new Rect(x, Math.round(bottom - h), w, h);
  board(c, r, { cut: 5 });
  hintStud(c, r.x + 18, r.y + r.h / 2);
  rows.forEach((row, i) =>
    c.text(new Rect(r.x + 32, r.y + (h - rows.length * 16) / 2 + i * 16, r.w - 42, 16), row, t.text, size, true, Align.Start));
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
  // The first child's card stands over everything of the hints; they wait for it.
  firstLifeCard(app);
  if (firstLifeShowing(town)) return;
  if (toolInHand(app)) return;
  if (sproutCount(town) > 0 && !told(hintTold.life)) town.told.push(hintTold.life);
  if (!told(hintTold.tent) && town.buildings().some((b) => homeUpgradeRules.steps.includes(b.kind))) town.told.push(hintTold.tent);
  const bob = app.theme.reducedMotion ? 0 : Math.abs(Math.sin((Math.PI * c.time()) / hintRules.beat)) * hintRules.bob,
    // Over what stands at the foot; the menu's own rect already keeps its gap above the board.
    bottom = (footWindowTop(app, app.viewHeight) ?? app.viewHeight) - 6,
    show = (words: string, middle: number, foot = bottom): Rect => {
      const r = strip(app, words, middle, foot);
      noteWindow(app, 'hint', new Rect(r.x, r.y - drawerRules.above, r.w, app.viewHeight - r.y + drawerRules.above));
      return r;
    },
    keys = keysShown(app),
    tap = keys ? '' : 'Tap',
    arc = lastArc(app);
  if (!told(hintTold.life)) {
    // Mashing is the way (the user, 2026-12-02: "tap-tap-tap mashing creates units").
    const r = show(keys ? 'Tap Shift again and again to give the nearest tree life' : 'Tap a tree again and again to give it life', app.viewWidth / 2);
    const tree = nearestLifeTree(town);
    if (tree) {
      const at = app.camera.toScreen(project(tree.at.x, tree.at.y, hintRules.treeTop), app.viewWidth, app.viewHeight);
      pointAtWorld(app, at, keys ? 'Shift' : 'Tap', bob, r.y - 8);
    }
    return;
  }
  if (!told(hintTold.tent)) {
    if (app.globalCard >= 0) {
      show(keys ? 'Choose the tent, then click open ground' : 'Choose the tent, then tap Place', app.viewWidth / 2);
      // The menu's tiles are laid after the hints: pointed at once they are all down.
      c.deferOverlay((_, controls) => {
        const tile = controls.find((k) => k.id === 'global/card-pick-Tent') ?? controls.find((k) => k.id === 'global/card-group-Housing');
        if (tile) pointer(app, tile.bounds.x + tile.bounds.w / 2, tile.bounds.y + 4, tap, bob);
      }, 'hint-tent');
      return;
    }
    const button = arc?.tiles.build;
    if (button && button.w > 0 && menuShown(app)) {
      const middle = button.x + button.w / 2;
      show(keys ? 'Press B and build a tent for more room' : 'Tap Build and build a tent for more room', middle, bottom - hintRules.chevron - 22);
      pointer(app, middle, button.y - 3, keys ? 'B' : 'Tap', bob);
      return;
    }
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
      show(keys ? 'Press F and draw a line for your fighters' : 'Tap Formation and draw a line for your fighters', middle, bottom - hintRules.chevron - 22);
      pointer(app, middle, button.y - 3, keys ? 'F' : 'Tap', bob);
      return;
    }
    if (app.touchMode) {
      show('Tap Formation and draw a line for your fighters', app.viewWidth / 2);
      return;
    }
  }
  const kinds = arc?.kinds ?? [];
  // Once a fighter can be paid for: until then the toggle would only say what the stores lack.
  if (told(hintTold.kind) || choosableTypes(town).length < 2 || !kinds.length || !menuShown(app) || birthShort(town, 1, 'fighter')) return;
  // The fighter's tile, the second: its cost stands on its top edge, so the chevron stands over that.
  const tile = kinds[1] ?? kinds[0],
    middle = tile.x + tile.w / 2;
  show(keys ? 'Choose Fighter: 2' : 'Tap Fighter', middle, bottom - hintRules.chevron - 22);
  pointer(app, middle, tile.y - 9, keys ? '2' : 'Tap', bob);
}
