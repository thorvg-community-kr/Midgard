// The one way of playing: the player is Odin. He walks by keys, by a held pointer or by a click; Act does what the
// thing in front of him calls for; Build opens the build menu; the share, Call and Post lead the band
// (Rally and Post in a game of residents).
import { stockOpen, toggleStock } from './stock-panel';
import { treeBornGame } from '../../../../packages/engine/src/sprouts';
import { project, point, unproject, distance, type Point } from '../../../../packages/engine/src/geometry';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import { steerOdin, walkOdin } from '../../../../packages/engine/src/odin-player';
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
import { bandMembers, dismissBand, postBand, rallyBand, sharedBand, stepShare } from '../../../../packages/engine/src/odin-band';
import { Tool, drawsArea } from '../../../../packages/engine/src/game-tools';
import { isCraftStation } from '../../../../packages/engine/src/equipment';
import { openUnitWindow } from './unit-window';
import type { Town } from '../../../../packages/engine/src/town';
import { Align, button, ButtonStyle, Rect, tag } from '../../../../packages/native-ui/src';
import { Cue } from '../../../../packages/native-audio/src/sound-types';
import type { GameCommandApp } from './game-commands';
import type { AppEvent } from './application-contracts';
import { cachedWorldHit, worldTarget, type WorldObjectRef } from './world-targets';
import { openStation } from './craft-station-hud';
import { fireSkill, cursorGround, callingSkills } from './skill-commands';
import { DockView, type GameAppState } from './game-app-state';
import { hudGlyph } from './hud-glyphs';
import { siteNeedsTags } from './site-needs-tag';
import { odinSkillTiles, useOdinSkill } from './odin-skill-tiles';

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
  input.press = input.pressed = input.held = input.thumb = null;
  input.holding = false;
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
const urgent = (act: OdinAct): boolean => act.kind === 'raise' || act.kind === 'attack' || act.kind === 'siege';
/**
 * What a press of Act would do now: the thing under the pointer, else the nearest in reach. A pointer that only
 * rests on a tree or a house never takes Act from someone to raise or something to strike.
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
    act.kind === 'raise' || act.kind === 'meet'
      ? 'person'
      : act.kind === 'attack'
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
  const town = app.town;
  if (act.kind === 'open') {
    const place = town.building(act.id);
    if (!place) return;
    if (isCraftStation(place.kind)) openStation(app, place);
    else app.selectBuilding(place.id);
  } else {
    const p = town.person(act.id);
    if (!p) return;
    openUnitWindow(app, p);
  }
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
/**
 * Has one fallen resident raised from wherever Odin stands, by the rule of Act: the alert that someone is down
 * and the row of the fallen do this. False when nobody can go.
 */
