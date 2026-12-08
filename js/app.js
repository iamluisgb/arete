import { loadDB, saveDB, setOnSave, setOnQuotaError, setOnExternalChange, exportData, importData, applyImport, clearAllData } from './data.js';
import { migrateFromHash } from './migrate-origin.js';
import { initRunHandoff, takeRunHash, receiveRunHash, receiveSharedFile, takeHrvHash, receiveHrvHash } from './ui/run-handoff-ui.js';
import { requestPersistentStorage } from './persist.js';
import { splitAndStoreRoutes } from './run-store.js';
import { loadPrograms, setActiveProgram, getPrograms, getProgramList, validateProgram, importCustomProgram, deleteCustomProgram, getCustomPrograms } from './programs.js';
import { formatPace, parseRunDuration, formatRunDuration, getPaceZones, getHRZones, ZONE_COLORS } from './ui/running-helpers.js';
import { today, esc, trapFocus } from './utils.js';
import { DEBOUNCE_BACKUP_MS, SYNC_INDICATOR_MS, DEFAULT_HEIGHT, DEFAULT_AGE, LOCALE, REVISION_PREVIEW_LIMIT, APP_VERSION } from './constants.js';
import { initTimer } from './ui/timer.js';
import { initNav, switchTab, switchStrTab, switchTrainMode, updatePhaseUI, updatePhaseDisplay, refreshActiveSection, restoreLastTab } from './ui/nav.js';
import { initTraining, populateSessions, startEdit, cancelEdit, requestStartSession, getLiveDraft } from './ui/training.js';
import { isRunnerOpen } from './ui/set-runner.js';
import { initCalendar } from './ui/calendar.js';
import { initHistory } from './ui/history.js';
import { initBody } from './ui/body.js';
import { connectIfNeeded, isConnected, isSyncConnected, syncProvider, setSyncProvider, backupToDrive, syncNow, onSyncStatus, onPulled, onReconnectNeeded, clearStoredToken, startInitialSync } from './drive.js';
import { initDriveUI } from './ui/drive-ui.js';
import { initPlusUI } from './ui/plus-ui.js';
import { initToast, toast } from './ui/toast.js';
import { initPlanSheet, renderPlanSheet } from './ui/plan-sheet.js';
import { initRunning } from './ui/running.js';
import { renderDashboard, dismissStarter } from './ui/dashboard.js';
import { initProfile, highlightDomain } from './ui/profile.js';
import { initQuiron, openPanel as openQuiron } from './ui/quiron.js';
import { initShortcuts, toggleShortcutSheet } from './ui/shortcuts.js';
import { initRail, toggleRail } from './ui/rail.js';
import { computeProfile } from './domains.js';
import { initSettingsNav, renderSettingsIndex } from './ui/settings.js';

const db = loadDB();
const AUTOSYNC_KEY = 'areteAutoSync';
const THEME_KEY = 'areteTheme';
// Sync v2 triggers (docs/SYNC-V2.md): boot pulls with backoff (drive.js),
// debounced re-sync after every saveDB, periodic while visible, flush on
// hide/online, pull on focus with a cooldown.
const FOCUS_SYNC_COOLDOWN_MS = 30000;
const SYNC_INTERVAL_MS = 90000;

// --- Theme ---
function applyTheme(theme) {
  const isDark = theme === 'dark' || (theme === 'auto' && window.matchMedia('(prefers-color-scheme:dark)').matches);
  document.documentElement.classList.toggle('dark', isDark);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = isDark ? '#131313' : '#f4f2f0';
}

function initTheme() {
  const saved = localStorage.getItem(THEME_KEY) || 'auto';
  applyTheme(saved);
  // Listen for system changes when in auto mode
  window.matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => {
    if ((localStorage.getItem(THEME_KEY) || 'auto') === 'auto') applyTheme('auto');
  });
  // Selector buttons
  document.querySelectorAll('#themeOptions .theme-opt').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.theme === saved);
    btn.addEventListener('click', () => {
      const t = btn.dataset.theme;
      localStorage.setItem(THEME_KEY, t);
      applyTheme(t);
      document.querySelectorAll('#themeOptions .theme-opt').forEach(b => b.classList.toggle('active', b.dataset.theme === t));
    });
  });
}

// Apply theme immediately to prevent flash
applyTheme(localStorage.getItem(THEME_KEY) || 'auto');

