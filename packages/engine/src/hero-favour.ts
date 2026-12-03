// What the Æsir who have joined favour among the fighters' weapons (the user, 2026-12-03: "Heimdall → skald/warrior
// ..."). A god's varieties are only more likely, never the only ones: each god joined (`aesir:<id>` in `town.told`)
// multiplies the weight of every variety it favours by `patronFavour`, several gods' favours together. Before any god
// joins every fighter is drawn by the plain weights. Derived, nothing saved.
import { aesirJoined } from './aesir';
import type { Variety, WarriorVariety } from './kind-varieties';
import type { TownState } from './town-state';

export type FighterVariety = WarriorVariety | Variety;
const warriors: readonly FighterVariety[] = ['sword', 'axe', 'spear', 'maul'];
export const favourRules = {
  patronFavour: 2,
  /** By the ids of `aesirGods` (`aesir.ts`): the varieties each god favours, and the words its card says. */
  gods: {
    thor: { favours: [...warriors, 'lightning'], words: 'More warriors and lightning mages' },
    loki: { favours: ['fire', 'ice', 'healer'], words: 'More fire mages, ice mages and healers' },
    freyja: { favours: ['archer', 'skald', 'healer'], words: 'More archers, skalds and healers' },
    tyr: { favours: ['sword', 'spear', 'archer'], words: 'More swords, spears and archers' },
    heimdall: { favours: ['skald', ...warriors], words: 'More warriors and skalds' },
    skadi: { favours: ['archer', 'ice'], words: 'More archers and ice mages' },
    freyr: { favours: ['sword', 'healer'], words: 'More swords and healers' },
  } as Record<string, { favours: readonly FighterVariety[]; words: string }>,
};
/** How much more likely the gods joined make a variety: `patronFavour` for each god that favours it. */
export function favourOf(town: TownState, variety: FighterVariety | null): number {
  if (!variety) return 1;
  let k = 1;
  for (const id of aesirJoined(town)) if (favourRules.gods[id]?.favours.includes(variety)) k *= favourRules.patronFavour;
  return k;
}
/** The words a god's card says of what it favours, or null. */
export const favourWords = (id: string): string | null => favourRules.gods[id]?.words ?? null;
