import { isOdin } from '../../engine/src/odin-identity';
// The street figure's clothes, one wardrobe per calling; the portrait bust shares its colours.
import { sagaPalette as saga } from '../../content/src/saga-palette';
import { Calling, type Person } from '../../engine/src/person';
import { callingOutfit, likenessOf } from '../../engine/src/character-cast';
import { HairCut, type Likeness } from '../../engine/src/likeness';
import { BodyType } from '../../engine/src/person-appearance';
import { SceneNode, type Rgb } from './paint';
import { poly, oval, stroke, scale } from './sprite-primitives';
import { mix } from './vector-paint';
import { dusk } from './form-paint';
import { shorePart, type CutoutHinge } from './shore-cutouts';

export interface Garment {
  /** Torso and skirt colour; differs from the cloth when armour covers it. */
  body: Rgb;
  sleeve: Rgb;
  /** Hem height above the ground: a robe sweeps low, a tunic shows the legs. */
  hem: number;
  hips: number;
  belt: Rgb | null;
  legs: Rgb | null;
}
const steel: Rgb = saga.frost,
  steelLit: Rgb = saga.rime,
  leather: Rgb = [112, 82, 56],
  hose: Rgb = [84, 74, 68];
const rgb = (c: { r: number; g: number; b: number }): Rgb => [c.r, c.g, c.b];
const bronze: Rgb = [186, 132, 74], gold: Rgb = saga.ochre;
/** A ring brooch pinning a cloak. */
function brooch(sprite: SceneNode, at: [number, number], size: number): void {
  sprite.add(oval(at, size, size, gold));
  sprite.add(oval(at, size * 0.45, size * 0.45, dusk(gold, 0.55)));
}
/** The wardrobe follows the calling a person holds now, never a colour saved with a look. */
export interface Wardrobe {
  odin?: boolean;
  calling: Calling;
  cloth: Rgb;
  trim: Rgb;
}
export function wardrobeOf(person: Person): Wardrobe {
  if (isOdin(person))
    return {calling:person.calling, cloth:[61,87,121], trim:[212,176,105], odin:true};
  const outfit = callingOutfit(person.calling, person.look, likenessOf(person).wool);
  return { calling: person.calling, cloth: rgb(outfit.cloth), trim: rgb(outfit.trim) };
}
const robed = (calling: Calling) => calling === Calling.Mage || calling === Calling.Cleric;

const wearsWorkSmock = (look: Likeness, calling: Calling): boolean =>
  calling === Calling.Settler && (!!look.kerchief || look.cut === HairCut.SideBraid);

/** Neck and shoulder pieces use the same pattern for the bust and the full figure. */
export function collarOf(
  dress: Wardrobe, x: number, y: number, w: number, h: number, hinges?: CutoutHinge[],
): SceneNode | null {
  const { calling, cloth, trim } = dress;
  switch (calling) {
    case Calling.Settler:
      return shorePart('collar', { linen: [215, 193, 168], fleece: [238, 221, 194], fold: [178, 151, 132] }, x, y, w, h);
    case Calling.Warrior:
      return shorePart('mantle', { wool: saga.frost, fell: saga.rime, under: saga.steelShade }, x, y, w, h);
    case Calling.Traveller: {
      const scarf = shorePart('travelScarf', { cloth: trim, fold: dusk(trim, 0.33), hem: [219, 190, 151] },
        x - 0.27 * w, y, w * 1.18, h * 1.27);
      hinges?.push({ paint: scarf, x: x + w * 0.50, y: y + h * 0.12, weight: 0.49 });
      return scarf;
    }
    case Calling.Ranger:
      return shorePart('rangerCowl', { wool: cloth, fold: dusk(cloth, 0.32), pin: bronze },
        x - w * 0.10, y, w * 1.20, h * 1.35);
    case Calling.Mage:
      return shorePart('seerYoke', { wool: mix(cloth, [108, 81, 130], 0.42), fold: dusk(cloth, 0.31), stripe: [216, 207, 190], pin: trim },
        x - w * 0.08, y, w * 1.16, h * 1.18);
    case Calling.Cleric: {
      const stole = shorePart('stole', { linen: cloth, braid: trim, knot: dusk(trim, 0.30) }, x, y, w, h * 1.65);
      const seamX = x + w * 0.73, seamY = y + h * 1.28;
      const ribbon = shorePart('vowRibbon', { wool: trim, fold: dusk(trim, 0.28), mark: [245, 224, 177] },
        seamX - w * 0.13, seamY, w * 0.27, h * 1.31);
      hinges?.push({ paint: ribbon, x: seamX, y: seamY + h * 0.06, weight: 1.14 });
      return stole.add(ribbon);
    }
    default:
      return null;
  }
}

