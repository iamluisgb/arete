// El cliente del sync de Raiatech (js/sync/raiatech.js) y la licencia (js/license.js) contra el
// Worker DE VERDAD (workers/sync), en proceso: `fetch` se desvía a worker.fetch con D1 en SQLite
// y R2 en memoria (workers/sync/test/harness.mjs). Así lo que se prueba es el contrato real, no
// una imitación del servidor.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import worker from '../workers/sync/src/index.js';
import { env as workerEnv, ORIGIN } from '../workers/sync/test/harness.mjs';
import * as License from '../js/license.js';
import * as Raiatech from '../js/sync/raiatech.js';
import * as C from '../js/sync/crypto.js';

const LIC = 'ARTE-TEST-0001';
let E;

function routeFetch() {
  return vi.fn(async (url, init = {}) => {
    const u = String(url);
    if (!u.startsWith(Raiatech.WORKER_URL)) throw new Error('fetch inesperado: ' + u);
    const headers = new Headers(init.headers || {});
    headers.set('Origin', ORIGIN);   // lo pone el navegador
    const body = init.body;
    if (body instanceof Uint8Array) headers.set('Content-Length', String(body.length));
    const path = u.slice(Raiatech.WORKER_URL.length);
    return worker.fetch(new Request('https://sync.test' + path, { method: init.method || 'GET', headers, body }), E);
  });
}

async function newDevice({ license = LIC } = {}) {
  localStorage.clear();
  Raiatech.disconnect();
  if (license) await License.activate(license);
}