function debounce(fn, ms) {
  let t, lastArgs;
  const d = (...args) => { clearTimeout(t); lastArgs = args; t = setTimeout(() => { lastArgs = null; fn(...args); }, ms); };
  d.flush = () => { if (lastArgs) { clearTimeout(t); const a = lastArgs; lastArgs = null; fn(...a); } };
  return d;
}

function isAutoSync() { return localStorage.getItem(AUTOSYNC_KEY) === '1'; }

// El interruptor de Drive solo está encendido si Drive es el proveedor: con el sync de Raiatech
// (Areté Plus) la sincronización también está activada, pero no es la de Google.
const isDriveSync = () => isAutoSync() && syncProvider() === 'drive';

function updateSyncUI() {
  const btn = document.getElementById('autoSyncBtn');
  const desc = document.getElementById('autoSyncDesc');
  if (isDriveSync()) {
    btn.classList.add('active');
    // Sin permiso guardado la sincronización está activada pero no sincroniza:
    // decirlo evita el silencio de creer que hay copia y no haberla.
    desc.textContent = isConnected() ? 'Activada' : 'Activada — falta reconectar con Google';
  } else {
    btn.classList.remove('active');
    desc.textContent = isAutoSync() ? 'Desactivada: sincronizas con Raiatech' : 'Desactivada';
  }
  // El toggle es un role="switch": su estado tiene que estar en aria-checked, no
  // solo en una clase de CSS que el lector de pantalla no ve.
  btn.setAttribute('aria-checked', String(isDriveSync()));
  // La fila "Copia de seguridad" del índice enseña este mismo estado: se
  // refresca aquí para que no haya dos verdades sobre si hay copia o no.
  renderSettingsIndex(db);
}

function renderCustomProgramsList() {
  const list = document.getElementById('customProgramsList');
  const customs = getCustomPrograms(db);
  renderSettingsIndex(db);   // la fila "Mis planes" cuenta los propios
  if (customs.length === 0) {
    list.innerHTML = '<p class="panel-note">Todavía no has importado ningún plan propio. Los que trae Areté se eligen desde Entrenar → Plan.</p>';
    return;
  }
  list.innerHTML = customs.map(p => {
    const name = esc(p._meta?.name || 'Sin nombre');
    const desc = esc(p._meta?.desc || '');
    return `<div class="custom-prog-item">
      <div class="listrow-main"><div class="custom-prog-name">${name}</div>${desc ? `<div class="custom-prog-desc">${desc}</div>` : ''}</div>
      <span class="custom-prog-badge">Custom</span>
      <button type="button" class="custom-prog-del" data-prog-id="${esc(p._customId)}">Eliminar</button>
    </div>`;
  }).join('');
}

function renderProgramSelector() {
  const active = db.program || 'arete';
  const activeProg = getProgramList().find(p => p.id === active);
  document.getElementById('activeProgramName').textContent = activeProg?.name || active;
  renderPlanSheet(db);
}

// === INIT ===
// Alto real de la cabecera pegajosa en --header-h: lo que se pega debajo
// (los puntos de ejercicio) lo necesita, y cambia con la barra de estado.
function trackHeaderHeight() {
  const header = document.querySelector('header');
  if (!header) return;
  const set = () => document.documentElement.style.setProperty('--header-h', header.offsetHeight + 'px');
  set();
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(set).observe(header);
}

