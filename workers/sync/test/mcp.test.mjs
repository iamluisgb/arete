// El MCP de punta a punta: la app sube su db cifrada (con js/sync/crypto.js, la misma que usa
// el cliente), crea un token por la ruta real y un agente habla JSON-RPC con /mcp.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../src/index.js';
import { BUNDLED, toolsFor, applyWrite } from '../src/tools.js';
import * as C from '../../../js/sync/crypto.js';
import { DB_PATH, KEYCHECK_PATH, KEYCHECK_TEXT } from '../../../js/sync/layout.js';
import { env as baseEnv, req, ORIGIN } from './harness.mjs';

const FIXTURE = new URL('../../../evals/fixtures/arete-hibrido.json', import.meta.url);
const LIC = 'ARTE-MCP-0001';
// Un historial real pesa más que los topes diminutos del arnés.
const env = () => baseEnv({ DATA_QUOTA_BYTES: '20000000', MAX_BYTES: '4000000' });

async function app(e, { db = JSON.parse(readFileSync(FIXTURE, 'utf8')) } = {}) {
  const { token } = await (await worker.fetch(req('POST', '/v1/sync-token', { body: JSON.stringify({ license: LIC }) }), e)).json();
  const raw = C.generateKey();
  const keys = await C.importKeys(raw);
  const up = async (path, text) => {
    const pid = await C.pathId(keys, path);
    const body = await C.encrypt(keys, pid, text);
    const r = await worker.fetch(req('PUT', '/v1/o/' + pid, { token, body, headers: { 'X-Name': await C.encryptName(keys, path) } }), e);
    assert.equal(r.status, 200);
  };
  await up(KEYCHECK_PATH, KEYCHECK_TEXT);
  if (db) {
    delete db._eval;
    await up(DB_PATH, JSON.stringify({ format: 'arete-sync', formatVersion: 2, savedAt: 1, device: 'test', db }));
  }
  return { token, raw, keys };
}

async function mcpToken(e, a, { scopes = ['read'], key = a.raw, license = LIC } = {}) {
  const r = await worker.fetch(req('POST', '/v1/mcp-tokens', {
    token: a.token, body: JSON.stringify({ name: 'Claude', key: C.b64url(key), license, scopes }),
  }), e);
  return { status: r.status, ...(await r.json()) };
}

let rid = 0;
async function rpc(e, token, method, params = {}, origin = null) {
  const r = await worker.fetch(req('POST', '/mcp', { token, origin, body: JSON.stringify({ jsonrpc: '2.0', id: ++rid, method, params }) }), e);
  return { status: r.status, body: r.status === 200 ? await r.json() : null };
}
const call = async (e, token, name, args = {}) => (await rpc(e, token, 'tools/call', { name, arguments: args })).body.result;

async function readBack(e, a) {
  const pid = await C.pathId(a.keys, DB_PATH);
  const r = await worker.fetch(req('GET', '/v1/o/' + pid, { token: a.token }), e);
  return JSON.parse(await C.decryptText(a.keys, pid, new Uint8Array(await r.arrayBuffer()))).db;
}

test('todos los programas del catálogo van empaquetados en el Worker', () => {
  const cat = JSON.parse(readFileSync(new URL('../../../programs.json', import.meta.url), 'utf8'));
  const files = JSON.stringify(cat).match(/"file":\s*"[^"]+"/g).map((s) => s.split('"')[3]);
  for (const f of files) assert.ok(BUNDLED[f], `falta ${f} en BUNDLED (workers/sync/src/tools.js)`);
});

test('crear token: hace falta la clave que abre el sync y la licencia de esta cuenta', async () => {
  const e = env();
  const a = await app(e);
  assert.equal((await mcpToken(e, a, { key: C.generateKey() })).error, 'wrong_key');
  assert.equal((await mcpToken(e, a, { license: 'ARTE-OTRA-9999' })).error, 'license_mismatch');
  const t = await mcpToken(e, a);
  assert.equal(t.status, 200);
  assert.match(t.token, /^ar-mcp-/);
  assert.deepEqual(t.scopes, ['read']);
  // En D1 no queda el token ni la clave en claro.
  const row = await e.DB.prepare('SELECT * FROM mcp_tokens').first();
  assert.ok(!JSON.stringify(row).includes(t.token));
  assert.ok(!JSON.stringify(row).includes(C.b64url(a.raw)));
  const list = await (await worker.fetch(req('GET', '/v1/mcp-tokens', { token: a.token }), e)).json();
  assert.equal(list.tokens.length, 1);
});

