// Translated from src/game/music_director.cpp.
export enum Moment {
  Dawn,
  Dusk,
  Battle,
  Build,
}
export interface MusicLibrary {
  count(folder: string): number;
  name(folder: string, index: number): string;
  duration(track: string): number | undefined;
}
const folders = ['music/dawn/', 'music/dusk/', 'music/battle/', 'music/build/'];
const chances = [Math.fround(0.75), Math.fround(0.75), 0, Math.fround(0.45)];
/** The user, 2026-12-02: "Turn off the cheerful songs." Only these calm beds play in a game. */
export const calmTracks = new Set([
  'music/dawn/saga_world_tree',
  'music/dusk/night_moonlit_fjord',
  'music/dusk/night_quiet_night',
  'music/dusk/night_starlit_watch',
  'music/dusk/saga_dusk_wood',
]);
export class MusicDirector {
  private state: number;
  private until = -1;
  private quietUntil = 30;
  private last = [-1, -1, -1, -1];
  constructor(
    private readonly sounds: MusicLibrary,
    seed = 1,
  ) {
    this.state = (Math.imul(seed, 2654435761) + 0x9e3779b9) >>> 0;
  }
  private roll(): number {
    this.state = (Math.imul(this.state, 1664525) + 1013904223) >>> 0;
    return (this.state >>> 8) / 16777216;
  }
  playing(seconds: number): boolean {
    return seconds < this.until;
  }
  moment(moment: Moment, seconds: number): string {
    const kind = moment;
    if (kind < 0 || kind >= folders.length) return '';
    if (moment === Moment.Battle) return '';
    if (this.playing(seconds) || seconds < this.quietUntil || this.roll() >= chances[kind]) return '';
    const calm: string[] = [];
    for (let i = 0, n = this.sounds.count(folders[kind]); i < n; ++i) {
      const name = this.sounds.name(folders[kind], i);
      if (calmTracks.has(name)) calm.push(name);
    }
    const tracks = calm.length;
    if (!tracks) return '';
    let pick = Math.trunc(Math.fround(this.roll() * Math.fround(tracks))) % tracks;
    if (tracks > 1 && pick === this.last[kind]) pick = (pick + 1) % tracks;
    this.last[kind] = pick;
    const track = calm[pick];
    this.until = seconds + (this.sounds.duration(track) ?? 72);
    this.quietUntil = this.until + 100 + Math.fround(140 * this.roll());
    return track;
  }
}
