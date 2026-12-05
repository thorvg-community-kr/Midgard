// The one way of playing: the player is Odin. He walks by keys, by a held pointer or by a click; Act does what the
// thing in front of him calls for; Build opens the build menu; Formation places the fighters. On touch he walks only
// by the joystick under a thumb on open ground. His buttons stand in a menu at the foot of the screen (`odin-drawer.ts`):
// with a mouse always open while shown, shown and hidden by Q or a right click; on touch a drawer slid up and down by
// its handle. Give life is mashed: each press on the tree is one step (`holdLife`).
import { preparing, roundsOn } from '../../../../packages/engine/src/battle-state';
import { nearestLifeTree, panByKeys, panView, placing } from './placement-mode';
import { closeFormation, formationBar, formationKey, formationOpen, formationPointer, paintingNow, toggleFormation } from './formation-tool';
import type { CombatTown } from '../../../../packages/engine/src/town-monsters';
import { closeBuildMenu, openBuildMenu, toggleBuildMenu } from './build-window';
import { holdGiveLife, pressGiveLife } from '../../../../packages/engine/src/sprouts';
import { experiment } from '../../../../packages/engine/src/experiments';
import { mashes } from '../../../../packages/engine/src/odin-mash';
import { pickTypeByKey, unitTypeTiles } from './odin-perk-hud';
import { project, point, unproject, distance, type Point } from '../../../../packages/engine/src/geometry';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import { heldAtRim, rimNote, steerOdin, walkOdin } from '../../../../packages/engine/src/odin-player';
import { noteOdinInput } from '../../../../packages/engine/src/odin-on-his-own';
import {
  actInReach,
  actOn,
  actReach,
  actStill,
  opensWindow,
  performAct,
  type ActTarget,
  type OdinAct,
} from '../../../../packages/engine/src/odin-act';
import { Tool } from '../../../../packages/engine/src/game-tools';
import type { Town } from '../../../../packages/engine/src/town';
import { Align, Rect, tag, tone } from '../../../../packages/native-ui/src';
import { Cue } from '../../../../packages/native-audio/src/sound-types';
import type { GameCommandApp } from './game-commands';
import type { AppEvent } from './application-contracts';
import { cachedWorldHit, worldTarget, type WorldObjectRef } from './world-targets';
import { stageFrame, stageRules, widestZoom, type GameAppState } from './game-app-state';
import { closeInventory, toggleInventory } from './inventory-window';
import { hasWindow, openBuildingWindow } from './building-window';
import { acquiredCount } from './acquired-count';
import { arcWords, cornerKey, discFace, noteArc, odinBody, odinFeet, pillTile } from './odin-arc';
import { drawerArc, drawerBoard, drawerLayout, drawerOpen, drawerRules, toolInHand, viewShift } from './odin-drawer';
import { noteWindow, sheetOf } from './panel-places';
import { keysShown, withKey } from './key-words';
import { treeBornChip } from './tree-born-hud';
import { tooltip } from './game-combat-hud';
import { hudGlyph, type HudGlyph } from './hud-glyphs';
import { buzz, hapticRules } from './haptics';
import { firstHints } from './first-hints';
import { siteNeedsTags } from './site-needs-tag';
import { mergeTitles } from './merge-title';
import { shownPosition } from './presented-motion';
import { setBuildPage } from './game-hud';
import { viewLean } from './view-lean';
import { bossFallLean } from './boss-fall-moment';
import { bossArrivalLean } from './boss-arrival-moment';
import { firstLifeFrame, firstLifeLean } from './first-life-moment';
import { bounded, playArea } from '../../../../packages/engine/src/play-area';

export const odinRules = {
  /** A pointer held this long, or dragged, leads Odin instead of sending him to one spot. */
  leadAfter: 0.22,
  /** Two rallies within this time call every fighter of the settlement. */
  callAll: 0.4,
  /** Post held this long sends the band back to its work. */
  release: 0.6,
  /** How long the answer to a rally stays beside Odin. */
  answerSeconds: 2.5,
  /** Share of the way the camera closes on Odin each frame. */
  follow: 0.18,
  /** The joystick: a thumb moved this far from where it was set down walks Odin; pushed this far he walks at full pace. */
  stickDead: 16,
  stickReach: 56,
  /** On touch a finger shorter than this on the world is a tap (a press while mashing). */
  tap: 0.5,
  /** Screen pixels round Odin, or round the thing he stands by, within which a tap is a press while mashing. */
  mashTap: 72,
};
interface OdinInput {
  keys: Set<string>;
  /** A press on open ground: where, when, and whether it now leads him. */
  press: { at: Point; since: number; leading: boolean } | null;
  /** The thing a press began on; released on it, Odin acts on it. */
  pressed: OdinAct | null;
  /** An act that waits for Odin to arrive. */
  intent: OdinAct | null;
  /** Act is held: the verb and its recipient are locked together. */
  held: OdinAct | null;
  holding: boolean;
  /** Give life held: what holds it and the tree's giving, cancelled if it is let go before the children come. */
  life: LifeHold | null;
  rallyAt: number;
  postAt: number;
  answer: { text: string; until: number } | null;
  followed: boolean;
  /** Where the view aimed last frame; the frame's catching up runs along the way from there. */
  aim: Point | null;
  /** On touch: a thumb set down on open ground is a joystick; held still on a tree it gives the tree life. */
  stick: { base: Point; at: Point; engaged: boolean; since: number; tree: OdinAct | null; unit?: boolean } | null;
}
/** The player's Give life, held by a key, the mouse button, an Act button or a finger. */
interface LifeHold {
  by: 'key' | 'pointer' | 'button' | 'finger';
  giving: object | null;
}
const inputs = new WeakMap<Town, OdinInput>();
function inputOf(town: Town): OdinInput {
  let input = inputs.get(town);
  if (!input) {
    input = {
      keys: new Set(),
      press: null,
      pressed: null,
      intent: null,
      held: null,
      holding: false,
      life: null,
      rallyAt: -1,
      postAt: -1,
      answer: null,
      followed: false,
      aim: null,
      stick: null,
    };
    inputs.set(town, input);
  }
  return input;
}
/** True in every game the player walks as Odin; the title's own game has no player. */
export function playingOdin(app: Pick<GameAppState, 'town'>): boolean {
  return !!app.town && !app.town.titleShowcase && !!odinOf(app.town);
}
/** Lets go of every held key and pointer: on blur, a window, a load. */
export function clearOdinInput(town?: Town): void {
  if (!town) return;
  town.odinDirection = undefined;
  const input = inputs.get(town);
  if (!input) return;
  input.keys.clear();
  dropLife(town, input);
  closeFormation(town);
  input.press = input.pressed = input.held = input.stick = null;
  input.holding = false;
  town.odinPush = undefined;
  input.postAt = -1;
}
/**
 * A level's cards stop the game: what a press asked of Odin is let go, but movement keys still held and a thumb still on
 * the joystick stay held, so they steer him again the moment play goes on, as after any act.
 */