test('agente de lectura: initialize, tools/list sin escrituras, snapshot y plan sobre la db cifrada', async () => {
  const e = env();
  const a = await app(e);
  const { token } = await mcpToken(e, a);
  const init = await rpc(e, token, 'initialize', { protocolVersion: '2025-06-18' });
  assert.equal(init.body.result.serverInfo.name, 'arete');
  const names = (await rpc(e, token, 'tools/list')).body.result.tools.map((t) => t.name);
  assert.ok(names.includes('get_snapshot') && names.includes('get_next_prescription'));
  assert.ok(!names.includes('log_workout'));
  const snap = await call(e, token, 'get_snapshot');
  assert.ok(!snap.isError, snap.content[0].text);
  assert.match(snap.content[0].text, /Sentadilla/);
  const plan = await call(e, token, 'get_plan');
  assert.ok(!plan.isError, plan.content[0].text);
  const denied = await call(e, token, 'log_body', { weight: 75 });
  assert.equal(denied.isError, true);
});

test('agente que escribe: log_body y log_workout entran en la db con su marca', async () => {
  const e = env();
  const a = await app(e);
  const { token } = await mcpToken(e, a, { scopes: ['read', 'write'] });
  const names = (await rpc(e, token, 'tools/list')).body.result.tools.map((t) => t.name);
  assert.ok(names.includes('log_workout'));
  const antes = (await readBack(e, a)).workouts.length;
  const w = await call(e, token, 'log_workout', {
    date: '2026-12-06', session: 'Sesión A',
    exercises: [{ name: 'Sentadilla', sets: [{ kg: '80', reps: '5' }, { kg: '80', reps: '5' }] }],
  });
  assert.ok(!w.isError, w.content[0].text);
  const b = await call(e, token, 'log_body', { weight: 76.25, date: '2026-12-06' });
  assert.ok(!b.isError, b.content[0].text);
  const db = await readBack(e, a);
  assert.equal(db.workouts.length, antes + 1);
  const nuevo = db.workouts.at(-1);
  assert.equal(nuevo.agent, 'Claude');
  assert.equal(nuevo.uid, String(nuevo.id));
  assert.equal(db.bodyLogs.at(-1).weight, 76.3);
  // La versión anterior se guarda: una escritura del agente se puede deshacer.
  const pid = await C.pathId(a.keys, DB_PATH);
  const v = await (await worker.fetch(req('GET', '/v1/versions/' + pid, { token: a.token }), e)).json();
  assert.ok(v.versions.length >= 1);
  assert.equal((await call(e, token, 'log_body', { weight: 5 })).isError, true);
});

test('sin db subida, las tools lo dicen en vez de inventar', async () => {
  const e = env();
  const a = await app(e, { db: null });
  const { token } = await mcpToken(e, a);
  const r = await call(e, token, 'get_snapshot');
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /Aún no hay datos/);
});

test('acceso: sin token 401, origen ajeno 403, token revocado 401', async () => {
  const e = env();
  const a = await app(e);
  const t = await mcpToken(e, a);
  assert.equal((await rpc(e, null, 'tools/list')).status, 401);
  assert.equal((await rpc(e, t.token, 'tools/list', {}, 'https://evil.example')).status, 403);
  assert.equal((await rpc(e, t.token, 'tools/list', {}, ORIGIN)).status, 200);
  await worker.fetch(req('DELETE', '/v1/mcp-tokens/' + t.id, { token: a.token }), e);
  assert.equal((await rpc(e, t.token, 'tools/list')).status, 401);
});