async function init() {
  initToast();
  initTheme();
  trackHeaderHeight();

  // Datos que llegan del origen viejo (luisgonzalezbernal.com/arete) en el
  // fragmento de la URL. Va lo primero, antes de que nada dibuje: importar
  // después obligaría a recargar para que la pantalla dejara de mentir.
  // Una carrera de Areté Run (#run=) o un fichero compartido (#run-file): se lee
  // el fragmento ahora, antes de que la navegación por hash lo interprete, y se
  // enseña al final, con los planes ya cargados.
  const carreraRecibida = takeRunHash();
  const vfcRecibida = takeHrvHash();
  const ficheroCompartido = location.hash === '#run-file';
  if (ficheroCompartido) history.replaceState(null, '', location.pathname + location.search);
  const migracion = await migrateFromHash(db, { applyImport });
  if (migracion.status === 'imported') {
    toast(`Datos traídos de la dirección anterior: ${migracion.detail}`, 'success');
  } else if (migracion.status === 'invalid') {
    toast('No he podido leer los datos de la dirección anterior. Exporta una copia allí e impórtala en Ajustes.', 'error');
  }

  // Migrate custom programs from old localStorage key to db
  const oldCustom = localStorage.getItem('customPrograms');
  if (oldCustom) {
    try {
      const programs = JSON.parse(oldCustom);
      if (Array.isArray(programs) && programs.length > 0) {
        db.customPrograms = programs;
        saveDB(db);
      }
    } catch { /* ignore corrupt data */ }
    localStorage.removeItem('customPrograms');
  }

  // One-shot migration: move heavy route data from localStorage to IndexedDB
  if (db.runningLogs?.some(l => l.route?.coords)) {
    db.runningLogs = await splitAndStoreRoutes(db.runningLogs);
    saveDB(db);
  }

  await loadPrograms(db);

  // Set active program from saved state + render selector
  setActiveProgram(db.program || 'arete');
  renderProgramSelector();

  document.getElementById('trainDate').value = today();
  document.getElementById('bodyDate').value = today();
  updatePhaseUI(db);
  document.getElementById('calcHeight').value = db.settings?.height || DEFAULT_HEIGHT;
  document.getElementById('calcAge').value = db.settings?.age || DEFAULT_AGE;

  // Race 5K input for personalized pace zones
  const $race5k = document.getElementById('settingsRace5k');
  const $zonesPreview = document.getElementById('settingsZonesPreview');
  if (db.settings.race5k > 0) $race5k.value = formatRunDuration(db.settings.race5k);
  function updateZonesPreview() {
    const sec = parseRunDuration($race5k.value);
    if (sec > 0) {
      db.settings.race5k = sec;
      saveDB(db);
      const zones = getPaceZones(db);
      $zonesPreview.innerHTML = zones.map(z => {
        const color = ZONE_COLORS[z.zone];
        const pace = z.max === Infinity ? '∞' : formatPace(z.max);
        return `<span class="zp-chip" style="background:${color}">${z.zone} &lt;${pace}</span>`;
      }).join('');
    } else {
      db.settings.race5k = 0;
      saveDB(db);
      $zonesPreview.innerHTML = '<span class="zp-hint">Sin marca → zonas por defecto</span>';
    }
    renderSettingsIndex(db);
  }
  $race5k.addEventListener('input', updateZonesPreview);
  updateZonesPreview();

  // Max HR input for HR zones
  const $maxHR = document.getElementById('settingsMaxHR');
  const $hrZonesPreview = document.getElementById('settingsHRZonesPreview');
  const effectiveMaxHR = () => db.settings.maxHR || (db.settings.age ? 220 - db.settings.age : 190);
  if (db.settings.maxHR > 0) $maxHR.value = db.settings.maxHR;
  function updateHRZonesPreview() {
    const val = parseInt($maxHR.value) || 0;
    db.settings.maxHR = val;
    saveDB(db);
    const zones = getHRZones(db);
    const max = effectiveMaxHR();
    $hrZonesPreview.innerHTML = zones.map(z => {
      const color = ZONE_COLORS[z.zone];
      return `<span class="zp-chip" style="background:${color}">${z.zone} ${z.min}-${z.max}</span>`;
    }).join('') + `<span class="zp-hint">FC max: ${max} bpm</span>`;
    renderSettingsIndex(db);
  }
  $maxHR.addEventListener('change', updateHRZonesPreview);
  updateHRZonesPreview();

  // `app.html#quiron` (la landing) es un solo clic hasta el coach: sin bienvenida
  // de tres pasos delante, el chat abierto y la demo pidiéndose en el primer envío.
  const directoAQuiron = location.hash === '#quiron';
  if (directoAQuiron) {
    localStorage.setItem('areteOnboarded', '1');
    history.replaceState(null, '', location.pathname + location.search);
  }

  // Onboarding for first-time users
  if (!localStorage.getItem('areteOnboarded')) {
    const $ob = document.getElementById('onboarding');
    const $btn = document.getElementById('onboardingBtn');
    let step = 0;
    $ob.classList.add('visible');
    $btn.addEventListener('click', () => {
      step++;
      if (step >= 3) {
        $ob.classList.remove('visible');
        localStorage.setItem('areteOnboarded', '1');
        return;
      }
      $ob.querySelectorAll('.onboarding-step').forEach((s, i) => s.classList.toggle('active', i === step));
      $ob.querySelectorAll('.onboarding-dot').forEach((d, i) => d.classList.toggle('active', i === step));
      if (step === 2) $btn.textContent = 'Empezar';
    });
  }

  document.getElementById('timerBar').classList.add('active');
  initTimer();
  renderDashboard(db);
  populateSessions(db);

  // Dashboard CTAs
  const goEntrenar = (mode) => {
    const btn = document.querySelector('nav button[data-sec="secTrain"]');
    if (!btn) return;
    switchTrainMode(mode, db);
    switchTab(btn, db);
  };
  // UX-1: el nivel no solo lleva a Perfil — si hay un dominio que limita,
  // lo señala. Sin perfil medido no hay destino concreto: switchTab basta.
  document.getElementById('dashLevel')?.addEventListener('click', () => {
    const btn = document.querySelector('nav button[data-sec="secProfile"]');
    if (!btn) return;
    switchTab(btn, db);
    const p = computeProfile(db);
    if (p.limitedBy) highlightDomain(p.limitedBy.id);
  });
  // Los CTAs genéricos del dashboard murieron con la ronda 3: la tarjeta "Hoy"
  // es la única superficie y sus CTAs de pie llevan a Entrenar.

  // UX-2 y UX-12: delegación en contenedores estáticos — renderDashboard
  // reescribe su innerHTML en cada visita y un listener directo moriría.
  document.getElementById('dashStarter')?.addEventListener('click', (e) => {
    if (e.target.closest('[data-starter-dismiss]')) {
      dismissStarter();
      renderDashboard(db);
      return;
    }
    const step = e.target.closest('[data-starter-tab]');
    if (!step) return;
    // La sesión se abre en modo fuerza, igual que los CTAs de pie de la
    // tarjeta "Hoy".
    if (step.dataset.starterTab === 'secTrain') return goEntrenar('str');
    const tabBtn = document.querySelector(`nav button[data-sec="${step.dataset.starterTab}"]`);
    if (tabBtn) switchTab(tabBtn, db);
  });
  document.getElementById('dashActivityList')?.addEventListener('click', (e) => {
    if (e.target.closest('#dashEmptyStart')) goEntrenar('str');
  });

  document.getElementById('appVersion').textContent = `Versión ${APP_VERSION}`;
  bindEvents();
  if (directoAQuiron) openQuiron();

  // Sync indicator
  const syncEl = document.getElementById('syncIndicator');
  onSyncStatus(status => {
    syncEl.className = 'sync-indicator visible ' + status;
    syncEl.textContent = status === 'syncing' ? '' : status === 'ok' ? '✓' : '✗';
    if (status !== 'syncing') setTimeout(() => syncEl.classList.remove('visible'), SYNC_INDICATOR_MS);
  });

  // Auto-sync (sync v2): cada saveDB reprograma un ciclo con debounce. El motor
  // fusiona lo que hay en Drive antes de subir: un guardado nunca sube a ciegas.
  const canSync = () => isAutoSync() && isSyncConnected();
  // Sello compartido por todos los disparadores automáticos: focus lo consulta
  // para no encadenar ciclos pegados al volver a la app.
  let lastAutoSyncAt = 0;
  const attemptAutoSync = () => {
    if (!canSync()) return;
    lastAutoSyncAt = Date.now();
    syncNow(db);
  };
  const debouncedSync = debounce(() => { if (canSync()) syncNow(db); }, DEBOUNCE_BACKUP_MS);
  // Se pide una vez por sesión, en cuanto hay datos: un atleta nuevo no los
  // tiene al arrancar y sí tras su primer registro.
  let persistAsked = false;
  const askPersist = () => {
    if (persistAsked) return;
    requestPersistentStorage(db).then(r => { if (r !== 'empty') persistAsked = true; });
  };
  askPersist();
  setOnSave(() => { askPersist(); if (canSync()) debouncedSync(); });
  setOnQuotaError(() => {
    toast('Almacenamiento lleno. Exporta tus datos para no perder información.', 'error');
  });
  setOnExternalChange(() => {
    toast('Datos actualizados en otra pestaña. Recargando...', 'info');
    setTimeout(scheduleAppReload, 1500);
  });

  // Adopción del pull (el fix de arranque): cuando un ciclo trajo cambios de
  // Drive, la pantalla pintada al arrancar queda vieja. onPulled solo dispara
  // si el merge cambió datos; aquí re-renderizamos con la misma puerta que el
  // hook de Quirón (ver applyPulledData).
  onPulled(applyPulledData);

  updateSyncUI();

  // El permiso de Drive vive en localStorage y se renueva solo: no hay librería
  // externa que esperar, se puede sincronizar desde el primer instante.
  onReconnectNeeded((e) => {
    updateSyncUI();
    toast(syncProvider() === 'raiatech'
      ? `${e?.code && e.message !== 'reconnect' ? e.message : 'El sync de Raiatech necesita que lo revises.'} Míralo en Ajustes → Copia y sincronización.`
      : 'Google retiró el permiso de Drive. Vuelve a activar la sincronización en Ajustes.', 'error');
  });
  // Primer tirón poco después de cargar, sin competir con el arranque. Con
  // reintentos en backoff (1.5s → 5s → 20s → 60s): el primer intento puede
  // caer en una red aún fría y el siguiente disparador automático es el
  // intervalo de 90s. Sin permiso no hay nada que reintentar: la agenda corta
  // ('off') y quedan el intervalo + visibility/online como estado estacionario.
  if (isAutoSync()) {
    startInitialSync(async () => {
      if (!canSync()) return 'off';
      lastAutoSyncAt = Date.now();
      return syncNow(db);
    });
  }

  // Periódico: trae cambios de otros dispositivos, solo con la pestaña visible.
  setInterval(() => {
    if (document.visibilityState === 'visible') attemptAutoSync();
  }, SYNC_INTERVAL_MS);

  // Flush al ocultar la pestaña (el único sync estando oculto) y re-sync al volver.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') debouncedSync.flush();
    else attemptAutoSync();
  });

  // Recuperada la conexión: intentar un ciclo.
  window.addEventListener('online', () => attemptAutoSync());

  // Recuperado el foco (desktop/PWA): mismo pull que visibilitychange, pero el
  // click de vuelta no debe encadenar ciclos pegados — cooldown desde el
  // último intento (sello compartido con visibility/intervalo/arranque).
  window.addEventListener('focus', () => {
    if (Date.now() - lastAutoSyncAt >= FOCUS_SYNC_COOLDOWN_MS) attemptAutoSync();
  });

  // Offline indicator
  const offlineBanner = document.getElementById('offlineBanner');
  const updateOnline = () => { offlineBanner.classList.toggle('visible', !navigator.onLine); };
  window.addEventListener('online', updateOnline);
  window.addEventListener('offline', updateOnline);
  updateOnline();

  // Areté Run: la carrera recibida se enseña con todo ya pintado.
  initRunHandoff(db);
  if (carreraRecibida) receiveRunHash(db, carreraRecibida);
  else if (ficheroCompartido) receiveSharedFile(db);
  if (vfcRecibida) receiveHrvHash(db, vfcRecibida);
}

