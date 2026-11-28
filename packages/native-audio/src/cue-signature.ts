// The page and the mixer on the audio thread are built apart. A sound travels between them as a number, so both
// must come from the same list of cues and lines; this names that list, and a mixer from another build is refused.
import { Cue, VoiceLine } from './sound-types';

const names = (table: object): string =>
  Object.entries(table)
    .filter(([, value]) => typeof value === 'number')
    .map(([name, value]) => `${name}=${value}`)
    .join(',');
let hash = 0x811c9dc5;
for (const char of `${names(Cue)}|${names(VoiceLine)}`) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193) >>> 0;
/** Changes whenever a cue or a voiced line is added, removed or renumbered. */
export const cueSignature = hash.toString(36);
