// Frame ordering, input overlays and sound notifications from native GameApp::render.
import type { Scene } from '@thorvg/webcanvas';
import type { GameCommandApp } from './game-commands';
import { GameAppState, type Plan, type WorldRenderer } from './game-app-state';
import type { Traffic } from '../../../../packages/engine/src/traffic';
import type { Town } from '../../../../packages/engine/src/town';
import { Preview } from '../../../../packages/engine/src/game-tools';
import { Camera, type Point } from '../../../../packages/engine/src/geometry';
import { Activity } from '../../../../packages/engine/src/person';
import { besieged } from '../../../../packages/engine/src/raid-progression';
import { fightAtHand } from '../../../../packages/engine/src/nearby-units';
import { clamp, f32 as f } from '../../../../packages/engine/src/numeric';
import { Cue, Sound, SpeechChannel, VoiceLine, noticeCue } from '../../../../packages/native-audio/src/sound-types';
import { combatFrame } from './game-combat-hud';
import { bannerNotice } from './swarm-hud';
import { Moment } from '../../../../packages/native-audio/src/music-director';
import { Rect } from '../../../../packages/native-ui/src';
import { queueWorkSounds } from './work-audio';
import { objectSelectionOverlay } from './selection-overlay';
import { renderPrayer } from './game-prayer';
import { measureArrivalHud, stepResidentArrival } from './resident-arrival';
import { keepTouchPlacementVisible } from './game-touch';
import {
  type CharacterEditor,
  type BuildingEditor,
  type MapEditor,
  type PortraitBackdrop,
} from '../../../../packages/native-editors/src';
import { applyBuildingAsset } from '../../../../packages/native-renderer/src/building-assets';
import type { BuildingFiles } from './building-files';
import { portraitBackdrop } from '../../../../packages/native-renderer/src/portrait-background';
import { noticeDue, showNotice } from './notice-toast';
import { odinFrame, odinHud } from './odin-controls';
import { odinGroundMarks } from './odin-ground-marks';
import { guideFrame } from './game-guide';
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
export interface SpeakerState {
  speech: { stop(): void };
  heard: bigint;
  heardChannel: SpeechChannel;
}
export interface GameRenderApp extends GameCommandApp {
  renderer: RenderWorld;
  traffic: Traffic;
  speakers: Map<number, SpeakerState>;
  editorServices: { buildings: BuildingFiles };
  buildings: BuildingEditor | null;
  buildingClose: boolean;
  editor: CharacterEditor | null;
  atlas: MapEditor | null;
  editorDecision: boolean | null;
  mapDecision: boolean | null;
  startMap(map: Town['world']): void;
  closeMapEditor(play: boolean): void;
  closeCharacterEditor(apply: boolean): void;
  spatial(cue: Cue, world: Point): Sound;
  gameSpeed(): number;
  speedLimit(): number;
  plan(): Plan;
  raiseAlarm(seconds: number): void;
  grunt(id: number): void;
  sayLine(id: number, line: VoiceLine): boolean;
  playMoment(moment: Moment, seconds: number): void;
  soundscape(seconds: number): void;
  updateSpeech(seconds: number): void;
  hud(width: number, height: number): void;
  animatingUi(): boolean;
  reducedMotion(): boolean;
}
function backdrop(town: Town, position: Point): PortraitBackdrop {
  const b = portraitBackdrop(town.map(), position, town.climate()),
    rgb = (c: readonly number[]) => ({ r: c[0], g: c[1], b: c[2] });
  return { ground: rgb(b.ground), left: rgb(b.left), right: rgb(b.right), distant: rgb(b.distant) };
}
function advanceSettlement(app: GameRenderApp, elapsed: number): void {
  // A 30 Hz presentation takes two ordinary 60 Hz steps. AI and work orders keep the same cadence.
  const frequency = 60;
  const ticks = app.pendingSimulationTicks + (app.gameSpeed() > 0 ? elapsed * frequency : 0);
  const steps = Math.floor(ticks + 1e-8);
  app.pendingSimulationTicks = Math.max(0, ticks - steps);
  if (!steps) app.dispatchWork();
  for (let i = 0; i < steps; i++) {
    app.town.advance(app.gameSpeed() / frequency, 1 / frequency);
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
  const presentationTime = uiSeconds >= 0 ? uiSeconds : seconds;
  this.renderer.arrivalSeconds = presentationTime;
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
  if (this.editor && this.editorDecision !== null) {
    if (this.editorDecision) this.town.customizePerson(this.editor.personId(), this.editor.current());
    this.editor = null;
    this.editorDecision = null;
    this.last = seconds;
  }
  const editing = this.editor !== null;
  const resized = width !== this.viewWidth || height !== this.viewHeight;
  this.viewWidth = width;
  this.viewHeight = height;
  if (resized) keepTouchPlacementVisible.call(this);
  const elapsed = !simulate || this.last < 0 ? 0 : clamp(seconds - this.last, 0, maxDelta);
  this.last = seconds;
  if (simulate && !editing && !this.prayer) advanceSettlement(this, elapsed);
  if (!editing && !worldOnly) odinFrame(this);
  if (this.residentArrival && !editing)
    stepResidentArrival(this, presentationTime, this.dockBounds.y, this.theme.reducedMotion);
  if (!this.town.person(this.scenePick)) this.scenePick = -1;
  for (const id of this.speakers.keys()) if (!this.town.person(id)) this.speakers.delete(id);
  if (simulate && !worldOnly && !editing && !this.prayer) guideFrame(this);
  if (simulate || this.town.isTitleAutoplay()) {
    // The feed is drawn on the interface clock, so it is timed on it: the two clocks start apart.
    const feedNow = uiSeconds >= 0 ? uiSeconds : seconds;
    if (noticeDue(this, feedNow, this.town.notices.length > 0)) {
      let text = this.town.takeNotice();
      // A den falling and the brood breaking have their own banner.
      while (text && bannerNotice(text)) text = this.town.takeNotice();
      if (text) {
        showNotice(this, text, feedNow);
        this.cue(noticeCue(text));
      }
    }
    // Besieged, the night's wave is heard as it sets out, long before it is near.
    if (this.town.raids() !== this.heardRaids && (this.town.raiding() || (besieged(this.town) && this.town.monsters().length))) {
      const howl = this.spatial(Cue.Howl, this.town.monsters().at(-1)!.position);
      howl.gain = Math.max(howl.gain, f(0.45));
      if (this.cues.length < 32) this.cues.push(howl);
      this.raiseAlarm(seconds);
    }
    this.heardRaids = this.town.raids();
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
  if (simulate || this.town.isTitleAutoplay()) this.updateSpeech(seconds);
  if (worldOnly) {
    this.renderer.setGroundSelection(this.scenePick >= 0 ? [{ key: `person:${this.scenePick}`, kind: 'person', hover: false }] : []);
    return;
  }
  this.context.begin(this.theme, new Rect(0, 0, width, height), uiSeconds >= 0 ? uiSeconds : seconds);
  if (this.prayer) {
    this.hud(width, height);
    renderPrayer.call(this, width, height);
    this.context.end();
    return;
  }
  if (!editing) objectSelectionOverlay(this);
  else this.renderer.setGroundSelection([]);
  this.hud(width, height);
  if (!editing && !this.context.inModal()) odinHud(this,width,height);
  const arrival = this.residentArrival;
  if (arrival?.placed) this.context.deferOverlay((_, controls) => measureArrivalHud(arrival, controls));
  if (this.editor) {
    const person = this.town.person(this.editor.personId());
    if (person) this.editor.setBackdrop(backdrop(this.town, person.position));
    this.editor.render(this.context, new Rect(0, 0, width, height), (apply) =>
      this.closeCharacterEditor(apply),
    );
  }
  this.context.end();
}
export function renderTitle(this: GameRenderApp, width: number, height: number, seconds: number): void {
  render.call(this, width, height, seconds, false, 0.25, -1, true);
}
export function takeCues(this: GameRenderApp): Sound[] {
  let out = this.cues;
  this.cues = [];
  out = out.filter(
    (sound) =>
      sound.cue !== Cue.Speech ||
      sound.speaker < 0 ||
      sound.speechChannel ===
        (sound.speaker === this.scenePick ? SpeechChannel.Selected : SpeechChannel.Nearby),
  );
  for (const [id, state] of this.speakers) {
    const channel = id === this.scenePick ? SpeechChannel.Selected : SpeechChannel.Nearby;
    if (!state.heard || state.heardChannel === channel) continue;
    const stop = new Sound(Cue.SpeechStop);
    stop.speaker = id;
    out.push(stop);
    state.heard = 0n;
    state.heardChannel = channel;
  }
  return out;
}
export function nextFrameDelay(this: GameRenderApp): number {
  if (this.animatingUi()) return 1 / 60;
  if (this.prayer) return 0.1;
  if (this.buildings) return this.buildings.animating() ? 1 / 60 : 0.1;
  if (this.atlas) return this.atlas.dragging() ? 1 / 60 : 0.1;
  if (this.editor) return 0.1;
  if (this.touchGesture) return 1 / 60;
  if (this.renderer.animating() || this.town.people().some(
    p => p.activity === Activity.Fighting || (p.moving() && p.id === this.scenePick),
  )) return 1 / 60;
  return 1 / 30;
}
export function animatingUi(this: GameRenderApp): boolean {
  if (this.prayer) return this.context.motionActive();
  return (
    !!this.residentArrival ||
    this.dockProgress < 1 ||
    this.campResources.animating() ||
    this.context.motionActive() ||
    this.questsAnimating ||
    Math.abs(f(this.timeReveal - (this.timeExpanded ? 1 : 0))) > f(0.001)
  );
}
export function worldScene(this: GameRenderApp): Scene {
  return this.renderer.scene();
}
export function hudScene(this: GameRenderApp): Scene {
  return this.context.scene();
}
export function speedLimit(this: GameRenderApp): number {
  if (this.town.realmActive()) return 1;
  // Besieged, raids never stop: only a fight near Odin or at a seat slows the clock.
  return (besieged(this.town) ? fightAtHand(this.town) : this.town.inCombat()) ? 2 : GameAppState.maxSpeed;
}
export function gameSpeed(this: GameRenderApp): number {
  const limit = this.speedLimit();
  // Legacy realms temporarily hold 1x. A battle in Midgard changes the chosen speed itself.
  if (limit === 1) return this.paused ? 0 : 1;
  // Besieged, the clock is only held while the fight lasts and takes up the chosen speed again by itself.
  if (besieged(this.town)) return this.paused ? 0 : Math.min(this.speed, limit);
  if (this.speed > limit) this.speed = limit;
  return this.paused ? 0 : this.speed;
}
export function togglePause(this: GameRenderApp): void {
  this.paused = !this.paused;
}
export function cycleSpeed(this: GameRenderApp): void {
  const limit = this.speedLimit();
  if (limit === 1) return;
  this.speed = this.speed >= limit ? 1 : this.speed + 1;
  this.paused = false;
}
export function setSpeed(this: GameRenderApp, value: number): void {
  const limit = this.speedLimit();
  if (value > limit || value < 1) return;
  if (limit !== 1) this.speed = value;
  this.paused = false;
}