export function holdOdinInput(town?: Town): void {
  if (!town) return;
  const input = inputs.get(town);
  if (!input) {
    town.odinDirection = undefined;
    return;
  }
  dropLife(town, input);
  input.press = input.pressed = input.held = null;
  input.holding = false;
  input.postAt = -1;
  if (!input.keys.size && !input.stick?.engaged) {
    town.odinDirection = undefined;
    town.odinPush = undefined;
  }
}
/** While the cards stand: a movement key pressed or let go is still told, so a key held through them steers him after
 * and one let go does not. True when the key was a movement key. */
export function heldKeyEvent(app: GameCommandApp, event: AppEvent): boolean {
  const input = inputOf(app.town),
    raw = event.text.toLowerCase(),
    key = event.code?.toLowerCase() || (/^[a-z]$/.test(raw) ? 'key' + raw : raw);
  if (!movement.has(key)) return false;
  if (event.type === 'KeyDown') input.keys.add(key);
  else if (event.type === 'KeyUp') input.keys.delete(key);
  else return false;
  steerByKeys(app.town, input.keys);
  return true;
}
const actTargets: Partial<Record<WorldObjectRef['kind'], ActTarget>> = {
  person: 'person',
  building: 'building',
  animal: 'animal',
  monster: 'monster',
  tree: 'tree',
  rock: 'rock',
  dungeon: 'dungeon',
  road: 'road',
};
/**
 * The tree Shift or a right press gives life, never by the pointer (the user, 2026-12-03: "just mashing should give
 * life to the nearest tree around"): the tree being given life until its children come, else the nearest within
 * `lifeChain`, which he walks to if it is out of reach.
 */
function lifeChoice(town: Town): OdinAct | null {
  const locked = town.giving ? actOn(town, 'tree', town.giving.cell) : null;
  return locked?.kind === 'wake' ? locked : nearestLifeTree(town);
}
/** What a press of Act would do now: Give life to the nearest tree, else the nearest thing in reach by Act's order. */
function choice(app: GameCommandApp): OdinAct | null {
  return (app.touchMode ? null : lifeChoice(app.town)) ?? actInReach(app.town);
}
/** The verb and its recipient the prompt shows now: the locked pair while Act is held, else what a press would do. */
export function shownAct(app: GameCommandApp): OdinAct | null {
  if (!playingOdin(app) || app.tool !== Tool.Select) return null;
  const input = inputOf(app.town);
  return input.holding ? input.held : (input.pressed ?? choice(app));
}
/** The recipient of the shown act, to ring it in the world. */
export function actRecipient(app: GameCommandApp): WorldObjectRef | null {
  const act = shownAct(app);
  if (!act) return null;
  const kind: WorldObjectRef['kind'] =
    act.kind === 'attack'
        ? 'monster'
        : act.kind === 'hunt'
          ? 'animal'
          : act.kind === 'siege'
            ? 'dungeon'
            : act.kind === 'build' || act.kind === 'open'
              ? 'building'
              : act.kind === 'dig'
                ? 'road'
                : act.kind === 'fell' || act.kind === 'wake'
                  ? 'tree'
                  : 'rock';
  return { kind, id: act.id };
}
function closeInspection(app: GameCommandApp): void {
  app.selected = -1;
}
function openWindow(app: GameCommandApp, act: OdinAct): void {
  openBuildingWindow(app, act.id);
}
/** A press on one of the player's buildings opens its window at once, wherever Odin stands (`building-window.ts`). */
function pressBuilding(app: GameCommandApp, hit: { kind: string; id: number } | null): boolean {
  if (hit?.kind !== 'building' || !hasWindow(app, hit.id)) return false;
  openBuildingWindow(app, hit.id);
  return true;
}
/** Does the act if its recipient is still there. A window waits until Odin has walked up to the thing. */
function commit(app: GameCommandApp, locked: OdinAct | null): void {
  const town = app.town,
    odin = odinOf(town),
    input = inputOf(town),
    act = locked ? actStill(town, locked) : null;
  input.intent = null;
  if (!odin || !act) return;
  if (opensWindow(act)) {
    if (distance(odin.position, act.at) <= actReach[act.kind] + 0.5) openWindow(app, act);
    else if (walkOdin(town, town.grid.nearestWalkable(act.at))) input.intent = act;
    return;
  }
  if (performAct(town, act)) app.cue(Cue.Order);
}
/**
 * Give life by mashing, the only way now (the user, 2026-12-02: "change it so tap-tap-tap mashing creates units, on PC
 * and mobile. Not as an experimental feature but by default (not the old holding down; mashing)."): each press on the
 * tree (E going down, a left or right click on it, a tap on it, Act) adds one of the four paling steps, the fourth
 * bringing the children; a press held adds nothing more. After the last press the giving keeps what it has a moment
 * (`keepSeconds`) and then eases back. A tree farther off he walks to first, and the presses made meanwhile count when
 * he gets there. `by` is what pressed, so letting it go is known.
 */
