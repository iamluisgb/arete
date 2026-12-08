// F4 · OAuth 2.1 para el MCP remoto (docs/PLAN-PLUS.md): lo que piden claude.ai (conectores) y los
// clientes MCP con navegador, según la especificación de autorización de MCP. Port del borrador de
// BookReader (scratch/bookreader-oauth-wip) con lo que FnF demostró que hace falta en claude.ai:
// CIMD (el client_id es una URL https con su documento) y todos los permisos anunciados.
//
//   cliente ──GET /.well-known/oauth-protected-resource──▶ «el servidor de auth soy yo mismo»
//   cliente ──POST /register──▶ client_id        (registro dinámico, RFC 7591)  ─┐ uno de los dos
//   cliente: client_id = https://…/metadata.json  (CIMD: se descarga el documento) ┘
//   navegador ──GET /authorize?…&code_challenge──▶ 302 a la APP: APP_URL#mcp-connect=<id>
//   app (con la sesión del sync) ──«Permitir»──▶ POST /v1/oauth/requests/<id> { key, license, write }
//                                 ◀── { redirect: redirect_uri?code=…&state=… }
//   cliente ──POST /token (code + code_verifier)──▶ access_token = un token ar-mcp-… más
//
// POR QUÉ LA APP Y NO UNA PÁGINA DE LOGIN: no hay cuentas. Quien puede autorizar es quien tiene la
// clave del sync, y la clave vive en la app (localStorage de su origen). La app enseña quién pide
// acceso y adónde vuelve, y al aprobar manda la clave y la licencia. Se guardan cifradas con una
// clave derivada del CÓDIGO de autorización (un solo uso, cinco minutos); al canjearlo se vuelven a
// cifrar con el token final, como un token creado a mano (src/mcp.js). Cada conexión sale en
// Ajustes → Copia de seguridad → Agentes y se revoca igual.
//
// Sin refresh tokens: el de acceso dura como uno creado a mano (90 días) y la licencia se revalida
// cada día igualmente. Al caducar, el cliente vuelve a pedir permiso.

import * as C from '../../../js/sync/crypto.js';
import { sha256Hex, randomId, userIdOf } from './index.js';
import { wrap, unwrap, storeToken, keyOpens, SCOPES } from './mcp.js';

const REQUEST_TTL_MS = 15 * 60 * 1000;
const CODE_TTL_MS = 5 * 60 * 1000;
const TOKEN_DAYS = 90;
const CIMD_CACHE_MS = 24 * 60 * 60 * 1000;
const CIMD_MAX_BYTES = 5 * 1024;
const CIMD_TIMEOUT_MS = 5000;
const DEFAULT_APP_URL = 'https://arete.raiatech.com/app.html';

// Descubrimiento, registro y token se llaman desde cualquier sitio (clientes con navegador
// incluidos) y no usan cookies: CORS abierto.
export const OPEN_CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, MCP-Protocol-Version',
};

const json = (obj, status = 200, headers = {}) => new Response(JSON.stringify(obj), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
});
const oauthError = (error, description, status = 400) => json({ error, error_description: description }, status, OPEN_CORS);
const page = (status, text) => new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

// ---- Descubrimiento ------------------------------------------------------------------------------

export const resourceMetadataUrl = (origin) => origin + '/.well-known/oauth-protected-resource';

// Todos los permisos, no solo leer: los conectores piden lo que se anuncia, y la pantalla de la app
// no podría ofrecer «puede apuntar» (lo aprendido en FnF). Leer va siempre; escribir lo decide el
// atleta al aprobar.
export function protectedResource(origin) {
  return json({
    resource: origin + '/mcp',
    authorization_servers: [origin],
    scopes_supported: SCOPES,
    bearer_methods_supported: ['header'],
    resource_name: 'Areté',
  }, 200, OPEN_CORS);
}

export function authorizationServer(origin) {
  return json({
    issuer: origin,
    authorization_endpoint: origin + '/authorize',
    token_endpoint: origin + '/token',
    registration_endpoint: origin + '/register',
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    client_id_metadata_document_supported: true,
    scopes_supported: SCOPES,
  }, 200, OPEN_CORS);
}

