import { beforeAll, describe, expect, it } from 'vitest';
import { ResidentDraft } from '../../apps/web/src/native/resident-draft';
import { castMember, callingOutfit, likenessOf, likenessOfAppearance } from '../../packages/engine/src/character-cast';
import { decodeCharacter, encodeCharacter, validCharacter } from '../../packages/engine/src/character-preset';
import { kitChoice, withKitChoice } from '../../packages/engine/src/figure-look';
import { point } from '../../packages/engine/src/geometry';
import { Calling } from '../../packages/engine/src/person';
import { Town } from '../../packages/engine/src/town';
import { dyeNames, lookRows, partNames } from '../../packages/native-editors/src/look-picker';
import { korean } from '../../packages/localization/src/korean';

let town: Town;
beforeAll(() => { town = new Town(19, 32); });
const draftAtAltar = () => new ResidentDraft(town, point(16, 16));

describe('resident appearance choices', () => {
  it('translates every slot, part and dye of the picker', () => {
    const labels = ['Hair', 'Beard', 'Headgear', 'Garment', 'Skin', 'Hair colour', 'Cloth', 'Trim', 'None', 'In the world, lower right'];
    labels.push(...Object.values(partNames), ...Object.values(dyeNames));
    for (const label of labels) expect(korean.translate(label), label).not.toBe(label);
  });

  it('starts from a whole cast member, keeps both random sequences independent, and leaves town dice alone', () => {
    const dice = town.dice, a = draftAtAltar(), b = draftAtAltar(), before = a.name.value;
    for (let i = 0; i < 64; i++) {
      const cast = castMember(a.person.look);
      expect(likenessOf(a.person)).toEqual({
        ...cast,
        wool: callingOutfit(a.person.calling, a.person.look, cast.wool).cloth,
      });
      expect(likenessOf(a.person)).toEqual(likenessOf(b.person));
      b.randomName();
      b.setLook(withKitChoice(b.look(), { beard: 'beardLong', hair: 'topknot' }));
      a.randomLook();
      b.randomLook();
      expect(a.person.customLook).toEqual(b.person.customLook);
    }
    expect(a.name.value).toBe(before);
    expect(town.dice).toBe(dice);
  });

  it('offers a settler every slot and keeps a role its own headgear and garment', () => {
    const look = castMember(5),
      ids = (calling: Calling, of = look) => lookRows(calling, of).map((row) => row.id);
    expect(ids(Calling.Settler)).toEqual(['hair', 'beard', 'headgear', 'garment', 'skin', 'hair-dye', 'cloth']);
    expect(ids(Calling.Settler, withKitChoice(look, { headgear: 'kerchief' }))).toContain('trim');
    expect(ids(Calling.Warrior)).toEqual(['hair', 'beard', 'skin', 'hair-dye']);
    expect(ids(Calling.Cleric)).toEqual(['hair', 'beard', 'headgear', 'skin', 'hair-dye']);
    // One option of every row is the present choice.
    for (const row of lookRows(Calling.Settler, look)) expect(row.options.filter((option) => option.chosen), row.id).toHaveLength(1);
  });

  it('keeps a picked look through the character preset and the appearance code', () => {
    const draft = draftAtAltar(),
      chosen = {
        hair: 'ponytail', beard: 'braidedBeard', headgear: 'kerchief', garment: 'longRobe',
        skin: 'skinFair', hairDye: 'hairGrey', cloth: 'heather', trim: 'moss',
      } as const;
    draft.setLook(withKitChoice(draft.look(), chosen));
    expect(kitChoice(draft.look())).toEqual(chosen);
    expect(validCharacter(draft.identity())).toBe(true);
    expect(kitChoice(likenessOfAppearance(decodeCharacter(encodeCharacter(draft.identity())).look))).toEqual(chosen);
    const code = draft.appearanceCode(),
      other = draftAtAltar();
    expect(other.applyAppearanceCode(code)).toBe(true);
    expect(kitChoice(other.look())).toEqual(chosen);
    expect(other.appearanceCode()).toBe(code);
  });
});
