import { fireGiven } from '../../packages/engine/src/building-sets';
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import ThorVG, { type ThorVGNamespace } from '@thorvg/webcanvas';
import { parseFontMetrics } from '../../packages/native-ui/src/fonts';
import { Context, Rect } from '../../packages/native-ui/src';
import { Product, Structure, structureSpec } from '../../packages/engine/src/building-catalog';
import { Building } from '../../packages/engine/src/town-models';
import { sharpAnchor } from '../../packages/engine/src/road-network';
import { Town } from '../../packages/engine/src/town';
import { point } from '../../packages/engine/src/geometry';
import { Tool } from '../../packages/engine/src/game-tools';
import { intoPool } from '../../packages/engine/src/odin-pouch';
import { trainingRows } from '../../packages/engine/src/training-ground';
import { GameAppState } from '../../apps/web/src/native/game-app-state';
import { GameApp } from '../../apps/web/src/native/game-app';
import type { GameHudApp } from '../../apps/web/src/native/game-hud-contract';
import { commandCard, buildMenuBounds, buildGroups, openGroups } from '../../apps/web/src/native/game-hud';
import { drawBuildingWindow, openBuildingWindow } from '../../apps/web/src/native/building-window';
import type { GameInputApp } from '../../apps/web/src/native/game-input';
import { drawWindows, layoutWindows, topBand } from '../../apps/web/src/native/game-windows';
import { trackUnlocks, freshGroup } from '../../apps/web/src/native/game-progress-hud';
import { setGuidePreference } from '../../apps/web/src/native/guide-preferences';

