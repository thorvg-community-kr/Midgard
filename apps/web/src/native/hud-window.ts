import { EventType, Rect, rgba, type Context } from '../../../../packages/native-ui/src';
import type { AppEvent } from './application-contracts';
import type { GameAppState } from './game-app-state';
import { perkCardsKey } from './odin-perk-hud';
import { skipBossFall } from './boss-fall-moment';

export function hasHudWindow(app: GameAppState): boolean {
  return !!((app.touchMode && app.guide?.logOpen) || app.context?.inModal?.());
}

/** Draw at the root, after the HUD. The viewport and the window each absorb their own taps. */
export function windowBackdrop(c: Context, viewport: Rect, panel: Rect, id: string, first: string, close: () => void, shade = 1): void {
  c.modal(first, close);
  c.control(id + '/backdrop', viewport, e => { if (e.type === EventType.Activate) close(); }, true, false);
  c.rect(viewport, rgba(14, 12, 28, Math.round(155 * shade)));
  c.control(id, panel, undefined, true, false);
}

/** Hands an event to the open window. */
export function windowEvent(app: GameAppState, e: AppEvent): void {
  const c = app.context;
  if (e.type === 'PointerCancel') c.cancelPointer();
  else if (e.type === 'PointerDown' && e.button === 1) c.pointerDown(e.x, e.y);
  else if (e.type === 'PointerMove') c.pointerMove(e.x, e.y);
  else if (e.type === 'PointerUp' && e.button === 1) {
    c.pointerUp(e.x, e.y);
    if (e.pointerType === 'touch') {
      c.setPointerPosition(-1, -1);
      if (!c.textFocused()) c.focus('');
    }
  } else if (e.type === 'Wheel') c.wheel(e.delta);
  else if (e.type === 'KeyDown') {
    if (perkCardsKey(app, e.text)) return;
    if (e.text === 'escape' && skipBossFall(app)) return;
    if (e.text === 'f1' && app.guide.logOpen) app.guide.logOpen = false;
    else c.key(e.key, e.shift);
  } else if (e.type === 'Text') c.textInput(e.text);
}
