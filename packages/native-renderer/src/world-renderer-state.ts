import type { HearthFire } from './hearth-fire';
import type { ThorVGNamespace, Scene } from '@thorvg/webcanvas';
import { Camera, isoMatrix, point, type Point } from '../../engine/src/geometry';
import { Preview } from '../../engine/src/game-tools';
import { VisibilityMap } from '../../engine/src/visibility-map';
import { Weather, type Climate } from '../../engine/src/climate';
import type { Strike } from '../../engine/src/thunderstorm';
import { Rect } from '../../native-ui/src/types';
import { PaintNode, ShapeNode, SceneNode, TextNode, AnimationNode, identity, type Matrix, type Rgb, PictureNode } from './paint';
import type { PickSource } from './world-pick-registry';
import { SUN_PASSES } from './vector-paint';
import { WebCanvasAdapter } from './webcanvas-adapter';
import { BuildingPictures } from './building-pictures';
import { Flicker } from './light-flicker';
import type { RiseAnimation } from './building-animation';
import type { TextBounds } from './world-sprites';
import type { Reach } from './world-depth';
import type { OdinDoll } from './odin-figure';
import type { Tinted } from './terrain-painter';
import type { TileRegion } from './render-types';
import type { WorldMap } from '../../engine/src/world-map';
import type { WorldTree } from './world-tree';
import type { WreathArt } from './world-wreath';
import type { VolcanoLight } from './volcano-painter';
import type { CloudMottle } from './cloud-mottle';
import type { CloudField } from './cloud-shapes';
import type { MistField } from './mist-bands';
import { shadowState } from './cast-shadows';
export const isoLayer = (): SceneNode => new SceneNode().transform(isoMatrix() as unknown as Matrix);
export interface Visual {
  /** What is shown: the rise while it goes up or comes down, the still of its last frame once it stands. */
  picture: AnimationNode | PictureNode;
  rise: AnimationNode;
  settled?: AnimationNode;
  /** The scene it is drawn in and the list it is picked by, where the shown picture is swapped. */
  holder?: SceneNode;
  body?: PaintNode[];
  nestEggs?: ShapeNode[];
  layout: RiseAnimation;
  version: number;
  appearances: bigint[];
  center: Point;
  angle: number;
  start: number;
  frame: number;
}
import type { SproutSprite } from './world-sprouts';
export interface Sprite {
  paint: SceneNode;
  row: number;
  seen: boolean;
  /** What picks it, kept and refreshed in place each frame (a monster's). */
  pick?: PickSource;
  animationFrame?: number;
}
interface BeastSprite extends Sprite {
  animationFps?: number;
  reach?: Reach;
  unseen?: boolean;
  reducedMotion?: boolean;
}
/** Odin in the world; the tree children have their own sprites (world-sprouts.ts). */
export interface Figure extends Sprite {
  doll: OdinDoll;
  last: Point;
  stride: number;
  facing: number;
  striding: boolean;
  /** The final held pose, if its clip has stopped moving. */
  heldPose?: string;
  sampledAt?: number;
  /** When the figure was last drawn. */
  shown?: number;
  /** 0 standing, 1 flat on the ground: eased toward whichever he is. */
  lying?: number;
  /** Eases between standing and sitting at a campfire. */
  sitting?: number;
  /** The tool stroke whose pose already set his facing. */
  workStarted?: number;
}
export interface Pool {
  center: Point;
  rx: number;
  ry: number;
  warmth: Rgb;
  flicker: Flicker;
  glow?: PaintNode;
  halo?: PaintNode;
  flame: Point;
  hole?: PaintNode;
  tint?: PaintNode;
  glowAt: Matrix;
  /** Whether it could be seen in the last frame's view; undefined before its first. */
  seen?: boolean;
}
export const pool = (
  center: Point,
  rx: number,
  ry: number,
  warmth: Rgb = [0, 0, 0],
  flicker = Flicker.Magic,
  glow?: PaintNode,
  halo?: PaintNode,
  flame = point(),
): Pool => ({ center, rx, ry, warmth, flicker, glow, halo, flame, glowAt: identity });
export interface Landmark {
  paint?: SceneNode;
  key: bigint;
}
export interface GroundChunk {
  area: TileRegion;
  bounds: Rect;
  scene: SceneNode;
  terrain: SceneNode;
  tints: Tinted[];
  dirty: boolean;
  edited: boolean;
}
export interface FallingTree {
  paint: SceneNode;
  body: SceneNode;
  pivot: Point;
  row: number;
  at: number;
  side: number;
}
export interface GrowingTree {
  paint: SceneNode;
  body: SceneNode;
  leaves: ShapeNode;
  foot: Point;
  row: number;
  cell: number;
  index: number;
  at: number;
}
/** Native retained state. Browser/module ownership stays with the application. */
/** A box of tiles, edges included. */
export interface TileBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
/** Whether the tile at `x`, `y` is built: inside the renderer's region, or anywhere when it has none. */
export const builds = (s: { region: TileBox | null }, x: number, y: number): boolean =>
  !s.region || (x >= s.region.x0 && x <= s.region.x1 && y >= s.region.y0 && y <= s.region.y1);
