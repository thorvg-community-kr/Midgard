import { beforeAll, afterAll, expect, it, vi } from 'vitest';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import ThorVG, { type ThorVGNamespace } from '@thorvg/webcanvas';
import { parseFontMetrics } from '../../packages/native-ui/src/fonts';
import { Context, Rect, Key, Cursor } from '../../packages/native-ui/src';
import { handleTouchEvent } from '../../apps/web/src/native/game-touch';
import { emptyEvent } from '../../apps/web/src/native/application-contracts';
import { Structure } from '../../packages/engine/src/building-catalog';
import { Building } from '../../packages/engine/src/town-models';
import { Town } from '../../packages/engine/src/town';
import { Calling, Role, Person, Race } from '../../packages/engine/src/person';
import { point } from '../../packages/engine/src/geometry';
import { GameAppState, DockView } from '../../apps/web/src/native/game-app-state';
import { koreanFont, locale } from '../../packages/localization/src';
import {
  renderDockContent,
  dismissBuildDrawer,
  taskbar,
} from '../../apps/web/src/native/game-context-dock';
import {
  commandCard,
  inspector,
  buildMenuBounds,
  openGroups,
  placementPanel,
  placementPanelBounds,
} from '../../apps/web/src/native/game-hud';
import { objectives } from '../../apps/web/src/native/game-objectives';
import { skyMural } from '../../apps/web/src/native/game-sky-hud';
import * as input from '../../apps/web/src/native/game-input';
import { PointerButton, Tool } from '../../packages/engine/src/game-tools';
import { actionButton } from '../../apps/web/src/native/hud-actions';
import {
  worldNameplateBounds,
  paintWorldNameplate,
  worldNameplateStyle,
} from '../../apps/web/src/native/world-nameplate';
import type { GameHudApp } from '../../apps/web/src/native/game-hud-contract';
import { closeInventory, inventoryWindow, toggleInventory } from '../../apps/web/src/native/inventory-window';
class Pixels {
  constructor(
    public data: Uint8ClampedArray,
    public width: number,
    public height: number,
  ) {}
}
class MemoryCanvas {
  pixels = new Uint8ClampedArray();
  constructor(
    public width: number,
    public height: number,
  ) {}
  getContext() {
    return {
      putImageData: (image: Pixels) => {
        this.pixels = image.data.slice();
      },
      clearRect() {},
    };
  }
}
let tvg: ThorVGNamespace;
beforeAll(async () => {
  vi.stubGlobal('OffscreenCanvas', MemoryCanvas);
  vi.stubGlobal('ImageData', Pixels);
  const bytes = readFileSync('node_modules/@thorvg/webcanvas/dist/thorvg.wasm');
  tvg = await ThorVG.init({
    renderer: 'sw',
    locateFile: () => `data:application/wasm;base64,${bytes.toString('base64')}`,
  });
});
afterAll(() => {
  tvg.term();
  vi.unstubAllGlobals();
});
function fixture(width = 880, height = 600) {
  const memory = new MemoryCanvas(width, height);
  const canvas = new tvg.Canvas(memory as any, {
    width,
    height,
    enableDevicePixelRatio: false,
  });
  const fonts = ['DejaVuSans', 'DejaVuSans-Bold'];
  if (locale() === 'KR') fonts.push(koreanFont, `${koreanFont}-Bold`);
  for (const font of fonts)
    tvg.Font.load(font, new Uint8Array(readFileSync(`public/assets/native-fonts/${font}.ttf`)));
  const metrics = Object.fromEntries(
    fonts.map((font) => [
      font,
      parseFontMetrics(new Uint8Array(readFileSync(`public/assets/native-fonts/${font}.ttf`))),
    ]),
  );
  const context = new Context(tvg, metrics),
    town = new Town(5, 32),
    app = new GameAppState(town, {} as any, context) as GameHudApp;
  const controls = vi.spyOn(context, 'control'),
    labels = vi.spyOn(context, 'text');
  canvas.add(context.scene());
  return {
    app,
    town,
    context,
    controls,
    labels,
    memory,
    capture(name: string) {
      const directory = process.env.GOLDFANTASY_UI_CAPTURE;
      if (!directory) return;
      mkdirSync(directory, { recursive: true });
      writeFileSync(`${directory}/${name}.rgba`, memory.pixels);
      writeFileSync(`${directory}/${name}.json`, JSON.stringify({ width, height }));
    },
    draw(fn: () => void) {
      controls.mockClear();
      labels.mockClear();
      context.begin(app.theme, new Rect(0, 0, width, height), 1);
      fn();
      context.end();
      canvas.update().render();
    },
    dispose() {
      canvas.remove();
      context.dispose();
      app.campResources.dispose();
      canvas.destroy();
    },
  };
}
it.each([
  [360, 740],
  [390, 844],
  [844, 390],
])('keeps mobile placement actions tappable at %ix%i', (width, height) => {
  const ui = fixture(width, height);
  try {
    ui.app.touchMode = true;
    ui.app.viewWidth = width;
    ui.app.viewHeight = height;
    ui.app.tool = Tool.Camp;
    ui.app.toolStructure = () => Structure.Camp;
    ui.app.touchPlacement = point(16, 16);
    ui.app.current.preview.valid = true;
    ui.app.confirmTouchPlacement = vi.fn();
    ui.app.rotate = vi.fn();
    const bounds = placementPanelBounds.call(ui.app, width, height);
    ui.draw(() => placementPanel.call(ui.app, bounds));
    const controls = ui.controls.mock.calls.filter(([id]) => id.startsWith('placement-'));
    expect(controls.map(([id]) => id)).toContain('placement-confirm');
    for (const [, r] of controls) {
      expect(r.w).toBeGreaterThanOrEqual(44);
      expect(r.h).toBeGreaterThanOrEqual(44);
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(width);
      expect(r.y + r.h).toBeLessThanOrEqual(height);
    }
    const confirm = controls.find(([id]) => id === 'placement-confirm')![1];
    ui.context.pointerDown(confirm.x + 10, confirm.y + 10);
    ui.context.pointerUp(confirm.x + 10, confirm.y + 10);
    expect(ui.app.confirmTouchPlacement).toHaveBeenCalledOnce();
  } finally {
    ui.dispose();
  }
});
it('opens the same inventory from the seat panel and from the dock: the seat\'s stores, a slot an icon and its count', () => {
  const ui = fixture(390, 844);
  try {
    const camp = new Building(20, Structure.Camp, point(16, 16), 0, 0);
    camp.progress = 1;
    ui.town.placed = [camp];
    ui.town.migrateSettlements();
    Object.assign(ui.town.stock(camp.id), { wood: 7, stone: 0, bones: 2, gold: 0, food: 0, water: 0 });
    ui.app.touchMode = true;
    const shown = () => {
      ui.draw(() => inventoryWindow(ui.app, 390, 844));
      return {
        slots: ui.controls.mock.calls.map(([id]) => id).filter((id) => id.startsWith('inventory/') && id !== 'inventory/close'),
        counts: ui.labels.mock.calls.map(([, text]) => text).filter((text) => /^\d+$/.test(text)),
      };
    };
    // The seat's panel: its Inventory button.
    ui.app.selected = camp.id;
    const height = inspector.call(ui.app, new Rect(0, 0, 366, 0), false),
      panel = new Rect(12, 844 - 12 - height, 366, height);
    ui.draw(() => inspector.call(ui.app, panel));
    const button = ui.controls.mock.calls.find(([id]) => id === 'seat/inventory')![1];
    ui.context.pointerDown(button.x + 10, button.y + 10);
    ui.context.pointerUp(button.x + 10, button.y + 10);
    expect([ui.app.inventoryOpen, ui.app.selected]).toEqual([true, -1]);
    const fromSeat = shown();
    // Wood and stone always stand, bones while held: icons and counts, no moves.
    expect(fromSeat).toEqual({ slots: ['inventory/2', 'inventory/3', 'inventory/9'], counts: ['7', '0', '2'] });
    // The dock's tile and I do the same.
    closeInventory(ui.app);
    toggleInventory(ui.app);
    expect(ui.app.inventoryOpen).toBe(true);
    expect(shown()).toEqual(fromSeat);
  } finally {
    ui.dispose();
  }
});
it('keeps mobile workplace staffing controls inside the inspector', () => {
  const ui = fixture(390, 844);
  try {
    const camp = new Building(0, Structure.Camp, point(16, 16), 0, 0),
      yard = new Building(20, Structure.Lumberyard, point(18, 16), 0, 0);
    camp.progress = yard.progress = 1;
    ui.town.placed = [camp, yard];
    ui.app.touchMode = true;
    ui.app.selected = yard.id;
    const panel = new Rect(12, 500, 366, 332);
    ui.draw(() => inspector.call(ui.app, panel));
    for (const id of ['workers-less', 'workers-more']) {
      const r = ui.controls.mock.calls.find(([key]) => key === id)![1];
      expect(r.w).toBeGreaterThanOrEqual(44);
      expect(r.h).toBeGreaterThanOrEqual(44);
      expect(r.x).toBeGreaterThanOrEqual(panel.x);
      expect(r.x + r.w).toBeLessThanOrEqual(panel.x + panel.w);
    }
  } finally {
    ui.dispose();
  }
});
it.each([
  [Cursor.Default, ''],
  [Cursor.Text, 'tap'],
])('clears touch button focus while retaining text input focus (%s)', (cursor, expected) => {
  const ui = fixture(390, 844);
  try {
    const app = Object.assign(ui.app, {
      pointerMove: (x: number, y: number) => ui.context.pointerMove(x, y),
      pointerUp: (x: number, y: number) => ui.context.pointerUp(x, y),
    });
    ui.draw(() =>
      ui.context.control(
        'tap',
        new Rect(100, 100, 44, 44),
        () => {},
        true,
        true,
        false,
        false,
        cursor as Cursor,
      ),
    );
    ui.context.pointerDown(110, 110);
    app.touchGesture = { start: point(110, 110), last: point(110, 110), mode: 'ui' };
    handleTouchEvent.call(app as any, { ...emptyEvent('PointerUp'), x: 110, y: 110, pointerType: 'touch' });
    expect(ui.context.focused()).toBe(expected);
  } finally {
    ui.dispose();
  }
});
it('keeps mobile quests collapsed and removes their hit shield during placement', () => {
  const ui = fixture(390, 844);
  try {
    ui.app.touchMode = true;
    ui.app.reducedMotion = () => true;
    ui.app.dockBounds = new Rect(12, 650, 366, 182);
    ui.draw(() => objectives.call(ui.app, 390, 844, 64));
    const panel = ui.controls.mock.calls.find(([id]) => id === 'objectives-panel')![1];
    const toggle = ui.controls.mock.calls.find(([id]) => id === 'objectives-toggle')![1];
    expect(panel.h).toBe(44);
    expect(panel.w).toBeLessThan(200);
    expect(toggle.h).toBe(44);
    expect(ui.labels.mock.calls.some(([, text]) => text.startsWith('Quests '))).toBe(true);
    ui.app.tool = Tool.Camp;
    ui.draw(() => objectives.call(ui.app, 390, 844, 64));
    expect(ui.controls.mock.calls.some(([id]) => id === 'objectives-panel')).toBe(false);
  } finally {
    ui.dispose();
  }
});
it('draws action tooltips after clipped icons and outside every control', () => {
  const ui = fixture(390, 844),
    anchor = new Rect(100, 100, 30, 30),
    neighbor = new Rect(90, 78, 100, 22);
  try {
    ui.context.pointerMove(110, 110);
    ui.draw(() => {
      ui.context.layer(new Rect(80, 80, 160, 50), () => {
        actionButton(ui.context, 'tooltip-anchor', anchor, 'gear', 'Manage equipment', () => {});
        actionButton(ui.context, 'tooltip-neighbor', neighbor, 'craft', 'Craft equipment', () => {});
        ui.context.text(new Rect(80, 160, 100, 20), 'Last normal icon', ui.app.theme.text, 10);
      });
    });
    const tip = ui.labels.mock.calls.find(([, text]) => text === 'Manage equipment')![0];
    expect(ui.labels.mock.calls.at(-1)![1]).toBe('Manage equipment');
    const clipped = tip.intersect(new Rect(80, 80, 160, 50));
    expect(clipped.w * clipped.h).toBe(0);
    for (const [, bounds] of ui.controls.mock.calls) {
      const overlap = tip.intersect(bounds);
      expect(overlap.w * overlap.h).toBe(0);
    }
    expect(tip.x).toBeGreaterThanOrEqual(0);
    expect(tip.x + tip.w).toBeLessThanOrEqual(390);
    expect(tip.y + tip.h).toBeLessThanOrEqual(844);
    ui.capture('tooltip-390x844');
    ui.draw(() => {});
    expect(ui.labels.mock.calls.some(([, text]) => text === 'Manage equipment')).toBe(false);
  } finally {
    ui.dispose();
  }
});