function holdLife(app: GameCommandApp, act: OdinAct, by: LifeHold['by']): void {
  pressLife(app, act);
  inputOf(app.town).life = { by, giving: app.town.giving };
}
/** One press of Give life on the tree: the giving begun if it was not, one step, and never held to run on by itself. */
function pressLife(app: GameCommandApp, act: OdinAct): void {
  if (!pressGiveLife(app.town, act.id)) {
    commit(app, act);
    pressGiveLife(app.town, act.id);
  }
  holdGiveLife(app.town, false);
  // The phone feels each press (`haptics.ts`).
  buzz(hapticRules.press, true);
}
/** The press let go: the giving keeps what the presses gave for a moment, then the tree eases back. True when `by` pressed it. */
function letGoLife(app: GameCommandApp, by: LifeHold['by']): boolean {
  const input = inputOf(app.town);
  if (input.life?.by !== by) return false;
  input.life = null;
  return true;
}
/** Once a frame: a press on a tree he walked to belongs to its giving once it begins. */
function keepLife(app: GameCommandApp): void {
  const town = app.town, life = inputOf(town).life;
  if (life && !life.giving && town.giving) life.giving = town.giving;
}
function dropLife(town: Town, input: OdinInput): void {
  // Only the hold's own giving: one Odin took up by himself after it completed goes on.
  if (input.life?.giving && town.giving === input.life.giving) town.giving = null;
  input.life = null;
}
/** An Act button pressed on a tree is one press of Give life; any other act is done by the tap (`tapped`). */
function actButton(app: GameCommandApp, act: OdinAct | null, pressed: boolean): void {
  const input = inputOf(app.town);
  if (pressed && !input.life && act?.kind === 'wake') holdLife(app, act, 'button');
  else if (!pressed) letGoLife(app, 'button');
}
function actTapped(app: GameCommandApp, act: OdinAct | null): void {
  if (letGoLife(app, 'button') || act?.kind === 'wake') return;
  commit(app, act);
}
type BuildMenuApp = Pick<GameAppState, 'town' | 'selected' | 'inventoryOpen' | 'globalCard'> & {
  selectTool(tool: Tool): void;
};
function toggleBuild(app: GameCommandApp): void {
  toggleBuildMenu(app);
}
/** A building set just chosen: its one building in hand, else the build menu open on its buildings. */
export function openBuildOnSet(app: BuildMenuApp, setId: string): void {
  const shown = setBuildPage(app.town, setId);
  if (shown.tool === null) openBuildMenu(app, shown.page);
  else {
    app.selected = -1;
    closeInventory(app);
    closeBuildMenu(app);
    app.selectTool(shown.tool);
  }
}
const movement = new Set(['keyw', 'keya', 'keys', 'keyd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']);
/** Keys the game keeps for itself whoever plays: pause, speed, cancel, the drawing keys and the log. */
const gameKeys = new Set(['space', 'tab', 'escape', 'return', 'backspace', 'f1', 'f2', 'f3', 'f4']);
function steerByKeys(town: Town, keys: Set<string>): void {
  // In the dawn's placement the keys pan the view (`placement-mode.ts`): Odin is not steered.
  if (placing(town)) return steerOdin(town, point(0, 0), false);
  const has = (a: string, b: string) => Number(keys.has(a) || keys.has(b));
  steerOdin(
    town,
    unproject(has('keyd', 'arrowright') - has('keya', 'arrowleft'), has('keys', 'arrowdown') - has('keyw', 'arrowup')),
    keys.size > 0,
  );
}
function keyEvent(app: GameCommandApp, event: AppEvent): boolean {
  const town = app.town,
    input = inputOf(town),
    raw = event.text.toLowerCase(),
    key = event.code?.toLowerCase() || (/^[a-z]$/.test(raw) ? 'key' + raw : raw),
    down = event.type === 'KeyDown';
  // Esc also hides the menu, and goes on to close what else it closes.
  if (raw === 'escape' && down && app.arcOpen) app.arcOpen = false;
  // Esc closes the formation tool first (`formation-tool.ts`).
  if (raw === 'escape' && down && closeFormation(town)) return true;
  if (gameKeys.has(raw)) return false;
  if (event.control || event.meta || event.alt) return !down && input.keys.delete(key) ? (steerByKeys(town, input.keys), true) : false;
  if (movement.has(key)) {
    if (down && event.repeat) return true;
    if (down) {
      input.keys.add(key);
      input.intent = null;
    } else if (!input.keys.delete(key)) return true;
    steerByKeys(town, input.keys);
    return true;
  }
  const first = down && !event.repeat;
  // Act is Shift, either one (the user, 2026-12-02: "not E, make it Shift").
  if (key === 'shiftleft' || key === 'shiftright') {
    // Mashing (`odin-mash.ts`): every press lands at once on its key going down; a held key's repeats are no presses.
    const mash = first && experiment('mashing') ? choice(app) : null;
    const chosen = first ? (mash ?? choice(app)) : null;
    if (mash && mashes(mash.kind)) commit(app, mash);
    else if (chosen?.kind === 'wake') holdLife(app, chosen, 'key');
    else if (!down && letGoLife(app, 'key')) return true;
    else if (first) {
      input.holding = true;
      input.held = chosen;
    } else if (!down && input.holding) {
      input.holding = false;
      commit(app, input.held);
      input.held = null;
    }
  } else if (key === 'keyb') {
    if (first) toggleBuild(app);
  } else if (key === 'keyf') {
    // F opens the formation tool (`formation-tool.ts`); nobody follows Odin any more.
    if (first) toggleFormation(app);
  } else if (key === 'keyi') {
    if (first) toggleInventory(app);
  } else if (key === 'keyq') {
    if (first) toggleArc(app);
  } else if (/^digit[1-5]$/.test(key) || /^[1-5]$/.test(raw)) {
    // The keys choose what a tree is given life as.
    if (first && !formationKey(town, Number(key.slice(-1) || raw) - 1)) pickTypeByKey(app, Number(key.slice(-1) || raw) - 1);
  } else if (key === 'keyr' && app.tool !== Tool.Select) return false;
  // Every other key is the player's to press without effect: no letter picks a building or gives an order.
  return true;
}
function worldPoint(app: GameCommandApp, screen: Point): Point {
  const pos = app.camera.toWorld(screen, app.viewWidth, app.viewHeight);
  return unproject(pos.x, pos.y);
}
/** The joystick: a push walks Odin that way at a share of his pace by how far it is pushed; a tap does nothing. */
function stickEvent(app: GameCommandApp, event: AppEvent): boolean {
  const town = app.town,
    input = inputOf(town),
    stick = input.stick;
  // A finger painting the formation keeps its claim, so its moves come here (`formation-tool.ts`).
  if (paintingNow(town)) {
    formationPointer(app, event.type === 'PointerUp' ? 'up' : 'move', point(event.x, event.y));
    if (event.type === 'PointerUp') input.stick = null;
    return true;
  }
  if (!stick) return true;
  stick.at = point(event.x, event.y);
  const dx = stick.at.x - stick.base.x,
    dy = stick.at.y - stick.base.y,
    gap = Math.hypot(dx, dy);
  if (event.type === 'PointerUp') {
    input.stick = null;
    // A finger lifted from a tree before its children came: as any press let go (`letGoLife`).
    if (letGoLife(app, 'finger')) return true;
    if (stick.engaged) steerByKeys(town, input.keys);
    else if (app.context.time() - stick.since < odinRules.tap) {
      // A short tap on a tree is a press of Give life: one paling step (mashing is the way, 2026-12-02).
      const tree = stick.tree ? actStill(town, stick.tree) : null,
        act = actInReach(town),
        near = !!act && (aboutOdin(app, stick.base, odinRules.mashTap) || tappedOn(app, stick.base, act));
      if (tree?.kind === 'wake') pressLife(app, tree);
      // Mashing on touch: a short tap on or about Odin, or on the thing he stands by, is a press.
      else if (act && near && mashes(act.kind)) commit(app, act);
      else if (act?.kind === 'wake' && near) pressLife(app, act);
      // Else a short tap on one of the player's buildings opens its window.
      else pressBuilding(app, app.renderer.pick(stick.base));
    }
    return true;
  }
  // Pushed past the dead zone a finger is the joystick, even one on a tree: a Give life it held is let go.
  if (!stick.engaged && gap > odinRules.stickDead) {
    // With the formation tool open the finger paints (`formation-tool.ts`), not the joystick.
    if (formationOpen(town) && formationPointer(app, 'down', stick.base)) {
      letGoLife(app, 'finger');
      formationPointer(app, 'move', stick.at);
      return true;
    }
    stick.engaged = true;
    stick.tree = null;
    letGoLife(app, 'finger');
    input.intent = null;
  }
  // The screen's way is turned into the world's; `screenPace` keeps every way as fast on screen.
  if (stick.engaged)
    steerOdin(town, unproject(dx, dy), gap > 0, Math.min(1, Math.max(0.2, gap / odinRules.stickReach)));
  return true;
}
function pointerEvent(app: GameCommandApp, event: AppEvent): boolean {
  const town = app.town,
    input = inputOf(town),
    screen = point(event.x, event.y),
    touch = event.pointerType === 'touch';
  if (event.finger === 'stick') return stickEvent(app, event);
  // A second finger beside the joystick only works the interface.
  if (event.finger === 'beside') {
    if (event.type === 'PointerDown' && app.context.controlAt(screen.x, screen.y)) event.claim = 'beside';
    return false;
  }
  if (event.type === 'Gesture') {
    // Two fingers only zoom: the view stays on Odin; in placement they also move the free view.
    if (event.gesture) app.zoomBy(event.gesture.scale, screen);
    if (event.gesture && placing(town)) panView(app, -event.gesture.dx, -event.gesture.dy);
    return true;
  }
  // In placement a middle drag moves the free view.
  const pan = panning.get(town);
  if (pan && !touch) {
    if (event.type === 'PointerMove') {
      panView(app, pan.x - screen.x, pan.y - screen.y);
      panning.set(town, screen);
    } else if (event.type === 'PointerUp') panning.delete(town);
    return true;
  }
  // A stroke of the formation being painted (`formation-tool.ts`).
  if (paintingNow(town) && !touch) {
    if (event.type === 'PointerMove' || event.type === 'PointerUp') formationPointer(app, event.type === 'PointerUp' ? 'up' : 'move', screen);
    return true;
  }
  if (event.type === 'PointerMove') {
    if (!input.press && !input.pressed) return false;
    app.pointerMove(screen.x, screen.y);
    if (input.press && distance(input.press.at, screen) > 10) input.press.leading = true;
    if (touch) app.context.setPointerPosition(-1, -1);
    return true;
  }
  if (event.type === 'PointerUp') {
    if (letGoLife(app, 'pointer')) return true;
    if (!input.press && !input.pressed) return event.button !== 1 && !touch && app.tool === Tool.Select;
    if (input.pressed) commit(app, input.pressed);
    else if (input.press?.leading) steerByKeys(town, input.keys);
    input.press = input.pressed = null;
    if (touch) app.context.setPointerPosition(-1, -1);
    return true;
  }
  if (event.type !== 'PointerDown') return false;
  const inHud = app.context.controlAt(screen.x, screen.y);
  if (event.button === middleButton && !touch && placing(town)) {
    panning.set(town, screen);
    return true;
  }
  if (event.button !== 1 && !touch) {
    // The right button gives no order and moves no camera: it puts down what is in hand and closes a window, and with
    // nothing to put down or close it shows or hides Odin's menu as Q does (the user, 2026-11-30).
    if (inHud) return true;
    if (app.roadPress) app.cancelStroke();
    else if (app.tool !== Tool.Select) app.selectTool(Tool.Select);
    else if (closeInventory(app)) return true;
    else if (app.selected >= 0) closeInspection(app);
    else if (app.globalCard >= 0) closeBuildMenu(app);
    // A right click closes the formation tool first, and the view goes back to Odin.
    else if (event.button === secondaryButton && closeFormation(town)) return true;
    else if (event.button === secondaryButton) {
      // With nothing to put down or close, a right press is one press of Give life on the tree Shift would give
      // (`lifeChoice`, wherever the pointer is); with no such tree near it shows or hides the menu as before.
      const life = lifeChoice(town);
      if (life) holdLife(app, life, 'pointer');
      else toggleArc(app);
    }
    return true;
  }
  if (inHud || app.tool !== Tool.Select || event.control || event.meta || event.alt) return false;
  if (touch) {
    app.timeExpanded = false;
  }
  input.intent = null;
  // On touch every thumb on open ground is the joystick's base, and a tap neither walks nor acts: Act and its stick
  // do the acting (the user, 2026-11-30: "On mobile, moving is not by touch but by the joystick").
  if (touch) {
    // A finger on a tree Odin can give life: held still a moment it gives it (`odinFrame`).
    const hit = app.renderer.pick(screen),
      act = hit?.kind === 'tree' ? actOn(town, 'tree', hit.id) : null;
    input.stick = { base: screen, at: screen, engaged: false, since: app.context.time(), tree: act?.kind === 'wake' ? act : null };
    event.claim = 'stick';
    app.context.setPointerPosition(-1, -1);
    return true;
  }
  app.pointerMove(screen.x, screen.y);
  const hit = cachedWorldHit(app),
    target = hit ? actTargets[hit.kind] : undefined,
    act = hit && target ? actOn(town, target, hit.id) : null;
  // With the formation tool open a press on the world paints (`formation-tool.ts`).
  if (formationOpen(town) && formationPointer(app, 'down', screen)) return true;
  // Overlapping, a building's window comes first, then a tree, then the ground (a walk; none in the placement).
  // A press on a building opens its window; a site's own act (build, repair) still goes on.
  if (pressBuilding(app, hit) && (!act || opensWindow(act))) return true;
  else if (act?.kind === 'wake') holdLife(app, act, 'pointer');
  else if (act) input.pressed = act;
  else if (placing(town)) return true;
  else {
    input.press = { at: screen, since: app.context.time(), leading: false };
    walkOdin(town, worldPoint(app, screen));
  }
  if (touch) app.context.setPointerPosition(-1, -1);
  return true;
}
/** Every key and every press on the world is Odin's. False leaves the event to the interface and the tool in hand. */
export function odinEvent(app: GameCommandApp, event: AppEvent): boolean {
  if (!playingOdin(app)) return false;
  const town = app.town;
  if (event.type === 'PointerCancel' || app.context.inModal?.() || app.context.textFocused()) {
    clearOdinInput(town);
    return false;
  }
  // Any key or press is the player's: Odin drops what he took up on his own (`odin-on-his-own.ts`).
  if (event.type === 'KeyDown' || event.type === 'PointerDown') noteOdinInput(town);
  if (event.type === 'KeyDown' || event.type === 'KeyUp') return keyEvent(app, event);
  if (event.type === 'Wheel' || event.type === 'Text') return false;
  return pointerEvent(app, event);
}
/** Once a frame: the view stays on Odin, a held pointer leads him, and an act that waited for his arrival is done. */
/** On Map 3 the view keeps the band framed up and down (`PlayArea.frame`): the wall's foot and the beach stay in view, so
 * it scrolls only along the band while Odin moves freely up and down in it. */
