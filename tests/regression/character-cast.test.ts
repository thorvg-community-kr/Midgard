import { describe, expect, it } from 'vitest';
import { Calling, Person, Race, Role } from '../../packages/engine/src/person';
import { point } from '../../packages/engine/src/geometry';
import { appearanceOf, Mood } from '../../packages/engine/src/person-look';
import { BodyType, Whiskers } from '../../packages/engine/src/person-appearance';
import { characterPreset, validCharacter } from '../../packages/engine/src/character-preset';
import {
  callingOutfit,
  castMember,
  founderCast,
  likenessOf,
  residentCast,
} from '../../packages/engine/src/character-cast';
import { HairCut } from '../../packages/engine/src/likeness';
import { foundingPeople } from '../../packages/engine/src/ymir-born';
import { PersonParts, personSprite, seatHead, stridePose } from '../../packages/native-renderer/src/world-sprites';
import { personPortrait } from '../../packages/native-renderer/src/person-portrait';
import { poseArm } from '../../packages/native-renderer/src/person-arm';
import { showEquipment } from '../../packages/native-renderer/src/person-equipment';
import { portraitBackdrop } from '../../packages/native-renderer/src/portrait-background';
import { hairForms } from '../../packages/native-renderer/src/likeness-hair';
import { dusk } from '../../packages/native-renderer/src/form-paint';
import { expressionOf, poseFace } from '../../packages/native-renderer/src/likeness-head';
import { serializePaint } from '../../packages/native-renderer/src/paint';

const resident = (seed: number, calling = Calling.Settler) =>
  new Person(1, 'Rowan', Role.Resident, calling, Race.Human, seed, point());
const callings = [
  Calling.Settler,
  Calling.Traveller,
  Calling.Warrior,
  Calling.Ranger,
  Calling.Mage,
  Calling.Cleric,
  Calling.Bard,
];
const fills = (color: { r: number; g: number; b: number }) => `[${color.r},${color.g},${color.b},255]`;
const portraitOf = (person: Person, mood = Mood.Content) =>
  JSON.stringify(serializePaint(personPortrait(person, mood, 96, 120, portraitBackdrop())));
const figureOf = (person: Person) => JSON.stringify(serializePaint(personSprite(person, new PersonParts())));

describe('curated resident cast', () => {
  it('holds whole faces: every cut is drawn and beards grow only on men', () => {
    const cuts = new Set<HairCut>();
    for (const member of residentCast) {
      cuts.add(member.cut);
      const hair = hairForms(member.cut);
      if (member.cut !== HairCut.Bald) expect(hair.front.length + hair.back.length).toBeGreaterThan(0);
      if (member.whiskers !== Whiskers.None) expect(member.body).toBe(BodyType.Male);
    }
    expect(cuts.size).toBeGreaterThan(20);
    expect(residentCast.filter((m) => m.body === BodyType.Female).length).toBe(residentCast.length / 2);
  });
  it('gives every seed one stable member and reaches the whole cast', () => {
    const seen = new Set<number>();
    for (let seed = 0; seed < 6000; seed++) {
      const member = castMember(seed);
      expect(castMember(seed)).toBe(member);
      expect(likenessOf(resident(seed))).toBe(member);
      seen.add(residentCast.indexOf(member));
    }
    expect(seen.size).toBe(residentCast.length);
  });
  it('keeps the legacy head a valid preset whose body matches the likeness', () => {
    for (let seed = 0; seed < 400; seed++) {
      const person = resident(seed);
      expect(validCharacter(characterPreset(person))).toBe(true);
      expect(appearanceOf(person).bodyType).toBe(likenessOf(person).body);
    }
  });
});

