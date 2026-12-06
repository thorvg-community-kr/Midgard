// One frame of combat presentation, in drawing order: ground marks, bars, contact effects (their
// particles and the crowd's chips are drawn with every other particle, `particles/particle-draw.ts`), text.
import { updateFoeSkillFx } from './foe-skill-fx';
import type { Town } from '../../engine/src/town';
import { updateCombatEffects } from './combat-effects';
import { combatLayers } from './combat-paint';
import { updateCombatText } from './combat-text';
import { updateGroundTelegraphs } from './ground-telegraphs';
import { showAfflictions } from './boss-strikes';
import { updateBossHeld } from './boss-held';
import { updateBossWrecks } from './boss-wreck-fx';
import { updateGiantCryLook } from './giant-cry-look';
import { updateOdinSkillFx } from './odin-skill-fx';
import { updateAesir } from './world-aesir';
import { updateKindSkillFx } from './kind-skill-fx';
import { updateShotsInFlight } from './shots-in-flight';
import { updateUnitBars } from './unit-bars';
import { updateUnitDeeds } from './unit-deeds-look';
import type { WorldRendererState } from './world-renderer-state';

export { viewTrauma, worldShake } from './combat-effects';

export function updateCombatPresentation(
  s: WorldRendererState,
  town: Town,
  selected: readonly number[],
): void {
  combatLayers(s);
  updateGroundTelegraphs(s, town);
  showAfflictions(s, town);
  updateBossHeld(s, town);
  updateBossWrecks(s, town);
  updateGiantCryLook(s, town);
  updateUnitBars(s, town, selected);
  updateUnitDeeds(s, town);
  updateShotsInFlight(s, town);
  updateCombatEffects(s, town);
  updateOdinSkillFx(s, town);
  updateAesir(s, town);
  updateKindSkillFx(s, town);
  updateFoeSkillFx(s, town);
  updateCombatText(s, town);
}