export function raiseFallen(app: Pick<GameAppState, 'town' | 'status'>, id: number): boolean {
  const act = actOn(app.town, 'person', id),
    name = app.town.person(id)?.name ?? '';
  if (act?.kind === 'raise' && performAct(app.town, act)) {
    app.status = '';
    return true;
  }
  app.status = `No one can reach ${name}`;
  return false;
}
function toggleBuild(app: GameCommandApp): void {
  const open = app.globalCard >= 0;
  app.selectTool(Tool.Select);
  closeInspection(app);
  app.globalCard = open ? -1 : 0;
  app.drawerPinned = !open;
  app.drawerSuppressed = false;
}
/** Odin's call carries over the blows of a fight; a call nobody answers is only a click. */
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
    text: count ? `${count} follow` : sharedBand(town) ? 'Nobody follows' : everyone ? 'No fighters yet' : 'No fighters in earshot',
    until: now + odinRules.answerSeconds,
  };
  rallyCallCue(app, count);
}
function post(app: GameCommandApp, release: boolean): void {
  const town = app.town,
    input = inputOf(town),
    // With tree children a long press also sets the share to none, whether or not anyone follows yet.
    emptied = release && sharedBand(town) && town.band.share > 0,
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
function bandSkill(app: GameCommandApp, slot: number): void {
  // Where the people are tree children the keys are Odin's own skills.
  if (useOdinSkill(app, slot)) return;
  // Tree children have no skills: with them the two keys are free.
  if (sharedBand(app.town)) return;
  const ids = bandMembers(app.town).map((p) => p.id);
  if (ids.length) fireSkill(app, ids, slot, cursorGround(app));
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
  } else if (key === 'keyi') {
    if (first) toggleStock(app);
  } else if (key === 'keyf') {
    if (first) rally(app);
  } else if (key === 'keyg') {
    if (first) input.postAt = app.context.time();
    else if (!down && input.postAt >= 0) {
      post(app, app.context.time() - input.postAt >= odinRules.release);
      input.postAt = -1;
    }
  } else if (key === 'keyz' || key === 'keyx') {
    if (first && sharedBand(town)) share(app, key === 'keyz' ? -1 : 1);
  } else if (key === 'digit1' || raw === '1') {
    if (first) bandSkill(app, 0);
  } else if (key === 'digit2' || raw === '2') {
    if (first) bandSkill(app, 1);
  } else if (key === 'digit3' || raw === '3') {
    if (first) bandSkill(app, 2);
  } else if (key === 'keyr' && app.tool !== Tool.Select) return false;
  // Every other key is the player's to press without effect: no letter picks a building or gives an order.
  return true;
}
function worldPoint(app: GameCommandApp, screen: Point): Point {
  const pos = app.camera.toWorld(screen, app.viewWidth, app.viewHeight);
  return unproject(pos.x, pos.y);
}
function pointerEvent(app: GameCommandApp, event: AppEvent): boolean {
  const town = app.town,
    input = inputOf(town),
    screen = point(event.x, event.y),
    touch = event.pointerType === 'touch';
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
    if (drawsArea(app.tool) && app.outline.length >= 3) app.finish();
    else if (app.roadPress) app.cancelStroke();
    else if (app.tool !== Tool.Select) app.selectTool(Tool.Select);
    else closeInspection(app);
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
  if (event.type === 'KeyDown' || event.type === 'KeyUp') return keyEvent(app, event);
  if (event.type === 'Wheel' || event.type === 'Text') return false;
  return pointerEvent(app, event);
}
/** Once a frame: the view stays on Odin, a held pointer leads him, and an act that waited for his arrival is done. */
export function odinFrame(app: GameCommandApp): void {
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
  // A panel Odin opened closes when he has walked away from its building.
  const looked = town.building(app.selected);
  if (looked && distance(looked.door(), odin.position) > 6 && distance(looked.center, odin.position) > 8) closeInspection(app);
  if (input.answer && now > input.answer.until) input.answer = null;
  // A newcomer's close-up holds the view until it ends or the player's next input lets it go.
  if (app.residentArrival?.placed) return;
  if (app.touchPlacement && app.tool !== Tool.Select) return;
  const p = project(odin.position.x, odin.position.y),
    tx = p.x,
    ty = p.y - 32;
  // Soft: a share of the way each frame. The first frame, and a leap such as a return to the camp, cut.
  const far = Math.hypot(tx - app.camera.x, ty - app.camera.y) * app.camera.zoom > Math.max(app.viewWidth, app.viewHeight);
  const share = !input.followed || far || app.theme.reducedMotion ? 1 : odinRules.follow;
  input.followed = true;
  if (Math.abs(tx - app.camera.x) + Math.abs(ty - app.camera.y) < 0.02) return;
  app.camera.x += (tx - app.camera.x) * share;
  app.camera.y += (ty - app.camera.y) * share;
  app.renderer.invalidatePresentation();
  app.hoveredWorldTarget = null;
}
export function resumeOdinControls(app: GameCommandApp): void {
  if (!playingOdin(app)) return;
  clearOdinInput(app.town);
  inputOf(app.town).followed = false;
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
const tile = (touch: boolean) => (touch ? 56 : 40);
/** The share's tile: wide enough for "100%", the figure and three digits between the two keys' letters. */
const shareWidth = (touch: boolean) => (touch ? 112 : 108);
/**
 * Where the dock stands: its tiles at the bottom, in the middle with a mouse, by the right thumb on touch.
 * With tree children the share takes two tiles' width between Build and Call.
 */
export function odinDockBounds(app: Pick<GameAppState, 'touchMode' | 'town'>, w: number, h: number): Rect {
  const size = tile(app.touchMode),
    shared = !!app.town && sharedBand(app.town),
    // With tree children the share takes two tiles' width between Build and Call, and the stock is the last tile.
    items = shared ? 5 : 3,
    tiles = size * (shared ? 4 : 3) + (shared ? shareWidth(app.touchMode) : 0),
    width = app.touchMode ? tiles + 8 * (items + 1) : tiles + 6 * (items + 1) + 150;
  return new Rect((w - width) / 2, h - size - 28, width, size + 16);
}
function dockTile(app: GameCommandApp, id: string, r: Rect, glyph: 'build' | 'attack' | 'hold' | 'bag', word: string, key: string, run: () => void, lit = false) {
  const c = app.context,
    t = app.theme,
    s = button(c, id, r, '', run, lit ? ButtonStyle.Primary : ButtonStyle.Default),
    lift = s.lift ?? 0,
    color = lit ? t.accentText : t.text;
  hudGlyph(c, glyph, r.x + r.w / 2, r.y + r.h / 2 - 7 + lift, color, app.touchMode ? 0.95 : 0.75);
  c.text(new Rect(r.x + 1, r.y + r.h - 17 + lift, r.w - 2, 15), word, color, 10, true, Align.Center);
  // The key that does the same, in the tile's corner.
  if (!app.touchMode) c.text(new Rect(r.x + 4, r.y + 2 + lift, 12, 12), key, color, 9, true);
  return s;
}
/**
 * The share: one tile in two halves. Across it stand the share and, beside a small figure, how many follow;
 * the left half takes fewer and the right half more, each marked with its sign.
 */
function shareTile(app: GameCommandApp, r: Rect, following: number): void {
  const c = app.context,
    t = app.theme,
    band = app.town.band,
    touch = app.touchMode,
    half = r.w / 2,
    halves = [
      { id: 'odin/share-fewer', key: 'Z', by: -1 as const, open: band.share > 0 },
      { id: 'odin/share-more', key: 'X', by: 1 as const, open: band.share < 1 },
    ];
  let lift = 0;
  halves.forEach((side, i) => {
    const rect = new Rect(r.x + i * half, r.y, half, r.h),
      s = button(c, side.id, rect, '', () => share(app, side.by), side.open ? ButtonStyle.Default : ButtonStyle.Quiet, side.open),
      down = s.lift ?? 0,
      color = side.open ? t.text : t.muted,
      arm = touch ? 7 : 5,
      thick = touch ? 3 : 2.4,
      cx = rect.x + rect.w / 2,
      cy = rect.y + rect.h - (touch ? 14 : 10) + down;
    lift = Math.max(lift, down);
    // Minus and plus as solid bars: fewer on the left, more on the right.
    c.rect(new Rect(cx - arm, cy - thick / 2, arm * 2, thick), color, 1);
    if (i) c.rect(new Rect(cx - thick / 2, cy - arm, thick, arm * 2), color, 1);
    if (!touch) c.text(new Rect(i ? rect.x + rect.w - 13 : rect.x + 4, rect.y + 2 + down, 12, 12), side.key, color, 9, true);
  });
  // Across both halves: the share, then a figure and the heads that follow.
  const size = touch ? 16 : 13,
    color = following ? t.text : t.muted,
    part = `${Math.round(band.share * 100)}%`,
    heads = String(following),
    figure = touch ? 13 : 11,
    width = c.textWidth(part, size, true) + 7 + figure + c.textWidth(heads, size, true),
    y = r.y + (touch ? 9 : 5) + lift;
  let x = r.x + (r.w - width) / 2;
  c.text(new Rect(x, y, width, size + 4), part, color, size, true);
  x += c.textWidth(part, size, true) + 7;
  hudGlyph(c, 'unit', x + figure / 2, y + size / 2 + 2, color, touch ? 0.62 : 0.52);
  c.text(new Rect(x + figure, y, width, size + 4), heads, color, size, true);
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
/** The dock (Build, the share or Rally, Call, Post), the Act prompt beside Odin and the answer to a call. */
export function odinHud(app: GameCommandApp, w: number, h: number): void {
  if (!playingOdin(app)) return;
  const town = app.town,
    odin = odinOf(town)!,
    input = inputOf(town),
    c = app.context,
    t = app.theme,
    touch = app.touchMode,
    act = shownAct(app),
    at = app.toScreen(odin.position),
    band = bandMembers(town),
    quiet = app.rosterOpen || !!app.prayer || app.guide.logOpen;
  if (quiet) return;
  siteNeedsTags(app);
  if (input.answer) paperTag(app, at.x + 16, at.y - 74, input.answer.text, 12);
  if (act && !touch) paperTag(app, at.x + 16, at.y - 48, `E  ${act.word}`);
  // Why the act is this one and not another, in a smaller line under it.
  if (act?.note) paperTag(app, at.x + 16, at.y - 22, act.note, 11);
  if (app.dockView !== DockView.Handle || app.tool !== Tool.Select) return;
  // The tiles stand where the dock comes to rest, as soon as most of it is there.
  if (app.dockProgress < 0.5) return;
  const r = app.dockTarget,
    size = tile(touch),
    gap = touch ? 8 : 6;
  let x = r.x + gap;
  const y = r.y + 8;
  const next = () => {
    const rect = new Rect(x, y, size, size);
    x += size + gap;
    return rect;
  };
  dockTile(app, 'odin/build', next(), 'build', 'Build', 'B', () => toggleBuild(app), app.unlockFresh.size > 0);
  const shared = sharedBand(town),
    following = band.length > 0 && !town.band.posted;
  if (shared) {
    shareTile(app, new Rect(x, y, shareWidth(touch), size), band.length);
    x += shareWidth(touch) + gap;
    // The share's tile tells the count: this one only says what a press does.
    dockTile(app, 'odin/rally', next(), 'attack', 'Call', 'F', () => rally(app), following);
  } else dockTile(app, 'odin/rally', next(), 'attack', following ? `Rally ${band.length}` : 'Rally', 'F', () => rally(app), following);
  const posting = dockTile(app, 'odin/post', next(), 'hold', town.band.posted && !shared ? `Post ${band.length}` : 'Post', 'G', () => {
    post(app, input.postAt >= 0 && c.time() - input.postAt >= odinRules.release);
    input.postAt = -1;
  }, town.band.posted);
  if (treeBornGame(town)) dockTile(app, 'odin/stock', next(), 'bag', 'Stock', 'I', () => toggleStock(app), stockOpen(app));
  // A long press of Post sends the band back to its work.
  if (posting.pressed && input.postAt < 0) input.postAt = c.time();
  if (touch) {
    const big = new Rect(w - 96, r.y - 96, 84, 84);
    // A tap quicker than a frame never shows as pressed: it does the act of the prompt.
    const tapped = () => (input.thumb ? thumbAct(app, big, false) : commit(app, actInReach(town)));
    const s = button(c, 'odin/act', big, '', tapped, act ? ButtonStyle.Primary : ButtonStyle.Default, !!act || !!input.thumb);
    thumbAct(app, big, s.pressed);
    c.text(new Rect(big.x + 2, big.y + 30 + (s.lift ?? 0), big.w - 4, 24), act?.word ?? 'Act', act ? t.accentText : t.text, 14, true, Align.Center);
  } else {
    const words = new Rect(x + 6, y, r.x + r.w - x - 12, size);
    c.text(new Rect(words.x, words.y + 3, words.w, 16), act ? `E  ${act.word}` : 'E  Act', act ? t.text : t.muted, 12, true);
    c.text(new Rect(words.x, words.y + 21, words.w, 14), 'Walk  WASD or click', t.muted, 10, false);
  }
  if (odinSkillTiles(app, r, w) || !band.length || shared) return thumbMark(app);
  // The band's skills, compact: one tile a slot, fired by hand at the pointer.
  const skills = callingSkills(town, band.map((p) => p.id));
  [0, 1].forEach((slot) => {
    const holders = skills.filter((group) => group.slots[slot]?.holders.length);
    if (!holders.length) return;
    const ready = holders.some((group) => group.slots[slot].ready > 0),
      name = holders.length === 1 ? holders[0].slots[slot].spec.name : 'Skills',
      label = touch ? name : `${slot + 1}  ${name}`,
      width = c.textWidth(label, 11, true) + 20,
      // Beside the dock, clear of the notices above it.
      rect = touch
        ? new Rect(w - 12 - Math.max(84, width), r.y - 96 - 52 - slot * 50, Math.max(84, width), 44)
        : new Rect(r.x - Math.max(110, width) - 8, r.y + slot * 30, Math.max(110, width), 26);
    button(c, 'odin/skill-' + slot, rect, label, () => bandSkill(app, slot), ready ? ButtonStyle.Default : ButtonStyle.Quiet, ready, undefined, false, { fontSize: 11 });
  });
  thumbMark(app);
}
