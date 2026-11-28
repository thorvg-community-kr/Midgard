import type { Paint } from '@thorvg/webcanvas';
import {
  Person,
  PortraitEyeForm,
  applyCharacter,
  baldHairAsset,
  characterAssetGender,
  characterAssetGroup,
  characterAssetReady,
  characterPreset,
  clamp,
  decodeCharacter,
  encodeCharacter,
  eyeAssetName,
  eyeReferenceCount,
  faceBaseCount,
  faceBaseName,
  f32 as f,
  hairAssetCount,
  hairAssetName,
  maxPresetBytes,
  randomCharacterReference,
  refreshShades,
  resolveCharacterAssets,
  useCharacterReference,
  validCharacter,
  type Appearance,
  type CharacterPreset,
  type Point,
  type Rgb,
} from '../../engine/src';
import { copyNative } from '../../engine/src/native-copy';
import { castMember, likenessOfAppearance, setResidentLikeness } from '../../engine/src/character-cast';
import { kitChoice } from '../../engine/src/figure-look';
import { renderLookPicker, type FigureView, type LookPickerHost } from './look-picker';
import type { Likeness } from '../../engine/src/likeness';
import { Align, ButtonStyle, Context, EventType, Icon, Rect, TextInput, rgba, textField } from '../../native-ui/src';
import { characterButton, characterChoice, characterColor, characterSlider } from './character-controls';
import { utf8Bytes, type DocumentFiles } from './documents';

