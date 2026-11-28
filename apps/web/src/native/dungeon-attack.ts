import { dungeonAttackProblem, targetedDungeon } from '../../../../packages/engine/src/dungeon-siege';
import { equippedItem } from '../../../../packages/engine/src/equipment';
import { canControl } from '../../../../packages/engine/src/faction';
import { Activity } from '../../../../packages/engine/src/person';
import { skillOfCalling } from '../../../../packages/engine/src/skill-catalog';
import type { Town } from '../../../../packages/engine/src/town';
import { Cue, Sound } from '../../../../packages/native-audio/src/sound-types';
import type { GameAppState } from './game-app-state';

type AttackApp = Pick<GameAppState, 'town' | 'status' | 'cues'>;

/** Fighters and armed settlers answer first. Other settlers can go if none of those can reach the dungeon. */
function settlementAttackers(town: Town, gate: number): number[][] {
  const fighters: number[] = [], settlers: number[] = [];
  for (const p of town.people()) {
    if (!canControl(p, town.controlFaction) || p.woundDays > 0 || p.activity === Activity.Expedition || town.inRealm(p.position)) continue;
    const target = targetedDungeon(p);
    if (target >= 0 && target !== gate) continue;
    if (skillOfCalling(p.calling, 0) || equippedItem(p, 'weapon')?.category === 'weapon') fighters.push(p.id);
    else settlers.push(p.id);
  }
  return [fighters, settlers];
}

/** The quest's button: the settlement's fighters march on the dungeon by an ordinary order. */
export function attackDungeon(app: AttackApp, gate: number): boolean {
  const town = app.town, problem = dungeonAttackProblem(town, gate);
  if (problem) {
    app.status = problem;
    return false;
  }
  const groups = settlementAttackers(town, gate);
  for (const ids of groups) {
    if (!ids.length || !town.orderAttackDungeon(ids, gate)) continue;
    app.status = '';
    if (app.cues.length < 32) app.cues.push(new Sound(Cue.Order));
    return true;
  }
  app.status = groups.some(ids => ids.length > 0) ? 'No path to the dungeon' : 'No settler is available to attack.';
  return false;
}
