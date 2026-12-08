// Sync de Raiatech (Areté Plus · docs/PLAN-PLUS.md F2). Port de bookreader-auth.js de BookReader.
//
// Dos cosas separadas a propósito:
//   - QUIÉN eres: tu licencia. El Worker (workers/sync) la valida contra Polar y da un token
//     `ar-sync-…` de 24 h. El token se guarda aquí y se renueva solo.
//   - QUÉ se puede leer: la clave del sync (32 bytes aleatorios), que el servidor no ve nunca.
//     Nace en el primer dispositivo; los demás la reciben con «Añadir un dispositivo» (enlace
//     `#pair2=…`, de un solo uso y 10 minutos) o con la clave de recuperación.
//
// El primer dispositivo deja un fichero de control (`keycheck`) cifrado con la clave: un
// dispositivo que se empareja lo descifra antes de guardarla, y con una clave equivocada no
// llega a escribir nada.
//
// La clave y el token viven en localStorage y NO entran en la db: ni en el export, ni en Drive,
// ni en el propio sync.
//
// Los transportes (createDbTransport, createQuironTransport) son los del motor de js/sync/engine.js,
// como los de Drive, pero con If-Match real: el servidor solo acepta la escritura si nadie escribió
// desde la última lectura. El 412 emulado del motor sigue ahí y cubre casi todo; esto cierra la
// ventana que deja entre leer el meta y subir.

import * as C from './crypto.js';
import * as License from '../license.js';
import { DB_PATH, QUIRON_PATH, KEYCHECK_PATH, KEYCHECK_TEXT } from './layout.js';

export const WORKER_URL = 'https://arete-sync.luisgonzalezb93.workers.dev';
export const MCP_URL = WORKER_URL + '/mcp';

// El Worker está EN PRUEBA: sin Polar solo entran las keys de su secret TEST_LICENSES. Hasta el
// lanzamiento la opción no se enseña en Ajustes salvo con `?sync-preview=1` (`=0` la quita) o con
// una licencia activa.
const LAUNCHED = false;
const PREVIEW_KEY = 'areteSyncPreview';
const KEY_KEY = 'areteSyncKey';
const TOKEN_KEY = 'areteSyncToken';

const store = {
  get(k, def = null) { try { const v = localStorage.getItem(k); return v == null ? def : JSON.parse(v); } catch { return def; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* almacenamiento bloqueado */ } },
  remove(k) { try { localStorage.removeItem(k); } catch { /* ídem */ } },
};

try {
  const q = new URLSearchParams(location.search).get('sync-preview');
  if (q === '1') store.set(PREVIEW_KEY, true);
  if (q === '0') store.remove(PREVIEW_KEY);
} catch { /* sin localStorage: sin vista previa */ }

export function available() {
  return LAUNCHED || store.get(PREVIEW_KEY, false) === true || License.isPlus();
}

let keysCache = null;   // { raw: string, keys }

// ---- Estado ------------------------------------------------------------------------------------

export function licenseKey() {
  const s = License.getState();
  return s && s.key && !s.revoked ? s.key : '';
}

export const hasKey = () => !!store.get(KEY_KEY);

/** Conectado = licencia y clave en este dispositivo. Si la suscripción sigue, lo dice el token. */
export const isConnected = () => hasKey() && !!licenseKey();

const tokenInfo = () => store.get(TOKEN_KEY, null);

export function readOnlyInfo() {
  const s = tokenInfo();
  return s && s.readOnly ? { purgeAt: s.purgeAt || null } : null;
}

export async function keys() {
  const raw = store.get(KEY_KEY);
  if (!raw) throw authError('no_key');
  if (keysCache && keysCache.raw === raw) return keysCache.keys;
  const k = await C.importKeys(C.fromB64url(raw));
  keysCache = { raw, keys: k };
  return k;
}

function setKey(raw) {
  store.set(KEY_KEY, C.b64url(raw));
  keysCache = null;
}

/** Olvida clave y token en ESTE dispositivo. Lo sincronizado sigue en el servidor. */
export function disconnect() {
  store.remove(KEY_KEY);
  store.remove(TOKEN_KEY);
  keysCache = null;
}

// ---- Red ----------------------------------------------------------------------------------------

const TIMEOUT_MS = 20000;

async function fetchT(url, options = {}, timeoutMs = TIMEOUT_MS) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: ctl.signal });
  } finally {
    clearTimeout(timer);
  }
}

