import { PhraseBook } from '../phrase-book';
import { catalogPhrases } from './catalog';
import { odinPhrases } from './odin';
import { combatPhrases } from './combat';
import { editorPhrases } from './editors';
import { siegeEventPhrases } from './siege-events';
import { expeditionPhrases } from './expedition';
import { expeditionResultPhrases } from './expedition-result';
import { forgePhrases } from './forge';
import { godsPhrases } from './gods';
import { guidePhrases } from './guide';
import { hudPhrases } from './hud';
import { progressPhrases } from './progress';
import { settingsPhrases } from './settings';
import { townPhrases } from './town';
import { odinWalkPhrases } from './odin-walk';
import { firstShorePhrases } from './first-shore';
import { figurePhrases } from './figures';
import { thoughtPhrases } from './thought';
import { materialPhrases } from './materials';
import { voicePhrases } from './voices';
import { worldTreePhrases } from './world-tree';
import { treeBornPhrases } from './tree-born';
import { simulatorPhrases } from './simulator';
import { buildingSetPhrases } from './building-sets';
import { odinPerkPhrases } from './odin-perks';
import { defencePhrases } from './defence';
import { wallPhrases } from './walls';
import { experimentPhrases } from './experiments';
import { epiloguePhrases } from './epilogue';
import { buildingWindowPhrases } from './building-window';
import { aesirPhrases } from './aesir';
import { firstStepsPhrases } from './first-steps';

// Later tables win, so shared UI terms follow the game HUD's wording.
export const koreanPhrases = [
  editorPhrases,
  catalogPhrases,
  forgePhrases,
  townPhrases,
  guidePhrases,
  combatPhrases,
  progressPhrases,
  godsPhrases,
  expeditionPhrases,
  siegeEventPhrases,
  expeditionResultPhrases,
  hudPhrases,
  settingsPhrases,
  odinPhrases,
  odinWalkPhrases,
  firstShorePhrases,
  figurePhrases,
  thoughtPhrases,
  materialPhrases,
  voicePhrases,
  worldTreePhrases,
  treeBornPhrases,
  simulatorPhrases,
  buildingSetPhrases,
  odinPerkPhrases,
  defencePhrases,
  wallPhrases,
  experimentPhrases,
  epiloguePhrases,
  buildingWindowPhrases,
  aesirPhrases,
  firstStepsPhrases,
];
export const korean = new PhraseBook(...koreanPhrases);