describe('who a person is drawn as', () => {
  it('draws the two founders from their own designs, each wearing a leaf of their own wood', () => {
    foundingPeople.forEach((founder, i) => {
      const person = resident(9 + i);
      person.name = founder.name;
      person.past = founder.past;
      const look = likenessOf(person);
      expect(look).toBe(founderCast[i]);
      expect(look.body).toBe(founder.bodyType);
      expect(look.leaf).toBe(true);
      expect(portraitOf(person)).toContain('[196,156,98,255]');
    });
    expect(founderCast[0].hair).not.toEqual(founderCast[1].hair);
  });
  it('still draws a founder from their design in a save that recorded an earlier past', () => {
    const earlier = [
      ['Askr', "Born under Ymir's left arm", 0],
      ['Askr', 'An ash on the shore, given breath by Odin', 0],
      ['Embla', "Woke under Ymir's arm beside Askr", 1],
      ['Embla', 'An elm on the shore, woken beside Askr', 1],
    ] as const;
    for (const [name, past, index] of earlier) {
      const person = resident(9);
      person.name = name;
      person.past = past;
      expect(likenessOf(person)).toBe(founderCast[index]);
    }
  });
  it('reads a look saved by the old studio through to skin, hair and cut', () => {
    const person = resident(4242);
    person.customLook = appearanceOf(person);
    person.customLook.skin = { r: 200, g: 150, b: 120 };
    person.customLook.hair = { r: 30, g: 60, b: 90 };
    person.customLook.hairAsset = 16;
    person.customLook.whiskers = Whiskers.Beard;
    const look = likenessOf(person);
    expect(look.skin).toEqual({ r: 200, g: 150, b: 120 });
    expect(look.cut).toBe(HairCut.HighBun);
    expect(look.whiskers).toBe(Whiskers.Beard);
    expect(portraitOf(person)).toContain(fills(look.hair));
  });
});

describe('one design on portrait and street figure', () => {
  it('leaves the cheeks and nose unmarked on the map and in the portrait', () => {
    const person = resident(4242);
    const { skin } = likenessOf(person);
    const noseTone = dusk([skin.r, skin.g, skin.b], 0.25);
    for (const drawing of [figureOf(person), portraitOf(person)]) {
      expect(drawing).toContain(fills(skin));
      expect(drawing).not.toContain(JSON.stringify([...noseTone, 255]));
      expect(drawing).not.toMatch(/\[228,124,110,(62|78)\]/);
    }
  });

  it('paints the same skin, hair and calling cloth on both, following a changed calling', () => {
    for (const seed of [3, 77, 4242, 90210]) {
      const person = resident(seed),
        look = likenessOf(person);
      for (const calling of callings) {
        person.calling = calling;
        const cloth = fills(callingOutfit(calling, person.look).cloth),
          portrait = portraitOf(person),
          figure = figureOf(person);
        for (const tone of [
          cloth,
          fills(look.skin),
          ...(look.cut === HairCut.Bald ? [] : [fills(look.hair)]),
        ]) {
          expect(portrait).toContain(tone);
          expect(figure).toContain(tone);
        }
      }
    }
    const cloths = callings.map((calling) => fills(callingOutfit(calling, 7).cloth));
    expect(new Set(cloths).size).toBe(callings.length);
  });
  it('dresses every settler in the workshop linen, including a resident with a plain haircut', () => {
    const person = resident(1);
    const linen = '[238,221,194,255]';
    expect(portraitOf(person)).toContain(linen);
    expect(figureOf(person)).toContain(linen);
  });
  it('uses the same calling hat in the street and portrait, and puts it away under an equipped helmet', () => {
    for (const [calling, ink] of [
      [Calling.Traveller, '[178,129,61,255]'],
      [Calling.Mage, '[55,65,127,255]'],
      [Calling.Cleric, '[201,141,65,255]'],
      [Calling.Bard, '[69,40,75,255]'],
    ] as const) {
      const person = resident(17, calling);
      expect(figureOf(person)).toContain(ink);
      expect(portraitOf(person)).toContain(ink);
      person.level = 4;
      person.inventory[0] = { item: 'helmet', quantity: 1 };
      person.equipment.head = 1;
      expect(figureOf(person)).not.toContain(ink);
      expect(portraitOf(person)).not.toContain(ink);
    }
  });
  it('shows an equipped helm on both', () => {
    const person = resident(4242, Calling.Warrior),
      steel = '[153,175,213,255]';
    expect(portraitOf(person)).not.toContain(steel);
    person.level = 3;
    person.inventory[0] = { item: 'helmet', quantity: 1 };
    person.equipment.head = 1;
    expect(portraitOf(person)).toContain(steel);
    expect(figureOf(person)).toContain(steel);
  });
});

