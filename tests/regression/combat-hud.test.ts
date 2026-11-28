import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import ThorVG, { type ThorVGNamespace } from '@thorvg/webcanvas';
import { parseFontMetrics } from '../../packages/native-ui/src/fonts';
import { Context, Rect } from '../../packages/native-ui/src';
import { Town } from '../../packages/engine/src/town';
import { Calling, Monster, Person, Race, Role } from '../../packages/engine/src/person';
import { CombatCue, MonsterRank } from '../../packages/engine/src/combat-events';
import { Camera, point, project } from '../../packages/engine/src/geometry';
import { Check } from '../../packages/engine/src/town-models';
import { Tool } from '../../packages/engine/src/game-tools';
import { GameAppState } from '../../apps/web/src/native/game-app-state';
import { GameApplication } from '../../apps/web/src/native/game-application';
import { toScreen } from '../../apps/web/src/native/game-input';
import { bannerNotice, swarmCount, swarmLine } from '../../apps/web/src/native/swarm-hud';
import { toolInfo } from '../../apps/web/src/native/build-menu-tools';
import { realmPanel } from '../../apps/web/src/native/game-realm-panel';
import {
  combatFrame,
  combatOverlays,
  farewell,
  memorialLines,
  type CombatFrameApp,
} from '../../apps/web/src/native/game-combat-hud';
import type { GameHudApp } from '../../apps/web/src/native/game-hud-contract';
import type { GameCommandApp } from '../../apps/web/src/native/game-commands';
import type { AppEvent } from '../../apps/web/src/native/application-contracts';
import { Sound } from '../../packages/native-audio/src/sound-types';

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

type TestApp = GameHudApp &
  CombatFrameApp &
  GameCommandApp & { toScreen(at: { x: number; y: number }): { x: number; y: number } };