function authError(code) {
  const e = new Error(MESSAGES[code] || 'El sync necesita que vuelvas a conectarlo.');
  e.code = code;
  e.reconnect = true;
  return e;
}

const MESSAGES = {
  no_license: 'El sync de Raiatech necesita una licencia de Areté Plus.',
  no_key: 'Este dispositivo no tiene la clave del sync.',
  lapsed: 'Tu suscripción a Areté Plus ha caducado.',
  not_subscribed: 'Esta licencia no incluye Areté Plus.',
  invalid: 'La licencia no es válida.',
  read_only: 'Tu suscripción ha caducado: el sync solo lee hasta que la renueves.',
  origin: 'Este sitio no puede usar el sync.',
};

const READ_ONLY_RECHECK_MS = 15 * 60 * 1000;

export async function getToken(force = false) {
  const s = tokenInfo();
  const stale = s && s.readOnly && Date.now() - (s.checkedAt || 0) > READ_ONLY_RECHECK_MS;
  if (!force && !stale && s && s.token && s.expiresAt - 60000 > Date.now()) return s.token;
  const license = licenseKey();
  if (!license) throw authError('no_license');
  const res = await fetchT(WORKER_URL + '/v1/sync-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ license }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 403) {
    store.remove(TOKEN_KEY);
    throw authError(data.error || 'forbidden');
  }
  if (!res.ok) {
    const e = new Error(data.error === 'not_configured'
      ? 'El sync de Raiatech aún no está disponible para esta licencia.'
      : `El servidor del sync no responde (${res.status}).`);
    e.code = res.status;
    throw e;
  }
  store.set(TOKEN_KEY, { token: data.token, expiresAt: data.expiresAt, readOnly: !!data.readOnly, purgeAt: data.purgeAt || null, checkedAt: Date.now() });
  return data.token;
}

const RATE_WAITS_MS = [1000, 3000, 8000, 15000];

/** Petición con token: un 401 lo renueva una vez y un 429 espera y reintenta. */
export async function api(path, options = {}, { retry = true } = {}) {
  for (let attempt = 0; ; attempt++) {
    const token = await getToken();
    const res = await fetchT(WORKER_URL + path, { ...options, headers: { ...(options.headers || {}), Authorization: 'Bearer ' + token } });
    if (res.status === 401 && retry) {
      await getToken(true);
      return api(path, options, { retry: false });
    }
    if (res.status === 429 && attempt < RATE_WAITS_MS.length) {
      await new Promise((r) => setTimeout(r, RATE_WAITS_MS[attempt] * (0.75 + Math.random() * 0.5)));
      continue;
    }
    return res;
  }
}

export async function apiError(res) {
  let body = {};
  try { body = await res.json(); } catch { /* sin cuerpo */ }
  if (res.status === 403 && body.error === 'read_only') {
    const s = tokenInfo();
    if (s) store.set(TOKEN_KEY, { ...s, readOnly: true });
    return authError('read_only');
  }
  const e = new Error(body.error === 'quota'
    ? 'Has llegado al tope de espacio del sync de Raiatech.'
    : body.error === 'capacity'
      ? 'El sync de Raiatech está al límite ahora mismo. Se reintentará más tarde.'
      : `Sync de Raiatech: error ${res.status}.`);
  e.code = res.status;
  e.reason = body.error || '';
  return e;
}

export async function status() {
  const res = await api('/v1/status');
  if (!res.ok) throw await apiError(res);
  return res.json();
}

// ---- Transportes del motor --------------------------------------------------------------------

/**
 * Un fichero cifrado como transporte del motor: pull → { rev, data }, readMeta → { rev },
 * push(wrapper) → { rev }. `rev` es el etag del servidor. push escribe con If-Match sobre el
 * último etag visto (o If-None-Match: * si no había nada): si otro dispositivo escribió en medio,
 * 412 y el ciclo siguiente vuelve a fusionar.
 */