// ---- Clientes: registro dinámico y CIMD -------------------------------------------------------------

/** Una redirect URI vale si es https, o http a la propia máquina (clientes de escritorio). */
function okRedirect(u) {
  try {
    const url = new URL(u);
    if (url.hash) return false;
    if (url.protocol === 'https:') return true;
    return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  } catch {
    return false;
  }
}

const okRedirects = (uris) => Array.isArray(uris) && uris.length > 0 && uris.length <= 10
  && uris.every((u) => typeof u === 'string' && u.length < 500 && okRedirect(u));

export async function register(request, env, now = Date.now()) {
  if (env.TOKENS) {
    const { success } = await env.TOKENS.limit({ key: 'reg:' + (request.headers.get('CF-Connecting-IP') || 'anon') });
    if (!success) return oauthError('temporarily_unavailable', 'rate limited', 429);
  }
  let body;
  try { body = await request.json(); } catch { return oauthError('invalid_client_metadata', 'JSON inválido'); }
  const uris = body?.redirect_uris;
  if (!okRedirects(uris)) return oauthError('invalid_redirect_uri', 'redirect_uris: https, o http a localhost');
  const name = (typeof body.client_name === 'string' && body.client_name.trim().slice(0, 100)) || new URL(uris[0]).host;
  const id = randomId();
  await env.DB.prepare('INSERT INTO oauth_clients (id, name, redirect_uris, origin, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, name, JSON.stringify(uris), 'dcr', now, now).run();
  return json({
    client_id: id, client_name: name, redirect_uris: uris, client_id_issued_at: Math.floor(now / 1000),
    grant_types: ['authorization_code'], response_types: ['code'], token_endpoint_auth_method: 'none',
  }, 201, OPEN_CORS);
}

/** ¿Este client_id es una URL de CIMD? https, puerto por defecto, con ruta y sin credenciales. */
export function isCimdUrl(id) {
  if (typeof id !== 'string' || id.length > 255) return false;
  try {
    const u = new URL(id);
    return u.protocol === 'https:' && !u.port && !u.username && !u.password && !u.hash && u.pathname.length > 1;
  } catch {
    return false;
  }
}

/** Descarga y valida el documento del cliente. Lanza Error con el motivo. */
export async function fetchCimd(url, fetchImpl = fetch) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), CIMD_TIMEOUT_MS);
  let text;
  try {
    // Sin seguir redirecciones: el documento tiene que estar en SU URL (el id lo dice).
    const res = await fetchImpl(url, { headers: { Accept: 'application/json', 'User-Agent': 'arete-mcp-oauth' }, redirect: 'manual', signal: ctl.signal });
    if (res.status !== 200) throw new Error(`el documento del cliente responde ${res.status}`);
    text = await res.text();
  } finally {
    clearTimeout(timer);
  }
  if (text.length > CIMD_MAX_BYTES) throw new Error('documento del cliente demasiado grande');
  let doc;
  try { doc = JSON.parse(text); } catch { throw new Error('el documento del cliente no es JSON'); }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new Error('el documento del cliente no es un objeto');
  if (doc.client_id !== url) throw new Error('el client_id del documento no coincide con su URL');
  // Un documento público no puede llevar secreto: solo clientes públicos con PKCE.
  if ((doc.token_endpoint_auth_method || 'none') !== 'none') throw new Error('solo clientes públicos (token_endpoint_auth_method none)');
  if (!okRedirects(doc.redirect_uris)) throw new Error('redirect_uris no válidas');
  return doc;
}

