import type { Point } from '../../engine/src/geometry';
import { f32 } from '../../engine/src/numeric';
import { Flicker, flare } from './light-flicker';
import { SceneNode, ShapeNode, type Rgb } from './paint';

export interface HearthFire {
  at: Point;
  scale: number;
  phase: number;
  smoke: ShapeNode[];
  outer?: ShapeNode;
  core?: ShapeNode;
}

/** Three thin, uneven wisps rise through the same depth layer as the hearth. */
export function makeHearth(parent: SceneNode, at: Point, camp: boolean, phase: number): HearthFire {
  const smoke = Array.from({ length: camp ? 3 : 2 }, (_, i) => {
    const shape = new ShapeNode().moveTo(-3, 0)
      .cubicTo(-8, -3, -6, -8, -2, -11).cubicTo(2, -14, 2, -17, 0, -20)
      .cubicTo(7, -17, 8, -11, 3, -7).cubicTo(-1, -4, 1, -2, 3, 0)
      .cubicTo(1, 1, -1, 1, -3, 0).close();
    const ink: Rgb = i % 2 ? [132, 110, 112] : [77, 65, 77];
    shape.fill(...ink);
    parent.add(shape);
    return shape;
  });
  const fire: HearthFire = { at, phase, scale: camp ? 1 : .48, smoke };
  if (camp) {
    fire.outer = new ShapeNode();
    fire.core = new ShapeNode();
    parent.add(fire.outer).add(fire.core);
  }
  poseHearth(fire, 0, 0);
  return fire;
}

export function poseHearth(fire: HearthFire, t: number, wind: number): void {
  const { at, scale, smoke, phase } = fire;
  for (let i = 0; i < smoke.length; i++) {
    const u = (t / 3.8 + phase + i / smoke.length) % 1;
    const swell = scale * (.45 + 1.23 * u);
    const bend = Math.sin(u * 6 + phase * 5) * u * 5;
    const x = at.x + scale * ((9 + 13 * wind) * u * u + bend);
    const y = at.y - scale * (10 + 48 * u);
    smoke[i].transform([swell, -.17 * swell, x, 0, swell, y, 0, 0, 1])
      .opacity(Math.round(160 * Math.min(1, u * 7) * (1 - u * u)));
  }
  if (!fire.outer || !fire.core) return;
  const p = fire.at,
    pulse = flare(Flicker.Fire, p, t),
    lift = f32(f32(pulse.brightness - 1) * 20),
    lean = f32(pulse.sway.x * f32(0.8)),
    a = f32(f32(f32(Math.sin(f32(t * f32(9.1)))) * f32(1.6)) + lean),
    b = f32(f32(f32(Math.sin(f32(f32(t * f32(13.7)) + 1))) * f32(2.2)) + lean),
    c = f32(f32(Math.sin(f32(f32(t * f32(7.3)) + 2))) * f32(1.2));
  fire.outer
    .reset()
    .moveTo(f32(p.x - 5), p.y)
    .cubicTo(
      f32(p.x - 6),
      f32(p.y - 6),
      f32(f32(p.x - 2) + a),
      f32(p.y - 9),
      f32(f32(p.x - 1) + a),
      f32(f32(f32(p.y - 15) + c) - lift),
    )
    .cubicTo(
      f32(p.x + 1),
      f32(p.y - 10),
      f32(f32(p.x + 3) + b),
      f32(p.y - 12),
      f32(f32(p.x + 2) + b),
      f32(f32(f32(p.y - 18) - c) - lift),
    )
    .cubicTo(f32(p.x + 6), f32(p.y - 10), f32(p.x + 7), f32(p.y - 5), f32(p.x + 5), p.y)
    .close()
    .fill(226, 104, 40);
  fire.core.reset()
    .moveTo(f32(p.x - f32(2.6)), p.y)
    .cubicTo(
      f32(p.x - 3),
      f32(p.y - 4),
      f32(p.x + f32(a * f32(0.5))),
      f32(p.y - 6),
      f32(p.x + f32(a * f32(0.6))),
      f32(f32(f32(p.y - 10) + c) - f32(lift * f32(0.6))),
    )
    .cubicTo(f32(p.x + 2), f32(p.y - 6), f32(p.x + f32(3.4)), f32(p.y - 3), f32(p.x + f32(2.6)), p.y)
    .close()
    .fill(255, 200, 96);
}
