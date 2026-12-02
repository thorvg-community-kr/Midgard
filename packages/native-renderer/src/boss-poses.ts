import { bossMotion, type BossMotion } from '../../engine/src/boss-motion';
import { clamp } from '../../engine/src/numeric';
import type { Monster } from '../../engine/src/person';
import type { RigClip } from './rig-clip';

const recovery = 0.44;
const contactDrawing = (clip: RigClip) => clip.markers.contact ?? clip.frames * 0.74;
const raisedDrawing = (clip: RigClip, contact: number) => clip.markers.raised ?? Math.max(0, contact - 5);

/** When the held wind-up gives way to the stroke, also used to begin the blade's trail. */
export function bossStrokeStart(clip: RigClip, motion: BossMotion): number {
  const contact = contactDrawing(clip);
  return motion.contact - Math.min((contact - raisedDrawing(clip, contact)) * 0.036, (motion.contact - motion.start) / 3);
}

/** An attack has a short follow-through even if its weapon hit empty ground. */
export function visibleBossMotion(beast: Monster, now: number): BossMotion | undefined {
  const motion = bossMotion(beast);
  return motion && now >= motion.start && now < motion.contact + recovery ? motion : undefined;
}

/** The final stroke runs into the engine's contact, with its own short recovery after contact. */
export function bossDrawing(clip: RigClip, motion: BossMotion, now: number): number {
  const contact = contactDrawing(clip);
  if (now >= motion.contact)
    return contact + (clip.frames - contact) * clamp((now - motion.contact) / recovery, 0, 1);
  const drawBack = raisedDrawing(clip, contact), finish = bossStrokeStart(clip, motion);
  if (now >= finish) return drawBack + (contact - drawBack) * (now - finish) / (motion.contact - finish);
  const rise = clamp((now - motion.start) / ((finish - motion.start) * 0.76), 0, 1);
  return drawBack * rise * (2 - rise);
}