test('applyWrite valida antes de tocar la db', () => {
  const db = { workouts: [], bodyLogs: [] };
  assert.ok(applyWrite(db, 'log_body', { weight: 80, date: '6-12-2026' }).error);
  assert.ok(applyWrite(db, 'log_workout', { exercises: [] }).error);
  assert.equal(db.workouts.length + db.bodyLogs.length, 0);
  assert.equal(toolsFor({ canWrite: false }).some((t) => t.name.startsWith('log_')), false);
});

test('agente que planifica: lee el plan en estructura, propone y la propuesta queda pendiente en la db', async () => {
  const e = env();
  const a = await app(e);
  const { token } = await mcpToken(e, a, { scopes: ['read', 'write'] });
  const names = (await rpc(e, token, 'tools/list')).body.result.tools.map((t) => t.name);
  for (const n of ['get_plan_detail', 'get_week_review', 'get_load', 'get_goals', 'get_adjustment_signals', 'get_proposals', 'propose_plan_edit', 'propose_hybrid_plan']) assert.ok(names.includes(n), n);

  const detalle = await call(e, token, 'get_plan_detail');
  assert.ok(!detalle.isError, detalle.content[0].text);
  const plan = JSON.parse(detalle.content[0].text);
  assert.equal(plan.fuerza.id, 'arete');
  assert.ok(plan.fuerza.programa['1'].sessions['Sesión A']);
  for (const n of ['get_week_review', 'get_load', 'get_goals', 'get_adjustment_signals']) {
    const r = await call(e, token, n);
    assert.ok(!r.isError, `${n}: ${r.content[0].text}`);
  }

  const mala = await call(e, token, 'propose_plan_edit', { operations: [{ op: 'add_exercise', lane: 'strength', phase: 1, session: 'Sesión A', exercise: { name: 'Trabajo de pierna', sets: 3, reps: '10' } }], reason: 'x' });
  assert.equal(mala.isError, true);
  assert.match(mala.content[0].text, /no está en el catálogo/);

  const buena = await call(e, token, 'propose_plan_edit', {
    operations: [{ op: 'update_exercise', lane: 'strength', phase: 1, session: 'Sesión A', exercise_name: 'Sentadilla', changes: { sets: 4 } }],
    reason: 'Completó todas las series dos semanas seguidas.', source: 'coach',
  });
  assert.ok(!buena.isError, buena.content[0].text);
  assert.match(buena.content[0].text, /Sentadilla 3×5 → Sentadilla 4×5/);

  const db = await readBack(e, a);
  assert.equal(db.planProposals.length, 1);
  assert.equal(db.planProposals[0].estado, 'pendiente');
  assert.equal(db.planProposals[0].autor, 'Claude');
  assert.equal(db.program, 'arete');   // proponer no toca el plan

  const lista = await call(e, token, 'get_proposals', { estado: 'pendiente' });
  assert.match(lista.content[0].text, /pendiente/);
  const prompts = (await rpc(e, token, 'prompts/list')).body.result.prompts.map((p) => p.name);
  assert.deepEqual(prompts, ['crear_plan_hibrido', 'revision_semanal']);
  const got = await rpc(e, token, 'prompts/get', { name: 'revision_semanal' });
  assert.match(got.body.result.messages[0].content.text, /get_week_review/);
});