it.each([
  [390, 844],
  [844, 390],
])(
  'opens pictogram build categories by pointer and keyboard with full labels, and a tooltip-free Back arrow at %sx%s',
  (width, height) => {
    const ui = fixture(width, height);
    try {
      ui.town.placed = Array.from({ length: Structure.Count }, (_, kind) => {
        const building = new Building(kind, kind, point(8, 8), 0, 0);
        building.progress = 1;
        return building;
      });
      while (ui.town.folk.length < 30)
        ui.town.folk.push(
          new Person(
            ui.town.folk.length,
            'Resident',
            Role.Resident,
            Calling.Settler,
            Race.Human,
            5,
            point(8, 8),
          ),
        );
      ui.app.globalCard = 0;
      ui.app.dismissBuildDrawer = dismissBuildDrawer.bind(ui.app);
      const draw = () =>
        ui.draw(() =>
          commandCard.call(ui.app, buildMenuBounds.call(ui.app, width, height), 1),
        );
      draw();
      const groups = openGroups(ui.town);
      expect(groups.length).toBeGreaterThan(1);
      for (const { group, page } of groups) {
        const id = `global/card-group-${group.name}`;
        const bounds = ui.controls.mock.calls.find(([key]) => key === id)![1];
        expect(bounds.h).toBeGreaterThanOrEqual(28);
        expect(bounds.x).toBeGreaterThanOrEqual(0);
        expect(bounds.x + bounds.w).toBeLessThanOrEqual(width);
        expect(ui.labels.mock.calls.some(([, text]) => text === group.name)).toBe(false);
        ui.context.pointerMove(bounds.x + bounds.w / 2, bounds.y + bounds.h / 2);
        draw();
        expect(ui.labels.mock.calls.at(-1)?.[1]).toBe(group.name);
        ui.context.pointerDown(bounds.x + bounds.w / 2, bounds.y + bounds.h / 2);
        ui.context.pointerUp(bounds.x + bounds.w / 2, bounds.y + bounds.h / 2);
        expect(ui.app.globalCard).toBe(page);
        draw();
        ui.context.focus('global/card-back');
        ui.context.pointerMove(-1, -1);
        draw();
        expect(ui.labels.mock.calls.some(([, text]) => text === 'Back')).toBe(false);
        ui.context.key(Key.Enter);
        expect(ui.app.globalCard).toBe(0);
        draw();
        ui.context.focus(id);
        draw();
        expect(ui.labels.mock.calls.at(-1)?.[1]).toBe(group.name);
        ui.context.key(Key.Enter);
        expect(ui.app.globalCard).toBe(page);
        ui.app.globalCard = 0;
        ui.context.focus('');
        draw();
      }
      ui.capture(`build-categories-${width}x${height}`);
    } finally {
      ui.dispose();
    }
  },
);

