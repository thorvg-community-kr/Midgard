import { describe, expect, it } from 'vitest';
import {
  figureLook, hairPartOf, beardPartOf, nearestDye, hairDyes, clothDyes, kitChoice, withKitChoice, hairParts, beardParts, ownHeadgear,
} from '../../packages/engine/src/figure-look';
import { decodeAppearanceCode, encodeAppearanceCode } from '../../packages/engine/src/appearance-code';
import { castMember, likenessOfAppearance, setResidentLikeness } from '../../packages/engine/src/character-cast';
import { appearanceOf } from '../../packages/engine/src/person-look';
import { HairCut } from '../../packages/engine/src/likeness';
import { odinPast } from '../../packages/engine/src/odin-identity';
import { Calling, Person, Race, Role } from '../../packages/engine/src/person';
import { Whiskers } from '../../packages/engine/src/person-appearance';
import { animateTend, stand } from '../../packages/native-renderer/src/action-motion';
import { SceneNode, type PaintNode } from '../../packages/native-renderer/src/paint';
import { showEquipment } from '../../packages/native-renderer/src/person-equipment';
import { PersonParts, personSprite, showLoad, stridePose } from '../../packages/native-renderer/src/person-figure';

const resident = (calling: Calling, seed = 9) => new Person(1, 'Resident', Role.Resident, calling, Race.Human, seed, { x: 0, y: 0 });
function odin(): Person {
  const person = new Person(0, 'Odin', Role.Resident, Calling.Settler, Race.God, 137, { x: 0, y: 0 });
  person.past = odinPast;
  return person;
}
const built = (person: Person) => {
  const parts = new PersonParts(),
    sprite = personSprite(person, parts);
  return { parts, sprite };
};
/** Every node under `node`, and how many of them are hidden. */
function nodes(node: PaintNode): { all: number; hidden: number } {
  let all = 1,
    hidden = node.alpha ? 0 : 1;
  if (node instanceof SceneNode)
    for (const child of node.children) {
      const below = nodes(child);
      all += below.all;
      hidden += below.hidden;
    }
  return { all, hidden };
}
const carried = (m: readonly number[], x: number, y: number) => ({ x: m[0] * x + m[1] * y + m[2], y: m[3] * x + m[4] * y + m[5] });

