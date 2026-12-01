// Frame ordering, input overlays and sound notifications from native GameApp::render.
import { heldSideways } from './turn-upright';
import type { Scene } from '@thorvg/webcanvas';
import { beforeTick, presentBetweenTicks } from './presented-motion';
import type { GameCommandApp } from './game-commands';
import { GameAppState, type Plan, type WorldRenderer } from './game-app-state';
import type { Traffic } from '../../../../packages/engine/src/traffic';
import type { Town } from '../../../../packages/engine/src/town';
import { Preview } from '../../../../packages/engine/src/game-tools';
import { Camera, type Point } from '../../../../packages/engine/src/geometry';
import { Activity } from '../../../../packages/engine/src/person';
import { clamp, f32 as f } from '../../../../packages/engine/src/numeric';
import { Cue, Sound, noticeCue } from '../../../../packages/native-audio/src/sound-types';
import { combatFrame } from './game-combat-hud';
import { Moment } from '../../../../packages/native-audio/src/music-director';
import { Rect } from '../../../../packages/native-ui/src';
import { queueWorkSounds } from './work-audio';
import { objectSelectionOverlay } from './selection-overlay';
import { keepTouchPlacementVisible } from './game-touch';
import { type BuildingEditor, type MapEditor } from '../../../../packages/native-editors/src';
import { applyBuildingAsset } from '../../../../packages/native-renderer/src/building-assets';
import type { BuildingFiles } from './building-files';
import { noticeDue, showNotice } from './notice-toast';
import { odinFrame } from './odin-controls';
import { endingFrame, endingPace, playEpilogue } from './epilogue';
import { endingDue, wonTime } from '../../../../packages/engine/src/campaign-steps';
import { TownState } from '../../../../packages/engine/src/town-state';
import { guideFrame } from './game-guide';
import { odinGroundMarks } from './odin-ground-marks';
import { groundLoadMarks } from './ground-load-marks';
export interface RenderWorld extends WorldRenderer {
  update(
    town: Town,
    traffic: Traffic,
    camera: Camera,
    width: number,
    height: number,
    seconds: number,
    preview: Preview,
    selected?: readonly number[],
  ): void;
}
export interface GameRenderApp extends GameCommandApp {
  renderer: RenderWorld;
  traffic: Traffic;
  editorServices: { buildings: BuildingFiles };
  buildings: BuildingEditor | null;
  buildingClose: boolean;
  atlas: MapEditor | null;
  mapDecision: boolean | null;
  startMap(map: Town['world']): void;
  closeMapEditor(play: boolean): void;
  spatial(cue: Cue, world: Point): Sound;
  gameSpeed(): number;
  speedLimit(): number;
  plan(): Plan;
  playMoment(moment: Moment, seconds: number): void;
  soundscape(seconds: number): void;
  hud(width: number, height: number): void;
  animatingUi(): boolean;
  reducedMotion(): boolean;
}
function advanceSettlement(app: GameRenderApp, elapsed: number): void {
  // A 30 Hz presentation takes two ordinary 60 Hz steps. AI and work orders keep the same cadence.
  const frequency = 60;
  const speed = app.gameSpeed(),
    ticks = app.pendingSimulationTicks + (speed > 0 ? elapsed * frequency * (app.fixedTicks ? speed : 1) : 0);
  const steps = Math.floor(ticks + 1e-8);
  app.pendingSimulationTicks = Math.max(0, ticks - steps);
  if (!steps) app.dispatchWork();
  for (let i = 0; i < steps; i++) {
    if (i === steps - 1) beforeTick(app.town);
    app.town.advance((app.fixedTicks ? 1 : app.gameSpeed()) / frequency, 1 / frequency);
    app.dispatchWork();
  }
}
export function renderScene(this: GameRenderApp, width: number, height: number): void {
  this.campResources.reset();
  this.viewWidth = width;
  this.viewHeight = height;
  this.last = 0;
  this.renderer.setSceneView(true);
  const preview = new Preview();
  preview.zoom = this.camera.zoom;
  this.renderer.update(this.town, this.traffic, this.camera, width, height, 0, preview, this.scenePick >= 0 ? [this.scenePick] : []);
  this.context.begin(this.theme, new Rect(0, 0, width, height), 0);
  this.context.end();
}
export function render(
  this: GameRenderApp,
  width: number,
  height: number,
  seconds: number,
  simulate = true,
  maxDelta = 0.25,
  uiSeconds = -1,
  worldOnly = false,
): void {
  this.theme.reducedMotion = this.reducedMotion();
  // The in-game setting, not only the OS preference, stills the water and the world shake.
  this.renderer.reducedMotion = this.theme.reducedMotion;
  width = f(width);
  height = f(height);
  if (this.atlas || this.buildings) this.campResources.reset();
  if (this.buildingClose) {
    this.buildings?.dispose();
    this.buildings = null;
    this.buildingClose = false;
    this.renderer.scene().opacity(255);
    this.last = seconds;
  }
  if (this.buildings) {
    this.viewWidth = width;
    this.viewHeight = height;
    this.last = seconds;
    this.context.begin({ ...this.theme, radius: 2 }, new Rect(0, 0, width, height), seconds);
    this.buildings.render(
      this.context,
      new Rect(0, 0, width, height),
      (asset, error) => {
        try {
          applyBuildingAsset(asset);
          this.editorServices.buildings.remember(this.buildings!.document());
          return true;
        } catch (cause) {
          error.value = cause instanceof Error ? cause.message : String(cause);
          return false;
        }
      },
      () => {
        this.buildingClose = true;
      },
    );
    this.context.end();
    return;
  }
  if (this.atlas && this.mapDecision !== null) {
    if (this.mapDecision) this.startMap(this.atlas.document().gameMap());
    const atlas = this.atlas;
    // The previous UI clip still holds the preview Scene until Context.end().
    this.context.deferRelease(() => atlas.dispose());
    this.atlas = null;
    this.mapDecision = null;
    this.renderer.scene().opacity(255);
    this.last = seconds;
  }
  if (this.atlas) {
    this.viewWidth = width;
    this.viewHeight = height;
    this.last = seconds;
    this.context.begin(this.theme, new Rect(0, 0, width, height), uiSeconds >= 0 ? uiSeconds : seconds);
    this.atlas.render(this.context, new Rect(0, 0, width, height), (play) => this.closeMapEditor(play));
    this.context.end();
    return;
  }
  const resized = width !== this.viewWidth || height !== this.viewHeight;
  this.viewWidth = width;
  this.viewHeight = height;
  if (resized) keepTouchPlacementVisible.call(this);
  const elapsed = !simulate || this.last < 0 ? 0 : clamp(seconds - this.last, 0, maxDelta);
  this.last = seconds;
  // The ending slows the world's clock for a moment as the last boss falls.
  if (simulate) advanceSettlement(this, this.ending ? elapsed * endingPace(this as never) : elapsed);
  // The campaign won (`campaign-steps.ts`): once Surtr's body has broken, the ending plays, the time held stopping
  // where he fell.
  if (!this.ending && endingDue(this.town)) {
    playEpilogue(this as never, Math.max(0, wonTime(this.town) - TownState.startingTime));
    // Level cards that stood open stop holding the world: the ending's walkers must walk (its HUD replaces them).
    this.paused = false;
  }
  // Units are drawn between the last tick and the next one; put back once the world is drawn.
  const backToTicks = simulate && this.gameSpeed() > 0 ? presentBetweenTicks(this.town, this.pendingSimulationTicks) : null;
  if (!worldOnly) odinFrame(this, elapsed);
  if (this.ending && !worldOnly) endingFrame(this as never, seconds);
  if (!this.town.person(this.scenePick)) this.scenePick = -1;
  if (simulate && !worldOnly) guideFrame(this);
  if (simulate || this.town.isTitleAutoplay()) {
    // The feed is drawn on the interface clock, so it is timed on it: the two clocks start apart.
    const feedNow = uiSeconds >= 0 ? uiSeconds : seconds;
    if (noticeDue(this, feedNow, this.town.notices.length > 0)) {
      const text = this.town.takeNotice();
      if (text) {
        showNotice(this, text, feedNow);
        this.cue(noticeCue(text));
      }
    }
    // Raids come unannounced: no howl, alarm or battle music when one sets out (the user, 2026-11-28).
    combatFrame(this, seconds);
    queueWorkSounds(this);
    let completed = false;
    for (const item of this.town.buildings()) {
      if (!item.built() || this.finished.includes(item.id)) continue;
      this.finished.push(item.id);
      if (this.heardFinished) this.cueAt(Cue.Complete, item.center);
      completed ||= this.heardFinished;
    }
    if (completed) this.playMoment(Moment.Build, seconds);
    this.heardFinished = true;
    this.soundscape(seconds);
  }
  if (this.selected >= 0 && !this.town.building(this.selected)) this.selected = -1;
  this.current = this.plan();
  odinGroundMarks(this);
  groundLoadMarks(this);
  this.renderer.update(
    this.town,
    this.traffic,
    this.camera,
    width,
    height,
    seconds,
    this.current.preview,
    this.scenePick >= 0 ? [this.scenePick] : [],
  );
  backToTicks?.();
  if (worldOnly) {
    this.renderer.setGroundSelection(this.scenePick >= 0 ? [{ key: `person:${this.scenePick}`, kind: 'person', hover: false }] : []);
    return;
  }
  this.context.begin(this.theme, new Rect(0, 0, width, height), uiSeconds >= 0 ? uiSeconds : seconds);
  objectSelectionOverlay(this);
  this.hud(width, height);
  this.context.end();
}
export function renderTitle(this: GameRenderApp, width: number, height: number, seconds: number): void {
  render.call(this, width, height, seconds, false, 0.25, -1, true);
}
export function takeCues(this: GameRenderApp): Sound[] {
  const out = this.cues;
  this.cues = [];
  return out;
}
export function nextFrameDelay(this: GameRenderApp): number {
  if (this.animatingUi()) return 1 / 60;
  if (this.buildings) return this.buildings.animating() ? 1 / 60 : 0.1;
  if (this.atlas) return this.atlas.dragging() ? 1 / 60 : 0.1;
  if (this.touchGesture) return 1 / 60;
  if (this.renderer.animating() || this.town.people().some(
    p => p.activity === Activity.Fighting || (p.moving() && p.id === this.scenePick),
  )) return 1 / 60;
  return 1 / 30;
}
export function animatingUi(this: GameRenderApp): boolean {
  return (
    this.campResources.animating() ||
    this.context.motionActive() ||
    Math.abs(f(this.timeReveal - (this.timeExpanded ? 1 : 0))) > f(0.001)
  );
}
export function worldScene(this: GameRenderApp): Scene {
  return this.renderer.scene();
}
export function hudScene(this: GameRenderApp): Scene {
  return this.context.scene();
}
/** The fastest speed: a fight never lowers it (the user, 2026-11-29: no slowing to double speed in a fight). */
export function speedLimit(this: GameRenderApp): number {
  return this.fixedTicks ? simulatorSpeeds.at(-1)! : GameAppState.maxSpeed;
}
/** The Combat Simulator's speeds: more ticks a frame, never longer ones. */
export const simulatorSpeeds = [1, 2, 4] as const;
export function gameSpeed(this: GameRenderApp): number {
  const limit = this.speedLimit();
  if (this.speed > limit) this.speed = limit;
  // A phone held sideways stands still behind the card that asks to turn it upright (`turn-upright.ts`).
  return this.paused || heldSideways(this) ? 0 : this.speed;
}
export function togglePause(this: GameRenderApp): void {
  this.paused = !this.paused;
}
export function cycleSpeed(this: GameRenderApp): void {
  const limit = this.speedLimit();
  this.speed = this.speed >= limit ? 1 : this.speed + 1;
  this.paused = false;
}
export function setSpeed(this: GameRenderApp, value: number): void {
  const limit = this.speedLimit();
  if (value > limit || value < 1) return;
  this.speed = value;
  this.paused = false;
}
