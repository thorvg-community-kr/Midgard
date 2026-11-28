import { project, point, unproject } from '../../../../packages/engine/src/geometry';
import { firstPeopleDeed, noteOdinInput, odinOf } from '../../../../packages/engine/src/odin-identity';
import {
  createFirstPeople,
  steerOdin,
  walkOdin,
  orderOdinAttack,
} from '../../../../packages/engine/src/odin-player';
import { Order, Tool } from '../../../../packages/engine/src/game-tools';
import { structureSpec } from '../../../../packages/engine/src/building-catalog';
import { canControl } from '../../../../packages/engine/src/faction';
import type { Town } from '../../../../packages/engine/src/town';
import { button, ButtonStyle, Rect } from '../../../../packages/native-ui/src';
import { Cue } from '../../../../packages/native-audio/src/sound-types';
import { downedUnderCursor, type GameCommandApp } from './game-commands';
import type { AppEvent } from './application-contracts';
import { cachedWorldHit } from './world-targets';
import { holdPosition } from './army-orders';

const pressed = new WeakMap<Town, Set<string>>();
function movementKeys(town: Town): Set<string> {
  let keys = pressed.get(town);
  if (!keys) {
    keys = new Set();
    pressed.set(town, keys);
  }
  return keys;
}
export function pilotingOdin(app: GameCommandApp): boolean {
  return !!app.town?.odinPiloted && !!odinOf(app.town);
}
export function clearOdinInput(town?: Town): void {
  if (!town) return;
  if (town.odinDirection || town.odinPointerHeld) noteOdinInput(town);
  town.odinDirection = undefined;
  town.odinPointerHeld = false;
  pressed.get(town)?.clear();
}
function pilot(app: GameCommandApp, active: boolean): void {
  const town = app.town;
  clearOdinInput(town);
  town.odinPiloted = active;
  if (active) {
    noteOdinInput(town);
    app.selectTool(Tool.Select);
    app.chosen = [];
    app.selectedObjects = [];
    app.selected = -1;
    app.pan = point();
  }
}
export function resumeOdinControls(app: GameCommandApp): void {
  if (pilotingOdin(app)) pilot(app, true);
}
function summon(app: GameCommandApp): void {
  if (createFirstPeople(app.town)) app.cue(Cue.Complete);
}
function holdOdin(app: GameCommandApp, id: number): void {
  clearOdinInput(app.town);
  holdPosition(app, [id]);
}
export function followOdin(app: GameCommandApp): void {
  const town = app.town,
    odin = odinOf(town);
  if (!odin || town.titleShowcase) return;
  if (!town.odinPiloted) return;
  if (app.chosen.length || app.selected >= 0) {
    pilot(app, false);
    return;
  }
  if (app.tool !== Tool.Select) return;
  const p = project(odin.position.x, odin.position.y);
  app.camera.x = p.x;
  app.camera.y = p.y - 32;
}
export function odinHud(app: GameCommandApp, w: number, _h: number): void {
  const town = app.town;
  const odin = odinOf(town);
  if (!odin || town.titleShowcase) return;
  const active = town.odinPiloted,
    canCreate = !town.told.includes(firstPeopleDeed),
    small = w < 600;
  const width = small ? 120 : 156,
    height = app.touchMode ? 42 : 32;
  const x = app.touchMode || small ? w - width - 12 : 12,
    y = app.touchMode ? 80 : w < 900 ? 104 : 60;
  button(
    app.context,
    'odin/pilot',
    new Rect(x, y, width, height),
    active ? 'Settlement controls' : 'Control Odin',
    () => {
      pilot(app, !active);
      if (active) app.selectPeople([odin.id]);
    },
    ButtonStyle.Default,
    true,
    undefined,
    false,
    { fontSize: small ? 11 : 13 },
  );
  if (active && canCreate)
    button(
      app.context,
      'odin/people',
      new Rect(x, y + height + 5, width, height),
      app.touchMode ? 'Create the first people' : 'Create people (E)',
      () => summon(app),
      ButtonStyle.Primary,
      true,
      undefined,
      false,
      { fontSize: small ? 11 : 13 },
    );
  if (active)
    button(
      app.context,
      'odin/hold',
      new Rect(x, y + (canCreate ? 2 : 1) * (height + 5), width, height),
      odin.holding ? 'Resume auto' : 'Hold position',
      () => {
        if (!odin.holding) return holdOdin(app, odin.id);
        app.stoppedWork.delete(odin.id);
        town.orderStop([odin.id]);
        noteOdinInput(town);
        app.cue(Cue.Order);
      },
      odin.holding ? ButtonStyle.Primary : ButtonStyle.Default,
      canControl(odin, town.controlFaction),
      undefined,
      false,
      { fontSize: small ? 11 : 13 },
    );
}
const movement = new Set(['keyw', 'keya', 'keys', 'keyd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']);
export function odinEvent(app: GameCommandApp, event: AppEvent): boolean {
  const town = app.town,
    odin = odinOf(town);
  if (!odin) return false;
  if (event.type === 'PointerCancel' || app.context.inModal?.() || app.context.textFocused()) {
    clearOdinInput(town);
    return false;
  }
  if (event.type === 'PointerUp' && town.odinPointerHeld) {
    town.odinPointerHeld = false;
    noteOdinInput(town);
    return true;
  }
  if (
    (event.type === 'PointerDown' || event.type === 'PointerUp') &&
    (town.odinPiloted || app.chosen.includes(odin.id) || app.crew.includes(odin.id))
  )
    noteOdinInput(town);
  const modified = event.control || event.meta || event.alt;
  if (event.type === 'KeyDown' || event.type === 'KeyUp') {
    const raw = event.text.toLowerCase(),
      key = event.code?.toLowerCase() || (/^[a-z]$/.test(raw) ? 'key' + raw : raw);
    const down = event.type === 'KeyDown';
    if (modified && (down || !pressed.get(town)?.has(key))) return false;
    if (key === 'keyo' && event.shift) {
      if (down && !event.repeat) pilot(app, true);
      return true;
    }
    if (!town.odinPiloted) return false;
    if (key === 'keyh') {
      if (down && !event.repeat) holdOdin(app, odin.id);
      return true;
    }
    if (key === 'keye') {
      if (down && !event.repeat) summon(app);
      return true;
    }
    if (!movement.has(key)) return false;
    if (down && event.repeat) return true;
    const keys = movementKeys(town);
    if (down) keys.add(key);
    else if (!keys.delete(key)) return true;
    const has = (a: string, b: string) => Number(keys.has(a) || keys.has(b));
    steerOdin(
      town,
      unproject(
        has('keyd', 'arrowright') - has('keya', 'arrowleft'),
        has('keys', 'arrowdown') - has('keyw', 'arrowup'),
      ),
      keys.size > 0,
    );
    return true;
  }
  if (modified || event.type !== 'PointerDown' || app.context.controlAt(event.x, event.y)) return false;
  if (app.tool !== Tool.Select || app.pending !== Order.None || app.army.aim) return false;
  const screen = point(event.x, event.y);
  if (town.odinPiloted) app.pointerMove(screen.x, screen.y);
  const hit = town.odinPiloted ? cachedWorldHit(app) : app.renderer.pick(screen);
  if (!event.shift && event.button === 1 && hit?.kind === 'person' && hit.id === odin.id) {
    pilot(app, true);
    town.odinPointerHeld = true;
    return true;
  }
  if (!town.odinPiloted) return false;
  const building = hit?.kind === 'building' ? town.building(hit.id) : null;
  const worksite =
    building &&
    (event.button === 3 || !building.built() || building.health < 1 || structureSpec(building.kind).jobs > 0);
  if (
    worksite ||
    (!hit && downedUnderCursor(app)) ||
    hit?.kind === 'tree' ||
    hit?.kind === 'rock' ||
    hit?.kind === 'road' ||
    hit?.kind === 'field' ||
    hit?.kind === 'animal'
  ) {
    clearOdinInput(town);
    app.issueOrder(Order.Work, [odin.id]);
    town.odinPointerHeld = true;
    return true;
  }
  if (hit?.kind === 'person' || (event.button === 1 && hit?.kind === 'building')) {
    pilot(app, false);
    return false;
  }
  const pos = app.camera.toWorld(screen, app.viewWidth, app.viewHeight);
  if (hit?.kind === 'dungeon' || hit?.kind === 'monster') orderOdinAttack(town, hit.kind, hit.id);
  else walkOdin(town, unproject(pos.x, pos.y));
  town.odinPointerHeld = true;
  return true;
}
