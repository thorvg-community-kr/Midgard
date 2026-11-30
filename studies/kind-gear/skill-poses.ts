// Each merged skill's authored clip on the real figure (`ModularSproutFigure`, `sprout-modular-motion.ts`), at the large
// cut: one row a skill, seven drawings across its clip, the contact drawing in the middle. Captured by
// `skill-poses.browser.mjs`. `?flat=1` draws the clips the skills played before they were authored.
import ThorVG from '@thorvg/webcanvas';
import { itemSpec } from '../../packages/engine/src/equipment';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { Person, Race, Role } from '../../packages/engine/src/person';
import { atMake, bear } from '../../packages/engine/src/sprout-gear';
import { unitType, type UnitType } from '../../packages/engine/src/unit-types';
import { SceneNode } from '../../packages/native-renderer/src/paint';
import { sproutItem, sproutMake } from '../../packages/native-renderer/src/sprout-appearance';
import { ModularSproutFigure } from '../../packages/native-renderer/src/sprout-modular-figure';
import { skillCues } from '../../packages/native-renderer/src/sprout-modular-motion';
import { cuePhase, newPose, sampleClip } from '../../packages/native-renderer/src/sprout-skeleton';
import { sproutLook } from '../../packages/native-renderer/src/world-sprouts';
import { WebCanvasAdapter } from '../../packages/native-renderer/src/webcanvas-adapter';

setExperiments({ ...experimentDefaults(), merge: true, kindUpgrades: true });
const flat = new URLSearchParams(location.search).get('flat') === '1';
const rows: [string, UnitType, string, string, string, number][] = [
  ['Piercing charge', 'warrior', 'spear', 'lance', 'thrust', 2],
  ['Passing thrust', 'warrior', 'sword', 'thrust', 'thrust', 2],
  ['Guard riposte', 'warrior', 'sword', 'parry', 'thrust', 3],
  ['Leaping chop', 'warrior', 'axe', 'leap', 'axe', 3],
  ['Leaping slam', 'breaker', 'club', 'slam', 'maul', 2],
  ['Rising blow', 'breaker', 'club', 'uppercut', 'maul', 3],
  ['Pinning shot', 'archer', 'bow', 'bow-kneel', 'bow', 2],
  ['Arrow storm', 'archer', 'bow', 'bow-sky', 'bow', 3],
  ['Fire runner', 'mage', 'staff', 'stamp', 'maul', 2],
  ["Thor's hammer", 'mage', 'staff', 'call-down', 'axe', 3],
];
const lines: Record<string, string> = { spear: 'wooden-spear', sword: 'wooden-sword', axe: 'wooden-axe', club: 'wooden-club', bow: 'short-bow', staff: 'wooden-staff' };
let next = 1;
function person(type: UnitType, tier: number, line: string): Person {
  const p = new Person(next++, 'Tree child', Role.Resident, unitType(type).calling, Race.TreeBorn, 0, { x: 0, y: 0 });
  p.level = tier;
  bear(p, atMake(lines[line], tier - 1), 'weapon');
  return p;
}
const columns = 7, stepX = 150, stepY = 120, zoom = 6;
const canvas = document.querySelector('canvas')!;
canvas.width = columns * stepX;
canvas.height = rows.length * stepY;
const tvg = await ThorVG.init({ renderer: 'gl', locateFile: () => '/vendor/thorvg.wasm' });
const surface = new tvg.Canvas(canvas, { width: canvas.width, height: canvas.height, enableDevicePixelRatio: false });
const root = new SceneNode(), adapter = new WebCanvasAdapter(tvg);
rows.forEach(([, type, line, clip, plain, tier], row) => {
  const shown = flat ? plain : clip, cue = flat ? cuePhase(plain) : skillCues[clip] ?? cuePhase(clip);
  const phases = [0, cue * .3, cue * .6, cue * .85, cue, cue + (1 - cue) * .4, .97];
  const p = person(type, tier, line);
  phases.forEach((phase, column) => {
    const spec = itemSpec(atMake(lines[line], tier - 1))!, make = sproutMake(spec.tier);
    const figure = new ModularSproutFigure(sproutLook(p, 5), 'fine', tier > 1);
    figure.hold(sproutItem(spec.visual, make), make);
    figure.pose(sampleClip(newPose(), shown, phase, false));
    const scene = new SceneNode();
    scene.add(figure.root);
    scene.transform([zoom, 0, (column + .45) * stepX, 0, zoom, (row + 1) * stepY - 14, 0, 0, 1]);
    root.add(scene);
  });
});
surface.add(adapter.sync(root));
surface.update().render();
Object.assign(window, { posesDrawn: true });
