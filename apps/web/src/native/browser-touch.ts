import { emptyEvent, type AppEvent, type Point } from './application-contracts';

/**
 * Own a whole touch sequence, so a pinch never finishes as a stray click or road. A first finger the game claims as
 * Odin's joystick is kept apart: its moves go out marked `stick`, and a second finger set down on the interface beside
 * it works the interface as the one pointer, so one thumb walks Odin while the other presses the arc.
 */
export class BrowserTouch {
  private readonly fingers = new Map<number, Point>();
  private multiple = false;
  private previous: { center: Point; distance: number } | null = null;
  private stick: number | null = null;
  private beside: number | null = null;
  constructor(private readonly dispatch: (event: AppEvent) => void) {}
  private sample() {
    const [a, b] = this.fingers.values();
    return a && b
      ? {
          center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
          distance: Math.hypot(b.x - a.x, b.y - a.y),
        }
      : null;
  }
  cancel(): void {
    this.fingers.clear();
    this.multiple = false;
    this.previous = null;
    this.stick = this.beside = null;
  }
  private send(type: AppEvent['type'], at: Point, finger?: AppEvent['finger']): AppEvent {
    const event: AppEvent = { ...emptyEvent(type), x: at.x, y: at.y, pointerType: 'touch' };
    if (finger) event.finger = finger;
    this.dispatch(event);
    return event;
  }
  /** With a finger held as the stick: true when the event was the stick's or the finger beside it. */
  private apart(type: 'PointerDown' | 'PointerMove' | 'PointerUp', id: number, at: Point): boolean {
    if (this.stick === null || this.multiple) return false;
    if (id === this.stick) {
      if (type === 'PointerDown') return true;
      if (type === 'PointerUp') {
        this.fingers.delete(id);
        this.stick = this.beside = null;
      } else this.fingers.set(id, at);
      this.send(type, at, 'stick');
      return true;
    }
    if (type === 'PointerDown') {
      // A third finger is not followed.
      if (this.beside !== null) return true;
      this.fingers.set(id, at);
      if (this.send(type, at, 'beside').claim === 'beside') {
        this.beside = id;
        return true;
      }
      // Not on the interface: the two fingers pinch, as they would without a stick.
      this.stick = null;
      this.multiple = true;
      this.dispatch({ ...emptyEvent('PointerCancel'), pointerType: 'touch' });
      this.previous = this.sample();
      return true;
    }
    if (id !== this.beside) return true;
    if (type === 'PointerUp') {
      this.fingers.delete(id);
      this.beside = null;
    } else this.fingers.set(id, at);
    this.send(type, at);
    return true;
  }
  event(type: 'PointerDown' | 'PointerMove' | 'PointerUp' | 'PointerCancel', id: number, at: Point): void {
    if (type === 'PointerCancel') {
      this.cancel();
      this.dispatch({ ...emptyEvent(type), pointerType: 'touch' });
      return;
    }
    if (this.apart(type, id, at)) return;
    if (type === 'PointerDown') {
      this.fingers.set(id, at);
      if (this.fingers.size > 1) {
        if (!this.multiple) this.dispatch({ ...emptyEvent('PointerCancel'), pointerType: 'touch' });
        this.multiple = true;
        this.previous = this.sample();
        return;
      }
    } else if (!this.fingers.has(id)) return;
    else if (type === 'PointerUp') {
      this.fingers.delete(id);
      if (this.multiple) {
        this.previous = this.sample();
        if (!this.fingers.size) this.cancel();
        return;
      }
    } else this.fingers.set(id, at);
    if (this.multiple) {
      const next = this.sample(),
        before = this.previous;
      if (next && before)
        this.dispatch({
          ...emptyEvent('Gesture'),
          x: next.center.x,
          y: next.center.y,
          pointerType: 'touch',
          gesture: {
            dx: next.center.x - before.center.x,
            dy: next.center.y - before.center.y,
            scale: before.distance > 4 && next.distance > 4 ? next.distance / before.distance : 1,
          },
        });
      this.previous = next;
      return;
    }
    if (this.send(type, at).claim === 'stick' && type === 'PointerDown') this.stick = id;
  }
}
