// Translated from src/game/scene_application.cpp in the pinned native reference.
import { heldWords, tallyRoom } from './run-tally';
import { bestRun } from './best-run';
import type { Scene, ThorVGNamespace } from '@thorvg/webcanvas';
import { Align, ButtonStyle, Context, EventType, Key, Rect, Theme, board, button, loadKoreanFont, scrollArea, slab, tag, tone, well, type Color, type NativeFontMetrics, type ScrollState } from '../../../../packages/native-ui/src/index';
import { wrapText } from './game-combat-hud';
import { locale, locales, setLocale, storeLocale, type Locale } from '../../../../packages/localization/src/index';
import {
  emptyEvent,
  type AppEvent,
  type Application,
  type Camera,
  type LaunchOptions,
  type NativeSound,
  type Point,
  type Preview,
  type Property,
  type SceneId,
  type SceneServices,
} from './application-contracts';

import { Cue, Sound } from '../../../../packages/native-audio/src/sound-types';
import { gameTheme, reducedMotionPreferred } from './game-theme';
import { motionPreference, motionPreferences, setMotionPreference } from './motion-preference';
import { debugMode, setDebugMode } from './debug-mode';
import { changeInvasion, invasionSteps, resetInvasion, stepped } from './invasion-settings';
import { changeExperiment, chooseExperiment, experimentChoice, experimentNames, experimentOn, experimentWords } from './experiment-settings';
import { changeOdin, odinSteps, resetOdin } from './odin-settings';
import { guidePreferences, setGuidePreference } from './guide-preferences';
import { setVibration, vibrationOn } from './haptics';
import { damageNumbersOn, setDamageNumbers } from '../../../../packages/native-renderer/src/damage-number-preference';
import { setVolume, volume, volumeSteps, type VolumePart } from '../../../../packages/native-audio/src/audio-volume';
import { odinDials } from '../../../../packages/engine/src/odin-dials';
import { worldSeed } from './game-application';
import { GameAppState } from './game-app-state';
import { layWorldInBackground } from './laid-world-request';
import { readLaidWorld } from '../../../../packages/engine/src/laid-worlds';
import { manaRules } from '../../../../packages/engine/src/odin-mana';
import { invasionDials, siegeRaids } from '../../../../packages/engine/src/raid-progression';
import { startTitlePlay, titleRegion, type TitlePlay } from './title-session';
import { drawTitleWordmark } from './title-wordmark';
import { titleLayout, titleLayoutRules } from './title-layout';
import { hudGlyph } from './hud-glyphs';
import { topBarEndButton, topBarLayout, touchTarget } from './mobile-layout';
import { IntroSaga } from './intro-saga';
import { TitleGiant, titleBackdrop } from './title-giant';
import { palette } from '../../../../packages/content/src/midgard-palette';

/**
 * The arrival on the shore: the closest view it opens at (the least to build), the view it then draws back to for
 * play, and the seconds of the saga's dissolve, the wait before drawing back and the drawing back.
 */
export const arrivalRules = { zoom: GameAppState.maxZoom, play: 4, dissolve: 1.4, wait: 0.8, settle: 2.4 };
/** Milliseconds a saga frame gives to building the new game's first drawing. */
const prebuildBudget = 4;
import { matchingPreset, presetSetup, type CombatSetup } from './combat-simulator';
import { SimulatorControls } from './combat-simulator-hud';
const f = Math.fround;
type Intro = 'None' | 'Cover' | 'Saga' | 'Loading' | 'Reveal';

export const saveSlotCount = 8;
/** Manual slots are 0..saveSlotCount-1; automatic saves never touch them. */
const autoSlot = -1;
type SettingsPage = 'Main' | 'Save' | 'Load';
type SettingsPart = 'General' | 'Invasion' | 'Odin' | 'Experiments';
const settingsParts: readonly SettingsPart[] = ['General', 'Invasion', 'Odin', 'Experiments'];
export class SceneApplication implements Application {
  private readonly options: LaunchOptions;
  private current: SceneId = 'Title';
  private requested: SceneId | undefined = 'Title';
  private gameSession: Application | undefined;
  private editorSession: Application | undefined;
  private combatSetup: CombatSetup = presetSetup(undefined);
  private readonly combatControls = new SimulatorControls();
  private retiring: { app: Application; until: number }[] = [];
  private readonly tvg: ThorVGNamespace;
  private readonly root: Scene;
  private hud: Scene | undefined;
  private mountedHudSession: Application | undefined;
  private readonly overlay: Context;
  private newGame = false;
  private continueGame = false;
  private overlayPointer = false;
  private touchInput = false;
  private settingsOpen = false;
  private readonly savePath: string;
  private settingsPage: SettingsPage = 'Main';
  /**
   * The settings window's part: on a short touch screen it shows one part at a time; otherwise the general settings
   * always show and this picks the difficulty section beside them.
   */
  private settingsTab: SettingsPart = 'General';
  /** How far the shown part is scrolled, when it is shown one at a time and does not fit. */
  private readonly settingsScroll: ScrollState = { offset: 0 };
  private get difficultyPage(): 'Invasion' | 'Odin' | 'Experiments' {
    return this.settingsTab === 'Odin' || this.settingsTab === 'Experiments' ? this.settingsTab : 'Invasion';
  }
  /** Manual slot the running game was loaded from or last saved to. */
  private currentSlot: number | undefined;
  private loadPath = '';
  private preparingSave?: Promise<void>;
  /** True while the autosave slot holds the run being played: once that run ends, Continue no longer offers it. */
  private autosaveOfRun = false;
  private message = '';
  private messageUntil = -1;
  private titlePlay: TitlePlay | undefined;
  private preview: Preview | undefined;
  private titleSound: NativeSound | undefined;
  private hoveredTitleItem = '';
  private intro: Intro = 'None';
  private introTime = 0;
  private lastFrame = -1;
  private fog = 0;
  private introFrom: Camera = { x: 0, y: 0, zoom: 1 };
  private introTo: Camera = { x: 0, y: 0, zoom: 1 };
  private saga: IntroSaga | undefined;
  /** The title's picture while the live world is off (`titleBackdrop`): the saga's sleeping giant. */
  private giant: TitleGiant | undefined;
  /** The saga's last picture dissolving into the live shore while the camera settles on Odin. */
  private arrival: { saga: IntroSaga | undefined; time: number; from: number; to: number; set: number } | undefined;
  private sagaWanted = false;
  /** The new game made while the saga plays, so its end does not stall on building the world. */
  private prepared: { app: Application; drawn: boolean } | undefined;
  /** The new game's seed, and whether its map has been generated between frames (`WorldMap.prepare`). */
  private newSeed: number | undefined;
  private mapReady = false;
  private mapRead = false;
  private previewWidth = 0;
  private previewHeight = 0;
  private previewDirty = true;

  private readonly fonts: NativeFontMetrics;
  private chooseLanguage(next: Locale): void {
    storeLocale(next);
    if (next !== 'KR') {
      setLocale(next);
      this.invalidatePresentation();
      return;
    }
    void loadKoreanFont(this.tvg, this.fonts).then(
      () => {
        setLocale(next);
        this.invalidatePresentation();
      },
      () => (this.message = 'The Korean font could not be loaded'),
    );
  }

  constructor(
    value: LaunchOptions,
    tvg: ThorVGNamespace,
    fonts: NativeFontMetrics,
    private readonly services: SceneServices,
  ) {
    this.options = { ...value, titleScreen: false, combatScenario: undefined, combatSetup: undefined, epilogue: undefined };
    this.tvg = tvg;
    this.root = new tvg.Scene();
    this.overlay = new Context(tvg, fonts);
    this.fonts = fonts;
    this.savePath = value.saveFile || services.preferenceSavePath();
    if (value.combatScenario || value.combatSetup) {
      this.combatSetup = value.combatSetup ?? presetSetup(value.combatScenario);
      this.requested = 'CombatSimulator';
    } else if (value.buildingStudio || value.buildingFile) this.requested = 'Game';
    // The ending on its own, for review: one staged game plays it; Begin again after it is an ordinary game.
    else if (value.epilogue !== undefined) {
      this.stagedEnding = value.epilogue;
      this.requested = 'Game';
    } else if (value.startDay) {
      this.stagedDay = value.startDay;
      this.requested = 'Game';
    }
  }
  private stagedEnding: string | undefined;
  /** A debug start at a day's dawn (`day-start.ts`), for the next new game. */
  private stagedDay: number | undefined;

  startsOnTitleArt(): boolean {
    return this.requested === 'Title' && !titleBackdrop.liveWorld;
  }
  title(): string {
    return 'Midgard';
  }
  setTouchInput(enabled: boolean): void {
    this.touchInput = enabled;
    this.gameSession?.setTouchInput?.(enabled);
    this.editorSession?.setTouchInput?.(enabled);
  }
  takesTyping(at?: Point): boolean {
    if (this.settingsOpen || this.requested || this.intro !== 'None' || this.overlayPointer) return false;
    if (at && this.overlay.controlAt(at.x, at.y)) return false;
    return this.active()?.takesTyping?.(at) ?? false;
  }
  scene(): Scene {
    return this.root;
  }
  separateHud(): Scene {
    if (!this.hud) {
      this.hud = new this.tvg.Scene();
      this.stage();
    }
    return this.hud;
  }
  takeHudChanges(): boolean {
    // A closing editor stays painted for one frame after handing its session to the game.
    const session = this.mountedHudSession;
    const childChanged = session?.takeHudChanges?.() ?? !!session;
    return this.overlay.takePaintChanges() || childChanged;
  }
  presented(pixelRatio: number): void {
    const active = this.current === 'Game' ? this.gameSession : this.editorSession;
    if (this.current !== 'Title') active?.presented?.(pixelRatio);
  }
  invalidatePresentation(): void {
    this.previewDirty = true;
    this.gameSession?.invalidatePresentation?.();
    this.editorSession?.invalidatePresentation?.();
  }
  nextFrameDelay(): number {
    if (this.requested || this.intro !== 'None' || this.arrival) return 0;
    if (this.settingsOpen) {
      // Controls request their animation frames. A quiet menu only checks for asynchronous changes.
      const delay = this.overlay.frameRequest().delay(this.overlay.time());
      return delay < 0 ? 0.5 : Math.min(0.5, delay / 1000);
    }
    if (this.current === 'Title') return this.touchInput ? 1 / 30 : 0;
    return this.active()?.nextFrameDelay?.() ?? 0;
  }

