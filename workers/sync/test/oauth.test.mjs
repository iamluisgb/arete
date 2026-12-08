// F4 · OAuth para conectores (claude.ai) de punta a punta: descubrimiento, registro dinámico y CIMD,
// /authorize → la app aprueba con su clave → /token con PKCE → el token abre /mcp.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import * as C from '../../../js/sync/crypto.js';
import { KEYCHECK_PATH, KEYCHECK_TEXT } from '../../../js/sync/layout.js';
import { env as baseEnv, req } from './harness.mjs';

const LIC = 'ARTE-OAUTH-0001';
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';
const CIMD = 'https://claude.ai/oauth/mcp-oauth-client-metadata';
const env = () => baseEnv({ DATA_QUOTA_BYTES: '20000000', MAX_BYTES: '4000000' });
const call = (e, method, path, opts = {}) => worker.fetch(req(method, path, { origin: null, ...opts }), e);

async function app(e) {
  const { token } = await (await call(e, 'POST', '/v1/sync-token', { body: JSON.stringify({ license: LIC }) })).json();
  const raw = C.generateKey();
  const keys = await C.importKeys(raw);
  const pid = await C.pathId(keys, KEYCHECK_PATH);
  const r = await worker.fetch(req('PUT', '/v1/o/' + pid, {
    token, body: await C.encrypt(keys, pid, KEYCHECK_TEXT), headers: { 'X-Name': await C.encryptName(keys, KEYCHECK_PATH) },
  }), e);
  assert.equal(r.status, 200);
  return { token, raw };
}

async function pkce() {
  const verifier = C.b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = C.b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  return { verifier, challenge };
}

async function registerClient(e, uris = [REDIRECT]) {
  const r = await call(e, 'POST', '/register', { body: JSON.stringify({ client_name: 'Claude', redirect_uris: uris }) });
  return { status: r.status, ...(await r.json()) };
}

function authorizeUrl(clientId, challenge, { redirect = REDIRECT, scope = 'read write', state = 'xyz' } = {}) {
  const q = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: 'S256', state, scope });
  return '/authorize?' + q;
}

