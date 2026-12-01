// The title's picture for now: the opening saga's first scene, Ymir asleep with his eyes shut between the frost and
// the fire, drawn and moved exactly as the saga does (`voidPanel`: its fire, its embers, the sway of his hair and
// beard, the stars), looping quietly on the frame clock behind the wordmark and the menu, the giant in the middle.
// The user, 2026-12-02: "For now, quickly change the title to the saga's Ymir giant with his eyes closed + a fire
// effect... the giant in the middle... (This is a temporary measure in case the performance optimisation doesn't
// work out.)", then "put in exactly the effect that is in the saga... the scene with the eyes closed + the effect of
// the hair and beard swaying, exactly as it is."
import type { Paint, ThorVGNamespace } from '@thorvg/webcanvas';
import { SceneNode, ShapeNode } from '../../../../packages/native-renderer/src/paint';
import { WebCanvasAdapter } from '../../../../packages/native-renderer/src/webcanvas-adapter';
import { sagaHeight, sagaWidth } from '../../../../packages/native-renderer/src/saga-panel';
import { voidPanel } from '../../../../packages/native-renderer/src/saga-creation-panels';
import { mixTone, palette } from '../../../../packages/content/src/midgard-palette';
import { sagaBeats } from './intro-saga';

export const titleBackdrop = {
  /** The live world behind the title (`title-session.ts`: the showcase town, `stillView`). Off while the giant stands
   * in for it; switched back on once trees cost little enough for the wide composition. */
  liveWorld: false,
  /** Where in the saga's first beat the scene is held: its first shot, the giant asleep with his eyes shut. */
  beat: 0.18,
  /** The board's units the screen takes in across and down at least (the board's sky reaches 2000 across). */
  view: { across: 2000, down: 1250 },
};
export class TitleGiant {
  private readonly adapter: WebCanvasAdapter;
  private readonly root = new SceneNode();
  private readonly ground = new ShapeNode();
  private readonly board = new SceneNode();
  private readonly panel = voidPanel();
  private width = -1;
  private height = -1;
  private posed = false;
  readonly paint: Paint;
  constructor(tvg: ThorVGNamespace) {
    this.adapter = new WebCanvasAdapter(tvg);
    this.board.add(this.panel.scene);
    this.root.add(this.ground).add(this.board);
    this.pose(0);
    this.paint = this.adapter.sync(this.root);
    this.adapter.collect([this.root]);
  }
  private pose(seconds: number): void {
    const { beat } = titleBackdrop;
    this.panel.pose(beat, seconds, beat * sagaBeats[0].length);
  }
  /** One frame at `seconds` of the frame clock; with reduced motion the picture holds still. */
  advance(seconds: number, width: number, height: number, still: boolean): void {
    if (!still || !this.posed) {
      this.pose(still ? 0 : seconds);
      this.posed = true;
    }
    this.place(width, height);
    this.adapter.sync(this.root);
  }
  /**
   * The giant in the middle of the screen, the foot of the board on the screen's foot, small enough that the wordmark
   * and the menu have the void round him; the ground is the board's own sky carried on past its edge.
   */
  private place(width: number, height: number): void {
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    const { across, down } = titleBackdrop.view,
      k = Math.max(width / across, height / down),
      x = width / 2 - (sagaWidth / 2) * k,
      y = height - sagaHeight * k;
    this.ground
      .reset()
      .appendRect(0, 0, width, height)
      .fillGradient({
        type: 'linear',
        coordinates: [0, y, 0, y + sagaHeight * k],
        stops: [
          { offset: 0, color: [...palette.void.shade, 255] },
          { offset: 1, color: [...mixTone(palette.void.lit, palette.sea.shade, 0.6), 255] },
        ],
      });
    this.board.transform([k, 0, x, 0, k, y, 0, 0, 1]);
  }
  dispose(): void {
    this.adapter.dispose();
  }
}