  render(width: number, height: number, seconds: number): void {
    width = f(width);
    height = f(height);
    const dt = this.lastFrame < 0 ? 0 : Math.max(0, Math.min(0.1, seconds - this.lastFrame));
    this.lastFrame = seconds;
    this.retiring = this.retiring.filter((session) => {
      if (seconds < session.until) return true;
      session.app.dispose();
      return false;
    });
    if (this.requested && !(this.requested === 'Game' && this.preparingSave)) {
      this.transition(this.requested);
      this.requested = undefined;
    }
    if (this.intro !== 'None') this.advanceIntro(dt, width, height);
    if (this.arrival) this.advanceArrival(dt, width, height);
    else if (this.current === 'Game' && !this.settingsOpen) this.retireEndedRun();
    if (this.current === 'Title' && this.giant && !this.preview && !this.saga && this.intro !== 'Loading')
      this.giant.advance(seconds, width, height, reducedMotionPreferred());
    if (this.current === 'Title' && this.preview && !this.saga && this.intro !== 'Loading') {
      if (!this.settingsOpen) this.titlePlay?.advance(dt);
      // A run that has ended (or run long) gives way to a fresh world while nobody is starting a game.
      if (!this.settingsOpen && this.titlePlay?.finished() && this.intro === 'None') {
        this.preparePreview();
        this.stage();
      }
      if (!this.settingsOpen && this.intro === 'None' && this.titlePlay) {
        const view = this.titlePlay.camera(width, height, dt, reducedMotionPreferred());
        this.preview.setView(view);
        // The view never moves: only what it sees is built, again when the window changes.
        this.preview.buildOnly?.(titleRegion(view, width, height));
        const subject = this.titlePlay.subject();
        if (subject && this.preview.scenePerson() !== subject.id) this.preview.pickScenePerson(subject.id);
      }
      if (!this.settingsOpen || this.previewDirty || width !== this.previewWidth || height !== this.previewHeight) {
        if (this.preview.renderTitle) this.preview.renderTitle(width, height, seconds);
        else this.preview.render(width, height, seconds, false);
        this.previewWidth = width;
        this.previewHeight = height;
        this.previewDirty = false;
      }
      if (this.titleSound) {
        this.titleSound.setAmbience(this.preview.ambience());
        for (const cue of this.preview.takeCues()) this.titleSound.play(cue);
      }
    }
    const theme = gameTheme();
    theme.accent = { r: 210, g: 184, b: 113, a: 255 };
    if (this.current === 'Title') {
      theme.surface = { r: 0, g: 0, b: 0, a: 0 };
      theme.raised = { r: 0, g: 0, b: 0, a: 0 };
      theme.selection = { r: 0, g: 0, b: 0, a: 0 };
      theme.text = { r: 244, g: 231, b: 206, a: 255 };
      theme.accentText = { r: 46, g: 53, b: 37, a: 255 };
      theme.border = { r: 153, g: 129, b: 82, a: 180 };
      theme.radius = 3;
    }
    this.overlay.begin(theme, new Rect(0, 0, width, height), seconds);
    if (this.saga) {
      this.drawSagaCaption(width, height);
      this.overlay.end();
      return;
    }
    if (this.current === 'Title') {
      // The title says one thing: the wordmark over Continue (only with a game to continue), New Game and Settings,
      // and the best run as one small line. Loading a save and the Combat Simulator stand in Settings (the user, 2026-12-01:
      // "Simplify the title.").
      const resumable = !!this.gameSession && !this.gameSession.command('session.ended'),
        entries: [string, string, () => void][] = [];
      // A run that has ended is not offered to continue, in memory or in the autosave.
      if (resumable || this.titleSlot() !== undefined) entries.push(['continue', 'Continue', () => this.beginGame(true)]);
      entries.push(['new-game', 'New Game', () => this.beginGame(false, undefined, true)]);
      entries.push(['title-settings', 'Settings', () => this.openSettings()]);
      const [er, eg, eb] = palette.void.shade,
        edge = { r: er, g: eg, b: eb, a: 220 };
      const layout = titleLayout(width, height, entries.length, this.touchInput),
        fontSize = titleLayoutRules.size;
      drawTitleWordmark(this.overlay, layout.mark.center, layout.mark.top, layout.mark.width);
      if (layout.plate) this.overlay.rect(layout.plate, { ...edge, a: 150 }, 8);
      let hoveredItem = '';
      // The menu is lettering alone; the item under the pointer is lit and flanked by two studs.
      // Lettering over the picture keeps a dark edge, so it reads where it crosses the pale giant.
      const edged = (r: Rect, text: string, size: number, bold: boolean) => {
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1]])
          this.overlay.text(new Rect(r.x + dx, r.y + dy, r.w, r.h), text, edge, size, bold, Align.Center);
      };
      const menu = (id: string, bounds: Rect, label: string, activate: () => void) => {
        edged(bounds, label, fontSize, true);
        const lit = this.hoveredTitleItem === id,
          state = button(this.overlay, id, bounds, label, activate, ButtonStyle.Quiet, true, undefined, false, {
            fontSize,
            bold: true,
            text: lit ? theme.accent : theme.text,
          });
        if (state.hovered) hoveredItem = id;
        if (state.hovered || state.focused || state.pressed) {
          const color = state.pressed ? { r: 255, g: 245, b: 208, a: 255 } : theme.accent,
            half = Math.min(bounds.w / 2 - 6, this.overlay.textWidth(label, fontSize, true) / 2 + 20),
            middle = f(bounds.y + bounds.h / 2 + (state.lift ?? 0)),
            center = f(bounds.x + bounds.w / 2);
          for (const side of [-1, 1])
            this.overlay.paint(JSON.stringify(['title-stud', id, side, half, middle, color]), () => {
              const x = f(center + side * half);
              return new this.tvg.Shape()
                .moveTo(x, f(middle - 5))
                .lineTo(f(x + 5), middle)
                .lineTo(x, f(middle + 5))
                .lineTo(f(x - 5), middle)
                .close()
                .fill(color.r, color.g, color.b, color.a);
            });
        }
      };
      entries.forEach(([id, label, activate], index) => menu(id, layout.entries[index], label, activate));
      // The best run kept in this browser (`best-run.ts`), under the entries.
      const best = bestRun();
      if (best) {
        const words = `Best ${heldWords(best.held)} · ${best.felled} felled`;
        edged(layout.best, words, 14, false);
        this.overlay.text(layout.best, words, theme.text, 14, false, Align.Center);
      }
      if (hoveredItem !== this.hoveredTitleItem) {
        if (hoveredItem && this.intro === 'None' && this.titleSound)
          this.titleSound.play(new Sound(Cue.Click, f(0.35), 0));
        this.hoveredTitleItem = hoveredItem;
      }
      if (this.settingsOpen) this.drawSettings(width, height);
      else if (this.message)
        this.overlay.text(
          new Rect(24, f(height - 52), f(width - 48), 42),
          this.message,
          theme.danger,
          14,
          false,
          Align.Center,
        );
    } else {
      const session = this.active();
      if (!session) throw new Error('An active scene must own its application.');
      session.render(width, height, seconds);
      // The sheet that ends a run asks for a new game: a fresh session, straight onto the shore.
      const asked = this.current === 'Game' ? session.takeRunRequest?.() : undefined;
      if (asked === 'again') {
        this.newGame = true;
        this.continueGame = false;
        this.loadPath = '';
        this.currentSlot = undefined;
        this.requested = 'Game';
      } else if (asked === 'title') this.requested = 'Title';
      if (this.current === 'CombatSimulator') this.drawCombatControls(width, height, session);
      else if (this.intro === 'None' && (this.settingsOpen || !session.command('session.modal'))) {
        // In a game Settings stands at the clock's left; elsewhere at the end of the top bar.
        const bounds = this.current === 'Game' ? topBarLayout(width, this.touchInput).settings : topBarEndButton(width, this.touchInput);
        const state = button(this.overlay, 'settings', bounds, '', () => this.openSettings());
        hudGlyph(
          this.overlay,
          'cog',
          f(bounds.x + bounds.w / 2),
          f(bounds.y + bounds.h / 2 + (state.lift ?? 0)),
          state.hovered ? theme.accent : theme.text,
          1,
          tone(theme.raised, theme.light, state.hovered ? 0.16 : 0),
        );
        // The Log lives in Settings: an explanation not yet read marks the button.
        const unread = this.settingsOpen ? 0 : (session.logUnread?.() ?? 0);
        if (unread > 0) {
          const badge = new Rect(f(bounds.x + bounds.w - 12), f(bounds.y - 4), 16, 16);
          this.overlay.rect(badge, theme.danger, 8);
          this.overlay.text(badge, unread > 9 ? '9+' : String(unread), theme.accentText, 9, true, Align.Center);
        }
        if (this.settingsOpen) this.drawSettings(width, height);
        else if (this.message && this.current === 'Game' && seconds < this.messageUntil) {
          const w = Math.min(300, f(width - 32)),
            // Under the top bar and the run's tally beneath the clock.
            toast = new Rect(f(f(width - w) / 2), 58 + tallyRoom, w, 30);
          tag(this.overlay, toast, { cut: 5, lip: 3 });
          this.overlay.text(toast.inset(4), this.message, theme.ink, 12, true, Align.Center);
          this.overlay.requestFrameAt(this.messageUntil);
        }
      }
    }
    if (this.intro !== 'None')
      this.overlay.rect(new Rect(0, 0, width, height), {
        r: 0,
        g: 0,
        b: 0,
        a: Math.trunc(f(Math.max(0, Math.min(1, this.fog)) * 255)),
      });
    this.overlay.end();
  }

  /** The Combat Simulator's controls over its field; a changed setup builds the field again, ready and paused. */
  private drawCombatControls(width: number, height: number, session: Application): void {
    this.combatControls.draw(this.overlay, width, height, {
      setup: this.combatSetup,
      status: session.combatStatus?.(),
      touch: this.touchInput,
      change: (setup) => {
        this.combatSetup = setup;
        this.combatControls.reset();
        this.requested = 'CombatSimulator';
      },
      command: (id, argument) => session.command(id, argument),
      back: () => {
        this.requested = 'Title';
      },
    });
  }

  event(event: AppEvent): void {
    if (this.saga) {
      if (event.type === 'PointerMove') this.overlay.pointerMove(event.x, event.y);
      else if (event.type === 'PointerDown' && event.button === 1) {
        this.overlayPointer = this.overlay.controlAt(event.x, event.y);
        if (this.overlayPointer) this.overlay.pointerDown(event.x, event.y);
        else this.saga.next();
      } else if (event.type === 'PointerUp' && event.button === 1 && this.overlayPointer) {
        this.overlay.pointerUp(event.x, event.y);
        this.overlayPointer = false;
      } else if (event.type === 'KeyDown') {
        if (event.key === Key.Escape || event.text === 'escape') this.saga.skip();
        else if (event.key === Key.Enter || event.key === Key.Space) this.saga.next();
      }
      return;
    }
    if (this.intro !== 'None') return;
    // Odin's joystick finger goes to the game alone; Settings let go of it when they opened.
    if (event.finger === 'stick') {
      if (!this.settingsOpen) this.active()?.event(event);
      return;
    }
    if (this.settingsOpen) {
      if (event.type === 'PointerMove') this.overlay.pointerMove(event.x, event.y);
      else if (event.type === 'PointerDown' && event.button === 1) this.overlay.pointerDown(event.x, event.y);
      else if (event.type === 'PointerUp' && event.button === 1) this.overlay.pointerUp(event.x, event.y);
      else if (event.type === 'Wheel') {
        this.overlay.setPointerPosition(event.x, event.y);
        this.overlay.wheel(event.delta);
      } else if (event.type === 'PointerCancel') {
        this.overlay.cancelPointer();
        this.overlayPointer = false;
      } else if (event.type === 'KeyDown') {
        if (event.key === Key.Escape || event.text === 'escape') this.closeSettings();
        else if ((event.control || event.meta) && event.text === 's' && this.current === 'Game')
          this.quickSave();
        else this.overlay.key(event.key, event.shift);
      }
      return;
    }
    if (this.current === 'Game' && this.active()?.command('session.modal')) {
      this.overlayPointer = false;
      this.active()?.event(event);
      return;
    }
    if (event.type === 'PointerCancel') {
      this.overlay.cancelPointer();
      this.overlayPointer = false;
      this.active()?.event(event);
      return;
    }
    if (
      event.type === 'KeyDown' &&
      (event.control || event.meta) &&
      event.text === 's' &&
      this.current === 'Game'
    ) {
      this.quickSave();
      return;
    }
    if (event.type === 'KeyDown' && (event.key === Key.Escape || event.text === 'escape') && this.current !== 'Game') {
      this.requested = 'Title';
      return;
    }
    if (event.type === 'PointerMove') this.overlay.pointerMove(event.x, event.y);
    if (event.type === 'PointerDown' && event.button === 1) {
      this.overlayPointer = this.overlay.controlAt(event.x, event.y);
      if (this.overlayPointer) {
        // A second finger beside Odin's joystick may press Settings.
        if (event.finger === 'beside') event.claim = 'beside';
        this.overlay.pointerDown(event.x, event.y);
        return;
      }
    }
    if (event.type === 'PointerUp' && event.button === 1 && this.overlayPointer) {
      this.overlay.pointerUp(event.x, event.y);
      this.overlayPointer = false;
      return;
    }
    if (
      event.type === 'KeyDown' &&
      this.overlay.focused() === 'settings' &&
      (event.key === Key.Enter || event.key === Key.Space)
    ) {
      this.overlay.key(event.key);
      return;
    }
    if (this.current === 'Title') {
      if (event.type === 'KeyDown') {
        this.overlay.key(event.key, event.shift);
        if (event.text === 'return' && !this.overlay.focused()) this.beginGame(false, undefined, true);
      }
      return;
    }
    if (this.current === 'CombatSimulator' && event.type === 'KeyDown') {
      if (event.key === Key.Space) { this.active()?.command('pause'); return; }
      if (event.key === Key.Tab || event.key === Key.Enter) {
        this.overlay.key(event.key, event.shift);
        return;
      }
    }
    // F3 opens an authoring tool, which the game scene does not offer; F2 is the game's own (select the army).
    if (this.current === 'Game' && event.type === 'KeyDown' && event.text === 'f3') return;
    if (!this.overlayPointer) this.active()?.event(event);
  }

  command(id: string, argument = ''): boolean {
    if (id === 'scene.title') {
      this.requested = 'Title';
      return true;
    }
    if (id === 'scene.new') {
      this.beginGame(false);
      return true;
    }
    if (id === 'scene.skip-saga') {
      this.sagaWanted = false;
      this.saga?.skip();
      return true;
    }
    if (id === 'scene.continue') {
      this.beginGame(true, argument ? this.slotFromArgument(argument) : undefined);
      return true;
    }
    if (id === 'scene.is-transitioning') return this.intro !== 'None';
    if (id === 'scene.is-title') return this.current === 'Title';
    if (id === 'scene.is-game') return this.current === 'Game';
    if (id === 'ui.text-input') return argument === 'off' && !this.takesTyping();
    if (id === 'ui.cursor' && this.settingsOpen) return false;
    if (id === 'session.save')
      return argument !== 'auto' && this.save(argument ? this.slotFromArgument(argument) : (this.currentSlot ?? 0));
    if (id === 'edit.combat') {
      if (this.current !== 'Title') return false;
      this.combatSetup = presetSetup(undefined);
      this.combatControls.reset();
      this.requested = 'CombatSimulator';
      return true;
    }
    return this.active()?.command(id, argument) ?? false;
  }
  properties(): Property[] {
    return this.active()?.properties() ?? [];
  }
  property(id: string, value: number): boolean {
    return this.active()?.property(id, value) ?? false;
  }
  actions(): { id: string; label: string }[] {
    return [
      { id: 'scene.title', label: 'Back to Title' },
      { id: 'session.save', label: 'Save' },
    ];
  }
  private active(): Application | undefined {
    return this.current === 'Game'
      ? this.gameSession
      : this.current === 'Title'
        ? undefined
        : this.editorSession;
  }
  private retire(session: Application | undefined): void {
    if (!session) return;
    session.command('session.suspend');
    this.retiring.push({ app: session, until: this.lastFrame + 1.5 });
  }
  private slotPath(slot: number): string {
    // Slot 1 keeps the pre-slot path so existing saves stay loadable.
    return slot === autoSlot
      ? this.savePath + '.auto'
      : slot
        ? `${this.savePath}.slot${slot + 1}`
        : this.savePath;
  }
  private slotFromArgument(argument: string): number {
    if (argument === 'auto') return autoSlot;
    const slot = Number(argument) - 1;
    return Number.isInteger(slot) && slot >= 0 && slot < saveSlotCount ? slot : 0;
  }
  private savedSlots(): number[] {
    const slots = [autoSlot];
    for (let slot = 0; slot < saveSlotCount; slot++) slots.push(slot);
    return slots.filter((slot) => this.services.exists(this.slotPath(slot)));
  }
  private latestSlot(): number | undefined {
    let latest: number | undefined,
      time = -1;
    for (const slot of this.savedSlots()) {
      if (this.services.runOver?.(this.slotPath(slot))) continue;
      const at = this.services.savedAt(this.slotPath(slot));
      if (at > time) {
        latest = slot;
        time = at;
      }
    }
    return latest;
  }
  /** The title shows and continues the autosave; manual slots are reached through Load Game. */
  private titleSlot(): number | undefined {
    const auto = this.slotPath(autoSlot);
    return this.services.exists(auto) && !this.services.runOver?.(auto) ? autoSlot : this.latestSlot();
  }
  private slotDetail(slot: number): string {
    const path = this.slotPath(slot);
    if (!this.services.exists(path)) return '- -';
    const time = this.services.savedAt(path);
    if (!time) return 'Saved game';
    return new Date(time).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  private worldOnly(on: boolean): void {
    this.overlay.scene().visible(!on);
    this.overlay.invalidatePaint();
    this.gameSession?.command('session.world-only', on ? 'on' : 'off');
  }
  private drawSlots(width: number, height: number): void {
    const saving = this.settingsPage === 'Save',
      // The title theme is transparent; the cards need the opaque in-game palette.
      theme = gameTheme(),
      accent = this.overlay.theme().accent,
      close = () => this.closeSettings(),
      slots = [autoSlot];
    for (let slot = 0; slot < saveSlotCount; slot++) slots.push(slot);
    const usable = (slot: number) => (saving ? slot !== autoSlot : this.services.exists(this.slotPath(slot)));
    this.overlay.modal(`settings/slot${slots.find(usable) ?? 0}`, close);
    const viewport = new Rect(0, 0, width, height);
    this.overlay.control(
      'settings/backdrop',
      viewport,
      (event) => {
        if (event.type === EventType.Activate) close();
      },
      true,
      false,
    );
    this.overlay.rect(viewport, { r: 14, g: 12, b: 28, a: 170 });
    const columns = this.touchInput && height < 420 && width >= 480 ? 5 : 3,
      rows = Math.ceil(slots.length / columns),
      pad = width < 520 ? 14 : 24,
      gap = width < 520 ? 8 : 14,
      head = 56,
      foot = 60,
      caption = 42;
    // Budget for captions and controls first, then fit the 16:9 save pictures.
    const gutter = pad * 2 + gap * (columns - 1),
      maxShot = Math.max(1, Math.floor((height - 24 - head - foot - (rows - 1) * gap) / rows) - caption),
      card = Math.floor(Math.min((Math.min(680, width - 24) - gutter) / columns, 2 + maxShot * 16 / 9)),
      w = card * columns + gutter, shot = Math.round((card - 2) * 9 / 16),
      h = head + rows * (shot + caption) + (rows - 1) * gap + foot;
    const panel = new Rect(f(Math.round((width - w) / 2)), f(Math.round((height - h) / 2)), f(w), h);
    this.overlay.control('settings/panel', panel, () => {}, true, false);
    board(this.overlay, panel, { header: 46 });
    this.overlay.text(
      new Rect(f(panel.x + pad), f(panel.y + 9), f(panel.w - 80), 28),
      saving ? 'Save Game' : 'Load Game',
      theme.accent,
      18,
      true,
    );
    const closeSize = this.touchInput ? touchTarget : 28;
    const dismiss = new Rect(panel.x + panel.w - pad - closeSize, panel.y + (head - closeSize) / 2, closeSize, closeSize);
    this.closeMark(dismiss, close, theme);
    const small = card < 120;
    slots.forEach((slot, index) => {
      const bounds = new Rect(
          f(panel.x + pad + (index % columns) * (card + gap)),
          f(panel.y + head + Math.floor(index / columns) * (shot + caption + gap)),
          card,
          shot + caption,
        ),
        path = this.slotPath(slot),
        filled = this.services.exists(path),
        enabled = usable(slot),
        current = saving && slot === this.currentSlot;
      const hit = this.overlay.control(
        `settings/slot${slot}`,
        bounds,
        (event) => {
          if (event.type !== EventType.Activate) return;
          if (saving) this.save(slot);
          else if (this.current === 'Title') {
            this.closeSettings();
            this.beginGame(true, slot);
          } else {
            // Replacing a running game needs no title intro; the transition swaps sessions.
            this.newGame = false;
            this.continueGame = true;
            this.loadPath = path;
            this.prepareSave(path);
            this.currentSlot = slot === autoSlot ? undefined : slot;
            this.requested = 'Game';
          }
        },
        enabled,
      );
      const lit = enabled && (hit.hovered || hit.focused || hit.pressed);
      // A save is a tile; the one in use is trimmed in ochre.
      slab(this.overlay, bounds, lit ? tone(theme.raised, theme.light, 0.14) : theme.raised, {
        lip: 3,
        cut: 4,
        pressed: enabled && hit.pressed ? 1 : 0,
        trim: current ? accent : undefined,
      });
      const picture = new Rect(f(bounds.x + 4), f(bounds.y + 4), card - 8, Math.round(((card - 8) * 9) / 16));
      well(this.overlay, picture, undefined, { cut: 2 });
      const time = filled ? this.services.savedAt(path) : 0;
      if (filled)
        this.overlay.paint(`shot:${path}:${time}:${picture.x}:${picture.y}:${picture.w}`, () => {
          const bytes = this.services.saveShot(path);
          if (!bytes) return null;
          try {
            return new this.tvg.Picture()
              .load(bytes, { type: 'jpg' })
              .size(picture.w, picture.h)
              .translate(picture.x, picture.y);
          } catch {
            return null;
          }
        });
      if (!filled) this.overlay.text(picture, 'EMPTY', theme.muted, small ? 10 : 13, true, Align.Center);
      const label = new Rect(
        f(bounds.x + (small ? 6 : 10)),
        f(bounds.y + shot + 5),
        card - (small ? 12 : 20),
        16,
      );
      this.overlay.text(
        label,
        slot === autoSlot ? 'Autosave' : `Slot ${slot + 1}`,
        enabled ? theme.text : theme.muted,
        small ? 11 : 13,
        true,
      );
      this.overlay.text(
        new Rect(label.x, f(label.y + 17), label.w, 14),
        this.overlay.elideText(this.slotDetail(slot), label.w, small ? 9 : 11),
        theme.muted,
        small ? 9 : 11,
      );
    });
    const backH = this.touchInput ? touchTarget : 34;
    const footer = panel.y + panel.h - (foot + backH) / 2;
    if (saving && this.message)
      this.overlay.text(
        new Rect(f(panel.x + pad), footer, f(panel.w - pad * 2 - 110), 34),
        this.message,
        theme.text,
        12,
      );
    button(
      this.overlay,
      'settings/back',
      new Rect(f(f(panel.x + panel.w) - pad - 100), footer, 100, backH),
      this.current === 'Game' ? 'Back' : 'Cancel',
      () => {
        if (this.current !== 'Game') return close();
        this.settingsPage = 'Main';
        this.message = '';
      },
    );
  }
  /** The cross that closes a window. */
  private closeMark(bounds: Rect, close: () => void, theme: Theme): void {
    const state = button(this.overlay, 'settings/close', bounds, '', close, ButtonStyle.Quiet);
    hudGlyph(
      this.overlay,
      'close',
      f(bounds.x + bounds.w / 2),
      f(bounds.y + bounds.h / 2 + (state.lift ?? 0)),
      state.hovered || state.focused ? theme.accent : theme.text,
      0.8,
    );
  }
  private quickSave(): void {
    if (this.currentSlot !== undefined) this.save(this.currentSlot);
    else {
      this.closeSettings();
      this.openSettings('Save');
    }
  }
  private openSettings(page: SettingsPage = 'Main'): void {
    if (this.settingsOpen) return;
    this.settingsPage = page;
    this.settingsOpen = true;
    this.settingsScroll.offset = 0;
    this.previewDirty = true;
    this.message = '';
    const session = this.active();
    if (session) {
      session.event(emptyEvent('PointerCancel'));
      session.command('session.freeze', 'on');
      session.command('session.suspend');
    }
  }
  private closeSettings(): void {
    if (!this.settingsOpen) return;
    this.settingsOpen = false;
    this.previewDirty = true;
    this.overlay.cancelPointer();
    this.overlayPointer = false;
    const session = this.active();
    if (session) {
      session.command('session.freeze', 'off');
      session.command('session.resume');
    }
  }
  /** Settings are a window of the game's own boards, also over the bare title menu. */
  private drawSettings(width: number, height: number): void {
    const theme = gameTheme();
    this.overlay.withTheme(theme, () => {
      if (this.settingsPage !== 'Main') this.drawSlots(width, height);
      else this.drawSettingsPage(width, height, theme);
    });
  }
  private drawSettingsPage(width: number, height: number, theme: Theme): void {
    // Without debug mode one clean column of the essentials (the user, 2026-12-02: "The mobile settings window is far
    // too cluttered right now."); the developers' tabs and dials stand only in debug mode.
    if (!debugMode()) {
      this.drawPlainSettings(width, height, theme);
      return;
    }
    const game = this.current === 'Game';
    const close = () => this.closeSettings();
    this.overlay.modal(game ? 'settings/save' : `settings/language/${locale()}`, close);
    const viewport = new Rect(0, 0, width, height);
    this.overlay.control(
      'settings/backdrop',
      viewport,
      (event) => {
        if (event.type === EventType.Activate) close();
      },
      true,
      false,
    );
    this.overlay.rect(viewport, { r: 14, g: 12, b: 28, a: 150 });
    const touch = this.touchInput, landscape = touch && height < 450 && width >= 450,
      top = touch ? 60 : 68,
      foot = 12,
      sectionW = touch ? 370 : 380,
      // The difficulty's dials and the experiments are for developers only (the user, 2026-12-02: "remove the
      // difficulty adjustments and such from the settings; only in debug mode").
      dev = debugMode(),
      invasion = dev ? this.invasionRows(theme, game) : [],
      section = !dev ? [] : this.difficultyPage === 'Odin' ? this.odinRows(theme) : this.difficultyPage === 'Experiments' ? this.experimentRows(theme) : invasion,
      // The panel keeps the size of the longer section, so switching between them moves nothing.
      sectionRows = invasion.length;
    // The Invasion section stands beside the settings where it fits, else below them.
    let mainW = Math.min(touch ? (landscape ? 520 : 370) : 320, width - 24);
    const beside = dev && width - 24 >= Math.min(mainW, 340) + sectionW;
    if (beside) mainW = Math.min(mainW, width - 24 - sectionW);
    const across = landscape || !beside,
      mainRows = game ? 3 + (across ? 2 : 4) : this.generalRows(theme, game, across, 0).length,
      messageRows = game ? 1 : 0;
    // Beside, the section's last rows go under the settings while that evens the two columns.
    let spill = 0;
    const tallest = (n: number) => Math.max(mainRows + n + messageRows, sectionRows - n);
    while (beside && tallest(spill + 1) < tallest(spill)) ++spill;
    const rows = beside ? tallest(spill) : mainRows + sectionRows + messageRows;
    // On a touch screen rows never shrink below a finger: where they would, the window shows one part at a time.
    if (touch && top + rows * 52 + foot > height - 24) {
      this.drawSettingsParts(width, height, theme, game, landscape);
      return;
    }
    const pitch = Math.min(touch ? 52 : 50, Math.floor((height - 24 - top - foot) / rows)),
      rowHeight = Math.min(touch ? touchTarget : 40, pitch - 4),
      w = beside ? mainW + sectionW : Math.min(Math.max(mainW, dev ? sectionW : 0), width - 24),
      h = Math.min(top + rows * pitch + foot, height - 24);
    const panel = new Rect(f(f(width - w) / 2), f(f(height - h) / 2), w, h);
    this.overlay.control('settings/panel', panel, () => {}, true, false);
    board(this.overlay, panel, { header: 52 });
    this.overlay.text(
      new Rect(f(panel.x + 24), f(panel.y + 12), f(panel.w - 80), 28),
      'Settings',
      theme.accent,
      18,
      true,
    );
    const closeSize = touch ? touchTarget : 28;
    const dismiss = new Rect(panel.x + panel.w - 10 - closeSize, panel.y + (52 - closeSize) / 2, closeSize, closeSize);
    this.closeMark(dismiss, close, theme);
    // The difficulty's two sections are tabs in the header, left of the close mark.
    const tabW = touch ? 80 : 96, tabH = touch ? touchTarget : 30;
    if (dev) (['Invasion', 'Odin', 'Experiments'] as const).forEach((page, index) =>
      button(
        this.overlay,
        `settings/section/${page}`,
        new Rect(f(dismiss.x - 12 - (3 - index) * tabW - (2 - index) * 8), f(panel.y + (52 - tabH) / 2), tabW, tabH),
        page,
        () => (this.settingsTab = page),
        ButtonStyle.Default,
        true,
        undefined,
        this.difficultyPage === page,
      ),
    );
    const pad = touch ? 16 : 24, inner = (beside ? mainW : w) - 2 * pad, left = panel.x + pad;
    const labelW = touch ? Math.min(104, inner * 0.32) : 110;
    let y = panel.y + top;
    for (const draw of this.generalRows(theme, game, across, labelW)) {
      draw(new Rect(left, y, inner, rowHeight));
      y = f(y + pitch);
    }
    y = f(panel.y + top + mainRows * pitch);
    const sectionPad = touch ? 16 : 24,
      sectionLeft = beside ? panel.x + mainW + sectionPad : left,
      sectionInner = (beside ? sectionW : w) - 2 * sectionPad;
    let sectionY = beside ? panel.y + top : y;
    section.forEach((draw, index) => {
      if (index < sectionRows - spill) {
        draw(new Rect(sectionLeft, sectionY, sectionInner, rowHeight));
        sectionY = f(sectionY + pitch);
      } else {
        draw(new Rect(left, y, inner, rowHeight));
        y = f(y + pitch);
      }
    });
    if (game && this.message)
      this.overlay.text(
        beside ? new Rect(left, y, inner, rowHeight) : new Rect(left, sectionY, inner, rowHeight),
        this.message,
        theme.text,
        12,
        false,
        Align.Center,
      );
  }
  /**
   * The settings window on a touch screen too short for all of it at a finger's size: the header's tabs are its parts
   * (the general settings with Save, Load and Back to Title; Invasion; Odin) and a part that does not fit scrolls by a
   * drag or the wheel inside the panel, a track with a thumb at its right and a chevron while more lies below.
   */
  private drawSettingsParts(width: number, height: number, theme: Theme, game: boolean, landscape: boolean): void {
    if (!debugMode()) this.settingsTab = 'General';
    const pitch = 52, rowHeight = touchTarget, header = 52, top = 60, foot = 12, pad = 16, track = 10,
      w = Math.min(landscape ? 520 : 370, width - 24),
      rowsOf = (part: SettingsPart, labelW: number) =>
        part === 'General' ? this.generalRows(theme, game, true, labelW)
          : part === 'Odin' ? this.odinRows(theme) : part === 'Experiments' ? this.experimentRows(theme) : this.invasionRows(theme, game),
      // The panel keeps the size of the longest part, so switching parts moves nothing.
      parts = debugMode() ? settingsParts : (['General'] as const),
      longest = Math.max(...parts.map((part) => rowsOf(part, 0).length)),
      h = Math.min(top + longest * pitch + foot, height - 24),
      panel = new Rect(f(f(width - w) / 2), f(f(height - h) / 2), w, h),
      body = new Rect(f(panel.x + 4), f(panel.y + header + 2), f(w - 8), f(h - header - 2 - 6)),
      count = rowsOf(this.settingsTab, 0).length,
      content = count * pitch + 4,
      scrolls = content > body.h,
      inner = w - 2 * pad - (scrolls ? track + 8 : 0),
      rows = rowsOf(this.settingsTab, Math.min(104, inner * 0.32)),
      left = panel.x + pad;
    this.overlay.control('settings/panel', panel, () => {}, true, false);
    board(this.overlay, panel, { header });
    const dismiss = new Rect(panel.x + w - 10 - touchTarget, panel.y + (header - touchTarget) / 2, touchTarget, touchTarget);
    this.closeMark(dismiss, () => this.closeSettings(), theme);
    // The title stands left of the tabs where they still fit beside it at a readable width.
    const n = parts.length, gap = 6, room = (from: number) => Math.min(96, (dismiss.x - 8 - from - (n - 1) * gap) / n),
      titled = room(panel.x + 36 + this.overlay.textWidth('Settings', 18, true)) >= 64,
      tabW = titled ? room(panel.x + 36 + this.overlay.textWidth('Settings', 18, true)) : room(panel.x + 12);
    if (titled) this.overlay.text(new Rect(f(panel.x + 24), f(panel.y + 12), f(w - 80), 28), 'Settings', theme.accent, 18, true);
    if (n > 1) parts.forEach((part, index) =>
      button(
        this.overlay,
        `settings/section/${part}`,
        new Rect(f(dismiss.x - 8 - (n - index) * tabW - (n - 1 - index) * gap), dismiss.y, tabW, touchTarget),
        // The experiments' tab is named short where four tabs share a phone's width.
        part === 'Experiments' ? 'Trials' : part,
        () => {
          if (this.settingsTab === part) return;
          this.settingsTab = part;
          this.settingsScroll.offset = 0;
        },
        ButtonStyle.Default,
        true,
        undefined,
        this.settingsTab === part,
      ),
    );
    const offset = scrollArea(this.overlay, 'settings/scroll', body, content, this.settingsScroll, pitch);
    this.overlay.clip(body, () =>
      rows.forEach((draw, index) => draw(new Rect(left, f(body.y + 6 + index * pitch - offset), inner, rowHeight))),
    );
    if (scrolls) {
      const most = content - body.h,
        rail = new Rect(f(panel.x + w - pad - track), f(body.y + 6), track, f(body.h - 12 - 18)),
        thumbH = Math.max(20, f((rail.h * body.h) / content)),
        thumb = new Rect(rail.x, f(rail.y + ((rail.h - thumbH) * offset) / most), track, thumbH);
      well(this.overlay, rail, undefined, { cut: 2 });
      slab(this.overlay, thumb, theme.accent, { lip: 2, cut: 2 });
      if (offset < most - 1) hudGlyph(this.overlay, 'more', f(rail.x + track / 2), f(rail.y + rail.h + 10), theme.accent, 0.7);
    }
    if (game && this.message) {
      // A word on what just happened is a slip of paper over the foot of the part.
      const slipW = Math.min(inner, this.overlay.textWidth(this.message, 12) + 28),
        slip = new Rect(f(left + (inner - slipW) / 2), f(body.y + body.h - 34), f(slipW), 28);
      tag(this.overlay, slip);
      this.overlay.text(slip, this.message, theme.ink, 12, false, Align.Center);
    }
  }
  /**
   * Settings without debug mode: one column of the essentials in groups, each with a small title. In a game: Resume,
   * Save and Load in one row, the Log and Back to Title in the next; on the title, Load Game. Then Sound (music and
   * effects in steps), then Preferences (language, vibration on a touch screen, guide cards, animations), and last,
   * small under a thin line, Debug mode. Labels at the left, values at the right, every row a finger's height on touch;
   * it scrolls only where a screen is too short for it.
   */
  private drawPlainSettings(width: number, height: number, theme: Theme): void {
    const game = this.current === 'Game',
      touch = this.touchInput,
      close = () => this.closeSettings(),
      o = this.overlay;
    o.modal(game ? 'settings/resume' : `settings/language/${locale()}`, close);
    const viewport = new Rect(0, 0, width, height);
    o.control('settings/backdrop', viewport, (event) => {
      if (event.type === EventType.Activate) close();
    }, true, false);
    o.rect(viewport, { r: 14, g: 12, b: 28, a: 150 });
    const row = touch ? touchTarget : 34,
      pitch = row + (touch ? 8 : 8),
      title = 24,
      groupGap = 10,
      header = 52,
      pad = 16,
      small = touch ? 30 : 26,
      w = Math.min(touch ? 380 : 400, width - 24),
      inner = w - 2 * pad;
    type Line = { h: number; draw: (r: Rect) => void };
    const lines: Line[] = [],
      group = (name: string) => lines.push({ h: title, draw: (r) => o.text(new Rect(r.x, r.y + 2, r.w, r.h - 4), name, theme.muted, 12, true) }),
      gap = () => lines.push({ h: groupGap, draw: () => {} }),
      label = (r: Rect, words: string, size = 14, ink = theme.text) => o.text(new Rect(r.x, r.y, r.w * 0.45, r.h), words, ink, size, false),
      // Values at the right: a run of equal buttons as wide as the widest word needs.
      choices = <T,>(id: string, words: string, values: readonly T[], name: (value: T) => string, chosen: (value: T) => boolean,
        choose: (value: T) => void, h = row, size = 14) => lines.push({ h: h + (pitch - row), draw: (r) => {
          const line = new Rect(r.x, r.y, r.w, h);
          label(line, words, size, size < 14 ? theme.muted : theme.text);
          const each = Math.max(touch ? 64 : 56, ...values.map((v) => Math.ceil(o.textWidth(name(v), 13, false)) + 24)),
            room = Math.min(each, (r.w * 0.55 - (values.length - 1) * 6) / values.length);
          values.forEach((value, index) => {
            const x = r.x + r.w - (values.length - index) * room - (values.length - 1 - index) * 6;
            button(o, `settings/${id}/${name(value)}`, new Rect(f(x), r.y, f(room), h), name(value), () => choose(value), ButtonStyle.Default, true, undefined, chosen(value));
          });
        } }),
      // A volume: − and + round its level, at the right.
      steps = (part: VolumePart, words: string) => lines.push({ h: pitch, draw: (r) => {
        const line = new Rect(r.x, r.y, r.w, row);
        label(line, words);
        const level = volume(part),
          at = volumeSteps.findIndex((step) => Math.abs(step - level) < 0.01),
          index = at < 0 ? volumeSteps.length - 1 : at,
          box = row,
          valueW = touch ? 64 : 56,
          plus = new Rect(f(r.x + r.w - box), r.y, box, row),
          shown = new Rect(f(plus.x - 6 - valueW), r.y, valueW, row),
          minus = new Rect(f(shown.x - 6 - box), r.y, box, row);
        button(o, `settings/${part}/down`, minus, '−', () => setVolume(part, volumeSteps[Math.max(0, index - 1)]), ButtonStyle.Default, index > 0);
        well(o, shown);
        o.text(shown, level <= 0 ? 'Off' : `${Math.round(level * 100)}%`, theme.text, 13, true, Align.Center);
        button(o, `settings/${part}/up`, plus, '+', () => setVolume(part, volumeSteps[Math.min(volumeSteps.length - 1, index + 1)]), ButtonStyle.Default, index < volumeSteps.length - 1);
      } }),
      // A row of equal buttons across the column.
      buttons = (items: [string, string, () => void, ButtonStyle?, boolean?][]) => lines.push({ h: pitch, draw: (r) => {
        const each = (r.w - (items.length - 1) * 8) / items.length;
        items.forEach(([id, words, run, style, enabled], index) =>
          button(o, id, new Rect(f(r.x + index * (each + 8)), r.y, f(each), row), words, run, style ?? ButtonStyle.Default, enabled ?? true));
      } });
    if (game) {
      group('Game');
      buttons([
        ['settings/resume', 'Resume', close, ButtonStyle.Primary],
        ['settings/save', 'Save', () => {
          this.settingsPage = 'Save';
          this.message = '';
        }],
        ['settings/load', 'Load', () => {
          this.settingsPage = 'Load';
          this.message = '';
        }, ButtonStyle.Default, this.savedSlots().length > 0],
      ]);
      const unread = this.active()?.logUnread?.() ?? 0;
      buttons([
        ['settings/log', unread > 0 ? `Log (${unread} new)` : 'Log', () => {
          this.closeSettings();
          this.active()?.command('guide.log');
        }],
        ['settings/title', 'Back to Title', () => (this.requested = 'Title')],
      ]);
      if (this.message) lines.push({ h: 22, draw: (r) => o.text(r, this.message, theme.accent, 12, false, Align.Center) });
    } else {
      group('Game');
      buttons([['load', 'Load Game', () => {
        this.settingsPage = 'Load';
        this.message = '';
      }, ButtonStyle.Default, this.savedSlots().length > 0]]);
    }
    gap();
    group('Sound');
    steps('music', 'Music');
    steps('effects', 'Effects');
    gap();
    group('Preferences');
    choices('language', 'Language', locales, (name) => name, (name) => locale() === name, (name) => this.chooseLanguage(name));
    if (touch)
      choices('vibration', 'Vibration', ['On', 'Off'] as const, (value) => value, (value) => (value === 'On') === vibrationOn(), (value) => {
        setVibration(value === 'On');
        this.invalidatePresentation();
      });
    choices('guide', 'Guide cards', ['On', 'Off'] as const, (value) => value, (value) => (value === 'On') === guidePreferences().cards, (value) => {
      setGuidePreference('cards', value === 'On');
      this.invalidatePresentation();
    });
    choices('damage-numbers', 'Damage numbers', ['On', 'Off'] as const, (value) => value, (value) => (value === 'On') === damageNumbersOn(), (value) => {
      setDamageNumbers(value === 'On');
      this.invalidatePresentation();
    });
    choices('motion', 'Animations', motionPreferences, (value) => value, (value) => motionPreference() === value, (value) => {
      setMotionPreference(value);
      this.invalidatePresentation();
    });
    // Last and small, under a thin line: the developers' switch.
    lines.push({ h: 13, draw: (r) => o.rect(new Rect(r.x, f(r.y + 6), r.w, 1), tone(theme.surface, theme.light, 0.18)) });
    choices('debug', 'Debug mode', ['On', 'Off'] as const, (value) => value, (value) => (value === 'On') === debugMode(), (value) => {
      setDebugMode(value === 'On');
      this.invalidatePresentation();
    }, small, 12);
    const content = lines.reduce((sum, line) => sum + line.h, 0) + 8,
      h = Math.min(header + content + 8, height - 24),
      panel = new Rect(f(f(width - w) / 2), f(f(height - h) / 2), w, h);
    o.control('settings/panel', panel, () => {}, true, false);
    board(o, panel, { header });
    o.text(new Rect(f(panel.x + 24), f(panel.y + 12), f(w - 80), 28), 'Settings', theme.accent, 18, true);
    const closeSize = touch ? touchTarget : 28,
      dismiss = new Rect(panel.x + w - 10 - closeSize, panel.y + (header - closeSize) / 2, closeSize, closeSize);
    this.closeMark(dismiss, close, theme);
    const body = new Rect(f(panel.x + 4), f(panel.y + header + 4), f(w - 8), f(h - header - 12)),
      offset = content > body.h ? scrollArea(o, 'settings/scroll', body, content, this.settingsScroll, pitch) : 0;
    o.clip(body, () => {
      let y = body.y + 4 - offset;
      for (const line of lines) {
        line.draw(new Rect(f(panel.x + pad), f(y), inner, line.h));
        y += line.h;
      }
    });
  }
  /** The general settings, one row each: language, animations, debug mode and, in a game, Save, Load and Back to Title. */
  private generalRows(theme: Theme, game: boolean, across: boolean, labelW: number): ((row: Rect) => void)[] {
    const choices = <T,>(id: string, label: string, values: readonly T[], name: (value: T) => string,
      chosen: (value: T) => boolean, choose: (value: T) => void) => (row: Rect) => {
      this.overlay.text(new Rect(row.x, row.y, labelW, row.h), label, theme.text, 13);
      const each = (row.w - labelW - (values.length - 1) * 8) / values.length;
      values.forEach((value, index) =>
        button(
          this.overlay,
          `settings/${id}/${name(value)}`,
          new Rect(row.x + labelW + (each + 8) * index, row.y, each, row.h),
          name(value),
          () => choose(value),
          ButtonStyle.Default,
          true,
          undefined,
          chosen(value),
        ),
      );
    };
    const rows: ((row: Rect) => void)[] = [];
    rows.push(
      choices('language', 'Language', locales, (name) => name, (name) => locale() === name, (name) => this.chooseLanguage(name)),
      choices('motion', 'Animations', motionPreferences, (value) => value, (value) => motionPreference() === value, (value) => {
        setMotionPreference(value);
        this.invalidatePresentation();
      }),
      choices('debug', 'Debug mode', ['On', 'Off'] as const, (value) => value, (value) => (value === 'On') === debugMode(), (value) => {
        setDebugMode(value === 'On');
        this.invalidatePresentation();
      }),
    );
    // With Debug mode on, a new game at the dawn of any day of the campaign (`day-start.ts`; also `?day=N`).
    if (debugMode())
      rows.push(choices('start-day', 'Start at day', ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const, (value) => value, () => false, (value) => {
        this.stagedDay = Number(value);
        this.newGame = true;
        this.continueGame = false;
        this.settingsOpen = false;
        this.requested = 'Game';
      }));
    // Last, so the rows above keep their places on a short screen.
    const guide = choices('guide', 'Guide cards', ['On', 'Off'] as const, (value) => value, (value) => (value === 'On') === guidePreferences().cards, (value) => {
      setGuidePreference('cards', value === 'On');
      this.invalidatePresentation();
    });
    // The phone's pulses (`haptics.ts`), kept in this browser.
    const vibration = choices('vibration', 'Vibration', ['On', 'Off'] as const, (value) => value, (value) => (value === 'On') === vibrationOn(), (value) => {
      setVibration(value === 'On');
      this.invalidatePresentation();
    });
    rows.push(choices('damage-numbers', 'Damage numbers', ['On', 'Off'] as const, (value) => value, (value) => (value === 'On') === damageNumbersOn(), (value) => {
      setDamageNumbers(value === 'On');
      this.invalidatePresentation();
    }));
    if (!game) {
      // On the title, first what was moved off it: loading a save and the Combat Simulator, side by side.
      // The Combat Simulator is for developers only (the user, 2026-12-02: "the Combat Simulator setting too, only in
      // debug mode"); without it Load Game takes the whole row.
      const moved = (row: Rect) => {
        const dev = debugMode(), each = dev ? (row.w - 8) / 2 : row.w;
        button(this.overlay, 'load', new Rect(row.x, row.y, each, row.h), 'Load Game', () => {
          this.settingsPage = 'Load';
          this.message = '';
        }, ButtonStyle.Default, this.savedSlots().length > 0);
        if (dev)
          button(this.overlay, 'combat-simulator', new Rect(row.x + each + 8, row.y, each, row.h), 'Combat Simulator', () => {
            this.closeSettings();
            this.command('edit.combat');
          });
      };
      return [moved, ...rows, guide, vibration];
    }
    const actions = [
      (bounds: Rect) => button(this.overlay, 'settings/save', bounds, 'Save', () => {
        this.settingsPage = 'Save';
        this.message = '';
      }, ButtonStyle.Primary),
      (bounds: Rect) => button(this.overlay, 'settings/load', bounds, 'Load', () => {
        this.settingsPage = 'Load';
        this.message = '';
      }, ButtonStyle.Default, this.savedSlots().length > 0),
      (bounds: Rect) => button(this.overlay, 'settings/title', bounds, 'Back to Title', () => {
        this.requested = 'Title';
      }),
    ];
    // The Log of notices and explanations opens from here (the user, 2026-11-29: "View the Log → keep it only in
    // Settings"); closing it returns to the game.
    const log = (row: Rect) => {
      const unread = this.active()?.logUnread?.() ?? 0;
      button(this.overlay, 'settings/log', row, unread > 0 ? `Log (${unread} new)` : 'Log', () => {
        this.closeSettings();
        this.active()?.command('guide.log');
      });
    };
    if (!across) return [...rows, ...actions, log, guide, vibration];
    rows.push((row) => {
      const each = (row.w - 16) / 3;
      actions.forEach((draw, index) => draw(new Rect(row.x + index * (each + 8), row.y, each, row.h)));
    }, log, guide, vibration);
    return rows;
  }
  /**
   * The invasion's settings, the player's difficulty: one row each, drawn across the rect it is given. Each change
   * reaches the running game at once (`setInvasionDials`).
   */
  /** A label and two choices across a row of the settings' difficulty sections. */
  private settingPair(row: Rect, id: string, names: readonly string[], active: (index: number) => boolean,
    choose: (index: number) => void): void {
    const labelW = this.settingLabel(row), half = (row.w - labelW - 8 * (names.length - 1)) / names.length;
    names.forEach((name, index) =>
      button(this.overlay, `settings/${id}${index}`, new Rect(row.x + labelW + (half + 8) * index, row.y, half, row.h),
        name, () => choose(index), ButtonStyle.Default, true, undefined, active(index)));
  }
  private settingLabel(row: Rect): number {
    return Math.round(row.w * (this.touchInput ? 0.4 : 0.44));
  }
  /** Words of a settings row: on two smaller lines where one does not fit a narrow window, never cut. */
  private settingWords(r: Rect, words: string, ink: Color, align = Align.Start): void {
    const c = this.overlay;
    if (c.textWidth(words, 13) <= r.w || r.h < 30) {
      c.text(r, c.elideText(words, r.w, 13), ink, 13, false, align);
      return;
    }
    const rows = wrapText(c, words, r.w, 12, 2);
    rows.forEach((row, i) => c.text(new Rect(r.x, r.y + (r.h - rows.length * 14) / 2 + i * 14, r.w, 14), row, ink, 12, false, align));
  }
  /** A label, and a value in a well between a minus and a plus that walk `steps`. */
  private settingStepper<T extends number | undefined>(theme: Theme, id: string, label: string, steps: readonly T[], value: T,
    shown: string, set: (value: T) => void): (row: Rect) => void {
    return (row) => {
      const labelW = this.settingLabel(row), knob = this.touchInput ? touchTarget : 36, x = row.x + labelW,
        valueW = row.w - labelW - 2 * knob - 8, at = steps.indexOf(value);
      this.settingWords(new Rect(row.x, row.y, labelW - 6, row.h), label, theme.text);
      button(this.overlay, `settings/${id}/less`, new Rect(x, row.y, knob, row.h), '\u2212',
        () => set(stepped(steps, value, -1)), ButtonStyle.Default, at !== 0);
      const face = new Rect(f(x + knob + 4), row.y, valueW, row.h);
      well(this.overlay, face, undefined, { cut: 3 });
      this.settingWords(new Rect(face.x + 4, face.y, face.w - 8, face.h), shown, theme.text, Align.Center);
      button(this.overlay, `settings/${id}/more`, new Rect(f(x + knob + 8 + valueW), row.y, knob, row.h), '+',
        () => set(stepped(steps, value, 1)), ButtonStyle.Default, at !== steps.length - 1);
    };
  }
  /** Reset to the defaults: the invasion's and Odin's dials alike. */
  private resetDifficulty(row: Rect): void {
    button(this.overlay, `settings/${this.difficultyPage === 'Odin' ? 'odin' : 'invasion'}/reset`, row, 'Reset to the defaults', () => {
      resetInvasion();
      resetOdin();
      this.message = '';
    });
  }
  /**
   * Odin's settings, the other half of the player's difficulty: the mana a Give life costs, a kill gives back and each
   * second gives back, his mana at most and how fast he gains levels (`setOdinDials`), applied at once.
   */
  private odinRows(theme: Theme): ((row: Rect) => void)[] {
    const dials = odinDials(),
      changed = (change: Parameters<typeof changeOdin>[0]) => {
        changeOdin(change);
        this.message = '';
      },
      cost = dials.giveLife ?? manaRules.giveLife,
      perKill = dials.perKill ?? manaRules.perKill,
      perSecond = dials.perSecond ?? manaRules.perSecond,
      most = dials.most ?? manaRules.most;
    return [
      this.settingStepper(theme, 'odin/give-life', 'Give life costs', odinSteps.giveLife, cost, `${cost} mana`,
        (giveLife) => changed({ giveLife })),
      this.settingStepper(theme, 'odin/kill', 'Mana a kill gives', odinSteps.perKill, perKill, `+${perKill}`,
        (value) => changed({ perKill: value })),
      this.settingStepper(theme, 'odin/second', 'Mana each second', odinSteps.perSecond, perSecond, `+${perSecond}`,
        (value) => changed({ perSecond: value })),
      this.settingStepper(theme, 'odin/most', 'Mana at most', odinSteps.most, most, `${most}`, (value) => changed({ most: value })),
      this.settingStepper(theme, 'odin/levels', 'Level pace', odinSteps.levels, dials.levels, `\u00d7${dials.levels}`,
        (levels) => changed({ levels })),
      (row) => this.resetDifficulty(new Rect(f(row.x + (row.w + 8) / 2), row.y, (row.w - 8) / 2, row.h)),
    ];
  }
  /** The experiments: one On/Off row each (`experiment-settings.ts`), applied at once. */
  private experimentRows(theme: Theme): ((row: Rect) => void)[] {
    return experimentNames.map(([key, name]) => (row: Rect) => {
      this.settingWords(new Rect(row.x, row.y, this.settingLabel(row) - 6, row.h), name, theme.text);
      const words = experimentWords[key];
      this.settingPair(row, `experiments/${key}/`, words ?? ['On', 'Off'],
        (index) => words ? experimentChoice(key) === index : (index === 0) === experimentOn(key),
        (index) => words ? chooseExperiment(key, index) : changeExperiment(key, index === 0));
    });
  }
  private invasionRows(theme: Theme, game: boolean): ((row: Rect) => void)[] {
    const dials = invasionDials(),
      labelOf = (row: Rect) => this.settingLabel(row),
      changed = (change: Parameters<typeof changeInvasion>[0]) => {
        changeInvasion(change);
        this.message = '';
      };
    const pair = (row: Rect, id: string, names: readonly [string, string], active: (index: number) => boolean,
      choose: (index: number) => void) => this.settingPair(row, `invasion/${id}`, names, active, choose);
    const stepper = <T extends number | undefined>(id: string, label: string, steps: readonly T[], value: T, shown: string,
      set: (value: T) => void) => this.settingStepper(theme, `invasion/${id}`, label, steps, value, shown, set);
    const perHour = (share: number) => `+${Math.round(share * 100)}% an hour`;
    return [
      (row) => {
        this.overlay.text(new Rect(row.x, row.y, labelOf(row), row.h), 'Stream', theme.text, 13);
        pair(row, 'stream/', ['On', 'Off'], (index) => (index === 0) === dials.stream, (index) => changed({ stream: index === 0 }));
      },
      stepper('gap', 'Between groups', invasionSteps.gap, dials.gap,
        `every ${dials.gap ?? siegeRaids.gapLeast} s`, (gap) => changed({ gap })),
      stepper('quiet', 'Longest quiet', invasionSteps.quiet, dials.quiet, dials.quiet ? `at most ${dials.quiet} s` : 'none',
        (quiet) => changed({ quiet })),
      stepper('size', 'Group size', invasionSteps.size, dials.size, `\u00d7${dials.size}`, (size) => changed({ size })),
      stepper('growth', 'Growth per hour', invasionSteps.growth, dials.growth, perHour(dials.growth), (growth) => changed({ growth })),
      stepper('thicken', 'Thickens by', invasionSteps.thicken, dials.thicken, `+${dials.thicken} each minute`, (thicken) => changed({ thicken })),
      stepper('pace', 'More often per hour', invasionSteps.pace, dials.pace, perHour(dials.pace), (pace) => changed({ pace })),
      stepper('harden', 'Hardens by', invasionSteps.harden, dials.harden, `+${Math.round(dials.harden * 100)}% each minute`,
        (harden) => changed({ harden })),
      stepper('harden-from', 'Hardens from', invasionSteps.hardenFrom, dials.hardenFrom, `from minute ${dials.hardenFrom}`,
        (hardenFrom) => changed({ hardenFrom })),
      (row) => {
        this.overlay.text(new Rect(row.x, row.y, labelOf(row), row.h), 'Elite groups', theme.text, 13);
        pair(row, 'elites/', ['On', 'Off'], (index) => (index === 0) === dials.elites, (index) => changed({ elites: index === 0 }));
      },
      (row) => {
        this.settingWords(new Rect(row.x, row.y, labelOf(row) - 6, row.h), 'Grows with your strength', theme.text);
        pair(row, 'might/', ['On', 'Off'], (index) => (index === 0) === dials.might, (index) => changed({ might: index === 0 }));
      },
      (row) => {
        this.overlay.text(new Rect(row.x, row.y, labelOf(row), row.h), 'Mix', theme.text, 13);
        pair(row, 'mix/', ['Brutes', 'Spitters'], (index) => (index === 0 ? dials.brutes : dials.ranged),
          (index) => changed(index === 0 ? { brutes: !dials.brutes } : { ranged: !dials.ranged }));
      },
      // The days of battle (`raid-rounds.ts`): the night, the day's length, growth and hardening.
      stepper('round-breather', 'Night', invasionSteps.roundBreather, dials.roundBreather, `${dials.roundBreather} s`,
          (roundBreather) => changed({ roundBreather })),
        stepper('round-day', 'Day length', invasionSteps.dayScale, dials.dayScale, `×${dials.dayScale}`,
          (dayScale) => changed({ dayScale })),
        stepper('round-growth', 'Growth each day', invasionSteps.roundGrowth, dials.roundGrowth,
          `+${Math.round(dials.roundGrowth * 100)}% each day`, (roundGrowth) => changed({ roundGrowth })),
        stepper('round-harden', 'Days harden by', invasionSteps.roundHarden, dials.roundHarden,
          `+${Math.round(dials.roundHarden * 100)}% each day`, (roundHarden) => changed({ roundHarden })),
      // The campaign in steps (`campaign-steps.ts`): how much harder each step is than the one before.
      ...(experimentOn('steps') ? [
        stepper('step-harden', 'Each step harder by', invasionSteps.stepHarden, dials.stepHarden,
          `+${Math.round(dials.stepHarden * 100)}% each step`, (stepHarden) => changed({ stepHarden })),
      ] : []),
      (row) => {
        const wide = (row.w - 8) / 2;
        button(this.overlay, 'settings/invasion/send', new Rect(row.x, row.y, wide, row.h), 'Send a group now', () => {
          this.message = this.active()?.command('invasion.send-group') ? 'A group sets out.' : 'No group can set out yet.';
        }, ButtonStyle.Primary, game);
        this.resetDifficulty(new Rect(f(row.x + wide + 8), row.y, wide, row.h));
      },
    ];
  }
  private transition(next: SceneId): void {
    this.hoveredTitleItem = '';
    if (this.settingsOpen) this.active()?.command('session.freeze', 'off');
    this.settingsOpen = false;
    this.clearStage();
    this.overlay.cancelPointer();
    this.overlayPointer = false;
    this.titleSound?.fadeOut();
    const active = this.active();
    if (active) {
      active.onRoundBoundary = undefined;
      if (this.current === 'Game') this.retireEndedRun();
      active.event(emptyEvent('PointerCancel'));
      active.command('session.suspend');
    }
    this.message = '';
    if (next === 'Game') {
      const prepared = this.newGame ? this.prepared?.app : undefined;
      this.prepared = undefined;
      if (prepared) {
        prepared.command('session.freeze', 'off');
        this.retire(this.gameSession);
        this.gameSession = prepared;
        this.autosaveOfRun = false;
      } else if (this.newGame || !this.gameSession || (this.continueGame && this.loadPath)) {
        const candidate = this.services.createApplication({
          ...this.options,
          ...(this.newGame && this.newSeed !== undefined ? { seed: this.newSeed } : {}),
          epilogue: this.stagedEnding,
          startDay: this.stagedDay,
        });
        this.stagedEnding = undefined;
        this.stagedDay = undefined;
        if (this.continueGame && !candidate.command('session.load', this.loadPath)) {
          this.message = 'Could not load the saved game.';
          next = 'Title';
          candidate.dispose();
        } else if (this.continueGame && candidate.command('session.ended')) {
          // A save of a run already over (written before such saves were refused) is not reopened.
          candidate.command('session.retire-save', this.loadPath);
          this.message = 'That run is over.';
          next = 'Title';
          candidate.dispose();
        } else {
          this.autosaveOfRun = this.continueGame && this.loadPath === this.slotPath(autoSlot);
          this.retire(this.gameSession);
          this.gameSession = candidate;
        }
      }
      this.newGame = this.continueGame = false;
    } else if (next !== 'Title') {
      const launch = {
        ...this.options,
        buildingStudio: false,
        buildingFile: '',
        combatScenario: next === 'CombatSimulator' ? (matchingPreset(this.combatSetup) ?? 'custom') : undefined,
        combatSetup: next === 'CombatSimulator' ? this.combatSetup : undefined,
      };
      this.retire(this.editorSession);
      this.editorSession = this.services.createApplication(launch);
    }
    this.current = next;
    const session = this.active();
    if (session) {
      if (next === 'Game') session.onRoundBoundary = () => this.save(autoSlot);
      session.setTouchInput?.(this.touchInput);
      session.command('session.resume');
    }
    if (this.current === 'Title') {
      this.retire(this.editorSession);
      this.editorSession = undefined;
      this.preparePreview();
    }
    this.stage();
  }
  private save(slot: number): boolean {
    const auto = slot === autoSlot;
    if (this.current !== 'Game' || !this.gameSession) return false;
    if (this.retireEndedRun()) return false;
    const ok = this.gameSession.command(auto ? 'session.save-later' : 'session.save', this.slotPath(slot));
    if (ok) {
      // Only a save the player asked for pays for a picture of the scene.
      if (auto) this.services.clearSaveShot(this.slotPath(slot));
      else this.services.captureSave(this.slotPath(slot), (on) => this.worldOnly(on));
      this.services.syncSave();
    }
    if (ok && auto) this.autosaveOfRun = true;
    if (ok && !auto) this.currentSlot = slot;
    this.message = ok ? (auto ? 'Autosaved.' : 'Game saved.') : 'Could not save the game.';
    this.messageUntil = this.lastFrame + (auto && ok ? 1.5 : 2.5);
    return ok;
  }
  /** True once the run in play has ended; the autosave written during it is then marked so Continue skips it. */
  private retireEndedRun(): boolean {
    if (!this.gameSession?.command('session.ended')) return false;
    if (this.autosaveOfRun && this.gameSession.command('session.retire-save', this.slotPath(autoSlot))) {
      this.autosaveOfRun = false;
      this.services.syncSave();
    }
    return true;
  }
  private preparePreview(): void {
    this.preview?.dispose();
    this.preview = undefined;
    this.titlePlay = undefined;
    if (!titleBackdrop.liveWorld) {
      // The saga's sleeping giant stands in for the live world: no town is made for the title.
      this.giant ??= new TitleGiant(this.tvg);
      if (!this.titleSound) this.titleSound = this.services.createSound();
      this.titleSound.fadeIn();
      return;
    }
    // The title is always its own world, the designed founding shore, whatever save or seed the game has (the user,
    // 2026-11-29: "And this must be independent of the game's save state."); a save is read only when it is loaded.
    this.preview = this.services.createPreview(this.services.designedWorldSeed);
    this.preview.pickScenePerson(-1);
    this.titlePlay = startTitlePlay(this.preview);
    if (!this.titleSound) this.titleSound = this.services.createSound();
    this.titleSound.fadeIn();
  }

  private static ease(t: number): number {
    t = f(Math.max(0, Math.min(1, t)));
    return f(f(t * t) * f(3 - f(2 * t)));
  }
  private static blend(a: Camera, b: Camera, t: number): Camera {
    t = SceneApplication.ease(t);
    return {
      x: f(a.x + f(f(b.x - a.x) * t)),
      y: f(a.y + f(f(b.y - a.y) * t)),
      zoom: f(a.zoom + f(f(b.zoom - a.zoom) * t)),
    };
  }
  private settlementCamera(): Camera {
    if (!this.preview) throw new Error('The title must own a preview world.');
    const p = this.preview.state().map().camp();
    return { x: f(f(p.x - p.y) * 32), y: f(f(f(p.x + p.y) * 16) - 32), zoom: f(1.4) };
  }
  private prepareSave(path: string): void {
    const pending = path ? this.services.prepareSavedWorld?.(path) : undefined;
    this.preparingSave = pending;
    if (!pending) return;
    const ready = () => { if (this.preparingSave === pending) this.preparingSave = undefined; };
    void pending.then(ready, ready);
  }
  /** `saga` tells the opening story first; scripted starts go straight to the shore. */
  private beginGame(continuing: boolean, slot?: number, saga = false): void {
    if (this.intro !== 'None' || this.current !== 'Title') return;
    this.sagaWanted = saga && !continuing;
    this.newGame = !continuing;
    this.mapReady = this.mapRead = false;
    this.newSeed = undefined;
    if (!continuing && !this.options.mapFile) {
      // The map is laid on a worker (begun at startup), so neither the saga nor its end stalls on it.
      const seed = (this.newSeed = worldSeed(this.options, this.services));
      void layWorldInBackground(seed).then(() => {
        if (this.newSeed === seed) this.mapReady = true;
      });
    }
    this.continueGame = continuing;
    const inMemory = this.gameSession && !this.gameSession.command('session.ended');
    const loadSlot = continuing ? (slot ?? (inMemory ? undefined : this.titleSlot())) : undefined;
    this.loadPath = loadSlot === undefined ? '' : this.slotPath(loadSlot);
    this.prepareSave(this.loadPath);
    // Without a save, Continue resumes the session already in memory and keeps its slot.
    if (this.loadPath || !continuing) this.currentSlot = loadSlot === autoSlot ? undefined : loadSlot;
    this.intro = 'Cover';
    this.introTime = 0;
    this.overlay.cancelPointer();
    if (this.preview) {
      this.introFrom = { ...this.preview.view() };
      this.introTo = this.settlementCamera();
    }
  }
  private drawSagaCaption(width: number, height: number): void {
    const saga = this.saga;
    if (!saga) return;
    const { text, shown } = saga.caption(),
      top = saga.captionTop(width, height),
      band = f(height - top),
      ink = { r: 236, g: 226, b: 204, a: Math.trunc(255 * shown) };
    if (text && shown > 0) {
      const size = Math.min(34, Math.max(14, band * 0.3)),
        fit = f(width - 32) / Math.max(1, this.overlay.textWidth(text, size));
      this.overlay.text(
        new Rect(8, f(top + band * 0.18), f(width - 16), f(band * 0.5)),
        text,
        ink,
        f(size * Math.min(1, fit)),
        false,
        Align.Center,
      );
    }
    const skip = new Rect(f(width - 96), f(height - 38), 84, 28);
    button(this.overlay, 'saga-skip', skip, 'Skip', () => this.saga?.skip(), ButtonStyle.Quiet);
    this.overlay.requestAnimationFrame();
  }
  /**
   * The saga is over (or skipped): no black and no frozen second. Its shore picture stays over the live world,
   * framed as wide as it was drawn, and thins away while the camera settles on Odin; the player can move at once.
   */
  private arrive(width: number, height: number): void {
    const saga = this.saga;
    this.saga = undefined;
    this.overlay.cancelPointer();
    this.overlayPointer = false;
    this.intro = 'None';
    this.fog = 0;
    saga?.hold(width, height);
    this.transition('Game');
    const session = this.gameSession;
    if (this.current !== 'Game' || !session) {
      saga?.dispose();
      return;
    }
    session.command('session.focus-settlement');
    // The game opens at its closest view, the least to build, as it was drawn behind the saga (the user, 2026-12-03:
    // "zoom in as far as it goes so it loads faster"), then draws back to a view fit for play once the saga has thinned
    // (the user, the same day: "after the game starts, adjust the camera to show a suitable view").
    session.property('zoom', arrivalRules.zoom);
    this.arrival = { saga, time: 0, from: arrivalRules.zoom, to: arrivalRules.play, set: arrivalRules.zoom };
    session.command('session.arrival', 'on');
    this.stage();
  }
  private advanceArrival(dt: number, width: number, height: number): void {
    const arrival = this.arrival,
      session = this.gameSession;
    if (!arrival) return;
    arrival.time += dt;
    if (arrival.saga) {
      const shown = 1 - SceneApplication.ease(f(arrival.time / arrivalRules.dissolve));
      if (shown > 0 && this.current === 'Game') arrival.saga.leave(shown, width, height);
      else {
        // Leaving the game already detached the saga when the title was staged.
        if (this.current === 'Game') this.root.remove(arrival.saga.paint);
        arrival.saga.dispose();
        arrival.saga = undefined;
      }
    }
    // A player who takes the zoom keeps it: the settling camera lets go.
    const zoom = session?.properties().find((property) => property.id === 'zoom')?.value ?? arrival.to,
      taken = Math.abs(zoom - arrival.set) > 1e-3,
      t = SceneApplication.ease(f(Math.max(0, arrival.time - arrivalRules.wait) / arrivalRules.settle));
    if (!taken && session && this.current === 'Game') {
      arrival.set = f(arrival.from * (arrival.to / arrival.from) ** t);
      session.property('zoom', arrival.set);
    }
    if (!arrival.saga && (taken || arrival.time >= arrivalRules.wait + arrivalRules.settle || this.current !== 'Game')) {
      this.arrival = undefined;
      session?.command('session.arrival', 'off');
    }
  }
  private clearStage(): void {
    this.root.remove();
    this.hud?.remove();
    this.mountedHudSession = undefined;
  }
  private stage(): void {
    this.clearStage();
    this.overlay.invalidatePaint();
    const session = this.active();
    // Opaque story panels replace the world, so the GPU must not draw it underneath.
    if (this.saga) this.root.add(this.saga.paint);
    else if (session) {
      if (this.hud && session.separateHud) {
        this.hud.add(session.separateHud());
        this.mountedHudSession = session;
      }
      this.root.add(session.scene());
      // The last saga picture lies over the live world while it thins away.
      if (this.arrival?.saga) this.root.add(this.arrival.saga.paint);
    } else if (this.preview) this.root.add(this.preview.worldScene());
    else if (this.current === 'Title' && this.giant) this.root.add(this.giant.paint);
    (this.hud ?? this.root).add(this.overlay.scene());
  }
  /**
   * While the saga plays (the user, 2026-12-03: "load in the background while the saga plays"), the new game is made
   * a moment in, once its first picture stands, its world's first drawing built a few milliseconds a frame after it
   * (`prebuild`), and drawn once off screen, frozen and silent; the saga's end then only swaps it in.
   */
  private prepareGame(width: number, height: number): void {
    if (!this.newGame || this.introTime < 0.3 || (this.newSeed !== undefined && !this.mapReady)) return;
    if (!this.prepared && this.newSeed !== undefined && !this.mapRead) {
      // The laid map is read on a frame of its own, the game made on the next.
      this.mapRead = true;
      readLaidWorld(this.newSeed);
    } else if (!this.prepared) {
      const app = this.services.createApplication({ ...this.options, ...(this.newSeed !== undefined ? { seed: this.newSeed } : {}), epilogue: this.stagedEnding, startDay: this.stagedDay });
      this.stagedEnding = undefined;
      this.stagedDay = undefined;
      app.command('session.suspend');
      app.command('session.freeze', 'on');
      app.setTouchInput?.(this.touchInput);
      app.command('session.focus-settlement');
      app.property('zoom', arrivalRules.zoom);
      this.prepared = { app, drawn: false };
    } else if (!this.prepared.drawn && (this.prepared.app.prebuild?.(width, height, this.lastFrame, prebuildBudget) ?? true)) {
      this.prepared.drawn = true;
      this.prepared.app.render(width, height, this.lastFrame);
    }
  }
  private advanceIntro(dt: number, width: number, height: number): void {
    this.introTime += dt;
    if (this.intro === 'Saga') {
      this.prepareGame(width, height);
      if (this.saga?.advance(dt, width, height)) return;
      this.arrive(width, height);
      return;
    }
    if (this.intro === 'Cover') {
      this.preview?.setView(SceneApplication.blend(this.introFrom, this.introTo, f(this.introTime / 1.6)));
      this.fog = SceneApplication.ease(f(this.introTime / 0.7));
      if (this.introTime >= 0.7) {
        this.intro = this.sagaWanted ? 'Saga' : 'Loading';
        this.introTime = 0;
        if (this.sagaWanted) {
          this.sagaWanted = false;
          this.titleSound?.fadeOut();
          this.saga = new IntroSaga(this.tvg, reducedMotionPreferred());
          this.saga.advance(0, width, height);
          this.stage();
        }
      }
    } else if (this.intro === 'Loading') {
      this.fog = 1;
      if (this.introTime < 0.18 || this.preparingSave) return;
      this.transition('Game');
      if (this.current !== 'Game') {
        this.intro = 'None';
        this.fog = 0;
        return;
      }
      const session = this.gameSession;
      if (!session) throw new Error('The game scene must own a session.');
      session.command('session.freeze', 'on');
      session.command('session.focus-settlement');
      for (const property of session.properties()) {
        if (property.id === 'camera.x') this.introTo.x = f(property.value);
        if (property.id === 'camera.y') this.introTo.y = f(property.value);
        if (property.id === 'zoom') this.introTo.zoom = f(property.value);
      }
      this.introFrom = { ...(this.preview?.view() ?? this.introTo) };
      this.intro = 'Reveal';
      this.introTime = 0;
    } else if (this.intro === 'Reveal') {
      const camera = SceneApplication.blend(this.introFrom, this.introTo, f(this.introTime / 1.1));
      this.gameSession?.property('camera.x', camera.x);
      this.gameSession?.property('camera.y', camera.y);
      this.gameSession?.property('zoom', camera.zoom);
      this.fog = f(1 - SceneApplication.ease(f(this.introTime / 1.1)));
      if (this.introTime >= 1.1) {
        this.intro = 'None';
        this.fog = 0;
        this.gameSession?.command('session.freeze', 'off');
      }
    }
  }
  dispose(): void {
    this.clearStage();
    this.root.dispose();
    this.hud?.dispose();
    this.overlay.dispose();
    this.gameSession?.dispose();
    this.gameSession = undefined;
    this.editorSession?.dispose();
    this.editorSession = undefined;
    this.preview?.dispose();
    this.preview = undefined;
    this.saga?.dispose();
    this.saga = undefined;
    this.prepared?.app.dispose();
    this.prepared = undefined;
    this.newSeed = undefined;
    this.giant?.dispose();
    this.giant = undefined;
    this.arrival?.saga?.dispose();
    this.arrival = undefined;
    this.titleSound?.dispose();
    this.titleSound = undefined;
    for (const session of this.retiring) session.app.dispose();
    this.retiring = [];
  }
}
