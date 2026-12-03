import { lit, shade, type MaterialName } from '../../content/src/midgard-palette';
import { AnimalKind } from '../../engine/src/person';
import { SceneNode, ShapeNode } from './paint';
import { PoseBank } from './rig-pose-bank';
import { discs, RigSkin } from './rig-skin';
import { animalWalk, mammalFigure, mammalOf } from './wildlife-anatomy';

const ink = (material: MaterialName, dark = false) => new ShapeNode().fill(...(dark ? shade(material) : lit(material)));
const pig = mammalOf(AnimalKind.Pig);
const gallop = { ...pig, walk: [0.41, 1.52, 0.68, 0.16] as const };
const clip = animalWalk(gallop);
const figure = mammalFigure(gallop);
const bank = new PoseBank(figure);

/** Gullinbursti follows the pig's planted legs, with a low head, heavy shoulders and a short gold mane. */
export function goldenBoar(): { node: SceneNode; run: (age: number) => void } {
  const skin = new RigSkin(figure.skeleton);
  const node = new SceneNode().add(discs([37, 35, 35, 92], [0.25, 0.2, 9.6, 2.25])).add(skin.node);
  const leg = (name: 'fl' | 'fr' | 'hl' | 'hr') => {
    const joint = 'leg.' + name, index = figure.skeleton.bone(joint), x = figure.skeleton.restX[index], y = figure.skeleton.restY[index];
    const far = name[1] === 'l', sole = far ? -0.46 : 0;
    skin.piece(joint, ink('bronze', far).moveTo(x - 1.2, y - 0.85)
      .cubicTo(x + 1.26, y - 1.5, x + 1.26, y + 0.1, x + 0.78, y + 1.5)
      .cubicTo(x + 0.51, y + 2.8, x + 1.05, sole - 0.98, x + 1.43, sole - 0.24)
      .cubicTo(x + 0.55, sole + 0.13, x - 0.66, sole + 0.02, x - 0.76, sole - 0.23)
      .cubicTo(x - 0.82, y + 2.98, x - 1.62, y + 1.11, x - 1.2, y - 0.85).close());
  };
  leg('hl');
  leg('fl');
  leg('hr');
  leg('fr');
  skin.piece('hips', ink('ochre', true).moveTo(-8.39, -7.85)
    .cubicTo(-9.83, -8.09, -10.37, -9.4, -9.52, -9.94)
    .cubicTo(-9.17, -9.18, -8.72, -8.91, -7.55, -8.79).close());
  skin.piece('chest', ink('ochre', true).moveTo(-9.41, -7.32)
    .cubicTo(-9.3, -10.95, -4.97, -12.14, -2.13, -11.94)
    .cubicTo(1.28, -12.14, 4.92, -11.37, 6.03, -8.74)
    .cubicTo(6.94, -5.7, 3.81, -3.14, 0.3, -2.95)
    .cubicTo(-4.39, -2.77, -8.4, -3.87, -9.41, -7.32).close(),
  ink('ochre').moveTo(-9.06, -7.94)
    .cubicTo(-8.75, -10.32, -5.08, -11.99, -1.91, -11.73)
    .cubicTo(1.94, -11.74, 4.46, -10.75, 5.74, -8.75)
    .cubicTo(3.77, -5.15, -5.62, -4.53, -9.06, -7.94).close(),
  ink('gilt').moveTo(-7.29, -10.58)
    .cubicTo(-5.16, -12.13, -3.35, -13.21, -1.52, -12.57)
    .cubicTo(-0.02, -13.44, 1.85, -12.81, 2.69, -11.9)
    .cubicTo(3.84, -12.04, 4.67, -11.25, 5.03, -10.15)
    .cubicTo(1.84, -10.53, -0.95, -11.15, -7.29, -10.58).close());
  skin.piece('head', ink('bronze', true).moveTo(4.06, -8.43)
    .cubicTo(3.68, -9.66, 4.22, -10.28, 4.99, -10.82)
    .cubicTo(5.73, -10.8, 6.26, -10.28, 6.58, -9.6)
    .cubicTo(7.86, -10.08, 8.96, -7.23, 11.18, -7)
    .cubicTo(12.61, -7.26, 12.81, -5.19, 11.32, -4.79)
    .cubicTo(8.58, -4.39, 6.32, -4.1, 4.41, -5.76)
    .cubicTo(3.88, -6.48, 3.9, -7.28, 4.06, -8.43).close(),
  ink('bone').moveTo(9.15, -5.22)
    .cubicTo(10.18, -5.15, 11.25, -5.59, 11.56, -6.38)
    .cubicTo(11.87, -5.2, 11.08, -4.26, 9.47, -4.34).close(),
  discs(lit('ink'), [7.75, -7.83, 0.47, 0.62]));
  let shown = -1;
  const run = (age: number) => {
    const frame = Math.floor(age * 24);
    if (frame === shown) return;
    shown = frame;
    skin.pose(bank.pose(clip, frame * clip.frames / (24 * gallop.walk[0])));
  };
  run(0);
  return { node, run };
}
