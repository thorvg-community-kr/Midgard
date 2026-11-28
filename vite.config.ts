import { defineConfig } from 'vite';
import { fileURLToPath, URL } from 'node:url';
import { audioWorkletStale, buildAudioWorklet } from './scripts/audio-worklet-build.mjs';
export default defineConfig({
  // Keep local development at /; Pages supplies its repository or custom-domain base.
  base: process.env.VITE_BASE_PATH || '/',
  resolve: {
    alias: Object.fromEntries(
      ['content', 'engine', 'native-renderer', 'native-ui', 'native-editors', 'native-audio'].map((name) => [
        `@goldfantasy/${name}`,
        fileURLToPath(new URL(`./packages/${name}/src/index.ts`, import.meta.url)),
      ]),
    ),
  },
  build: { target: 'es2022' },
  optimizeDeps: { exclude: ['@thorvg/webcanvas'] },
  server: { fs: { strict: true } },
  plugins: [
    {
      // The audio-thread mixer is a built file. A dev server that outlives a change to its sources would go on
      // serving the old one, which reads every cue number by the old list: rebuild it before it is served.
      name: 'fresh-audio-mixer',
      apply: 'serve',
      configureServer(server) {
        server.middlewares.use(async (request, _response, next) => {
          if (request.url?.split('?')[0].endsWith('/vendor/goldfantasy-audio.js') && audioWorkletStale())
            await buildAudioWorklet().catch((error: unknown) =>
              server.config.logger.error(`Audio mixer rebuild failed: ${String(error)}`),
            );
          next();
        });
      },
    },
  ],
});