// === EVENT BINDING ===
function bindEvents() {
  // Delegate to UI modules
  initNav(db);
  initTraining(db, { onCancelEdit: () => cancelEdit(db) });
  initCalendar(db);
  initHistory(db, {
    onEdit: (workout) => {
      const trainBtn = document.querySelector('nav button[data-sec="secTrain"]');
      if (trainBtn) switchTab(trainBtn, db);
      switchStrTab('strTrain', db);
      startEdit(workout, db);
    }
  });
  initBody(db);
  initRunning(db);
  initProfile(db);
  initRail();
  initSettingsNav(db);
  initShortcuts(db, { switchTab, toggleRail });
  document.getElementById('shortcutsBtn')?.addEventListener('click', toggleShortcutSheet);
  // Quirón puede crear/editar planes: al aplicar o deshacer, refrescar la UI que
  // depende del programa activo (selector, fase, sesiones, sección visible, lista custom).
  // Un plan cambió (Quirón lo aplicó, o se aceptó una propuesta de un agente por MCP:
  // js/ui/proposals-ui.js lanza 'arete:programs-changed').
  const programsChanged = () => {
      updatePhaseUI(db);
      renderProgramSelector();
      renderCustomProgramsList();
      // Repoblar el desplegable re-renderiza el formulario y cierra el runner. Con
      // sesiones sueltas el caso normal es pedirle algo a Quirón EN MITAD del
      // entreno: si hay runner abierto o borrador vivo, no se toca lo que hay.
      if (!isRunnerOpen() && !getLiveDraft(db)) {
        populateSessions(db);
        refreshActiveSection(db);
      }
  };
  window.addEventListener('arete:programs-changed', programsChanged);
  initQuiron(db, {
    onProgramsChanged: programsChanged,
    // Empezar una sesión propuesta: misma puerta que el botón del Plan (avisa si
    // hay un entreno a medias) y salto a Fuerza → Actividad.
    onStartSession: (ref) => {
      const trainBtn = document.querySelector('nav button[data-sec="secTrain"]');
      requestStartSession(db, ref, null, {
        onStarted: () => {
          if (trainBtn) switchTab(trainBtn, db);
          switchStrTab('strTrain', db);
        },
      });
    },
  });
  // ── Enlaces profundos ────────────────────────────────────
  //
  // Una guía de la ayuda puede llevar a la pantalla exacta en vez de dejar al
  // atleta buscándola: /app.html#perfil, #entrenar/fuerza, #ajustes/planes. Es lo
  // que sustituye a las capturas de pantalla de un help center al uso — una
  // imagen de una PWA sin build envejece en un mes, un ancla no.
  //
  // Se aplica al arrancar y solo si el hash pide algo: sin hash manda la última
  // pestaña guardada (restoreLastTab), como siempre.
  const SECCIONES_HASH = {
    hoy: 'secDashboard', entrenar: 'secTrain', perfil: 'secProfile',
    cuerpo: 'secBody', ajustes: 'secSettings', mas: 'secSettings',
  };

  function irASeccionDesdeElHash(db) {
    const hash = location.hash.replace(/^#/, '');
    if (!hash) return false;
    const [seccion, sub] = hash.split('/');
    const destino = SECCIONES_HASH[seccion];
    if (!destino) return false;
    const btn = document.querySelector(`nav button[data-sec="${destino}"]`);
    if (!btn) return false;
    if (destino === 'secTrain' && (sub === 'fuerza' || sub === 'carrera')) {
      switchTrainMode(sub === 'carrera' ? 'run' : 'str', db);
    }
    switchTab(btn, db);
    // #entrenar/plan: el plan con las propuestas pendientes de un agente.
    if (destino === 'secTrain' && sub === 'plan') switchStrTab('strPlan', db);
    if (destino === 'secSettings' && sub) {
      const pagina = {
        zonas: 'setZones', planes: 'setPlans', programacion: 'setSchedule',
        quiron: 'setQuiron', copia: 'setBackup',
      }[sub];
      if (pagina) document.querySelector(`[data-setpage="${pagina}"]`)?.click();
    }
    return true;
  }

  restoreLastTab(db);
  irASeccionDesdeElHash(db);

  // Dentro de la app, cambiar solo el fragmento no recarga la página: sin este
  // oyente, un enlace a #perfil con la app ya abierta no llevaría a ningún sitio.
  window.addEventListener('hashchange', () => irASeccionDesdeElHash(db));

  // Hoja de plan y fase: tras cambiar (o deshacer), lo que depende de ellos.
  initPlanSheet(db, {
    onChange: ({ programChanged }) => {
      updatePhaseUI(db);
      populateSessions(db);
      renderProgramSelector();
      // El filtro de Historial es por plan: con otro plan ya no apunta a nada.
      if (programChanged) document.getElementById('historyFilter').value = '';
      refreshActiveSection(db);
      window.dispatchEvent(new CustomEvent('arete:plan-phase-changed'));
    },
  });

  // Auto-sync toggle
  document.getElementById('autoSyncBtn').addEventListener('click', async () => {
    if (isDriveSync()) {
      localStorage.removeItem(AUTOSYNC_KEY);
      clearStoredToken();
      updateSyncUI();
      document.getElementById('driveStatus').textContent = '';
      return;
    }
    const btn = document.getElementById('autoSyncBtn');
    const desc = document.getElementById('autoSyncDesc');
    const status = document.getElementById('driveStatus');
    btn.disabled = true;
    desc.textContent = 'Activando...';
    try {
      status.textContent = 'Conectando con Google...';
      status.className = 'drive-status';
      await connectIfNeeded();
      await backupToDrive(db);
      setSyncProvider('drive');
      localStorage.setItem(AUTOSYNC_KEY, '1');
      window.dispatchEvent(new CustomEvent('arete:sync-provider'));
      updateSyncUI();
      status.textContent = 'Sincronización activada';
      status.className = 'drive-status drive-success';
    } catch (e) {
      status.textContent = e.message === 'popup_closed_by_user'
        ? 'Inicio de sesión cancelado'
        : `Error: ${e.message}`;
      status.className = 'drive-status drive-error';
      desc.textContent = 'Desactivada';
    } finally {
      btn.disabled = false;
    }
  });

  // Google Drive UI
  initDriveUI(db);
  // Areté Plus: licencia, sync de Raiatech y agentes (js/ui/plus-ui.js).
  initPlusUI(db, { onChange: updateSyncUI, syncNow: () => syncNow(db) });
  window.addEventListener('arete:sync-provider', updateSyncUI);

  // Custom programs
  renderCustomProgramsList();
  document.getElementById('importProgramBtn').addEventListener('click', () => document.getElementById('importProgramFile').click());
  document.getElementById('importProgramFile').addEventListener('change', (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        const data = JSON.parse(r.result);
        const err = validateProgram(data);
        if (err) { alert('Plan no válido: ' + err); return; }
        importCustomProgram(db, data);
        renderCustomProgramsList();
        renderProgramSelector();
        toast('Plan importado: ' + (data._meta?.name || 'Sin nombre'));
      } catch { alert('Error al leer el archivo JSON'); }
    };
    r.readAsText(f);
    e.target.value = '';
  });
  document.getElementById('customProgramsList').addEventListener('click', (e) => {
    const btn = e.target.closest('.custom-prog-del');
    if (!btn) return;
    const id = btn.dataset.progId;
    if (!confirm('¿Eliminar este plan?')) return;
    deleteCustomProgram(db, id);
    if (db.program === id) {
      db.program = 'arete';
      setActiveProgram('arete');
      db.phase = parseInt(Object.keys(getPrograms())[0]) || 1;
      saveDB(db);
      updatePhaseUI(db);
      populateSessions(db);
    }
    renderCustomProgramsList();
    renderProgramSelector();
    toast('Plan eliminado', 'info');
  });

  // Settings section
  document.getElementById('exportBtn').addEventListener('click', () => exportData(db));
  document.getElementById('importBtn').addEventListener('click', () => document.getElementById('importFile').click());
  document.getElementById('importFile').addEventListener('change', (e) => importData(e, db));
  document.getElementById('clearDataBtn').addEventListener('click', () => clearAllData());
}

