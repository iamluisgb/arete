import { defineConfig } from 'vitest/config';

// Node 25+ trae un localStorage propio en globalThis que tapa el de jsdom: sin
// el flag, cualquier test que toque localStorage cae con "reading 'clear'".
// Solo se pasa donde Node lo conoce, para no romper versiones anteriores.
const WEBSTORAGE_OFF = '--no-experimental-webstorage';
const execArgv = process.allowedNodeEnvironmentFlags.has(WEBSTORAGE_OFF) ? [WEBSTORAGE_OFF] : [];

export default defineConfig({
  test: {
    environment: 'jsdom',
    poolOptions: {
      forks: { execArgv },
      threads: { execArgv },
    },
  },
});
