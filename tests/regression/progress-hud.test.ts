import { beforeAll, afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import ThorVG, { type ThorVGNamespace } from '@thorvg/webcanvas';
import { parseFontMetrics } from '../../packages/native-ui/src/fonts';
import { Context, Rect } from '../../packages/native-ui/src';
import { Structure, structureSpec } from '../../packages/engine/src/building-catalog';
import { Building } from '../../packages/engine/src/town-models';
import { sharpAnchor } from '../../packages/engine/src/road-network';
import { Town } from '../../packages/engine/src/town';
import { point } from '../../packages/engine/src/geometry';
import { Tool } from '../../packages/engine/src/game-tools';
import { selectTool, type GameInputApp } from '../../apps/web/src/native/game-input';
import { GoalBranch, everyGoal } from '../../packages/engine/src/settlement-progression';
import { GameAppState, DockView } from '../../apps/web/src/native/game-app-state';
import type { GameHudApp } from '../../apps/web/src/native/game-hud-contract';
import { commandCard, inspector, buildMenuBounds, buildGroups, openGroups } from '../../apps/web/src/native/game-hud';
import { objectives } from '../../apps/web/src/native/game-objectives';
import { trackUnlocks, freshGroup } from '../../apps/web/src/native/game-progress-hud';
import { setGuidePreference } from '../../apps/web/src/native/guide-preferences';
import { questRules } from '../../apps/web/src/native/game-objectives';
import { firstSproutDeed } from '../../packages/engine/src/sprouts';

// The quest panel shows the goal `currentGoal` names; tests pick it directly.
const goalPick = vi.hoisted(() => ({ branch: null as null | ((branch: number) => number) }));
vi.mock('../../packages/engine/src/settlement-progression', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../packages/engine/src/settlement-progression')>();
  return {
    ...actual,
    currentGoal: (town: Town, branch: GoalBranch) =>
      goalPick.branch ? goalPick.branch(branch) : actual.currentGoal(town, branch),
  };
});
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
afterEach(() => {
  goalPick.branch = null;
});
const goalIndex = (title: string, branch?: GoalBranch): number =>
  everyGoal().findIndex((goal) => goal.title === title && (branch === undefined || goal.branch === branch));
