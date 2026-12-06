import { expect, it, vi } from 'vitest';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { Tool } from '../../packages/engine/src/game-tools';
import { EventType, Rect, type Context } from '../../packages/native-ui/src';
import { odinEvent } from '../../apps/web/src/native/odin-controls';
import { nearestLifeTree } from '../../apps/web/src/native/placement-mode';
import { odinOf } from '../../packages/engine/src/odin-identity';
import { letGoPanel, panelHeader, placedPanel } from '../../apps/web/src/native/panel-places';
import { panelAtFoot } from '../../apps/web/src/native/game-windows';
import { Camera, point, project } from '../../packages/engine/src/geometry';
import { sproutCount } from '../../packages/engine/src/sprouts';
import { sproutRules } from '../../packages/engine/src/sprout-rules';
import { Monster } from '../../packages/engine/src/person';
import type { GameCommandApp } from '../../apps/web/src/native/game-commands';
import type { AppEvent } from '../../packages/native-ui/src';

function playing() {
  const app = {
    town: newOdinTown(5),
    context: { inModal: () => false, textFocused: () => false, controlAt: () => false },
    arcOpen: false,
    tool: Tool.Select,
    roadPress: null,
    pointerMove: vi.fn(),
    inventoryOpen: false,
    selected: -1,
    globalCard: -1,
    selectTool(tool: Tool) {
      this.tool = tool;
    },
    cancelStroke: vi.fn(),
    closeBuildMenu() {
      this.globalCard = -1;
    },
    cue: vi.fn(),
  };
  return app;
}
/** No tree Odin could give life stands near him, so a right click has nothing to give. */
function bare(app: ReturnType<typeof playing>) {
  const odin = odinOf(app.town)!,
    world = app.town.world;
  for (let y = Math.floor(odin.position.y) - 8; y <= odin.position.y + 8; ++y)
    for (let x = Math.floor(odin.position.x) - 8; x <= odin.position.x + 8; ++x) world.tiles[y * world.width() + x].trees = 0;
  return app;
}
const rightClick = (app: object) =>
  odinEvent(app as unknown as GameCommandApp, { type: 'PointerDown', x: 400, y: 300, button: 3 } as AppEvent);
const keyEvent = (app: object, type: 'KeyDown' | 'KeyUp', code: string, repeat = false) =>
  odinEvent(app as GameCommandApp, { type, code, text: code === 'KeyD' ? 'd' : 'shift', repeat } as AppEvent);
function onlyTree(app: ReturnType<typeof playing>) {
  const { town } = app, tree = nearestLifeTree(town)!, count = town.world.tiles[tree.id].trees;
  bare(app);
  town.world.tiles[tree.id].trees = count;
  return tree;
}

it('a right click with nothing in hand and no tree near shows and hides the arc as Q does', () => {
  const app = bare(playing());
  rightClick(app);
  expect(app.arcOpen).toBe(true);
  rightClick(app);
  expect(app.arcOpen).toBe(false);
});

// The user, 2026-12-03: right click and Shift no longer go by the pointer; mashed, they give the nearest tree life.
it('a right click with a tree near gives the nearest tree life wherever the pointer is, and keeps to it', () => {
  const app = playing(),
    tree = nearestLifeTree(app.town)!;
  expect(tree).not.toBeNull();
  rightClick(app);
  expect([app.town.giving?.cell, app.arcOpen]).toEqual([tree.id, false]);
  rightClick(app);
  expect(app.town.giving?.cell).toBe(tree.id);
});

it('counts both Shift keys beside a tree while D is held and keeps walking in the same direction', () => {
  const app = playing(), { town } = app, odin = odinOf(town)!;
  const tree = onlyTree(app);
  odin.position = point(tree.at.x - 0.8, tree.at.y + 0.8);
  const start = project(odin.position.x, odin.position.y).x;
  keyEvent(app, 'KeyDown', 'KeyD');
  const direction = town.odinDirection;
  for (let i = 0; i < sproutRules.giveSteps; ++i) {
    const key = i % 2 ? 'ShiftRight' : 'ShiftLeft';
    keyEvent(app, 'KeyDown', key);
    keyEvent(app, 'KeyDown', key, true);
    keyEvent(app, 'KeyUp', key);
    expect(town.giving?.cell).toBe(tree.id);
    expect(town.odinDirection).toEqual(direction);
    town.advance(8 / 60);
    if (i < sproutRules.giveSteps - 1) expect(town.giving?.done).toBe((i + 1) / sproutRules.giveSteps);
  }
  expect(sproutCount(town)).toBe(1);
  expect(project(odin.position.x, odin.position.y).x).toBeGreaterThan(start);
  expect(town.odinDirection).toEqual(direction);
  keyEvent(app, 'KeyUp', 'KeyD');
  expect(town.odinDirection).toBeUndefined();
});

