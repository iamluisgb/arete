import { defineConfig, configDefaults } from 'vitest/config';

// Node 25+ trae un localStorage propio en globalThis que tapa el de jsdom: sin
// el flag, cualquier test que toque localStorage cae con "reading 'clear'".
// Solo se pasa donde Node lo conoce, para no romper versiones anteriores.
const WEBSTORAGE_OFF = '--no-experimental-webstorage';
const execArgv = process.allowedNodeEnvironmentFlags.has(WEBSTORAGE_OFF) ? [WEBSTORAGE_OFF] : [];

export default defineConfig({
  // Lo mismo que el importmap de app.html: el motor 3D importa 'three' sin instalarlo.
  resolve: { alias: [
    { find: /^three$/, replacement: new URL('./js/vendor/three/three.module.min.js', import.meta.url).pathname },
    { find: /^three\/addons\//, replacement: new URL('./js/vendor/three/addons/', import.meta.url).pathname },
  ] },
  test: {
    environment: 'jsdom',
    // Los Workers llevan sus tests con node --test (npm run test:workers).
    exclude: [...configDefaults.exclude, 'workers/**'],
    poolOptions: {
      forks: { execArgv },
      threads: { execArgv },
    },
  },
});