it('dismisses the build panel on an empty-world click without redundant close controls', () => {
  const ui = fixture(390, 844);
  try {
    const app = Object.assign(ui.app, {
      pointerMove: input.pointerMove.bind(ui.app as any),
      cancelStroke: input.cancelStroke.bind(ui.app as any),
      sampleRoad: input.sampleRoad.bind(ui.app as any),
      press: input.press.bind(ui.app as any),
      dismissBuildDrawer: dismissBuildDrawer.bind(ui.app),
      renderDockContent: renderDockContent.bind(ui.app),
      commandCard: commandCard.bind(ui.app),
    });
    app.renderer.pick = () => null;
    app.viewWidth = 390;
    app.viewHeight = 844;
    app.dockProgress = 1;
    app.dockBounds = app.dockTarget = new Rect(12, 480, 366, 352);
    app.globalCard = 0;
    app.dockView = DockView.Build;
    ui.draw(() => taskbar.call(app, 390, 844));
    expect(ui.controls.mock.calls.map(([id]) => id)).not.toContain('dock-close');
    input.pointerDown.call(app as any, 100, 200, PointerButton.Primary);
    input.pointerUp.call(app as any, 100, 200, PointerButton.Primary);
    expect(app.globalCard).toBe(-1);
    expect(app.selected).toBe(-1);
  } finally {
    ui.app.dockContent?.dispose();
    ui.app.dockContent = null;
    ui.dispose();
  }
});

