// Odin's dials, set live from the settings window (the user, 2026-11-29: difficulty belongs to the settings, set by
// multipliers). Transient and never saved. A mana dial left undefined is the game's own number (`manaRules`); the level
// pace is a multiplier on how fast Odin gains levels: each level asks for its experience divided by it.
export interface OdinDials {
  giveLife: number | undefined;
  perKill: number | undefined;
  most: number | undefined;
  perSecond: number | undefined;
  levels: number;
}
export const odinDialDefaults: Readonly<OdinDials> = Object.freeze({
  giveLife: undefined,
  perKill: undefined,
  most: undefined,
  perSecond: undefined,
  levels: 1,
});
let dials: Readonly<OdinDials> = odinDialDefaults;
export const odinDials = (): Readonly<OdinDials> => dials;
export function setOdinDials(change: Partial<OdinDials>): void {
  dials = Object.freeze({ ...dials, ...change });
}
export function resetOdinDials(): void {
  dials = odinDialDefaults;
}