init();

// Register Service Worker + prompt update
// Deferred reload: an update or a cross-tab change never yanks the screen away
// while a dialog (modal overlay, sheet) or the set runner is open. When one is
// visible we defer instead, with a one-shot poll that reloads as soon as the
// view closes so the new code is picked up without a second prompt.
let pendingReloadTimer = null;
function scheduleAppReload() {
  if (pendingReloadTimer !== null) return;
  const overlayBlocking = () => isRunnerOpen() ||
    [...document.querySelectorAll('.modal-overlay.open, .sheet.open')].some(isDialogVisible);
  if (!overlayBlocking()) { location.reload(); return; }
  toast('Actualización pendiente. Se aplicará al cerrar la vista actual.', 'info');
  let ticks = 0;
  pendingReloadTimer = setInterval(() => {
    if (overlayBlocking()) {
      // Cap: si la vista nunca cierra, no sondear para siempre (~2 min).
      if (++ticks < 240) return;
      clearInterval(pendingReloadTimer);
      pendingReloadTimer = null;
      toast('Actualización pendiente. Recarga cuando quieras.', 'info');
      return;
    }
    clearInterval(pendingReloadTimer);
    pendingReloadTimer = null;
    location.reload();
  }, 500);
}

// Sync v2 — adopción del pull: cuando un ciclo trajo cambios de Drive, la
// pantalla pintada al arrancar está vieja. Re-renderiza la landing y la
// sección activa, pero nunca en mitad de una interacción: misma puerta que el
// hook de Quirón (runner abierto o borrador vivo) más el criterio de diálogo
// abierto del reload diferido (modal/sheet). Los datos ya quedaron fusionados
// y persistidos igual; la siguiente navegación los levanta.
export function applyPulledData() {
  if (isRunnerOpen() || getLiveDraft(db)) return;
  if ([...document.querySelectorAll('.modal-overlay.open, .sheet.open')].some(isDialogVisible)) return;
  // refreshActiveSection ya cubre el dashboard cuando es la sección activa:
  // renderDashboard aparte solo cuando no lo es, para que la landing no quede vieja.
  const sec = document.querySelector('.section.active')?.id;
  if (sec !== 'secDashboard') renderDashboard(db);
  refreshActiveSection(db);
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(reg => {
    reg.addEventListener('updatefound', () => {
      const newSW = reg.installing;
      newSW.addEventListener('statechange', () => {
        if (newSW.state === 'installed' && navigator.serviceWorker.controller) {
          showUpdateBanner(newSW);
        }
      });
    });
  }).catch(e => console.log('SW failed', e));

  // Reload when new SW takes over. La PRIMERA toma de control (primera visita, sin SW
  // previo) no sustituye nada: la página ya vino de la red. Recargar ahí tiraba lo que
  // el atleta acababa de abrir, como el chat de app.html#quiron.
  let refreshing = false;
  let controlled = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!controlled) { controlled = true; return; }
    if (!refreshing) { refreshing = true; scheduleAppReload(); }
  });
}