function resident(town: Town, id: number, name: string, calling: Calling, at = point(16, 16)): Person {
  const p = new Person(id, name, Role.Resident, calling, Race.Human, 13880 + id * 977, at);
  p.home = p.village = 0;
  p.food = p.rest = p.hydration = p.health = 1;
  p.stress = 0;
  p.autoMode = false;
  town.folk.push(p);
  town.nextPerson = Math.max(town.nextPerson, id + 1);
  return p;
}
function fixture(width = 1024, height = 768) {
  const memory = new MemoryCanvas(width, height),
    canvas = new tvg.Canvas(memory as never, { width, height, enableDevicePixelRatio: false });
  for (const font of ['DejaVuSans', 'DejaVuSans-Bold'])
    tvg.Font.load(font, new Uint8Array(readFileSync(`public/assets/native-fonts/${font}.ttf`)));
  const metrics = Object.fromEntries(
      ['DejaVuSans', 'DejaVuSans-Bold'].map((font) => [
        font,
        parseFontMetrics(new Uint8Array(readFileSync(`public/assets/native-fonts/${font}.ttf`))),
      ]),
    ),
    context = new Context(tvg, metrics),
    town = new Town(5, 32);
  town.folk = [];
  const renderer = { visible: () => true, invalidatePresentation: vi.fn(), pick: () => null },
    app = new GameAppState(town, renderer as never, context) as TestApp;
  app.viewWidth = width;
  app.viewHeight = height;
  const focus = project(16, 16);
  app.camera = new Camera(focus.x, focus.y, 1.6);
  app.skyBounds = new Rect((width - 356) / 2, 14, 356, 32);
  app.dockBounds = new Rect(0, height - 160, width, 150);
  app.selectTool = vi.fn();
  app.togglePause = () => (app.paused = !app.paused);
  app.gameSpeed = () => (app.paused ? 0 : app.speed);
  app.reducedMotion = () => true;
  app.spatial = (cue) => new Sound(cue, 0.8);
  app.sayLine = vi.fn(() => true);
  app.toScreen = toScreen.bind(app);
  app.cue = vi.fn();
  const controls = vi.spyOn(context, 'control'),
    labels = vi.spyOn(context, 'text'),
    rects = vi.spyOn(context, 'rect');
  canvas.add(context.scene());
  const ids = () => controls.mock.calls.map((call) => call[0]),
    text = () => labels.mock.calls.map((call) => String(call[1]));
  return {
    app,
    town,
    context,
    controls,
    rects,
    ids,
    text,
    draw(fn: () => void, time = 1) {
      controls.mockClear();
      labels.mockClear();
      rects.mockClear();
      context.begin(app.theme, new Rect(0, 0, width, height), time);
      fn();
      context.end();
      canvas.update().render();
    },
    click(id: string, time = 1) {
      const found = controls.mock.calls.find((call) => call[0] === id);
      if (!found) throw new Error(`Missing control ${id}: ${ids().join(', ')}`);
      const r = found[1];
      context.pointerMove(r.x + r.w / 2, r.y + r.h / 2);
      context.pointerDown(r.x + r.w / 2, r.y + r.h / 2);
      context.pointerUp(r.x + r.w / 2, r.y + r.h / 2);
      void time;
    },
    dispose() {
      app.combatHud.dispose();
      canvas.remove();
      context.dispose();
      app.campResources.dispose();
      canvas.destroy();
    },
  };
}
/** Sends one key through the real application dispatch with the given game behind it. */
function press(game: object, text: string, shift = false, control = false, type: 'KeyDown' | 'KeyUp' = 'KeyDown') {
  const application = {
    game,
    editorAttached: false,
    keys: new Set<string>(),
    dirty: false,
    authoringTool: () => false,
  };
  GameApplication.prototype.event.call(
    application as unknown as GameApplication,
    { type, text, control, meta: false, alt: false, shift } as AppEvent,
  );
}
const release = (game: object, text: string) => press(game, text, false, false, 'KeyUp');
function keyGame(app: TestApp) {
  return Object.assign(app, {
    buildings: null,
    atlas: null,
    editor: null,
    rotate: vi.fn(),
    cycleSpeed: vi.fn(),
    cancel: vi.fn(),
  });
}
function realm(town: Town, party: Person[], guardian?: Monster) {
  town.realmGate = 0;
  vi.spyOn(town, 'realmActive').mockReturnValue(true);
  vi.spyOn(town, 'realmPlan').mockReturnValue({ entry: point(14, 14) } as never);
  vi.spyOn(town, 'realmParty').mockReturnValue(party);
  vi.spyOn(town, 'realmFoes').mockReturnValue(guardian ? [guardian] : []);
  vi.spyOn(town, 'inRealm').mockReturnValue(true);
  if (guardian) {
    town.beasts.push(guardian);
    town.realmGuardian = guardian.id;
  }
}
function guardian(health = 60): Monster {
  const g = new Monster(900, -1, point(19, 16));
  g.rank = MonsterRank.Guardian;
  g.vigor = 100;
  g.health = health;
  return g;
}

