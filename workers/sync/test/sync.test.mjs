// Tests del sync de Raiatech para Areté, sobre el arnés de harness.mjs: SQLite de verdad con las
// mismas migraciones y un R2 en memoria que falla si se lista.
// Lo que más importa: que el If-Match sea atómico, que nadie lea lo de otro, que las cuotas y
// los topes globales se cumplan y que una licencia caducada solo pueda leer.
//
//   npm test   (desde workers/sync)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { purge, usage, checkLicense } from '../src/index.js';
import { env, req } from './harness.mjs';

const P1 = 'a'.repeat(43);
const P2 = 'b'.repeat(43);

async function login(e, license = 'ARTE-TEST-0001') {
  const r = await worker.fetch(req('POST', '/v1/sync-token', { body: JSON.stringify({ license }) }), e);
  return { status: r.status, ...(await r.json()) };
}
const bytes = (n, v = 7) => new Uint8Array(n).fill(v);
const put = (e, token, path, n, headers = {}) => worker.fetch(req('PUT', '/v1/o/' + path, { body: bytes(n, n % 250), token, headers }), e);
const get = (e, token, path) => worker.fetch(req('GET', '/v1/o/' + path, { token }), e);

test('token: licencia simulada da token; sin Polar ni simulación, 503; web ajena, 403', async () => {
  const e = env();
  const s = await login(e);
  assert.equal(s.status, 200);
  assert.match(s.token, /^ar-sync-/);
  assert.equal(s.readOnly, false);
  const sinMock = env({ ALLOW_MOCK_LICENSES: '' });
  assert.equal((await login(sinMock)).error, 'not_configured');
  const r = await worker.fetch(req('POST', '/v1/sync-token', { body: JSON.stringify({ license: 'ARTE-TEST-0001' }), origin: 'https://evil.example' }), e);
  assert.equal(r.status, 403);
  // Cuentas de prueba (TEST_LICENSES): solo esas keys exactas, aun sin Polar.
  const prueba = env({ ALLOW_MOCK_LICENSES: '', TEST_LICENSES: 'ARTE-LUIS-AAAA' });
  assert.equal((await login(prueba, 'arte-luis-aaaa')).status, 200);
  assert.equal((await login(prueba, 'ARTE-LUIS-AAAB')).error, 'not_configured');
  // Una licencia que no incluye Areté no entra (sin datos previos no hay ni lectura).
  assert.equal((await login(e, 'ARTE-OTRA-NOSUB')).status, 403);
});

test('objetos: escribir, leer, listar; cada usuario solo ve lo suyo', async () => {
  const e = env();
  const a = await login(e, 'ARTE-USER-AAAA');
  const b = await login(e, 'ARTE-USER-BBBB');
  const w = await put(e, a.token, P1, 100, { 'X-Name': 'nombre-cifrado' });
  assert.equal(w.status, 200);
  const { etag } = await w.json();
  const r = await get(e, a.token, P1);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('ETag'), etag);
  assert.equal(r.headers.get('X-Name'), 'nombre-cifrado');
  assert.equal((await r.arrayBuffer()).byteLength, 100);
  assert.equal((await get(e, b.token, P1)).status, 404);
  const list = await (await worker.fetch(req('GET', '/v1/list', { token: a.token }), e)).json();
  assert.equal(list.items.length, 1);
  assert.equal(e.SYNC._ops.list, 0);
  assert.equal((await worker.fetch(req('GET', '/v1/list', {}), e)).status, 401);
});