export class WorldRendererState {
  readonly buildingPictures = new BuildingPictures();
  readonly adapter: WebCanvasAdapter;
  editorView = false;
  sceneView = false;
  root = new SceneNode();
  world = new SceneNode();
  ground = isoLayer();
  /** Surface details that disappear under each strip of freshly tilled soil. */
  groundCover = new SceneNode();
  farmland = isoLayer();
  /**
   * Ground mist closes outside current sight. Standing objects sample the same field at their feet.
   */
  mist = isoLayer();
  roads = isoLayer();
  /** The land beyond the play area, dim under the thought, over all that lies on the ground (`land-beyond.ts`). */
  beyond = isoLayer();
  /** The starting point whose play area dims the land beyond it, in a game with bounds; null where nothing dims. */
  beyondCamp: Point | null = null;
  /** What stands takes the dim of the ground under its foot from this map. */
  beyondMap: Pick<WorldMap, 'value'> | null = null;
  /** What stands casts its shadow here: on the ground and the water, under every figure and trunk. */
  shadows = new SceneNode();
  castShadows = shadowState(this.shadows);
  /** The fires' own shadows at night, in the same tone, each faded toward the edge of its light (`fire-light.ts`). */
  fireShadows = new SceneNode();
  lights = new SceneNode();
  roadLights = new SceneNode();
  objects = new SceneNode();
  effects = new SceneNode();
  overlay = new SceneNode();
  selection = new SceneNode();
  background = new ShapeNode();
  vignette = new ShapeNode();
  darkness = new SceneNode();
  warmth = new SceneNode();
  cloudMistPicture = new PictureNode(new Uint8Array(4), 1, 1);
  /** Keep the mask scene attached while the fog picture inside it is refreshed. */
  cloudMist = isoLayer().add(this.cloudMistPicture).opacity(0);
  /** Cloud shadows fall across the land, figures and daylight and fade under the mist. The mist's mask is set the
   * first time the mist shows (`updateVision`): with the mist lifted it hides nothing, and ThorVG composed the clouds
   * through it every frame all the same. */
  clouds = new SceneNode();
  sunlight = new SceneNode();
  ornaments = new SceneNode();
  combat = new SceneNode();
  /** Combat shapes flat on the ground (telegraphs, skill areas, rings), under selection rings and figures. */
  combatGround = new SceneNode();
  /** Rain splashing on the ground and water, under every unit. */
  splashes = isoLayer();
  overcast = new ShapeNode();
  precipitation = new ShapeNode();
  mapName = new SceneNode();
  storm = new SceneNode();
  damageBack: ShapeNode | null = null;
  damageLeft: ShapeNode | null = null;
  strike: Strike | null = null;
  struck = point();
  nameDirty = true;
  lettering: { text: TextNode; shadow: TextNode; at: Point; box: TextBounds } | null = null;
  hearths: HearthFire[] = [];
  pulses: PaintNode[] = [];
  wispPaints: PaintNode[] = [];
  /** The World Tree that stands in the scene, for the wind and its drifting leaves. */
  worldTree: WorldTree | null = null;
  worldTreeGrown: WorldTree | null = null;
  /** How many leaves the player has seen on the boughs of which map. */
  boughShown = { place: -1n, leaves: 0 };
  /** What the standing tree's boughs were painted from. */
  boughGrowth = -1;
  worldTreeRow = -1;
  /** The World Tree's boughs round the coasts: one holder a piece, built when first seen. */
  wreath: WreathArt | null = null;
  fireRow = -1;
  skullRow = -1;
  skullPaint: Landmark = { key: -1n };
  worldTreePaint: Landmark = { key: -1n };
  volcanoPaint: Landmark = { key: -1n };
  volcanoLight: VolcanoLight | null = null;
  rows: SceneNode[] = [];
  rowBuildings: SceneNode[] = [];
  rowLamps: SceneNode[] = [];
  rowTrees: SceneNode[] = [];
  rowCanopies: SceneNode[][] = [];
  swayAt = -1;
  swaying = false;
  treeKeys: bigint[] = [];
  /** Rows of scenery still drawn in an older look of the season, swept to the new one a few a frame (`look-sweep.ts`),
   * and the climate each row was last drawn in. */
  lookRows = new Set<number>();
  /** Device pixels a CSS pixel of the world's canvas, as last presented: the texels of scenery's pictures (`tree-cards.ts`). */
  pixelRatio = (globalThis as { devicePixelRatio?: number }).devicePixelRatio || 1;
  rowLook: (Climate | undefined)[] = [];
  miningRevision = 0;
  wisps: { foot: Point; center: Point; color: Rgb; radius: number }[] = [];
  pools: Pool[] = [];
  buildingPools = 0;
  lamps: Point[] = [];
  vision: { center: Point; radius: number }[] = [];
  currentVisibility = new VisibilityMap();
  /** Vision has run: the world has a fog of war (the editors and scene views have none). */
  fogged = false;
  mistField: MistField | null = null;
  /** The mist's soft picture, once the fog of war is on. */
  mistPicture: PictureNode | null = null;
  /** The warm pass of the day's light as a picture that thins out under the mist, and the scene it is blended through. */
  warmPicture = new PictureNode(new Uint8Array(4), 1, 1);
  warmLayer = isoLayer().blend('add');
  /** When the mist was last redrawn, how many times so far, and the view and sight it was drawn for. */
  mistAt = -1;
  mistTick = 0;
  mistView = [0, 0, 0, 0];
  mistKey = '';
  /**
   * The game has no fog of war: the user had it removed, so the whole map is drawn as if all of it were in sight,
   * with no mist, nothing dimmed and nothing hidden by distance. The mist's machinery stays for its checks, which
   * switch it on.
   */
  mistLifted = true;
  /** Whether the warm pass of the day's light is the picture that spares the mist. */
  warmthCut = false;
  /** Landmarks seen so far, by their depth key: the bank keeps off their whole ground from then on. */
  cloudShapes: SceneNode[] = [];
  mottle: CloudMottle | null = null;
  cloudField: CloudField | null = null;
  ornamentLook = -1n;
  /** A terrain edit waits this long for the stroke to move on before trees and props are rebuilt. */
  terrainEditedAt = -1;
  terrainEditPending = false;
  /** Screen-space centre of the latest terrain edit; its nearest ground chunks repaint first. */
  terrainEditFocus = { x: 0, y: 0 };
  sunPasses: ShapeNode[] = [];
  /** The scene each pass of the day's light is blended through, in the same order. */
  sunLayers: SceneNode[] = [];
  darkVeil: ShapeNode | null = null;
  fitted = [0, 0, 0, 0];
  shownGrey = 0;
  shownSun = 1;
  shownShade = 0;
  shownCloudy = 0;
  shownWet = 0;
  fallingIntensity = 0;
  falling = Weather.Rain;
  weatherAt = -1;
  visuals = new Map<number, Visual>();
  figures = new Map<number, Figure>();
  beasts = new Map<number, BeastSprite>();
  /** The tree children, drawn by their own small figure (world-sprouts.ts). */
  sprouts = new Map<number, SproutSprite>();
  climateKey = -1;
  lastAnimate = -1;
  /**
   * The tiles whose scenery is built, or null for the whole map. A fixed view (the title) builds only what it can
   * see: trees, peaks, buildings, gates, the wreath's pieces and the ground's ornaments outside are never made.
   */
  region: TileBox | null = null;
  revision = 0n;
  roadRevision = -1n;
  appearanceGeneration = 0n;
  groundTints: Tinted[] = [];
  groundChunks: GroundChunk[] = [];
  overviewChunks: GroundChunk[] = [];
  detailedGround: SceneNode | null = null;
  overviewGround: SceneNode | null = null;
  groundWidth = 0;
  groundHeight = 0;
  shownPreview = new Preview();
  view = new Camera();
  viewWidth = 0;
  viewHeight = 0;
  lastFlicker = -1;
  treeBounds: Rect[] = [];
  fallingTrees: FallingTree[] = [];
  growingTrees: GrowingTree[] = [];
  treeCounts = new Uint8Array();
  renderedAt = 0;
  /** Seconds into the ending's cheer on the frame clock, -1 while there is none (`epilogue.ts` in the app): the tree
   * children standing hop with what they hold raised, and Odin raises Gungnir. */
  cheer = -1;
  seenTreeEvent = 0n;
  /** Keeps water and other ambient motion still; the app may set it from its own preference. */
  reducedMotion = false;
  waterAt = -1;
  waterStill = false;
  constructor(readonly tvg: ThorVGNamespace) {
    this.adapter = new WebCanvasAdapter(tvg);
    this.root.add(this.background).add(this.world).add(this.overcast).add(this.vignette);
    for (const layer of [
      this.ground,
      this.groundCover,
      this.farmland,
      this.ornaments,
      this.roads,
      this.beyond,
      this.shadows,
      this.fireShadows,
      this.splashes,
      this.lights,
      this.mist,
      // Combat marks lie under the selection and hover rings, so a ring stays readable on a skill's disc.
      this.combatGround,
      this.selection,
      this.objects,
      this.effects,
      this.sunlight,
      this.clouds,
      this.darkness,
      this.warmth,
      this.combat,
      this.mapName,
      this.storm,
    ])
      this.world.add(layer);
    this.world.add(this.precipitation).add(this.overlay);
    // Each warm pool is screened over the night on its own: ThorVG composes a screened scene in a canvas of its own
    // every frame, even with no pool in view.
    for (const spec of SUN_PASSES) {
      const pass = new ShapeNode()
        .appendRect(0, 0, 1, 1)
        .fill(spec.color[0], spec.color[1], spec.color[2], spec.color[3]);
      // ThorVG applies SoftLight differently to a translucent shape than to a scene.
      const layer = spec.method === 'softLight'
        ? new SceneNode().add(pass).blend(spec.method)
        : new SceneNode().add(pass.blend(spec.method));
      this.sunlight.add(layer);
      this.sunPasses.push(pass);
      this.sunLayers.push(layer);
    }
    this.sunlight.add(this.warmLayer.add(this.warmPicture).opacity(0));
  }
  scene(): Scene {
    return this.adapter.sync(this.root) as Scene;
  }
  setEditorView(value: boolean): void {
    this.editorView = value;
  }
  setSceneView(value: boolean): void {
    this.sceneView = value;
    this.editorView = value;
  }
  measureText = (text: string, size: number, font: string): TextBounds | undefined => {
    let paint: InstanceType<ThorVGNamespace['Text']> | undefined;
    try {
      paint = new this.tvg.Text().font(font).fontSize(size).text(text);
      const b = paint.bounds();
      return { x: b.x, y: b.y, w: b.width, h: b.height };
    } catch {
      return undefined;
    } finally {
      paint?.dispose();
    }
  };
  dispose(): void {
    this.buildingPictures.dispose();
    this.adapter.dispose();
  }
}