class Pixels {
  constructor(
    public data: Uint8ClampedArray,
    public width: number,
    public height: number,
  ) {}
}
class MemoryCanvas {
  constructor(
    public width: number,
    public height: number,
  ) {}
  getContext() {
    return { putImageData() {}, clearRect() {} };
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
/** A founded settlement with a finished camp, its first road laid (the second quest) and no founders. */
function settlement(): Town {
  const town = new Town(5, 32),
    at = town.map().camp(),
    camp = new Building(0, Structure.Tent, at, 0, 0);
  town.placed.push(camp);
  town.nextId = 1;
  town.notices = [];
  // A game begun with Odin's fire given (`first-fire.ts`), whose first choice is Roads.
  town.told.push(fireGiven);
  return town;
}
function facility(town: Town, kind: Structure, workers = 0): Building {
  const b = new Building(town.nextId++, kind, point(4 + town.nextId * 3, 4), 0, 0);
  b.village = 0;
  b.workers = workers;
  town.placed.push(b);
  return b;
}
function fixture(town: Town, width = 1024, height = 768) {
  const canvas = new tvg.Canvas(new MemoryCanvas(width, height) as never, {
    width,
    height,
    enableDevicePixelRatio: false,
  });
  for (const font of ['DejaVuSans', 'DejaVuSans-Bold'])
    tvg.Font.load(font, new Uint8Array(readFileSync(`public/assets/native-fonts/${font}.ttf`)));
  const metrics = Object.fromEntries(
    ['DejaVuSans', 'DejaVuSans-Bold'].map((font) => [
      font,
      parseFontMetrics(new Uint8Array(readFileSync(`public/assets/native-fonts/${font}.ttf`))),
    ]),
  );
  const context = new Context(tvg, metrics);
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the HUD functions under test use only GameAppState fields and the stubs below.
  const app = new GameAppState(town, { buildingRoof: () => null } as never, context) as GameHudApp & GameInputApp;
  app.selectTool = vi.fn();
  app.selectBuilding = vi.fn();
  app.reducedMotion = () => true;
  app.closeBuildMenu = vi.fn();
  const controls = vi.spyOn(context, 'control'),
    labels = vi.spyOn(context, 'text');
  canvas.add(context.scene());
  const words = () => labels.mock.calls.map(([, text]) => text);
  const control = (id: string) => controls.mock.calls.find(([key]) => key === id);
  return {
    app,
    context,
    controls,
    words,
    control,
    draw(fn: () => void) {
      controls.mockClear();
      labels.mockClear();
      context.begin(app.theme, new Rect(0, 0, width, height), 1);
      fn();
      context.end();
      canvas.update().render();
    },
    click(id: string) {
      const found = control(id);
      expect(found, id).toBeDefined();
      const r = found![1];
      context.pointerDown(r.x + r.w / 2, r.y + r.h / 2);
      context.pointerUp(r.x + r.w / 2, r.y + r.h / 2);
    },
    dispose() {
      canvas.remove();
      context.dispose();
      app.campResources.dispose();
      canvas.destroy();
    },
  };
}
describe('build menu unlocks', () => {
  const page = (ui: ReturnType<typeof fixture>, name: string) => {
    ui.app.globalCard = buildGroups(ui.app.town).findIndex((g) => g.name === name) + 1;
    ui.draw(() => commandCard.call(ui.app, buildMenuBounds.call(ui.app, 1024, 768), 1));
  };
  it('opens on the buildings at once while a single group has something to build', () => {
    // Nothing is founded yet: the camp is all there is to place.
    const town = new Town(5, 32),
      ui = fixture(town);
    try {
      expect(openGroups(town).map(({ group }) => group.name)).toEqual(['Housing']);
      page(ui, '');
      expect(ui.control('global/card-pick-Tent')).toBeDefined();
      expect(ui.control('global/card-group-Housing')).toBeUndefined();
    } finally {
      ui.dispose();
    }
  });
  it('writes each new building to the Log, marks it new until seen, and stays silent on load', () => {
    setGuidePreference('cards', true);
    const town = settlement(),
      camp = town.placed[0],
      ui = fixture(town),
      waiting = () => ui.app.guide.notices.map((notice) => notice.text);
    try {
      town.network.list.length = 0;
      camp.progress = 0.5;
      trackUnlocks(ui.app);
      expect(waiting()).toEqual([]);
      camp.progress = 1;
      town.told.push('perk:set:roads');
      trackUnlocks(ui.app);
      expect(waiting()).toEqual(['Unlocked: Road']);
      town.told.push('road', 'perk:set:yards');
      trackUnlocks(ui.app);
      expect(waiting()).toEqual(['Unlocked: Road', 'Opened: Resource yards: Lumberyard, Quarry']);
      expect(ui.app.guide.card).toBeNull();
      expect(ui.app.guide.queue).toEqual([]);
      expect(town.notices).toEqual([]);
      trackUnlocks(ui.app);
      expect(waiting()).toHaveLength(2);
      const housing = buildGroups(town).find((g) => g.tools.includes(Tool.Quarry))!;
      expect(freshGroup(ui.app, housing.tools)).toBe(true);
      page(ui, housing.name);
      expect(ui.words()).toContain('New');
      // Seen once and left: the mark is gone.
      ui.app.globalCard = -1;
      trackUnlocks(ui.app);
      expect(freshGroup(ui.app, housing.tools)).toBe(false);
      page(ui, housing.name);
      expect(ui.words()).not.toContain('New');
      // With cards switched off, a notice names what opened instead.
      setGuidePreference('cards', false);
      const other = settlement();
      other.network.list.length = 0;
      other.placed[0].progress = 0.5;
      ui.app.town = other;
      trackUnlocks(ui.app);
      other.placed[0].progress = 1;
      other.told.push('perk:set:roads');
      trackUnlocks(ui.app);
      expect(other.notices).toHaveLength(1);
      expect(other.notices[0]).toBe('Unlocked: Road');
      // A loaded game is read silently.
      const loaded = settlement();
      ui.app.town = loaded;
      trackUnlocks(ui.app);
      expect(loaded.notices).toEqual([]);
      expect(ui.app.unlockFresh.size).toBe(0);
    } finally {
      setGuidePreference('cards', true);
      ui.dispose();
    }
  });
});

describe('new mark clearing', () => {
  const unlocked = () => {
    const town = settlement(),
      ui = fixture(town);
    town.placed[0].progress = 0.5;
    trackUnlocks(ui.app);
    town.placed[0].progress = 1;
    town.told.push('perk:set:yards');
    trackUnlocks(ui.app);
    return { town, ui };
  };
  it('keeps a truly new kind marked', () => {
    const { ui } = unlocked();
    try {
      expect(ui.app.unlockFresh.has(Tool.Quarry)).toBe(true);
    } finally {
      ui.dispose();
    }
  });
  it('clears the mark once a building of that kind exists, however it got there', () => {
    const { town, ui } = unlocked();
    try {
      facility(town, Structure.Quarry);
      trackUnlocks(ui.app);
      expect(ui.app.unlockFresh.has(Tool.Quarry)).toBe(false);
    } finally {
      ui.dispose();
    }
  });
});

describe("buildings' windows", () => {
  const inspect = (ui: ReturnType<typeof fixture>, building: Building) => {
    ui.app.selected = building.id;
    ui.draw(() => drawBuildingWindow(ui.app as never, new Rect(100, 100, 620, 560)));
  };
  it('tells what each military building does now, without a list of unlocks or a staffing control', () => {
    const town = settlement(), ui = fixture(town);
    try {
      for (const [kind, says] of [
        [Structure.Watchtower, 'Shoots at raiders that come near.'],
        // The training ground offers its upgrades (the user, 2026-12-02: "a training ground").
        [Structure.TrainingYard, 'Train'],
      ] as const) {
        const school = facility(town, kind, 1);
        school.progress = 1;
        inspect(ui, school);
        const text = ui.words().join(' ');
        expect(text).toContain(says);
        // The training ground names the kinds it trains ("Stronger warriors"), never what a building opens.
        expect(text).not.toMatch(kind === Structure.TrainingYard ? /opens/i : /opens|Ranger|Warrior|bows|spears/i);
        expect(text).not.toMatch(/assign a worker|Workers [0-9]/i);
      }
    } finally {
      ui.dispose();
    }
  });

  const trainingPanel = (width: number, height: number, touch: boolean) => {
    const town = settlement(), yard = facility(town, Structure.TrainingYard), ui = fixture(town, width, height);
    yard.progress = 1;
    town.told.push('perk:type:archer', 'perk:type:mage', 'perk:type:breaker');
    Object.assign(ui.app, { viewWidth: width, viewHeight: height, touchMode: touch, zoomBy: vi.fn() });
    const show = () => ui.draw(() => {
      layoutWindows(ui.app, width, height);
      drawWindows(ui.app);
    });
    const wheel = (x: number, y: number, notches: number) => GameApp.prototype.wheel.call(ui.app as GameApp, x, y, notches);
    openBuildingWindow(ui.app, yard.id);
    show();
    return { town, yard, ui, show, wheel };
  };

  it('fits the training window below the HUD and scrolls its purchases without zooming the map', () => {
    const width = 920, height = 410, { town, yard, ui, show, wheel } = trainingPanel(width, height, false);
    try {
      intoPool(town, Product.Wood, 200);
      intoPool(town, Product.Stone, 200);
      show();
      const panel = ui.control('window/building')![1], close = ui.control('panel-close')![1],
        scroll = ui.control('training/scroll')![1], last = trainingRows(town).at(-1)!.id;
      expect(panel.y).toBeGreaterThanOrEqual(topBand(ui.app));
      expect(panel.y + panel.h).toBeLessThanOrEqual(height);
      expect(ui.control('train/' + last)).toBeUndefined();
      wheel(scroll.x + 10, scroll.y + 10, -100);
      expect(ui.app.zoomBy).not.toHaveBeenCalled();
      show();
      expect(ui.control('train/units:health')).toBeUndefined();
      expect(ui.control('panel-close')![1]).toEqual(close);
      expect(ui.context.controlBounds('train/').every(bounds => bounds.y >= scroll.y && bounds.y + bounds.h <= scroll.y + scroll.h)).toBe(true);
      ui.click('train/' + last);
      expect(town.told).toContain('train:' + last);
      const rail = ui.control('training/scrollbar')![1];
      ui.context.pointerDown(rail.x + rail.w / 2, rail.y + 1);
      ui.context.pointerUp(rail.x + rail.w / 2, rail.y + 1);
      show();
      expect(ui.control('train/units:health')).toBeDefined();
      wheel(scroll.x + 10, scroll.y + 10, -100);
      show();
      ui.click('panel-close');
      openBuildingWindow(ui.app, yard.id);
      show();
      expect(ui.control('train/units:health')).toBeDefined();
      wheel(4, 4, -1);
      expect(ui.app.zoomBy).toHaveBeenCalledTimes(1);
    } finally {
      ui.dispose();
    }
  });

  it('lets a touch swipe start on an unaffordable upgrade', () => {
    const { town, ui, show } = trainingPanel(568, 320, true);
    try {
      const first = ui.control('train/units:health')!, button = first[1], x = button.x + button.w / 2, y = button.y + button.h / 2;
      expect(first[3]).toBe(false);
      ui.context.pointerDown(x, y);
      ui.context.pointerMove(x, y - 90);
      ui.context.pointerUp(x, y - 90);
      show();
      expect(ui.control('train/units:health')).toBeUndefined();
      expect(town.told.some(mark => mark.startsWith('train:'))).toBe(false);
    } finally {
      ui.dispose();
    }
  });
});