describe('reading a swarm', () => {
  it('counts dens and monsters, and turns a den falling and the brood breaking into banners instead of notices', () => {
    const ui = fixture();
    try {
      const { app, town } = ui,
        a = resident(town, 0, 'Askr', Calling.Warrior),
        dens = [new Monster(800, -1, point(30, 30)), new Monster(801, -1, point(34, 30))],
        swarm = Array.from({ length: 5 }, (_, i) => new Monster(810 + i, -1, point(31 + i * 0.5, 31)));
      for (const den of dens) den.rank = MonsterRank.Den;
      for (const m of swarm) m.rank = MonsterRank.Swarmer;
      realm(town, [a]);
      vi.spyOn(town, 'realmDens').mockImplementation(() => dens.filter((d) => d.health > 0));
      vi.spyOn(town, 'realmFoes').mockImplementation(() => [...dens, ...swarm].filter((m) => m.health > 0));
      expect(swarmLine(swarmCount(app)!)).toBe('Dens 2 of 2  ·  Monsters 5');
      combatFrame(app, 0);
      dens[0].health = 0;
      town.emit(CombatCue.DenDestroyed, dens[0].position, { person: a.id, creature: dens[0].id });
      combatFrame(app, 1);
      expect(swarmLine(swarmCount(app)!)).toBe('Dens 1 of 2  ·  Monsters 5');
      expect(app.paused).toBe(false);
      ui.draw(() => combatOverlays(app, 1024, 768), 1);
      expect(ui.text()).toEqual(expect.arrayContaining(['A den is destroyed', 'Dens 1 of 2']));
      town.emit(CombatCue.BroodBreak, dens[1].position, { amount: 23 });
      combatFrame(app, 1.5);
      ui.draw(() => combatOverlays(app, 1024, 768), 1.5);
      expect(ui.text()).toEqual(expect.arrayContaining(['The brood breaks', 'Monsters slain: 23']));
      expect(bannerNotice('A den is destroyed (1 left)')).toBe(true);
      expect(bannerNotice('What was left of the brood dies with it (23)')).toBe(true);
      expect(bannerNotice('The guardian has fallen; 1 den still breeds')).toBe(false);
      ui.draw(() => combatOverlays(app, 1024, 768), 9);
      expect(ui.text()).not.toContain('The brood breaks');
    } finally {
      ui.dispose();
    }
  });
  it('warns of a raid wave with its size and direction, and points an edge arrow at it while it is off screen', () => {
    const ui = fixture();
    try {
      const { app, town } = ui;
      resident(town, 0, 'Askr', Calling.Warrior);
      combatFrame(app, 0);
      town.emit(CombatCue.Wave, point(16, 90), { amount: 12 });
      combatFrame(app, 0.1);
      vi.spyOn(town, 'raiding').mockReturnValue(true);
      ui.draw(() => combatOverlays(app, 1024, 768));
      const warning = ui.text().find((line) => line.startsWith('A raid wave of 12 comes from the'));
      expect(warning).toBeDefined();
      expect(ui.ids()).toContain('wave-arrow');
      expect(ui.text()).toContain('12');
      ui.click('wave-arrow');
      expect(app.camera.x).toBe(project(16, 90).x);
      ui.draw(() => combatOverlays(app, 1024, 768));
      expect(ui.ids()).not.toContain('wave-arrow');
      expect(app.paused).toBe(false);
    } finally {
      ui.dispose();
    }
  });
  it('tracks the two wings from different gates and centres each arrow on its own raiders', () => {
    const ui = fixture();
    try {
      const { app, town } = ui;
      const west = new Monster(800, 0, point(15, 88)), east = new Monster(801, 1, point(88, 15));
      west.raider = east.raider = true;
      town.beasts.push(west, east);
      combatFrame(app, 0);
      town.emit(CombatCue.Wave, point(16, 90), { gate: 0, amount: 5 });
      town.emit(CombatCue.Wave, point(90, 16), { gate: 1, amount: 4 });
      combatFrame(app, 0.1);
      ui.draw(() => combatOverlays(app, 1024, 768));
      expect(ui.text().filter(line => line.startsWith('A raid wave of'))).toHaveLength(2);
      expect(ui.ids()).toEqual(expect.arrayContaining(['wave-arrow', 'wave-arrow-1']));
      ui.click('wave-arrow');
      expect(app.camera.x).toBe(project(west.position.x, west.position.y).x);
      ui.draw(() => combatOverlays(app, 1024, 768));
      ui.click('wave-arrow-1');
      expect(app.camera.x).toBe(project(east.position.x, east.position.y).x);
    } finally {
      ui.dispose();
    }
  });
});

