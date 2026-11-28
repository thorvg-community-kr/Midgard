import { Person, Activity } from '../../engine/src/person';
import { Mood } from '../../engine/src/person-look';
export { Mood } from '../../engine/src/person-look';
import { likenessOf } from '../../engine/src/character-cast';
import { f32 } from '../../engine/src/numeric';
import { SceneNode, ShapeNode } from './paint';
import { PersonParts, personSprite } from './person-figure';
import { palette } from '../../content/src/midgard-palette';
import type { Likeness } from '../../engine/src/likeness';
/** The camera's zoom when a game opens on a desktop. */
export const usualZoom = 1.4;
import { portraitBackground, type PortraitBackdrop } from './portrait-background';
export function moodOf(p: Person): Mood {
  if (p.activity === Activity.Sleeping && !p.moving() && !p.crossingDoorway()) return Mood.Asleep;
  if (p.activity === Activity.Fighting) return Mood.Fierce;
  if (p.health < f32(0.35)) return Mood.Hurt;
  if (p.rest < f32(0.12)) return Mood.Exhausted;
  if (p.food < f32(0.2)) return Mood.Hungry;
  if (p.rest < f32(0.35)) return Mood.Tired;
  const easy = p.food > f32(0.5) && p.rest > f32(0.8);
  if (easy || p.activity === Activity.Relaxing || p.activity === Activity.Praying) return Mood.Cheerful;
  return Mood.Content;
}
export function moodName(mood: Mood): string {
  return (
    ['Content', 'Cheerful', 'Tired', 'Exhausted', 'Hungry', 'Stressed', 'Hurt', 'Asleep', 'Fierce'][mood] ??
    ''
  );
}
/** A person's portrait: the same kit figure as in the world, drawn large and framed on the head and shoulders. */
export function personPortrait(
  person: Person,
  _mood: Mood,
  width: number,
  height: number,
  backdrop: PortraitBackdrop,
  look = likenessOf(person),
): SceneNode {
  const frame = new SceneNode().add(portraitBackground(backdrop, width, height)),
    parts = new PersonParts(),
    figure = personSprite(person, parts, look),
    wear = parts.look!.headgear,
    // The widest thing on the head sets the scale: Odin's brim, a hood, or the bare head.
    span = wear === 'hat' ? 23 : wear === 'hood' || wear === 'seerCap' ? 17.5 : 15.5,
    tall = wear === 'seerCap' ? 19 : wear === 'hat' ? 18 : 15.5,
    scale = Math.min(width / span, height / tall) / parts.look!.stature,
    eye = (wear === 'seerCap' ? -17.4 : wear === 'hat' ? -16.6 : -15.2) * parts.look!.stature;
  // Nothing of the ground belongs in a portrait.
  parts.shadow?.opacity(0);
  if (parts.odin) {
    // Odin's doll is in world units: the brim is 22 wide and his eye stands 25 above his feet.
    const fit = Math.min(width / 24, height / 21);
    figure.transform([fit, 0, f32(width * 0.5 - 1.5 * fit), 0, fit, f32(height * 0.52 + 25 * fit), 0, 0, 1]);
  } else
  figure.transform([scale, 0, f32(width * 0.5 - 0.6 * scale), 0, scale, f32(height * 0.5 - eye * scale), 0, 0, 1]);
  frame.add(figure);
  const r = f32(Math.min(width, height) * f32(0.035));
  frame.clip(new ShapeNode().appendRect(0, 0, width, height, r, r));
  return new SceneNode().add(frame);
}

/**
 * The kit figure for a look being chosen: `head` frames the head alone for a slot tile, `whole` fits the whole
 * figure, `world` stands it on grass at the usual zoom so a choice is judged at the size it is played at.
 */
export function figureView(
  person: Person,
  look: Likeness,
  width: number,
  height: number,
  view: 'head' | 'whole' | 'world',
): SceneNode {
  const frame = new SceneNode(),
    parts = new PersonParts(),
    figure = personSprite(person, parts, look),
    k = parts.look!.stature;
  if (view === 'head') {
    const scale = Math.min(width, height) / 15 / k;
    parts.shadow?.opacity(0);
    figure.transform([scale, 0, f32(width / 2 - 0.3 * scale * k), 0, scale, f32(height * 0.52 + 15.6 * scale * k), 0, 0, 1]);
  } else {
    const scale = view === 'world' ? usualZoom : Math.min(height / 30, width / 26) / k;
    if (view === 'world') frame.add(new ShapeNode().appendRect(0, 0, width, height).fill(...palette.land.lit));
    figure.transform([scale, 0, f32(width * 0.46), 0, scale, f32(height * (view === 'world' ? 0.8 : 0.9)), 0, 0, 1]);
  }
  frame.add(figure);
  frame.clip(new ShapeNode().appendRect(0, 0, width, height, 3, 3));
  return new SceneNode().add(frame);
}
