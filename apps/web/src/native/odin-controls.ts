// The one way of playing: the player is Odin. He walks by keys, by a held pointer or by a click; Act does what the
// thing in front of him calls for; Build opens the build menu; the share, Call and Post lead the band. On touch a
// thumb on the left half is a joystick. The buttons stand in an arc beside him (`odin-arc.ts`), shown and hidden by Q.
import { manaBar, pickTypeByKey, unitTypeTiles } from './odin-perk-hud';
import { project, point, unproject, distance, type Point } from '../../../../packages/engine/src/geometry';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import { steerOdin, walkOdin } from '../../../../packages/engine/src/odin-player';
import { noteOdinInput } from '../../../../packages/engine/src/odin-on-his-own';
import {
  actInReach,
  actOn,
  actReach,
  actsInReach,
  actStill,
  opensWindow,
  performAct,
  type ActTarget,
  type OdinAct,
} from '../../../../packages/engine/src/odin-act';
import { bandMembers, dismissBand, postBand, rallyBand, stepShare } from '../../../../packages/engine/src/odin-band';
import { Tool } from '../../../../packages/engine/src/game-tools';
import type { Town } from '../../../../packages/engine/src/town';
import { Align, board, Rect, tag, tone, type Color } from '../../../../packages/native-ui/src';
import { Cue } from '../../../../packages/native-audio/src/sound-types';
import type { GameCommandApp } from './game-commands';
import type { AppEvent } from './application-contracts';
import { cachedWorldHit, worldTarget, type WorldObjectRef } from './world-targets';
import { DockView, type GameAppState } from './game-app-state';
import { closeInventory, toggleInventory } from './inventory-window';
import { acquiredCount } from './acquired-count';
import { hudGlyph, type HudGlyph } from './hud-glyphs';
import { arcRules, arcShown, discFace, discRect, discTile, keyChip, sideTag, type ArcSlot, type Disc } from './odin-arc';
import { treeBornChip } from './tree-born-hud';
import { tooltip } from './game-combat-hud';
import { sproutCount } from '../../../../packages/engine/src/sprouts';
import { siteNeedsTags } from './site-needs-tag';
import { shownPosition } from './presented-motion';
import { setBuildPage } from './game-hud';

