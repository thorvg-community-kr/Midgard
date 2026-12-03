import type { CheckpointEntities } from './checkpoint-archive';
import type { SavedShore } from './saved-shore';
import { digest } from './save-archive';
import type { RoundBoundary } from './raid-rounds';

const utf8 = new TextEncoder();

export interface PlayerCheckpoint extends CheckpointEntities {
  format: 'GoldFantasy-round-1';
  shore: SavedShore;
  boundary?: RoundBoundary;
  state: Uint8Array;
}

/** JSON keeps the positions, kinds and named properties of every unit and building directly readable. */
export function checkpointText(checkpoint: PlayerCheckpoint): string {
  let binary = '';
  for (let start = 0; start < checkpoint.state.length; start += 8192)
    binary += String.fromCharCode(...checkpoint.state.subarray(start, start + 8192));
  const record = { ...checkpoint, state: btoa(binary) };
  const body = JSON.stringify(record);
  const checksum = digest(utf8.encode(body)).toString(16);
  return body.slice(0, -1) + ',"checksum":"' + checksum + '"}';
}

export function parseCheckpoint(text: string): PlayerCheckpoint {
  const data = JSON.parse(text);
  if (data?.format !== 'GoldFantasy-round-1' || !data.shore || typeof data.state !== 'string' ||
      !Array.isArray(data.units) || !Array.isArray(data.creatures) || !Array.isArray(data.buildings))
    throw new Error('Invalid player checkpoint');
  const checksum = data.checksum;
  delete data.checksum;
  if (digest(utf8.encode(JSON.stringify(data))).toString(16) !== checksum) throw new Error('Save checksum mismatch');
  const binary = atob(data.state);
  data.state = Uint8Array.from(binary, (c: string) => c.charCodeAt(0));
  return data;
}
