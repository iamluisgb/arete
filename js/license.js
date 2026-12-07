// license.js — la licencia de Areté Plus, por Polar (docs/PLAN-PLUS.md · F1). Port de la de
// BookReader. Plus abre lo que cuesta mantener: el sync de Raiatech, el MCP remoto y la IA
// incluida. Todo lo demás (la app entera, local y con Drive) sigue siendo gratis.
//
// Sin backend: los endpoints de license keys del customer portal de Polar son públicos y con CORS
// abierto, y se llaman desde el navegador. Aquí no hay DOM: la UI está en js/ui/plus-ui.js.
//
// Estado en localStorage (`areteLicense`): { key, activationId, validatedAt, revoked }. NO viaja
// en la db (ni en Drive ni en el sync): es de este navegador. Otro dispositivo la activa con la
// misma key o la recibe al emparejarse.
//
// Reglas:
//   - validar en segundo plano al arrancar; nunca bloquea la app.
//   - sin red, la última validación buena vale 30 días (OFFLINE_WINDOW_MS).
//   - key inválida o revocada → se vuelve a gratis con aviso; jamás se borran datos.
//
// MODO SIMULADO: mientras `CONFIG.organizationId` esté vacío no se llama a Polar: las keys ARTE-…
// se aceptan en local con el mismo contrato. ARTE-…-REVOKED se comporta como revocada y
// ARTE-…-LIMIT como límite de activaciones. El Worker solo las acepta si son de TEST_LICENSES.

export const CONFIG = {
  organizationId: '',      // org de Polar (público). Vacío = modo simulado.
  // El benefit de Areté Plus. Cada app de Raiatech tiene su licencia y comparten organización:
  // sin esta comprobación, una key de BookReader activaría Plus aquí (y el Worker la rechazaría).
  benefitId: '',
  sandbox: false,
  checkoutUrl: '',
  portalUrl: 'https://polar.sh',
  price: '',
};

export const OFFLINE_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
export const STORE_KEY = 'areteLicense';
const MOCK_RE = /^ARTE-[A-Z0-9-]{4,}$/i;

export const isMock = () => !CONFIG.organizationId;

export function apiBase() {
  return CONFIG.sandbox
    ? 'https://sandbox-api.polar.sh/v1/customer-portal/license-keys'
    : 'https://api.polar.sh/v1/customer-portal/license-keys';
}

// ---- Estado -----------------------------------------------------------------------------------

export function getState() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch { return null; }
}

function setState(state) {
  try {
    if (state) localStorage.setItem(STORE_KEY, JSON.stringify(state));
    else localStorage.removeItem(STORE_KEY);
  } catch { /* almacenamiento bloqueado: la licencia vive lo que dure la pestaña */ }
  window.dispatchEvent(new CustomEvent('license:changed', { detail: { plus: isPlus() } }));
}

/** Hay key no revocada con una validación buena dentro de la ventana sin red. */
export function isPlus(now = Date.now()) {
  const s = getState();
  if (!s || !s.key || s.revoked) return false;
  return typeof s.validatedAt === 'number' && now - s.validatedAt < OFFLINE_WINDOW_MS;
}

/** La key, si hay una en vigor (la pide el sync para su token). */
export const licenseKey = () => (isPlus() ? getState().key : null);

/** "Chrome · Android": lo que el atleta ve en el portal de Polar al liberar dispositivos. */
export function deviceLabel(ua = navigator.userAgent, platform = navigator.platform || '') {
  const browser =
    /edg\//i.test(ua) ? 'Edge' :
    /firefox\//i.test(ua) ? 'Firefox' :
    /chrome\//i.test(ua) ? 'Chrome' :
    /safari\//i.test(ua) ? 'Safari' : 'Navegador';
  const os =
    /iphone/i.test(ua) ? 'iPhone' :
    /ipad/i.test(ua) ? 'iPad' :
    /android/i.test(ua) ? 'Android' :
    /mac/i.test(ua + platform) ? 'Mac' :
    /win/i.test(ua + platform) ? 'Windows' :
    /linux/i.test(ua + platform) ? 'Linux' : 'dispositivo';
  return `${browser} · ${os}`;
}

