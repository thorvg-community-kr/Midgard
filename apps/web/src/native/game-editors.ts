import { ensureOdin } from '../../../../packages/engine/src/odin-player';
import type { BuildingFiles } from './building-files';
import type { BuildingDocumentFiles } from '../../../../packages/native-editors/src';
import type { GameRenderApp } from './game-render';
import { Plan } from './game-app-state';
import { Town } from '../../../../packages/engine/src/town';
import { Traffic } from '../../../../packages/engine/src/traffic';
import { WorldMap } from '../../../../packages/engine/src/world-map';
import { Camera, project, point } from '../../../../packages/engine/src/geometry';
import { Tool } from '../../../../packages/engine/src/game-tools';
import { Key } from '../../../../packages/native-ui/src';
import {
  MapEditor,
  MapDocument,
  type MapPreviewRenderer,
  type DocumentFiles,
} from '../../../../packages/native-editors/src';
export interface GameFiles extends DocumentFiles, BuildingDocumentFiles {
  readSync(path: string, maxBytes?: number): string;
}
export interface EditorServices {
  files: GameFiles;
  buildings: BuildingFiles;
  mapPreview(): MapPreviewRenderer;
}
export interface GameEditorsApp extends GameRenderApp {
  editorServices: EditorServices;
  openBuildingEditor(path?: string): boolean;
}
export function openMapEditor(this: GameEditorsApp): void {
  if (this.atlas || this.buildings) return;
  this.cancelPointer();
  this.renderer.scene().opacity(0);
  this.atlas = new MapEditor(this.town.map(), this.editorServices.mapPreview(), this.editorServices.files);
}
export function closeMapEditor(this: GameEditorsApp, play: boolean): void {
  if (!this.atlas || (play && this.atlas.document().validation())) return;
  this.atlas.document().endStroke();
  this.mapDecision = play;
}
export function mapKey(this: GameEditorsApp, key: Key, shift = false): void {
  if (!this.atlas) return;
  if (key === Key.Escape) this.closeMapEditor(false);
  else this.context.key(key, shift);
}
export function startMap(this: GameEditorsApp, map: WorldMap): void {
  this.campResources.reset();
  this.questsInitialized = this.questsAnimating = false;
  this.questPulseAt = this.questNewAt = -1;
  this.questDone = '';
  const seed = map.seed();
  this.town = new Town(map);
  this.pendingSimulationTicks = 0;
  this.traffic = new Traffic(seed);
  this.renderer.invalidateMap();
  ensureOdin(this.town);
  this.scenePick = -1;
  const at = project(this.town.map().camp().x, this.town.map().camp().y);
  this.camera = new Camera(at.x, at.y, Math.fround(1.4));
  this.dismissBuildDrawer();
  this.tool = Tool.Select;
  this.speed = 1;
  this.paused = false;
  this.selected = -1;
  this.hoveredWorldTarget = null;
  this.workQueue = [];
  this.workSerial = 0n;
  this.lastDispatch = -1;
  this.globalCard = -1;
  this.mouse = point(-1, -1);
  this.cursor = point(-1, -1);
  this.roadStroke = [];
  this.roadPress = null;
  this.roadMoved = false;
  this.outline = [];
  this.cancelPointer();
  this.notice = this.status = '';
  this.finished = [];
  this.heardFinished = false;
  this.heardBlow = this.heardTree = 0n;
  this.current = new Plan();
}
export function loadMapFile(this: GameEditorsApp, path: string, error?: { value: string }): boolean {
  try {
    const map = MapDocument.decode(this.editorServices.files.readSync(path)),
      doc = new MapDocument(map),
      problem = doc.validation();
    if (problem) throw new Error(problem);
    this.startMap(doc.gameMap());
    return true;
  } catch (cause) {
    if (error) error.value = cause instanceof Error ? cause.message : String(cause);
    return false;
  }
}