export function garmentOf(look: Likeness, wardrobe: Wardrobe): Garment {
  const { calling, cloth, trim } = wardrobe,
    dress = calling === Calling.Settler && look.body === BodyType.Female && !wearsWorkSmock(look, calling);
  if (robed(calling))
    return {
      body: cloth,
      sleeve: cloth,
      hem: 1.3,
      hips: 1,
      belt: calling === Calling.Mage ? null : [150, 122, 84],
      legs: null,
    };
  if (calling === Calling.Warrior)
    return { body: steel, sleeve: steel, hem: 4, hips: 0.84, belt: [84, 60, 42], legs: hose };
  return {
    body: cloth,
    sleeve: calling === Calling.Bard ? mix(cloth, trim, 0.2) : cloth,
    hem: dress ? 1.3 : 4.4,
    hips: dress ? 1 : 0.84,
    belt: [84, 60, 42],
    legs: dress ? null : hose,
  };
}

const lyreWood = { wood: [208, 156, 80], rim: [157, 99, 56], strings: [244, 220, 171] } as const;
/** The skald slips the same instrument from its sling into the crook of an arm to play. */
export function heldLyre(height: number): SceneNode {
  return shorePart('lyre', lyreWood, -1.5, -height + .8, 6.3, height - 4).opacity(0);
}
/** Worn behind the torso: capes, a quiver, a lute. */
export function garmentBack(
  sprite: SceneNode,
  wardrobe: Wardrobe,
  height: number,
  width: number,
  hinges: CutoutHinge[],
): { lute: SceneNode | null; cape: SceneNode | null } {
  let cloak: SceneNode | null = null;
  const { calling, cloth, trim } = wardrobe,
    top = -height,
    shoulder = width * 0.55;
  if (wardrobe.odin) {
    cloak = shorePart('cloak', {wool:cloth,fold:[38,55,82],pin:trim}, -width*2.3, top, width*3.05, height);
    sprite.add(cloak);
  } else if (calling === Calling.Bard) {
    cloak = shorePart('cloak', { wool: [73, 58, 120], fold: saga.dusk, pin: trim },
      -width * 2.3, top, width * 2.55, height - 1.5);
    sprite.add(cloak);
  } else if (calling === Calling.Traveller || calling === Calling.Mage) {
    const cape = scale(cloth, calling === Calling.Traveller ? 0.8 : 0.66),
      reach = calling === Calling.Mage ? 1.6 : 2.2;
    cloak = new SceneNode();
    sprite.add(cloak);
    cloak.add(
      poly(
        [
          [-shoulder - 0.7, top + 0.2],
          [shoulder + 0.7, top + 0.2],
          [width + 0.7, -reach],
          [-width - 0.7, -reach],
        ],
        cape,
      ),
    );
    cloak.add(
      poly(
        [
          [0, top + 0.2],
          [shoulder + 0.7, top + 0.2],
          [width + 0.7, -reach],
          [0, -reach],
        ],
        dusk(cape),
      ),
    );
  }
  if (calling === Calling.Traveller) {
    const pack = shorePart('travelPack', { hide: leather, seam: dusk(leather, 0.30), roll: [203, 167, 107] },
      -width * 2.12, top - 3.15, width * 1.49, height * 0.94);
    sprite.add(pack);
    hinges.push({ paint: pack, x: -shoulder, y: top + 1, weight: 0.40 });
  }
  if (calling === Calling.Ranger) {
    cloak = shorePart('rangerCape', { wool: dusk(cloth, 0.14), fold: dusk(cloth, 0.42), hem: cloth },
      -width * 1.98, top + 0.1, width * 2.66, height * 0.82);
    sprite.add(cloak);
    const quiver = shorePart('quiver', { hide: leather, seam: dusk(leather, 0.36), strap: trim, feathers: [228, 212, 176] },
      -width * 0.32, top - 5.45, -width * 1.62, height * 1.11);
    sprite.add(quiver);
    hinges.push({ paint: quiver, x: -shoulder, y: top + 1.65, weight: 0.64 });
  }
  if (calling !== Calling.Bard) return { lute: null, cape: cloak };
  const lute = shorePart('lyre', lyreWood, -7.8, top - .45, 5.8, height - 3.8);
  sprite.add(lute);
  return { lute, cape: cloak };
}

