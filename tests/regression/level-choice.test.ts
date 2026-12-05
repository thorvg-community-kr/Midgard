// A level gained that brings a choice: the game stops and the cards open at once, nothing puts them off, and a
// building set chosen opens the build menu on its buildings.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import ThorVG, { type ThorVGNamespace } from '@thorvg/webcanvas';
import { parseFontMetrics } from '../../packages/native-ui/src/fonts';
import { Context, Key, Rect } from '../../packages/native-ui/src';
import { Tool } from '../../packages/engine/src/game-tools';
import { choosePerk, pendingPerks, perkOffer, perkSpec, takeOffered } from '../../packages/engine/src/odin-perks';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { Structure } from '../../packages/engine/src/building-catalog';
import { Building } from '../../packages/engine/src/town-models';
import { GameAppState } from '../../apps/web/src/native/game-app-state';
import type { GameHudApp } from '../../apps/web/src/native/game-hud-contract';
import { setBuildPage } from '../../apps/web/src/native/game-hud';
import { perkCards } from '../../apps/web/src/native/odin-perk-hud';
import { perkPicture } from '../../apps/web/src/native/perk-picture';
import { ModularSproutFigure } from '../../packages/native-renderer/src/sprout-modular-figure';
import type { Town } from '../../packages/engine/src/town';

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
  tvg = await ThorVG.init({ renderer: 'sw', locateFile: () => `data:application/wasm;base64,${bytes.toString('base64')}` });
});
afterAll(() => {
  tvg.term();
  vi.unstubAllGlobals();
});
const fonts = ['DejaVuSans', 'DejaVuSans-Bold'];
function fixture(town: Town) {
  const width = 1024,
    height = 768;
  for (const font of fonts) tvg.Font.load(font, new Uint8Array(readFileSync(`public/assets/native-fonts/${font}.ttf`)));
  const metrics = Object.fromEntries(
    fonts.map((font) => [font, parseFontMetrics(new Uint8Array(readFileSync(`public/assets/native-fonts/${font}.ttf`)))]),
  );
  const context = new Context(tvg, metrics);
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the cards use only GameAppState fields and the stubs below.
  const app = new GameAppState(town, {} as never, context) as GameHudApp;
  app.selectTool = vi.fn();
  app.theme.reducedMotion = true;
  const controls = vi.spyOn(context, 'control');
  let clock = 1;
  return {
    app,
    draw() {
      controls.mockClear();
      context.begin(app.theme, new Rect(0, 0, width, height), (clock += 0.1));
      perkCards(app, width, height);
      context.end();
    },
    has: (id: string) => controls.mock.calls.some(([key]) => key === id),
    click(id: string) {
      const r = controls.mock.calls.find(([key]) => key === id)?.[1];
      expect(r, id).toBeDefined();
      context.pointerDown(r!.x + r!.w / 2, r!.y + r!.h / 2);
      context.pointerUp(r!.x + r!.w / 2, r!.y + r!.h / 2);
    },
    escape: () => context.key(Key.Escape),
    /** A press on the dimmed world, away from the cards. */
    outside() {
      context.pointerDown(4, 4);
      context.pointerUp(4, 4);
    },
    dispose: () => {
      context.dispose();
      app.campResources.dispose();
    },
  };
}

