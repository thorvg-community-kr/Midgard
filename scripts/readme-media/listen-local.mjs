import { once } from 'node:events';

/** Let the OS choose the loopback port. Vite's listen() substitutes its default for zero. */
export async function listenLocal(vite) {
  const http = vite.httpServer;
  const ready = once(http, 'listening');
  http.listen(0, '127.0.0.1');
  await ready;
}