export const odinRules = {
  /** A pointer held this long, or dragged, leads Odin instead of sending him to one spot. */
  leadAfter: 0.22,
  /** Two rallies within this time call every fighter of the settlement. */
  callAll: 0.4,
  /** Post held this long sends the band back to its work. */
  release: 0.6,
  /** How long the answer to a rally stays beside Odin. */
  answerSeconds: 2.5,
  /** A thumb slid this far off the Act button turns the act to what lies that way. */
  slideOff: 10,
  /** The cosine of the widest angle between the thumb's way and a thing for the thing to be meant. */
  slideCone: 0.6,
  /** Share of the way the camera closes on Odin each frame. */
  follow: 0.18,
  /** The joystick: a thumb moved this far from where it was set down walks Odin; pushed this far he walks at full pace. */
  stickDead: 10,
  stickReach: 56,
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
  /** A thumb rests on the Act button; slid off it, the act is turned to what lies that way from Odin. */
  thumb: { slid: boolean } | null;
  rallyAt: number;
  postAt: number;
  answer: { text: string; until: number } | null;
  followed: boolean;
  /** Where the view aimed last frame; the frame's catching up runs along the way from there. */
  aim: Point | null;
  /** On touch: a thumb set down on the left half is a joystick; until it moves it may still be a tap. */
  stick: { base: Point; at: Point; engaged: boolean } | null;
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
      thumb: null,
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
  input.press = input.pressed = input.held = input.thumb = input.stick = null;
  input.holding = false;
  town.odinPush = undefined;
  input.postAt = -1;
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
  return over && !(near && urgent(near) && !urgent(over)) ? over : near;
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
  const place = app.town.building(act.id);
  if (!place) return;
  closeInventory(app);
  app.selectBuilding(place.id);
  app.cue(Cue.Click);
}
/** Does the act if its recipient is still there. A window waits until Odin has walked up to the thing. */
function commit(app: GameCommandApp, locked: OdinAct | null): void {
  const town = app.town,
    odin = odinOf(town),
    input = inputOf(town),
    act = locked ? actStill(town, locked) : null;
  input.intent = null;
  if (!odin || !act) return;
  closeInspection(app);
  if (opensWindow(act)) {
    if (distance(odin.position, act.at) <= actReach[act.kind] + 0.5) openWindow(app, act);
    else if (walkOdin(town, town.grid.nearestWalkable(act.at))) input.intent = act;
    return;
  }
  if (performAct(town, act)) app.cue(Cue.Order);
  else if (act.kind === 'fell' || act.kind === 'mine') app.status = 'The stores have no room for more of this.';
}
type BuildMenuApp = Pick<GameAppState, 'town' | 'selected' | 'inventoryOpen' | 'globalCard' | 'drawerPinned' | 'drawerSuppressed'> & {
  selectTool(tool: Tool): void;
};
/** Opens the build menu on `page` (0 is the list of groups), or closes it with -1. */
function showBuildMenu(app: BuildMenuApp, page: number): void {
  app.selectTool(Tool.Select);
  app.selected = -1;
  closeInventory(app);
  app.globalCard = page;
  app.drawerPinned = page >= 0;
  app.drawerSuppressed = false;
}
function toggleBuild(app: GameCommandApp): void {
  showBuildMenu(app, app.globalCard >= 0 ? -1 : 0);
}
/** A building set just chosen: its one building in hand, else the build menu open on its buildings. */
export function openBuildOnSet(app: BuildMenuApp, setId: string): void {
  const shown = setBuildPage(app.town, setId);
  if (shown.tool === null) showBuildMenu(app, shown.page);
  else {
    showBuildMenu(app, -1);
    app.selectTool(shown.tool);
  }
}
/** A rally is the order's click (Odin has no voice) that the band answers; a call nobody answers is only a click. */
function rallyCallCue(app: GameCommandApp, answered: number): void {
  app.cue(answered ? Cue.RallyCall : Cue.Click);
}
function rally(app: GameCommandApp): void {
  const town = app.town,
    input = inputOf(town),
    now = app.context.time(),
    everyone = input.rallyAt >= 0 && now - input.rallyAt <= odinRules.callAll,
    count = rallyBand(town, everyone);
  input.rallyAt = now;
  input.answer = {
    text: count ? `${count} follow` : 'Nobody follows',
    until: now + odinRules.answerSeconds,
  };
  rallyCallCue(app, count);
}
function post(app: GameCommandApp, release: boolean): void {
  const town = app.town,
    input = inputOf(town),
    // A long press also sets the share to none, whether or not anyone follows yet.
    emptied = release && town.band.share > 0,
    count = release ? dismissBand(town) : postBand(town);
  if (!count && !emptied) return;
  input.answer = {
    text: !count ? '0% follow' : release ? `${count} go back to work` : `${count} hold here`,
    until: app.context.time() + odinRules.answerSeconds,
  };
  app.cue(Cue.Order);
}
/** One step more or fewer of the tree children follow. */
function share(app: GameCommandApp, by: 1 | -1): void {
  const town = app.town,
    before = town.band.share,
    now = stepShare(town, by);
  if (now === before) return;
  inputOf(town).answer = { text: `${Math.round(now * 100)}% follow`, until: app.context.time() + odinRules.answerSeconds };
  app.cue(Cue.Order);
}
const movement = new Set(['keyw', 'keya', 'keys', 'keyd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']);
/** Keys the game keeps for itself whoever plays: pause, speed, cancel, the drawing keys and the log. */
const gameKeys = new Set(['space', 'tab', 'escape', 'return', 'backspace', 'f1', 'f2', 'f3', 'f4']);
function steerByKeys(town: Town, keys: Set<string>): void {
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
    if (first) {
      input.holding = true;
      input.held = choice(app);
    } else if (!down && input.holding) {
      input.holding = false;
      commit(app, input.held);
      input.held = null;
    }
  } else if (key === 'keyb') {
    if (first) toggleBuild(app);
  } else if (key === 'keyf') {
    if (first) rally(app);
  } else if (key === 'keyg') {
    if (first) input.postAt = app.context.time();
    else if (!down && input.postAt >= 0) {
      post(app, app.context.time() - input.postAt >= odinRules.release);
      input.postAt = -1;
    }
  } else if (key === 'keyz' || key === 'keyx') {
    if (first) share(app, key === 'keyz' ? -1 : 1);
  } else if (key === 'keyi') {
    if (first) toggleInventory(app);
  } else if (key === 'keyq') {
    if (first) toggleArc(app);
  } else if (/^digit[1-5]$/.test(key) || /^[1-5]$/.test(raw)) {
    // The keys choose what a tree is given life as.
    if (first) pickTypeByKey(app, Number(key.slice(-1) || raw) - 1);
  } else if (key === 'keyr' && app.tool !== Tool.Select) return false;
  // Every other key is the player's to press without effect: no letter picks a building or gives an order.
  return true;
}
function worldPoint(app: GameCommandApp, screen: Point): Point {
  const pos = app.camera.toWorld(screen, app.viewWidth, app.viewHeight);
  return unproject(pos.x, pos.y);
}
/** The joystick: a push walks Odin that way at a share of his pace by how far it is pushed; a tap walks him there. */
function stickEvent(app: GameCommandApp, event: AppEvent): boolean {
  const town = app.town,
    input = inputOf(town),
    stick = input.stick;
  if (!stick) return true;
  stick.at = point(event.x, event.y);
  const dx = stick.at.x - stick.base.x,
    dy = stick.at.y - stick.base.y,
    gap = Math.hypot(dx, dy);
  if (event.type === 'PointerUp') {
    input.stick = null;
    if (stick.engaged) steerByKeys(town, input.keys);
    else if (input.pressed) commit(app, input.pressed);
    else walkOdin(town, worldPoint(app, stick.base));
    input.pressed = null;
    return true;
  }
  if (!stick.engaged && gap > odinRules.stickDead) {
    stick.engaged = true;
    input.pressed = input.intent = null;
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
    // Two fingers only zoom: the view stays on Odin.
    if (event.gesture) app.zoomBy(event.gesture.scale, screen);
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
    if (!input.press && !input.pressed) return event.button !== 1 && !touch && app.tool === Tool.Select;
    if (input.pressed) commit(app, input.pressed);
    else if (input.press?.leading) steerByKeys(town, input.keys);
    input.press = input.pressed = null;
    if (touch) app.context.setPointerPosition(-1, -1);
    return true;
  }
  if (event.type !== 'PointerDown') return false;
  const inHud = app.context.controlAt(screen.x, screen.y);
  if (event.button !== 1 && !touch) {
    // The right button gives no order and moves no camera: it puts down what is in hand.
    if (inHud) return true;
    if (app.roadPress) app.cancelStroke();
    else if (app.tool !== Tool.Select) app.selectTool(Tool.Select);
    else if (!closeInventory(app)) closeInspection(app);
    return true;
  }
  if (inHud || app.tool !== Tool.Select || event.control || event.meta || event.alt) return false;
  app.dismissBuildDrawer();
  if (touch) {
    app.mobileQuestsExpanded = false;
    app.timeExpanded = false;
  }
  app.pointerMove(screen.x, screen.y);
  const hit = cachedWorldHit(app),
    target = hit ? actTargets[hit.kind] : undefined,
    act = hit && target ? actOn(town, target, hit.id) : null;
  input.intent = null;
  closeInspection(app);
  // On touch a thumb on the left half is a joystick (the user, 2026-11-29: "Mobile controls → move Odin with a
  // joystick."); released where it was set down it is still a tap on what lies there.
  if (touch && screen.x < app.viewWidth / 2) {
    input.stick = { base: screen, at: screen, engaged: false };
    input.pressed = act;
    event.claim = 'stick';
    app.context.setPointerPosition(-1, -1);
    return true;
  }
  if (act) input.pressed = act;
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
    if (done || town.behaviour.own) steerByKeys(town, input.keys);
  }
  // A panel Odin opened closes when he has walked away from its building.
  const looked = town.building(app.selected);
  if (looked && distance(looked.door(), odin.position) > 6 && distance(looked.center, odin.position) > 8) closeInspection(app);
  if (input.answer && now > input.answer.until) input.answer = null;
  // A zoom the player asked for eases in by the frame's own time, before the follow reads the view.
  app.easeZoom(elapsed, app.theme.reducedMotion);
  if (app.touchPlacement && app.tool !== Tool.Select) return;
  const p = project(odin.position.x, odin.position.y),
    tx = p.x,
    ty = p.y - 32;
  // Soft: a share of the way each sixtieth of a second of the frame's own time, toward where he was at each of them,
  // so that a late or a missed frame does not jolt him on screen. The first frame, and a leap such as a return to the
  // camp, cut.
  const far = Math.hypot(tx - app.camera.x, ty - app.camera.y) * app.camera.zoom > Math.max(app.viewWidth, app.viewHeight),
    cut = !input.followed || far || app.theme.reducedMotion,
    from = input.aim ?? point(tx, ty);
  input.followed = true;
  input.aim = point(tx, ty);
  if (Math.abs(tx - app.camera.x) + Math.abs(ty - app.camera.y) < 0.02) return;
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
/** The act in reach that lies, from Odin, the way the thumb slid; the nearest such thing to that line. */
function actToward(app: GameCommandApp, dx: number, dy: number): OdinAct | null {
  const odin = odinOf(app.town)!,
    from = app.toScreen(odin.position),
    length = Math.hypot(dx, dy) || 1;
  let best: OdinAct | null = null,
    score = odinRules.slideCone;
  for (const act of actsInReach(app.town)) {
    const at = app.toScreen(act.at),
      ux = at.x - from.x,
      uy = at.y - from.y,
      gap = Math.hypot(ux, uy);
    if (gap < 1) continue;
    // Of two things the same way the nearer is meant.
    const fit = (ux * dx + uy * dy) / (gap * length) - gap * 0.0004;
    if (fit > score) [best, score] = [act, fit];
  }
  return best;
}
/** The touch Act button: a tap does the act on the prompt; held and slid, it is turned to a thing and done on release. */
function thumbAct(app: GameCommandApp, button: Rect, pressed: boolean): void {
  const town = app.town,
    input = inputOf(town);
  if (pressed) {
    if (!input.thumb) {
      input.thumb = { slid: false };
      input.holding = true;
      input.held = actInReach(town);
    }
    const at = app.context.pointer(),
      dx = at.x - (button.x + button.w / 2),
      dy = at.y - (button.y + button.h / 2);
    if (Math.hypot(dx, dy) > button.w / 2 + odinRules.slideOff) {
      input.thumb.slid = true;
      input.held = actToward(app, dx, dy);
    } else if (input.thumb.slid) {
      // Back on the button: the act of the prompt again.
      input.thumb.slid = false;
      input.held = actInReach(town);
    }
  } else if (input.thumb) {
    const held = input.held;
    input.thumb = input.held = null;
    input.holding = false;
    commit(app, held);
  }
}
/** The target mark, enlarged above the thumb: the verb and the name of what it is turned to. */
function thumbMark(app: GameCommandApp): void {
  const input = inputOf(app.town);
  if (!input.thumb?.slid) return;
  const c = app.context,
    at = c.pointer(),
    act = input.held,
    ref = act ? actRecipient(app) : null,
    name = ref ? (worldTarget(app, ref)?.name ?? '') : '',
    word = act ? act.word : 'Nothing there',
    size = act ? 18 : 13,
    w = Math.max(c.textWidth(word, size, true), name ? c.textWidth(name, 12, false) : 0) + 24,
    h = name ? 50 : 32,
    r = new Rect(Math.round(Math.min(Math.max(8, at.x - w / 2), app.viewWidth - w - 8)), Math.round(Math.max(8, at.y - 64 - h)), w, h);
  tag(c, r);
  c.text(new Rect(r.x, r.y + 5, r.w, 24), word, app.theme.ink, size, true, Align.Center);
  if (name) c.text(new Rect(r.x + 4, r.y + 29, r.w - 8, 16), name, app.theme.ink, 12, false, Align.Center);
}
/** Q shows and hides the arc; on touch its handle does. Every key works the same while it is hidden. */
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
/** The glyph of what Act would do. */
function actGlyph(act: OdinAct | null): HudGlyph {
  if (!act) return 'hold';
  if (act.kind === 'attack' || act.kind === 'siege' || act.kind === 'hunt') return 'attack';
  if (act.kind === 'build') return 'build';
  if (act.kind === 'dig') return 'roads';
  if (act.kind === 'open') return 'storage';
  if (act.kind === 'wake') return 'wake';
  return 'work';
}
/** Minus or plus as solid bars. */
function sign(app: GameCommandApp, x: number, y: number, plus: boolean, color: Color): void {
  const c = app.context,
    arm = app.touchMode ? 7 : 6,
    thick = app.touchMode ? 3 : 2.6;
  c.rect(new Rect(x - arm, y - thick / 2, arm * 2, thick), color, 1);
  if (plus) c.rect(new Rect(x - thick / 2, y - arm, thick, arm * 2), color, 1);
}
/** The share and the heads that follow ("25%", a figure, "3") on a strip of paper beside the fewer and more tiles. */
function shareCount(app: GameCommandApp, r: Rect, following: number): void {
  const c = app.context,
    ink = app.theme.ink,
    part = `${Math.round(app.town.band.share * 100)}%`,
    heads = String(following),
    size = 12,
    figure = 10,
    width = c.textWidth(part, size, true) + 6 + figure + c.textWidth(heads, size, true);
  tag(c, r);
  let x = r.x + (r.w - width) / 2;
  const y = r.y + (r.h - size - 4) / 2;
  c.text(new Rect(x, y, width, size + 4), part, ink, size, true);
  x += c.textWidth(part, size, true) + 6;
  hudGlyph(c, 'unit', x + figure / 2, y + size / 2 + 2, ink, 0.48);
  c.text(new Rect(x + figure, y, width, size + 4), heads, ink, size, true);
}
/** The joystick under the left thumb: its base a recess, its knob a raised round tile. */
function stickMark(app: GameCommandApp): void {
  const stick = inputOf(app.town).stick;
  if (!stick) return;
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
/**
 * The arc beside Odin (`odin-arc.ts`): Build, Inventory, Act, Call, Post and the share's fewer and more, with the
 * kinds on its outer ring and his level chip; the Act prompt and the answer to a call; on touch the joystick.
 */
export function odinHud(app: GameCommandApp, w: number, _h: number): void {
  if (!playingOdin(app)) return;
  const town = app.town,
    odin = odinOf(town)!,
    input = inputOf(town),
    c = app.context,
    t = app.theme,
    touch = app.touchMode,
    act = shownAct(app),
    at = app.toScreen(shownPosition(town, odin));
  if (app.guide.logOpen) return;
  siteNeedsTags(app);
  manaBar(app, town);
  acquiredCount(app, town);
  stickMark(app);
  // The arc keeps off the joystick under the left thumb.
  const stick = input.stick,
    reach = odinRules.stickReach + 24,
    arc = arcShown(app, stick ? [new Rect(stick.base.x - reach, stick.base.y - reach, reach * 2, reach * 2)] : []);
  if (!arc) return;
  const open = app.arcOpen,
    side = arc.side,
    panel = app.dockView !== DockView.Arc ? app.dockBounds : null,
    clearOfPanel = (r: Rect) => !panel || panel.intersect(r).w <= 0;
  // Hidden, the arc leaves Odin the small tag of what E would do, so the loop is never blind.
  if (!open && !touch && act && app.tool === Tool.Select) paperTag(app, at.x + 16, at.y - 48, `E  ${act.word}`);
  if (!open && !touch && act?.note) paperTag(app, at.x + 16, at.y - 22, act.note, 11);
  if (input.answer) paperTag(app, at.x + 16, at.y - 74, input.answer.text, 12);
  if (!open && !touch) {
    thumbMark(app);
    return;
  }
  const pointer = touch ? c.pointer() : app.mouse,
    near = arc.box.inset(-arcRules.near).contains(pointer.x, pointer.y) || !!input.thumb,
    strength = c.animate('odin/arc', near ? 1 : arcRules.quiet, 0.2);
  c.layer(new Rect(0, 0, w, app.viewHeight), () => {
    const d = arc.discs,
      band = bandMembers(town),
      key = (disc: Disc, letter: string) => {
        if (!touch) keyChip(c, disc, side, letter);
      },
      glyphTile = (
        id: string,
        slot: ArcSlot,
        glyph: HudGlyph,
        name: string,
        run: () => void,
        look: { enabled?: boolean; lit?: boolean } = {},
      ) => {
        const disc = d[slot],
          s = discTile(c, id, disc, run, look),
          ink = look.enabled === false ? t.muted : look.lit ? t.accentText : t.text;
        hudGlyph(c, glyph, disc.x, disc.y + s.lift, ink, disc.d / 52);
        key(disc, name.slice(-2, -1));
        if (!touch) tooltip(c, id, s.hovered, [name]);
        return s;
      };
    if (open) {
      glyphTile('odin/build', 'build', 'build', 'Build (B)', () => toggleBuild(app), {
        lit: app.dockView === DockView.Build || app.unlockFresh.size > 0,
      });
      glyphTile('odin/inventory', 'inventory', 'bag', 'Inventory (I)', () => toggleInventory(app), { lit: app.inventoryOpen });
      const following = band.length > 0 && !town.band.posted;
      glyphTile('odin/rally', 'call', 'attack', 'Call (F)', () => rally(app), { lit: following, enabled: sproutCount(town) > 0 });
      const posting = glyphTile('odin/post', 'post', 'hold', 'Post (G)', () => {
        post(app, input.postAt >= 0 && c.time() - input.postAt >= odinRules.release);
        input.postAt = -1;
      }, { lit: town.band.posted, enabled: band.length > 0 || town.band.share > 0 });
      // A long press of Post sends the band back to its work.
      if (posting.pressed && input.postAt < 0) input.postAt = c.time();
      for (const [id, slot, by, name] of [
        ['odin/share-fewer', 'fewer', -1, 'Fewer follow (Z)'],
        ['odin/share-more', 'more', 1, 'More follow (X)'],
      ] as const) {
        const enabled = by < 0 ? town.band.share > 0 : town.band.share < 1,
          disc = d[slot],
          s = discTile(c, id, disc, () => share(app, by), { enabled });
        sign(app, disc.x, disc.y + s.lift, by > 0, enabled ? t.text : t.muted);
        key(disc, name.slice(-2, -1));
        if (!touch) tooltip(c, id, s.hovered, [name]);
      }
      shareCount(app, arc.count, band.length);
      unitTypeTiles(app, arc.kinds, side);
      board(c, arc.chip);
      treeBornChip(app, arc.chip);
    }
    // Act: the largest, at his hand. A tap does the act of the prompt; on touch, held and slid it is turned to a thing.
    const actDisc = d.act,
      actRect = discRect(actDisc),
      tapped = () => (input.thumb ? thumbAct(app, actRect, false) : commit(app, touch ? actInReach(town) : choice(app))),
      s = discTile(c, 'odin/act', actDisc, tapped, { lit: !!act, enabled: !!act || !!input.thumb });
    if (touch) {
      thumbAct(app, actRect, s.pressed);
      // "Give life: warrior" stands in the tile on two lines: the verb, then what the tree's children will be.
      const [verb, kind] = (act?.word ?? 'Act').split(': '),
        ink = act ? t.accentText : t.muted,
        inner = actDisc.d - 10;
      if (kind) {
        c.text(new Rect(actDisc.x - inner / 2, actDisc.y + s.lift - 15, inner, 16), verb, ink, 12, true, Align.Center);
        c.text(new Rect(actDisc.x - inner / 2, actDisc.y + s.lift + 1, inner, 14), kind, ink, 11, true, Align.Center);
      } else c.text(new Rect(actDisc.x - inner / 2, actDisc.y + s.lift - 9, inner, 18), verb, ink, 13, true, Align.Center);
      if (arc.handle) {
        const handle = arc.handle,
          h = discTile(c, 'odin/arc', handle, () => toggleArc(app), { lit: open });
        hudGlyph(c, open ? 'close' : 'more', handle.x, handle.y + h.lift, open ? t.accentText : t.text, 0.7);
      }
    } else {
      hudGlyph(c, actGlyph(act), actDisc.x, actDisc.y + s.lift, act ? t.accentText : t.muted, 1.05);
      // The verb and its recipient on a tag beside the tile, E first; why the act is this one, under it.
      if (act) {
        const tagged = sideTag(c, actDisc, side, `E  ${act.word}`, w, 13);
        if (act.note && clearOfPanel(tagged)) sideTag(c, actDisc, side, act.note, w, 11, 26);
      } else sideTag(c, actDisc, side, 'E  Act', w, 12);
    }
  }, Math.round(255 * strength));
  thumbMark(app);
}
