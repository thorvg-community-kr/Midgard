import type { Paint, Scene } from '@thorvg/webcanvas';
import type { Ending } from './epilogue';
import type { RunBeaten } from './best-run';
import { Town } from '../../../../packages/engine/src/town';
import { bounded, playArea } from '../../../../packages/engine/src/play-area';
import { Camera, point, type Outline, type Point } from '../../../../packages/engine/src/geometry';
import { Resources } from '../../../../packages/engine/src/building-catalog';
import { Activity } from '../../../../packages/engine/src/person';
import { Tool, Preview } from '../../../../packages/engine/src/game-tools';
import { Context, Rect } from '../../../../packages/native-ui/src';
import { Sound } from '../../../../packages/native-audio/src/sound-types';
import type { Strike } from '../../../../packages/engine/src/thunderstorm';
import type { Building } from '../../../../packages/engine/src/town-models';
import { CampResourceHud } from './camp-resource-hud';
import { newestNotice, type Notice } from './notice-toast';
import { gameTheme } from './game-theme';
import { CombatHudState } from './game-combat-hud';
import { GuideState } from './game-guide';
import type { WorldObjectRef } from './world-targets';
import type {
  WorldHit,
  SelectionGeometry,
  GroundSelectionMarker,
} from '../../../../packages/native-renderer/src/world-picking-types';
export { gameTheme } from './game-theme';

export interface WorldRenderer {
  scene(): Scene;
  pick(screen: Point): WorldHit | null;
  selectionGeometry(ref: WorldObjectRef): SelectionGeometry | null;
  setGroundSelection(markers: readonly GroundSelectionMarker[]): void;
  presented(pixelRatio: number): void;
  invalidatePresentation(): void;
  visible(at: Point): boolean;
  buildingDrawnAt(town: Town, projected: Point): number;
  buildingRoof(building: Building): Point | null | undefined;
  animating(): boolean;
  invalidateMap(): void;
  /** Builds only the scenery of these tiles (null: the whole map). */
  buildOnly(region: { x0: number; y0: number; x1: number; y1: number } | null): void;
  /** Builds the first drawing ahead, a slice a call; true once built (`WorldRenderer.prebuild`). */
  prebuild?(town: Town, camera: Camera, width: number, height: number, seconds: number, budget: number): boolean;
  reducedMotion: boolean;
  /** The ending's tones of the ground (`epilogue.ts`): sea turned blue, land come to life, steps beyond lifted. */
  ending: { sea: number; land: number; beyond: number };
  /** Seconds into the ending's cheer, -1 while none (`epilogue.ts`). */
  cheer: number;
  setSceneView(value: boolean): void;
  lightning(strike: Strike): void;
  dispose(): void;
}
export class Plan {
  preview = new Preview();
  problem = '';
  cost = new Resources();
}
export interface QueuedWork {
  activity: Activity;
  target: number;
  serial: bigint;
}
/** Map 4's stage on a desktop: at the widest view the lane takes this share of the screen's height (`lane`), its middle
 * this far down it (`at`), so the wall shows above and the sea below; never drawn back past `widest`. */
export const stageRules = { lane: 0.5, at: 0.56, widest: 1.7 };
/** Map 4's lane on the screen, in a game the player is in. */
export const stageFrame = (town: Town): { mid: number; depth: number } | undefined =>
  bounded(town) ? playArea(town.world).frame?.stage : undefined;