test('If-Match: solo gana quien escribió sobre la versión que leyó; If-None-Match crea una vez', async () => {
  const e = env();
  const { token } = await login(e);
  const c1 = await put(e, token, P1, 50, { 'If-None-Match': '*' });
  assert.equal(c1.status, 200);
  assert.equal((await put(e, token, P1, 50, { 'If-None-Match': '*' })).status, 412);
  const { etag } = await c1.json();
  const ok = await put(e, token, P1, 60, { 'If-Match': etag });
  assert.equal(ok.status, 200);
  const viejo = await put(e, token, P1, 70, { 'If-Match': etag });
  assert.equal(viejo.status, 412);
  assert.equal((await viejo.json()).etag, (await ok.json()).etag);
  // If-Match sobre algo que no existe: 412, no se crea a ciegas.
  assert.equal((await put(e, token, P2, 10, { 'If-Match': 'x'.repeat(22) })).status, 412);
  // Lo que perdió no ocupa: solo queda el blob vivo.
  const { results } = await e.DB.prepare('SELECT state FROM blobs').all();
  assert.deepEqual(results.map((r) => r.state), ['live']);
});

test('carrera real: dos escrituras con el mismo If-Match, solo una entra', async () => {
  const e = env();
  const { token } = await login(e);
  const { etag } = await (await put(e, token, P1, 10)).json();
  // El primer PUT de R2 deja colarse al segundo justo antes de mover el puntero.
  let segundo;
  e.SYNC.onPut = async () => { segundo = await put(e, token, P1, 30, { 'If-Match': etag }); };
  const primero = await put(e, token, P1, 20, { 'If-Match': etag });
  const st = [primero.status, segundo.status].sort();
  assert.deepEqual(st, [200, 412]);
});

test('versiones: X-Keep-Versions guarda la anterior y se puede leer', async () => {
  const e = env({ MAX_VERSIONS: '2' });
  const { token } = await login(e);
  for (const n of [10, 20, 30, 40]) await put(e, token, P1, n, { 'X-Keep-Versions': '1' });
  const v = await (await worker.fetch(req('GET', '/v1/versions/' + P1, { token }), e)).json();
  assert.equal(v.versions.length, 2);
  const r = await worker.fetch(req('GET', `/v1/versions/${P1}/${v.versions[0].id}`, { token }), e);
  assert.equal((await r.arrayBuffer()).byteLength, 30);
});

test('cuotas: la del usuario y el tope global; al tope, 507 y no se cobra nada', async () => {
  const e = env({ DATA_QUOTA_BYTES: '100' });
  const { token } = await login(e);
  assert.equal((await put(e, token, P1, 80)).status, 200);
  const lleno = await put(e, token, P2, 30);
  assert.equal(lleno.status, 507);
  assert.equal((await lleno.json()).error, 'quota');
  const g = env({ CAP_STORAGE_BYTES: '50' });
  const t2 = (await login(g)).token;
  assert.equal((await (await put(g, t2, P1, 60)).json()).error, 'capacity');
  const c = env({ CAP_CLASS_A: '1' });
  const t3 = (await login(c)).token;
  assert.equal((await put(c, t3, P1, 5)).status, 200);
  assert.equal((await put(c, t3, P2, 5)).status, 507);
  assert.equal((await usage(c)).refused, 1);
});

test('licencia caducada: solo lectura durante la gracia; después, 403 y la purga lo borra todo', async () => {
  const e = env({ ALLOW_MOCK_LICENSES: '', POLAR_ORG_ID: 'org', SYNC_BENEFIT_IDS: 'ben-arete' });
  let estado = 'granted';
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ status: estado, benefit_id: 'ben-arete' }));
  try {
    const lic = 'POLAR-KEY-0001';
    const { token } = await login(e, lic);
    assert.equal((await put(e, token, P1, 10)).status, 200);
    estado = 'revoked';
    const ro = await login(e, lic);
    assert.equal(ro.status, 200);
    assert.equal(ro.readOnly, true);
    assert.ok(ro.purgeAt > Date.now());
    assert.equal((await put(e, ro.token, P1, 10)).status, 403);
    assert.equal((await get(e, ro.token, P1)).status, 200);
    // Pasada la gracia: ni token, y la purga borra objetos, blobs y el usuario.
    await e.DB.prepare('UPDATE users SET lapsed_at = ?').bind(Date.now() - 31 * 86400000).run();
    assert.equal((await login(e, lic)).status, 403);
    const out = await purge(e);
    assert.equal(out.users, 1);
    assert.equal(e.SYNC._m.size, 0);
  } finally {
    globalThis.fetch = real;
  }
});