/** { id, name, redirect_uris } o null. Los CIMD se descargan y se guardan 24 h. */
export async function getClient(env, id, now = Date.now(), fetchImpl = fetch) {
  if (!id || id.length > 255) return null;
  const row = await env.DB.prepare('SELECT id, name, redirect_uris, origin, updated_at FROM oauth_clients WHERE id = ?').bind(id).first();
  if (!isCimdUrl(id)) return row && row.origin === 'dcr' ? { ...row, redirect_uris: JSON.parse(row.redirect_uris) } : null;
  if (row && now - row.updated_at < CIMD_CACHE_MS) return { ...row, redirect_uris: JSON.parse(row.redirect_uris) };
  let doc;
  try {
    doc = await fetchCimd(id, fetchImpl);
  } catch (e) {
    console.warn('cimd:', new URL(id).host, e.message);
    return null;   // si ahora falla la descarga, no se sigue con datos viejos
  }
  const name = (typeof doc.client_name === 'string' && doc.client_name.trim().slice(0, 100)) || new URL(id).hostname;
  await env.DB.prepare(
    `INSERT INTO oauth_clients (id, name, redirect_uris, origin, created_at, updated_at) VALUES (?, ?, ?, 'cimd', ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, redirect_uris = excluded.redirect_uris, updated_at = excluded.updated_at`,
  ).bind(id, name, JSON.stringify(doc.redirect_uris), now, now).run();
  return { id, name, redirect_uris: doc.redirect_uris, origin: 'cimd' };
}

// ---- /authorize y la respuesta de la app --------------------------------------------------------------

const scopesOf = (s) => String(s || '').split(/[\s,]+/).filter((x) => SCOPES.includes(x));

