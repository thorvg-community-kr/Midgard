// The one way of playing: the player is Odin. He walks by keys, by a held pointer or by a click; Act does what the
// thing in front of him calls for; Build opens the build menu; the share, Call and Post lead the band. On touch he
// walks only by the joystick under a thumb on open ground. With a mouse the buttons stand in an arc beside him
// (`odin-arc.ts`), shown and hidden by Q or a right click; on touch they live in a drawer at the foot of the screen
// (`odin-drawer.ts`), slid up and down by its handle. Give life is a press held on the tree (`holdLife`).
import { preparing, roundsOn } from '../../../../packages/engine/src/battle-state';
import { callRound } from '../../../../packages/engine/src/raid-rounds';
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
import type { GameAppState } from './game-app-state';
import { closeInventory, toggleInventory } from './inventory-window';
import { hasWindow, openBuildingWindow } from './building-window';
import { acquiredCount } from './acquired-count';
import { arcRules, arcShown, arcSize, arcWords, discFace, keyChip, noteArc, odinBody, odinFeet, pillTile, pillWord } from './odin-arc';
import { drawerArc, drawerBoard, drawerGrip, drawerLayout, drawerOpen, drawerSize, viewShift } from './odin-drawer';
import { noteWindow, sheetOf } from './panel-places';
import { keysShown, withKey } from './key-words';
import { treeBornChip } from './tree-born-hud';
import { tooltip } from './game-combat-hud';
import { siteNeedsTags } from './site-needs-tag';
import { shownPosition } from './presented-motion';
import { setBuildPage } from './game-hud';
import { viewLean } from './view-lean';
import { firstSpearLean } from '../../../../packages/native-renderer/src/odin-skill-fx';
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
  stickDead: 10,
  stickReach: 56,
  /** On touch a finger shorter than this on the world is a tap (a press while mashing). */
  tap: 0.5,
  /** On touch a finger held still this long on a tree begins Give life; pushed sooner it is the joystick, lifted a tap. */
  lifeStill: 0.15,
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
/** What Act would do to the thing under the mouse pointer. */
function pointed(app: GameCommandApp): OdinAct | null {
  if (app.touchMode || app.mouse.x < 0 || app.context.controlAt(app.mouse.x, app.mouse.y)) return null;
  const hit = cachedWorldHit(app),
    target = hit ? actTargets[hit.kind] : undefined;
  return hit && target ? actOn(app.town, target, hit.id) : null;
}
const urgent = (act: OdinAct): boolean => act.kind === 'attack' || act.kind === 'siege';
/**
 * What a press of Act would do now: the thing under the pointer, else the nearest in reach. A pointer that only
 * rests on a tree or a house never takes Act from something to strike.
 */