it('shows one viewport-clamped pointer tooltip instead of a competing focused tooltip', () => {
  const ui = fixture(390, 844);
  try {
    ui.context.focus('focused-action');
    ui.context.pointerMove(375, 12);
    ui.draw(() => {
      actionButton(
        ui.context,
        'hovered-action',
        new Rect(360, 4, 28, 28),
        'craft',
        'Hovered crafting action',
        () => {},
      );
      actionButton(
        ui.context,
        'focused-action',
        new Rect(4, 4, 28, 28),
        'gear',
        'Focused equipment action',
        () => {},
      );
    });
    expect(ui.labels.mock.calls.some(([, label]) => label === 'Focused equipment action')).toBe(false);
    const shown = ui.labels.mock.calls.filter(([, label]) => label === 'Hovered crafting action');
    expect(shown).toHaveLength(1);
    const bounds = shown[0][0];
    expect(bounds.x).toBeGreaterThanOrEqual(4);
    expect(bounds.y).toBeGreaterThanOrEqual(4);
    expect(bounds.x + bounds.w).toBeLessThanOrEqual(386);
    expect(bounds.y + bounds.h).toBeLessThanOrEqual(840);
  } finally {
    ui.dispose();
  }
});

it('uses the dungeon label plate, bold font and gold ink for world nameplates', () => {
  const ui = fixture(),
    rectangles = vi.spyOn(ui.context, 'rect');
  try {
    const bounds = worldNameplateBounds(ui.context, 'Ancient hall', 180, 80);
    ui.draw(() => paintWorldNameplate(ui.context, 'Ancient hall', bounds));
    expect(bounds.h).toBe(14);
    expect(bounds.w).toBeCloseTo(ui.context.textWidth('Ancient hall', 8, true) + 12, 4);
    expect(rectangles).toHaveBeenCalledWith(bounds, worldNameplateStyle.plate);
    expect(ui.labels.mock.calls[0].slice(1, 5)).toEqual(['Ancient hall', worldNameplateStyle.ink, 8, true]);
  } finally {
    ui.dispose();
  }
});
it.each([400, 960])('keeps the desktop clock face at toolbar height with the time speed at its right at %i px', (width) => {
  const ui = fixture(width, 400);
  try {
    ui.app.reducedMotion = () => true;
    ui.app.timeExpanded = true;
    ui.draw(() => skyMural.call(ui.app, width));
    const clock = ui.app.skyBounds, speed = ui.app.timeToggleBounds;
    expect([clock.y, clock.h]).toEqual([speed.y, speed.h]);
    const alpha = (x: number, y: number) => ui.memory.pixels[(Math.floor(y) * width + Math.floor(x)) * 4 + 3];
    expect(alpha(clock.x + 8, clock.y + 1)).toBeGreaterThan(200);
    expect(alpha(clock.x + 8, clock.y + clock.h - 2)).toBeGreaterThan(200);
    const time = ui.labels.mock.calls.find(([, label]) => /^\d{2}:\d{2}$/.test(label));
    expect(time?.[3]).toBeGreaterThanOrEqual(13);
    expect(speed.x).toBeGreaterThanOrEqual(clock.x + clock.w + 8);
  } finally {
    ui.app.skyArtwork?.dispose();
    ui.dispose();
  }
});