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
import { offeringPhrases } from './offering';
import { progressPhrases } from './progress';
import { settingsPhrases } from './settings';
import { townPhrases } from './town';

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
  offeringPhrases,
  expeditionPhrases,
  siegeEventPhrases,
  expeditionResultPhrases,
  hudPhrases,
  settingsPhrases,
  odinPhrases,
];
export const korean = new PhraseBook(...koreanPhrases);