function choice(app: GameCommandApp): OdinAct | null {
  const near = actInReach(app.town),
    over = pointed(app);
  return over && (over.kind === 'wake' || !(near && urgent(near) && !urgent(over))) ? over : near;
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
 * Give life by a press held on the tree (the user, 2026-12-01: "And when creating a unit, not mashing: when you press
 * looooong (mouse or screen)."): the act begins on the press, the tree pales as the hold goes on and its children come
 * when it completes (`advanceGiveLife`); a tree farther off he walks to first and the hold begins when he is there.
 */
function holdLife(app: GameCommandApp, act: OdinAct, by: LifeHold['by']): void {
  const input = inputOf(app.town);
  // Mashing: a press on the tree already being given life adds its step and holds it on; else the act begins.
  const pressed = experiment('mashing') && pressGiveLife(app.town, act.id);
  if (!pressed) {
    commit(app, act);
    if (experiment('mashing')) pressGiveLife(app.town, act.id);
  }
  holdGiveLife(app.town, true);
  input.life = { by, giving: app.town.giving };
}
/**
 * A press on a tree that is not held (a tap on touch): with mashing on, one paling step, the giving begun if it was not;
 * let go at once, it is kept a moment for the next press (`keepSeconds`).
 */
function pressLife(app: GameCommandApp, act: OdinAct): void {
  if (!experiment('mashing')) return;
  if (!pressGiveLife(app.town, act.id)) {
    commit(app, act);
    pressGiveLife(app.town, act.id);
  }
  holdGiveLife(app.town, false);
}
/**
 * Let go before the end: with mashing on the giving keeps what the presses gave for a moment, then the tree eases back;
 * with it off nothing is given at once. True when `by` held it.
 */
function letGoLife(app: GameCommandApp, by: LifeHold['by']): boolean {
  const input = inputOf(app.town);
  if (input.life?.by !== by) return false;
  if (experiment('mashing')) {
    if (input.life.giving && app.town.giving === input.life.giving) holdGiveLife(app.town, false);
    input.life = null;
  } else dropLife(app.town, input);
  return true;
}
/**
 * Once a frame while a Give life is held: a tree he walked to adopts the hold when its giving begins; one that gave its
 * children, the press still down, passes the hold on to the nearest tree he can give life (`nearestLifeTree`), so
 * "kept pushed" keeps making units tree after tree.
 */
function keepLife(app: GameCommandApp): void {
  const town = app.town, input = inputOf(town), life = input.life;
  if (!life) return;
  if (!life.giving) {
    if (town.giving) life.giving = town.giving;
    return;
  }
  if (town.giving === life.giving) return;
  const next = nearestLifeTree(town);
  if (next) holdLife(app, next, life.by);
  else life.giving = null;
}
function dropLife(town: Town, input: OdinInput): void {
  // Only the hold's own giving: one Odin took up by himself after it completed goes on.
  if (input.life?.giving && town.giving === input.life.giving) town.giving = null;
  input.life = null;
}
/**
 * An Act button held (`pressed`): Give life lasts as long as the button is down; any other act is done by the tap
 * (`tapped`), and a tap on Give life does nothing.
 */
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
  // Esc also hides the arc, and goes on to close what else it closes.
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
  if (key === 'keye') {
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
  } else if (key === 'keyn') {
    // With the rounds on, N calls the dawn early at night (`raid-rounds.ts`); the day begins by itself.
    if (first) callRound(town);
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
      // Mashing on touch: a short tap on or about Odin, or on the thing he stands by, is a press.
      const act = experiment('mashing') ? actInReach(town) : null;
      if (act && mashes(act.kind) && (aboutOdin(app, stick.base, odinRules.mashTap) || tappedOn(app, stick.base, act))) commit(app, act);
      // A tap on a tree, or about Odin by one, is a press of Give life: one paling step.
      else if (experiment('mashing') && stick.tree?.kind === 'wake') pressLife(app, stick.tree);
      else if (act?.kind === 'wake' && (aboutOdin(app, stick.base, odinRules.mashTap) || tappedOn(app, stick.base, act))) pressLife(app, act);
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
    // nothing to put down or close it shows or hides the arc as Q does (the user, 2026-11-30).
    if (inHud) return true;
    if (app.roadPress) app.cancelStroke();
    else if (app.tool !== Tool.Select) app.selectTool(Tool.Select);
    else if (closeInventory(app)) return true;
    else if (app.selected >= 0) closeInspection(app);
    else if (app.globalCard >= 0) closeBuildMenu(app);
    // A right click closes the formation tool first, and the view goes back to Odin.
    else if (event.button === secondaryButton && closeFormation(town)) return true;
    else if (event.button === secondaryButton) toggleArc(app);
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
export function odinFrame(app: GameCommandApp, elapsed = 1 / 60): void {
  if (!playingOdin(app)) return;
  const town = app.town,
    odin = odinOf(town)!,
    input = inputOf(town),
    now = app.context.time();
  // A finger held still on a tree gives it life while it stays.
  const stick = input.stick;
  if (stick?.tree && !stick.engaged && !input.life && now - stick.since >= odinRules.lifeStill) {
    const tree = stick.tree;
    stick.tree = null;
    const act = actStill(town, tree);
    if (act?.kind === 'wake') holdLife(app, act, 'finger');
  }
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
    // Held, Act may be turned on purpose to the thing under the pointer; a recipient that is gone cancels it.
    const over = pointed(app),
      still = input.held ? actStill(town, input.held) : null;
    input.held = over && !(still && urgent(still) && !urgent(over)) ? over : still;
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
    // The first spear of a day: the view leans a moment toward where it lands (`odin-skill-fx.ts`).
    hurled = app.theme.reducedMotion ? point(0, 0) : firstSpearLean(town, town.clock()),
    shift = viewShift(app, lean.y),
    tx = p.x + shift.x / app.camera.zoom + lean.x + hurled.x,
    ty = p.y - 32 + shift.y / app.camera.zoom + lean.y + hurled.y;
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
/** Q or a right click shows and hides the arc; on touch it opens and shuts the drawer. Every key works the same while it is hidden. */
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
  if (!stick || (!stick.engaged && (stick.tree || input.life?.by === 'finger'))) return;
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
/** Act: worded with its verb ("Give life" over the kind); a tap does the act, Give life lasts while it is held. */
function actPill(app: GameCommandApp, r: Rect, act: OdinAct | null, prompt: () => OdinAct | null, look: { font: number; actFont: number; keyRoom: number; side: 1 | -1 }): void {
  const c = app.context,
    t = app.theme,
    input = inputOf(app.town),
    held = input.life?.by === 'button',
    p = pillTile(c, 'odin/act', r, () => actTapped(app, prompt()), { enabled: !!act || held, marked: held });
  actButton(app, prompt(), p.pressed);
  const [verb, kind] = (act?.word ?? 'Act').split(': '),
    ink = act ? t.ink : t.inkMuted;
  if (kind) {
    pillWord(c, r, verb, look.actFont, p.lift, look.keyRoom, look.side, ink, -look.font / 2 - 1, r.h);
    pillWord(c, r, kind, look.font - 1, p.lift, look.keyRoom, look.side, ink, look.actFont / 2 + 1, r.h);
  } else pillWord(c, r, verb, look.actFont, p.lift, look.keyRoom, look.side, ink);
  if (keysShown(app)) keyChip(c, r, look.side, 'E', p.lift);
}
/** A white pill with its word and, with a mouse, its key and tooltip. */
function whitePill(app: GameCommandApp, id: string, r: Rect, word: string, key: string, run: () => void, marked: boolean, look: { font: number; keyRoom: number; side: 1 | -1 }): void {
  const c = app.context,
    p = pillTile(c, id, r, run, { marked });
  pillWord(c, r, word, look.font, p.lift, look.keyRoom, look.side);
  if (keysShown(app)) {
    keyChip(c, r, look.side, key, p.lift);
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
 * On touch: the drawer at the foot of the screen (`odin-drawer.ts`) with the controls the arc has on a desktop. A sheet
 * at the foot stands in its place, handle and all, and closing it brings the drawer back as it was.
 */
function odinDrawer(app: GameCommandApp, w: number): void {
  const town = app.town,
    c = app.context,
    act = shownAct(app),
    feet = odinFeet(app);
  if (!feet) return;
  whyLine(app, act, app.toScreen(shownPosition(town, odinOf(town)!)), 1);
  const body = odinBody(app, feet);
  if (sheetOf(app)) {
    noteWindow(app, 'drawer', null);
    noteArc(app, drawerArc(drawerLayout(app, 0), body));
    siteNeedsTags(app);
    return;
  }
  const open = drawerOpen(app),
    layout = drawerLayout(app, open),
    s = drawerSize(app),
    look = { font: s.font, actFont: s.actFont, keyRoom: 0, side: 1 as const };
  noteArc(app, drawerArc(layout, body));
  // The notices and the line of guidance stack above it.
  noteWindow(app, 'drawer', new Rect(layout.panel.x, layout.tab.y, layout.panel.w, app.viewHeight - layout.tab.y));
  siteNeedsTags(app);
  c.layer(new Rect(0, 0, w, app.viewHeight), () => {
    // Its board is the interface: a finger on it never starts the joystick.
    if (open > 0) c.control('odin/drawer', layout.panel, undefined, true, false);
    drawerBoard(c, layout);
    if (open > 0) {
      treeBornChip(app, new Rect(layout.stats.x + 8, layout.stats.y + 4, layout.stats.w - 16, layout.stats.h - 8), s.line);
      whitePill(app, 'odin/build', layout.build, arcWords.build, 'B', () => toggleBuild(app), app.globalCard >= 0 || app.unlockFresh.size > 0, look);
      whitePill(app, 'odin/inventory', layout.inventory, arcWords.inventory, 'I', () => toggleInventory(app), app.inventoryOpen, look);
      if (roundsOn(town) && preparing(town)) whitePill(app, 'odin/formation', layout.track, 'Formation', 'F', () => toggleFormation(app), formationOpen(town), look);
      unitTypeTiles(app, layout.kinds, 1);
      actPill(app, layout.act, act, () => actInReach(town), look);
    } else letGoLife(app, 'button');
    drawerGrip(app, layout);
  });
}
const shownForPlacement = new WeakMap<Town, { on: boolean; saved: boolean }>();
/**
 * At night and in the placement Odin's buttons are shown by themselves and stay shown (the user, 2026-12-01: "And at
 * night and in the placement time always show the menu at the right"): the arc with a mouse, the drawer open on touch.
 * In the battle they go back to what the player last chose (Q, the handle).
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
/**
 * Odin's controls: on touch the drawer; with a mouse the arc beside him (`odin-arc.ts`), his stats, Build, Inventory,
 * Act and the share's slider as white buttons with words, the kinds in a column beside them; the answer to a call; on
 * touch the joystick. F and G have no buttons.
 */
export function odinHud(app: GameCommandApp, w: number, _h: number): void {
  noteWindow(app, 'drawer', null);
  if (!playingOdin(app)) return;
  const town = app.town,
    odin = odinOf(town)!,
    input = inputOf(town),
    c = app.context,
    act = shownAct(app),
    at = app.toScreen(shownPosition(town, odin));
  if (app.guide.logOpen) return;
  keepButtonsShown(app);
  acquiredCount(app, town);
  stickMark(app);
  formationBar(app);
  if (app.touchMode) {
    odinDrawer(app, w);
    return;
  }
  const arc = arcShown(app);
  if (!arc) {
    siteNeedsTags(app);
    return;
  }
  const side = arc.side,
    s = arcSize(app);
  // The line stands on the side his arc does not (his left while the arc is at his right).
  whyLine(app, act, at, side);
  // Hidden, nothing of the arc stands.
  if (!app.arcOpen) {
    letGoLife(app, 'button');
    siteNeedsTags(app);
    return;
  }
  const near = arc.box.inset(-arcRules.near).contains(app.mouse.x, app.mouse.y) || input.life?.by === 'button',
    strength = c.animate('odin/arc', near ? 1 : arcRules.quiet, 0.2),
    look = { font: s.font, actFont: s.actFont, keyRoom: keysShown(app) ? s.key : 0, side };
  c.layer(new Rect(0, 0, w, app.viewHeight), () => {
    const tiles = arc.tiles;
    treeBornChip(app, arc.stats, s.line);
    whitePill(app, 'odin/build', tiles.build, arcWords.build, 'B', () => toggleBuild(app), app.globalCard >= 0 || app.unlockFresh.size > 0, look);
    whitePill(app, 'odin/inventory', tiles.inventory, arcWords.inventory, 'I', () => toggleInventory(app), app.inventoryOpen, look);
    if (roundsOn(town) && preparing(town)) whitePill(app, 'odin/formation', arc.track, 'Formation', 'F', () => toggleFormation(app), formationOpen(town), look);
    unitTypeTiles(app, arc.kinds, side);
    // Act: the largest, at his hand.
    actPill(app, tiles.act, act, () => choice(app), look);
  }, Math.round(255 * strength));
  // A site's needs give way to the buttons, which never move for them: laid after them, a tag over one is left out.
  siteNeedsTags(app);
}
