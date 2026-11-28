import { initializeWebCanvas } from '../../apps/web/src/native/startup-canvas';
import { loadNativeFonts } from '../../packages/native-ui/src';
import { Camera, project } from '../../packages/engine/src/geometry';
import { Preview } from '../../packages/engine/src/game-tools';
import { Weather } from '../../packages/engine/src/climate';
import { Town } from '../../packages/engine/src/town';
import { Traffic } from '../../packages/engine/src/traffic';
import { Structure } from '../../packages/engine/src/building-catalog';
import { Terrain } from '../../packages/engine/src/world-types';
import { designedWorldSeed } from '../../packages/engine/src/ymir-born';
import { skullSite } from '../../packages/native-renderer/src/first-land-scenery';
import { WorldRenderer } from '../../packages/native-renderer/src/world-renderer';

export type Frame = 'world' | 'skull' | 'ice' | 'rib' | 'fire' | 'shore' | 'hearth';
/** Unobstructed reference photographs of the designed world. Everything on the canvas is drawn by the game. */
export async function exposure(width: number, height: number, settled = false) {
  const tvg = await initializeWebCanvas('gl');
  await loadNativeFonts(tvg);
  const view = document.createElement('canvas');
  view.style.display = 'block';
  document.body.append(view);
  const canvas = new tvg.Canvas(view, { width, height, enableDevicePixelRatio: false });
  const town = new Town(designedWorldSeed), map = town.map(), traffic = new Traffic(designedWorldSeed);
  town.scout(map.width() / 2, map.height() / 2, Math.max(map.width(), map.height()));
  if (settled) {
    town.place(Structure.Camp, map.camp(), 0);
    town.completeConstruction();
  }
  town.editHour(settled ? 14.5 : 11.5);
  town.weather().force(Weather.Clear, 0);
  const renderer = new WorldRenderer(tvg);
  renderer.mistLifted = true;
  canvas.add(renderer.scene());
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (let y = 0; y < map.height(); y++) for (let x = 0; x < map.width(); x++) {
    if (map.at(x, y).terrain === Terrain.Sea) continue;
    const p = project(x + .5, y + .5);
    left = Math.min(left, p.x - 32);
    right = Math.max(right, p.x + 32);
    top = Math.min(top, p.y - 100);
    bottom = Math.max(bottom, p.y + 24);
  }
  const whole = new Camera((left + right) / 2, (top + bottom) / 2,
    Math.min(.92 * width / (right - left), .90 * height / (bottom - top)));
  const focus = (x: number, y: number, span: number, lift = 25) => {
    const at = project(x, y);
    return new Camera(at.x, at.y - lift, width / span);
  };
  const camp = map.camp(), fire = map.fireMountain(), skull = skullSite(map)!;
  const cameras: Record<Frame, Camera> = {
    world: whole,
    skull: focus(skull.x, skull.y, 1040, 163),
    ice: focus(70, 24, 920, 20),
    rib: focus(72.7, 88.4, 800, 60),
    fire: focus(fire.x, fire.y, 2120, 200),
    shore: focus(camp.x - .75, camp.y + 1, 1100, 18),
    hearth: focus(camp.x, camp.y, 196, 20),
  };
  return (name: Frame, seconds: number, warm = false) => {
    const camera = cameras[name], preview = new Preview();
    preview.zoom = camera.zoom;
    // Ground chunks and scenery finish within a few frames after a large camera cut.
    for (let i = 0; i < (warm ? 18 : 1); i++) {
      renderer.update(town, traffic, camera, width, height, seconds, preview, []);
      canvas.update().render();
    }
  };
}
