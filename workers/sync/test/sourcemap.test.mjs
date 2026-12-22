// El sourcemap sube en el deploy normal (sin --upload-source-maps) y el Worker no lo sirve.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../src/index.js';
import { env, req } from './harness.mjs';

test('la configuración sube el sourcemap y no publica ficheros', () => {
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  assert.match(cfg, /"upload_source_maps":\s*true/);
  assert.doesNotMatch(cfg, /"(assets|site)"\s*:/);
});

test('pedir el sourcemap al Worker da 404', async () => {
  for (const path of ['/index.js.map', '/src/index.js']) {
    const r = await worker.fetch(req('GET', path), env());
    assert.equal(r.status, 404, path);
  }
});
