// El MCP de Areté, servido desde el Worker del sync (docs/PLAN-PLUS.md · F3): un agente (Claude
// Code, Claude Desktop, Hermes, opencode…) lee el historial del atleta sin instalar nada.
// Portado del MCP remoto de BookReader (workers/sync/src/mcp.js de aquel repo).
//
// LA CLAVE. El sync es de extremo a extremo y el servidor no tiene la clave. Para responder a un
// agente hace falta, así que viaja así:
//   - Al crear un token (en la app, con la sesión del sync), la app manda la clave y la licencia.
//     Se guardan CIFRADAS con una clave que se deriva del propio token (HKDF), y del token solo
//     se guarda el hash. El token se enseña una vez y no se puede recuperar.
//   - En cada petición del agente, el token descifra la clave en memoria, se lee la db, se
//     responde y se olvida. En D1 no queda nada que se pueda descifrar sin un token.
// El precio: mientras responde, este Worker ve los datos en claro. Es una conexión que el atleta
// crea a sabiendas y revoca cuando quiere (Ajustes → Agentes).
//
// LA SUSCRIPCIÓN. Un token dura meses; la licencia se revalida contra Polar una vez al día con la
// licencia que guarda cifrada. Caducada: se sigue leyendo durante el plazo de gracia (como el
// sync); después, 403.
//
// PROTOCOLO: MCP sobre HTTP «streamable», sin estado y sin SSE. Cada POST lleva un mensaje
// JSON-RPC (o un lote) y la respuesta es JSON.

import * as C from '../../../js/sync/crypto.js';
import { DB_PATH, KEYCHECK_PATH } from '../../../js/sync/layout.js';
import { spend, refused, sha256Hex, randomId, config, checkLicense, userIdOf, writeBytes, json } from './index.js';
import { toolsFor, runRead, applyWrite, isWrite, rewrap, dbOf } from './tools.js';

const DAY = 24 * 60 * 60 * 1000;
export const MCP_TOKEN_PREFIX = 'ar-mcp-';
const MAX_TOKENS = 20;
const DEFAULT_DAYS = 90;
const MAX_DAYS = 365;
const NAME_MAX = 60;
const LICENSE_RECHECK_MS = DAY;
const LAST_USED_EVERY_MS = 60 * 60 * 1000;
const WRITE_RETRIES = 3;
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
export const SCOPES = ['read', 'write'];
const TOO_MANY_CALLS = 'Demasiadas llamadas seguidas a Areté con este token (más de 60 por minuto). ' +
  'Espera un minuto antes de seguir y no repitas en bucle la misma llamada.';
const SERVER_INFO = { name: 'arete', title: 'Areté', version: '1.0.0' };
const INSTRUCTIONS = [
  'Lee el historial de entrenamiento del atleta en Areté: fuerza, carreras, peso, el perfil de',
  '7 dominios (su nivel es el del dominio más bajo), el plan y lo que toca hoy. Empieza por',
  '`get_snapshot`, que es el resumen que usa el coach de la app; las demás tools sirven para',
  'excavar. Los pesos de hoy salen de `get_next_prescription`: no los calcules tú. Para',
  'prescribir, solo ejercicios que devuelva `find_exercises`. Si el token puede escribir,',
  '`log_workout`, `log_run` y `log_body` apuntan lo ya hecho: confirma con el atleta antes.',
  'Para diseñar o ajustar el plan híbrido (fuerza + carrera): lee `get_plan_detail`,',
  '`get_week_review`, `get_load`, `get_goals` y `get_adjustment_signals`, y usa',
  '`propose_hybrid_plan`, `propose_plan_edit` o `propose_goal`. Nada se aplica solo: el atleta',
  'acepta o rechaza cada propuesta en la app, y `get_proposals` dice qué pasó. Los prompts',
  '`crear_plan_hibrido` y `revision_semanal` traen el método.',
  'Son datos de salud: no los copies a otros sitios sin que el atleta lo pida.',
].join(' ');

