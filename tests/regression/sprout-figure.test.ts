import { describe, expect, it } from 'vitest';
import { SproutFigure, sproutFarBudget, sproutFillBudget, sproutItem, sproutStyles } from '../../packages/native-renderer/src/sprout-figure';
import { OdinDoll } from '../../packages/native-renderer/src/odin-figure';

const itemLooks = ['axe', 'pickaxe', 'hammer', 'sword', 'mace', 'spear', 'bow'];
const makes = ['wood', 'stone', 'iron'] as const;

describe('the small figure of a tree child', () => {
  it('has a style for each of the four kinds of tree', () => {
    expect(sproutStyles).toEqual(['greenFir', 'russetFir', 'snowTree', 'snag']);
  });
  it('is drawn with at most ten fills in the crowd and five bare, whatever it wears and holds', () => {
    for (const style of sproutStyles) {
      expect(new SproutFigure({ style }, 'coarse').fills.length, `${style} bare`).toBeLessThanOrEqual(5);
      for (const make of makes)
        for (const shield of [null, make])
          for (const head of [null, { part: 'cap' as const, make }, { part: 'helmet' as const, make }])
            for (const mail of [null, make])
              for (const item of [null, ...itemLooks])
                for (const loaded of [false, true]) {
                  const look = { style, shield, head, mail },
                    near = new SproutFigure(look, 'fine'),
                    far = new SproutFigure(look, 'coarse'),
                    crowd = new SproutFigure(look, 'crowd');
                  for (const figure of [near, far, crowd]) {
                    figure.hold(sproutItem(item, make), make);
                    figure.carry(loaded);
                  }
                  expect(near.fills.length, `${style} ${item} ${make}`).toBeLessThanOrEqual(sproutFillBudget);
                  expect(far.fills.length, `${style} ${item} ${make}`).toBeLessThanOrEqual(sproutFarBudget);
                  // One make throughout: legs, tunic, skin, hair or cap, gear, a wooden haft, shield, load.
                  expect(crowd.fills.length, `${style} ${item} ${make}`).toBeLessThanOrEqual(8);
                }
    }
    expect([sproutFillBudget, sproutFarBudget]).toEqual([28, 10]);
  });
});
describe("Odin's doll", () => {
  it('stays within sixty paint nodes', () => {
    expect(new OdinDoll().nodes).toBeLessThanOrEqual(60);
  });
});
