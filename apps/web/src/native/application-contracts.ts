import type { Scene } from '@thorvg/webcanvas';
import { Key } from '../../../../packages/native-ui/src/types';
import type { Activity, Person } from '../../../../packages/engine/src/person';
import type { Building } from '../../../../packages/engine/src/town-models';
import type { CombatSetup } from './combat-simulator';
import type { CombatRecord } from './combat-record';
import type { Sound, Ambience } from '../../../../packages/native-audio/src/sound-types';
export type { Sound, Ambience } from '../../../../packages/native-audio/src/sound-types';

export interface Point {
  x: number;
  y: number;
}
export interface Camera extends Point {
  zoom: number;
}
export type SceneId = 'Title' | 'Game' | 'CombatSimulator';
export type AppEventType =
  'PointerDown' | 'PointerUp' | 'PointerMove' | 'Wheel' | 'KeyDown' | 'KeyUp' | 'Text' | 'PointerCancel' | 'Gesture';
export interface AppEvent {
  type: AppEventType;
  x: number;
  y: number;
  delta: number;
  button: number;
  key: Key;
  text: string;
  shift: boolean;
  control: boolean;
  alt: boolean;
  meta: boolean;
  pointerType?: string;
  gesture?: { dx: number; dy: number; scale: number };
  /**
   * Touch only: a finger held as Odin's joystick (`stick`), or a second finger set down beside it (`beside`). The game
   * answers a finger set down with `claim`: `stick` keeps the first finger apart as the stick, `beside` takes a second
   * finger for the interface instead of a pinch.
   */
  finger?: 'stick' | 'beside';
  claim?: 'stick' | 'beside';
  /** The physical key of a key event (`KeyboardEvent.code`), the same on every keyboard layout. */
  code?: string;
  repeat?: boolean;
}
export interface Property {
  id: string;
  label: string;
  value: number;
  minimum: number;
  maximum: number;
  step: number;
  readOnly: boolean;
}
export interface Application {
  title(): string;
  scene(): Scene;
  /** Detaches the HUD from scene() for an independently scaled surface, returning the same root on later calls. */
  separateHud?(): Scene;
  /** Whether the HUD has changed since its last presentation. */
  takeHudChanges?(): boolean;
  render(width: number, height: number, seconds: number): void;
  /** Builds the world's first drawing ahead, `budget` milliseconds a call, before it is first shown; true once built. */
  prebuild?(width: number, height: number, seconds: number, budget: number): boolean;
  /** Desired seconds until another presentation; user input can wake it earlier. */
  nextFrameDelay?(): number;
  /** Native hit geometry is valid only after the host has presented the Canvas. */
  presented?(pixelRatio: number): void;
  invalidatePresentation?(): void;
  setTouchInput?(enabled: boolean): void;
  /** Called after the simulation tick that starts or ends a battle. */
  onRoundBoundary?: () => void;
  /** Whether an editable control owns text input. A point also has to hit that control. */
  takesTyping?(at?: Point): boolean;
  combatStatus?(): CombatStatus | undefined;
  /** Explanations in the game's Log not yet read; Settings, where the Log opens, carries the mark. */
  logUnread?(): number;
  /** What the sheet that ends a run asked for, once: `again` for a new game, `title` for the title. */
  takeRunRequest?(): 'again' | 'title' | undefined;
  event(event: AppEvent): void;
  properties(): Property[];
  property(id: string, value: number): boolean;
  command(id: string, argument?: string): boolean;
  dispose(): void;
}
/** What the Combat Simulator's controls read from the fight. */
export interface CombatStatus {
  paused: boolean;
  speed: number;
  record: CombatRecord;
  seconds: number;
}
export interface LaunchOptions {
  world: 'Designed' | 'Random';
  seed?: number;
  mapFile: string;
  buildingAssets: string;
  buildingFile: string;
  titleScreen: boolean;
  saveFile: string;
  /** The Combat Simulator: a preset's id (an old scenario's name maps to the nearest), or `custom` with `combatSetup`. */
  combatScenario?: string;
  combatSetup?: CombatSetup;
  /** Plays the ending at once on a staged shore, for review: empty, or `held,felled[,round]` for its sheet. */
  epilogue?: string;
  /** A debug start at the dawn of day 1 to 9 of the campaign (`day-start.ts`). */
  startDay?: number;
  buildingStudio: boolean;
  weather: string;
}
export const defaultLaunchOptions = (): LaunchOptions => ({
  world: 'Designed',
  mapFile: '',
  buildingAssets: '',
  buildingFile: '',
  titleScreen: false,
  saveFile: '',
  buildingStudio: false,
  weather: '',
});
export interface NativeSound {
  play(cue: Sound): void;
  setAmbience(ambience: Ambience): void;
  fadeIn(seconds?: number): void;
  fadeOut(seconds?: number): void;
  playback?(state: 'Paused' | 'Stopped' | 'Playing'): void;
  dispose(): void;
}
export interface PreviewWorld {
  titleAutoplaySubject(): Person | null;
  building(id: number): Building | null | undefined;
  map(): { camp(): Point };
  camp(): { center: Point } | undefined | null;
  people(): readonly { id: number; moving(): boolean; activity: Activity }[];
}
export interface Preview {
  state(): PreviewWorld;
  view(): Camera;
  setView(camera: Camera): void;
  /** Builds only the scenery of these tiles (null: the whole map), for a view that does not move. */
  buildOnly?(region: { x0: number; y0: number; x1: number; y1: number } | null): void;
  worldScene(): Scene;
  render(width: number, height: number, seconds: number, hud: false): void;
  /** The title displays only the world, without preparing an invisible game HUD. */
  renderTitle?(width: number, height: number, seconds: number): void;
  /** The resident the title's view is on, or -1. */
  scenePerson(): number;
  pickScenePerson(id: number): void;
  ambience(): Ambience;
  takeCues(): Sound[];
  loadMapFile(path: string): boolean;
  dispose(): void;
}
export interface SceneServices {
  createApplication(options: LaunchOptions): Application;
  createPreview(seed: number): Preview;
  loadPreview(preview: Preview, path: string): boolean;
  prepareSavedWorld?(path: string): Promise<void> | undefined;
  createSound(): NativeSound;
  exists(path: string): boolean;
  /** Wall-clock milliseconds of the save at path; 0 when unknown. */
  savedAt(path: string): number;
  /** True for a save whose run has ended since it was written: Continue does not offer it. */
  runOver?(path: string): boolean;
  /** Stores a picture of the frame beside the save; worldOnly hides every interface layer while it is taken. */
  captureSave(path: string, worldOnly: (on: boolean) => void): void;
  /** Drops the picture of the save a pictureless one replaces. */
  clearSaveShot(path: string): void;
  /** JPEG bytes captured with the save at path, if any. */
  saveShot(path: string): Uint8Array | undefined;
  preferenceSavePath(): string;
  randomDevice(): number;
  designedWorldSeed: number;
  syncSave(): void;
}
export function emptyEvent(type: AppEventType): AppEvent {
  return {
    type,
    x: 0,
    y: 0,
    delta: 0,
    button: 1,
    key: Key.Unknown,
    text: '',
    shift: false,
    control: false,
    alt: false,
    meta: false,
  };
}
