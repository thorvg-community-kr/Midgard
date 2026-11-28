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
import { hairPartOf } from '../../packages/engine/src/figure-look';
import { dusk } from '../../packages/native-renderer/src/form-paint';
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
      if (member.cut !== HairCut.Bald) expect(hairPartOf(member.cut)).not.toBeNull();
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
});



