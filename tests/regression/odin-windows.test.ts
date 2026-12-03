import { expect, it, vi } from 'vitest';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { Tool } from '../../packages/engine/src/game-tools';
import { EventType, Rect, type Context } from '../../packages/native-ui/src';
import { odinEvent } from '../../apps/web/src/native/odin-controls';
import { nearestLifeTree } from '../../apps/web/src/native/placement-mode';
import { odinOf } from '../../packages/engine/src/odin-identity';
import { letGoPanel, panelHeader, placedPanel } from '../../apps/web/src/native/panel-places';
import { panelAtFoot } from '../../apps/web/src/native/game-windows';
import { Camera } from '../../packages/engine/src/geometry';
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