/** A desktop window's shorter side, in CSS pixels: the widest view on a touch screen takes in as much land across its own. */
const touchSide = 900;
/** The widest the player may draw the view back: a touch screen keeps the desktop's reach of land across its shorter side. */
export function widestZoom(app: Pick<GameAppState, 'touchMode' | 'viewWidth' | 'viewHeight'> & { town?: Town }): number {
  const stage = app.town && !app.touchMode ? stageFrame(app.town) : undefined;
  if (stage) return Math.fround(Math.min(GameAppState.maxZoom, Math.max(stageRules.widest, app.viewHeight * stageRules.lane / stage.depth)));
  if (!app.touchMode) return GameAppState.minZoom;
  return Math.fround(GameAppState.minZoom * Math.min(1, Math.min(app.viewWidth, app.viewHeight) / touchSide));
}
/** State shared by direct translations of the native GameApp translation units. */
/** The game's speeds (the user, 2026-12-02: "Maximum 2x speed, subdivided as 1.25, 1.5, 1.75, 2."). */
export const gameSpeeds: readonly number[] = [1, 1.25, 1.5, 1.75, 2];
export class GameAppState {
  static readonly maxSpeed = gameSpeeds[gameSpeeds.length - 1];
  /** One notch of the mouse wheel zooms by this factor. */
  static readonly zoomStep = 1.12;
  /** Close enough to see one small unit well. */
  static readonly maxZoom = 12;
  /** The widest view is fourteen notches of the wheel out from the closest (the user, 2026-11-29). */
  static readonly minZoom = Math.fround(GameAppState.maxZoom / Math.pow(GameAppState.zoomStep, 14));
  /** The developer's scene tool (the combat simulator, a stopped scene in the editor) may draw back farther. */
  static readonly sceneMinZoom = 0.9;
  theme = gameTheme();
  camera = new Camera();
  /**
   * The zoom the view is easing toward while the player zooms, or -1 when it stands (`zoomBy`, `easeZoom`), and the
   * point of the screen it is anchored at (null: the view's middle, which the follow keeps on Odin).
   */
  zoomGoal = -1;
  zoomAnchor: { x: number; y: number } | null = null;
  touchMode = false;
  touchGesture: { start: Point; last: Point; mode: 'tap' | 'pan' | 'place' | 'draw' | 'ui' } | null = null;
  touchPlacement: Point | null = null;
  tool = Tool.Select;
  mouse = point(-1, -1);
  cursor = point(-1, -1);
  roadStroke: Point[] = [];
  roadPress: Point | null = null;
  roadMoved = false;
  outline: Outline = [];
  freeAngle = 0;
  /** The resident the developer's scene tool has in hand; play has no selection. */
  scenePick = -1;
  hoveredWorldTarget: { screen: Point; hit: WorldHit | null } | null = null;
  speed = 1;
  paused = false;
  /** Speed runs more ticks of one length instead of longer ticks, so a fight plays out alike at any speed (the Combat Simulator). */
  fixedTicks = false;
  /** The build menu's page, -1 while it is closed (`build-window.ts`). */
  globalCard = -1;
  campResources = new CampResourceHud();
  cues: Sound[] = [];
  heardSelected = -1;
  heardStatus = '';
  wasDark = false;
  soundscaping = false;
  nextRaven = 30;
  nextAnimal = 4;
  nextPig = 6;
  heardAnimal = 0n;
  heardBlow = 0n;
  heardTree = 0n;
  finished: number[] = [];
  heardFinished = false;
  hudPointer = false;
  selected = -1;
  /** The inventory is open beside Odin's arc. */
  inventoryOpen = false;
  /** Odin's arc of buttons is shown (Q, or its handle on touch); hidden, every key still works. Not saved. */
  arcOpen = false;
  workQueue: QueuedWork[] = [];
  workSerial = 0n;
  lastDispatch = -1;
  viewWidth = 1;
  viewHeight = 1;
  last = -1;
  /** Real seconds of play for unit drawings, independent of game speed and time spent in pause menus. */
  unitSeconds = 0;
  /** Fraction of the next live simulation tick accumulated between presentations. */
  pendingSimulationTicks = 0;
  current = new Plan();
  status = '';
  /** Notices on screen, oldest first. */
  noticeFeed: Notice[] = [];
  /** The newest notice on screen; setting it to '' clears the feed. */
  get notice(): string {
    return newestNotice(this);
  }
  set notice(value: string) {
    if (!value) this.noticeFeed = [];
  }
  /** When the newest notice leaves; setting 0 puts every notice away. */
  get noticeUntil(): number {
    return this.noticeFeed.at(-1)?.until ?? 0;
  }
  set noticeUntil(value: number) {
    if (value <= 0) this.noticeFeed = [];
    else if (this.noticeFeed.length) this.noticeFeed.at(-1)!.until = value;
  }
  /** What the sheet that ends a run asked for: a new game or the title. The scene takes it and clears it. */
  runRequest: '' | 'again' | 'title' = '';
  /** The ending, once the last boss has fallen (`epilogue.ts`); null while the war goes on. Not saved. */
  ending: Ending | null = null;
  /** The day the run reached with the rounds on (`raid-rounds.ts`), for the ending's sheet: set as it starts. */
  endingRound: number | undefined = undefined;
  /** When the sheet that ends a run first saw Odin fallen, on the interface clock; -1 while he stands. */
  fallenAt = -1;
  /** What the run that has ended beat of the best kept in this browser (`best-run.ts`), set as the sheet first rises. */
  runBeaten: RunBeaten | null = null;
  /** Build-menu unlocks: the town last read, tools already announced, tools marked new, new tools on the open page. */
  unlockTown: Town | null = null;
  unlockKnown = new Set<Tool>();
  unlockFresh = new Set<Tool>();
  unlockViewed = new Set<Tool>();
  skyArtwork: Paint | null = null;
  skyBounds = new Rect();
  timeToggleBounds = new Rect();
  timePanelBounds = new Rect();
  skyHovered = false;
  timeExpanded = false;
  timeReveal = 0;
  timeUiAt = -1;
  scenePanAt: Point | null = null;
  sceneDragAt: Point | null = null;
  sceneDragOrigin: Point | null = null;
  /** Combat HUD: heard combat cues and the auto-pause banner. */
  combatHud = new CombatHudState();
  /** First-time moments: what was told, the card on screen and the Log. */
  guide = new GuideState();
  constructor(
    public town: Town,
    public renderer: WorldRenderer,
    public context: Context,
  ) {}
}