const bandRoom = { above: 96, below: 28 };
function bandFramed(app: GameCommandApp, town: Town, y: number): number {
  // Map 4: held on the stage as the widest view frames it (the lane's middle `stageRules.at` down the screen); closer in,
  // the view follows Odin up and down but never past that frame, so the wall and the sea stay its limits.
  const stage = app.touchMode ? undefined : stageFrame(town);
  if (stage) {
    const tall = app.viewHeight / widestZoom(app), centre = stage.mid + (0.5 - stageRules.at) * tall,
      room = (tall - app.viewHeight / app.camera.zoom) / 2;
    return room <= 0 ? centre : Math.max(centre - room, Math.min(centre + room, y));
  }
  const frame = bounded(town) ? playArea(town.world).frame : undefined;
  if (!frame) return y;
  const half = app.viewHeight / 2 / app.camera.zoom, top = frame.top - bandRoom.above + half, bottom = frame.bottom + bandRoom.below - half;
  return top >= bottom ? (top + bottom) / 2 : Math.max(top, Math.min(bottom, y));
}
export function odinFrame(app: GameCommandApp, elapsed = 1 / 60): void {
  if (!playingOdin(app)) return;
  const town = app.town,
    odin = odinOf(town)!,
    input = inputOf(town),
    now = app.context.time();
  keepLife(app);
  if (input.press && !input.keys.size) {
    if (!input.press.leading && now - input.press.since >= odinRules.leadAfter) input.press.leading = true;
    if (input.press.leading && app.mouse.x >= 0) {
      const to = worldPoint(app, app.mouse),
        gap = distance(to, odin.position);
      steerOdin(town, point(to.x - odin.position.x, to.y - odin.position.y), gap > 0.35);
    }
  }
  if (input.holding) {
    // Held, Act keeps its recipient; one that is gone cancels it.
    input.held = input.held ? actStill(town, input.held) : null;
  }
  if (input.intent) {
    const act = actStill(town, input.intent);
    if (!act || town.odinDirection) input.intent = null;
    else if (distance(odin.position, act.at) <= actReach[act.kind] + 0.5) commit(app, act);
    else if (!odin.moving()) input.intent = null;
  }
  // A click or an act while a movement key is held takes him over; once it is done the held key steers him again.
  if (input.keys.size && !input.stick?.engaged && !town.odinDirection && !input.press && !input.intent && odin.downedAt < 0) {
    const done = !odin.ordered && !odin.moving() && !town.giving;
    if (done) steerByKeys(town, input.keys);
  }
  if (input.answer && now > input.answer.until) input.answer = null;
  // The first tree given life draws the view in, press by press (`first-life-moment.ts`).
  firstLifeFrame(app, elapsed);
  // A zoom the player asked for eases in by the frame's own time, before the follow reads the view.
  app.easeZoom(elapsed, app.theme.reducedMotion);
  // With the formation tool open the view is free; after it the view eases back to him.
  if (placing(town)) {
    panByKeys(app, input.keys, elapsed);
    freedView.add(town);
    return;
  }
  if (app.touchPlacement && app.tool !== Tool.Select) return;
  // On touch the view lifts him over the open drawer where it would hide him (`viewShift`).
  const p = project(odin.position.x, odin.position.y),
    // Near the rim the view leans toward the land beyond it, above all over the World Tree.
    lean = bounded(town)
      ? viewLean(playArea(town.world), odin.position, { w: app.viewWidth / 2 / app.camera.zoom, h: app.viewHeight / 2 / app.camera.zoom })
      : point(0, 0),
    // Odin stands in the very middle of the view (the user, 2026-12-02: "I want the camera to have Odin dead centre"):
    // no lean toward the land beyond and no lift over the menu; the middle of his figure is the middle of the screen.
    centred = true,
    shift = centred ? point(0, 0) : viewShift(app, lean.y),
    // A boss's fall or arrival draws the view toward it for a moment (`boss-fall-moment.ts`, `boss-arrival-moment.ts`);
    // a merge moves it only the first time (`first-life-moment.ts`; the user, 2026-12-04).
    fell = bossFallLean(app),
    came = bossArrivalLean(app),
    bossLean = { x: fell.x + came.x, y: fell.y + came.y },
    first = firstLifeLean(app),
    fallLean = { x: bossLean.x + first.x, y: bossLean.y + first.y },
    tx = p.x + fallLean.x + (centred ? 0 : shift.x / app.camera.zoom + lean.x),
    ty = bandFramed(app, town, p.y - 24 + fallLean.y + (centred ? 0 : shift.y / app.camera.zoom + lean.y));
  // Soft: a share of the way each sixtieth of a second of the frame's own time, toward where he was at each of them,
  // so that a late or a missed frame does not jolt him on screen. The first frame, and a leap such as a return to the
  // camp, cut.
  const far = Math.hypot(tx - app.camera.x, ty - app.camera.y) * app.camera.zoom > Math.max(app.viewWidth, app.viewHeight),
    cut = !input.followed || (far && !freedView.has(town)) || app.theme.reducedMotion,
    from = input.aim ?? point(tx, ty);
  input.followed = true;
  input.aim = point(tx, ty);
  if (Math.abs(tx - app.camera.x) + Math.abs(ty - app.camera.y) < 0.02) return;
  if (Math.abs(tx - app.camera.x) + Math.abs(ty - app.camera.y) < 8) freedView.delete(town);
  if (cut) {
    app.camera.x = tx;
    app.camera.y = ty;
  } else {
    const sixtieths = Math.max(0, elapsed) * 60,
      steps = Math.max(1, Math.min(8, Math.ceil(sixtieths - 1e-6))),
      share = 1 - Math.pow(1 - odinRules.follow, sixtieths / steps);
    for (let k = 1; k <= steps; ++k) {
      app.camera.x += (from.x + ((tx - from.x) * k) / steps - app.camera.x) * share;
      app.camera.y += (from.y + ((ty - from.y) * k) / steps - app.camera.y) * share;
    }
  }
  app.renderer.invalidatePresentation();
  app.hoveredWorldTarget = null;
}
export function resumeOdinControls(app: GameCommandApp): void {
  if (!playingOdin(app)) return;
  clearOdinInput(app.town);
  inputOf(app.town).followed = false;
  inputOf(app.town).aim = null;
  closeInspection(app);
}
/** Whether a thumb set down at `at` is within `reach` of Odin's figure. */
function aboutOdin(app: GameCommandApp, at: Point, reach: number): boolean {
  const feet = odinFeet(app);
  if (!feet) return false;
  const body = odinBody(app, feet);
  return new Rect(body.x - reach, body.y - reach, body.w + reach * 2, body.h + reach * 2).contains(at.x, at.y);
}
/** Whether a tap at `at` (screen) lands on the thing `act` is done to. */
function tappedOn(app: GameCommandApp, at: Point, act: OdinAct): boolean {
  const thing = app.camera.toScreen(project(act.at.x, act.at.y), app.viewWidth, app.viewHeight);
  return Math.hypot(thing.x - at.x, thing.y - at.y) <= odinRules.mashTap;
}
/** The right mouse button as events number it (the browser's button plus one). */
const secondaryButton = 3;
const middleButton = 2;
/** A view set free in placement, eased back to Odin rather than cut to him however far it stands. */
const freedView = new WeakSet<Town>();
/** Where a middle drag of the free view last stood, in placement. */
const panning = new WeakMap<Town, Point>();
/** Q or a right click shows and hides the menu at the foot; on touch it opens and shuts the drawer. Every key works the same while it is hidden. */
export function toggleArc(app: Pick<GameAppState, 'arcOpen'>): void {
  app.arcOpen = !app.arcOpen;
}
function paperTag(app: GameCommandApp, x: number, y: number, text: string, size = 13): void {
  const c = app.context,
    w = c.textWidth(text, size, true) + 16,
    r = new Rect(Math.round(Math.min(Math.max(8, x), app.viewWidth - w - 8)), Math.round(Math.max(8, y)), w, size + 11);
  // A tag pinned to the world never lies over a panel, the quests or the notices.
  if (c.overlapsControl(r)) return;
  tag(c, r);
  c.text(r, text, app.theme.ink, size, true, Align.Center);
}
/**
 * The joystick under the thumb: its base a recess, its knob a raised round tile. A finger still on a tree may be giving
 * it life, so no joystick shows there until it is pushed.
 */
