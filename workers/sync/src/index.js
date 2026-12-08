// arete-sync — el sync de Raiatech para Areté Plus (docs/PLAN-PLUS.md · F2) y su MCP (F3).
//
//   app ──cifra──▶ PUT /v1/o/<ruta> ──▶ R2 (bytes ilegibles) + índice en D1
//   app ◀── GET /v1/o/<ruta> ◀── R2      …y descifra con su clave
//
// Portado de `bookreader-sync` (ADR-056 de BookReader). Lo que cambia: Areté sincroniza dos o
// tres JSON pequeños (la db y la conversación de Quirón), así que no hay ficheros de libro,
// subidas por partes, perfiles públicos ni lista de espera.
//
// IDENTIDAD: la licencia, sin cuentas. POST /v1/sync-token la valida contra Polar AQUÍ y
// devuelve un token `ar-sync-…`. El espacio del usuario es el hash de su key. Cuando la
// suscripción caduca, los tokens salen de SOLO LECTURA durante GRACE_DAYS (para leer y
// exportar) y después la purga lo borra todo.
//
// ESCRITURAS: R2 nunca se sobrescribe. Cada PUT va a una clave nueva y después se mueve el
// puntero en D1 con un UPDATE condicionado al etag que se leyó: el If-Match es atómico, quien
// pierde recibe un 412, y quien lee nunca ve un objeto a medio escribir. La clave anterior se
// queda como versión si el cliente lo pide (X-Keep-Versions: 1).
//
// COSTE: topes GLOBALES (CAP_*) por debajo de lo gratis de R2, que es POR CUENTA y ya reparten
// `bookreader-share` y `bookreader-sync`. Al tope se niega (507/503): no se paga nunca.
//
// PRIVACIDAD: datos de salud (RGPD art. 9). No se registran rutas, nombres, contenidos ni IP.
// El servidor guarda bytes cifrados con una clave que nunca le llega (salvo durante una llamada
// de un agente que el atleta autorizó: ver mcp.js).

import { mcpRoute, createTokenRoute, listTokensRoute, revokeTokenRoute } from './mcp.js';
import * as OAuth from './oauth.js';
import { PAIR_ID_RE, createPairRoute, pairStatusRoute, cancelPairRoute, claimPairRoute, keyOwnerRoute, provesKey, purgePairs } from './pair.js';

const DAY = 24 * 60 * 60 * 1000;
const PATH_RE = /^[A-Za-z0-9_-]{16,64}$/;
const ID_RE = /^[A-Za-z0-9_-]{22}$/;
const NAME_MAX = 2048;
const TOKEN_PREFIX = 'ar-sync-';
const FREE = { storage: 10 * 1024 ** 3, classA: 1000000, classB: 10000000 };

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const randomId = () => b64url(crypto.getRandomValues(new Uint8Array(16)));
export async function sha256Hex(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export const monthOf = (now = Date.now()) => new Date(now).toISOString().slice(0, 7);
const blobKey = (user, path, id) => `u/${user}/${path}/${id}`;
const idOfKey = (key) => key.slice(key.lastIndexOf('/') + 1);

export function config(env) {
  const n = (v, d) => (v === undefined || v === '' ? d : Number(v));
  return {
    storage: n(env.CAP_STORAGE_BYTES, 512 * 1024 ** 2),
    classA: n(env.CAP_CLASS_A, 50000),
    classB: n(env.CAP_CLASS_B, 500000),
    maxBytes: n(env.MAX_BYTES, 8 * 1024 * 1024),
    dataQuota: n(env.DATA_QUOTA_BYTES, 64 * 1024 * 1024),
    maxVersions: n(env.MAX_VERSIONS, 10),
    versionDays: n(env.VERSION_DAYS, 30),
    graceDays: n(env.GRACE_DAYS, 30),
    wipeDelayDays: n(env.WIPE_DELAY_DAYS, 7),
    tokenHours: n(env.TOKEN_HOURS, 24),
  };
}

export function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const h = {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, If-Match, If-None-Match, X-Name, X-Keep-Versions',
    'Access-Control-Expose-Headers': 'ETag, X-Name, X-Size',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (allowed.includes(origin)) h['Access-Control-Allow-Origin'] = origin;
  return h;
}

export const json = (obj, status, cors = {}) => new Response(JSON.stringify(obj), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors },
});