/** A new game whose opening choice (Busy workers) is made. */
function begun(): Town {
  const town = newOdinTown(5);
  takeOffered(town, 2);
  return town;
}
describe('a level that brings a choice', () => {
  it('illustrates unit choices with the current game rigs and their weapons', () => {
    const ui = fixture(newOdinTown(5)), context = ui.app.context;
    const hold = vi.spyOn(ModularSproutFigure.prototype, 'hold');
    try {
      context.begin(ui.app.theme, new Rect(0, 0, 280, 140), 1);
      perkPicture(context, perkSpec('type:warrior')!, new Rect(4, 4, 120, 94));
      perkPicture(context, perkSpec('type:mage')!, new Rect(134, 4, 120, 94));
      context.end();
      expect(hold).toHaveBeenCalledWith('sword', 'wood');
      expect(hold).toHaveBeenCalledWith('staff', 'wood');
    } finally {
      hold.mockRestore();
      ui.dispose();
    }
  });

  it('pauses the game and opens the cards at once, and nothing puts them off', () => {
    const town = begun(),
      ui = fixture(town);
    ui.draw();
    expect(ui.app.paused).toBe(false);
    odinOf(town)!.level = 2;
    ui.draw();
    expect(ui.app.paused).toBe(true);
    expect(ui.has('perk-cards/card-0')).toBe(true);
    expect(ui.has('perk-cards/later')).toBe(false);
    ui.escape();
    ui.outside();
    ui.draw();
    ui.draw();
    expect(ui.app.paused).toBe(true);
    // Always three cards, the founding chain's first, and one may be swapped (the user, 2026-12-02).
    expect(ui.has('perk-cards/card-2')).toBe(true);
    expect(ui.has('perk-cards/card-0/swap')).toBe(true);
    expect(pendingPerks(town)).toBe(1);
    ui.dispose();
  });
  it('uses a lighter backdrop as the world darkens', () => {
    const town = begun(),
      ui = fixture(town),
      rectangles = vi.spyOn(ui.app.context, 'rect');
    odinOf(town)!.level = 2;
    try {
      for (const [day, alpha] of [[0.5, 132], [5 / 24, 92], [0, 85]]) {
        town.weather().previewTime(town.yearFraction(), day);
        rectangles.mockClear();
        ui.draw();
        const backdrop = rectangles.mock.calls.find(([r]) => r.x === 0 && r.y === 0 && r.w === 1024 && r.h === 768);
        expect(backdrop?.[1].a).toBe(alpha);
      }
    } finally {
      ui.dispose();
    }
  });
  it('waits for the Log to close, then comes', () => {
    const town = begun(),
      ui = fixture(town);
    ui.app.guide.logOpen = true;
    odinOf(town)!.level = 2;
    ui.draw();
    expect(ui.app.paused).toBe(false);
    expect(ui.has('perk-cards/card-0')).toBe(false);
    ui.app.guide.logOpen = false;
    ui.draw();
    expect(ui.app.paused).toBe(true);
    expect(ui.has('perk-cards/card-0')).toBe(true);
    ui.dispose();
  });
  it('deals the next three cards when several levels came, and play goes on after the last choice', () => {
    const town = begun(),
      ui = fixture(town);
    odinOf(town)!.level = 3;
    ui.draw();
    ui.click('perk-cards/card-0');
    ui.draw();
    ui.draw();
    expect(ui.app.paused).toBe(true);
    expect(pendingPerks(town)).toBe(1);
    expect(ui.has('perk-cards/card-0')).toBe(true);
    ui.click('perk-cards/card-0');
    ui.draw();
    ui.draw();
    expect(pendingPerks(town)).toBe(0);
    expect(ui.app.paused).toBe(false);
    expect(ui.has('perk-cards/card-0')).toBe(false);
    ui.dispose();
  });
  it('opens the build menu on Materials as soon as Resource yards is chosen (Roads being given)', () => {
    const town = begun(), ui = fixture(town);
    expect(town.place(Structure.Tent, town.map().camp(), 0)).toBe(true);
    town.completeConstruction();
    ui.draw();
    expect(perkOffer(town)!.cards.map(card => card.id)[0]).toBe('set:yards');
    ui.click('perk-cards/card-0');
    ui.draw();
    ui.draw();
    // Materials, the third group.
    expect(ui.app.globalCard).toBe(3);
    expect(ui.app.paused).toBe(false);
    ui.dispose();
  });
});

describe('a building set chosen', () => {
  it('opens the build menu on the page that holds its buildings', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!,
      camp = new Building(town.nextId++, Structure.Camp, town.grid.nearestWalkable(odin.position), 0, 0);
    camp.village = 0;
    camp.progress = 1;
    town.placed.push(camp);
    choosePerk(town, 'set:stores');
    // Water & storage, the fourth group.
    expect(setBuildPage(town, 'stores')).toEqual({ page: 4, tool: null });
  });
});