function stickMark(app: GameCommandApp): void {
  const input = inputOf(app.town),
    stick = input.stick;
  // Only a thumb pushed past the dead zone shows the joystick: a tap shows nothing (the user, 2026-12-02: "show the
  // joystick only past a threshold; it is uncomfortable that it appears when I tap").
  if (!stick || !stick.engaged || app.tool !== Tool.Select || formationOpen(app.town)) return;
  const c = app.context,
    t = app.theme,
    reach = odinRules.stickReach,
    base = new Rect(stick.base.x - reach, stick.base.y - reach, reach * 2, reach * 2),
    dx = stick.at.x - stick.base.x,
    dy = stick.at.y - stick.base.y,
    gap = Math.hypot(dx, dy),
    k = gap > reach ? reach / gap : 1,
    knob = { x: stick.base.x + dx * k, y: stick.base.y + dy * k, d: 52 };
  c.paint(JSON.stringify(['stick-base', base]), () => {
    const well = tone(t.surface, t.dusk, 0.3),
      rim = tone(t.surface, t.light, 0.12),
      scene = new c.tvg.Scene(),
      outer = new c.tvg.Shape().appendCircle(stick.base.x, stick.base.y, reach, reach).fill(rim.r, rim.g, rim.b, 150),
      inner = new c.tvg.Shape().appendCircle(stick.base.x, stick.base.y + 1.5, reach - 3, reach - 3).fill(well.r, well.g, well.b, 170);
    scene.add(outer);
    scene.add(inner);
    outer.dispose();
    inner.dispose();
    return scene;
  });
  discFace(c, knob, stick.engaged);
}
/** The glyph of an act on touch, where the bar shows icons only. */
const actGlyphs: Partial<Record<OdinAct['kind'], HudGlyph>> = {
  attack: 'attack', siege: 'attack', hunt: 'attack', wake: 'wake', build: 'build', dig: 'roads', open: 'housing',
  fell: 'work', mine: 'work',
};
/** Act on the touch bar: the act's glyph on a raised tile, muted with nothing to do; each tap is one press. */
function actIcon(app: GameCommandApp, r: Rect, act: OdinAct | null): void {
  const c = app.context,
    t = app.theme,
    held = inputOf(app.town).life?.by === 'button',
    p = pillTile(c, 'odin/act', r, () => actTapped(app, actInReach(app.town)), { enabled: !!act || held, marked: held, blue: true });
  actButton(app, actInReach(app.town), p.pressed);
  hudGlyph(c, act ? (actGlyphs[act.kind] ?? 'work') : 'work', r.x + r.w / 2, r.y + r.h / 2 + p.lift, act ? t.text : t.muted, r.w / 30);
}
/** A button of the touch bar: a solid glyph on a raised tile, no word. */
function iconButton(app: GameCommandApp, id: string, r: Rect, glyph: HudGlyph, run: () => void, marked: boolean): void {
  const c = app.context,
    p = pillTile(c, id, r, run, { marked, blue: true });
  hudGlyph(c, glyph, r.x + r.w / 2, r.y + r.h / 2 + p.lift, marked ? app.theme.accent : app.theme.text, r.w / 30);
}
/**
 * One of the menu's buttons with a mouse, the windows' raised blue tile: its glyph over its word, gilt while what it
 * opens stands open, its key on a small chip in the upper corner and its tooltip.
 */