export function createFileTransport(path, apiFn = api, keysFn = keys) {
  let seen;   // undefined = aún sin mirar; null = no existe; string = etag
  const pidOf = async () => C.pathId(await keysFn(), path);
  return {
    async pull() {
      const k = await keysFn();
      const pid = await C.pathId(k, path);
      const res = await apiFn('/v1/o/' + pid);
      if (res.status === 404) { seen = null; return null; }
      if (!res.ok) throw await apiError(res);
      const rev = res.headers.get('ETag');
      const bytes = new Uint8Array(await res.arrayBuffer());
      let data;
      try { data = JSON.parse(await C.decryptText(k, pid, bytes)); } catch { throw new Error('El fichero del sync no se puede abrir con esta clave.'); }
      seen = rev;
      return { rev, data };
    },
    async readMeta() {
      const res = await apiFn('/v1/meta/' + await pidOf());
      if (res.status === 404) { seen = null; return null; }
      if (!res.ok) throw await apiError(res);
      const { etag } = await res.json();
      seen = etag;
      return { rev: etag };
    },
    async push(wrapper) {
      const k = await keysFn();
      const pid = await C.pathId(k, path);
      const body = await C.encrypt(k, pid, JSON.stringify(wrapper));
      const cond = seen ? { 'If-Match': seen } : seen === null ? { 'If-None-Match': '*' } : {};
      const res = await apiFn('/v1/o/' + pid, {
        method: 'PUT',
        headers: { ...cond, 'X-Name': await C.encryptName(k, path), 'X-Keep-Versions': '1' },
        body,
      });
      if (res.status === 412) {
        seen = undefined;
        const e = new Error('Otro dispositivo guardó a la vez: se fusiona en el siguiente ciclo.');
        e.code = 412;
        throw e;
      }
      if (!res.ok) throw await apiError(res);
      const { etag } = await res.json();
      seen = etag;
      return { rev: etag };
    },
  };
}

export const createDbTransport = () => createFileTransport(DB_PATH);
export const createQuironTransport = () => createFileTransport(QUIRON_PATH);

// ---- Fichero de control de la clave -----------------------------------------------------------

async function writeKeycheck(k) {
  const pid = await C.pathId(k, KEYCHECK_PATH);
  const body = await C.encrypt(k, pid, KEYCHECK_TEXT);
  const res = await api('/v1/o/' + pid, { method: 'PUT', headers: { 'X-Name': await C.encryptName(k, KEYCHECK_PATH) }, body });
  if (!res.ok) throw await apiError(res);
}

const keyProof = (k) => C.pathId(k, KEYCHECK_PATH);

/** ¿Esta clave abre lo que hay? null si el servidor está vacío. */
async function keyOpens(k) {
  const pid = await C.pathId(k, KEYCHECK_PATH);
  const res = await api('/v1/o/' + pid);
  if (res.status === 404) return (await status()).objects > 0 ? false : null;
  if (!res.ok) throw await apiError(res);
  try {
    return (await C.decryptText(k, pid, new Uint8Array(await res.arrayBuffer()))) === KEYCHECK_TEXT;
  } catch {
    return false;
  }
}

// ---- Activar, emparejar, recuperar ------------------------------------------------------------

/**
 * Primer paso al elegir el sync de Raiatech:
 *   { state: 'ready' }          — la clave de aquí abre lo que hay, o (firstDevice) se creó un sync;
 *   { state: 'needs-key' }      — el servidor ya tiene datos: hay que emparejar o recuperar;
 *   { state: 'first-device?' }  — con esta licencia no hay nada. Nunca se crea un sync vacío en
 *                                 silencio: la UI pregunta si es el primer dispositivo.
 */
export async function enable({ firstDevice = false } = {}) {
  if (!licenseKey()) throw authError('no_license');
  await getToken(true);
  if (hasKey()) {
    const ok = await keyOpens(await keys());
    if (ok === false) return { state: 'needs-key' };
    if (ok === null) {
      if (!firstDevice) return { state: 'first-device?' };
      await writeKeycheck(await keys());
    }
    return { state: 'ready' };
  }
  const st = await status();
  if (st.objects > 0) return { state: 'needs-key' };
  if (!firstDevice) return { state: 'first-device?' };
  const raw = C.generateKey();
  await writeKeycheck(await C.importKeys(raw));
  setKey(raw);
  return { state: 'ready', created: true };
}

/** Usa una clave de fuera; comprueba que abre lo que hay ANTES de guardarla. */
export async function useKey(raw) {
  const k = await C.importKeys(raw);
  const ok = await keyOpens(k);
  if (ok === false) throw Object.assign(new Error('Esa clave no es la de tu sync. Compruébala o usa el enlace de otro dispositivo.'), { code: 'wrong_key' });
  if (ok === null) {
    if (await keyIsElsewhere(k)) {
      throw Object.assign(new Error('Esta clave es de un sync abierto con otra licencia. Pon aquí la misma licencia que en tus otros dispositivos y vuelve a probar.'), { code: 'other_license' });
    }
    throw Object.assign(new Error('Esa clave no abre ningún sync. Revisa que esté entera.'), { code: 'empty' });
  }
  setKey(raw);
}