/** Details laid over the torso once the body, belt and collar are drawn. */
export function garmentFront(
  sprite: SceneNode,
  look: Likeness,
  wardrobe: Wardrobe,
  height: number,
  width: number,
  hem: number,
): void {
  const { calling, cloth, trim } = wardrobe,
    top = -height,
    shoulder = width * 0.55,
    waist = -height * 0.42,
    lit = (points: [number, number][], color: Rgb) => {
      sprite.add(poly(points, color));
      // Only the edge away from the light falls into dusk, as on the head.
      const edge = Math.max(...points.map(([x]) => x)) * 0.5,
        right = points.map(([x, y]) => [Math.max(edge, x), y] as [number, number]);
      sprite.add(poly(right, dusk(color)));
    };
  switch (calling) {
    case Calling.Settler:
      if (look.body === BodyType.Female && !wearsWorkSmock(look, calling)) {
        lit(
          [
            [-1.5, waist],
            [1.5, waist],
            [2, hem + 0.7],
            [-2, hem + 0.7],
          ],
          trim,
        );
        // The apron dress is pinned at each shoulder by an oval brooch, beads strung between.
        for (const side of [-1, 1]) sprite.add(oval([side * 1.25, top + 2.2], 0.45, 0.55, bronze));
        for (const x of [-0.6, 0, 0.6])
          sprite.add(
            oval([x, top + 2.75 - Math.abs(x) * 0.4], 0.26, 0.26, x ? [92, 138, 168] : [222, 150, 70]),
          );
      }
      break;
    case Calling.Warrior:
      lit(
        [
          [-1.7, top + 0.6],
          [1.7, top + 0.6],
          [1.9, hem + 0.9],
          [-1.9, hem + 0.9],
        ],
        cloth,
      );
      sprite.add(stroke([-1.9, hem + 0.9], [1.9, hem + 0.9], 0.5, scale(cloth, 0.6)));
      for (const side of [-1, 1])
        sprite.add(
          oval([side * (shoulder + 0.2), top + 0.9], 1.5, 1.1, side < 0 ? steelLit : dusk(steel, 0.2)),
        );
      break;
    case Calling.Mage:
      sprite.add(stroke([0, top + 1.6], [0, hem], 0.7, trim));
      sprite.add(
        poly(
          [
            [-width, hem],
            [width, hem],
            [width * 0.97, hem - 1],
            [-width * 0.97, hem - 1],
          ],
          trim,
        ),
      );
      for (const x of [-2.6, -1.3, 1.3, 2.6]) sprite.add(oval([x, hem - 0.5], 0.24, 0.24, dusk(cloth, 0.2)));
      break;
    case Calling.Bard:
      sprite.add(
        poly(
          [
            [-width * 0.84, hem],
            [width * 0.84, hem],
            [width * 0.82, hem - 0.9],
            [-width * 0.82, hem - 0.9],
          ],
          trim,
        ),
      );
      brooch(sprite, [1.7, top + 1], 0.55);
      break;
  }
}
