// Compact world silhouettes with articulated work and combat equipment.
import { sagaPalette as saga } from '../../content/src/saga-palette';
import { point, add, sub, mul, lerp, project, type Point } from '../../engine/src/geometry';
import { clamp, f32 } from '../../engine/src/numeric';
import { Person, Calling } from '../../engine/src/person';
import { injuryOf, Injury, Mood } from '../../engine/src/person-look';
import { BodyType } from '../../engine/src/person-appearance';
import { likenessOf } from '../../engine/src/character-cast';
import { shorePart, swingCutouts, type CutoutHinge } from './shore-cutouts';
import { HairCut, type Likeness } from '../../engine/src/likeness';
import { Agent, AgentKind } from '../../engine/src/traffic';
import { DungeonKind, type Dungeon } from '../../engine/src/world-types';
import { SceneNode, ShapeNode, TextNode, PaintNode, type Matrix, type Rgb } from './paint';
import { poly, oval, stroke, opaque, scale, glow } from './sprite-primitives';
import { monsterBody } from './monster-figures';
import { MonsterRank } from '../../engine/src/combat-events';
export interface TextBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}
export * from './person-figure';
export type TextMeasure = (text: string, size: number, font: string) => TextBounds | undefined;
export interface LanternLight {
  glow: PaintNode;
  halo: PaintNode;
  flame: Point;
}
const color = (c: { r: number; g: number; b: number }): Rgb => [c.r, c.g, c.b];
const setTransform = (paint: PaintNode | null, matrix: Matrix) => paint?.transform(matrix);
const skins: Rgb[] = [
  [186, 150, 120],
  [150, 112, 86],
  [112, 82, 62],
];
let wood: Rgb = [110, 82, 56],
  ink: Rgb = [30, 26, 30],
  arcane: Rgb = [130, 240, 220],
  warm: Rgb = [244, 186, 96];
