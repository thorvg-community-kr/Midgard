// The brood's moments: a monster's small fall, a den's collapse and a monster of the thought's end. Offsets are screen pixels from the ground point of the cue.
import { Tier } from './combat-depth';
import { inTier, shards, tone, waveFronts, type Look } from './combat-paint';

/** A monster's fall: a low puff and a few dark chips on the ground. The body itself is the rig's. */
export function killBurst(seed: number): Look {
  return [
    { recipe: 'dust', seed, x: 0, y: 0, tones: [tone.brown], change: { speed: 2, life: 0.4, end: 1.35, size: 4.9 } },
    {
      recipe: 'dust-light', seed: seed + 1, x: 1.5, y: -1, tones: [tone.sand], delay: 0.03,
      change: { speed: 3, life: 0.34, end: 1.3, size: 3.45, delay: 0 },
    },
    ...shards(seed, 3, -Math.PI / 2, 2.8, 10, [tone.ink, tone.ochre, tone.ink]).map((p) => ({ ...p, change: { ...p.change, gravity: 12 } })),
  ];
}

/** A den caving in: its mound sinks into heavy dust while rocks and shards fly. Clearly bigger than a kill. */
export function denCollapse(seed: number): Look {
  const out: Look = [];
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 11,
      side = Math.abs(i - 1),
      way = Math.atan2(-16 + side * 6, (i - 1) * 12 || 1e-6),
      reach = Math.hypot((i - 1) * 12, 16 - side * 6);
    out.push(
      {
        recipe: 'dust', seed: seed + i, x, y: 1, angle: way, tones: [tone.brown], delay: 0.05 + i * 0.03,
        change: { speed: reach, life: 1, end: 1.4, size: 13 - side * 3 },
      },
      {
        recipe: 'dust-light', seed: seed + i + 9, x: x + 3, y: -4, angle: way, tones: [tone.sand], delay: 0.09 + i * 0.03,
        change: { speed: reach + 4, life: 0.9, end: 1.35, size: 8, delay: 0 },
      },
    );
  }
  out.push(
    {
      recipe: 'rock', seed: seed + 40, x: 0, y: -4, tones: [tone.sand, tone.brown, tone.brown],
      change: { count: 9, size: [3.4, 6.4], speed: [34, 40], spread: 2.6, gravity: 46, life: 0.8, end: 0.55, scatter: [7, 0], stagger: 0.012 },
    },
    ...shards(seed, 5, -Math.PI / 2, 2.4, 22, [tone.ochre, tone.rust, tone.ochre]),
    ...inTier(Tier.Ground, waveFronts(seed, 34, 17, [0.6, 1], 4, 3.4, tone.brown, tone.sand, 0.1, 0.5)),
  );
  return out;
}

/**
 * A monster of the thought ends in a crowd fight: its void body breaks into faceted pieces with rime on their
 * tops that fly up, bounce and lie a moment as marks, a puff of rime rises, rime motes drift up and wink out, and a
 * patch of ash with rime on it and two shards stays on the ground a while. `height` is the monster's height in pixels; a guardian's end is the same three times as large.
 */
export function thoughtDeath(seed: number, height: number, guardian = false): Look {
  const scale = guardian ? 3 : 1;
  return [
    { recipe: 'death-piece', seed, x: 0, y: -height * 0.45, change: guardian ? { count: 12, speed: [90, 140], size: [3, 4.5] } : undefined },
    { recipe: 'death-puff', seed: seed + 1, x: 0, y: -height * 0.4, change: guardian ? { size: [9, 12], speed: [18, 26] } : undefined },
    { recipe: 'death-mote', seed: seed + 4, x: 0, y: -height * 0.5, delay: 0.1 },
    { recipe: 'death-mark', seed: seed + 2, x: 0, y: 0, tier: Tier.Ground, change: { size: [6.5 * scale, 8 * scale] } },
    { recipe: 'death-mark-shard', seed: seed + 3, x: 0, y: 0, tier: Tier.Ground, change: { scatter: [5 * scale, 2.5 * scale] } },
  ];
}