/** /authorize → id de la petición (del fragmento de la app). */
async function startAuth(e, clientId, challenge, opts) {
  const r = await call(e, 'GET', authorizeUrl(clientId, challenge, opts));
  assert.equal(r.status, 302, await r.clone().text());
  const loc = r.headers.get('Location');
  assert.match(loc, /^https:\/\/arete\.raiatech\.com\/app\.html#mcp-connect=/);
  return loc.split('#mcp-connect=')[1];
}

async function approve(e, a, id, { write = false, key = a.raw, approve = true } = {}) {
  const r = await worker.fetch(req('POST', '/v1/oauth/requests/' + id, {
    token: a.token, body: JSON.stringify({ approve, write, key: C.b64url(key), license: LIC }),
  }), e);
  return { status: r.status, ...(await r.json()) };
}

async function exchange(e, { code, verifier, clientId, redirect = REDIRECT, form = true }) {
  const fields = { grant_type: 'authorization_code', code, code_verifier: verifier, client_id: clientId, redirect_uri: redirect };
  const r = form
    ? await worker.fetch(new Request('https://sync.test/token', { method: 'POST', body: new URLSearchParams(fields), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }), e)
    : await call(e, 'POST', '/token', { body: JSON.stringify(fields) });
  return { status: r.status, ...(await r.json()) };
}

test('descubrimiento: el 401 de /mcp apunta a los metadatos, y se anuncian todos los permisos y CIMD', async () => {
  const e = env();
  const r = await call(e, 'POST', '/mcp', { body: '{}' });
  assert.equal(r.status, 401);
  assert.equal(r.headers.get('WWW-Authenticate'), 'Bearer resource_metadata="https://sync.test/.well-known/oauth-protected-resource"');
  const pr = await (await call(e, 'GET', '/.well-known/oauth-protected-resource')).json();
  assert.equal(pr.resource, 'https://sync.test/mcp');
  assert.deepEqual(pr.authorization_servers, ['https://sync.test']);
  assert.deepEqual(pr.scopes_supported, ['read', 'write']);
  const as = await call(e, 'GET', '/.well-known/oauth-authorization-server');
  assert.equal(as.headers.get('Access-Control-Allow-Origin'), '*');
  const m = await as.json();
  assert.equal(m.client_id_metadata_document_supported, true);
  assert.deepEqual(m.code_challenge_methods_supported, ['S256']);
  assert.deepEqual(m.scopes_supported, ['read', 'write']);
  const pre = await call(e, 'OPTIONS', '/token', { origin: 'https://claude.ai' });
  assert.equal(pre.headers.get('Access-Control-Allow-Origin'), '*');
});

test('flujo completo con registro dinámico: aprobar sin escritura da un token de solo lectura que abre /mcp', async () => {
  const e = env();
  const a = await app(e);
  const c = await registerClient(e);
  assert.equal(c.status, 201);
  const { verifier, challenge } = await pkce();
  const id = await startAuth(e, c.client_id, challenge);

  const info = await (await worker.fetch(req('GET', '/v1/oauth/requests/' + id, { token: a.token }), e)).json();
  assert.deepEqual(info, { client: 'Claude', redirectHost: 'claude.ai', wantsWrite: true });

  const ok = await approve(e, a, id);
  assert.equal(ok.status, 200);
  const back = new URL(ok.redirect);
  assert.equal(back.origin + back.pathname, REDIRECT);
  assert.equal(back.searchParams.get('state'), 'xyz');
  const code = back.searchParams.get('code');
  assert.match(code, /^ar-code-/);
  // En D1 no queda ni el código ni la clave en claro.
  const row = JSON.stringify(await e.DB.prepare('SELECT * FROM oauth_requests').first());
  assert.ok(!row.includes(code) && !row.includes(C.b64url(a.raw)));

  const t = await exchange(e, { code, verifier, clientId: c.client_id });
  assert.equal(t.status, 200, JSON.stringify(t));
  assert.match(t.access_token, /^ar-mcp-/);
  assert.equal(t.scope, 'read');
  assert.equal(t.token_type, 'Bearer');

  const init = await call(e, 'POST', '/mcp', { token: t.access_token, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
  assert.equal(init.status, 200);
  const names = (await init.json()).result.tools.map((x) => x.name);
  assert.ok(names.includes('get_snapshot') && !names.includes('log_workout'));

  // Sale en la lista de la app como una conexión más, revocable.
  const list = await (await worker.fetch(req('GET', '/v1/mcp-tokens', { token: a.token }), e)).json();
  assert.deepEqual(list.tokens.map((x) => [x.name, x.kind]), [['Claude', 'oauth']]);

  // El código es de un solo uso.
  assert.equal((await exchange(e, { code, verifier, clientId: c.client_id })).error, 'invalid_grant');
});

test('aprobar con «puede apuntar» da escritura; JSON en /token también vale', async () => {
  const e = env();
  const a = await app(e);
  const c = await registerClient(e);
  const { verifier, challenge } = await pkce();
  const id = await startAuth(e, c.client_id, challenge);
  const code = new URL((await approve(e, a, id, { write: true })).redirect).searchParams.get('code');
  const t = await exchange(e, { code, verifier, clientId: c.client_id, form: false });
  assert.equal(t.scope, 'read write');
});

test('PKCE, client_id y caducidad del código se comprueban; un fallo quema el código', async () => {
  const e = env();
  const a = await app(e);
  const c = await registerClient(e);
  const { verifier, challenge } = await pkce();
  const code = new URL((await approve(e, a, await startAuth(e, c.client_id, challenge))).redirect).searchParams.get('code');
  const bad = await exchange(e, { code, verifier: verifier + 'x', clientId: c.client_id });
  assert.equal(bad.error, 'invalid_grant');
  assert.equal((await exchange(e, { code, verifier, clientId: c.client_id })).error, 'invalid_grant');

  const p2 = await pkce();
  const code2 = new URL((await approve(e, a, await startAuth(e, c.client_id, p2.challenge))).redirect).searchParams.get('code');
  assert.equal((await exchange(e, { code: code2, verifier: p2.verifier, clientId: 'otro' })).error, 'invalid_grant');

  const p3 = await pkce();
  const id3 = await startAuth(e, c.client_id, p3.challenge);
  const code3 = new URL((await approve(e, a, id3)).redirect).searchParams.get('code');
  await e.DB.prepare('UPDATE oauth_requests SET approved_at = approved_at - 600000').run();
  assert.equal((await exchange(e, { code: code3, verifier: p3.verifier, clientId: c.client_id })).error, 'invalid_grant');
});

test('denegar vuelve al cliente con access_denied y borra la petición', async () => {
  const e = env();
  const a = await app(e);
  const c = await registerClient(e);
  const id = await startAuth(e, c.client_id, (await pkce()).challenge);
  const r = await approve(e, a, id, { approve: false });
  assert.equal(new URL(r.redirect).searchParams.get('error'), 'access_denied');
  assert.equal((await worker.fetch(req('GET', '/v1/oauth/requests/' + id, { token: a.token }), e)).status, 404);
});

test('aprobar exige la clave que abre este sync', async () => {
  const e = env();
  const a = await app(e);
  const c = await registerClient(e);
  const id = await startAuth(e, c.client_id, (await pkce()).challenge);
  assert.equal((await approve(e, a, id, { key: C.generateKey() })).error, 'wrong_key');
});

test('/authorize no redirige a sitios que el cliente no registró, ni con clientes desconocidos', async () => {
  const e = env();
  const c = await registerClient(e);
  const { challenge } = await pkce();
  assert.equal((await call(e, 'GET', authorizeUrl(c.client_id, challenge, { redirect: 'https://evil.example/cb' }))).status, 400);
  assert.equal((await call(e, 'GET', authorizeUrl('no-existe', challenge))).status, 400);
  // Sin PKCE válido se vuelve al cliente con el error (la redirect URI sí es suya).
  const r = await call(e, 'GET', authorizeUrl(c.client_id, 'corto'));
  assert.equal(r.status, 302);
  assert.equal(new URL(r.headers.get('Location')).searchParams.get('error'), 'invalid_request');
  // El registro rechaza redirect URIs inseguras.
  assert.equal((await registerClient(e, ['http://evil.example/cb'])).status, 400);
  assert.equal((await registerClient(e, ['http://localhost:3000/cb'])).status, 201);
});

test('CIMD: el client_id es una URL; se descarga, se valida y se guarda 24 h', async () => {
  const e = env();
  const a = await app(e);
  const real = globalThis.fetch;
  let fetched = 0;
  let doc = { client_id: CIMD, client_name: 'Claude', redirect_uris: [REDIRECT], token_endpoint_auth_method: 'none' };
  globalThis.fetch = async (url) => {
    if (String(url) !== CIMD) return real(url);
    fetched++;
    return new Response(JSON.stringify(doc), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const { verifier, challenge } = await pkce();
    const id = await startAuth(e, CIMD, challenge);
    const info = await (await worker.fetch(req('GET', '/v1/oauth/requests/' + id, { token: a.token }), e)).json();
    assert.equal(info.client, 'Claude');
    const code = new URL((await approve(e, a, id)).redirect).searchParams.get('code');
    const t = await exchange(e, { code, verifier, clientId: CIMD });
    assert.equal(t.status, 200);
    await startAuth(e, CIMD, challenge);
    assert.equal(fetched, 1, 'la segunda vez sale de la copia guardada');

    // Pasadas 24 h se vuelve a descargar; un documento que ya no es válido no se usa.
    await e.DB.prepare('UPDATE oauth_clients SET updated_at = 0').run();
    doc = { ...doc, client_id: 'https://otro.example/doc' };
    assert.equal((await call(e, 'GET', authorizeUrl(CIMD, challenge))).status, 400);
    // Un cliente con secreto no vale como CIMD.
    await e.DB.prepare('UPDATE oauth_clients SET updated_at = 0').run();
    doc = { client_id: CIMD, redirect_uris: [REDIRECT], token_endpoint_auth_method: 'client_secret_basic' };
    assert.equal((await call(e, 'GET', authorizeUrl(CIMD, challenge))).status, 400);
  } finally {
    globalThis.fetch = real;
  }
});

test('la purga diaria se lleva las peticiones viejas', async () => {
  const e = env();
  const c = await registerClient(e);
  await startAuth(e, c.client_id, (await pkce()).challenge);
  await e.DB.prepare('UPDATE oauth_requests SET created_at = 0').run();
  const { purge } = await import('../src/index.js');
  assert.equal((await purge(e)).oauthRequests, 1);
});
