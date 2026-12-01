// The neutral giants an older save holds, as read and as the game keeps it.
import { readFileSync, readdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { it } from 'vitest';
import { loadSavedTown } from '../../apps/web/src/native/game-application';
import { decodeTown } from '../../packages/engine/src/save-game';
import { Town } from '../../packages/engine/src/town';
import { Race } from '../../packages/engine/src/person';

it('counts the giants of the saves', () => {
  const dir = 'tests/regression/fixtures';
  for (const name of readdirSync(dir).filter((n) => n.endsWith('.gz'))) {
    const text = gunzipSync(readFileSync(`${dir}/${name}`)).toString();
    let read = -1, kept = -1;
    try { read = decodeTown(text, (map) => new Town(map)).beasts.filter((m) => m.race === Race.Giant).length; } catch (e) { read = -2; }
    try { kept = loadSavedTown(text).beasts.filter((m) => m.race === Race.Giant).length; } catch (e) { kept = -2; }
    process.stderr.write(`SAVE ${name} read ${read} kept ${kept}\n`);
  }
});
