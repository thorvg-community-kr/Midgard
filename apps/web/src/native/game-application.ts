import { startAtDay } from '../../../../packages/engine/src/day-start';
import { settleFoundingLevels } from '../../../../packages/engine/src/level-up';
import { stageEpilogue } from './epilogue';
import { ensureOdin } from '../../../../packages/engine/src/odin-player';
import { perkOffer } from '../../../../packages/engine/src/odin-perks';
import { Key } from '../../../../packages/native-ui/src/index';
import { clearOdinInput, heldKeyEvent, odinEvent, playingOdin, resumeOdinControls } from './odin-controls';
import { holdOpening, perkCardsOpen, startOpeningWait } from './odin-perk-hud';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import { lastRoundBoundary, type RoundBoundary } from '../../../../packages/engine/src/raid-rounds';
// Native application.cpp window/session/input boundary, independent of DOM layout.
import type { Scene, ThorVGNamespace } from '@thorvg/webcanvas';
import type { Application, AppEvent, CombatStatus, LaunchOptions, NativeSound, Point, Property } from './application-contracts';
import type { GameRuntime } from './game-runtime';
import { PointerButton } from '../../../../packages/engine/src/game-tools';
import { Town } from '../../../../packages/engine/src/town';
import { spotVolcano } from '../../../../packages/engine/src/town-vision';
import { sendGroupNow } from '../../../../packages/engine/src/town-encounters';
import { Camera, project } from '../../../../packages/engine/src/geometry';
import { Weather } from '../../../../packages/engine/src/climate';
import { playerCheckpoint, decodeTown } from '../../../../packages/engine/src/save-game';
import { sealSaveInBackground } from './background-save-seal';
import { checkpointText } from '../../../../packages/engine/src/checkpoint-json';
import { runOver } from '../../../../packages/engine/src/gate-seals';
import { structureSpec } from '../../../../packages/engine/src/building-catalog';
import { clamp, f32 as f } from '../../../../packages/engine/src/numeric';
import { applyBuildingAsset } from '../../../../packages/native-renderer/src/building-assets';
import { guideHotkey, guideUnread, toggleGuideLog } from './game-guide';
import { hasHudWindow, windowEvent } from './hud-window';
import { createCombatTown, frameCombat, presetSetup } from './combat-simulator';
import { CombatRecord } from './combat-record';
import { GameAppState, widestZoom } from './game-app-state';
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
/** A new game on the founding shore, where Odin makes the first tree children. The other launches get him on their own map. */
export function startsWithOdin(o: LaunchOptions): boolean {
  return !(o.mapFile || o.buildingStudio || o.buildingFile || o.combatScenario);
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
  const town = decodeTown(encoded, (map) => new Town(map, 176, true));
  spotVolcano(town, town.map().sights());
  // An old save must not fall back into the old game: the player is Odin there too.
  ensureOdin(town);
  settleFoundingLevels(town);
  return town;
}
function objectId(object: string, prefix: string): number | undefined {
  if (!object.startsWith(prefix)) return;
  const suffix = object.slice(prefix.length);
  if (!/^-?\d+$/.test(suffix)) return;
  const value = Number(suffix);
  return value >= 0 && value <= 2147483647 ? value : undefined;
}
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
const pendingSaves = new WeakMap<ApplicationFiles, Set<Promise<void>>>();
export async function finishPendingSaves(files: ApplicationFiles): Promise<void> {
  await Promise.all(pendingSaves.get(files) ?? []);
}
export class GameApplication implements Application {
  private readonly root: Scene;
  private hud: Scene | undefined;
  private game: GameRuntime;
  private authoredGame: GameRuntime | null = null;
  private retiredGames: GameRuntime[] = [];
  private readonly sound: NativeSound;
  private lastTime = -1;
  private pendingReset = false;
  private resumeFrame = false;
  private presentationFrozen = false;
  private playback = Playback.Playing;
  private editorAttached = false;
  private dirty = true;
  // A menu can present the same world again with all its hit geometry still valid.
  private needsHitGeometry = false;
  onRoundBoundary?: () => void;
  private boundary?: RoundBoundary;
  private readonly checkRoundBoundary = () => {
    const boundary = lastRoundBoundary(this.game.state());
    if (boundary && boundary !== this.boundary) {
      this.boundary = boundary;
      this.onRoundBoundary?.();
    }
  };
  private remount = false;
  private singleStep = false;
  private lastWidth = 0;
  private lastHeight = 0;
  private inspected = 'world';
  private authoredSelection = 'world';
  /** The Combat Simulator: what the fight has come to, and the screen its controls leave for the field. */
  private combatRecord: CombatRecord | undefined;
  private combatFree: { x: number; y: number; w: number; h: number } | undefined;
  private combatFramed = false;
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
    return !!this.game.buildings;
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
    if (this.options.combatScenario) {
      const setup = this.options.combatSetup ?? presetSetup(this.options.combatScenario),
        game = this.services.createGame(createCombatTown(setup));
      game.fixedTicks = true;
      // The sides stand ready until the fight is started.
      game.paused = true;
      this.combatRecord = new CombatRecord(setup.setting);
      return game;
    }
    const o = this.options;
    return this.services.createGame(worldSeed(o, this.services), startsWithOdin(o));
  }
  combatStatus(): CombatStatus | undefined {
    const record = this.combatRecord;
    if (!record) return undefined;
    return { paused: this.game.gameSpeed() === 0, speed: this.game.speed, record, seconds: record.seconds(this.game.state()) };
  }
  private configure(): void {
    if (this.options.combatScenario) return;
    const error = { value: '' };
    if (this.options.mapFile && !this.game.loadMapFile(this.options.mapFile, error))
      throw new Error(error.value);
    // Every town a player can be in has Odin and his tree children; only the Combat Simulator and the title are watched.
    ensureOdin(this.game.state());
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
    if (this.options.epilogue !== undefined) stageEpilogue(this.game, this.options.epilogue);
    if (this.options.startDay) startAtDay(this.game.town, this.options.startDay);
    if (
      (this.options.buildingStudio || this.options.buildingFile) &&
      !this.game.openBuildingEditor(this.options.buildingFile)
    )
      throw new Error('Cannot open building asset: ' + this.options.buildingFile);
    this.dirty = true;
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
  prebuild(width: number, height: number, seconds: number, budget: number): boolean {
    const game = this.game;
    return !game.town || (game.renderer.prebuild?.(game.town, game.camera, f(width), f(height), seconds, budget) ?? true);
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
    if (this.options.combatScenario && (!this.combatFramed || width !== this.lastWidth || height !== this.lastHeight)) {
      frameCombat(this.game, width, height, this.combatFree, GameAppState.sceneMinZoom);
      this.combatFramed = true;
    }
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
        this.onRoundBoundary ? this.checkRoundBoundary : undefined,
      );
    this.needsHitGeometry = true;
    this.combatRecord?.observe(this.game.state());
    this.sound.setAmbience(this.game.ambience());
    for (const cue of this.game.takeCues()) this.sound.play(cue);
    this.lastTime = seconds;
    this.dirty = authoring && !this.presentationFrozen;
    this.lastWidth = width;
    this.lastHeight = height;
  }
  event(e: AppEvent): void {
    // Until the opening choice is taken, the arrival's camera settling and its cards standing, Odin does not move (the
    // user, 2026-12-04): only the interface's own controls take a press.
    if (this.game.town && !this.game.town.titleShowcase && !this.options?.combatScenario && perkOffer(this.game.town)?.kind === 'opening' && !perkCardsOpen(this.game)) {
      clearOdinInput(this.game.town);
      const control = e.type.startsWith('Pointer') && e.finger !== 'stick' && this.game.context.controlAt(e.x, e.y);
      if (!control && !(e.type === 'KeyDown' && e.key === Key.Escape)) return;
    }
    // A finger held as Odin's joystick is Odin's alone, never the interface's.
    if (e.finger === 'stick') {
      if (this.game.town && !this.authoringTool()) odinEvent(this.game, e);
      this.dirty = true;
      return;
    }
    if (this.options?.combatScenario) {
      if (e.pointerType === 'touch' && this.game.handleTouchEvent?.(e)) return;
      this.dirty = this.game.sceneEvent(e) || this.dirty;
      return;
    }
    if (!this.authoringTool() && hasHudWindow(this.game)) {
      // A level's cards keep what is held for when play goes on; any other window lets go of it.
      if (!perkCardsOpen(this.game)) clearOdinInput(this.game.town);
      else if ((e.type === 'KeyDown' || e.type === 'KeyUp') && heldKeyEvent(this.game, e)) return;
      // A second thumb beside the joystick works the window, so a card can be taken while the stick stays held.
      if (e.finger === 'beside' && e.type === 'PointerDown' && this.game.context.controlAt(e.x, e.y)) e.claim = 'beside';
      this.dirty = true;
      if (this.game.context.inModal?.()) windowEvent(this.game, e);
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
                : this.game.scenePerson() >= 0
                  ? 'unit:' + this.game.scenePerson()
                  : 'world';
        }
        return;
      }
    }
    if (this.game.town && !this.authoringTool() && odinEvent(this.game, e)) {
      this.dirty = true;
      return;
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
    // F1 opens the Log; Escape closes it before it reaches any other meaning.
    if (e.type === 'KeyDown' && !this.authoringTool() && guideHotkey(this.game, e.text)) return;
    if ((e.type === 'KeyDown' || e.type === 'Text') && !this.authoringTool() && this.game.context.textFocused()) {
      if (e.type === 'Text') this.game.context.textInput(e.text);
      else this.game.context.key(e.key, e.shift);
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
      const primary = e.control || e.meta;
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
      if (e.text === 'f2' || e.text === 'f3') return;
      if (e.control || e.meta || e.alt) return;
      if (e.text === 'space') this.game.togglePause();
      else if (e.text === 'tab') this.game.cycleSpeed();
      else if (e.text === 'escape') this.game.cancel();
      else if (e.text === 'return') this.game.finish();
      else if (e.text === 'backspace') this.game.undoPoint();
      else if (e.text === 'r') this.game.rotate(f((e.shift ? -1 : 1) * f(0.2618)));
    }
  }
  takesTyping(at?: Point): boolean {
    return this.game.context.textFocused(at);
  }
  properties(): Property[] {
    return [
      property('speed', 'Simulation speed', this.game.gameSpeed(), 0, this.game.speedLimit(), 0.25),
      property('zoom', 'Camera zoom', this.game.view().zoom, widestZoom(this.game), GameAppState.maxZoom, 0.1),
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
      // The nearest of the speeds the player can choose (`speedChoices`), or the pause.
      const speed = value <= 0 ? 0 : this.game.speedChoices().reduce((best, s) => (Math.abs(s - value) < Math.abs(best - value) ? s : best));
      if (!speed) {
        if (this.game.gameSpeed()) this.game.togglePause();
      } else this.game.setSpeed(speed);
    } else if (id === 'zoom') this.game.view().zoom = f(clamp(value, widestZoom(this.game), GameAppState.maxZoom));
    else if (id === 'camera.x') this.game.view().x = f(clamp(value, -20000, 20000));
    else if (id === 'camera.y') this.game.view().y = f(clamp(value, -20000, 20000));
    else return false;
    return true;
  }
  takeRunRequest(): 'again' | 'title' | undefined {
    const asked = this.game.runRequest;
    this.game.runRequest = '';
    return asked || undefined;
  }
  logUnread(): number {
    return this.game.town && !this.options.combatScenario && !this.game.town.isTitleAutoplay() ? guideUnread(this.game.guide) : 0;
  }
  command(id: string, argument = ''): boolean {
    // The Log opens from Settings; closing it returns to the game.
    if (id === 'guide.log') {
      if (!this.game.town || this.options.combatScenario) return false;
      if (!this.game.guide.logOpen) toggleGuideLog(this.game);
      return true;
    }
    if (this.options.combatScenario && (id === 'session.save' || id === 'session.save-later' || id === 'session.load'))
      return false;
    if (id === 'session.modal') return hasHudWindow(this.game);
    if (id === 'invasion.send-group') return sendGroupNow(this.game.state()) > 0;
    if (id === 'session.freeze') {
      this.presentationFrozen = argument !== 'off';
      if (this.presentationFrozen) clearOdinInput(this.game.town);
      else if (this.game.town) startOpeningWait(this.game.town);
      return true;
    }
    if (id === 'session.arrival') {
      if (this.game.town) holdOpening(this.game.town, argument !== 'off');
      return true;
    }
    if (id === 'session.focus-settlement') {
      const hero = playingOdin(this.game) ? odinOf(this.game.state()) : null,
        p = hero?.position ?? this.game.state().map().camp(),
        at = project(p.x, p.y);
      this.game.setView(new Camera(at.x, f(at.y - 32), f(1.4)));
      this.dirty = true;
      return true;
    }
    if (id === 'session.suspend') {
      this.sound.fadeOut();
      clearOdinInput(this.game.town);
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
    // A run that has ended is never saved: Continue would only reopen its end (`session.retire-save` marks the file of it).
    // A run is over once Odin has fallen or the ending has begun: it is neither saved nor offered to continue.
    if (id === 'session.ended') return !!this.game.town && (runOver(this.game.state()) || !!this.game.ending);
    if ((id === 'session.save' || id === 'session.save-later') && this.command('session.ended')) return false;
    if (id === 'session.retire-save') {
      // An earlier checkpoint may still be sealing when the run ends.
      saveSerials.set(argument, (saveSerials.get(argument) ?? 0) + 1);
      let time: unknown = 0;
      try {
        time = (JSON.parse(this.services.files.readSync(argument + '.meta', 4096)) as { time?: unknown }).time;
      } catch {
        // A save written before slots carries no metadata.
      }
      try {
        this.services.files.stage(argument + '.meta', JSON.stringify({ time: typeof time === 'number' ? time : 0, over: true }));
        return true;
      } catch {
        return false;
      }
    }
    if (id === 'session.save-later') {
      // A later save of the same file, from any session, makes this one stale.
      const serial = (saveSerials.get(argument) ?? 0) + 1,
        metadata = JSON.stringify({ time: Date.now() }),
        files = this.services.files;
      saveSerials.set(argument, serial);
      try {
        const write = sealSaveInBackground(playerCheckpoint(this.game.state(), this.boundary)).then(
          (text) => {
            if (saveSerials.get(argument) !== serial) return;
            files.stage(argument, text);
            files.stage(argument + '.meta', metadata);
          },
        ).catch(error => console.error(error));
        let pending = pendingSaves.get(files);
        if (!pending) pendingSaves.set(files, (pending = new Set()));
        pending.add(write);
        void write.then(() => pending.delete(write));
        return true;
      } catch {
        return false;
      }
    }
    if (id === 'session.save') {
      try {
        saveSerials.set(argument, (saveSerials.get(argument) ?? 0) + 1);
        this.services.files.stage(argument, checkpointText(playerCheckpoint(this.game.state())));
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
        // The feed on screen was the previous game's.
        this.game.noticeFeed = [];
        resumeOdinControls(this.game);
        this.game.pendingSimulationTicks = 0;
        this.resumeFrame = true;
        const hero = playingOdin(this.game) ? odinOf(loaded) : null;
        const p = hero?.position ?? loaded.map().camp(),
          at = project(p.x, p.y);
        this.game.setView(new Camera(at.x, at.y, 1));
        this.boundary = undefined;
        this.dirty = true;
        this.lastTime = -1;
        return true;
      } catch (error) {
        console.error('The saved game could not be read', error);
        return false;
      }
    }
    if (id === 'session.authoring') return this.authoringTool();
    if (id === 'ui.cursor') return false;
    if (id === 'ui.text-input') return argument === 'off' && !this.takesTyping();
    if (id === 'runtime.step') {
      if (!this.editorAttached || this.playback !== Playback.Paused) return false;
      this.singleStep = true;
      return true;
    }
    if (id === 'runtime.playback') {
      if (!['playing', 'paused', 'stopped'].includes(argument)) return false;
      if (!this.editorAttached) {
        this.game.pickScenePerson(-1);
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
    if (id === 'simulator.speed' && this.options.combatScenario) {
      this.game.setSpeed(Number(argument));
      return true;
    }
    if (id === 'simulator.frame' && this.options.combatScenario) {
      const [x, y, w, h] = argument.split(',').map(Number);
      this.combatFree = { x, y, w, h };
      this.combatFramed = false;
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
      return this.game.buildingCommand(id === 'edit.building' ? 'asset.editor' : id, argument);
    }
    return false;
  }
  actions(): { id: string; label: string }[] {
    return [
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
      if (editing) this.game.pickScenePerson(-1);
    } else if (unit !== undefined && this.game.state().person(unit)) {
      if (editing) this.game.pickScenePerson(unit);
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