async function keyIsElsewhere(k) {
  try {
    const res = await api('/v1/key-owner', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pid: await keyProof(k) }) });
    return res.ok && (await res.json()).elsewhere === true;
  } catch {
    return false;
  }
}

export async function useRecoveryCode(code) {
  let raw;
  try { raw = await C.parseRecoveryCode(code); } catch {
    throw Object.assign(new Error('La clave de recuperación no está completa o tiene un error.'), { code: 'typo' });
  }
  await useKey(raw);
}

/**
 * Empezar de cero: borra todo lo del servidor y crea una clave nueva. Sin la clave (perdida en
 * todos los dispositivos) el borrado se apunta 7 días y otro dispositivo que la tenga lo cancela.
 */
export async function startOver() {
  const body = hasKey() ? { pid: await keyProof(await keys()) } : { schedule: true };
  const res = await api('/v1/all', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw await apiError(res);
  const r = await res.json().catch(() => ({ wiped: true }));
  if (r.wiped === false) return { state: 'scheduled', wipeAt: r.wipeAt };
  store.remove(KEY_KEY);
  keysCache = null;
  return enable({ firstDevice: true });
}

export async function cancelWipe() {
  const res = await api('/v1/all/cancel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pid: await keyProof(await keys()) }) });
  if (!res.ok) throw await apiError(res);
}

export async function recoveryCode() {
  const raw = store.get(KEY_KEY);
  return raw ? C.recoveryCode(C.fromB64url(raw)) : '';
}

// ---- Añadir un dispositivo (`#pair2=<id>.<s>`, relevo de un solo uso) -------------------------
// El origen cifra {clave, licencia} con un secreto `s` que solo va en el fragmento de la URL
// (no viaja a ningún servidor); el Worker guarda 10 minutos bytes que no puede abrir.

const PAIR_INFO = 'arete-pair/v2';

async function pairCipherKey(s) {
  const base = await crypto.subtle.importKey('raw', s, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: new TextEncoder().encode(PAIR_INFO) },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

export async function createPairCode(base = location.origin + location.pathname) {
  const raw = store.get(KEY_KEY);
  if (!raw || !licenseKey()) throw authError('no_license');
  const s = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify({ v: 2, key: raw, license: licenseKey() }));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(PAIR_INFO) }, await pairCipherKey(s), plain));
  const sealed = new Uint8Array(12 + ct.length);
  sealed.set(iv);
  sealed.set(ct, 12);
  const res = await api('/v1/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ blob: C.b64url(sealed) }) });
  if (!res.ok) throw await apiError(res);
  const { id, expiresAt } = await res.json();
  return { id, expiresAt, link: `${base}#pair2=${id}.${C.b64url(s)}` };
}

/** { state: 'pending' | 'claimed' | 'expired', device, expiresAt } */
export async function pairStatus(id) {
  const res = await api('/v1/pair/' + encodeURIComponent(id));
  if (res.status === 404) return { state: 'expired' };
  if (!res.ok) throw await apiError(res);
  return res.json();
}

/** En el dispositivo nuevo: reclama el relevo (sin token) y lo abre → { raw, license }. */
export async function claimPairCode(id, s) {
  const res = await fetchT(WORKER_URL + '/v1/pair/' + encodeURIComponent(id) + '/claim', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ device: License.deviceLabel() }),
  });
  if (res.status === 410) throw Object.assign(new Error('Este enlace ya se usó o ha caducado. En tu otro dispositivo, crea uno nuevo en Ajustes → Copia y sincronización.'), { code: 'gone' });
  if (!res.ok) throw Object.assign(new Error(`El servidor del sync no responde (${res.status}).`), { code: res.status });
  const { blob } = await res.json();
  try {
    const b = C.fromB64url(blob);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12), additionalData: new TextEncoder().encode(PAIR_INFO) }, await pairCipherKey(s), b.subarray(12));
    const p = JSON.parse(new TextDecoder().decode(pt));
    const raw = C.fromB64url(p.key);
    if (p.v !== 2 || raw.length !== 32) throw new Error('formato');
    return { raw, license: typeof p.license === 'string' ? p.license : '' };
  } catch {
    throw Object.assign(new Error('El enlace está incompleto: puede que se cortara al copiarlo.'), { code: 'broken' });
  }
}

