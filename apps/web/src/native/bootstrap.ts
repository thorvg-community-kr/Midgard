import { type ThorVGNamespace } from '@thorvg/webcanvas';
import { initializeWebCanvas } from './startup-canvas';
import { Context, loadKoreanFont, loadNativeFonts, type NativeFontMetrics } from '../../../../packages/native-ui/src';
import { setLocale, storedLocale } from '../../../../packages/localization/src/index';
import { WorldRenderer } from '../../../../packages/native-renderer/src/world-renderer';
import { sounds } from '../../../../packages/native-audio/src/sound-library';
import { BrowserSoundDevice, disposeNativeAudio } from '../../../../packages/native-audio/src/browser-audio';
import { WorldMap } from '../../../../packages/engine/src/world-map';
import { validateShoreRecipe } from '../../../../packages/engine/src/saved-shore';
import { newOdinTown } from '../../../../packages/engine/src/odin-player';
import { Town } from '../../../../packages/engine/src/town';
import { layWorldInBackground } from './laid-world-request';
import { designedWorldSeed } from '../../../../packages/engine/src/ymir-born';
import { GameApp } from './game-app';
import { GameApplication, finishPendingSaves, loadSavedTown, startsWithOdin, worldSeed } from './game-application';
import { SceneApplication } from './scene-application';
import { BuildingFiles } from './building-files';
import { BrowserFiles } from './browser-files';
import { BrowserHost } from './browser-host';
import {
  defaultLaunchOptions,
  type Application,
  type LaunchOptions,
  type SceneServices,
} from './application-contracts';
export function createNativeServices(
  tvg: ThorVGNamespace,
  fonts: NativeFontMetrics,
  files: BrowserFiles,
  frame?: () => Pick<BrowserHost, 'capture' | 'present' | 'pixelRatio'> | undefined,
): SceneServices {
  const buildings = new BuildingFiles(files);
  const gameServices = {
    buildings,
    files,
    sounds,
    createContext: () => new Context(tvg, fonts),
    createRenderer: () => {
      const renderer = new WorldRenderer(tvg);
      renderer.pixelRatio = frame?.()?.pixelRatio ?? renderer.pixelRatio;
      return renderer;
    },
  };
  const randomDevice = () => crypto.getRandomValues(new Uint32Array(1))[0];
  let titleTown: { seed: number; town: Town } | null = null;
  const applicationServices = {
    tvg,
    files,
    loadBuildingAssets: (directory: string) => buildings.loadDirectory(directory || undefined),
    createGame: (world: number | Town, withOdin = false) => new GameApp(withOdin && typeof world === 'number' ? newOdinTown(world) : world, gameServices),
    createSound: () => new BrowserSoundDevice(),
    designedWorldSeed,
    randomDevice,
    frameTime: () => performance.now() / 1000,
  };
  const services: SceneServices = {
    createApplication: (options: LaunchOptions) =>
      options.titleScreen
        ? new SceneApplication(options, tvg, fonts, services)
        : new GameApplication(options, applicationServices),
    // The title's scene: its town is set once and never moves, so a return to the title reuses it instead of
    // copying the world again.
    createPreview: (seed) => {
      if (titleTown?.seed !== seed) titleTown = { seed, town: newOdinTown(seed, true) };
      return new GameApp(titleTown.town, gameServices);
    },
    prepareSavedWorld(path) {
      try {
        const text = files.readSync(path);
        if (!text.startsWith('{')) return;
        const data = JSON.parse(text);
        if (data?.format !== 'GoldFantasy-round-1') return;
        validateShoreRecipe(data.shore);
        const { seed, width, height, layout } = data.shore;
        return layWorldInBackground({ seed, width, height, layout });
      } catch {
        // The normal slot reader reports an invalid or unavailable save when it is opened.
        return;
      }
    },
    loadPreview(preview, path) {
      if (!(preview instanceof GameApp)) return false;
      try {
        preview.town = loadSavedTown(files.readSync(path));
        return true;
      } catch {
        return false;
      }
    },
    createSound: applicationServices.createSound,
    exists: (path) => files.exists(path),
    savedAt: (path) => {
      try {
        const meta: unknown = JSON.parse(files.readSync(path + '.meta', 4096));
        if (typeof meta === 'object' && meta !== null && 'time' in meta && typeof meta.time === 'number')
          return meta.time;
      } catch {
        // Saves written before slots carry no metadata.
      }
      return 0;
    },
    runOver: (path) => {
      try {
        const meta: unknown = JSON.parse(files.readSync(path + '.meta', 4096));
        return typeof meta === 'object' && meta !== null && 'over' in meta && meta.over === true;
      } catch {
        return false;
      }
    },
    captureSave: (path, worldOnly) => {
      const host = frame?.();
      let shot = '';
      if (host) {
        try {
          worldOnly(true);
          shot = host.capture();
        } catch (error) {
          console.error(error);
        } finally {
          worldOnly(false);
          // Repaint with the interface so the bare frame is never shown.
          host.present();
        }
      }
      // An empty record clears the picture of the save this one replaced.
      files.stage(path + '.shot', shot);
    },
    clearSaveShot: (path) => {
      if (files.exists(path + '.shot') && files.readSync(path + '.shot', 1024 * 1024)) files.stage(path + '.shot', '');
    },
    saveShot: (path) => {
      try {
        const shot = files.readSync(path + '.shot', 1024 * 1024),
          data = shot.slice(shot.indexOf(',') + 1);
        if (!shot.startsWith('data:image/jpeg;base64,') || !data) return undefined;
        return Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      } catch {
        return undefined;
      }
    },
    preferenceSavePath: () => '/saves/current.goldfantasy',
    randomDevice,
    designedWorldSeed,
    syncSave: () => {
      void files.sync().catch((error) => console.error(error));
    },
  };
  return services;
}
export interface NativeRuntime {
  host: BrowserHost;
  app: Application;
  tvg: ThorVGNamespace;
  files: BrowserFiles;
  dispose(): Promise<void>;
}
export async function startNativeGame(
  element: HTMLCanvasElement,
  options: Partial<LaunchOptions> = {},
  renderer: 'gl' | 'wg' = 'gl',
  preparedCanvas?: ThorVGNamespace,
  autoStart = true,
): Promise<NativeRuntime> {
  const tvg = preparedCanvas ?? (await initializeWebCanvas(renderer));
  let files: BrowserFiles | undefined, host: BrowserHost | undefined;
  let closed = false;
  try {
    const fonts = await loadNativeFonts(tvg);
    if (storedLocale() === 'KR')
      // A failed download leaves the game playable in English.
      await loadKoreanFont(tvg, fonts).then(
        () => setLocale('KR'),
        (error) => console.error(error),
      );
    files = await BrowserFiles.open();
    const services = createNativeServices(tvg, fonts, files, () => host),
      launch = { ...defaultLaunchOptions(), titleScreen: true, ...options };
    if (launch.world === 'Random' && launch.seed === undefined) launch.seed = services.randomDevice();
    // A new game's map is laid on a worker, so neither the title nor the saga stalls on it (`laid-world-request.ts`).
    const world = startsWithOdin(launch)
      ? layWorldInBackground(worldSeed(launch, services))
      : WorldMap.prepare(worldSeed(launch, services), 176, 176, false, () => closed);
    if (!launch.titleScreen) await world;
    const app = services.createApplication(launch);
    if (app instanceof SceneApplication && app.startsOnTitleArt()) {
      // The giant needs no terrain. Warm it while the player uses the menu or watches the saga.
      void world.catch((error) => console.warn('World preparation will be retried on game start.', error));
    } else await world;
    host = new BrowserHost(element, tvg, app, { autoStart });
    const runtime: NativeRuntime = {
      host,
      app,
      tvg,
      files,
      async dispose() {
        if (closed) return;
        closed = true;
        try {
          host!.dispose();
          await finishPendingSaves(files!);
          await files!.sync();
        } finally {
          await files!.close();
          await disposeNativeAudio();
          tvg.term();
        }
      },
    };
    window.addEventListener(
      'pagehide',
      () => {
        void runtime.dispose();
      },
      { once: true },
    );
    return runtime;
  } catch (error) {
    closed = true;
    host?.dispose();
    await files?.close();
    await disposeNativeAudio();
    tvg.term();
    throw error;
  }
}