// ---- Errores: code 'invalid' | 'limit' | 'network' --------------------------------------------

const MSG = {
  empty: 'Escribe tu clave de licencia.',
  invalid: 'La licencia no es válida o fue revocada.',
  limit: 'Esta licencia ya está activa en el máximo de dispositivos.',
  otherApp: 'Esta licencia es de otra app de Raiatech, no de Areté Plus.',
  offline: 'Sin conexión. Inténtalo cuando tengas red.',
  down: 'El servidor de licencias no responde. Inténtalo en un rato.',
};

function licError(code, message) {
  const e = new Error(message);
  e.code = code;
  return e;
}

async function classify4xx(res) {
  let detail = '';
  try { detail = JSON.stringify(await res.json()); } catch { /* sin cuerpo */ }
  if (/activation/i.test(detail) && /limit|maximum|exceed/i.test(detail)) return licError('limit', MSG.limit);
  return licError('invalid', MSG.invalid);
}

/** ¿La key es de Areté Plus? Sin benefitId configurado no se puede saber: no. */
const isOwnBenefit = (id) => !!CONFIG.benefitId && id === CONFIG.benefitId;

// ---- Activar y validar ------------------------------------------------------------------------

export async function activate(rawKey, fetchImpl = globalThis.fetch) {
  const key = String(rawKey || '').trim();
  if (!key) throw licError('invalid', MSG.empty);
  if (isMock()) {
    const r = await mockCall('activate', key);
    setState({ key, activationId: r.activationId, validatedAt: Date.now(), revoked: false });
    return;
  }
  let res;
  try {
    res = await fetchImpl(`${apiBase()}/activate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, organization_id: CONFIG.organizationId, label: deviceLabel() }),
    });
  } catch {
    throw licError('network', MSG.offline);
  }
  if (res.ok) {
    const data = await res.json();
    if (!isOwnBenefit(data.license_key?.benefit_id)) throw licError('invalid', MSG.otherApp);
    setState({ key, activationId: data.id, validatedAt: Date.now(), revoked: false });
    return;
  }
  if (res.status >= 400 && res.status < 500) throw await classify4xx(res);
  throw licError('network', MSG.down);
}

/** Al arrancar, en segundo plano: nunca lanza. Solo degrada si el servidor dice que ya no vale. */
export async function validateOnStartup(fetchImpl = globalThis.fetch) {
  const s = getState();
  if (!s || !s.key || s.revoked) return;
  if (isMock()) {
    try {
      await mockCall('validate', s.key);
      setState({ ...s, validatedAt: Date.now() });
    } catch (e) {
      if (e.code === 'invalid') setState({ ...s, revoked: true });
    }
    return;
  }
  let res;
  try {
    res = await fetchImpl(`${apiBase()}/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: s.key, organization_id: CONFIG.organizationId, activation_id: s.activationId }),
    });
  } catch {
    return;
  }
  if (res.ok) {
    const data = await res.json().catch(() => ({}));
    setState(isOwnBenefit(data.benefit_id) ? { ...s, validatedAt: Date.now() } : { ...s, revoked: true });
  } else if (res.status >= 400 && res.status < 500) setState({ ...s, revoked: true });
}

/** Quita la licencia de ESTE navegador (la activación en Polar se libera desde su portal). */
export function removeLocal() {
  setState(null);
}

function mockCall(op, key) {
  return new Promise((resolve, reject) => {
    setTimeout(() => {
      if (!MOCK_RE.test(key) || /-REVOKED$/i.test(key)) return reject(licError('invalid', MSG.invalid));
      if (op === 'activate' && /-LIMIT$/i.test(key)) return reject(licError('limit', MSG.limit));
      resolve({ activationId: 'mock-' + Math.random().toString(36).slice(2, 10) });
    }, 50);
  });
}
