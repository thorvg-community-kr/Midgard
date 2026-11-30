// The best run, kept in this browser and never in a save: the longest Odin held and the most enemies felled in one
// run. The user asked on 2026-11-30 to "improve this game recursively to make it more fun"; a game of holding "for as
// long as you can" wants a mark to beat. It is shown small under the run's tally, on the sheet that ends a run (with
// "New best" when one was beaten) and on the title.
const storageKey = 'midgard.best';

export interface BestRun {
  /** Seconds held. */
  held: number;
  felled: number;
}
/** The best as last read or kept: read from storage once, since the tally asks every frame. */
let known: BestRun | null | undefined;
export function bestRun(): BestRun | null {
  if (known === undefined) known = storedBest();
  return known;
}
function storedBest(): BestRun | null {
  try {
    const saved: unknown = JSON.parse(globalThis.localStorage?.getItem(storageKey) ?? 'null');
    if (!saved || typeof saved !== 'object') return null;
    const { held, felled } = saved as Record<string, unknown>;
    if (typeof held !== 'number' || typeof felled !== 'number' || !Number.isFinite(held) || !Number.isFinite(felled)) return null;
    return { held: Math.max(0, held), felled: Math.max(0, felled) };
  } catch {
    return null;
  }
}
/** What a run that has ended beat. */
export interface RunBeaten {
  held: boolean;
  felled: boolean;
}
/**
 * Keeps a run that has ended where it beats the best, and says what it beat. The time and the count are each kept at
 * their best on their own. The first run ever kept beats nothing, since there was no mark to beat.
 */
export function keepRun(held: number, felled: number): RunBeaten {
  const best = bestRun(),
    beaten = { held: !!best && held > best.held, felled: !!best && felled > best.felled },
    kept = { held: Math.max(held, best?.held ?? 0), felled: Math.max(felled, best?.felled ?? 0) };
  known = kept;
  try {
    globalThis.localStorage?.setItem(storageKey, JSON.stringify(kept));
  } catch {
    // Without storage the run is simply not remembered.
  }
  return beaten;
}