// ---- Gasto global -----------------------------------------------------------------------------

/** Cuenta `n` operaciones de la clase dada si caben en el tope del mes (todas o ninguna). Atómico. */
export async function spend(env, cls, now = Date.now(), n = 1) {
  const col = cls === 'a' ? 'class_a' : 'class_b';
  const cap = cls === 'a' ? config(env).classA : config(env).classB;
  const row = await env.DB.prepare(
    `INSERT INTO usage (month, ${col}) VALUES (?, ?)
     ON CONFLICT(month) DO UPDATE SET ${col} = ${col} + ? WHERE ${col} + ? <= ?
     RETURNING ${col} AS n`,
  ).bind(monthOf(now), n, n, n, cap).first();
  return !!row;
}

export async function refused(env, now = Date.now()) {
  try {
    await env.DB.prepare(
      `INSERT INTO usage (month, refused) VALUES (?, 1) ON CONFLICT(month) DO UPDATE SET refused = refused + 1`,
    ).bind(monthOf(now)).run();
  } catch { /* contar un rechazo nunca debe romper la respuesta */ }
}

// ---- Licencias --------------------------------------------------------------------------------

/** El id del usuario: hash de la key (con USER_SALT, que se fija UNA vez: cambiarla deja
 *  huérfanos los datos de todos). */
export async function userIdOf(env, licenseKey) {
  return sha256Hex('arete-sync:' + (env.USER_SALT || '') + licenseKey);
}

/**
 * Valida la licencia contra Polar. Devuelve 'granted' | 'lapsed' | 'not_subscribed' | 'invalid'.
 *   - 'lapsed': la key existe pero ya no da derecho (suscripción cancelada o caducada).
 *   - 'not_subscribed': key válida de un producto que no incluye Areté Plus (SYNC_BENEFIT_IDS).
 * Modo simulado SOLO con ALLOW_MOCK_LICENSES=1 (dev y tests): las keys ARTE-… valen como en
 * js/license.js, -REVOKED caduca y -NOSUB es una licencia sin Areté.
 * TEST_LICENSES (secret, keys exactas separadas por comas): cuentas de prueba en producción
 * antes de Polar.
 */
