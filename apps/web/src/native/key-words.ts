// The one rule for showing keys: with a mouse and keyboard a control or a sentence names its key; on a touch screen no
// key is shown anywhere (the user, 2026-11-30: "On mobile the shortcut keys don't need to show.").

/** Whether keys are shown: only when the game is played with a mouse and keyboard. */
export const keysShown = (app: { touchMode: boolean }): boolean => !app.touchMode;
/** A word with its key in brackets ("Build (B)"); on touch the word alone. */
export const withKey = (app: { touchMode: boolean }, word: string, key: string): string =>
  keysShown(app) ? `${word} (${key})` : word;
/** Of two wordings, the one that names keys with a keyboard, the other on touch. */
export const keyedOr = <T>(app: { touchMode: boolean }, keyed: T, touch: T): T => (keysShown(app) ? keyed : touch);