// ── Foco y Escape en diálogos ────────────────────────────
// El trap anterior solo observaba los .modal-overlay presentes al cargar, así
// que los overlays creados en runtime —el .set-runner, que sí declara
// aria-modal— nunca lo recibían: con el runner abierto, un Tab llevaba el foco
// a los botones de la pantalla de detrás. Ahora se observa el árbol entero y el
// criterio es el rol, no la clase: cualquier [role=dialog][aria-modal=true] que
// se vuelva visible queda encerrado, incluidos los que aún no existen.
const DIALOG_SEL = '[role="dialog"][aria-modal="true"]';
const _focusTraps = new Map();

// position:fixed deja offsetParent a null, así que la visibilidad se mide con
// los rects: cubre display:none, visibility:hidden y el runner sin .up.
const isDialogVisible = el => el.getClientRects().length > 0 &&
  getComputedStyle(el).visibility !== 'hidden';

function syncDialogTraps() {
  for (const el of document.querySelectorAll(DIALOG_SEL)) {
    const open = isDialogVisible(el);
    if (open && !_focusTraps.has(el)) _focusTraps.set(el, trapFocus(el));
    else if (!open && _focusTraps.has(el)) { _focusTraps.get(el)(); _focusTraps.delete(el); }
  }
  for (const [el, cleanup] of _focusTraps) {
    if (!el.isConnected) { cleanup(); _focusTraps.delete(el); }
  }
}

