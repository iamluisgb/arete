// Ajustes → Copia y sincronización → Areté Plus (docs/PLAN-PLUS.md F1-F4): la licencia, el sync
// de Raiatech y los agentes (MCP). Hasta el lanzamiento solo aparece con `?sync-preview=1` o con
// una licencia activa (Raiatech.available()).
//
// Todo se pinta desde el estado: licencia, clave en este dispositivo, proveedor del sync. Un solo
// `render()` y delegación de eventos sobre el panel, así que no hay botones con estado propio que
// se desincronicen.

import * as License from '../license.js';
import * as Raiatech from '../sync/raiatech.js';
import { syncProvider, setSyncProvider } from '../drive.js';
import { esc } from '../utils.js';

const AUTOSYNC_KEY = 'areteAutoSync';
const CONSENT_KEY = 'areteSyncConsent';

let ctx = { onChange: () => {}, syncNow: async () => 'off' };
let ui = { step: null, pair: null, newToken: null, recovery: '', agents: null, oauth: null, busy: false };

const $ = (id) => document.getElementById(id);

// QR del enlace de emparejamiento (qrcode-generator 1.4.4, MIT, el mismo que BookReader). Se pide
// solo al crear un enlace. Módulos negros sobre blanco SIEMPRE, también en tema oscuro, con el
// margen de 4 módulos que piden los lectores: un QR invertido o sin margen falla en muchas cámaras.
let qrLib = null;
function loadQr() {
  if (window.qrcode) return Promise.resolve(window.qrcode);
  return (qrLib ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = new URL('../vendor/qrcode-generator-1.4.4.min.js', import.meta.url).href;
    s.onload = () => resolve(window.qrcode);
    s.onerror = () => { qrLib = null; reject(new Error('qr')); };
    document.head.appendChild(s);
  }));
}
export async function qrSvg(text) {
  const qr = (await loadQr())(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const q = 4;
  const size = n + 2 * q;
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + q} ${r + q}h1v1h-1z`;
  return `<svg class="plus-qr" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="Código QR para añadir un dispositivo" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="white"/><path d="${d}" fill="black"/></svg>`;
}

function say(msg, kind = '') {
  const el = $('plusStatus');
  if (!el) return;
  el.textContent = msg || '';
  el.className = 'drive-status' + (kind === 'ok' ? ' drive-success' : kind === 'error' ? ' drive-error' : '');
}

const active = () => syncProvider() === 'raiatech' && localStorage.getItem(AUTOSYNC_KEY) === '1' && Raiatech.isConnected();

// ---- Pintar ------------------------------------------------------------------------------------

function licenseHtml() {
  if (!License.isPlus()) {
    const s = License.getState();
    const revoked = s && s.revoked;
    return `
      <p class="panel-note">Plus guarda tu historial cifrado en la nube de Raiatech (solo tus dispositivos
        tienen la clave) y deja que Claude, Hermes u otro agente lean tus entrenos. La app sigue siendo
        gratis entera, también con Drive.</p>
      ${revoked ? '<p class="field-error">Tu licencia ya no es válida. Tus datos siguen aquí.</p>' : ''}
      <label class="field" for="plusLicense"><span class="field-label">Clave de licencia</span>
        <input id="plusLicense" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ARTE-…">
      </label>
      <div class="plus-actions">
        <button class="btn btn--sm" type="button" data-plus="activate">Activar licencia</button>
      </div>`;
  }
  return '';
}

function connectHtml() {
  const consent = localStorage.getItem(CONSENT_KEY) === '1';
  if (ui.step === 'first-device?') {
    return `
      <p class="panel-note">Con esta licencia no hay nada sincronizado todavía. ¿Es el primer dispositivo
        en el que activas el sync? Si ya lo usas en otro, crea allí un enlace en «Añadir un dispositivo».</p>
      <div class="plus-actions">
        <button class="btn btn--sm" type="button" data-plus="first">Sí, es el primero</button>
        <button class="btn btn--secondary btn--sm" type="button" data-plus="has-other">Ya lo uso en otro</button>
      </div>`;
  }
  if (ui.step === 'needs-key') {
    return `
      <p class="panel-note">Tu sync ya tiene datos. Ábrelo con el enlace de «Añadir un dispositivo» de otro
        dispositivo, o con tu clave de recuperación.</p>
      <label class="field" for="plusRecovery"><span class="field-label">Clave de recuperación</span>
        <input id="plusRecovery" type="text" autocomplete="off" spellcheck="false" placeholder="XXXXX-XXXXX-…">
      </label>
      <div class="plus-actions">
        <button class="btn btn--sm" type="button" data-plus="recover">Abrir con la clave</button>
        <button class="btn btn--secondary btn--sm" type="button" data-plus="start-over">He perdido la clave</button>
      </div>`;
  }
  return `
    <label class="plus-check"><input type="checkbox" id="plusConsent"${consent ? ' checked' : ''}>
      <span>Acepto que Areté guarde mis datos de entrenamiento y salud, cifrados, en la nube de Raiatech
        para sincronizarlos entre mis dispositivos. Puedo borrarlos cuando quiera.</span></label>
    <div class="plus-actions">
      <button class="btn btn--sm" type="button" data-plus="enable"${consent ? '' : ' disabled'}>Sincronizar con Raiatech</button>
    </div>
    <p class="panel-note">Sustituye a Drive: el historial se sincroniza en un solo sitio.</p>`;
}

function pairHtml() {
  if (!ui.pair) return '';
  const p = ui.pair;
  if (p.state === 'claimed') return `<p class="panel-note">Emparejado: ${esc(p.device || 'otro dispositivo')}.</p>`;
  if (p.state === 'expired') return '<p class="panel-note">El enlace caducó. Crea otro si lo necesitas.</p>';
  return `
    <p class="panel-note">Escanea el código con la cámara del otro dispositivo, o abre allí el enlace, antes de
      10 minutos. Sirve una sola vez: no lo mandes a nadie más.</p>
    ${p.qr ? `<div class="plus-qr-box">${p.qr}</div>` : ''}
    <pre class="plus-secret" id="plusPairLink">${esc(p.link)}</pre>
    <div class="plus-actions"><button class="btn btn--secondary btn--sm" type="button" data-plus="copy" data-copy="plusPairLink">Copiar enlace</button></div>`;
}

function agentsHtml() {
  const list = ui.agents;
  const rows = !list ? '<p class="panel-note">Cargando…</p>'
    : !list.length ? '<p class="panel-note">Ningún agente conectado.</p>'
      : list.map((t) => `
        <div class="listrow listrow--control">
          <div class="listrow-main">
            <div class="listrow-name">${esc(t.name)}</div>
            <div class="listrow-desc">${t.scopes.includes('write') ? 'Lee y apunta' : 'Solo lee'} · caduca ${esc(new Date(t.expiresAt).toLocaleDateString('es-ES'))}${t.lastUsedAt ? ` · usado ${esc(new Date(t.lastUsedAt).toLocaleDateString('es-ES'))}` : ''}</div>
          </div>
          <button class="btn btn--ghost btn--sm listrow-control" type="button" data-plus="revoke" data-id="${esc(t.id)}">Revocar</button>
        </div>`).join('');
  const nt = ui.newToken;
  const fresh = !nt ? '' : `
    <p class="panel-note">Token de <strong>${esc(nt.name)}</strong>. Cópialo ahora: no se vuelve a enseñar.</p>
    ${Object.entries(Raiatech.agentSnippets(nt.token)).map(([label, code], i) => `
      <p class="field-label">${esc(label)}</p>
      <pre class="plus-secret" id="plusSnip${i}">${esc(code)}</pre>
      <div class="plus-actions"><button class="btn btn--secondary btn--sm" type="button" data-plus="copy" data-copy="plusSnip${i}">Copiar</button></div>`).join('')}`;
  return `
    <h4 class="panel-title">Agentes</h4>
    <p class="panel-note">Claude, Hermes u opencode leen tu historial por MCP en <span class="mono">${esc(Raiatech.MCP_URL)}</span>.
      Mientras contesta, el servidor ve tus datos en claro; revoca el token cuando ya no lo uses.</p>
    <p class="panel-note">En claude.ai no hace falta token: añade un conector personalizado con esa URL y
      Areté te pedirá permiso aquí.</p>
    ${rows}
    <label class="field" for="plusAgentName"><span class="field-label">Nuevo agente</span>
      <input id="plusAgentName" type="text" maxlength="60" placeholder="Claude Code en el portátil">
    </label>
    <label class="plus-check"><input type="checkbox" id="plusAgentWrite">
      <span>Puede apuntar entrenos, carreras y peso (te lo confirmará antes)</span></label>
    <div class="plus-actions"><button class="btn btn--sm" type="button" data-plus="agent">Crear token</button></div>
    ${fresh}`;
}

/** «¿Permitir que Claude lea tu historial?»: la petición de un conector (#mcp-connect). */
function oauthHtml() {
  const o = ui.oauth;
  if (!o) return '';
  if (!active()) {
    return `<div class="plus-consent" id="plusOauth">
      <p class="panel-note">Un agente quiere conectarse a tu Areté, pero este dispositivo no sincroniza con
        Raiatech. Actívalo aquí (o abre el enlace en el dispositivo donde lo tengas) y vuelve a conectar desde el agente.</p>
    </div>`;
  }
  if (!o.info) return '<div class="plus-consent" id="plusOauth"><p class="panel-note">Cargando la petición…</p></div>';
  const { client, redirectHost, wantsWrite } = o.info;
  return `<div class="plus-consent" id="plusOauth">
    <h4 class="panel-title">¿Conectar ${esc(client)}?</h4>
    <p class="panel-note"><strong>${esc(client)}</strong> (vuelve a <span class="mono">${esc(redirectHost)}</span>) podrá leer tu
      historial de Areté: entrenos, carreras, peso, perfil y plan. Mientras contesta, el servidor ve esos datos en claro.
      Saldrá en «Agentes» y podrás revocarlo cuando quieras.</p>
    <label class="plus-check"><input type="checkbox" id="plusOauthWrite"${wantsWrite ? '' : ' disabled'}>
      <span>Puede apuntar entrenos, carreras y peso (te lo confirmará antes)</span></label>
    <div class="plus-actions">
      <button class="btn btn--sm" type="button" data-plus="oauth-allow">Permitir</button>
      <button class="btn btn--secondary btn--sm" type="button" data-plus="oauth-deny">Denegar</button>
    </div>
  </div>`;
}

function connectedHtml() {
  const ro = Raiatech.readOnlyInfo();
  return `
    <div class="listrow listrow--control">
      <div class="listrow-main">
        <div class="listrow-name">Sincronización con Raiatech</div>
        <div class="listrow-desc">${ro ? 'Solo lectura: tu suscripción ha caducado' : 'Activada · cifrada de extremo a extremo'}</div>
      </div>
    </div>
    <div class="plus-actions">
      <button class="btn btn--secondary btn--sm" type="button" data-plus="pair">Añadir un dispositivo</button>
      <button class="btn btn--secondary btn--sm" type="button" data-plus="recovery">Ver clave de recuperación</button>
    </div>
    ${pairHtml()}
    ${ui.recovery ? `
      <p class="panel-note">Guárdala fuera de la app (un gestor de contraseñas). Sin ella y sin ningún
        dispositivo conectado, tus datos de la nube no se pueden abrir: tampoco nosotros podemos.</p>
      <pre class="plus-secret" id="plusRecoveryCode">${esc(ui.recovery)}</pre>
      <div class="plus-actions"><button class="btn btn--secondary btn--sm" type="button" data-plus="copy" data-copy="plusRecoveryCode">Copiar clave</button></div>` : ''}
    ${agentsHtml()}
    <div class="plus-actions">
      <button class="btn btn--ghost btn--sm" type="button" data-plus="disconnect">Dejar de sincronizar con Raiatech</button>
    </div>`;
}

function render() {
  const panel = $('plusPanel');
  if (!panel) return;
  const show = Raiatech.available();
  panel.hidden = !show;
  if (!show) return;
  const body = $('plusBody');
  let html = licenseHtml();
  if (License.isPlus()) html = active() ? connectedHtml() : connectHtml();
  html = oauthHtml() + html;
  if (License.isPlus()) {
    const s = License.getState();
    html += `<p class="panel-note">Licencia <span class="mono">${esc(maskKey(s.key))}</span>${License.isMock() ? ' (modo de prueba)' : ''} ·
      <button class="btn btn--ghost btn--sm" type="button" data-plus="unlicense">Quitarla de este navegador</button></p>`;
  }
  body.innerHTML = html;
  body.querySelectorAll('button').forEach((b) => { if (ui.busy) b.disabled = true; });
}

const maskKey = (k) => (k.length > 8 ? k.slice(0, 5) + '…' + k.slice(-4) : k);

// ---- Acciones ----------------------------------------------------------------------------------

async function run(fn) {
  if (ui.busy) return;
  ui.busy = true;
  render();
  try {
    await fn();
  } catch (e) {
    say(e.message || String(e), 'error');
  } finally {
    ui.busy = false;
    render();
    ctx.onChange();
  }
}

function turnOn() {
  setSyncProvider('raiatech');
  localStorage.setItem(AUTOSYNC_KEY, '1');
  window.dispatchEvent(new CustomEvent('arete:sync-provider'));
  ui.step = null;
  loadAgents();
  // El primer ciclo fusiona lo que haya en la nube con lo de aquí: nunca sube a ciegas.
  ctx.syncNow().then((r) => say(r === 'ok' ? 'Sincronizado con Raiatech.' : 'Sync activado; el primer ciclo no terminó, se reintentará.', r === 'ok' ? 'ok' : ''));
}

async function loadAgents() {
  try {
    ui.agents = await Raiatech.mcpTokens();
  } catch {
    ui.agents = [];
  }
  render();
}

let pairTimer = null;
function watchPair(id) {
  clearInterval(pairTimer);
  pairTimer = setInterval(async () => {
    try {
      const st = await Raiatech.pairStatus(id);
      if (st.state !== 'pending') {
        clearInterval(pairTimer);
        ui.pair = { ...ui.pair, ...st };
        render();
      }
    } catch { /* se vuelve a mirar en el siguiente tic */ }
  }, 4000);
  setTimeout(() => clearInterval(pairTimer), 11 * 60 * 1000);
}

const actions = {
  // Los campos se leen ANTES de run(): run repinta el panel y los vacía.
  activate: () => { const key = $('plusLicense').value; return run(async () => {
    await License.activate(key);
    say('Licencia activada.', 'ok');
  }); },
  unlicense: () => {
    if (!confirm('¿Quitar la licencia de este navegador? El sync de Raiatech se desconecta aquí; tus datos no se borran.')) return;
    if (syncProvider() === 'raiatech') { setSyncProvider('drive'); localStorage.removeItem(AUTOSYNC_KEY); }
    Raiatech.disconnect();
    License.removeLocal();
    window.dispatchEvent(new CustomEvent('arete:sync-provider'));
    say('');
    render();
  },
  enable: () => run(async () => {
    const r = await Raiatech.enable();
    if (r.state === 'ready') return turnOn();
    ui.step = r.state;
  }),
  first: () => run(async () => {
    const r = await Raiatech.enable({ firstDevice: true });
    if (r.state === 'ready') return turnOn();
    ui.step = r.state;
  }),
  'has-other': () => { ui.step = 'needs-key'; render(); },
  recover: () => { const code = $('plusRecovery').value; return run(async () => {
    await Raiatech.useRecoveryCode(code);
    turnOn();
  }); },
  'start-over': () => run(async () => {
    if (!confirm('Sin la clave, lo que hay en la nube no se puede leer. ¿Borrarlo y empezar un sync nuevo con lo de este dispositivo? Si otro dispositivo aún tiene la clave, podrá cancelarlo durante 7 días.')) return;
    const r = await Raiatech.startOver();
    if (r.state === 'scheduled') {
      say(`Borrado apuntado para el ${new Date(r.wipeAt).toLocaleDateString('es-ES')}. Después podrás empezar de cero.`);
      return;
    }
    turnOn();
  }),
  pair: () => run(async () => {
    ui.pair = { state: 'pending', ...(await Raiatech.createPairCode()) };
    // Sin el QR (la librería no cargó) queda el enlace: no se pierde nada.
    try { ui.pair.qr = await qrSvg(ui.pair.link); } catch { ui.pair.qr = ''; }
    watchPair(ui.pair.id);
  }),
  recovery: () => run(async () => {
    ui.recovery = ui.recovery ? '' : await Raiatech.recoveryCode();
  }),
  agent: () => {
    const name = $('plusAgentName').value.trim();
    const write = $('plusAgentWrite').checked;
    if (!name) { say('Ponle un nombre para reconocerlo en la lista.', 'error'); return; }
    return run(async () => {
    ui.newToken = await Raiatech.createMcpToken(name, { write });
    ui.agents = await Raiatech.mcpTokens();
    say('');
  }); },
  revoke: (btn) => run(async () => {
    await Raiatech.revokeMcpToken(btn.dataset.id);
    if (ui.newToken && ui.newToken.id === btn.dataset.id) ui.newToken = null;
    ui.agents = await Raiatech.mcpTokens();
  }),
  'oauth-allow': () => {
    const write = !!$('plusOauthWrite')?.checked;
    return run(async () => {
      const to = await Raiatech.answerOauth(ui.oauth.id, { approve: true, write });
      ui.oauth = null;
      say('Conectado. Volviendo al agente…', 'ok');
      location.href = to;
    });
  },
  'oauth-deny': () => run(async () => {
    const to = await Raiatech.answerOauth(ui.oauth.id, { approve: false });
    ui.oauth = null;
    say('Conexión denegada.');
    location.href = to;
  }),
  copy: async (btn) => {
    try {
      await navigator.clipboard.writeText($(btn.dataset.copy).textContent);
      say('Copiado.', 'ok');
    } catch (e) {
      say('No se pudo copiar: selecciónalo y cópialo a mano.', 'error');
    }
  },
  disconnect: () => {
    if (!confirm('¿Dejar de sincronizar este dispositivo con Raiatech? Lo que hay en la nube se queda y los demás dispositivos siguen.')) return;
    setSyncProvider('drive');
    localStorage.removeItem(AUTOSYNC_KEY);
    Raiatech.disconnect();
    ui = { ...ui, pair: null, recovery: '', newToken: null, agents: null };
    window.dispatchEvent(new CustomEvent('arete:sync-provider'));
    say('Sync de Raiatech desconectado en este dispositivo.');
    render();
    ctx.onChange();
  },
};

// ---- Enlace de emparejamiento al abrir la app ---------------------------------------------------

async function consumePair() {
  const link = Raiatech.consumePairLink();
  if (!link) return;
  // A la pantalla donde se ve el resultado (el hashchange de app.js navega).
  location.hash = 'ajustes/copia';
  if (link.broken) { say('El enlace de emparejamiento está incompleto: vuelve a copiarlo.', 'error'); return; }
  try {
    const payload = await Raiatech.claimPairCode(link.relay.id, link.relay.s);
    await Raiatech.adoptPair(payload);
    localStorage.setItem(CONSENT_KEY, '1');
    turnOn();
    say('Dispositivo emparejado: sincronizando con Raiatech.', 'ok');
  } catch (e) {
    say(e.message, 'error');
  }
  render();
  ctx.onChange();
}

// ---- Petición de un conector (OAuth) al abrir la app --------------------------------------------

async function consumeOauth() {
  const link = Raiatech.consumeOauthLink();
  if (!link) return;
  location.hash = 'ajustes/copia';
  if (link.broken) { say('El enlace de conexión está incompleto: vuelve a conectar desde el agente.', 'error'); return; }
  ui.oauth = { id: link.id, info: null };
  render();
  if (!active()) return;
  try {
    ui.oauth.info = await Raiatech.oauthRequest(link.id);
  } catch (e) {
    ui.oauth = null;
    say(e.message, 'error');
  }
  render();
  $('plusOauth')?.scrollIntoView({ block: 'center' });
}

export function initPlusUI(db, opts = {}) {
  ctx = { ...ctx, ...opts };
  const panel = $('plusPanel');
  if (!panel) return;
  panel.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-plus]');
    if (!btn || btn.disabled) return;
    const fn = actions[btn.dataset.plus];
    if (fn) fn(btn);
  });
  panel.addEventListener('change', (e) => {
    if (e.target.id === 'plusConsent') {
      if (e.target.checked) localStorage.setItem(CONSENT_KEY, '1');
      else localStorage.removeItem(CONSENT_KEY);
      render();
    }
  });
  window.addEventListener('license:changed', render);
  window.addEventListener('arete:sync-provider', render);
  License.validateOnStartup();
  render();
  if (active()) loadAgents();
  consumePair();
  consumeOauth();
}
