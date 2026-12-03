// A building's window is a window of its own: a tap opens it wherever Odin stands, its place never reads his arc, and
// the strip of the tool in hand keeps off the ghost.
import { expect, it } from 'vitest';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { odinOf } from '../../packages/engine/src/odin-identity';
import { Structure } from '../../packages/engine/src/building-catalog';
import { Building } from '../../packages/engine/src/town-models';
import { Tool } from '../../packages/engine/src/game-tools';
import { Camera, project } from '../../packages/engine/src/geometry';
import { Rect } from '../../packages/native-ui/src';
import { odinEvent } from '../../apps/web/src/native/odin-controls';
import { keepBuildingWindow } from '../../apps/web/src/native/building-window';
import { windowFrame } from '../../apps/web/src/native/game-windows';
import { ghostRect, toolStripRect } from '../../apps/web/src/native/tool-strip';
import type { GameCommandApp } from '../../apps/web/src/native/game-commands';
import type { AppEvent } from '../../packages/native-ui/src';

function playing(touchMode: boolean) {
  const town = newOdinTown(5),
    odin = odinOf(town)!,
    tent = new Building(900, Structure.Tent, { x: odin.position.x + 12, y: odin.position.y - 4 }, 0, 0);
  tent.progress = 1;
  town.placed.push(tent);
  const at = project(odin.position.x, odin.position.y - 0.5);
  let now = 0;
  const app = {
    town,
    tent,
    touchMode,
    viewWidth: 1440,
    viewHeight: 900,
    camera: new Camera(at.x, at.y, 1.4),
    timeExpanded: false,
    timePanelBounds: new Rect(),
    mouse: { x: -1, y: -1 },
    touchPlacement: null as { x: number; y: number } | null,
    context: {
      inModal: () => false,
      textFocused: () => false,
      controlAt: () => false,
      time: () => now,
      setPointerPosition() {},
      textWidth: (text: string, size: number) => text.length * size * 0.55,
      controlBounds: () => [],
    },
    renderer: { pick: () => ({ kind: 'building', id: tent.id }) },
    arcOpen: false,
    tool: Tool.Select,
    selected: -1,
    globalCard: -1,
    inventoryOpen: false,
    roadPress: null,
    cues: [] as unknown[],
    selectTool(tool: Tool) {
      this.tool = tool;
    },
    toScreen: (p: { x: number; y: number }) => p,
    later: (seconds: number) => (now += seconds),
  };
  return app;
}
const send = (app: object, event: Partial<AppEvent>) => odinEvent(app as unknown as GameCommandApp, event as AppEvent);
const tap = (app: ReturnType<typeof playing>, x: number, y: number) => {
  const down = { type: 'PointerDown', x, y, button: 1, pointerType: 'touch' } as Partial<AppEvent> & { claim?: string };
  send(app, down);
  app.later(0.1);
  send(app, { type: 'PointerUp', x, y, button: 1, pointerType: 'touch', finger: down.claim as AppEvent['finger'] });
};

it('on touch a tap on a tent opens its window with Odin twelve tiles off, the drawer shut or open', () => {
  for (const arcOpen of [false, true]) {
    const app = playing(true);
    app.arcOpen = arcOpen;
    tap(app, 600, 300);
    expect(app.selected).toBe(app.tent.id);
  }
});

it('the window stays open until Odin is walked away from where he stood, then closes', () => {
  const app = playing(true),
    odin = odinOf(app.town)!;
  tap(app, 600, 300);
  keepBuildingWindow(app as never);
  odin.position = { x: odin.position.x + 5, y: odin.position.y };
  keepBuildingWindow(app as never);
  expect(app.selected).toBe(app.tent.id);
  odin.position = { x: odin.position.x + 2, y: odin.position.y };
  keepBuildingWindow(app as never);
  expect(app.selected).toBe(-1);
});

it("with a mouse a window first opens at the foot of the screen in the middle, on Odin's menu, shown or hidden", () => {
  const app = playing(false);
  const hidden = windowFrame(app as never, 'building', 440, 140);
  app.arcOpen = true;
  expect(windowFrame(app as never, 'building', 440, 140)).toEqual(hidden);
  expect(hidden).toEqual(new Rect(500, 676, 440, 140));
});

it('the strip of the tool in hand goes under the top band while the ghost stands where it would be at the foot', () => {
  const app = playing(false);
  app.tool = Tool.Tent;
  app.mouse = { x: 720, y: 850 };
  const strip = toolStripRect(app as never, 1440, 900)!,
    ghost = ghostRect(app as never)!,
    meet = strip.intersect(ghost);
  expect(meet.w > 0 && meet.h > 0).toBe(false);
  expect(strip.y).toBeLessThan(200);
  app.mouse = { x: 720, y: 300 };
  expect(toolStripRect(app as never, 1440, 900)!.y).toBe(900 - 12 - 70);
});