// Coalescido a un frame: observar el árbol entero significa recibir también
// cada repintado de listas y cada clase que toca el timer.
let _syncPending = false;
const _dialogObserver = new MutationObserver(() => {
  if (_syncPending) return;
  _syncPending = true;
  requestAnimationFrame(() => { _syncPending = false; syncDialogTraps(); });
});
_dialogObserver.observe(document.body, {
  childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'],
});
syncDialogTraps();

// Escape cierra el diálogo de encima. Un único handler en document en lugar de
// uno por overlay montado sobre un nodo que puede no tener nunca el foco.
// No se duplica la lógica de cierre de cada modal: se dispara su propia ruta —
// primero el clic en el fondo, que es como se cierran hoy, y si ese modal no la
// tiene, su botón de cerrar. Así el detailModal sigue escondiendo su btn-bar.
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || e.defaultPrevented) return;
  // .sheet es el componente del design system (Modal/BottomSheet); .modal-overlay
  // es el patrón heredado. Conviven hasta que acabe la migración.
  const open = [...document.querySelectorAll('.modal-overlay.open, .sheet.open')].filter(isDialogVisible);
  const el = open[open.length - 1];
  if (!el) return;
  el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  if (el.classList.contains('open')) {
    el.querySelector('[data-close], .modal-close, [id$="CloseBtn"]')?.click();
  }
});

function showUpdateBanner(worker) {
  const banner = document.createElement('div');
  banner.className = 'update-banner';
  banner.setAttribute('role', 'status');
  banner.setAttribute('aria-live', 'polite');
  banner.innerHTML = 'Nueva versión disponible <button>Actualizar</button>';
  banner.querySelector('button').addEventListener('click', () => {
    worker.postMessage('skipWaiting');
    banner.remove();
  });
  document.body.appendChild(banner);
}