function menuButton(app: GameCommandApp, id: string, r: Rect, word: string, key: string, glyph: HudGlyph, run: () => void, marked: boolean): void {
  const c = app.context,
    t = app.theme,
    s = drawerRules.desk,
    p = pillTile(c, id, r, run, { marked, blue: true }),
    ink = marked ? t.accent : t.text;
  hudGlyph(c, glyph, r.x + r.w / 2, r.y + r.h / 2 - 7 + p.lift, ink, s.glyph);
  c.text(new Rect(r.x + 2, r.y + r.h - 21 + p.lift, r.w - 4, 15), c.elideText(word, r.w - 6, s.font, true), ink, s.font, true, Align.Center);
  if (keysShown(app)) {
    cornerKey(c, r, key, p.lift, 1);
    tooltip(c, id, p.hovered, [withKey(app, word, key)]);
  }
}
/** Why the act is this one and not another ("Not enough mana"), a small line beside Odin on the side `side` keeps free. */
function whyLine(app: GameCommandApp, act: OdinAct | null, at: Point, side: 1 | -1): void {
  const town = app.town,
    input = inputOf(town);
  // The act itself has no tag (the user, 2026-11-30: "The UI like 'E Attack' that always showed until now seems unnecessary.").
  const line = app.tool !== Tool.Select ? '' : act?.note ? act.note : heldAtRim(town) ? rimNote : '';
  if (line) {
    const wide = app.context.textWidth(line, 11, true) + 16;
    paperTag(app, side > 0 ? at.x - 16 - wide : at.x + 16, at.y - 22, line, 11);
  }
  if (input.answer) paperTag(app, at.x + 16, at.y - 74, input.answer.text, 12);
}
/**
 * Odin's menu at the foot of the screen (`odin-drawer.ts`), one line: his stats, the kinds, then on touch Act, Build,
 * Inventory and Formation as icons on a thin bar always shown, with a mouse Build, Inventory and Formation with their
 * words and keys on a slim board Q shows and hides. Always drawn whole: nothing of it is see-through (the user,
 * 2026-12-02: "I don't like transparent UI.").
 */
