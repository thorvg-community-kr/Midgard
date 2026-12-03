import { FrameStyle, Theme, rgba } from '../../../../packages/native-ui/src';
import { reducedMotionPreferred } from './motion-preference';
import { palette, mixTone } from '../../../../packages/content/src/midgard-palette';
export { reducedMotionPreferred } from './motion-preference';

/**
 * The interface is cut from the same flat planes as the world: dusk-indigo boards with a thickness, lit from
 * above, gilt for trim and what matters, limewash for writing, all from the one palette. No outline, gradient or glow.
 */
export function gameTheme(): Theme {
  const t = Theme.dark(),
    tone = (color: readonly [number, number, number], alpha = 255) => rgba(color[0], color[1], color[2], alpha),
    { hudBoard, hudWell, hudPaper, ink, gilt, limewash } = palette;
  t.background = tone(hudWell.shade);
  t.surface = tone(hudBoard.shade);
  t.raised = tone(hudBoard.lit);
  t.well = tone(hudWell.lit);
  t.border = tone(gilt.shade, 150);
  t.text = tone(limewash.lit);
  t.muted = tone(mixTone(limewash.shade, limewash.lit, 0.17));
  t.accent = tone(gilt.lit);
  t.accentText = tone(ink.lit);
  t.selection = tone(mixTone(hudBoard.lit, palette.heather.shade, 0.5));
  t.danger = tone(mixTone(palette.madder.lit, palette.fire.lit, 0.5));
  t.success = tone(mixTone(palette.moss.lit, palette.land.lit, 0.5));
  t.light = tone(mixTone(limewash.lit, [255, 255, 255], 0.3));
  t.dusk = tone(hudWell.shade);
  t.shadow = tone(hudWell.shade, 96);
  t.paper = tone(hudPaper.lit);
  t.ink = tone(ink.lit);
  t.inkMuted = tone(ink.shade);
  t.inkAccent = tone(mixTone(palette.madder.shade, palette.bronze.shade, 0.5));
  t.inkDanger = tone(palette.bannerRed.shade);
  t.radius = 3;
  t.font = 'AlegreyaSans-Medium';
  t.boldFont = 'AlegreyaSans-ExtraBold';
  t.titleFont = 'Cinzel-Bold';
  t.titleFrom = 14;
  t.fontScale = 1.14;
  t.frameStyle = FrameStyle.Carved;
  t.reducedMotion = reducedMotionPreferred();
  return t;
}