it('approaches a distant tree on Shift after the direction key is released', () => {
  const app = playing(), { town } = app, odin = odinOf(town)!, tree = onlyTree(app);
  odin.position = point(tree.at.x + 1.35, tree.at.y - 1.35);
  keyEvent(app, 'KeyDown', 'KeyD');
  const direction = town.odinDirection;
  keyEvent(app, 'KeyDown', 'ShiftRight');
  keyEvent(app, 'KeyUp', 'ShiftRight');
  expect(town.giving).toBeNull();
  expect(town.odinDirection).toEqual(direction);
  keyEvent(app, 'KeyUp', 'KeyD');
  keyEvent(app, 'KeyDown', 'ShiftRight');
  keyEvent(app, 'KeyUp', 'ShiftRight');
  expect(town.giving).toMatchObject({ cell: tree.id, pending: 1 });
  expect(odin.moving()).toBe(true);
});

it('acts on a nearby enemy with Shift while walking past a tree outside giving reach', () => {
  const app = playing(), { town } = app, odin = odinOf(town)!, tree = onlyTree(app);
  odin.position = point(tree.at.x + 1.35, tree.at.y - 1.35);
  const foe = new Monster(town.nextMonster++, 0, point(odin.position.x + 2, odin.position.y));
  town.reveal(foe.position.x, foe.position.y, 3);
  town.beasts.push(foe);
  keyEvent(app, 'KeyDown', 'KeyD');
  // Some keyboard events supply only the key name.
  keyEvent(app, 'KeyDown', '');
  keyEvent(app, 'KeyUp', '');
  expect(odin.foe).toBe(foe.id);
  expect(town.giving).toBeNull();
});

it('a right click puts down the tool in hand or closes a window before it touches the arc', () => {
  const app = bare(playing());
  app.tool = Tool.Road;
  rightClick(app);
  expect([app.tool, app.arcOpen]).toEqual([Tool.Select, false]);
  app.globalCard = 0;
  rightClick(app);
  expect([app.globalCard, app.arcOpen]).toEqual([-1, false]);
  app.inventoryOpen = true;
  rightClick(app);
  expect([app.inventoryOpen, app.arcOpen]).toEqual([false, false]);
});

it('a window moved by its header opens where it was left after it is closed', () => {
  const owner = {};
  let handler: ((event: { type: EventType; x: number; y: number }) => void) | undefined;
  const c = { control: (_id: string, _r: Rect, on: typeof handler) => (handler = on) } as unknown as Context;
  panelHeader(c, owner, 'inventory', new Rect(500, 300, 200, 120), 36);
  handler!({ type: EventType.Press, x: 510, y: 310 });
  handler!({ type: EventType.Drag, x: 110, y: 210 });
  handler!({ type: EventType.Release, x: 110, y: 210 });
  letGoPanel(owner, 'inventory');
  const beside = new Rect(500, 300, 200, 120);
  expect(placedPanel(owner, 'inventory', beside, 1280, 800)).toEqual(new Rect(100, 200, 200, 120));
  // Kept on the screen when the window has shrunk since.
  expect(placedPanel(owner, 'inventory', beside, 250, 260)).toEqual(new Rect(50, 140, 200, 120));
  // A window never moved opens where it first opens (`panelAtFoot`).
  expect(placedPanel(owner, 'build', beside, 1280, 800)).toBe(beside);
});

it('with a mouse a window never moved first opens at the foot of the screen in the middle, on the top of Odin\'s menu', () => {
  const view = {
    town: newOdinTown(5),
    touchMode: false,
    viewWidth: 1440,
    viewHeight: 900,
    camera: new Camera(0, 0, 1.4),
    timeExpanded: false,
    timePanelBounds: new Rect(),
    context: { textWidth: (text: string, size: number) => text.length * size * 0.55, controlBounds: () => [] },
    renderer: null,
    toScreen: (at: { x: number; y: number }) => at,
  } as never;
  // The menu's cards are 64 pixels tall, eight above the bottom. The window opens 12 pixels above it.
  expect(panelAtFoot(view, 480, 148)).toEqual(new Rect(480, 668, 480, 148));
});
