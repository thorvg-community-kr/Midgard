// The first-time cards for Odin's own skills: each is told once, when his level opens it.
import { odinSkillViews, type OdinSkillId } from '../../../../packages/engine/src/odin-skills';
import type { GuideMoment, Line } from './guide-moments';

const cards: readonly { id: OdinSkillId; key: string; title: string; text: readonly Line[] }[] = [
  {
    id: 'gungnir',
    key: 'odin-gungnir',
    title: 'Gungnir',
    text: [
      'Odin can now throw his spear. It flies straight, strikes every enemy on its way and comes back to his hand.',
      'Press 1, or its tile on the dock, and point where it should fly. Line the enemies up first.',
    ],
  },
  {
    id: 'call',
    key: 'odin-call',
    title: "The Allfather's Call",
    text: [
      'Odin can now call to the tree children near him. For a short while they strike harder and quicker, and those of his band who fell behind run to him.',
      'Press 2, or its tile on the dock, when the fight is joined. It takes long to come back.',
    ],
  },
  {
    id: 'roots',
    key: 'odin-roots',
    title: 'Roots',
    text: [
      'Odin can now call roots out of the ground. They hold a cluster of enemies where it stands for a few seconds; it can still bite whoever stands beside it.',
      'Press 3, or its tile on the dock, and point at the cluster. A guardian breaks free sooner.',
    ],
  },
];
/** A first deed, told on a plain card at the edge of the play area: the skill is on the dock, not in the world. */
export const odinSkillMoments: GuideMoment[] = cards.map(({ id, key, title, text }) => ({
  key,
  title,
  card: true,
  text: () => text,
  spot: (scan) => (odinSkillViews(scan.town).some((view) => view.id === id && !view.locked) ? { at: null } : null),
  met: () => false,
}));