function odinMenu(app: GameCommandApp, w: number): void {
  const town = app.town,
    c = app.context,
    touch = app.touchMode,
    act = shownAct(app),
    feet = odinFeet(app);
  if (!feet) return;
  whyLine(app, act, app.toScreen(shownPosition(town, odinOf(town)!)), 1);
  const body = odinBody(app, feet);
  // With a mouse the formation's bar stands in the menu's place while it is open; a tool in hand puts it aside.
  if ((!touch && formationOpen(town)) || toolInHand(app)) {
    noteWindow(app, 'drawer', null);
    noteArc(app, drawerArc(drawerLayout(app, 0), body));
    siteNeedsTags(app);
    mergeTitles(app);
    return;
  }
  const open = drawerOpen(app),
    layout = drawerLayout(app, open);
  noteArc(app, drawerArc(layout, body));
  // The notices, the line of guidance, the tool's strip and the formation's bar stack above it; hidden with a mouse,
  // nothing of it stands.
  // A clear gap is kept above the board (`drawerRules.above`).
  const above = layout.tab.y - drawerRules.above;
  noteWindow(app, 'drawer', open > 0 ? new Rect(layout.panel.x, above, layout.panel.w, app.viewHeight - above) : null);
  if (open <= 0) {
    letGoLife(app, 'button');
    siteNeedsTags(app);
    mergeTitles(app);
    return;
  }
  c.layer(new Rect(0, 0, w, app.viewHeight), () => {
    // Its board is the interface: a finger on it never starts the joystick, a click on it never walks Odin.
    if (open > 0) c.control('odin/drawer', layout.panel, undefined, true, false);
    drawerBoard(c, layout, touch);
    if (open > 0) {
      treeBornChip(app, layout.stats);
      const fresh = app.globalCard >= 0 || app.unlockFresh.size > 0,
        formation = roundsOn(town) && preparing(town);
      if (touch) {
        // Icons only (the user, 2026-12-02: "one line, shown with icons"); Act only on touch, which has no E.
        actIcon(app, layout.act, act);
        iconButton(app, 'odin/build', layout.build, 'build', () => toggleBuild(app), fresh);
        iconButton(app, 'odin/inventory', layout.inventory, 'bag', () => toggleInventory(app), app.inventoryOpen);
        if (formation) iconButton(app, 'odin/formation', layout.track, 'banner', () => toggleFormation(app), formationOpen(town));
      } else {
        // With a mouse E, a click and a held press act (the user, 2026-12-02: "there's no need to put the E options
        // like Attack in the bottom UI"), and the thing a press would touch is ringed.
        menuButton(app, 'odin/build', layout.build, arcWords.build, 'B', 'build', () => toggleBuild(app), fresh);
        menuButton(app, 'odin/inventory', layout.inventory, arcWords.inventory, 'I', 'bag', () => toggleInventory(app), app.inventoryOpen);
        if (formation) menuButton(app, 'odin/formation', layout.track, 'Formation', 'F', 'banner', () => toggleFormation(app), formationOpen(town));
      }
      unitTypeTiles(app, layout.kinds, 1);
      inventoryShown.set(town, layout.inventory);
    } else letGoLife(app, 'button');
  });
  // A site's needs give way to the menu: laid after it, a tag over it is left out.
  siteNeedsTags(app);
  mergeTitles(app);
}
const shownForPlacement = new WeakMap<Town, { on: boolean; saved: boolean }>();
/** Where the menu's Inventory button stood this frame, for the count of what came in (`acquired-count.ts`). */
const inventoryShown = new WeakMap<Town, Rect>();
/**
 * At night and in the placement Odin's buttons are shown by themselves and stay shown (the user, 2026-12-01: "And at
 * night and in the placement time always show the menu at the right"): the menu at the foot with a mouse, the drawer
 * open on touch. In the battle they go back to what the player last chose (Q, the handle).
 */
