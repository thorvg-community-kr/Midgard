import { clearOdinInput, odinEvent, pilotingOdin, resumeOdinControls } from './odin-controls';
import { firstPeopleDeed, odinOf } from '../../../../packages/engine/src/odin-identity';
// Native application.cpp window/session/input boundary, independent of DOM layout.
import type { Scene, ThorVGNamespace } from '@thorvg/webcanvas';
import type { Application, AppEvent, LaunchOptions, NativeSound, Point, Property } from './application-contracts';
import type { GameRuntime } from './game-runtime';
import { Tool, Order, PointerButton } from '../../../../packages/engine/src/game-tools';
import { Town } from '../../../../packages/engine/src/town';
import { spotVolcano } from '../../../../packages/engine/src/town-vision';
import { Camera, project, point } from '../../../../packages/engine/src/geometry';
import { Weather } from '../../../../packages/engine/src/climate';
import { encodeTown, encodeTownPayload, decodeTown } from '../../../../packages/engine/src/save-game';
import { sealSaveInBackground } from './background-save-seal';
import { sealProgress } from '../../../../packages/engine/src/gate-seals';
import { decodeCharacter } from '../../../../packages/engine/src/character-preset';
import { structureSpec } from '../../../../packages/engine/src/building-catalog';
import { clamp, f32 as f } from '../../../../packages/engine/src/numeric';
import { applyBuildingAsset } from '../../../../packages/native-renderer/src/building-assets';
import { combatHotkey } from './game-combat-hud';
import { armyKeyDown, armyKeyUp } from './army-keys';
import { guideHotkey } from './game-guide';
import { hasHudWindow, windowEvent } from './hud-window';
import { releaseArrivalCamera } from './resident-arrival';
import { createCombatTown, frameCombat } from './combat-simulator';
export interface ApplicationFiles {
  readSync(path: string, maxBytes?: number): string;
  stage(path: string, text: string): void;
}
export interface GameApplicationServices {
  tvg: ThorVGNamespace;
  files: ApplicationFiles;
  loadBuildingAssets(directory: string): void;
  createGame(world: number | Town, withOdin?: boolean): GameRuntime;
  createSound(): NativeSound;
  designedWorldSeed: number;
  randomDevice(): number;
  frameTime(): number;
  buildDemo(game: GameRuntime, days: number): void;
}
export enum Playback {
  Stopped,
  Playing,
  Paused,
}
export interface SceneObject {
  id: string;
  name: string;
  type: string;
}
export function startsWithOdin(o: LaunchOptions): boolean {
  return !(o.mapEditor || o.mapFile || o.studio || o.characterFile || o.buildingStudio || o.buildingFile || o.demo || o.raid || o.combatScenario);
}
export function worldSeed(
  options: LaunchOptions,
  services: Pick<GameApplicationServices, 'designedWorldSeed' | 'randomDevice'>,
): number {
  return options.world === 'Designed'
    ? services.designedWorldSeed
    : (options.seed ?? services.randomDevice());
}
export function loadSavedTown(encoded: string): Town {
  const town = decodeTown(encoded, (map) => new Town(map, 176, false, true));
  spotVolcano(town, town.map().sights());
  return town;
}
function objectId(object: string, prefix: string): number | undefined {
  if (!object.startsWith(prefix)) return;
  const suffix = object.slice(prefix.length);
  if (!/^-?\d+$/.test(suffix)) return;
  const value = Number(suffix);
  return value >= 0 && value <= 2147483647 ? value : undefined;
}
/** Building keys; in the Command state the command card's own letters win (see `army-keys.ts`). */
const shortcuts = new Map<string, Tool>([
  ['q', Tool.Select],
  ['d', Tool.Road],
  ['p', Tool.Pave],
  ['c', Tool.Camp],
  ['t', Tool.Tent],
  ['f', Tool.Farm],
  ['l', Tool.Lumberyard],
  ['z', Tool.Quarry],
  ['w', Tool.Well],
  ['j', Tool.Storehouse],
  ['m', Tool.Market],
  ['y', Tool.Tavern],
  ['i', Tool.Inn],
  ['u', Tool.Guild],
  ['h', Tool.Shrine],
  ['k', Tool.MageTower],
  ['v', Tool.Portal],
  ['g', Tool.Chapel],
  ['b', Tool.Weaponsmith],
  ['o', Tool.Apothecary],
  ['x', Tool.Demolish],
]);
const property = (
  id: string,
  label: string,
  value: number,
  minimum: number,
  maximum: number,
  step: number,
  readOnly = false,
): Property => ({ id, label, value, minimum, maximum, step, readOnly });
const saveSerials = new Map<string, number>();
export class GameApplication implements Application {
  private readonly root: Scene;
  private hud: Scene | undefined;
  private game: GameRuntime;
  private authoredGame: GameRuntime | null = null;
  private retiredGames: GameRuntime[] = [];
  private readonly sound: NativeSound;
  private keys = new Set<string>();
  private lastTime = -1;
  private pendingReset = false;
  private resumeFrame = false;
  private presentationFrozen = false;
  private playback = Playback.Playing;
  private editorAttached = false;
  private dirty = true;
  // A menu can present the same world again with all its hit geometry still valid.
  private needsHitGeometry = false;
  private milestones = '';
  private remount = false;
  private singleStep = false;
  private lastWidth = 0;
  private lastHeight = 0;
  private inspected = 'world';
  private authoredSelection = 'world';
  presented(pixelRatio: number): void {
    if (!this.needsHitGeometry) return;
    this.needsHitGeometry = false;
    if (this.game.worldPresented(pixelRatio)) this.dirty = true;
  }
  invalidatePresentation(): void {
    this.dirty = true;
    this.game.invalidatePresentation();
  }
  nextFrameDelay(): number {
    return this.game.touchMode ? this.game.nextFrameDelay() : 0;
  }
  constructor(
    private readonly options: LaunchOptions,
    private readonly services: GameApplicationServices,
  ) {
    services.loadBuildingAssets(options.buildingAssets);
    this.root = new services.tvg.Scene();
    this.sound = services.createSound();
    this.game = this.createGame();
    try {
      this.configure();
      this.mount();
    } catch (error) {
      this.root.remove();
      this.game.dispose();
      this.sound.dispose();
      this.root.dispose();
      throw error;
    }
  }
  title(): string {
    return 'Midgard';
  }
  setTouchInput(enabled: boolean): void {
    if (this.game.touchMode === enabled) return;
    this.game.touchMode = enabled;
    this.game.touchGesture = null;
    this.game.touchPlacement = null;
    this.dirty = true;
  }
  scene(): Scene {
    return this.root;
  }
  separateHud(): Scene {
    if (!this.hud) {
      this.hud = new this.services.tvg.Scene();
      this.root.remove();
      this.mount();
    }
    return this.hud;
  }
  takeHudChanges(): boolean {
    return this.game.context.takePaintChanges();
  }
  private authoringTool(): boolean {
    return !!this.game.atlas || !!this.game.editor || !!this.game.buildings;
  }
  private mount(): void {
    this.root.add(this.game.worldScene());
    (this.hud ?? this.root).add(this.game.hudScene());
    if (this.hud) this.game.context.invalidatePaint();
  }
  private unmount(): void {
    this.root.remove();
    this.hud?.remove();
  }
  private createGame(): GameRuntime {
    if (this.options.combatScenario) return this.services.createGame(createCombatTown(this.options.combatScenario));
    const o = this.options;
    return this.services.createGame(worldSeed(o, this.services), startsWithOdin(o));
  }
  combatStatus(): { residents: number; monsters: number; paused: boolean } {
    const town = this.game.state();
    return {
      residents: town.people().filter(person => person.health > 0 && person.downedAt < 0).length,
      monsters: town.monsters().filter(monster => monster.health > 0).length,
      paused: this.game.gameSpeed() === 0,
    };
  }
  private configure(): void {
    if (this.options.combatScenario) return;
    const error = { value: '' };
    if (this.options.mapFile && !this.game.loadMapFile(this.options.mapFile, error))
      throw new Error(error.value);
    if (this.options.demo) this.services.buildDemo(this.game, this.options.days);
    if (this.options.raid) this.game.state().summonRaid();
    if (this.options.weather) {
      const kind =
        this.options.weather === 'snow'
          ? Weather.Snow
          : this.options.weather === 'storm'
            ? Weather.Storm
            : this.options.weather === 'clear'
              ? Weather.Clear
              : Weather.Rain;
      this.game
        .state()
        .weather()
        .force(kind, kind === Weather.Clear ? 0 : 1);
    }
    if (this.options.mapEditor) this.game.openMapEditor();
    if (
      (this.options.buildingStudio || this.options.buildingFile) &&
      !this.game.openBuildingEditor(this.options.buildingFile)
    )
      throw new Error('Cannot open building asset: ' + this.options.buildingFile);
    if (this.options.studio || this.options.characterFile) {
      this.game.openCharacterEditor();
      if (this.options.characterFile) {
        const preset = decodeCharacter(this.services.files.readSync(this.options.characterFile));
        this.game.editor!.setPreset(preset);
        this.game.editor!.setPresetPath(this.options.characterFile);
      }
    }
    this.dirty = true;
    this.keys.clear();
    this.lastTime = -1;
  }
  private reset(): void {
    const touchMode = this.game.touchMode;
    this.unmount();
    this.game.dispose();
    this.game = this.createGame();
    this.game.touchMode = touchMode;
    this.configure();
    this.mount();
  }
  render(width: number, height: number, seconds: number): void {
    if (this.remount) {
      this.unmount();
      this.mount();
      for (const game of this.retiredGames) game.dispose();
      this.retiredGames = [];
      this.remount = false;
    }
    if (this.pendingReset) {
      const authored = this.properties();
      this.reset();
      for (const item of authored) this.property(item.id, item.value);
      this.pendingReset = false;
    }
    if (this.options.combatScenario && (width !== this.lastWidth || height !== this.lastHeight))
      frameCombat(this.game, width, height);
    if (this.presentationFrozen && !this.dirty && width === this.lastWidth && height === this.lastHeight) {
      this.lastTime = seconds;
      return;
    }
    const authoring = this.authoringTool();
    if (this.editorAttached && this.playback === Playback.Stopped && !authoring) {
      if (this.dirty || width !== this.lastWidth || height !== this.lastHeight) {
        this.game.renderScene(width, height);
        this.needsHitGeometry = true;
      }
      this.dirty = false;
      this.lastWidth = width;
      this.lastHeight = height;
      this.lastTime = 0;
      return;
    }
    const dt = this.lastTime < 0 ? 0 : Math.max(0, seconds - this.lastTime);
    let simulate =
      !this.editorAttached || (dt > 0 && (this.playback === Playback.Playing || this.singleStep));
    if (this.resumeFrame) {
      simulate = false;
      this.resumeFrame = false;
    }
    if (this.presentationFrozen) simulate = false;
    this.singleStep = false;
    if (
      this.editorAttached &&
      this.playback === Playback.Paused &&
      !simulate &&
      !this.dirty &&
      !this.game.animatingUi() &&
      width === this.lastWidth &&
      height === this.lastHeight
    ) {
      this.lastTime = seconds;
      return;
    }
    if (
      this.editorAttached &&
      !authoring &&
      dt === 0 &&
      !this.dirty &&
      !this.game.animatingUi() &&
      width === this.lastWidth &&
      height === this.lastHeight
    )
      return;
    if (authoring && this.editorAttached) this.game.render(width, height, this.services.frameTime(), false);
    else
      this.game.render(
        width,
        height,
        seconds,
        simulate,
        this.editorAttached ? 2 : 0.25,
        this.services.frameTime(),
        !!this.options.combatScenario,
      );
    this.needsHitGeometry = true;
    this.sound.setAmbience(this.game.ambience());
    for (const cue of this.game.takeCues()) this.sound.play(cue);
    this.lastTime = seconds;
    this.dirty = authoring && !this.presentationFrozen;
    this.lastWidth = width;
    this.lastHeight = height;
  }
  event(e: AppEvent): void {
    if (this.options?.combatScenario) {
      if (e.pointerType === 'touch' && this.game.handleTouchEvent?.(e)) return;
      this.dirty = this.game.sceneEvent(e) || this.dirty;
      return;
    }
    if (e.type === 'PointerDown' || e.type === 'Wheel' || e.type === 'Gesture' || e.type === 'KeyDown')
      releaseArrivalCamera(this.game);
    if (this.game.handlePrayerEvent?.(e)) {
      clearOdinInput(this.game.town);
      this.dirty = true;
      return;
    }
    if (!this.authoringTool() && hasHudWindow(this.game)) {
      clearOdinInput(this.game.town);
      this.dirty = true;
      this.keys.clear();
      this.game.setPan(0, 0);
      if (this.game.context.inModal?.()) windowEvent(this.game, e);
      return;
    }
    if (this.game.town && !this.authoringTool() && odinEvent(this.game, e)) {
      this.dirty = true;
      return;
    }
    if (this.editorAttached && this.playback !== Playback.Playing && !this.authoringTool()) {
      const openTool = e.type === 'KeyDown' && ['f2', 'f3', 'f4'].includes(e.text);
      if (!openTool) {
        if (this.playback === Playback.Stopped) {
          this.dirty = this.game.sceneEvent(e) || this.dirty;
          if (e.type === 'PointerDown' && e.button === 1)
            this.inspected =
              this.game.selectedBuilding() >= 0
                ? 'building:' + this.game.selectedBuilding()
                : this.game.selectedPeople().length === 1
                  ? 'unit:' + this.game.selectedPeople()[0]
                  : 'world';
        }
        return;
      }
    }
    this.dirty = true;
    const button = e.button === 1 ? PointerButton.Primary : PointerButton.Secondary;
    if (e.type === 'PointerCancel') {
      this.game.cancelPointer();
      return;
    }
    if (e.type === 'KeyDown' && e.text === 'f4' && !this.authoringTool()) {
      this.command('edit.building');
      return;
    }
    // F1 opens the guide log; Escape closes it before it reaches any other meaning.
    if (e.type === 'KeyDown' && !this.authoringTool() && guideHotkey(this.game, e.text)) return;
    // Army keys come before a focused HUD button can take them; a focused text field keeps its typing.
    if ((e.type === 'KeyDown' || e.type === 'Text') && !this.authoringTool() && this.game.context.textFocused()) {
      if (e.type === 'Text') this.game.context.textInput(e.text);
      else this.game.context.key(e.key, e.shift);
      return;
    }
    if (e.type === 'KeyDown' && !this.authoringTool() && armyKeyDown(this.game, e)) {
      this.keys.add(e.text);
      return;
    }
    if (e.type === 'KeyUp' && !this.authoringTool() && armyKeyUp(this.game, e)) {
      this.keys.delete(e.text);
      return;
    }
    if (!this.authoringTool() && this.game.handleTouchEvent?.(e)) return;
    if (e.type === 'PointerDown') this.game.pointerDown(e.x, e.y, button);
    else if (e.type === 'PointerUp') this.game.pointerUp(e.x, e.y, button);
    else if (e.type === 'PointerMove') this.game.pointerMove(e.x, e.y);
    else if (e.type === 'Wheel') this.game.wheel(e.x, e.y, e.delta);
    else if (e.type === 'Text') {
      if (this.authoringTool()) this.game.context.textInput(e.text);
    } else if (e.type === 'KeyDown') {
      const primary = e.control || e.meta,
        atlas = this.game.atlas,
        editor = this.game.editor;
      if (this.game.buildings) {
        const buildings = this.game.buildings;
        if (primary && e.text === 's') buildings.save();
        else if (primary && e.text === 'z') {
          if (e.shift) buildings.redo();
          else buildings.undo();
        } else if (primary && e.text === 'y') buildings.redo();
        else this.game.buildingKey(e.key, primary, e.shift);
        return;
      }
      if (atlas) {
        if (primary && e.text === 's') void atlas.save();
        else if (primary && e.text === 'o') void atlas.load();
        else if (primary && e.text === 'z') {
          if (e.shift) atlas.redo();
          else atlas.undo();
        } else if (primary && e.text === 'y') atlas.redo();
        else if (!atlas.textFocused(this.game.context) && e.text === 'f') atlas.fit();
        else if (!atlas.textFocused(this.game.context) && e.text === 'home') atlas.home();
        else if (!atlas.textFocused(this.game.context) && /^[1-9]$/.test(e.text))
          atlas.choose(Number(e.text) - 1);
        else if (!atlas.textFocused(this.game.context) && e.text === '[') atlas.resizeBrush(-1);
        else if (!atlas.textFocused(this.game.context) && e.text === ']') atlas.resizeBrush(1);
        else this.game.mapKey(e.key, e.shift);
        return;
      }
      if (editor) {
        if (primary && e.text === 's') void editor.save();
        else if (primary && e.text === 'o') void editor.load();
        else if (primary && e.text === 'z') {
          if (e.shift) editor.redo();
          else editor.undo();
        } else if (primary && e.text === 'y') editor.redo();
        else this.game.context.key(e.key, e.shift);
        return;
      }
      if (e.text === 'f2' || e.text === 'f3') return;
      if (e.control || e.meta || e.alt) return;
      // The command card's keys were taken above in the Command state; what reaches here is a building or game key.
      if (e.text === 'space') this.game.togglePause();
      // R recall and ` party beyond a gate; otherwise these keys keep their usual meaning.
      else if (['r', '`'].includes(e.text) && combatHotkey(this.game, e.text)) this.dirty = true;
      else if (e.text === 'tab') this.game.cycleSpeed();
      else if (e.text === 'escape') this.game.cancel();
      else if (e.text === 'return') this.game.finish();
      else if (e.text === 'backspace') this.game.undoPoint();
      else if (e.text === 'r') this.game.rotate(f((e.shift ? -1 : 1) * f(0.2618)));
      else if (e.text === 'a') this.game.prepare(Order.Attack);
      else {
        const tool = shortcuts.get(e.text);
        if (tool !== undefined) this.game.selectTool(tool, this.game.selectedPeople().length > 0);
      }
      this.keys.add(e.text);
    } else if (e.type === 'KeyUp') this.keys.delete(e.text);
    this.game.setPan(
      Number(this.keys.has('right')) - Number(this.keys.has('left')),
      Number(this.keys.has('down')) - Number(this.keys.has('up')),
    );
  }
  takesTyping(at?: Point): boolean {
    return this.game.context.textFocused(at);
  }
  /** Changes whenever the settlement passes a point worth an autosave. */
  private milestoneMark(): string {
    const town = this.game.state();
    return [
      town.placed.length,
      town.placed.filter((building) => building.built()).length,
      town.days,
      sealProgress(town).sealed,
      Number(!!odinOf(town) && town.told.includes(firstPeopleDeed)),
    ].join('/');
  }
  properties(): Property[] {
    return [
      property('speed', 'Simulation speed', this.game.gameSpeed(), 0, this.game.speedLimit(), 1),
      property('zoom', 'Camera zoom', this.game.view().zoom, 0.1, 6, 0.1),
      property('camera.x', 'Camera X', this.game.view().x, -20000, 20000, 10),
      property('camera.y', 'Camera Y', this.game.view().y, -20000, 20000, 10),
      property('world.clock', 'World clock (s)', this.game.state().clock(), 0, 1e12, 1, true),
      property(
        'world.hour',
        'Time of day',
        this.game.state().dayFraction() * 24,
        0,
        23.99,
        0.25,
        this.editorAttached && this.playback !== Playback.Stopped,
      ),
    ];
  }
  property(id: string, value: number): boolean {
    if (!Number.isFinite(value)) return false;
    this.dirty = true;
    if (id === 'world.hour')
      return (
        (!this.editorAttached || this.playback === Playback.Stopped) && this.game.state().editHour(value)
      );
    if (id === 'speed') {
      const speed = Math.trunc(clamp(value, 0, 5));
      if (!speed) {
        if (this.game.gameSpeed()) this.game.togglePause();
      } else this.game.setSpeed(speed);
    } else if (id === 'zoom') this.game.view().zoom = f(clamp(value, 0.1, 6));
    else if (id === 'camera.x') this.game.view().x = f(clamp(value, -20000, 20000));
    else if (id === 'camera.y') this.game.view().y = f(clamp(value, -20000, 20000));
    else return false;
    return true;
  }
  command(id: string, argument = ''): boolean {
    if (this.options.combatScenario && (id === 'session.save' || id === 'session.save-later' || id === 'session.load'))
      return false;
    if (id === 'session.modal') return hasHudWindow(this.game);
    if (id === 'session.freeze') {
      this.presentationFrozen = argument !== 'off';
      if (this.presentationFrozen) clearOdinInput(this.game.town);
      return true;
    }
    if (id === 'session.focus-settlement') {
      // A game saved beyond a gate resumes on the party, not on the empty settlement.
      const party = this.game.state().realmParty()[0],
        hero = pilotingOdin(this.game) ? odinOf(this.game.state()) : null,
        p = party?.position ?? hero?.position ?? this.game.state().camp()?.center ?? this.game.state().map().camp(),
        at = project(p.x, p.y);
      this.game.setView(new Camera(at.x, f(at.y - (party ? 0 : 32)), f(1.4)));
      this.dirty = true;
      return true;
    }
    if (id === 'session.suspend') {
      this.sound.fadeOut();
      clearOdinInput(this.game.town);
      this.keys.clear();
      this.game.setPan(0, 0);
      this.lastTime = -1;
      return true;
    }
    if (id === 'session.resume') {
      this.sound.fadeIn();
      this.lastTime = -1;
      this.resumeFrame = true;
      return true;
    }
    if (id === 'session.world-only') {
      const shown = argument === 'off';
      this.game.hudScene().visible(shown);
      this.game.context.invalidatePaint();
      return true;
    }
    if (id === 'session.save-later') {
      // A later save of the same file, from any session, makes this one stale.
      const serial = (saveSerials.get(argument) ?? 0) + 1,
        time = Date.now(),
        files = this.services.files;
      saveSerials.set(argument, serial);
      try {
        void sealSaveInBackground(encodeTownPayload(this.game.state())).then(
          (text) => {
            if (saveSerials.get(argument) !== serial) return;
            files.stage(argument, text);
            files.stage(argument + '.meta', JSON.stringify({ time }));
          },
          (error) => console.error(error),
        );
        return true;
      } catch {
        return false;
      }
    }
    if (id === 'session.save') {
      try {
        saveSerials.set(argument, (saveSerials.get(argument) ?? 0) + 1);
        this.services.files.stage(argument, encodeTown(this.game.state()));
        this.services.files.stage(argument + '.meta', JSON.stringify({ time: Date.now() }));
        return true;
      } catch {
        return false;
      }
    }
    if (id === 'session.load') {
      try {
        const loaded = loadSavedTown(this.services.files.readSync(argument));
        this.game.town = loaded;
        resumeOdinControls(this.game);
        this.game.pendingSimulationTicks = 0;
        this.resumeFrame = true;
        const hero = pilotingOdin(this.game) ? odinOf(loaded) : null;
        const p = loaded.realmParty()[0]?.position ?? hero?.position ?? loaded.camp()?.center ?? loaded.map().camp(),
          at = project(p.x, p.y);
        this.game.setView(new Camera(at.x, at.y, 1));
        this.milestones = this.milestoneMark();
        this.dirty = true;
        this.lastTime = -1;
        return true;
      } catch {
        return false;
      }
    }
    if (id === 'session.milestone') {
      const mark = this.milestoneMark(),
        reached = this.milestones !== '' && mark !== this.milestones;
      this.milestones = mark;
      return reached;
    }
    if (id === 'session.authoring') return this.authoringTool();
    if (id === 'ui.cursor') return argument === 'crosshair' && this.game.targetingCursor();
    if (id === 'ui.text-input') return argument === 'off' && !this.takesTyping();
    if (id === 'runtime.step') {
      if (!this.editorAttached || this.playback !== Playback.Paused) return false;
      this.singleStep = true;
      return true;
    }
    if (id === 'runtime.playback') {
      if (!['playing', 'paused', 'stopped'].includes(argument)) return false;
      if (!this.editorAttached) {
        this.game.selectPeople([]);
        this.editorAttached = true;
      }
      if (argument !== 'stopped' && !this.authoredGame) {
        const next = this.game.fork();
        this.authoredSelection = this.inspected;
        this.authoredGame = this.game;
        this.game = next;
        this.remount = true;
        this.lastTime = 0;
      }
      if (argument === 'stopped' && this.authoredGame) {
        this.retiredGames.push(this.game);
        this.game = this.authoredGame;
        this.authoredGame = null;
        this.inspected = this.authoredSelection;
        this.remount = true;
        this.lastTime = 0;
      }
      this.playback =
        argument === 'playing'
          ? Playback.Playing
          : argument === 'paused'
            ? Playback.Paused
            : Playback.Stopped;
      this.keys.clear();
      this.game.setPan(0, 0);
      this.game.cancelPointer();
      this.dirty = true;
      if (argument === 'playing') this.sound.fadeIn();
      else this.sound.playback?.(argument === 'paused' ? 'Paused' : 'Stopped');
      return true;
    }
    if (id === 'reset') {
      this.pendingReset = true;
      return true;
    }
    if (id === 'pause') {
      this.game.togglePause();
      return true;
    }
    if (id === 'speed') {
      this.game.cycleSpeed();
      return true;
    }
    if (id === 'asset.apply') {
      try {
        applyBuildingAsset(argument);
        this.dirty = true;
        return true;
      } catch (error) {
        console.error('Building asset rejected: ' + (error instanceof Error ? error.message : String(error)));
        return false;
      }
    }
    if (id === 'asset.available') return true;
    if (['edit.building', 'asset.editor', 'asset.open', 'asset.save', 'asset.export'].includes(id)) {
      this.keys.clear();
      this.game.setPan(0, 0);
      return this.game.buildingCommand(id === 'edit.building' ? 'asset.editor' : id, argument);
    }
    if (id === 'edit.map') {
      this.game.openMapEditor();
      return true;
    }
    if (id === 'edit.character') {
      this.game.openCharacterEditor();
      return true;
    }
    return false;
  }
  actions(): { id: string; label: string }[] {
    return [
      { id: 'edit.map', label: 'Map Editor' },
      { id: 'edit.character', label: 'Character Studio' },
      { id: 'edit.building', label: 'Building Studio' },
      { id: 'reset', label: 'Restart game' },
    ];
  }
  sceneObjects(): SceneObject[] {
    return [
      { id: 'world', name: 'World', type: 'World' },
      ...this.game
        .state()
        .people()
        .map((p) => ({ id: 'unit:' + p.id, name: p.name, type: 'Unit' })),
      ...this.game
        .state()
        .buildings()
        .map((b) => ({ id: 'building:' + b.id, name: structureSpec(b.kind).name, type: 'Building' })),
    ];
  }
  sceneSelection(): string {
    return this.inspected;
  }
  selectSceneObject(id: string): boolean {
    const editing = !this.editorAttached || this.playback === Playback.Stopped,
      unit = objectId(id, 'unit:'),
      building = objectId(id, 'building:');
    if (id === 'world') {
      if (editing) this.game.selectPeople([]);
    } else if (unit !== undefined && this.game.state().person(unit)) {
      if (editing) this.game.selectPeople([unit]);
    } else if (building !== undefined && this.game.state().building(building)) {
      if (editing) this.game.selectBuilding(building);
    } else return false;
    this.inspected = id;
    this.dirty = true;
    return true;
  }
  sceneProperties(): Property[] {
    const unit = objectId(this.inspected, 'unit:'),
      id = objectId(this.inspected, 'building:');
    let result: Property[] = [];
    if (unit !== undefined) {
      const p = this.game.state().person(unit);
      if (p)
        result = [
          property('position.x', 'Position X', p.position.x, 0, 16384, 0.25),
          property('position.y', 'Position Y', p.position.y, 0, 16384, 0.25),
          property('health', 'Health', p.health, 0, 1, 0.05),
        ];
    } else if (id !== undefined) {
      const b = this.game.state().building(id);
      if (b)
        result = [
          property('position.x', 'Position X', b.center.x, 0, 16384, 0.25),
          property('position.y', 'Position Y', b.center.y, 0, 16384, 0.25),
          property('rotation', 'Rotation (deg)', (b.angle * 180) / Math.PI, -360, 360, 5),
          property('progress', 'Construction', b.progress, 0, 1, 0.05),
          property('health', 'Health', b.health, 0, 1, 0.05),
        ];
    } else
      result = [
        property(
          'world.hour',
          'Time of day',
          this.game.state().dayFraction() * 24,
          0,
          23.99,
          0.25,
          this.editorAttached && this.playback !== Playback.Stopped,
        ),
        property('map.width', 'Map width', this.game.state().map().width(), 0, 16384, 1, true),
        property('map.height', 'Map height', this.game.state().map().height(), 0, 16384, 1, true),
        property('world.clock', 'World clock (s)', this.game.state().clock(), 0, 1e12, 1, true),
      ];
    for (const field of result) {
      if (field.id === 'position.x') field.maximum = this.game.state().map().width() - 0.01;
      if (field.id === 'position.y') field.maximum = this.game.state().map().height() - 0.01;
    }
    return result;
  }
  sceneProperty(id: string, value: number): boolean {
    if (!Number.isFinite(value)) return false;
    let accepted = false;
    const unit = objectId(this.inspected, 'unit:'),
      building = objectId(this.inspected, 'building:');
    if (unit !== undefined) {
      const p = this.game.state().person(unit);
      if (p) {
        const position = { ...p.position };
        let health = p.health;
        if (id === 'position.x') position.x = f(clamp(value, 0, 16384));
        else if (id === 'position.y') position.y = f(clamp(value, 0, 16384));
        else if (id === 'health') health = f(clamp(value, 0, 1));
        else return false;
        accepted = this.game.state().editPerson(unit, position, health);
      }
    } else if (building !== undefined) {
      const b = this.game.state().building(building);
      if (b) {
        const center = { ...b.center };
        let angle = b.angle,
          progress = b.progress,
          health = b.health;
        if (id === 'position.x') center.x = f(clamp(value, 0, 16384));
        else if (id === 'position.y') center.y = f(clamp(value, 0, 16384));
        else if (id === 'rotation') angle = f(clamp(value, -360, 360) / (180 / Math.PI));
        else if (id === 'progress') progress = f(clamp(value, 0, 1));
        else if (id === 'health') health = f(clamp(value, 0, 1));
        else return false;
        accepted = this.game.state().editBuilding(building, center, angle, progress, health);
      }
    } else if (id === 'world.hour') accepted = this.property(id, value);
    this.dirty ||= accepted;
    return accepted;
  }
  dispose(): void {
    this.unmount();
    this.game.dispose();
    this.authoredGame?.dispose();
    for (const game of this.retiredGames) game.dispose();
    this.sound.dispose();
    this.root.dispose();
    this.hud?.dispose();
  }
}