describe('figure kit', () => {
  it('tells every role by headgear or garment and by what it carries', () => {
    const rows = [Calling.Settler, Calling.Traveller, Calling.Warrior, Calling.Ranger, Calling.Mage, Calling.Cleric, Calling.Bard].map(
      (calling) => {
        const look = figureLook(resident(calling));
        return [look.headgear, look.torso, look.back.join('+'), look.prop, look.shield];
      },
    );
    expect(rows).toEqual([
      [null, 'tunic', '', 'axe', false],
      ['hood', 'cloak', 'pack', 'walkingStaff', false],
      ['helmet', 'tunic', '', 'sword', true],
      ['hood', 'cloak', 'quiver', 'bow', false],
      ['seerCap', 'longRobe', '', 'crescentStaff', false],
      [null, 'longRobe', '', 'bowl', false],
      [null, 'tunic', 'cape', 'lyre', false],
    ]);
  });

  it('keeps the brimmed hat, the great beard and Gungnir for Odin, who stands taller', () => {
    const look = figureLook(odin());
    expect([look.headgear, look.beard, look.prop]).toEqual(['hat', 'beardGreat', 'gungnir']);
    expect(look.stature).toBeGreaterThanOrEqual(1.25);
    expect(figureLook(resident(Calling.Settler)).stature).toBe(1);
    // Odin's colour is not a settler's either.
    expect(figureLook(resident(Calling.Settler)).dyes.main).toBe('ochre');
    expect(look.dyes.main).toBe('woad');
  });

  it('builds what is carried only while it is shown and stays within sixty paint nodes', () => {
    for (const calling of [Calling.Settler, Calling.Traveller, Calling.Warrior, Calling.Ranger, Calling.Mage, Calling.Cleric, Calling.Bard]) {
      const { parts, sprite } = built(resident(calling)),
        standing = nodes(sprite);
      expect(standing.all).toBeLessThanOrEqual(60);
      // Only the sword's trail and the arrow of a bow wait unseen.
      expect(standing.hidden).toBeLessThanOrEqual(2);
      showEquipment(parts, null);
      const empty = nodes(sprite).all;
      showEquipment(parts, 'pickaxe', 'stone');
      showLoad(parts, 'logs');
      expect(parts.pickaxe).not.toBeNull();
      expect(nodes(sprite).all).toBeGreaterThan(empty);
      showEquipment(parts, null);
      showLoad(parts, null);
      expect(parts.pickaxe).toBeNull();
      expect(nodes(sprite).all).toBe(empty);
    }
    expect(nodes(built(odin()).sprite).all).toBeLessThanOrEqual(60);
  });

  it('bends at the hip over planted boots instead of shearing or squashing the body', () => {
    const { parts } = built(resident(Calling.Settler));
    stridePose(parts, 0, false);
    stand(parts, { lean: 0.3, forward: 0.4, crouch: 0.1, lift: 0, nod: 0 }, 0.6);
    const m = parts.body!.matrix;
    // A pure turn: unit columns at right angles, and it really turned.
    expect(Math.hypot(m[0], m[3])).toBeCloseTo(1, 4);
    expect(Math.hypot(m[1], m[4])).toBeCloseTo(1, 4);
    expect(m[0] * m[1] + m[3] * m[4]).toBeCloseTo(0, 4);
    expect(Math.atan2(m[3], m[0])).toBeCloseTo(0.3, 2);
    // Both soles stay on the ground while the knees fold.
    parts.legs.forEach(([, boot], i) => expect(carried(boot.matrix, i ? 1.7 : -1.7, -0.6).y).toBeCloseTo(-0.6, 1));
  });

  it('kneels on the far knee, the shin lying back along the ground', () => {
    const { parts } = built(resident(Calling.Cleric));
    stridePose(parts, 0, false);
    animateTend(parts, 0.1);
    const [farThigh, farBoot] = parts.legs[0],
      knee = carried(farBoot.matrix, -1.7, -2.9),
      ankle = carried(farBoot.matrix, -1.7, -0.6),
      nearSole = carried(parts.legs[1][1].matrix, 1.7, 0);
    expect(knee.y).toBeGreaterThan(-1.2);
    expect(ankle.x).toBeLessThan(knee.x - 1.5);
    expect(Math.abs(ankle.y - knee.y)).toBeLessThan(0.8);
    expect(Math.abs(nearSole.y)).toBeLessThan(0.9);
    expect(carried(farThigh.matrix, -1.7, -5.4).y).toBeGreaterThan(-3.4);
  });

  it('walks with a real stride: the boots pass each other and change places', () => {
    const { parts } = built(resident(Calling.Settler)),
      spread = (stride: number) => {
        stridePose(parts, stride, true);
        return carried(parts.legs[1][1].matrix, 1.7, -0.6).x - carried(parts.legs[0][1].matrix, -1.7, -0.6).x;
      },
      at = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => spread((i / 8) * Math.PI * 2));
    // At rest the ankles are 3.4 apart; a stride opens and closes that by more than two units each way.
    expect(Math.max(...at)).toBeGreaterThan(5.4);
    expect(Math.min(...at)).toBeLessThan(1.4);
  });

  it('maps saved looks to the nearest part and dye', () => {
    expect([HairCut.Bald, HairCut.HighBun, HairCut.LongWaves, HairCut.SidePart, HairCut.SideBraid].map(hairPartOf)).toEqual([
      null, 'bun', 'loose', 'swept', 'braid',
    ]);
    expect([Whiskers.None, Whiskers.Stubble, Whiskers.Moustache, Whiskers.Beard, Whiskers.LongBeard].map((w) => beardPartOf(w))).toEqual([
      null, 'chinBeard', 'chinBeard', 'beardShort', 'beardLong',
    ]);
    expect(nearestDye({ r: 24, g: 22, b: 34 }, hairDyes)).toBe('hairDark');
    expect(nearestDye({ r: 250, g: 244, b: 230 }, clothDyes)).toBe('linen');
    expect(nearestDye({ r: 110, g: 150, b: 100 }, clothDyes)).toBe('moss');
  });

  it('brings a look chosen from the kit back from a code as the same parts and dyes, with no new saved field', () => {
    const chosen = {
      hair: 'twinBraids', beard: 'forkedBeard', headgear: 'softCap', garment: 'longRobe',
      skin: 'skinDeep', hairDye: 'hairRed', cloth: 'moss', trim: 'heather',
    } as const;
    const person = resident(Calling.Settler);
    person.customLook = appearanceOf(person);
    setResidentLikeness(person.customLook, withKitChoice(castMember(7), chosen));
    // What a save holds is the appearance record; what is shared is its code.
    expect(kitChoice(likenessOfAppearance(person.customLook))).toEqual(chosen);
    const code = encodeAppearanceCode(person.customLook);
    expect(code.startsWith('MG1-')).toBe(true);
    expect(kitChoice(likenessOfAppearance(decodeAppearanceCode(code)!))).toEqual(chosen);
    const look = figureLook(person);
    expect([look.hair, look.beard, look.headgear, look.torso, look.dyes.main, look.dyes.headgear]).toEqual([
      'twinBraids', 'forkedBeard', 'softCap', 'longRobe', 'moss', 'heather',
    ]);
    // Every part and dye on offer comes back as itself.
    for (const hair of hairParts) expect(kitChoice(withKitChoice(castMember(3), { hair })).hair).toBe(hair);
    for (const beard of beardParts) expect(kitChoice(withKitChoice(castMember(3), { beard })).beard).toBe(beard);
    for (const headgear of ownHeadgear) expect(kitChoice(withKitChoice(castMember(3), { headgear })).headgear).toBe(headgear);
  });
});