function keepButtonsShown(app: GameCommandApp): void {
  const town = app.town,
    on = roundsOn(town) && preparing(town),
    state = shownForPlacement.get(town) ?? { on: false, saved: app.arcOpen };
  if (on && !state.on) state.saved = app.arcOpen;
  if (on) app.arcOpen = true;
  else if (state.on) app.arcOpen = state.saved;
  state.on = on;
  shownForPlacement.set(town, state);
}
/** A game played with a mouse begins with the menu shown, so the player sees it; Q hides it. */
const menuShownOnce = new WeakSet<Town>();
/**
 * Odin's controls: his menu at the foot of the screen (`odinMenu`), on touch a drawer; the answer to a call; on touch
 * the joystick.
 */
export function odinHud(app: GameCommandApp, w: number, _h: number): void {
  noteWindow(app, 'drawer', null);
  if (!playingOdin(app)) return;
  const town = app.town;
  if (app.guide.logOpen) return;
  if (!app.touchMode && !menuShownOnce.has(town)) {
    menuShownOnce.add(town);
    app.arcOpen = true;
  }
  keepButtonsShown(app);
  stickMark(app);
  formationBar(app);
  inventoryShown.delete(town);
  odinMenu(app, w);
  acquiredCount(app, town, inventoryShown.get(town) ?? null);
  // What a new player must know, over the menu until done once (`first-hints.ts`).
  firstHints(app);
}