export async function authorize(request, env, now = Date.now(), fetchImpl = fetch) {
  const q = new URL(request.url).searchParams;
  const client = await getClient(env, q.get('client_id') || '', now, fetchImpl);
  const redirectUri = q.get('redirect_uri') || '';
  // Sin cliente o con una redirect URI que no es suya, NO se redirige a ningún sitio.
  if (!client) return page(400, 'Areté: cliente OAuth desconocido o sin documento válido.');
  if (!client.redirect_uris.includes(redirectUri)) return page(400, 'Areté: redirect_uri no registrada para este cliente.');
  const back = (error) => {
    const u = new URL(redirectUri);
    u.searchParams.set('error', error);
    if (q.get('state')) u.searchParams.set('state', q.get('state'));
    return Response.redirect(u.toString(), 302);
  };
  if (q.get('response_type') !== 'code') return back('unsupported_response_type');
  const challenge = q.get('code_challenge') || '';
  if (q.get('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) return back('invalid_request');
  const id = randomId();
  // `scopes` guarda lo PEDIDO hasta que la app responda; entonces, lo concedido.
  await env.DB.prepare('INSERT INTO oauth_requests (id, client_id, redirect_uri, state, challenge, scopes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(id, client.id, redirectUri, q.get('state'), challenge, scopesOf(q.get('scope')).join(','), now).run();
  return Response.redirect((env.APP_URL || DEFAULT_APP_URL) + '#mcp-connect=' + id, 302);
}

async function pending(env, id, now) {
  const row = await env.DB.prepare(
    `SELECT r.*, c.name AS client_name FROM oauth_requests r JOIN oauth_clients c ON c.id = r.client_id WHERE r.id = ?`,
  ).bind(id).first();
  if (!row || row.approved_at || now - row.created_at > REQUEST_TTL_MS) return null;
  return row;
}

/** GET /v1/oauth/requests/<id>: lo que la app enseña antes de «Permitir». */
export async function requestInfo(id, env, cors, now = Date.now()) {
  const row = await pending(env, id, now);
  if (!row) return json({ error: 'not_found' }, 404, cors);
  return json({
    client: row.client_name,
    redirectHost: new URL(row.redirect_uri).host,
    wantsWrite: String(row.scopes || '').split(',').includes('write'),
  }, 200, cors);
}

/** POST /v1/oauth/requests/<id> { approve, write, key, license }: la respuesta del atleta. */
export async function answerRequest(id, request, env, cors, who, now = Date.now()) {
  const row = await pending(env, id, now);
  if (!row) return json({ error: 'not_found' }, 404, cors);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad_request' }, 400, cors); }
  const back = new URL(row.redirect_uri);
  if (row.state) back.searchParams.set('state', row.state);
  if (body?.approve !== true) {
    await env.DB.prepare('DELETE FROM oauth_requests WHERE id = ?').bind(id).run();
    back.searchParams.set('error', 'access_denied');
    return json({ redirect: back.toString() }, 200, cors);
  }
  if (who.readOnly) return json({ error: 'read_only' }, 403, cors);
  const license = typeof body.license === 'string' ? body.license.trim() : '';
  let raw;
  try { raw = C.fromB64url(String(body.key || '')); } catch { raw = null; }
  if (!license || !raw || raw.length !== 32) return json({ error: 'bad_request' }, 400, cors);
  if (await userIdOf(env, license) !== who.user) return json({ error: 'license_mismatch' }, 403, cors);
  if (!(await keyOpens(env, who.user, raw))) return json({ error: 'wrong_key' }, 403, cors);
  const code = 'ar-code-' + C.b64url(crypto.getRandomValues(new Uint8Array(32)));
  const granted = body.write === true ? 'read,write' : 'read';
  await env.DB.prepare('UPDATE oauth_requests SET code_hash = ?, user = ?, scopes = ?, wrapped = ?, approved_at = ? WHERE id = ? AND approved_at IS NULL')
    .bind(await sha256Hex(code), who.user, granted, await wrap(code, { k: C.b64url(raw), l: license }), now, id).run();
  back.searchParams.set('code', code);
  return json({ redirect: back.toString() }, 200, cors);
}

// ---- /token -----------------------------------------------------------------------------------------

async function s256(verifier) {
  return C.b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
}

export async function token(request, env, now = Date.now()) {
  let p;
  const type = request.headers.get('Content-Type') || '';
  try {
    p = type.includes('application/json')
      ? new URLSearchParams(Object.entries(await request.json()).map(([k, v]) => [k, String(v)]))
      : new URLSearchParams(await request.text());
  } catch {
    return oauthError('invalid_request', 'cuerpo ilegible');
  }
  if (p.get('grant_type') !== 'authorization_code') return oauthError('unsupported_grant_type', 'solo authorization_code');
  const code = p.get('code') || '';
  if (!code.startsWith('ar-code-')) return oauthError('invalid_grant', 'código inválido');
  // Un solo uso: se borra al leerlo, gane quien gane una carrera.
  const row = await env.DB.prepare(
    `DELETE FROM oauth_requests WHERE code_hash = ? RETURNING client_id, redirect_uri, challenge, user, scopes, wrapped, approved_at`,
  ).bind(await sha256Hex(code)).first();
  if (!row || now - row.approved_at > CODE_TTL_MS) return oauthError('invalid_grant', 'código caducado o ya usado');
  if (p.get('client_id') !== row.client_id) return oauthError('invalid_grant', 'client_id no coincide');
  if (p.get('redirect_uri') && p.get('redirect_uri') !== row.redirect_uri) return oauthError('invalid_grant', 'redirect_uri no coincide');
  if (await s256(p.get('code_verifier') || '') !== row.challenge) return oauthError('invalid_grant', 'PKCE: code_verifier no coincide');
  const props = await unwrap(code, row.wrapped);
  const client = await env.DB.prepare('SELECT name FROM oauth_clients WHERE id = ?').bind(row.client_id).first();
  const scopes = String(row.scopes || 'read').split(',');
  const t = await storeToken(env, {
    user: row.user, name: (client && client.name) || 'OAuth', kind: 'oauth',
    raw: C.fromB64url(props.k), license: props.l, days: TOKEN_DAYS, scopes,
  }, now);
  return json({ access_token: t.token, token_type: 'Bearer', expires_in: TOKEN_DAYS * 24 * 60 * 60, scope: t.scopes.join(' ') }, 200, OPEN_CORS);
}

/** Peticiones a medias o códigos sin canjear de hace más de un día (purga diaria). */
export async function purgeRequests(env, now = Date.now()) {
  const r = await env.DB.prepare('DELETE FROM oauth_requests WHERE created_at < ? RETURNING id').bind(now - 24 * 60 * 60 * 1000).all();
  return (r.results || []).length;
}
