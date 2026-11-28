import { ButtonStyle, Rect, button, frame, textField } from '../../../../packages/native-ui/src';
import type { Likeness } from '../../../../packages/engine/src/likeness';
import { kitChoice } from '../../../../packages/engine/src/figure-look';
import { figureView } from '../../../../packages/native-renderer/src/person-portrait';
import {
  renderLookPicker,
  type FigureView,
  type LookPickerHost,
} from '../../../../packages/native-editors/src/look-picker';
import type { GameAppState } from './game-app-state';
import { hudPaint } from './hud-paint';
import type { ResidentDraft } from './resident-draft';

export interface ResidentCreationView {
  draft: ResidentDraft;
}

/** Draws the kit figure of the draft wearing `look`: the picker's tiles and the two previews all come from here. */
function figureHost(app: GameAppState, draft: ResidentDraft): LookPickerHost {
  const c = app.context,
    p = draft.person;
  return {
    figure(id: string, r: Rect, look: Likeness, view: FigureView): void {
      c.paint(JSON.stringify([id, view, r.w, r.h, p.calling, kitChoice(look), p.customLook?.bodyHeight]), () => {
        const paint = hudPaint(c, figureView(p, look, r.w, r.h, view));
        paint.translate(r.x, r.y);
        return paint;
      });
    },
  };
}

function identityPanel(app: GameAppState, view: ResidentCreationView, area: Rect, beside: boolean, host: LookPickerHost): void {
  const c = app.context,
    t = app.theme,
    draft = view.draft;
  const gap = 6,
    controlH = Math.min(38, beside ? (area.h - 76) / 3 : (area.h - 2 * gap) / 3);
  const controlsH = controlH * 3 + 2 * gap;
  const side = beside ? Math.min(area.w, area.h - controlsH - 10, 225) : Math.min(area.w * 0.37, area.h, 150);
  const picture = beside
    ? new Rect(area.x + (area.w - side) / 2, area.y + (area.h - side - controlsH - 10) / 2, side, side)
    : new Rect(area.x, area.y + (area.h - side) / 2, side, side);
  // The figure large, and in its corner the same figure at the size it is played at.
  const world = new Rect(picture.x + picture.w - 58, picture.y + picture.h - 62, 54, 58),
    large = new Rect(picture.x, picture.y, picture.w, picture.h);
  frame(c, picture);
  host.figure('prayer-figure', large.inset(2), draft.look(), 'whole');
  host.figure('prayer-figure-world', world, draft.look(), 'world');
  c.text(new Rect(picture.x + 6, picture.y + 4, picture.w - 12, 14), 'In the world, lower right', t.muted, 10);
  const x = beside ? area.x : picture.x + side + 12;

  const y = beside ? picture.y + side + 10 : area.y + (area.h - controlsH) / 2;
  const w = area.x + area.w - x,
    labelW = Math.min(43, w * 0.25);
  c.text(new Rect(x, y, labelW - 2, controlH), 'Name', t.text, 12, true);
  c.verbatim(
    () =>
      textField(
        c,
        'prayer-name',
        new Rect(x + labelW, y, w - labelW, controlH),
        draft.name,
        'Name',
        true,
        undefined,
        undefined,
        { fontSize: 13 },
      ),
    !!draft.name.value,
  );
  button(
    c,
    'prayer-name-random',
    new Rect(x, y + controlH + gap, w, controlH),
    'Random name',
    () => draft.randomName(),
    ButtonStyle.Quiet,
    true,
    undefined,
    false,
    { fontSize: 12 },
  );
  button(
    c,
    'prayer-look-random',
    new Rect(x, y + 2 * (controlH + gap), w, controlH),
    'Random appearance',
    () => draft.randomLook(),
    ButtonStyle.Default,
    true,
    undefined,
    false,
    { fontSize: 12 },
  );
}

export function renderResidentCreation(app: GameAppState, view: ResidentCreationView, body: Rect): void {
  const draft = view.draft,
    host = figureHost(app, draft);
  const beside = body.w >= 540,
    leftW = Math.min(242, body.w * 0.31);
  const topH = Math.min(153, body.h * 0.32);
  const identity = beside ? new Rect(body.x, body.y, leftW, body.h) : new Rect(body.x, body.y, body.w, topH);
  identityPanel(app, view, identity, beside, host);
  const form = beside
    ? new Rect(body.x + leftW + 19, body.y + 4, body.w - leftW - 19, body.h - 8)
    : new Rect(body.x, body.y + topH + 12, body.w, body.h - topH - 12);
  renderLookPicker(
    app.context,
    'prayer',
    { calling: draft.person.calling, look: draft.look(), set: (look) => draft.setLook(look) },
    host,
    form,
  );
}