describe('a living face', () => {
  it('wears the mood: shut eyes asleep, drawn brows in a fight', () => {
    const look = likenessOf(resident(4242));
    expect(expressionOf(look, Mood.Asleep).lids).toBe(0);
    expect(expressionOf(look, Mood.Fierce)).toMatchObject({ browShown: true, brow: 1 });
    expect(expressionOf(look, Mood.Stressed).brow).toBeLessThan(0);
    const person = resident(4242);
    expect(portraitOf(person, Mood.Fierce)).not.toBe(portraitOf(person, Mood.Content));
  });
  it('blinks by closing the eyes on their own line and redraws the brows only when they change', () => {
    const parts = new PersonParts();
    personSprite(resident(4242), parts);
    const face = parts.face!,
      look = parts.look!,
      rest = expressionOf(look, Mood.Content);
    poseFace(face, rest, 1);
    const open = face.eyes.matrix[4],
      drawn = face.brows[0].pathVersion;
    poseFace(face, rest, 0);
    expect(face.eyes.matrix[4]).toBeLessThan(open * 0.2);
    expect(face.brows[0].pathVersion).toBe(drawn);
    poseFace(face, expressionOf(look, Mood.Fierce), 1);
    expect(face.brows[0].pathVersion).toBeGreaterThan(drawn);
  });
});

describe('walk cycle', () => {
  it('keeps a swinging beard, braid and feather attached through a stride and back to rest', () => {
    const founders = foundingPeople.map((founder) => {
      const person = resident(5);
      person.name = founder.name;
      person.past = founder.past;
      return person;
    });
    for (const person of [...founders, resident(17, Calling.Bard)]) {
      const parts = new PersonParts();
      personSprite(person, parts);
      const hinges = parts.face!.hinges;
      expect(hinges.length).toBeGreaterThan(0);
      stridePose(parts, Math.PI / 2, true);
      seatHead(parts);
      for (const { paint, x, y } of hinges) {
        const [a, b, tx, c, d, ty] = paint.matrix;
        expect(c).not.toBe(0);
        expect(a * x + b * y + tx).toBeCloseTo(x);
        expect(c * x + d * y + ty).toBeCloseTo(y);
      }
      stridePose(parts, 0, false);
      seatHead(parts);
      for (const { paint } of hinges) expect(paint.matrix[3]).toBeCloseTo(0);
    }
  });
  it('pins the travel pack, quiver and ceremonial ribbon to the body through a stride', () => {
    for (const calling of [Calling.Traveller, Calling.Ranger, Calling.Cleric]) {
      const parts = new PersonParts();
      personSprite(resident(61, calling), parts);
      expect(parts.clothHinges.length).toBeGreaterThan(0);
      stridePose(parts, Math.PI / 2, true);
      seatHead(parts);
      for (const { paint, x, y } of parts.clothHinges) {
        const [a, b, tx, c, d, ty] = paint.matrix;
        expect(c).not.toBe(0);
        expect(a * x + b * y + tx).toBeCloseTo(x);
        expect(c * x + d * y + ty).toBeCloseTo(y);
      }
      stridePose(parts, 0, false);
      seatHead(parts);
      for (const { paint } of parts.clothHinges) expect(paint.matrix[3]).toBe(0);
    }
  });
  it('carries a readied shield on the moving hand and frees the hand for work', () => {
    const person = resident(13, Calling.Warrior), parts = new PersonParts();
    person.level = 4;
    person.inventory[0] = { item: 'shield', quantity: 1 };
    person.equipment.offhand = 1;
    personSprite(person, parts);
    const arm = parts.arms[0];
    expect(arm.hand!.children).toContain(parts.shield);
    showEquipment(parts, 'sword', 'wood', true);
    poseArm(arm, 0.5, -0.4);
    expect(parts.shield!.alpha).toBe(255);
    expect(arm.free).toBe(false);
    showEquipment(parts, 'axe');
    expect(parts.shield!.alpha).toBe(0);
    expect(arm.free).toBe(true);
  });
  it('swings each arm against the leg on its own side and lifts only the travelling foot', () => {
    const parts = new PersonParts();
    personSprite(resident(4242), parts);
    stridePose(parts, Math.PI / 2, true);
    const footForward = parts.feet[0]!.matrix[2],
      armTurn = parts.arms[0].turn.upper;
    expect(footForward).toBeGreaterThan(0);
    // A positive turn swings this arm back while its foot is forward.
    expect(armTurn).toBeGreaterThan(0);
    stridePose(parts, 0, true);
    expect(parts.feet[0]!.matrix[5]).toBeLessThan(0);
    expect(parts.feet[1]!.matrix[5]).toBeCloseTo(0);
    stridePose(parts, 0, false);
    expect(parts.feet[0]!.matrix[5]).toBeCloseTo(0);
  });
});