// ---- La clave, cifrada con el token ----------------------------------------------------------

async function wrapKeyOf(secret) {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: new TextEncoder().encode('arete-mcp-wrap-v1') },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

/** El secreto de un token (ar-mcp-…) o de un código OAuth (ar-code-…): los bytes tras el prefijo. */
export const secretOf = (token) => C.fromB64url(token.slice(token.indexOf('-', 3) + 1));

export async function wrap(token, props) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await wrapKeyOf(secretOf(token)), new TextEncoder().encode(JSON.stringify(props)));
  const out = new Uint8Array(12 + ct.byteLength);
  out.set(iv);
  out.set(new Uint8Array(ct), 12);
  return C.b64url(out);
}

export async function unwrap(token, wrapped) {
  const buf = C.fromB64url(wrapped);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, await wrapKeyOf(secretOf(token)), buf.slice(12));
  return JSON.parse(new TextDecoder().decode(pt));
}

export function newToken() {
  return MCP_TOKEN_PREFIX + C.b64url(crypto.getRandomValues(new Uint8Array(32)));
}

export function normScopes(list) {
  const set = new Set(['read']);
  for (const s of Array.isArray(list) ? list : []) if (SCOPES.includes(s)) set.add(s);
  return SCOPES.filter((s) => set.has(s));
}