test('anotaciones, salida estructurada, historiales cortos y escrituras que no duplican', async () => {
  const e = env();
  const a = await app(e);
  const { token } = await mcpToken(e, a, { scopes: ['read', 'write'] });
  const tools = Object.fromEntries((await rpc(e, token, 'tools/list')).body.result.tools.map((t) => [t.name, t]));
  assert.equal(tools.get_snapshot.annotations.readOnlyHint, true);
  assert.equal(tools.log_workout.annotations.readOnlyHint, false);
  assert.equal(tools.log_workout.annotations.destructiveHint, false);
  assert.equal(tools.propose_plan_edit.annotations.idempotentHint, true);
  for (const n of ['get_next_prescription', 'get_load', 'get_week_review']) assert.ok(tools[n].outputSchema, n);
  assert.match(tools.get_workouts.description, /Por defecto las 10 más recientes/);

  const presc = await call(e, token, 'get_next_prescription');
  assert.ok(!presc.isError, presc.content[0].text);
  assert.ok(Array.isArray(presc.structuredContent.items) && presc.structuredContent.items.length > 0);
  assert.ok(presc.structuredContent.items.every((i) => typeof i.porque === 'string'));
  const load = await call(e, token, 'get_load');
  assert.equal(load.structuredContent.semanas.length, 12);
  assert.deepEqual(JSON.parse(load.content[0].text), load.structuredContent);

  const w = { date: '2026-12-06', session: 'Sesión A', exercises: [{ name: 'Sentadilla', sets: [{ kg: '80', reps: '5' }] }] };
  const antes = (await readBack(e, a)).workouts.length;
  assert.ok(!(await call(e, token, 'log_workout', w)).isError);
  const otra = await call(e, token, 'log_workout', w);
  assert.match(otra.content[0].text, /no se ha duplicado/);
  assert.equal((await readBack(e, a)).workouts.length, antes + 1);

  const edit = { operations: [{ op: 'update_exercise', lane: 'strength', phase: 1, session: 'Sesión A', exercise_name: 'Sentadilla', changes: { sets: 4 } }], reason: 'Prueba.' };
  assert.ok(!(await call(e, token, 'propose_plan_edit', edit)).isError);
  assert.match((await call(e, token, 'propose_plan_edit', edit)).content[0].text, /ya está pendiente/);
  assert.equal((await readBack(e, a)).planProposals.length, 1);
});

test('get_program_detail: un workout por rondas llega con sus rondas, repeticiones y descansos', async () => {
  const e = env();
  const db = JSON.parse(readFileSync(FIXTURE, 'utf8'));
  Object.assign(db, { program: 'freeletics', phase: 1 });
  const a = await app(e, { db });
  const { token } = await mcpToken(e, a);
  const r = await call(e, token, 'get_program_detail');
  assert.equal(r.structuredContent, undefined);
  const t = r.content[0].text;
  assert.match(t, /Nemesis: 5 rondas: Crunches 50-40-30-20-10, Escaladores 10-20-30-40-50/);
  assert.match(t, /Thanatos: 4 rondas iguales: Flexiones 20, .*descanso 30s.*descanso 60s entre rondas/);
  assert.doesNotMatch(t, /\?×\?|Respuesta cortada/);
});

test('un agente edita un workout por rondas: valida la forma, propone y lo apuntado lleva su huella', async () => {
  const db = { workouts: [], runningLogs: [], bodyLogs: [], goals: [], customPrograms: [], planProposals: [], program: 'freeletics', phase: 1, settings: {} };
  const op = (changes) => ({ reason: 'Menos volumen esta semana', operations: [{ op: 'update_exercise', lane: 'strength', phase: 1, session: 'Nemesis', exercise_name: 'Nemesis', changes }] });
  assert.match((await applyWrite(db, 'propose_plan_edit', op({ rounds: 3 }))).error, /lista de rondas/);
  const rounds = [50, 40].map((n) => ({ exercises: [{ name: 'Crunches', reps: n }, { name: 'Escaladores', reps: 60 - n }] }));
  const r = await applyWrite(db, 'propose_plan_edit', op({ rounds }));
  assert.match(r.text, /Nemesis: 5 rondas: .* → Nemesis: 2 rondas: Crunches 50-40, Escaladores 10-20/);
  const plan = structuredClone(BUNDLED['programs/freeletics.json']);
  plan[1].sessions.Nemesis[0].rounds = rounds;
  Object.assign(db, { customPrograms: [{ ...plan, _customId: 'c1', _forkedFrom: 'freeletics' }], program: 'c1' });
  await applyWrite(db, 'log_workout', { date: '2026-12-22', session: 'Nemesis', exercises: [{ name: 'Nemesis', sets: [{ reps: '2R · 6:00' }] }] });
  assert.ok(db.workouts[0].exercises[0].variant);
});