describe('control beyond a gate', () => {
  it('R recalls the party unless a building is being placed', () => {
    const ui = fixture();
    try {
      const { app, town } = ui,
        a = resident(town, 0, 'Askr', Calling.Warrior, point(20, 20)),
        b = resident(town, 1, 'Embla', Calling.Mage, point(22, 20)),
        game = keyGame(app);
      press(game, 'r');
      expect(game.rotate).toHaveBeenCalledOnce();
      realm(town, [a, b]);
      const recall = vi.spyOn(town, 'recallParty').mockReturnValue(true);
      press(game, 'r');
      expect(recall).toHaveBeenCalledOnce();
      expect(game.rotate).toHaveBeenCalledOnce();
      expect(app.camera.x).toBe(project(14, 14).x);
      app.tool = Tool.Farm;
      press(game, 'r');
      expect(recall).toHaveBeenCalledOnce();
      expect(game.rotate).toHaveBeenCalledTimes(2);
    } finally {
      ui.dispose();
    }
  });
  it('makes each party member a frame that centres the view on them and shows who would be left behind', () => {
    const ui = fixture();
    try {
      const { app, town } = ui,
        a = resident(town, 0, 'Askr', Calling.Warrior, point(20, 20)),
        b = resident(town, 1, 'Embla', Calling.Mage, point(24, 22));
      a.woundDays = 2;
      a.health = 0.5;
      town.strikeDown(b, 'Killed by monsters');
      realm(town, [a, b]);
      vi.spyOn(town, 'realmLeftBehind').mockReturnValue([b]);
      vi.spyOn(town, 'canLeaveRealm').mockReturnValue(new Check(true));
      ui.draw(() => realmPanel.call(app, 1024, 768));
      expect(ui.ids()).toEqual(expect.arrayContaining([`realm-member-${a.id}`, `realm-member-${b.id}`]));
      expect(ui.text()).toContain('Go home leaves behind: Embla');
      expect(ui.text()).toContain('45 s');
      expect(ui.text()).toContain('Recall party (R)');
      const before = app.camera.x;
      ui.click(`realm-member-${b.id}`);
      expect(app.camera.x).not.toBe(before);
      expect(app.camera.x).toBe(project(24, 22).x);
      vi.spyOn(town, 'canLeaveRealm').mockReturnValue(new Check(false, 'Gather the whole party at the way home'));
      ui.draw(() => realmPanel.call(app, 1024, 768));
      expect(ui.text()).toContain('Gather the whole party at the way home');
      expect(ui.controls.mock.calls.find((call) => call[0] === 'realm-leave')![3]).toBe(false);
    } finally {
      ui.dispose();
    }
  });
});