export async function checkLicense(env, key, fetchImpl = fetch) {
  const testKeys = String(env.TEST_LICENSES || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
  if (testKeys.includes(key.toUpperCase())) return 'granted';
  if (String(env.ALLOW_MOCK_LICENSES || '') === '1' && /^ARTE-[A-Z0-9-]{4,}$/i.test(key)) {
    if (/-REVOKED$/i.test(key)) return 'lapsed';
    if (/-NOSUB$/i.test(key)) return 'not_subscribed';
    return 'granted';
  }
  const benefits = String(env.SYNC_BENEFIT_IDS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!env.POLAR_ORG_ID || !benefits.length) {
    const e = new Error('not_configured');
    e.status = 503;
    throw e;
  }
  const base = String(env.POLAR_SANDBOX || '') === '1' ? 'https://sandbox-api.polar.sh' : 'https://api.polar.sh';
  const res = await fetchImpl(`${base}/v1/customer-portal/license-keys/validate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key, organization_id: env.POLAR_ORG_ID }),
  });
  if (res.status === 404 || res.status === 422) return 'invalid';
  if (!res.ok) {
    const e = new Error('polar_' + res.status);
    e.status = 502;
    throw e;
  }
  const lk = await res.json();
  // Cada app de Raiatech tiene su licencia: sin la lista de benefits de Areté no se sabe si la
  // key es de Areté o de BookReader (misma organización de Polar), así que no se da por buena.
  if (!benefits.length || !benefits.includes(lk.benefit_id)) return 'not_subscribed';
  if (lk.status !== 'granted') return 'lapsed';
  if (lk.expires_at && Date.parse(lk.expires_at) < Date.now()) return 'lapsed';
  return 'granted';
}

async function issueToken(request, env, cors, now = Date.now()) {
  // Desde un navegador, solo los orígenes de la app: otra web no puede usar una licencia aunque
  // la tenga. Sin `Origin` es un programa del usuario, que ya necesita la licencia.
  if (request.headers.has('Origin') && !cors['Access-Control-Allow-Origin']) return json({ error: 'origin' }, 403, cors);
  if (env.TOKENS) {
    const ip = request.headers.get('CF-Connecting-IP') || 'anon';
    const { success } = await env.TOKENS.limit({ key: ip });
    if (!success) return json({ error: 'rate_limited' }, 429, cors);
  }
  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad_request' }, 400, cors); }
  const key = typeof body?.license === 'string' ? body.license.trim() : '';
  if (!key || key.length > 200) return json({ error: 'bad_request' }, 400, cors);

  let verdict;
  try { verdict = await checkLicense(env, key); }
  catch (e) { return json({ error: e.message }, e.status || 502, cors); }

  const c = config(env);
  const user = await userIdOf(env, key);
  const existing = await env.DB.prepare('SELECT lapsed_at FROM users WHERE id = ?').bind(user).first();
  let readOnly = false;
  let lapsedAt = null;
  if (verdict === 'granted') {
    await env.DB.prepare(
      `INSERT INTO users (id, created_at) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET lapsed_at = NULL`,
    ).bind(user, now).run();
  } else {
    // Sin derecho a escribir. Si ya tenía datos, se le deja leerlos y exportarlos un tiempo.
    if (!existing) return json({ error: verdict === 'lapsed' ? 'lapsed' : verdict }, 403, cors);
    lapsedAt = existing.lapsed_at || now;
    if (!existing.lapsed_at) await env.DB.prepare('UPDATE users SET lapsed_at = ? WHERE id = ?').bind(lapsedAt, user).run();
    if (now - lapsedAt >= c.graceDays * DAY) return json({ error: 'lapsed' }, 403, cors);
    readOnly = true;
  }
  const token = TOKEN_PREFIX + randomId() + randomId();
  const expiresAt = now + c.tokenHours * 60 * 60 * 1000;
  await env.DB.prepare('INSERT INTO tokens (hash, user, expires_at, read_only) VALUES (?, ?, ?, ?)')
    .bind(await sha256Hex(token), user, expiresAt, readOnly ? 1 : 0).run();
  return json({ token, expiresAt, readOnly, lapsedAt, purgeAt: lapsedAt ? lapsedAt + c.graceDays * DAY : null }, 200, cors);
}

async function authenticate(request, env, now = Date.now()) {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!token.startsWith(TOKEN_PREFIX)) return null;
  const row = await env.DB.prepare('SELECT user, expires_at, read_only FROM tokens WHERE hash = ?')
    .bind(await sha256Hex(token)).first();
  if (!row || row.expires_at <= now) return null;
  return { user: row.user, readOnly: !!row.read_only };
}

// ---- Cuotas -----------------------------------------------------------------------------------

/** Reserva `size` bytes para una clave nueva SOLO si cabe en la cuota del usuario y bajo el tope
 *  global. Un INSERT condicionado: dos subidas a la vez no pueden pasarse las dos.
 *  Devuelve null si cabe, o el motivo ('quota' del usuario, 'capacity' del servicio). */
async function reserve(env, { key, user, path, size }, now = Date.now()) {
  const c = config(env);
  const row = await env.DB.prepare(
    `INSERT INTO blobs (key, user, path, size, state, created_at)
     SELECT ?, ?, ?, ?, 'pending', ?
     WHERE (SELECT COALESCE(SUM(size), 0) FROM blobs WHERE user = ?) + ? <= ?
       AND (SELECT COALESCE(SUM(size), 0) FROM blobs) + ? <= ?
     RETURNING key`,
  ).bind(key, user, path, size, now, user, size, c.dataQuota, size, c.storage).first();
  if (row) return null;
  const mine = await env.DB.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM blobs WHERE user = ?').bind(user).first();
  return mine.n + size > c.dataQuota ? 'quota' : 'capacity';
}

async function dropBlob(env, key) {
  await env.SYNC.delete(key);
  await env.DB.prepare('DELETE FROM blobs WHERE key = ?').bind(key).run();
}

// ---- Objetos ----------------------------------------------------------------------------------

function readMeta(request) {
  const name = request.headers.get('X-Name') || '';
  const keepVersions = request.headers.get('X-Keep-Versions') === '1';
  // El etag que el cliente vio la última vez. Sin él, la escritura no es condicional.
  const ifMatch = (request.headers.get('If-Match') || '').replace(/^"|"$/g, '') || null;
  // `If-None-Match: *` = crear solo si no existe: dos dispositivos que crean el mismo fichero a
  // la vez no se pisan, uno recibe 412.
  const mustCreate = !ifMatch && (request.headers.get('If-None-Match') || '').trim() === '*';
  return { name, keepVersions, ifMatch, mustCreate };
}

/** Mueve el puntero de `path` a la clave nueva, si el etag actual sigue siendo el esperado. */
async function commit(env, { user, path, name, key, etag, size, ifMatch, mustCreate }, now = Date.now()) {
  const old = await env.DB.prepare('SELECT key, etag FROM objects WHERE user = ? AND path = ?').bind(user, path).first();
  if (ifMatch && old && old.etag !== ifMatch) return { ok: false, old };
  if (ifMatch && !old) return { ok: false, old };
  if (mustCreate && old) return { ok: false, old };
  let row;
  if (old) {
    row = await env.DB.prepare(
      `UPDATE objects SET key = ?, etag = ?, size = ?, name = ?, updated_at = ?
       WHERE user = ? AND path = ? AND etag = ? RETURNING key`,
    ).bind(key, etag, size, name, now, user, path, old.etag).first();
  } else {
    row = await env.DB.prepare(
      `INSERT INTO objects (user, path, name, key, etag, size, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user, path) DO NOTHING RETURNING key`,
    ).bind(user, path, name, key, etag, size, now).first();
  }
  if (!row) return { ok: false, old };
  await env.DB.prepare(`UPDATE blobs SET state = 'live' WHERE key = ?`).bind(key).run();
  return { ok: true, old };
}

/** Tras un commit: la clave anterior pasa a versión (si se pidió) o se borra. */
async function retire(env, { user, path, old, keepVersions }) {
  if (!old) return;
  if (!keepVersions) { await dropBlob(env, old.key); return; }
  await env.DB.prepare(`UPDATE blobs SET state = 'version' WHERE key = ?`).bind(old.key).run();
  const { results = [] } = await env.DB.prepare(
    `SELECT key FROM blobs WHERE user = ? AND path = ? AND state = 'version' ORDER BY created_at DESC LIMIT -1 OFFSET ?`,
  ).bind(user, path, config(env).maxVersions).all();
  for (const r of results) await dropBlob(env, r.key);
}

/**
 * La escritura de un objeto, sin HTTP: reserva la cuota, sube a una clave nueva, mueve el
 * puntero con CAS y retira la clave anterior. La usan el PUT de los dispositivos y el MCP cuando
 * un agente apunta algo. Devuelve { etag } o { error } ('quota' | 'capacity' |
 * 'precondition_failed', con `current` = el etag que hay).
 */
export async function writeBytes(env, { user, path, name, body, size, ifMatch = null, mustCreate = false, keepVersions = false }, now = Date.now()) {
  const etag = randomId();
  const key = blobKey(user, path, etag);
  const why = await reserve(env, { key, user, path, size }, now);
  if (why) { await refused(env, now); return { error: why }; }
  if (!(await spend(env, 'a', now))) {
    await env.DB.prepare('DELETE FROM blobs WHERE key = ?').bind(key).run();
    await refused(env, now);
    return { error: 'capacity' };
  }
  try {
    await env.SYNC.put(key, body, { httpMetadata: { contentType: 'application/octet-stream' } });
  } catch (e) {
    await env.DB.prepare('DELETE FROM blobs WHERE key = ?').bind(key).run();
    throw e;
  }
  const r = await commit(env, { user, path, name, key, etag, size, ifMatch, mustCreate }, now);
  if (!r.ok) {
    await dropBlob(env, key);
    return { error: 'precondition_failed', current: r.old && r.old.etag };
  }
  await retire(env, { user, path, old: r.old, keepVersions });
  return { etag };
}

async function putObject(path, request, env, cors, who, now = Date.now()) {
  if (who.readOnly) return json({ error: 'read_only' }, 403, cors);
  const c = config(env);
  const meta = readMeta(request);
  if (meta.name.length > NAME_MAX) return json({ error: 'bad_request' }, 400, cors);
  const len = Number(request.headers.get('Content-Length') || 0);
  if (!len) return json({ error: 'length_required' }, 411, cors);
  if (len > c.maxBytes) return json({ error: 'too_large', max: c.maxBytes }, 413, cors);
  if (env.WRITES) {
    const { success } = await env.WRITES.limit({ key: who.user });
    if (!success) return json({ error: 'rate_limited' }, 429, cors);
  }
  // Antes de gastar nada: un If-Match que ya no coincide es un 412 sin tocar R2.
  if (meta.ifMatch || meta.mustCreate) {
    const cur = await env.DB.prepare('SELECT etag FROM objects WHERE user = ? AND path = ?').bind(who.user, path).first();
    if (cur && (meta.mustCreate || cur.etag !== meta.ifMatch)) return json({ error: 'precondition_failed', etag: cur.etag }, 412, cors);
    if (!cur && meta.ifMatch) return json({ error: 'precondition_failed', etag: null }, 412, cors);
  }
  const w = await writeBytes(env, { user: who.user, path, body: request.body, size: len, ...meta }, now);
  if (w.error === 'precondition_failed') return json({ error: w.error, etag: w.current || null }, 412, cors);
  if (w.error) return json({ error: w.error }, 507, cors);
  return json({ etag: w.etag, size: len }, 200, { ...cors, ETag: w.etag });
}

async function serveKey(env, key, cors, extra = {}) {
  if (!(await spend(env, 'b'))) { await refused(env); return json({ error: 'capacity' }, 503, cors); }
  const obj = await env.SYNC.get(key);
  if (!obj) return json({ error: 'not_found' }, 404, cors);
  return new Response(obj.body, {
    status: 200,
    headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(obj.size), 'Cache-Control': 'no-store', ...extra, ...cors },
  });
}

async function getObject(path, env, cors, who) {
  // D1 primero: lo que no existe se contesta sin gastar una lectura de R2.
  const row = await env.DB.prepare('SELECT key, etag, name, size FROM objects WHERE user = ? AND path = ?').bind(who.user, path).first();
  if (!row) return json({ error: 'not_found' }, 404, cors);
  return serveKey(env, row.key, cors, { ETag: row.etag, 'X-Name': row.name, 'X-Size': String(row.size) });
}

async function deleteObject(path, env, cors, who) {
  if (who.readOnly) return json({ error: 'read_only' }, 403, cors);
  const row = await env.DB.prepare('DELETE FROM objects WHERE user = ? AND path = ? RETURNING key').bind(who.user, path).first();
  if (!row) return json({ ok: true }, 200, cors);
  const { results = [] } = await env.DB.prepare('SELECT key FROM blobs WHERE user = ? AND path = ?').bind(who.user, path).all();
  for (const r of results) await dropBlob(env, r.key);
  return json({ ok: true }, 200, cors);
}

async function listObjects(env, cors, who) {
  const { results = [] } = await env.DB.prepare(
    'SELECT path, name, etag, size, updated_at AS updatedAt FROM objects WHERE user = ?',
  ).bind(who.user).all();
  return json({ items: results }, 200, cors);
}

async function metaOf(path, env, cors, who) {
  const row = await env.DB.prepare('SELECT etag, size, name, updated_at AS updatedAt FROM objects WHERE user = ? AND path = ?').bind(who.user, path).first();
  return row ? json(row, 200, cors) : json({ error: 'not_found' }, 404, cors);
}

async function listVersions(path, env, cors, who) {
  const { results = [] } = await env.DB.prepare(
    `SELECT key, size, created_at FROM blobs WHERE user = ? AND path = ? AND state = 'version' ORDER BY created_at DESC`,
  ).bind(who.user, path).all();
  return json({ versions: results.map((r) => ({ id: idOfKey(r.key), size: r.size, at: r.created_at })) }, 200, cors);
}

async function getVersion(path, id, env, cors, who) {
  const key = blobKey(who.user, path, id);
  const row = await env.DB.prepare(`SELECT key FROM blobs WHERE key = ? AND user = ? AND state = 'version'`).bind(key, who.user).first();
  if (!row) return json({ error: 'not_found' }, 404, cors);
  return serveKey(env, key, cors);
}

export async function status(env, who, now = Date.now()) {
  const c = config(env);
  const { results = [] } = await env.DB.prepare(
    `SELECT state, COALESCE(SUM(size), 0) AS bytes FROM blobs WHERE user = ? GROUP BY state`,
  ).bind(who.user).all();
  const sum = (pred) => results.filter(pred).reduce((a, r) => a + r.bytes, 0);
  const u = await env.DB.prepare('SELECT lapsed_at, wipe_at FROM users WHERE id = ?').bind(who.user).first();
  const objects = await env.DB.prepare('SELECT COUNT(*) AS n FROM objects WHERE user = ?').bind(who.user).first();
  const lapsedAt = (u && u.lapsed_at) || null;
  return {
    readOnly: who.readOnly,
    objects: objects.n,
    used: { data: sum((r) => r.state !== 'version'), versions: sum((r) => r.state === 'version') },
    quota: c.dataQuota,
    lapsedAt,
    purgeAt: lapsedAt ? lapsedAt + c.graceDays * DAY : null,
    wipeAt: (u && u.wipe_at) || null,
    now,
  };
}

// DELETE /v1/all — empezar de cero. Borrar el sync entero pide PROBAR LA CLAVE (`pid`, la ruta
// del fichero de control, que solo sabe calcular quien la tiene): una licencia filtrada no debe
// bastar para vaciar el sync de nadie. Sin la prueba, el borrado se APUNTA y lo ejecuta la purga
// pasados WIPE_DELAY_DAYS; cualquier dispositivo con la clave lo cancela. Un espacio sin objetos
// se borra al momento.
async function wipeRoute(request, env, cors, who, now = Date.now()) {
  if (who.readOnly) return json({ error: 'read_only' }, 403, cors);
  let body = {};
  try { body = await request.json(); } catch { /* sin cuerpo: sin prueba */ }
  const objects = await env.DB.prepare('SELECT COUNT(*) AS n FROM objects WHERE user = ?').bind(who.user).first();
  if (objects.n === 0 || await provesKey(env, who.user, body?.pid)) {
    await wipeUser(env, who.user);
    return json({ ok: true, wiped: true }, 200, cors);
  }
  if (body?.schedule !== true) return json({ error: 'key_proof_required' }, 403, cors);
  const wipeAt = now + config(env).wipeDelayDays * DAY;
  const row = await env.DB.prepare('UPDATE users SET wipe_at = COALESCE(wipe_at, ?) WHERE id = ? RETURNING wipe_at')
    .bind(wipeAt, who.user).first();
  return json({ ok: true, wiped: false, wipeAt: row ? row.wipe_at : wipeAt }, 202, cors);
}

async function cancelWipeRoute(request, env, cors, who) {
  let body = {};
  try { body = await request.json(); } catch { /* sin cuerpo */ }
  if (!(await provesKey(env, who.user, body?.pid))) return json({ error: 'key_proof_required' }, 403, cors);
  await env.DB.prepare('UPDATE users SET wipe_at = NULL WHERE id = ?').bind(who.user).run();
  return json({ ok: true }, 200, cors);
}

/** Borra TODO lo del usuario (empezar de cero tras perder la clave, o fin del periodo de gracia). */
export async function wipeUser(env, user) {
  for (;;) {
    const { results = [] } = await env.DB.prepare('SELECT key FROM blobs WHERE user = ? LIMIT 1000').bind(user).all();
    if (!results.length) break;
    await env.SYNC.delete(results.map((r) => r.key));
    for (const r of results) await env.DB.prepare('DELETE FROM blobs WHERE key = ?').bind(r.key).run();
  }
  await env.DB.prepare('DELETE FROM objects WHERE user = ?').bind(user).run();
  // Los tokens de agentes llevan la clave vieja: con un sync nuevo no servirían de nada.
  await env.DB.prepare('DELETE FROM mcp_tokens WHERE user = ?').bind(user).run();
  await env.DB.prepare('DELETE FROM pair_codes WHERE user = ?').bind(user).run();
  await env.DB.prepare('UPDATE users SET wipe_at = NULL WHERE id = ?').bind(user).run();
}

// ---- Mantenimiento y gasto --------------------------------------------------------------------

/** Purga diaria, siempre desde D1 (sin listar R2). */
export async function purge(env, now = Date.now()) {
  const c = config(env);
  const out = { tokens: 0, mcpTokens: 0, users: 0, versions: 0, pending: 0, wipes: 0, pairCodes: 0, oauthRequests: 0 };
  const t = await env.DB.prepare('DELETE FROM tokens WHERE expires_at < ? RETURNING hash').bind(now).all();
  out.tokens = (t.results || []).length;
  const mt = await env.DB.prepare('DELETE FROM mcp_tokens WHERE expires_at < ? RETURNING id').bind(now).all();
  out.mcpTokens = (mt.results || []).length;
  out.pairCodes = await purgePairs(env, now);
  out.oauthRequests = await OAuth.purgeRequests(env, now);

  const { results: wipes = [] } = await env.DB.prepare('SELECT id FROM users WHERE wipe_at IS NOT NULL AND wipe_at <= ?').bind(now).all();
  for (const u of wipes) await wipeUser(env, u.id);
  out.wipes = wipes.length;

  const { results: gone = [] } = await env.DB.prepare('SELECT id FROM users WHERE lapsed_at IS NOT NULL AND lapsed_at < ?')
    .bind(now - c.graceDays * DAY).all();
  for (const u of gone) {
    await wipeUser(env, u.id);
    await env.DB.prepare('DELETE FROM tokens WHERE user = ?').bind(u.id).run();
    await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(u.id).run();
    out.users++;
  }

  const { results: old = [] } = await env.DB.prepare(`SELECT key FROM blobs WHERE state = 'version' AND created_at < ? LIMIT 1000`)
    .bind(now - c.versionDays * DAY).all();
  for (const r of old) await dropBlob(env, r.key);
  out.versions = old.length;

  const { results: stale = [] } = await env.DB.prepare(`SELECT key FROM blobs WHERE state = 'pending' AND created_at < ? LIMIT 1000`)
    .bind(now - DAY).all();
  for (const r of stale) await dropBlob(env, r.key);
  out.pending = stale.length;
  return out;
}

/** Estado del gasto frente a lo incluido gratis. Protegido con USAGE_TOKEN (secret). */
export async function usage(env, now = Date.now()) {
  const st = await env.DB.prepare('SELECT COUNT(DISTINCT user) AS users, COALESCE(SUM(size), 0) AS bytes FROM blobs').first();
  const active = await env.DB.prepare('SELECT COUNT(*) AS n FROM users WHERE lapsed_at IS NULL').first();
  const agents = await env.DB.prepare('SELECT COUNT(*) AS n FROM mcp_tokens WHERE expires_at > ?').bind(now).first();
  const u = await env.DB.prepare('SELECT class_a, class_b, refused FROM usage WHERE month = ?').bind(monthOf(now)).first()
    || { class_a: 0, class_b: 0, refused: 0 };
  const c = config(env);
  const pct = (v, of) => Math.round((v / of) * 1000) / 10;
  return {
    month: monthOf(now),
    users: { active: active.n, withData: st.users },
    agents: agents.n,
    storage: { bytes: st.bytes, cap: c.storage, pctOfFree: pct(st.bytes, FREE.storage) },
    classA: { ops: u.class_a, cap: c.classA, pctOfFree: pct(u.class_a, FREE.classA) },
    classB: { ops: u.class_b, cap: c.classB, pctOfFree: pct(u.class_b, FREE.classB) },
    refused: u.refused,
  };
}

// ---- Router -----------------------------------------------------------------------------------

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    const { pathname, origin } = new URL(request.url);
    const method = request.method;
    // OAuth (F4): descubrimiento, registro y token con CORS abierto; /authorize es navegación.
    const oauthPublic = pathname.startsWith('/.well-known/oauth-') || pathname === '/register' || pathname === '/token';
    if (method === 'OPTIONS') return new Response(null, { status: 204, headers: oauthPublic ? OAuth.OPEN_CORS : cors });
    try {
      if (pathname === '/.well-known/oauth-protected-resource' || pathname === '/.well-known/oauth-protected-resource/mcp') {
        return OAuth.protectedResource(origin);
      }
      if (pathname === '/.well-known/oauth-authorization-server') return OAuth.authorizationServer(origin);
      if (pathname === '/register' && method === 'POST') return await OAuth.register(request, env);
      if (pathname === '/authorize' && method === 'GET') return await OAuth.authorize(request, env);
      if (pathname === '/token' && method === 'POST') return await OAuth.token(request, env);
      if (pathname === '/v1/sync-token' && method === 'POST') return await issueToken(request, env, cors);
      if (pathname === '/v1/usage' && method === 'GET') {
        const auth = request.headers.get('Authorization') || '';
        if (!env.USAGE_TOKEN || auth !== `Bearer ${env.USAGE_TOKEN}`) return json({ error: 'forbidden' }, 403);
        return json(await usage(env), 200);
      }
      if (pathname === '/mcp') return await mcpRoute(request, env, { resourceMetadata: OAuth.resourceMetadataUrl(origin) });
      // Reclamar un emparejamiento: sin token, el id del enlace es la credencial (pair.js).
      const pc = pathname.match(/^\/v1\/pair\/([A-Za-z0-9_-]+)\/claim$/);
      if (pc && method === 'POST') {
        if (!PAIR_ID_RE.test(pc[1])) return json({ error: 'gone' }, 410, cors);
        return await claimPairRoute(pc[1], request, env, cors, { json });
      }
      if (!pathname.startsWith('/v1/')) return json({ error: 'not_found' }, 404, cors);

      const who = await authenticate(request, env);
      if (!who) return json({ error: 'unauthorized' }, 401, cors);

      if (pathname === '/v1/status' && method === 'GET') return json(await status(env, who), 200, cors);
      if (pathname === '/v1/list' && method === 'GET') return await listObjects(env, cors, who);
      if (pathname === '/v1/all' && method === 'DELETE') return await wipeRoute(request, env, cors, who);
      if (pathname === '/v1/all/cancel' && method === 'POST') return await cancelWipeRoute(request, env, cors, who);
      if (pathname === '/v1/pair' && method === 'POST') return await createPairRoute(request, env, cors, who, { json, randomId });
      const pr = pathname.match(/^\/v1\/pair\/([A-Za-z0-9_-]{22})$/);
      if (pr && method === 'GET') return await pairStatusRoute(pr[1], env, cors, who, { json });
      if (pr && method === 'DELETE') return await cancelPairRoute(pr[1], env, cors, who, { json });
      if (pathname === '/v1/key-owner' && method === 'POST') return await keyOwnerRoute(request, env, cors, who, { json });
      if (pathname === '/v1/mcp-tokens') {
        if (method === 'GET') return await listTokensRoute(env, cors, who);
        if (method === 'POST') return await createTokenRoute(request, env, cors, who);
      }
      const oq = pathname.match(/^\/v1\/oauth\/requests\/([A-Za-z0-9_-]{22})$/);
      if (oq && method === 'GET') return await OAuth.requestInfo(oq[1], env, cors);
      if (oq && method === 'POST') return await OAuth.answerRequest(oq[1], request, env, cors, who);
      const mt = pathname.match(/^\/v1\/mcp-tokens\/([A-Za-z0-9_-]{22})$/);
      if (mt && method === 'DELETE') return await revokeTokenRoute(mt[1], env, cors, who);

      const m = pathname.match(/^\/v1\/(o|meta|versions)\/([^/]+)(?:\/([^/]+))?$/);
      if (m && PATH_RE.test(m[2])) {
        const [, kind, path, sub] = m;
        if (kind === 'o' && !sub) {
          if (method === 'GET') return await getObject(path, env, cors, who);
          if (method === 'PUT') return await putObject(path, request, env, cors, who);
          if (method === 'DELETE') return await deleteObject(path, env, cors, who);
        }
        if (kind === 'meta' && !sub && method === 'GET') return await metaOf(path, env, cors, who);
        if (kind === 'versions' && method === 'GET') {
          if (!sub) return await listVersions(path, env, cors, who);
          if (ID_RE.test(sub)) return await getVersion(path, sub, env, cors, who);
        }
      }
      return json({ error: 'not_found' }, 404, cors);
    } catch (e) {
      // D1 o R2 caídos o sin cuota del plan gratuito: un 503, nunca algo que cobre. Sin rutas ni
      // nombres en el log: solo el mensaje del error.
      console.error('sync:', e?.message || e);
      return json({ error: 'unavailable' }, 503, cors);
    }
  },
  async scheduled(_event, env, ctx) {
    ctx.waitUntil((async () => {
      const removed = await purge(env);
      const u = await usage(env);
      // Aviso en los logs (observability) desde el 50 % de lo gratis.
      const worst = Math.max(u.storage.pctOfFree, u.classA.pctOfFree, u.classB.pctOfFree);
      console.log(JSON.stringify({ purge: removed, ...u, alert: worst >= 50 }));
    })());
  },
};