/** Saca `#pair2=<id>.<s>` del hash y lo BORRA de la URL antes de usarlo. */
export function consumePairLink() {
  const p = new URLSearchParams(location.hash.replace(/^#/, ''));
  const v = (p.get('pair2') || '').trim();
  if (!v) return null;
  p.delete('pair2');
  const rest = p.toString();
  history.replaceState({}, '', location.pathname + location.search + (rest ? '#' + rest : ''));
  const [id, sB64] = v.split('.');
  try {
    const s = C.fromB64url(sB64 || '');
    if (!/^[A-Za-z0-9_-]{22}$/.test(id || '') || s.length !== 16) return { broken: true };
    return { relay: { id, s } };
  } catch {
    return { broken: true };
  }
}

/** Activa la licencia recibida (si hace falta) y guarda la clave tras comprobarla. */
export async function adoptPair({ raw, license }) {
  if (license && license !== licenseKey()) await License.activate(license);
  await getToken(true);
  await useKey(raw);
}

// ---- Agentes (MCP remoto) ---------------------------------------------------------------------
// El servidor necesita la clave para contestar a un agente: se le manda AQUÍ, una vez, y la
// guarda cifrada con el propio token (workers/sync/src/mcp.js). El token se enseña una sola vez.

export async function mcpTokens() {
  const res = await api('/v1/mcp-tokens');
  if (!res.ok) throw await apiError(res);
  return (await res.json()).tokens;
}

export async function createMcpToken(name, { days = 90, write = false } = {}) {
  const res = await api('/v1/mcp-tokens', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, days, scopes: write ? ['read', 'write'] : ['read'], key: store.get(KEY_KEY), license: licenseKey() }),
  });
  if (!res.ok) {
    const e = await apiError(res);
    if (e.reason === 'too_many') e.message = 'Ya tienes 20 agentes conectados. Revoca alguno para crear otro.';
    throw e;
  }
  return res.json();
}

export async function revokeMcpToken(id) {
  const res = await api('/v1/mcp-tokens/' + encodeURIComponent(id), { method: 'DELETE' });
  if (!res.ok) throw await apiError(res);
}

/** Cómo conectar cada agente: el texto que se copia. */
export function agentSnippets(token) {
  return {
    'Claude Code': `claude mcp add --transport http arete ${MCP_URL} --header "Authorization: Bearer ${token}"`,
    'Cursor y otros clientes (.mcp.json)': JSON.stringify({ mcpServers: { arete: { type: 'http', url: MCP_URL, headers: { Authorization: `Bearer ${token}` } } } }, null, 2),
    'Hermes (config.yaml)': `mcp_servers:\n  arete:\n    url: ${MCP_URL}\n    headers:\n      Authorization: "Bearer ${token}"`,
    'opencode (opencode.json)': JSON.stringify({ mcp: { arete: { type: 'remote', url: MCP_URL, headers: { Authorization: `Bearer ${token}` } } } }, null, 2),
  };
}

// ---- Conectores con OAuth (claude.ai) ----------------------------------------------------------
// El Worker manda aquí al navegador con `#mcp-connect=<id>` (workers/sync/src/oauth.js): la app es
// quien tiene la clave, así que es quien enseña quién pide acceso y quien lo concede.

/** Saca `#mcp-connect=<id>` del hash y lo BORRA de la URL. */
export function consumeOauthLink() {
  const p = new URLSearchParams(location.hash.replace(/^#/, ''));
  const id = (p.get('mcp-connect') || '').trim();
  if (!id) return null;
  p.delete('mcp-connect');
  const rest = p.toString();
  history.replaceState({}, '', location.pathname + location.search + (rest ? '#' + rest : ''));
  return /^[A-Za-z0-9_-]{22}$/.test(id) ? { id } : { broken: true };
}

const OAUTH_GONE = 'Esta petición de conexión ya no vale (caduca a los 15 minutos). Vuelve a conectar desde el agente.';

/** { client, redirectHost, wantsWrite } de una petición pendiente. */
export async function oauthRequest(id) {
  const res = await api('/v1/oauth/requests/' + encodeURIComponent(id));
  if (res.status === 404) throw new Error(OAUTH_GONE);
  if (!res.ok) throw await apiError(res);
  return res.json();
}

/** Permitir o denegar. Devuelve la URL a la que volver (la del agente, con el código o el error). */
export async function answerOauth(id, { approve, write = false }) {
  const res = await api('/v1/oauth/requests/' + encodeURIComponent(id), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(approve ? { approve: true, write, key: store.get(KEY_KEY), license: licenseKey() } : { approve: false }),
  });
  if (res.status === 404) throw new Error(OAUTH_GONE);
  if (!res.ok) throw await apiError(res);
  return (await res.json()).redirect;
}