describe('auto-pause, the downed moment and the death moment', () => {
  it('pauses once when a resident goes down, never twice and never over the player pause', () => {
    const ui = fixture();
    try {
      const { app, town } = ui,
        a = resident(town, 0, 'Askr', Calling.Warrior),
        b = resident(town, 1, 'Embla', Calling.Mage);
      combatFrame(app, 0);
      town.strikeDown(a, 'Killed by monsters');
      combatFrame(app, 0.1);
      expect(app.paused).toBe(true);
      expect(app.combatHud.autoPause?.title).toBe('Askr is down');
      combatFrame(app, 0.2);
      ui.draw(() => combatOverlays(app, 1024, 768));
      expect(ui.ids()).toEqual(expect.arrayContaining(['auto-pause', 'auto-pause-look', 'auto-pause-resume', `downed-${a.id}`]));
      expect(ui.text()).toContain('Resume (Space)');
      ui.click('auto-pause-resume');
      expect(app.paused).toBe(false);
      ui.draw(() => combatOverlays(app, 1024, 768));
      expect(ui.ids()).not.toContain('auto-pause');
      combatFrame(app, 0.3);
      expect(app.paused).toBe(false);
      // The player paused first: the next fall neither unpauses nor stacks a banner.
      app.paused = true;
      town.strikeDown(b, 'Killed by monsters');
      combatFrame(app, 0.4);
      expect(app.paused).toBe(true);
      expect(app.combatHud.autoPause).toBeNull();
      // Space resumes and the banner goes with the pause.
      app.paused = false;
      const c = resident(town, 2, 'Geir', Calling.Ranger);
      town.strikeDown(c, 'Killed by monsters');
      combatFrame(app, 0.5);
      expect(app.combatHud.autoPause?.title).toBe('Geir is down');
      press(keyGame(app), 'space');
      expect(app.paused).toBe(false);
      ui.draw(() => combatOverlays(app, 1024, 768));
      expect(app.combatHud.autoPause).toBeNull();
    } finally {
      ui.dispose();
    }
  });
  it('pauses once when the guardian is first engaged', () => {
    const ui = fixture();
    try {
      const { app, town } = ui,
        a = resident(town, 0, 'Askr', Calling.Warrior),
        g = guardian();
      realm(town, [a], g);
      combatFrame(app, 0);
      expect(app.paused).toBe(false);
      g.angry = true;
      combatFrame(app, 0.1);
      expect(app.paused).toBe(true);
      expect(app.combatHud.autoPause?.title).toMatch(/^The guardian of .+ is roused$/);
      app.paused = false;
      combatFrame(app, 0.2);
      expect(app.paused).toBe(false);
    } finally {
      ui.dispose();
    }
  });
  it('keeps a draining alert for the downed that jumps to them', () => {
    const ui = fixture();
    try {
      const { app, town } = ui,
        hurt = resident(town, 2, 'Embla', Calling.Mage, point(18, 16));
      resident(town, 1, 'Geir', Calling.Warrior, point(19, 16));
      town.strikeDown(hurt, 'Killed by monsters');
      app.paused = true;
      ui.draw(() => combatOverlays(app, 1024, 768));
      expect(ui.text()).toEqual(expect.arrayContaining(['Embla', '45 s']));
      ui.click(`downed-${hurt.id}`);
      expect(app.camera.x).toBe(project(18, 16).x);
    } finally {
      ui.dispose();
    }
  });
  it('raises a memorial for each death, queued until acknowledged', () => {
    const ui = fixture();
    try {
      const { app, town } = ui,
        a = resident(town, 0, 'Askr', Calling.Warrior),
        b = resident(town, 1, 'Embla', Calling.Mage);
      a.level = 12;
      a.kills = 7;
      a.days = 30;
      combatFrame(app, 0);
      town.killResident(a, 'Killed by the guardian');
      town.killResident(b, 'Starved');
      combatFrame(app, 0.1);
      expect(app.combatHud.memorials.map((f) => f.name)).toEqual(['Askr', 'Embla']);
      ui.draw(() => combatOverlays(app, 1024, 768));
      const lines = memorialLines(town.fallen[0]);
      expect(lines).toEqual([
        'Warrior  ·  Level 12',
        `Killed by the guardian in Midgard, on day ${town.days + 1}.`,
        '7 kills  ·  30 days in the settlement',
        farewell(town.fallen[0]),
      ]);
      expect(ui.text()).toEqual(expect.arrayContaining(['Askr has died', '1 more to remember']));
      const banner = ui.controls.mock.calls.find((call) => call[0] === 'memorial')![1];
      expect(banner.y).toBeLessThan(200);
      expect(banner.h).toBeLessThan(160);
      ui.click('memorial-close');
      ui.draw(() => combatOverlays(app, 1024, 768));
      expect(ui.text()).toContain('Embla has died');
      expect(ui.text()).not.toContain('1 more to remember');
      ui.click('memorial-close');
      ui.draw(() => combatOverlays(app, 1024, 768));
      expect(ui.ids()).not.toContain('memorial');
    } finally {
      ui.dispose();
    }
  });
  it('names the guardian and warns about its wind-up while its health stays hidden', () => {
    const ui = fixture();
    try {
      const { app, town } = ui,
        a = resident(town, 0, 'Askr', Calling.Warrior),
        g = guardian(60);
      g.angry = true;
      realm(town, [a], g);
      ui.draw(() => combatOverlays(app, 1024, 768));
      expect(ui.ids()).toContain('guardian-status');
      expect(ui.text().some(text => /Guardian.*Level/.test(text))).toBe(true);
      expect(ui.text().some(text => /\d%|Health/.test(text))).toBe(false);
      g.health = 40;
      g.windupUntil = town.clock() + 1.2;
      ui.draw(() => combatOverlays(app, 1024, 768));
      expect(ui.text()).toContain('Enraged');
      expect(ui.text()).toContain('Slam in 1.2 s');
      g.windupUntil = -1;
      g.angry = false;
      app.renderer.visible = () => false;
      ui.draw(() => combatOverlays(app, 1024, 768));
      expect(ui.ids()).not.toContain('guardian-status');
    } finally {
      ui.dispose();
    }
  });
});