export interface PortraitBackdrop {
  ground: Rgb;
  left: Rgb;
  right: Rgb;
  distant: Rgb;
}
export interface CharacterPlacement {
  scale: number;
  origin: Point;
}
export interface CharacterPreviewRenderer {
  backdrop(): PortraitBackdrop;
  portrait(person: Person, width: number, height: number, backdrop: PortraitBackdrop, look: Likeness): Paint;
  /** The kit figure wearing `look`, framed as the picker asks. */
  figure(person: Person, look: Likeness, width: number, height: number, view: FigureView): Paint;
  portraitPlacement(look: Appearance, width: number, height: number): CharacterPlacement;
  hairFitAnchors(look: Appearance): readonly { source: Point; target: Point }[];
}
/** Native authoring UI and preset history. */
export class CharacterEditor {
  private readonly original: Person;
  private readonly originalLookKey: string;
  private preset: CharacterPreset;
  private name: TextInput;
  private path: TextInput;
  private past: CharacterPreset[] = [];
  private future: CharacterPreset[] = [];
  private backdrop: PortraitBackdrop;
  private showFitGuides = false;
  private category = 0;
  private colorTarget = 0;
  private faceRegion = 0;
  private eyeRegion = 0;
  private hairGroup = 0;
  private genderFilter = 0;
  private compare = false;
  private failed = false;
  private feedback = '';
  private compactTab: 'preview' | 'customize' | 'presets' = 'preview';
  private controlsOffset = 0;
  constructor(
    person: Person,
    private readonly renderer: CharacterPreviewRenderer,
    private readonly files: DocumentFiles,
    directory = 'characters',
  ) {
    this.original = copyNative(person);
    this.preset = characterPreset(person);
    this.originalLookKey = JSON.stringify(likenessOfAppearance(this.preset.look));
    this.name = new TextInput(this.preset.name, utf8Bytes(this.preset.name));
    this.hairGroup = characterAssetGroup(this.preset.look.hairAsset);
    const filename = directory.replace(/\/$/, '') + '/character-' + person.id + '.character';
    this.path = new TextInput(filename, utf8Bytes(filename));
    this.backdrop = renderer.backdrop();
  }
  current(): CharacterPreset {
    const value = structuredClone(this.preset);
    value.name = this.name.value;
    return value;
  }
  changed(): boolean {
    return encodeCharacter(this.current()) !== encodeCharacter(characterPreset(this.original));
  }
  personId(): number {
    return this.original.id;
  }
  message(): string {
    return this.feedback;
  }
  setBackdrop(value: PortraitBackdrop): void {
    this.backdrop = structuredClone(value);
  }
  setPresetPath(value: string): void {
    this.path = new TextInput(value, utf8Bytes(value));
  }
  private remember(): void {
    const value = this.current();
    if (!this.past.length || encodeCharacter(this.past[this.past.length - 1]) !== encodeCharacter(value))
      this.past.push(value);
    if (this.past.length > 64) this.past.shift();
    this.future = [];
    this.feedback = '';
  }
  private restore(value: CharacterPreset): void {
    this.preset = structuredClone(value);
    resolveCharacterAssets(this.preset.look);
    this.name = new TextInput(value.name, utf8Bytes(value.name));
    this.hairGroup = characterAssetGroup(this.preset.look.hairAsset);
  }
  setPreset(value: CharacterPreset): void {
    if (!validCharacter(value)) return;
    this.remember();
    this.restore(value);
  }
  /** Takes the next whole cast member: a look is never a roll of independent features. */
  randomize(): void {
    this.remember();
    this.preset.seed = (Math.imul(this.preset.seed, 1664525) + 1013904223) >>> 0;
    setResidentLikeness(this.preset.look, castMember(this.preset.seed));
    refreshShades(this.preset.look);
  }
  reset(): void {
    this.remember();
    this.restore(characterPreset(this.original));
  }
  undo(): void {
    if (!this.past.length) return;
    this.future.push(this.current());
    this.restore(this.past.pop()!);
    this.feedback = '';
  }
  redo(): void {
    if (!this.future.length) return;
    this.past.push(this.current());
    this.restore(this.future.pop()!);
    this.feedback = '';
  }
  async save(): Promise<boolean> {
    try {
      const current = this.current();
      if (!validCharacter(current)) throw new Error('Enter a name of 1 to 96 bytes.');
      if (!this.path.value) throw new Error('Enter a preset file path.');
      await this.files.write(this.path.value, encodeCharacter(current), maxPresetBytes);
      this.failed = false;
      this.feedback = 'Preset saved.';
      return true;
    } catch (error) {
      this.failed = true;
      this.feedback = error instanceof Error ? error.message : String(error);
      return false;
    }
  }
  async load(): Promise<boolean> {
    try {
      const value = decodeCharacter(await this.files.read(this.path.value, maxPresetBytes));
      this.failed = false;
      this.setPreset(value);
      this.feedback = 'Preset loaded. Apply to use it in the game.';
      return true;
    } catch (error) {
      this.failed = true;
      this.feedback = error instanceof Error ? error.message : String(error);
      return false;
    }
  }
  private look(): Likeness {
    return likenessOfAppearance(this.preset.look);
  }
  private setLook(look: Likeness): void {
    this.remember();
    setResidentLikeness(this.preset.look, look);
    this.preset.look.hairEnd = { ...this.preset.look.hair };
    refreshShades(this.preset.look);
  }
  /**
   * The Studio is the same picker as the resident creator, over a person who already lives: kit parts by slot
   * and dyes by material name, the figure large and at the size it is played at.
   */
  render(c: Context, viewport: Rect, close: (apply: boolean) => void): void {
    if (this.name.value !== this.preset.name) {
      this.remember();
      this.preset.name = this.name.value;
    }
    const t = c.theme();
    c.rect(viewport, rgba(t.background.r, t.background.g, t.background.b, 225));
    const compact = viewport.w < 720 || viewport.h < 520;
    c.modal('studio-name', () => close(false));
    c.control('studio-backdrop', viewport, () => {}, true, false);
    const panel = viewport.inset(compact ? 6 : 16),
      pad = compact ? 8 : 18,
      inner = panel.inset(pad);
    c.rect(panel, rgba(t.surface.r, t.surface.g, t.surface.b, 255), t.radius, t.border);
    const person = copyNative(this.original);
    applyCharacter(person, this.current());
    const host: LookPickerHost = {
      figure: (id, r, look, view) => {
        c.paint(JSON.stringify([id, view, r.w, r.h, person.calling, kitChoice(look), this.preset.look.bodyHeight]), () => {
          const paint = this.renderer.figure(person, look, r.w, r.h, view);
          paint.translate(r.x, r.y);
          return paint;
        });
      },
    };
    const headH = compact ? 30 : 44,
      footH = 40,
      valid = validCharacter(this.current());
    c.text(new Rect(inner.x, inner.y, inner.w * 0.5, headH - 8), 'Character Studio', t.text, compact ? 16 : 22, true);
    c.text(
      new Rect(inner.x + inner.w * 0.5, inner.y, inner.w * 0.5, headH - 8),
      !valid ? 'Enter a name of 1 to 96 bytes.' : this.feedback || (this.changed() ? 'Unapplied changes' : 'Editing ' + this.original.name),
      !valid || this.failed ? t.danger : t.muted,
      12,
      false,
      Align.End,
    );
    const body = new Rect(inner.x, inner.y + headH, inner.w, inner.h - headH - footH - 8),
      // Wide: the figure beside the picker. Narrow: the figure in a strip above it.
      beside = !compact,
      side = beside ? Math.min(260, body.w * 0.32, body.h - 90) : Math.min(body.h * 0.3, 132),
      picture = new Rect(body.x, body.y, side, side),
      world = new Rect(picture.x + picture.w - 58, picture.y + picture.h - 62, 54, 58);
    c.rect(picture, t.background, t.radius, t.border);
    host.figure('studio-figure', picture.inset(2), this.look(), 'whole');
    host.figure('studio-figure-world', world, this.look(), 'world');
    c.text(new Rect(picture.x + 6, picture.y + 4, picture.w - 12, 14), 'In the world, lower right', t.muted, 10);
    const nameAt = beside
      ? new Rect(body.x, picture.y + side + 10, side, 34)
      : new Rect(picture.x + side + 10, body.y, body.w - side - 10, 34);
    textField(c, 'studio-name', nameAt, this.name, 'Character name');
    characterButton(
      c,
      'studio-random',
      beside ? new Rect(body.x, nameAt.y + 40, side, 32) : new Rect(nameAt.x, body.y + 40, nameAt.w, 32),
      'Random appearance',
      () => this.randomize(),
    );
    const form = beside
      ? new Rect(body.x + side + 20, body.y, body.w - side - 20, body.h)
      : new Rect(body.x, body.y + side + 10, body.w, body.h - side - 10);
    renderLookPicker(c, 'studio', { calling: this.preset.calling, look: this.look(), set: (look) => this.setLook(look) }, host, form);
    const y = inner.y + inner.h - footH + 4,
      w = Math.min(120, (inner.w - 4 * 6) / 5),
      at = (i: number) => new Rect(inner.x + inner.w - (5 - i) * (w + 6) + 6, y, w, 32);
    characterButton(c, 'studio-undo', at(0), 'Undo', () => this.undo(), ButtonStyle.Quiet, !!this.past.length);
    characterButton(c, 'studio-redo', at(1), 'Redo', () => this.redo(), ButtonStyle.Quiet, !!this.future.length);
    characterButton(c, 'studio-reset', at(2), 'Reset', () => this.reset(), ButtonStyle.Quiet, this.changed());
    characterButton(c, 'studio-cancel', at(3), 'Cancel', () => close(false), ButtonStyle.Quiet);
    characterButton(c, 'studio-apply', at(4), 'Apply', () => close(true), ButtonStyle.Primary, valid);
  }
}
