// Native GameApp composition. Module methods follow the original translation-unit boundaries.
import { GameAppState } from './game-app-state';
import type { GameRuntime } from './game-runtime';
import type { RenderWorld } from './game-render';
import type { EditorServices } from './game-editors';
import { Town } from '../../../../packages/engine/src/town';
import { Traffic } from '../../../../packages/engine/src/traffic';
import { Camera, project, point } from '../../../../packages/engine/src/geometry';
import { copyNative } from '../../../../packages/engine/src/native-copy';
import { PointerButton, toolStructure } from '../../../../packages/engine/src/game-tools';
import { Thunderstorm } from '../../../../packages/engine/src/thunderstorm';
import { MusicDirector, type MusicLibrary } from '../../../../packages/native-audio/src/music-director';
import { Context } from '../../../../packages/native-ui/src';
import { type MapEditor, type BuildingEditor } from '../../../../packages/native-editors/src';
import * as input from './game-input';
import * as commands from './game-commands';
import * as ambience from './game-ambience';
import * as rendering from './game-render';
import * as editors from './game-editors';
import * as buildingEditors from './game-building-editor';
import * as hud from './game-hud';
import * as dock from './game-context-dock';
import * as objectives from './game-objectives';
import * as sagaBanner from './saga-banner';
import * as skyHud from './game-sky-hud';
import * as soundscape from './game-soundscape';
import { refreshHoveredTarget } from './world-targets';
import * as touch from './game-touch';
const {
  pointerDown: rawDown,
  pointerUp: rawUp,
  pointerMove: rawMove,
  wheel: rawWheel,
  cancel: rawCancel,
  ...inputMethods
} = input;
const { buildGroups: unusedBuildGroups, ...hudMethods } = hud;
const methods = {
  ...touch,
  ...inputMethods,
  ...commands,
  ...ambience,
  ...rendering,
  ...editors,
  ...buildingEditors,
  ...hudMethods,
  ...dock,
  ...objectives,
  ...sagaBanner,
  ...skyHud,
  ...soundscape,
};
type Bound<T> = { [K in keyof T]: T[K] extends (...args: infer A) => infer R ? (...args: A) => R : never };
export interface GameApp extends Bound<typeof methods> {}
export interface GameAppServices extends EditorServices {
  createContext(): Context;
  createRenderer(): RenderWorld;
  sounds: MusicLibrary;
}
export class GameApp extends GameAppState implements GameRuntime {
  declare renderer: RenderWorld;
  traffic: Traffic;
  director: MusicDirector;
  storm = new Thunderstorm();
  buildings: BuildingEditor | null = null;
  buildingClose = false;
  atlas: MapEditor | null = null;
  mapDecision: boolean | null = null;
  readonly editorServices: EditorServices;
  constructor(
    seedOrSource: number | Town | GameApp,
    private readonly services: GameAppServices,
  ) {
    const source = seedOrSource instanceof GameApp ? seedOrSource : null;
    const town = typeof seedOrSource === 'number' ? new Town(seedOrSource)
      : seedOrSource instanceof Town ? seedOrSource : copyNative(seedOrSource.town);
    if (typeof seedOrSource === 'number') town.unfounded = true;
    super(town, services.createRenderer(), services.createContext());
    this.editorServices = services;
    this.traffic = source ? copyNative(source.traffic) : new Traffic(town.map().seed());
    this.director = new MusicDirector(services.sounds);
    if (source) {
      this.touchMode = source.touchMode;
      this.theme = copyNative(source.theme);
      this.camera = copyNative(source.camera);
      this.scenePick = source.scenePick;
      this.speed = source.speed;
      this.paused = source.paused;
      this.workQueue = copyNative(source.workQueue);
      this.workSerial = source.workSerial;
      this.last = 0;
    } else {
      const focus = project(town.map().camp().x, town.map().camp().y);
      this.camera = town.map().giant()
        ? new Camera(focus.x, Math.fround(focus.y - 207), Math.fround(GameAppState.minZoom))
        : new Camera(focus.x, focus.y, Math.fround(Math.max(1.4, GameAppState.minZoom)));
    }
  }
  state(): Town {
    return this.town;
  }
  worldPresented(pixelRatio: number): boolean {
    if (this.atlas || this.buildings) {
      this.invalidatePresentation();
      return false;
    }
    const previous = this.hoveredWorldTarget?.hit?.key ?? '';
    this.renderer.presented(pixelRatio);
    refreshHoveredTarget(this);
    return previous !== (this.hoveredWorldTarget?.hit?.key ?? '');
  }
  invalidatePresentation(): void {
    this.hoveredWorldTarget = null;
    this.renderer.invalidatePresentation();
  }
  view(): Camera {
    return this.camera;
  }
  /** Builds only the scenery of these tiles (null: the whole map), for a view that does not move. */
  buildOnly(region: { x0: number; y0: number; x1: number; y1: number } | null): void {
    this.renderer.buildOnly(region);
  }
  setView(camera: { x: number; y: number; zoom: number }): void {
    this.camera = new Camera(Math.fround(camera.x), Math.fround(camera.y), Math.fround(camera.zoom));
    this.invalidatePresentation();
  }
  selectedBuilding(): number {
    return this.selected;
  }
  /** The resident the developer's scene tool has in hand, or -1. */
  scenePerson(): number {
    return this.scenePick;
  }
  pickScenePerson(id: number): void {
    this.scenePick = id;
  }
  /** The building a tool sets down under the cursor; a farm is drawn as an area instead. */
  toolStructure() {
    return toolStructure(this.tool);
  }
  contextPanelBounds() {
    return this.dockBounds;
  }
  rotate(radians: number): void {
    this.freeAngle = Math.fround(this.freeAngle + Math.fround(radians));
  }
  pointerDown(x: number, y: number, button: PointerButton): void {
    if (this.atlas) {
      this.atlas.pointerDown(this.context, point(x, y), button === PointerButton.Secondary);
      return;
    }
    if (this.buildings) {
      if (button === PointerButton.Primary) this.context.pointerDown(x, y);
      return;
    }
    rawDown.call(this, x, y, button);
  }
  pointerMove(x: number, y: number): void {
    if (this.atlas) {
      this.atlas.pointerMove(this.context, point(x, y));
      return;
    }
    if (this.buildings) {
      this.context.pointerMove(x, y);
      return;
    }
    rawMove.call(this, x, y);
  }
  pointerUp(x: number, y: number, button: PointerButton): void {
    if (this.atlas) {
      this.atlas.pointerUp(this.context, point(x, y), button === PointerButton.Secondary);
      return;
    }
    if (this.buildings) {
      if (button === PointerButton.Primary) this.context.pointerUp(x, y);
      return;
    }
    rawUp.call(this, x, y, button);
  }
  wheel(x: number, y: number, amount: number): void {
    if (this.atlas) {
      this.atlas.wheel(this.context, point(x, y), amount);
      return;
    }
    if (this.buildings) {
      this.context.pointerMove(x, y);
      this.context.wheel(amount);
      return;
    }
    rawWheel.call(this, x, y, amount);
  }
  cancel(): void {
    if (this.buildings) {
      this.buildings.command('close');
      return;
    }
    if (this.atlas) {
      this.closeMapEditor(false);
      return;
    }
    rawCancel.call(this);
  }
  fork(): GameApp {
    return new GameApp(this, this.services);
  }
  dispose(): void {
    this.context.dispose();
    this.atlas?.dispose();
    this.buildings?.dispose();
    this.campResources.dispose();
    this.dockContent?.dispose();
    this.dockGhost?.dispose();
    this.combatHud.dispose();
    this.skyArtwork?.dispose();
    this.renderer.dispose();
  }
}
Object.assign(GameApp.prototype, methods);