export async function storeToken(env, { user, name, kind = 'pat', raw, license, days = DEFAULT_DAYS, scopes = ['read'] }, now = Date.now()) {
  const token = newToken();
  const id = randomId();
  const expiresAt = now + days * DAY;
  const sc = normScopes(scopes);
  await env.DB.prepare(
    `INSERT INTO mcp_tokens (id, user, hash, name, kind, scopes, wrapped, created_at, expires_at, checked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(id, user, await sha256Hex(token), name, kind, sc.join(','), await wrap(token, { k: C.b64url(raw), l: license }), now, expiresAt, now).run();
  return { id, token, name, kind, scopes: sc, createdAt: now, expiresAt };
}

// ---- Gestión desde la app (con la sesión del sync) -------------------------------------------

/** La clave tiene que abrir este sync: con otra, el agente vería un historial vacío y nadie sabría
 *  por qué. Basta con que exista la ruta del fichero de control (su id es un HMAC con la clave). */
export async function keyOpens(env, user, raw) {
  const pid = await C.pathId(await C.importKeys(raw), KEYCHECK_PATH);
  const any = await env.DB.prepare('SELECT 1 AS x FROM objects WHERE user = ? LIMIT 1').bind(user).first();
  if (!any) return true;
  return !!(await env.DB.prepare('SELECT 1 AS x FROM objects WHERE user = ? AND path = ?').bind(user, pid).first());
}

/** POST /v1/mcp-tokens { name, key, license, days, scopes }: la app crea un token para un agente. */
export async function createTokenRoute(request, env, cors, who, now = Date.now()) {
  if (who.readOnly) return json({ error: 'read_only' }, 403, cors);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad_request' }, 400, cors); }
  const name = typeof body?.name === 'string' ? body.name.trim().slice(0, NAME_MAX) : '';
  const license = typeof body?.license === 'string' ? body.license.trim() : '';
  let raw;
  try { raw = C.fromB64url(String(body?.key || '')); } catch { raw = null; }
  const days = Math.min(MAX_DAYS, Math.max(1, Math.round(Number(body?.days) || DEFAULT_DAYS)));
  if (!name || !license || !raw || raw.length !== 32) return json({ error: 'bad_request' }, 400, cors);
  if (await userIdOf(env, license) !== who.user) return json({ error: 'license_mismatch' }, 403, cors);
  if (!(await keyOpens(env, who.user, raw))) return json({ error: 'wrong_key' }, 403, cors);
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM mcp_tokens WHERE user = ? AND expires_at > ?').bind(who.user, now).first();
  if (n.n >= MAX_TOKENS) return json({ error: 'too_many' }, 409, cors);
  return json(await storeToken(env, { user: who.user, name, raw, license, days, scopes: body?.scopes }, now), 200, cors);
}

export async function listTokensRoute(env, cors, who, now = Date.now()) {
  const { results = [] } = await env.DB.prepare(
    `SELECT id, name, kind, scopes, created_at, expires_at, last_used_at FROM mcp_tokens WHERE user = ? AND expires_at > ? ORDER BY created_at DESC`,
  ).bind(who.user, now).all();
  return json({
    tokens: results.map((r) => ({
      id: r.id, name: r.name, kind: r.kind, scopes: String(r.scopes || 'read').split(','),
      createdAt: r.created_at, expiresAt: r.expires_at, lastUsedAt: r.last_used_at,
    })),
  }, 200, cors);
}

export async function revokeTokenRoute(id, env, cors, who) {
  await env.DB.prepare('DELETE FROM mcp_tokens WHERE id = ? AND user = ?').bind(id, who.user).run();
  return json({ ok: true }, 200, cors);
}

// ---- El agente ---------------------------------------------------------------------------------

/** Token → { user, raw, license, … } o un motivo para negarse. Revalida la licencia si toca. */
export async function authenticateAgent(env, token, now = Date.now(), fetchImpl = fetch) {
  if (!token.startsWith(MCP_TOKEN_PREFIX)) return { error: 'unauthorized' };
  const row = await env.DB.prepare('SELECT id, user, name, scopes, wrapped, expires_at, last_used_at, checked_at FROM mcp_tokens WHERE hash = ?')
    .bind(await sha256Hex(token)).first();
  if (!row || row.expires_at <= now) return { error: 'unauthorized' };
  let props;
  try { props = await unwrap(token, row.wrapped); } catch { return { error: 'unauthorized' }; }

  if (now - row.checked_at > LICENSE_RECHECK_MS) {
    let verdict = null;
    try { verdict = await checkLicense(env, props.l, fetchImpl); } catch { /* Polar caído: se sigue con lo que había */ }
    if (verdict === 'granted') {
      await env.DB.prepare('UPDATE users SET lapsed_at = NULL WHERE id = ?').bind(row.user).run();
    } else if (verdict) {
      await env.DB.prepare('UPDATE users SET lapsed_at = COALESCE(lapsed_at, ?) WHERE id = ?').bind(now, row.user).run();
    }
    if (verdict) await env.DB.prepare('UPDATE mcp_tokens SET checked_at = ? WHERE id = ?').bind(now, row.id).run();
  }
  const u = await env.DB.prepare('SELECT lapsed_at FROM users WHERE id = ?').bind(row.user).first();
  if (!u || (u.lapsed_at && now - u.lapsed_at >= config(env).graceDays * DAY)) return { error: 'lapsed' };

  if (!row.last_used_at || now - row.last_used_at > LAST_USED_EVERY_MS) {
    await env.DB.prepare('UPDATE mcp_tokens SET last_used_at = ? WHERE id = ?').bind(now, row.id).run();
  }
  return {
    tokenId: row.id, user: row.user, raw: C.fromB64url(props.k), license: props.l, name: row.name,
    scopes: new Set(String(row.scopes || 'read').split(',')),
    readOnly: !!u.lapsed_at,
  };
}

class ToolError extends Error {}

/** Lee y descifra la db del atleta: { db, row, k, pid } (db null si aún no hay nada). */
async function readDb(env, user, keys) {
  const pid = await C.pathId(keys, DB_PATH);
  const row = await env.DB.prepare('SELECT key, etag, name FROM objects WHERE user = ? AND path = ?').bind(user, pid).first();
  if (!row) return { db: null, row: null, pid };
  if (!(await spend(env, 'b'))) {
    await refused(env);
    throw Object.assign(new Error('capacity'), { capacity: true });
  }
  const obj = await env.SYNC.get(row.key);
  if (!obj) return { db: null, row: null, pid };
  const bytes = new Uint8Array(await new Response(obj.body).arrayBuffer());
  const wrapper = JSON.parse(await C.decryptText(keys, pid, bytes));
  return { db: dbOf(wrapper), row, pid };
}


// ---- Prompts: el método para planificar (docs/PLAN-AGENTE-ENTRENADOR.md) -----------------------
// Las reglas son las del SOUL de Quirón: si un cliente las sigue, propone lo mismo que propondría
// el coach de la app.

const REGLAS = [
  'Reglas que no se negocian:',
  '- No sobrerreacciones: una semana floja no cambia el plan; dos seguidas, sí se mira.',
  '- Ninguna salida más de un 10 % por encima de la carrera más larga de los últimos 30 días (Frandsen 2025). El ratio agudo:crónico no predice lesiones: no lo uses para decidir.',
  '- Lo no hecho no se recupera: no metas las sesiones perdidas en la semana siguiente.',
  '- La descarga la deciden la recuperación y los atascos (get_adjustment_signals), no el calendario ni el ratio de carga.',
  '- Pierna pesada y series o tirada larga, nunca el mismo día con menos de 3 h entre medias (evidencia); en días seguidos es criterio de coach, avísalo como tal.',
  '- Solo ejercicios que devuelva find_exercises, con su nombre exacto.',
  '- Cada propuesta lleva su porqué con el dato que la justifica y su fuente (evidencia, coach o estimacion).',
].join('\n');

export const PROMPTS = [
  {
    name: 'crear_plan_hibrido',
    description: 'Diseña un plan completo de fuerza y carrera hacia una meta y lo deja como propuesta en Areté.',
    arguments: [
      { name: 'meta', description: 'La meta, p. ej. "media maratón el 7 de marzo en 1:45 sin perder fuerza"', required: false },
      { name: 'dias', description: 'Días disponibles y restricciones, p. ej. "5 días, nunca el miércoles"', required: false },
    ],
    text: (a) => [
      `Diseña un plan híbrido de fuerza y carrera para el atleta de Areté.${a.meta ? ` Meta: ${a.meta}.` : ''}${a.dias ? ` Disponibilidad: ${a.dias}.` : ''}`,
      '',
      'Método:',
      '1. Lee get_snapshot (nivel, dominio más bajo, marcas), get_goals, get_load y get_plan_detail (lo que hace ahora). Si falta la meta o los días, pregunta antes de diseñar.',
      '2. Estructura hacia atrás desde la fecha de la meta: taper de 1–3 semanas, bloque específico de 6–12 y base con lo que quede. La fuerza va en fases de 4–6 semanas con descarga detrás; en el específico, fuerza de mantenimiento (menos series, misma intensidad).',
      '3. Semana tipo: lo intenso al principio de la semana y el volumen suave al final; pierna pesada lejos de series y tirada larga.',
      '4. Arranca desde lo que el atleta ya hace (get_load): el volumen de carrera de la primera semana parecido a su media de 4 semanas.',
      '5. Resuelve cada ejercicio con find_exercises. Si el dominio más bajo es uno que la meta no trabaja, dale una sesión.',
      '6. Llama a propose_hybrid_plan con los dos programas, los días y la meta. Si devuelve un error, corrígelo y vuelve a proponer.',
      '7. Cuéntale al atleta en pocas líneas la estructura y por qué, y que lo tiene para revisar en la app.',
      '',
      REGLAS,
    ].join('\n'),
  },
  {
    name: 'revision_semanal',
    description: 'Revisa la semana pasada contra el plan y, si hace falta, propone ajustes pequeños.',
    arguments: [],
    text: () => [
      'Haz la revisión semanal del plan del atleta de Areté.',
      '',
      'Método:',
      '1. Lee get_proposals: no repitas una pendiente ni insistas en una rechazada (lee su respuesta).',
      '2. Lee get_week_review (2 semanas), get_load, get_adjustment_signals, get_goals y get_plan_detail.',
      '3. Decide si hace falta tocar algo. Motivos válidos: sesiones parciales o sin hacer dos semanas seguidas, una señal de get_adjustment_signals, una tirada que se pasaría del 10 %, la fase de la meta (base, específico, taper) que pide otro trabajo, o un choque de interferencia que se repite.',
      '4. Si no hace falta, no propongas nada: dile al atleta qué tal fue la semana en tres líneas.',
      '5. Si hace falta, como mucho tres cambios en una sola propose_plan_edit, cada uno pequeño, con el dato que lo justifica en reason.',
      '6. Resume al atleta qué propones y por qué; lo acepta o lo rechaza en la app.',
      '',
      REGLAS,
    ].join('\n'),
  },
];

const text = (t, isError = false) => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError: true } : {}) });
const NO_DATA = 'Aún no hay datos de Areté en la nube: el atleta tiene que abrir la app con el sync de Raiatech activado para que se suban.';

async function callTool(env, who, keys, name, args) {
  if (isWrite(name)) {
    if (!who.scopes.has('write') || who.readOnly) {
      return text(who.readOnly ? 'La suscripción de Areté Plus ha caducado: el historial se puede leer, no apuntar.' : 'Este token es de solo lectura: el atleta no le dio permiso para apuntar.', true);
    }
    if (env.WRITES) {
      const { success } = await env.WRITES.limit({ key: who.user });
      if (!success) return text('Demasiadas escrituras seguidas: espera un minuto y repite.', true);
    }
    // Como un dispositivo más: leer con su etag, cambiar, cifrar y guardar solo si nadie escribió
    // entre medias (CAS en D1). Si alguien lo hizo, se relee y se vuelve a aplicar.
    for (let attempt = 0; attempt <= WRITE_RETRIES; attempt++) {
      const { db, row, pid } = await readDb(env, who.user, keys);
      if (!db || !row) return text(NO_DATA, true);
      const r = await applyWrite(db, name, args, who.name);
      if (r.error) return text(r.error, true);
      if (r.unchanged) return text(r.text);   // nada nuevo: ni cifrar ni guardar otra versión
      const body = await C.encrypt(keys, pid, JSON.stringify(rewrap(db)));
      const w = await writeBytes(env, { user: who.user, path: pid, name: row.name, body, size: body.length, ifMatch: row.etag, keepVersions: true });
      if (!w.error) return text(r.text);
      if (w.error === 'quota') return text('El sync de Areté está lleno: no cabe el cambio.', true);
      if (w.error !== 'precondition_failed') throw Object.assign(new Error('capacity'), { capacity: true });
    }
    return text('Otro dispositivo está guardando ahora mismo: repite en unos segundos.', true);
  }
  const { db } = await readDb(env, who.user, keys);
  if (!db) return text(NO_DATA, true);
  const out = await runRead(db, name, args);
  if (out == null) return text(`Tool desconocida: ${name}`, true);
  if (typeof out === 'object') return { ...text(out.text), structuredContent: out.structured };
  return text(out);
}

function rpcError(id, code, message) {
  return { jsonrpc: '2.0', id: id ?? null, error: { code, message } };
}

async function handleMessage(msg, ctx) {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return rpcError(msg?.id, -32600, 'Invalid Request');
  if (msg.id === undefined || msg.id === null) return null;   // notificaciones: nada que responder
  const p = msg.params || {};
  switch (msg.method) {
    case 'initialize':
      return {
        jsonrpc: '2.0', id: msg.id,
        result: {
          protocolVersion: PROTOCOLS.includes(p.protocolVersion) ? p.protocolVersion : PROTOCOLS[0],
          capabilities: { tools: { listChanged: false }, prompts: { listChanged: false } },
          serverInfo: SERVER_INFO,
          instructions: INSTRUCTIONS,
        },
      };
    case 'ping':
      return { jsonrpc: '2.0', id: msg.id, result: {} };
    case 'tools/list':
      return { jsonrpc: '2.0', id: msg.id, result: { tools: toolsFor({ canWrite: ctx.canWrite }) } };
    case 'prompts/list':
      return { jsonrpc: '2.0', id: msg.id, result: { prompts: PROMPTS.map(({ name, description, arguments: args }) => ({ name, description, arguments: args })) } };
    case 'prompts/get': {
      const pr = PROMPTS.find((x) => x.name === p.name);
      if (!pr) return rpcError(msg.id, -32602, 'Prompt desconocido: ' + p.name);
      return { jsonrpc: '2.0', id: msg.id, result: { description: pr.description, messages: [{ role: 'user', content: { type: 'text', text: pr.text(p.arguments || {}) } }] } };
    }
    case 'tools/call': {
      if (ctx.overLimit && await ctx.overLimit()) return { jsonrpc: '2.0', id: msg.id, result: text(TOO_MANY_CALLS, true) };
      try {
        return { jsonrpc: '2.0', id: msg.id, result: await callTool(ctx.env, ctx.who, await ctx.keys(), String(p.name || ''), p.arguments || {}) };
      } catch (e) {
        if (e.capacity) throw e;
        if (e instanceof ToolError) return { jsonrpc: '2.0', id: msg.id, result: text(e.message, true) };
        console.error('mcp tool:', e?.message || e);
        return { jsonrpc: '2.0', id: msg.id, result: text('Error interno al leer los datos de Areté. Repite en un momento.', true) };
      }
    }
    default:
      return rpcError(msg.id, -32601, 'Method not found: ' + msg.method);
  }
}

/** POST /mcp. */
export async function mcpRoute(request, env, { resourceMetadata = null } = {}) {
  const origin = request.headers.get('Origin');
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim());
  // Protección contra DNS rebinding (la pide la especificación): un navegador en otra web no.
  if (origin && !allowed.includes(origin)) return json({ error: 'origin' }, 403);
  if (request.method === 'GET' || request.method === 'DELETE') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
  if (request.method !== 'POST') return json({ error: 'not_found' }, 404);

  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const who = token ? await authenticateAgent(env, token) : { error: 'unauthorized' };
  if (who.error) {
    const h = who.error === 'unauthorized'
      ? { 'WWW-Authenticate': 'Bearer' + (resourceMetadata ? ` resource_metadata="${resourceMetadata}"` : '') }
      : {};
    return json({ error: who.error }, who.error === 'unauthorized' ? 401 : 403, h);
  }

  let body;
  try { body = await request.json(); } catch { return json(rpcError(null, -32700, 'Parse error'), 400); }
  let keysP = null;
  const ctx = {
    env, who,
    canWrite: who.scopes.has('write') && !who.readOnly,
    keys: () => (keysP ||= C.importKeys(who.raw)),
  };
  let limited = 0;
  if (env.MCP_CALLS) {
    ctx.overLimit = async () => {
      const { success } = await env.MCP_CALLS.limit({ key: who.tokenId });
      if (!success) limited++;
      return !success;
    };
  }
  const batch = Array.isArray(body);
  // Para Workers Logs, que pone al lado la CPU de la petición: solo nombres de tools, nunca
  // argumentos ni contenido (son datos de salud).
  const tools = (batch ? body : [body]).filter((m) => m?.method === 'tools/call').map((m) => String(m.params?.name || '?'));
  if (tools.length) console.log(JSON.stringify({ mcp: 'call', token: who.tokenId, tools }));
  try {
    // En serie: las tools comparten estado de módulo (ver `exclusive` en tools.js).
    const out = [];
    for (const m of batch ? body : [body]) {
      const r = await handleMessage(m, ctx);
      if (r) out.push(r);
    }
    if (!out.length) return new Response(null, { status: 202 });
    return json(batch ? out : out[0], 200);
  } catch (e) {
    if (e.capacity) return json({ error: 'capacity' }, 503);
    throw e;
  } finally {
    if (tools.length) console.log(JSON.stringify({ mcp: 'done', token: who.tokenId, tools, limited }));
  }
}