beforeEach(() => {
  E = workerEnv({ DATA_QUOTA_BYTES: '5000000', MAX_BYTES: '1000000' });
  vi.stubGlobal('fetch', routeFetch());
  localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

describe('licencia (modo simulado)', () => {
  it('ARTE-… activa Plus; -REVOKED y -LIMIT fallan con su código', async () => {
    expect(License.isMock()).toBe(true);
    await License.activate(LIC);
    expect(License.isPlus()).toBe(true);
    await expect(License.activate('ARTE-XXXX-REVOKED')).rejects.toMatchObject({ code: 'invalid' });
    await expect(License.activate('ARTE-XXXX-LIMIT')).rejects.toMatchObject({ code: 'limit' });
    await expect(License.activate('OTRA-COSA')).rejects.toMatchObject({ code: 'invalid' });
  });

  it('sin red pasados 30 días deja de ser Plus, pero no se borra', async () => {
    await License.activate(LIC);
    const s = License.getState();
    expect(License.isPlus(s.validatedAt + License.OFFLINE_WINDOW_MS + 1)).toBe(false);
    expect(License.getState().key).toBe(LIC);
  });
});

describe('sync de Raiatech contra el Worker', () => {
  it('primer dispositivo: pregunta antes de crear y luego queda listo', async () => {
    await newDevice();
    expect(await Raiatech.enable()).toEqual({ state: 'first-device?' });
    expect(Raiatech.hasKey()).toBe(false);
    const r = await Raiatech.enable({ firstDevice: true });
    expect(r.state).toBe('ready');
    expect(Raiatech.isConnected()).toBe(true);
  });

  it('el transporte cifra, guarda versión y respeta If-Match entre dispositivos', async () => {
    await newDevice();
    await Raiatech.enable({ firstDevice: true });
    const a = Raiatech.createDbTransport();
    const b = Raiatech.createDbTransport();
    expect(await a.pull()).toBeNull();
    expect(await b.readMeta()).toBeNull();
    const w1 = { format: 'arete-sync', formatVersion: 2, db: { workouts: [{ id: 1 }] } };
    const { rev } = await a.push(w1);
    // En R2 no hay nada legible.
    const stored = [...E.SYNC._m.values()].map((v) => new TextDecoder().decode(v)).join('');
    expect(stored).not.toContain('workouts');
    // b creía que no había nada: su If-None-Match pierde.
    await expect(b.push({ ...w1, db: { workouts: [] } })).rejects.toMatchObject({ code: 412 });
    const got = await b.pull();
    expect(got.rev).toBe(rev);
    expect(got.data.db.workouts).toEqual([{ id: 1 }]);
    await b.push({ ...w1, db: { workouts: [{ id: 1 }, { id: 2 }] } });
    // a escribe sobre una versión vieja: 412, nunca pisa.
    await expect(a.push(w1)).rejects.toMatchObject({ code: 412 });
  });

  it('segundo dispositivo: necesita la clave; la de recuperación la abre y una mala no', async () => {
    await newDevice();
    await Raiatech.enable({ firstDevice: true });
    const code = await Raiatech.recoveryCode();
    expect(code).toMatch(/^[0-9A-Z-]+$/);
    await newDevice();
    expect(await Raiatech.enable()).toEqual({ state: 'needs-key' });
    await expect(Raiatech.useKey(C.generateKey())).rejects.toMatchObject({ code: 'wrong_key' });
    expect(Raiatech.hasKey()).toBe(false);
    await Raiatech.useRecoveryCode(code.toLowerCase());
    expect(Raiatech.isConnected()).toBe(true);
    expect((await Raiatech.enable()).state).toBe('ready');
  });

  it('añadir un dispositivo: el enlace lleva clave y licencia, y sirve una vez', async () => {
    await newDevice();
    await Raiatech.enable({ firstDevice: true });
    const raw = localStorage.getItem('areteSyncKey');
    const { id, link } = await Raiatech.createPairCode('https://arete.raiatech.com/app.html');
    history.replaceState({}, '', '/app.html' + link.slice(link.indexOf('#')));
    const parsed = Raiatech.consumePairLink();
    expect(location.hash).toBe('');
    expect(parsed.relay.id).toBe(id);
    await newDevice({ license: null });
    const payload = await Raiatech.claimPairCode(parsed.relay.id, parsed.relay.s);
    expect(payload.license).toBe(LIC);
    await Raiatech.adoptPair(payload);
    expect(License.isPlus()).toBe(true);
    expect(localStorage.getItem('areteSyncKey')).toBe(raw);
    await expect(Raiatech.claimPairCode(parsed.relay.id, parsed.relay.s)).rejects.toMatchObject({ code: 'gone' });
  });

  it('agentes: crear token con permiso de escritura, listarlo y revocarlo', async () => {
    await newDevice();
    await Raiatech.enable({ firstDevice: true });
    const t = await Raiatech.createMcpToken('Claude', { write: true });
    expect(t.token).toMatch(/^ar-mcp-/);
    expect(t.scopes).toEqual(['read', 'write']);
    const list = await Raiatech.mcpTokens();
    expect(list.map((x) => x.name)).toEqual(['Claude']);
    const snip = Raiatech.agentSnippets(t.token);
    expect(snip['Claude Code']).toContain(Raiatech.MCP_URL);
    await Raiatech.revokeMcpToken(t.id);
    expect(await Raiatech.mcpTokens()).toEqual([]);
  });

  it('conector OAuth: la app lee la petición del hash, la aprueba con su clave y vuelve al agente', async () => {
    await newDevice();
    await Raiatech.enable({ firstDevice: true });
    const ext = (path, init) => worker.fetch(new Request('https://sync.test' + path, init), E);
    const reg = await (await ext('/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_name: 'Claude', redirect_uris: ['https://claude.ai/cb'] }) })).json();
    const verifier = 'v'.repeat(50);
    const challenge = C.b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
    const q = new URLSearchParams({ response_type: 'code', client_id: reg.client_id, redirect_uri: 'https://claude.ai/cb', code_challenge: challenge, code_challenge_method: 'S256', state: 's1', scope: 'read write' });
    const loc = (await ext('/authorize?' + q)).headers.get('Location');

    history.replaceState({}, '', '/app.html' + loc.slice(loc.indexOf('#')));
    const link = Raiatech.consumeOauthLink();
    expect(location.hash).toBe('');
    expect(await Raiatech.oauthRequest(link.id)).toEqual({ client: 'Claude', redirectHost: 'claude.ai', wantsWrite: true });
    const back = new URL(await Raiatech.answerOauth(link.id, { approve: true, write: true }));
    expect(back.searchParams.get('state')).toBe('s1');

    const tok = await (await ext('/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', code: back.searchParams.get('code'), code_verifier: verifier, client_id: reg.client_id }) })).json();
    expect(tok.scope).toBe('read write');
    expect((await Raiatech.mcpTokens()).map((x) => x.kind)).toEqual(['oauth']);
    await expect(Raiatech.oauthRequest(link.id)).rejects.toThrow(/ya no vale/);
  });

  it('sin licencia ni en TEST_LICENSES, el Worker dice que aún no está disponible', async () => {
    E = workerEnv({ ALLOW_MOCK_LICENSES: '' });
    await newDevice();
    await expect(Raiatech.enable()).rejects.toThrow(/aún no está disponible/);
  });
});

describe('licencia con Polar: cada app la suya', () => {
  const polar = (benefit) => vi.fn(async () => new Response(JSON.stringify({ id: 'act1', benefit_id: benefit, license_key: { benefit_id: benefit } })));
  beforeEach(() => { License.CONFIG.organizationId = 'org'; License.CONFIG.benefitId = 'ben-arete'; });
  afterEach(() => { License.CONFIG.organizationId = ''; License.CONFIG.benefitId = ''; });

  it('una key de BookReader no activa Areté Plus', async () => {
    await expect(License.activate('POLAR-KEY', polar('ben-bookreader'))).rejects.toThrow(/otra app/);
    expect(License.isPlus()).toBe(false);
    await License.activate('POLAR-KEY', polar('ben-arete'));
    expect(License.isPlus()).toBe(true);
  });

  it('al validar, una key que ya no es de Areté se da por revocada', async () => {
    await License.activate('POLAR-KEY', polar('ben-arete'));
    await License.validateOnStartup(polar('ben-bookreader'));
    expect(License.isPlus()).toBe(false);
  });
});