/** A founded settlement with a finished camp, its first road laid (the second quest) and no founders. */
function settlement(): Town {
  const town = new Town(5, 32),
    at = town.map().camp(),
    camp = new Building(0, Structure.Camp, at, 0, 0);
  camp.village = 0;
  town.placed.push(camp);
  town.nextId = 1;
  town.foundSettlement(0);
  town.roads().road(town.roads().add([sharpAnchor(at), sharpAnchor(point(at.x + 3, at.y))], 1))!.village = 0;
  town.notices = [];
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
  app.dismissBuildDrawer = vi.fn();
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
const questPanel = (ui: ReturnType<typeof fixture>) => {
  ui.app.dockBounds = new Rect(200, 640, 600, 100);
  ui.draw(() => objectives.call(ui.app, 1024, 768, 64));
};

describe('quest panel', () => {
  it('drives a building goal from goalProgress and offers the right tool or site', () => {
    const town = new Town(5, 32),
      ui = fixture(town),
      goal = goalIndex('Found a camp');
    goalPick.branch = (branch) => (branch === GoalBranch.Core ? goal : -1);
    try {
      questPanel(ui);
      expect(ui.words()).toEqual(expect.arrayContaining(['Found a camp', 'Place Camp']));
      expect(ui.words()).not.toContain('Not built yet');
      const pendingHeight = ui.control('objectives-panel')![1].h;
      ui.click(`quest-action/${goal}`);
      expect(ui.app.selectTool).toHaveBeenCalledWith(Tool.Camp);
      const site = new Building(0, Structure.Camp, town.map().camp(), 0, 0);
      site.progress = 0.4;
      site.village = 0;
      town.placed.push(site);
      questPanel(ui);
      expect(ui.words()).toEqual(expect.arrayContaining(['Under construction · 40%', 'Building location']));
      expect(ui.control('objectives-panel')![1].h).toBeGreaterThan(pendingHeight);
      ui.click(`quest-action/${goal}`);
      expect(ui.app.selectBuilding).toHaveBeenCalledWith(site.id);
    } finally {
      ui.dispose();
    }
  });
  it('shows deed goals with their own counts and no button when there is nothing to click', () => {
    const town = settlement(),
      ui = fixture(town);
    try {
      const goal = goalIndex('Beat off a raid');
      goalPick.branch = (branch) => (branch === GoalBranch.Arms ? goal : -1);
      ui.app.questBranch = GoalBranch.Arms;
      questPanel(ui);
      expect(ui.words()).toEqual(expect.arrayContaining(['Arms', 'Beat off a raid', '0 / 1 raids beaten off']));
      expect(ui.control(`quest-action/${goal}`)).toBeUndefined();
    } finally {
      ui.dispose();
    }
  });
});

describe('build menu unlocks', () => {
  const page = (ui: ReturnType<typeof fixture>, name: string) => {
    ui.app.globalCard = buildGroups(ui.app.town).findIndex((g) => g.name === name) + 1;
    ui.app.dockView = DockView.Build;
    ui.draw(() => commandCard.call(ui.app, buildMenuBounds.call(ui.app, 1024, 768), 1));
  };
  it('opens on the buildings at once while a single group has something to build', () => {
    // Nothing is founded yet: the camp is all there is to place.
    const town = new Town(5, 32),
      ui = fixture(town);
    try {
      expect(openGroups(town).map(({ group }) => group.name)).toEqual(['Housing']);
      page(ui, '');
      expect(ui.control('global/card-pick-Camp')).toBeDefined();
      expect(ui.control('global/card-group-Housing')).toBeUndefined();
    } finally {
      ui.dispose();
    }
  });
  it('writes each new building to the Log, marks it new until seen, and stays silent on load', () => {
    const town = settlement(),
      camp = town.placed[0],
      ui = fixture(town),
      waiting = () => ui.app.guide.notices.map((notice) => notice.text);
    try {
      camp.progress = 0.5;
      trackUnlocks(ui.app);
      expect(waiting()).toEqual([]);
      camp.progress = 1;
      trackUnlocks(ui.app);
      // Finishing camp opens the campfire and the yards, which are open from the start but wait for the camp: a line
      // each in the Log, no card and no notice.
      expect(waiting()).toEqual(['Unlocked: Campfire', 'Unlocked: Lumberyard', 'Unlocked: Quarry']);
      expect(ui.app.guide.card).toBeNull();
      expect(ui.app.guide.queue).toEqual([]);
      expect(town.notices).toEqual([]);
      trackUnlocks(ui.app);
      expect(waiting()).toHaveLength(3);
      const housing = buildGroups(town).find((g) => g.tools.includes(Tool.Campfire))!;
      expect(freshGroup(ui.app, housing.tools)).toBe(true);
      page(ui, housing.name);
      expect(ui.words()).toContain('New');
      // Seen once and left: the mark is gone.
      ui.app.dockView = DockView.Handle;
      trackUnlocks(ui.app);
      expect(freshGroup(ui.app, housing.tools)).toBe(false);
      page(ui, housing.name);
      expect(ui.words()).not.toContain('New');
      // With cards switched off, a notice names what opened instead.
      setGuidePreference('cards', false);
      const other = settlement();
      other.placed[0].progress = 0.5;
      ui.app.town = other;
      trackUnlocks(ui.app);
      other.placed[0].progress = 1;
      trackUnlocks(ui.app);
      expect(other.notices).toHaveLength(1);
      expect(other.notices[0]).toBe('Unlocked: Road, Campfire, Lumberyard, Quarry');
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
    trackUnlocks(ui.app);
    return { town, ui };
  };
  it('keeps a truly new kind marked', () => {
    const { ui } = unlocked();
    try {
      expect(ui.app.unlockFresh.has(Tool.Campfire)).toBe(true);
    } finally {
      ui.dispose();
    }
  });
  it('clears the mark when a quest button picks the tool, leaving other new kinds marked', () => {
    const { ui } = unlocked(),
      goal = goalIndex('Build a campfire');
    try {
      ui.app.cue = vi.fn();
      ui.app.selectTool = selectTool;
      ui.app.unlockFresh.add(Tool.Tent);
      goalPick.branch = (branch) => (branch === GoalBranch.Core ? goal : -1);
      questPanel(ui);
      ui.click(`quest-action/${goal}`);
      expect(ui.app.tool).toBe(Tool.Campfire);
      expect(ui.app.unlockFresh.has(Tool.Campfire)).toBe(false);
      expect(ui.app.unlockFresh.has(Tool.Tent)).toBe(true);
    } finally {
      goalPick.branch = () => -1;
      ui.dispose();
    }
  });
  it('clears the mark once a building of that kind exists, however it got there', () => {
    const { town, ui } = unlocked();
    try {
      facility(town, Structure.Campfire);
      trackUnlocks(ui.app);
      expect(ui.app.unlockFresh.has(Tool.Campfire)).toBe(false);
    } finally {
      ui.dispose();
    }
  });
});

describe('quest changes are hard to miss', () => {
  it('lays a ribbon over the panel when a quest is fulfilled, then marks the next one as new', () => {
    const town = settlement(),
      ui = fixture(town),
      at = (seconds: number) => {
        ui.app.dockBounds = new Rect(200, 640, 600, 100);
        ui.context.begin(ui.app.theme, new Rect(0, 0, 1024, 768), seconds);
        ui.controls.mockClear();
        objectives.call(ui.app, 1024, 768, 64);
        ui.context.end();
      };
    try {
      at(1);
      expect(ui.app.questDone).toBe('');
      town.told.push(firstSproutDeed);
      at(2);
      expect(ui.app.questDone).toBe('Give a tree life');
      expect(ui.app.noticeFeed.map((notice) => notice.text)).toEqual(['Quest complete: Give a tree life']);
      expect(ui.app.cues).toHaveLength(1);
      // The ribbon shows for a moment; the quest that follows is then marked as new for a while.
      expect(ui.app.questsAnimating).toBe(true);
      at(2 + questRules.ribbon + 0.1);
      expect(ui.app.questNewAt).toBe(2);
      // The camp and the road stand already: the next is the campfire.
      expect(ui.app.questShown).toBe(goalIndex('Build a campfire'));
      at(2 + questRules.fresh + 0.1);
      expect(ui.app.questsAnimating).toBe(false);
    } finally {
      ui.dispose();
    }
  });
  it('still names the quest and its progress when folded away', () => {
    const town = settlement(),
      ui = fixture(town);
    try {
      ui.app.objectivesCollapsed = true;
      questPanel(ui);
      expect(ui.words()).toContain('Give a tree life');
      expect(ui.words()).not.toContain('Quests');
    } finally {
      ui.dispose();
    }
  });
});

describe('inspectors', () => {
  const inspect = (ui: ReturnType<typeof fixture>, building: Building) => {
    ui.app.selected = building.id;
    ui.draw(() => inspector.call(ui.app, new Rect(100, 100, 620, 560), true));
  };
  it('describes each military building without a list of unlocks or a staffing control', () => {
    const town = settlement(), ui = fixture(town);
    try {
      for (const kind of [Structure.Watchtower, Structure.TrainingYard]) {
        const school = facility(town, kind, 1);
        school.progress = 1;
        inspect(ui, school);
        const text = ui.words().join(' ');
        expect(text).toContain(structureSpec(kind).description);
        expect(text).not.toMatch(/opens|Ranger|Warrior|bows|spears/i);
        expect(text).not.toMatch(/assign a worker|Workers [0-9]/i);
      }
    } finally {
      ui.dispose();
    }
  });
});