function shadow(sprite: SceneNode, rx: number): void {
  sprite.add(oval([0, 0], rx, f32(rx * f32(0.42)), [0, 0, 0, 110]));
}
function figure(sprite: SceneNode, robe: Rgb, skin: Rgb, height = 11, width = f32(4.2)): void {
  shadow(sprite, f32(width + f32(1.3)));
  sprite.add(
    poly(
      [
        [-width, 0],
        [width, 0],
        [f32(width * f32(0.55)), -height],
        [f32(-width * f32(0.55)), -height],
      ],
      opaque(robe),
    ),
  );
  sprite.add(
    poly(
      [
        [0, 0],
        [width, 0],
        [f32(width * f32(0.55)), -height],
        [0, -height],
      ],
      opaque(scale(robe, f32(0.66))),
    ),
  );
  sprite.add(oval([0, f32(-height - 3)], f32(3.2), f32(3.2), opaque(skin)));
}
export interface MonsterParts {
  body: SceneNode;
  shadow: PaintNode;
  last: Point;
  facing: number;
}
const monsterRigs = new WeakMap<SceneNode, MonsterParts>();
export const monsterParts = (sprite: SceneNode): MonsterParts | undefined => monsterRigs.get(sprite);
function monster(root: SceneNode, lair: DungeonKind, id: number, rank: MonsterRank, whole: boolean): void {
  const body = new SceneNode(),
    // The figure is a rig posed by shared clips (monster-figures.ts); `body` stays free for recoil and the like.
    shadow = monsterBody(body, lair, id, rank, whole);
  root.add(shadow).add(body);
  monsterRigs.set(root, { body, shadow, last: point(-1, -1), facing: 1 });
}
function dungeonCenter(site: Dungeon): Point {
  return project(f32(site.origin.x + 1), f32(site.origin.y + 1));
}
function label(objects: SceneNode, at: Point, text: string, measure: TextMeasure): void {
  const box = measure(text, 8, 'DejaVuSans-Bold');
  if (!box) return;
  const name = new TextNode();
  name.font = 'DejaVuSans-Bold';
  name.size = 8;
  name.text = text;
  name.color = [214, 186, 120, 255];
  objects.add(
    poly(
      [
        [f32(f32(at.x - f32(box.w / 2)) - 6), f32(at.y - 9)],
        [f32(f32(at.x + f32(box.w / 2)) + 6), f32(at.y - 9)],
        [f32(f32(at.x + f32(box.w / 2)) + 6), f32(at.y + 5)],
        [f32(f32(at.x - f32(box.w / 2)) - 6), f32(at.y + 5)],
      ],
      [14, 12, 18, 190],
    ),
  );
  name.translate(f32(f32(at.x - f32(box.w / 2)) - box.x), f32(at.y - 6));
  objects.add(name);
}
export function agentSprite(agent: Agent, lair: DungeonKind, rank = MonsterRank.Grunt, whole = false): SceneNode {
  let sprite = new SceneNode();
  let skin = skins[Math.trunc(agent.look / 7) % skins.length];
  switch (agent.kind) {
    case AgentKind.Merchant:
      sprite.add(
        poly(
          [
            [-8, -4],
            [-2, -4],
            [-2, -15],
            [-8, -15],
          ],
          [104, 76, 50],
        ),
      ); // Pack.
      figure(sprite, [48, 92, 84], skin, 12);
      sprite.add(stroke([4, -7], [7, -7], 1, opaque(ink)));
      sprite.add(oval([f32(7.5), -5], f32(4.5), f32(4.5), opaque(warm, 60)));
      sprite.add(oval([f32(7.5), -5], f32(1.8), f32(1.8), opaque(warm)));
      break;
    case AgentKind.Monster:
      monster(sprite, lair, agent.id, rank, whole);
      break;
  }
  return sprite;
}
const dungeonBodies = new WeakMap<SceneNode, readonly PaintNode[]>();
export const dungeonBody = (paint: SceneNode): readonly PaintNode[] => dungeonBodies.get(paint) ?? [];
export function dungeonSprite(
  objects: SceneNode,
  lights: SceneNode,
  site: Dungeon,
  measure: TextMeasure,
): PaintNode | null {
  let c = dungeonCenter(site);
  let rock: Rgb = [74, 72, 80],
    rockShade: Rgb = [48, 46, 54],
    dark: Rgb = [8, 8, 12];
  let pulse: PaintNode | null = null;
  // The way home borrows the rift portal's look.
  switch (site.kind === DungeonKind.Return ? DungeonKind.Portal : site.kind) {
    case DungeonKind.GiantHall: {
      objects.add(
        poly(
          [
            [f32(c.x - 48), f32(c.y + 12)],
            [f32(c.x - 42), f32(c.y - 29)],
            [f32(c.x - 21), f32(c.y - 40)],
            [f32(c.x + 28), f32(c.y - 37)],
            [f32(c.x + 47), f32(c.y - 15)],
            [f32(c.x + 48), f32(c.y + 12)],
          ],
          opaque([58, 61, 70]),
        ),
      );
      objects.add(
        poly(
          [
            [f32(c.x - 48), f32(c.y + 12)],
            [f32(c.x - 42), f32(c.y - 29)],
            [f32(c.x - 21), f32(c.y - 40)],
            [f32(c.x - 4), f32(c.y - 30)],
            [f32(c.x - 12), f32(c.y + 12)],
          ],
          opaque([78, 82, 92]),
        ),
      );
      objects.add(
        poly(
          [
            [f32(c.x - 17), f32(c.y + 13)],
            [f32(c.x - 17), f32(c.y - 13)],
            [f32(c.x - 10), f32(c.y - 22)],
            [f32(c.x + 13), f32(c.y - 22)],
            [f32(c.x + 19), f32(c.y - 13)],
            [f32(c.x + 19), f32(c.y + 13)],
          ],
          opaque([18, 20, 26]),
        ),
      );
      objects.add(
        stroke([f32(c.x - 19), f32(c.y - 25)], [f32(c.x + 20), f32(c.y - 25)], 3, opaque([98, 102, 112])),
      );
      for (const side of [-1, 1]) {
        objects.add(
          stroke(
            [f32(c.x + f32(side * 28)), f32(c.y - 16)],
            [f32(c.x + f32(side * 28)), f32(c.y - 6)],
            f32(1.5),
            opaque([136, 156, 182]),
          ),
        );
        objects.add(
          stroke(
            [f32(c.x + f32(side * 28)), f32(c.y - 11)],
            [f32(c.x + f32(side * 32)), f32(c.y - 14)],
            f32(1.2),
            opaque([136, 156, 182]),
          ),
        );
      }
      break;
    }
    case DungeonKind.Cave:
      lights.add(glow([f32(c.x - 8), f32(c.y + 8)], 60, 30, [90, 220, 200], 70));
      objects.add(
        poly(
          [
            [f32(c.x - 56), f32(c.y + 6)],
            [f32(c.x - 34), f32(c.y - 30)],
            [f32(c.x - 6), f32(c.y - 46)],
            [f32(c.x + 4), f32(c.y - 20)],
            [f32(c.x - 4), f32(c.y + 24)],
            [f32(c.x - 30), f32(c.y + 22)],
          ],
          opaque(rock),
        ),
      );
      objects.add(
        poly(
          [
            [f32(c.x - 6), f32(c.y - 46)],
            [f32(c.x + 26), f32(c.y - 34)],
            [f32(c.x + 56), f32(c.y + 4)],
            [f32(c.x + 22), f32(c.y + 22)],
            [f32(c.x - 4), f32(c.y + 24)],
            [f32(c.x + 4), f32(c.y - 20)],
          ],
          opaque(rockShade),
        ),
      );
      objects.add(
        poly(
          [
            [f32(c.x - 24), f32(c.y + 14)],
            [f32(c.x - 22), f32(c.y - 8)],
            [f32(c.x - 12), f32(c.y - 18)],
            [c.x, f32(c.y - 12)],
            [f32(c.x + 2), f32(c.y + 16)],
          ],
          opaque(dark),
        ),
      );
      for (let i = 0; i < 4; ++i)
        objects.add(
          stroke(
            [f32(f32(c.x - 30) + f32(i * 2)), f32(f32(c.y - 2) - f32(i * 6))],
            [f32(f32(c.x - 27) + f32(i * 2)), f32(f32(c.y - 6) - f32(i * 6))],
            f32(1.4),
            opaque([120, 240, 220]),
          ),
        );
      pulse = glow([f32(c.x - 11), f32(c.y + 2)], 12, 12, [120, 240, 220], 120);
      objects.add(pulse);
      break;
    case DungeonKind.Crypt: {
      lights.add(glow(c, 70, 35, [170, 110, 240], 60));
      let n = project(f32(site.origin.x + f32(0.2)), f32(site.origin.y + f32(0.2))),
        e = project(f32(site.origin.x + f32(1.8)), f32(site.origin.y + f32(0.2)));
      let s = project(f32(site.origin.x + f32(1.8)), f32(site.origin.y + f32(1.8))),
        w = project(f32(site.origin.x + f32(0.2)), f32(site.origin.y + f32(1.8)));
      objects.add(poly([w, s, [s.x, f32(s.y + 7)], [w.x, f32(w.y + 7)]], opaque(rockShade)));
      objects.add(poly([s, e, [e.x, f32(e.y + 7)], [s.x, f32(s.y + 7)]], opaque(scale(rockShade, f32(0.7)))));
      objects.add(poly([n, e, s, w], opaque(rock)));
      objects.add(
        poly(
          [
            [f32(c.x - 14), f32(c.y + 2)],
            [f32(c.x + 2), f32(c.y - 6)],
            [f32(c.x + 16), f32(c.y + 1)],
            [c.x, f32(c.y + 9)],
          ],
          opaque(dark),
        ),
      );
      pulse = glow(c, 16, 8, [190, 130, 255], 140);
      objects.add(pulse);
      for (const [x, y, h] of [
        [f32(0.35), f32(0.35), 34],
        [f32(1.65), f32(0.35), 22],
        [f32(0.35), f32(1.65), 26],
        [f32(1.65), f32(1.65), 40],
      ]) {
        let b = project(f32(site.origin.x + x), f32(site.origin.y + y));
        objects.add(
          poly(
            [
              [f32(b.x - 5), b.y],
              [b.x, f32(b.y + f32(2.5))],
              [b.x, f32(f32(b.y - h) + 3)],
              [f32(b.x - 5), f32(b.y - h)],
            ],
            opaque([96, 94, 104]),
          ),
        );
        objects.add(
          poly(
            [
              [b.x, f32(b.y + f32(2.5))],
              [f32(b.x + 5), b.y],
              [f32(b.x + 5), f32(f32(b.y - h) + 6)],
              [b.x, f32(f32(b.y - h) + 3)],
            ],
            opaque([62, 60, 70]),
          ),
        );
      }
      break;
    }
    case DungeonKind.Portal:
      lights.add(glow(c, 80, 40, [190, 110, 255], 80));
      for (let i = 0; i < 6; ++i) {
        let a = f32(f32(i * f32(1.047)) + f32(0.3));
        let b = point(f32(c.x + f32(f32(Math.cos(a)) * 46)), f32(c.y + f32(f32(Math.sin(a)) * 23)));
        objects.add(
          poly(
            [
              [f32(b.x - 4), b.y],
              [f32(b.x + 4), b.y],
              [f32(b.x + 3), f32(b.y - 14)],
              [f32(b.x - 2), f32(b.y - 16)],
            ],
            opaque(i % 2 ? rock : rockShade),
          ),
        );
      }
      objects.add(
        poly(
          [
            [f32(c.x - 20), f32(c.y + 4)],
            [f32(c.x - 13), f32(c.y + 4)],
            [f32(c.x - 13), f32(c.y - 40)],
            [f32(c.x - 20), f32(c.y - 40)],
          ],
          opaque(rock),
        ),
      );
      objects.add(
        poly(
          [
            [f32(c.x + 13), f32(c.y + 4)],
            [f32(c.x + 20), f32(c.y + 4)],
            [f32(c.x + 20), f32(c.y - 40)],
            [f32(c.x + 13), f32(c.y - 40)],
          ],
          opaque(rockShade),
        ),
      );
      objects.add(
        poly(
          [
            [f32(c.x - 24), f32(c.y - 40)],
            [f32(c.x + 24), f32(c.y - 40)],
            [f32(c.x + 22), f32(c.y - 48)],
            [f32(c.x - 22), f32(c.y - 48)],
          ],
          opaque(rock),
        ),
      );
      {
        let swirl = new SceneNode();
        swirl.add(oval([0, 0], 13, 20, [120, 60, 200]));
        swirl.add(oval([1, 1], 9, 15, [170, 110, 250]));
        swirl.add(oval([2, 2], 4, 8, [236, 200, 255]));
        swirl.translate(c.x, f32(c.y - 18));
        pulse = swirl;
        objects.add(swirl);
      }
      break;
    case DungeonKind.Ruin: {
      lights.add(glow(c, 64, 32, [150, 230, 120], 50));
      let b = project(f32(site.origin.x + 1), f32(site.origin.y + f32(1.2)));
      objects.add(
        poly(
          [
            [f32(b.x - 22), f32(b.y - 6)],
            [b.x, f32(b.y + 5)],
            [b.x, f32(b.y - 46)],
            [f32(b.x - 6), f32(b.y - 52)],
            [f32(b.x - 12), f32(b.y - 44)],
            [f32(b.x - 22), f32(b.y - 58)],
          ],
          opaque(rock),
        ),
      );
      objects.add(
        poly(
          [
            [b.x, f32(b.y + 5)],
            [f32(b.x + 22), f32(b.y - 6)],
            [f32(b.x + 22), f32(b.y - 36)],
            [f32(b.x + 14), f32(b.y - 30)],
            [f32(b.x + 8), f32(b.y - 40)],
            [b.x, f32(b.y - 46)],
          ],
          opaque(rockShade),
        ),
      );
      objects.add(
        poly(
          [
            [f32(b.x - 14), f32(b.y - 22)],
            [f32(b.x - 8), f32(b.y - 19)],
            [f32(b.x - 8), f32(b.y - 30)],
            [f32(b.x - 14), f32(b.y - 33)],
          ],
          opaque(dark),
        ),
      );
      for (let i = 0; i < 5; ++i) {
        let r = point(
          f32(f32(f32(c.x + 18) + f32(i * 7)) - f32((i % 2) * 10)),
          f32(f32(c.y + 8) + f32((i % 3) * 4)),
        );
        objects.add(
          poly(
            [
              [f32(r.x - 4), r.y],
              [r.x, f32(r.y - 4)],
              [f32(r.x + 4), r.y],
              [r.x, f32(r.y + 2)],
            ],
            opaque(i % 2 ? rock : rockShade),
          ),
        );
      }
      pulse = glow([f32(b.x - 11), f32(b.y - 26)], 10, 10, [170, 250, 130], 120);
      objects.add(pulse);
      break;
    }
  }
  dungeonBodies.set(
    objects,
    objects.children.filter((paint) => paint !== pulse),
  );
  label(objects, point(c.x, f32(c.y - 66)), site.name, measure);
  return pulse;
}
export function lantern(
  objects: SceneNode,
  lights: SceneNode,
  base: Point,
  arcaneLight: boolean,
): LanternLight {
  let light = arcaneLight ? arcane : warm;
  let flame = point(f32(base.x + 4), f32(base.y - 14));
  const lamp: LanternLight = {
    glow: glow(base, 20, 10, light, 45),
    halo: oval(flame, 4, 4, opaque(light, 70)),
    flame,
  };
  lights.add(lamp.glow);
  objects.add(stroke(base, [base.x, f32(base.y - 17)], f32(1.6), [36, 30, 28]));
  objects.add(
    stroke([base.x, f32(base.y - 17)], [f32(base.x + 4), f32(base.y - 17)], f32(1.2), [36, 30, 28]),
  );
  objects.add(lamp.halo);
  objects.add(oval(flame, f32(1.8), f32(1.8), opaque(light)));
  return lamp;
}