test('empezar de cero: sin probar la clave se apunta; con la prueba, se borra al momento', async () => {
  const e = env();
  const { token } = await login(e);
  await put(e, token, P1, 10);
  const sinPrueba = await worker.fetch(req('DELETE', '/v1/all', { token, body: JSON.stringify({}) }), e);
  assert.equal(sinPrueba.status, 403);
  const apuntado = await worker.fetch(req('DELETE', '/v1/all', { token, body: JSON.stringify({ schedule: true }) }), e);
  assert.equal(apuntado.status, 202);
  const conPrueba = await worker.fetch(req('DELETE', '/v1/all', { token, body: JSON.stringify({ pid: P1 }) }), e);
  assert.equal((await conPrueba.json()).wiped, true);
  assert.equal(e.SYNC._m.size, 0);
});

test('emparejar: el código se reclama una vez, solo desde la app y antes de caducar', async () => {
  const e = env();
  const { token } = await login(e);
  const c = await (await worker.fetch(req('POST', '/v1/pair', { token, body: JSON.stringify({ blob: 'abc_DEF-123' }) }), e)).json();
  assert.match(c.id, /^[A-Za-z0-9_-]{22}$/);
  const ajena = await worker.fetch(req('POST', `/v1/pair/${c.id}/claim`, { body: JSON.stringify({ device: 'x' }), origin: 'https://evil.example' }), e);
  assert.equal(ajena.status, 403);
  const ok = await worker.fetch(req('POST', `/v1/pair/${c.id}/claim`, { body: JSON.stringify({ device: 'Chrome · Android' }) }), e);
  assert.equal((await ok.json()).blob, 'abc_DEF-123');
  const otra = await worker.fetch(req('POST', `/v1/pair/${c.id}/claim`, { body: JSON.stringify({}) }), e);
  assert.equal(otra.status, 410);
  const st = await (await worker.fetch(req('GET', `/v1/pair/${c.id}`, { token }), e)).json();
  assert.equal(st.state, 'claimed');
  assert.equal(st.device, 'Chrome · Android');
});

test('checkLicense contra Polar: benefit, estado y caducidad', async () => {
  const e = { POLAR_ORG_ID: 'org', SYNC_BENEFIT_IDS: 'ben-arete' };
  const polar = (obj, status = 200) => async () => new Response(JSON.stringify(obj), { status });
  assert.equal(await checkLicense(e, 'K', polar({ status: 'granted', benefit_id: 'ben-arete' })), 'granted');
  assert.equal(await checkLicense(e, 'K', polar({ status: 'granted', benefit_id: 'ben-bookreader' })), 'not_subscribed');
  assert.equal(await checkLicense(e, 'K', polar({ status: 'revoked', benefit_id: 'ben-arete' })), 'lapsed');
  assert.equal(await checkLicense(e, 'K', polar({ status: 'granted', benefit_id: 'ben-arete', expires_at: '2020-01-01T00:00:00Z' })), 'lapsed');
  assert.equal(await checkLicense(e, 'K', polar({}, 404)), 'invalid');
  await assert.rejects(checkLicense(e, 'K', polar({}, 500)), /polar_500/);
  // Licencias independientes por app: con Polar pero sin el benefit de Areté, nadie entra.
  await assert.rejects(checkLicense({ POLAR_ORG_ID: 'org' }, 'K', polar({ status: 'granted', benefit_id: 'ben-bookreader' })), /not_configured/);
});

test('uso: protegido con USAGE_TOKEN', async () => {
  const e = env();
  assert.equal((await worker.fetch(req('GET', '/v1/usage', {}), e)).status, 403);
  const r = await worker.fetch(req('GET', '/v1/usage', { headers: { Authorization: 'Bearer secreto' } }), e);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).month.length, 7);
});
