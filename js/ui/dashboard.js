import { esc, today } from '../utils.js';
import { ROMAN as ROMAN_FASE } from '../constants.js';
import { formatPace, formatRunDuration, RUN_TYPE_META } from './running-helpers.js';
import { computeProfile, ROMAN, LEVEL_NAMES } from '../domains.js';
import { maybeCelebrateLevelUp } from './share-editor.js';
import { getProgramById, getRunningProgram } from '../programs.js';
import { planStatus } from '../plan.js';
import { weekConflicts } from '../interference.js';
import { runSpike, fmtVolumen } from '../run-spike.js';
import { runLoadDelta } from '../ai/metrics.js';
import { planRunSegments, runCap, setRunCap } from './run-caps.js';
import { toast } from './toast.js';
import { comebackHtml, dismissComeback } from './week-review-ui.js';
import { proposalsAlertHtml } from './proposals-ui.js';
import { saveDB } from '../data.js';
import { hrvBaseline } from '../hrv.js';
import { scheduleDay, scheduleAll, scheduleOverdue, pendingCount, getScheduleConfig, usesDefaultAnchors, PLAN_STRENGTH, PLAN_RUNNING } from '../schedule.js';

const CIRCUMFERENCE = 2 * Math.PI * 34; // ~213.6 for r=34

/** Muestra u oculta una tarjeta del resumen semanal. `hidden` y no `display`,
 *  para que el lector de pantalla tampoco la anuncie. */
function showCard(id, visible) {
  const el = document.getElementById(id);
  if (el) el.hidden = !visible;
}

function getWeekStart() {
  const d = new Date();
  const day = d.getDay() || 7;
  d.setDate(d.getDate() - day + 1);
  d.setHours(0, 0, 0, 0);
  return d;
}

function formatDate(dateStr) {
  const d = new Date(dateStr + 'T12:00:00');
  const now = new Date();
  const diff = Math.floor((now - d) / 86400000);
  if (diff === 0) return 'Hoy';
  if (diff === 1) return 'Ayer';
  if (diff < 7) return `Hace ${diff} días`;
  return d.toLocaleDateString('es', { day: 'numeric', month: 'short' });
}

function setRing(id, pct) {
  const el = document.getElementById(id);
  if (!el) return;
  const clamped = Math.min(Math.max(pct, 0), 1);
  el.setAttribute('stroke-dashoffset', CIRCUMFERENCE * (1 - clamped));
}

function calcStreak(workouts, runningLogs) {
  const allDates = [
    ...workouts.map(w => w.date),
    ...(runningLogs || []).map(r => r.date),
  ];
  if (!allDates.length) return 0;
  const dates = [...new Set(allDates)].sort().reverse();
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  let streak = 0;
  let check = new Date(today);

  for (const dateStr of dates) {
    const d = new Date(dateStr + 'T12:00:00');
    d.setHours(0, 0, 0, 0);
    const diff = Math.floor((check - d) / 86400000);
    if (diff <= 1) {
      streak++;
      check = d;
    } else {
      break;
    }
  }
  return streak;
}

/**
 * El nivel, en la primera pantalla. Sin esto "Hoy" abría con cuatro anillos
 * genéricos y una cita motivacional: nada que distinga a Areté de un tracker.
 * Es un resumen, no un segundo radar — el radar vive en Perfil, y este bloque
 * lleva hasta él.
 */
function renderLevel(db) {
  const $el = document.getElementById('dashLevel');
  if (!$el) return;
  const p = computeProfile(db);

  if (!p.measured) {
    $el.innerHTML = `<span class="dash-level-num">—</span>
      <span class="dash-level-txt"><b>Aún no tienes perfil</b>
      <span>Mide un dominio y empieza a dibujarse</span></span>
      <span class="material-symbols-outlined dash-level-go">chevron_right</span>`;
    return;
  }

  const detalle = p.provisional
    ? `Limitado por ${p.limitedBy.name.toLowerCase()} · ${p.measured}/${p.total} medidos`
    : `Limitado por ${p.limitedBy.name.toLowerCase()}`;
  $el.innerHTML = `<span class="dash-level-num">${ROMAN[p.level]}</span>
    <span class="dash-level-txt"><b>${esc(LEVEL_NAMES[p.level])}</b>
    <span>${esc(detalle)}</span></span>
    <span class="material-symbols-outlined dash-level-go">chevron_right</span>`;
}

/**
 * La tarjeta de primeros pasos (UX-2). Solo una db esencialmente nueva la
 * merece: sin sesiones de fuerza NI running. Un veterano con 2/7 dominios
 * medidos no vuelve a verla, aunque su perfil siga provisional — la condición
 * es el historial vacío, no el perfil incompleto.
 */
const STARTER_KEY = 'areteStarterDismissed';

export function isStarterDismissed() {
  try {
    return JSON.parse(localStorage.getItem(STARTER_KEY)) === true;
  } catch {
    return false;
  }
}

export function dismissStarter() {
  try { localStorage.setItem(STARTER_KEY, JSON.stringify(true)); } catch {}
}

const starterSteps = (db) => [
  { label: 'Registra tu peso corporal', tab: 'secBody', done: (db.bodyLogs || []).length > 0 },
  { label: 'Haz tu primer test', tab: 'secProfile', done: (db.domainTests || []).length > 0 },
  { label: 'Registra tu primera sesión', tab: 'secTrain', done: db.workouts.length > 0 },
];

export function shouldShowStarter(db) {
  if (db.workouts.length || (db.runningLogs || []).length) return false;
  if (isStarterDismissed()) return false;
  if (!computeProfile(db).provisional) return false;
  return starterSteps(db).some(s => !s.done);
}

function renderStarter(db) {
  const $el = document.getElementById('dashStarter');
  if (!$el) return;
  if (!shouldShowStarter(db)) {
    $el.innerHTML = '';
    return;
  }
  const paso = (s, i) => `
    <li class="${s.done ? 'done' : ''}">
      <button type="button" data-starter-tab="${s.tab}">
        <span class="material-symbols-outlined" aria-hidden="true">${s.done ? 'check_circle' : 'radio_button_unchecked'}</span>
        ${esc(s.label)}
      </button>
    </li>`;
  $el.innerHTML = `<div class="dash-card dash-starter" role="region" aria-label="Primeros pasos">
    <div class="dash-starter-head">
      <span class="dash-starter-title">Empieza por aquí</span>
      <a class="dash-starter-guide" href="/ayuda/tutoriales/tu-primer-dia/">Guía</a>
      <button type="button" class="dash-starter-dismiss" data-starter-dismiss>Ocultar</button>
    </div>
    <ol class="dash-starter-steps">${starterSteps(db).map(paso).join('')}</ol>
  </div>`;
}

// ── Programación de hoy (D4a) ───────────────────────────────────────────────
// Qué toca hoy por plan, con atajo directo a Entrenar, más lo atrasado y las
// pendientes acumuladas de la cola. La lógica vive en schedule.js; aquí solo
// se pinta y se navega.

// La db del último render: los listeners van montados una vez sobre el
// contenedor estático (renderDashboard reescribe el innerHTML en cada visita)
// y leen la db corriente al hacer clic.
let _schedDb = null;
let _schedBound = false;

const ICONO_PLAN = { [PLAN_STRENGTH]: 'fitness_center', [PLAN_RUNNING]: 'directions_run' };

// F3: el hint de defaults se descarta una vez y no vuelve (hasta que se
// borre el flag). Misma convención de clave que el resto del dashboard.
const SCHED_HINT_KEY = 'areteSchedHintDismissed';
const DIAS_CORTOS = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];
const NOMBRE_PLAN = { [PLAN_STRENGTH]: 'fuerza', [PLAN_RUNNING]: 'running' };

const NOMBRE_VISIBLE = { [PLAN_STRENGTH]: 'Fuerza', [PLAN_RUNNING]: 'Carrera' };

/** Fila de una sesión de hoy con su botón de arranque directo (F1). */
function filaSched(e) {
  return `<div class="dash-sched-row">
    <span class="material-symbols-outlined dash-act-icon" aria-hidden="true">${ICONO_PLAN[e.plan]}</span>
    <span class="dash-sched-name">${esc(e.session)}</span>
    <button type="button" class="btn btn--secondary btn--sm" data-sched-start="${e.plan}" data-sched-session="${esc(e.session)}">Empezar</button>
  </div>`;
}

/** Fila atrasada (N1): mismo arranque honesto, con la marca de lo que venció. */
function filaAtrasada(e) {
  return `<div class="dash-sched-row dash-sched-row--atrasada">
    <span class="material-symbols-outlined dash-act-icon" aria-hidden="true">${ICONO_PLAN[e.plan]}</span>
    <span class="dash-sched-name">${esc(e.session)}</span>
    <span class="dash-sched-tag">atrasada</span>
    <button type="button" class="btn btn--secondary btn--sm" data-sched-start="${e.plan}" data-sched-session="${esc(e.session)}">Empezar</button>
  </div>`;
}

/** Cabecera de grupo por plan (N1): icono de dominio + nombre del plan. */
function cabeceraGrupo(plan) {
  return `<div class="dash-sched-grupo-head">
    <span class="material-symbols-outlined" aria-hidden="true">${ICONO_PLAN[plan]}</span>
    ${NOMBRE_VISIBLE[plan]}
  </div>`;
}

/**
 * Bloque de atrasadas (N1/N3): las acumuladas van después de las de hoy, con
 * su propio grupo y botones honestos. La línea-cabecera enlaza al calendario
 * (N3) cuando existe la sección: los días perdidos ya se marcan ahí (F4), así
 * que el enlace es la affordance, no el texto.
 */
function bloqueAtrasadas(atrasadas) {
  if (!atrasadas.length) return '';
  const texto = atrasadas.length === 1 ? '1 sesión atrasada' : `${atrasadas.length} sesiones atrasadas`;
  const hayCalendario = Boolean(document.getElementById('calFold'));
  const linea = hayCalendario
    ? `<button type="button" class="dash-sched-overdue dash-sched-overdue-link" data-sched-calendar>${texto} — se re-acomodan solas</button>`
    : `<div class="dash-sched-overdue">${texto} — se re-acomodan solas</div>`;
  return `<div class="dash-sched-grupo">${linea}${atrasadas.map(filaAtrasada).join('')}</div>`;
}

/** "vie 13 ago" a partir de 'YYYY-MM-DD', para la próxima sesión del descanso. */
function fechaCorta(dateStr) {
  const d = new Date(dateStr + 'T12:00:00');
  // DIAS_CORTOS es ISO (1=lun); getDay() es 0=dom.
  const dia = DIAS_CORTOS[(d.getDay() + 6) % 7];
  return `${dia} ${d.getDate()} ${d.toLocaleDateString('es', { month: 'short' })}`;
}

/** N6: el modelo en una línea, con puerta a Ajustes, en descanso y todo hecho. */
function lineaModelo() {
  return `<div class="dash-sched-modelo">Si se te cae un día, la sesión pasa al siguiente día que entrenas.
    <button type="button" class="dash-sched-hint-link" data-sched-settings>Ajustes</button></div>`;
}

/** N1b: descanso con la próxima sesión calculada del plan (scheduleAll). */
function estadoDescanso(db) {
  // Invariante fijado por review: schedulePlan solo proyecta hacia adelante
  // desde ref, así que aquí no puede aparecer una fecha pasada. El filtro es
  // explícito para que "próxima" nunca muestre algo vencido.
  const hoy = today();
  const proxima = scheduleAll(db, new Date()).find(e => e.date > hoy);
  const detalle = proxima
    ? `Descanso — próxima: ${esc(proxima.session)}, ${fechaCorta(proxima.date)}`
    : 'Hoy toca descanso';
  return `<div class="dash-sched-note">${detalle}</div>${lineaModelo()}`;
}

/** N1c: cola vacía para los dos planes y hay sesiones hechas → plan completado. */
function estadoCompletado() {
  return `<div class="dash-sched-note dash-sched-done"><span class="material-symbols-outlined" aria-hidden="true">task_alt</span> Plan completado</div>${lineaModelo()}`;
}

/**
 * Pie de la tarjeta (N2): CTAs etiquetados con contexto, degradación de los
 * botones genéricos Fuerza/Running que antes competían con la tarjeta.
 * Reusan la misma navegación a Entrenar que los botones de arranque.
 */
function pieTarjeta(db) {
  const links = [];
  const prog = getProgramById(db.program || 'arete');
  if (prog) {
    const roman = ROMAN_FASE[db.phase - 1] || db.phase || '?';
    links.push(`<button type="button" class="dash-sched-pie-link" data-sched-train="${PLAN_STRENGTH}">Fuerza · ${esc(prog._meta?.name || db.program)} Fase ${roman}</button>`);
  }
  const run = getRunningProgram(db.runningProgram || '');
  if (run) {
    links.push(`<button type="button" class="dash-sched-pie-link" data-sched-train="${PLAN_RUNNING}">Carrera · ${esc(run._meta?.name || db.runningProgram)} Semana ${db.runningWeek || 1}</button>`);
  }
  return links.length ? `<div class="dash-sched-pie">${links.join('')}</div>` : '';
}

/**
 * Línea de contexto del plan activo (F2): qué se está siguiendo ahora mismo,
 * leído de la db — "Areté · Fase II — 5K · Semana 3". Sin ella, la tarjeta
 * anuncia sesiones sin decir de qué plan vienen.
 */
function lineaContexto(db) {
  const partes = [];
  const prog = getProgramById(db.program || 'arete');
  if (prog) {
    const roman = ROMAN_FASE[db.phase - 1] || db.phase || '?';
    // En qué punto del bloque: «semana 2 de 6 · descarga en 5» (js/plan.js).
    const st = planStatus(db);
    const bloque = !st ? ''
      : st.kind === 'descarga' ? ' · semana de descarga'
      : ` · semana ${st.week} de ${st.weeks}${st.deloadIn ? ` · descarga en ${st.deloadIn}` : ''}`;
    partes.push(`${prog._meta?.name || db.program} · Fase ${roman}${bloque}`);
  }
  const run = getRunningProgram(db.runningProgram || '');
  if (run) partes.push(`${run._meta?.name || db.runningProgram} · Semana ${db.runningWeek || 1}`);
  return partes.join(' — ');
}

/**
 * Interferencia de hoy o mañana (plan híbrido, paso 3): pierna pesada junto a
 * series o tirada larga. Solo lo inmediato —lo de dentro de cinco días se ve en
 * Ajustes— y con la puerta a cambiar los días. Avisa; no mueve nada.
 */
function hintInterferencia(db) {
  const hoy = today();
  const manana = (() => { const d = new Date(); d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); })();
  const c = weekConflicts(db).find(x => [hoy, manana].includes(x.date) || [hoy, manana].includes(x.runDate));
  if (!c) return '';
  const titulo = c.kind === 'mismo' ? 'Pierna pesada y carrera el mismo día' : 'Pierna pesada y carrera en días seguidos';
  return `<div class="dash-alert">
    <div class="dash-alert-title">${titulo}</div>
    <p class="dash-alert-text">${esc(c.text)}</p>
    ${etiquetaFuente(c.fuente)}
    <div class="dash-alert-actions"><button type="button" class="btn btn--ghost btn--sm" data-sched-settings>Cambiar días</button></div>
  </div>`;
}

/** Evidencia o criterio de coach: el atleta tiene que poder distinguir lo probado de lo opinado. */
function etiquetaFuente(fuente) {
  return fuente === 'evidencia'
    ? '<span class="evidence-tag evidence-tag--evidencia">Evidencia</span>'
    : '<span class="evidence-tag">Criterio de coach</span>';
}

/**
 * VFC de esta mañana (js/hrv.js, medida con Areté Run). Solo si hay medición de hoy. Avisa,
 * no cambia la sesión: con la VFC por debajo de la semana, propone ir suave.
 */
function hintVfc(db) {
  const b = hrvBaseline(db.hrvLogs, today());
  if (!b) return '';
  const ms = `${Math.round(b.hoy.rmssd)} ms`;
  if (b.estado === 'estimacion') {
    return `<div class="dash-sched-hint">VFC de hoy: ${ms}. Estimación: faltan ${7 - b.n} mañanas para tener tu línea base.</div>`;
  }
  const media = `${Math.round(Math.exp(b.media))} ms`;
  const que = { baja: `por debajo de tu semana (${media}). Hoy, mejor suave o descanso.`,
    normal: `dentro de tu semana (${media}).`, alta: `por encima de tu semana (${media}).` }[b.estado];
  return `<div class="dash-sched-hint">VFC de hoy: ${ms}, ${que}</div>`;
}

/**
 * Tirada pico (js/run-spike.js): la carrera de hoy o mañana pasa en más de un 10 % de la
 * más larga del último mes. Propone recortarla al +10 %; aceptarlo cambia los segmentos de
 * esa sesión (js/ui/run-caps.js) y se deshace con un toque. «Mantener» calla el aviso.
 */
function hintTiradaPico(db) {
  if (!db.runningProgram) return '';
  const hoy = today();
  const e = scheduleAll(db, new Date(), { horizonDays: 1 }).find(x => x.plan === PLAN_RUNNING);
  if (!e) return '';
  const week = db.runningWeek || 1;
  const cap = runCap(db, week, e.session);
  const spike = runSpike(db, planRunSegments(db, week, e.session, { cap: false }) || []);
  if (!spike || (cap && cap.mantener)) return '';
  const cuando = e.date === hoy ? 'de hoy' : 'de mañana';
  const sesion = esc(e.session);
  if (cap) {
    return `<div class="dash-sched-hint">«${sesion}» recortada a ${esc(fmtVolumen(cap.tope, cap.unidad))} por el salto sobre tu carrera más larga del mes.
      <button type="button" class="dash-sched-hint-link" data-run-cap="quitar" data-session="${sesion}">Deshacer</button>
    </div>`;
  }
  const que = spike.unidad === 'km' ? 'la más larga' : 'la más larga en duración';
  return `<div class="dash-alert dash-alert--warn">
    <div class="dash-alert-title">«${sesion}» ${cuando}: más larga que nada este mes</div>
    <p class="dash-alert-text">Son ${esc(fmtVolumen(spike.plan, spike.unidad))}, un ${spike.pct} % más que ${que} de los últimos 30 días (${esc(fmtVolumen(spike.maxima, spike.unidad))}). Lo que más se asocia a lesión es ese salto en una sola salida, no el volumen de la semana.</p>
    ${etiquetaFuente('evidencia')}
    <div class="dash-alert-actions">
      <button type="button" class="btn btn--sm" data-run-cap="recortar" data-session="${sesion}" data-unidad="${spike.unidad}" data-tope="${spike.tope}">Dejarla en ${esc(fmtVolumen(spike.tope, spike.unidad))}</button>
      <button type="button" class="btn btn--ghost btn--sm" data-run-cap="mantener" data-session="${sesion}">Mantener</button>
    </div>
  </div>`;
}

/**
 * Carga de carrera de la semana contra la media de cuatro: un dato, no una alarma. Solo se
 * dice cuando el cambio es grande (±25 %) y hay historia con la que comparar.
 */
function hintCargaSemana(db) {
  const d = runLoadDelta(db);
  if (d.pct == null || d.media < 30 || Math.abs(d.pct) < 25) return '';
  const mas = d.pct > 0;
  return `<div class="dash-sched-hint dash-sched-hint--stack">
    <span>Esta semana corres un ${Math.abs(d.pct)} % ${mas ? 'más' : 'menos'} que tu media de las últimas 4 semanas.</span>
    ${mas ? '<span class="dash-sched-hint-note">Es un dato, no una alarma: ese cociente no predice lesiones. Lo que vigilamos es la tirada más larga.</span>' : ''}
  </div>`;
}

/**
 * Fase completada: si el atleta ya terminó un ciclo entero de la fase y el
 * programa tiene otra detrás, se le dice — avisar, nunca bloquear. Seguir en la
 * misma fase es legítimo (empieza otro ciclo); cambiar es un toque.
 */
function hintFaseSiguiente(db) {
  const st = planStatus(db);
  if (!st || st.cycle < 2 || !st.next || st.done > 0) return '';
  return `<div class="dash-sched-hint">Has completado «${esc(st.name)}». La siguiente fase es «${esc(st.next.name)}».
    <button type="button" class="dash-sched-hint-link" data-plan-sheet>Cambiar de fase</button>
  </div>`;
}

/**
 * Hint de anclas de fábrica (F3): visible solo mientras algún plan use los
 * defaults por falta de config (un `anchors: []` explícito es una decisión,
 * no un olvido). Descartable; el estado vive en localStorage.
 */
function hintDefaults(db) {
  // Guarda de entorno: en WebView restringidos o SSR localStorage puede no
  // existir o lanzar; sin el hint el dashboard sigue sirviendo su contenido.
  let dismissed = null;
  try { dismissed = localStorage.getItem(SCHED_HINT_KEY); } catch {}
  if (dismissed === '1') return '';
  const defaults = usesDefaultAnchors(db);
  const cfg = getScheduleConfig(db);
  const partes = [PLAN_STRENGTH, PLAN_RUNNING]
    .filter(plan => defaults[plan] && cfg[plan].anchors.length)
    .map(plan => `${NOMBRE_PLAN[plan]} ${cfg[plan].anchors.map(a => DIAS_CORTOS[a - 1]).join('·')}`);
  if (!partes.length) return '';
  return `<div class="dash-sched-hint">Estamos usando los días de siempre (${esc(partes.join(' · '))}).
    <button type="button" class="dash-sched-hint-link" data-sched-settings>Cámbialos en Ajustes</button>
    <button type="button" class="dash-sched-hint-dismiss" data-sched-hint-dismiss aria-label="Descartar aviso">×</button>
  </div>`;
}

/**
 * Runs GPS fantasma (F4): carreras de esta semana guardadas sin nombre de
 * sesión no consumen cola, así que la sesión sigue apareciendo pendiente.
 * El hint lo explica y lleva a donde se puede asignar.
 */
function hintRunsFantasma(db) {
  const hayPendientes = pendingCount(db)[PLAN_RUNNING] > 0;
  const desde = getWeekStart();
  const corrioSinSesion = (db.runningLogs || []).some(l =>
    !l.session && new Date((l.date || '') + 'T12:00:00') >= desde);
  if (!hayPendientes || !corrioSinSesion) return '';
  return `<div class="dash-sched-ghost">¿Corriste y no se registró la sesión? Asignala desde tus carreras
    <button type="button" class="dash-sched-hint-link" data-sched-ghost>Ir a carreras</button>
  </div>`;
}

function renderSchedule(db) {
  const $el = document.getElementById('dashSchedule');
  if (!$el) return;
  _schedDb = db;

  // (d) Sin anclas configuradas (feature apagada) el estado es otro: en vez de
  // callar, se ofrece la puerta de entrada a Ajustes.
  const cfg = getScheduleConfig(db);
  if (!cfg.arete.anchors.length && !cfg.running.anchors.length) {
    $el.innerHTML = `<div class="dash-card dash-sched-card dash-sched-empty">
      <div class="dash-card-label">Programación semanal</div>
      <p class="dash-sched-note">Organiza tu semana: elige en qué días entrenas y las sesiones se reparten solas.</p>
      <button type="button" class="btn btn--secondary btn--sm" data-sched-settings>Configurar en Ajustes</button>
    </div>`;
    return;
  }

  const hoy = today();
  const deHoy = scheduleDay(db, hoy, new Date());
  // Atrasadas solo desde TU primer entreno de ese plan. La ventana mira 14 días
  // atrás sin preguntar cuándo empezaste: a quien abre la app por primera vez le
  // presenta seis sesiones de deuda que no ha contraído, y el plan entero lee
  // como una factura. Lo pendiente sí se dice: es la cola, no una falta.
  const primerDia = (plan) => {
    const fechas = (plan === PLAN_RUNNING ? (db.runningLogs || []) : db.workouts)
      .map(x => x.date).filter(Boolean).sort();
    return fechas[0] || null;
  };
  const atrasadas = scheduleOverdue(db).filter(e => {
    const desde = primerDia(e.plan);
    return desde != null && e.date >= desde;
  });
  const pendientes = pendingCount(db);
  const totalPend = pendientes[PLAN_STRENGTH] + pendientes[PLAN_RUNNING];

  // N1: la tarjeta responde en orden de prioridad. Primero las sesiones de
  // hoy, agrupadas por plan con su cabecera; sin nada para hoy, descanso con
  // la próxima; y sin cola ni atrasadas, el plan está completado. Si además
  // no hay sesiones hechas del plan activo no hay "completado" que mostrar:
  // es un atleta sin contenido en su fase/semana y la tarjeta calla (como
  // siempre hizo) en vez de felicitar a quien recién abre la app.
  let cuerpo = null;
  if (deHoy.length) {
    cuerpo = [PLAN_STRENGTH, PLAN_RUNNING]
      .map(plan => ({ plan, items: deHoy.filter(e => e.plan === plan) }))
      .filter(g => g.items.length)
      .map(g => `<div class="dash-sched-grupo">${cabeceraGrupo(g.plan)}${g.items.map(filaSched).join('')}</div>`)
      .join('');
  } else if (totalPend) {
    cuerpo = estadoDescanso(db);
  } else {
    const hizoFuerza = db.workouts.some(w => (w.program || 'arete') === (db.program || 'arete'));
    const hizoRunning = (db.runningLogs || []).some(l => (l.program || '') === (db.runningProgram || ''));
    if (hizoFuerza || hizoRunning) cuerpo = estadoCompletado();
  }

  // Configurado pero sin nada que decir (sin plan activo): no ensuciamos el
  // dashboard con una tarjeta vacía.
  if (!cuerpo) {
    $el.innerHTML = '';
    return;
  }

  const atraso = bloqueAtrasadas(atrasadas);
  const pend = totalPend ? `<div class="dash-sched-pending">${totalPend} pendiente${totalPend > 1 ? 's' : ''} en cola</div>` : '';
  const contexto = lineaContexto(db);

  $el.innerHTML = `<div class="dash-card dash-sched-card">
    <div class="dash-sched-head">
      <div class="dash-card-label">Toca hoy</div>
      ${contexto ? `<div class="dash-sched-context">${esc(contexto)}</div>` : ''}
    </div>
    ${cuerpo}${atraso}${pend}${proposalsAlertHtml(db)}${comebackHtml(db)}${hintVfc(db)}${hintTiradaPico(db)}${hintInterferencia(db)}${hintCargaSemana(db)}${hintFaseSiguiente(db)}${hintRunsFantasma(db)}${hintDefaults(db)}${pieTarjeta(db)}
  </div>`;
}

async function onScheduleClick(e) {
  if (!_schedDb) return;
  if (e.target.closest('[data-proposals-open]')) {
    // Con el hash ya puesto no hay hashchange: se vacía primero.
    if (location.hash === '#entrenar/plan') history.replaceState(null, '', location.pathname + location.search);
    location.hash = '#entrenar/plan';
    return;
  }
  const vuelta = e.target.closest('[data-comeback]');
  if (vuelta) {
    const db = _schedDb;
    const antes = db.runningWeek || 1;
    dismissComeback(db);
    if (vuelta.dataset.comeback === 'repetir' && antes > 1) {
      db.runningWeek = antes - 1;
      saveDB(db);
      toast(`Vuelves por la semana ${antes - 1}.`, 'success', { action: 'Deshacer', onAction: () => { db.runningWeek = antes; saveDB(db); renderSchedule(db); } });
    }
    renderSchedule(db);
    return;
  }
  const cap = e.target.closest('[data-run-cap]');
  if (cap) {
    const db = _schedDb;
    const week = db.runningWeek || 1;
    const name = cap.dataset.session;
    const accion = cap.dataset.runCap;
    if (accion === 'recortar') {
      setRunCap(db, week, name, { unidad: cap.dataset.unidad, tope: Number(cap.dataset.tope) });
      toast(`«${name}» recortada.`, 'success', { action: 'Deshacer', onAction: () => { setRunCap(db, week, name, null); renderSchedule(db); } });
    } else if (accion === 'mantener') {
      setRunCap(db, week, name, { mantener: true });
    } else {
      setRunCap(db, week, name, null);
    }
    renderSchedule(db);
    return;
  }
  const start = e.target.closest('[data-sched-start]');
  if (start) {
    const db = _schedDb;
    const session = start.dataset.schedSession;
    const nav = await import('./nav.js');
    const irAEntrenar = (modo) => {
      nav.switchTrainMode(modo, db);
      const trainBtn = document.querySelector('nav button[data-sec="secTrain"]');
      if (trainBtn) nav.switchTab(trainBtn, db);
    };
    if (start.dataset.schedStart === PLAN_RUNNING) {
      // Areté Run (vista previa): la sesión resuelta se va a la app nativa, que
      // graba con el GPS en primer plano; el navegador lo estrangula en segundo plano.
      let conApp = false;
      try { conApp = localStorage.getItem('areteRunPreview') === '1'; } catch { /* sin almacenamiento */ }
      if (conApp) { const handoff = await import('./run-handoff-ui.js'); await handoff.openInRunApp(db, session, today()); return; }
      // F1: la sesión exacta de hoy, por la misma ruta que "Iniciar esta
      // sesión" del plan de running (segmentos guiados + atribución).
      irAEntrenar('run');
      const running = await import('./running.js');
      running.startPlanSessionFromName(db, session);
    } else {
      // F1: requestStartSession preselecciona la sesión anunciada y avisa si
      // hay un entreno a medias, en vez de caer en la rotación implícita.
      const training = await import('./training.js');
      training.requestStartSession(db, session, db.phase, { onStarted: () => irAEntrenar('str') });
    }
    return;
  }
  if (e.target.closest('[data-plan-sheet]')) {
    const sheet = await import('./plan-sheet.js');
    sheet.openPlanSheet(_schedDb);
    return;
  }
  if (e.target.closest('[data-sched-hint-dismiss]')) {
    // F3: descartar el hint de defaults no toca la config, solo el aviso.
    try { localStorage.setItem(SCHED_HINT_KEY, '1'); } catch {}
    renderSchedule(_schedDb);
    return;
  }
  if (e.target.closest('[data-sched-ghost]')) {
    const nav = await import('./nav.js');
    nav.switchTrainMode('run', _schedDb);
    const trainBtn = document.querySelector('nav button[data-sec="secTrain"]');
    if (trainBtn) nav.switchTab(trainBtn, _schedDb);
    return;
  }
  // N2: el pie lleva a Entrenar en el modo del plan correspondiente, por la
  // misma ruta que los botones de arranque.
  const pie = e.target.closest('[data-sched-train]');
  if (pie) {
    const nav = await import('./nav.js');
    nav.switchTrainMode(pie.dataset.schedTrain === PLAN_RUNNING ? 'run' : 'str', _schedDb);
    const trainBtn = document.querySelector('nav button[data-sec="secTrain"]');
    if (trainBtn) nav.switchTab(trainBtn, _schedDb);
    return;
  }
  // N3: la línea de atrasadas navega al calendario, donde los días perdidos
  // ya están marcados. El calendario vive en Entrenar → Fuerza → Historial,
  // dentro de un <details> plegado: se cambia de pestaña y se abre.
  if (e.target.closest('[data-sched-calendar]')) {
    const cal = document.getElementById('calFold');
    if (cal) {
      try {
        const nav = await import('./nav.js');
        nav.switchStrTab('strHistory', _schedDb);
        // Solo se abre el plegado si la navegación no falló: sin esto, un
        // fallo de switchStrTab dejaría un rejection sin manejar.
        cal.setAttribute('open', '');
      } catch {}
    }
    return;
  }
  if (e.target.closest('[data-sched-settings]')) {
    const nav = await import('./nav.js');
    const settings = await import('./settings.js');
    const setBtn = document.querySelector('nav button[data-sec="secSettings"]');
    if (setBtn) nav.switchTab(setBtn, _schedDb);
    settings.openSettingsPage('setSchedule');
  }
}

function bindScheduleActions() {
  if (_schedBound) return;
  const $el = document.getElementById('dashSchedule');
  if (!$el) return;
  _schedBound = true;
  $el.addEventListener('click', onScheduleClick);
}

export function renderDashboard(db) {
  renderLevel(db);
  maybeCelebrateLevelUp(db);
  renderStarter(db);
  bindScheduleActions();
  renderSchedule(db);
  const weekStart = getWeekStart();
  const weekWorkouts = db.workouts.filter(w => new Date(w.date + 'T12:00:00') >= weekStart);

  // Qué se pinta del resumen semanal. Un atleta nuevo no necesita cuatro anillos
  // a cero —ya tiene delante los primeros pasos— y quien solo entrena fuerza no
  // necesita dos tarjetas de kilómetros que siempre dirán 0. Una raya a cero no
  // informa de nada; un 0 sobre una disciplina que sí practicas, sí: dice que
  // esta semana no has ido.
  const hasStrength = db.workouts.length > 0;
  const hasRunning = (db.runningLogs || []).length > 0;
  showCard('dashVolume', hasStrength);
  showCard('dashSessions', hasStrength);
  showCard('dashRunKm', hasRunning);
  showCard('dashRunSessions', hasRunning);
  const weekSection = document.getElementById('dashWeek');
  const weekTitle = document.getElementById('dashWeekTitle');
  if (weekSection) weekSection.hidden = !(hasStrength || hasRunning);
  if (weekTitle) weekTitle.hidden = !(hasStrength || hasRunning);

  // Volume: total kg lifted this week
  let totalKg = 0;
  for (const w of weekWorkouts) {
    for (const ex of w.exercises) {
      for (const s of ex.sets) {
        const kg = parseFloat(s.kg) || 0;
        const reps = parseInt(s.reps) || 0;
        totalKg += kg * reps;
      }
    }
  }

  const volumeGoal = 50000; // 50 tons weekly goal
  const volumeEl = document.getElementById('dashVolumeValue');
  if (volumeEl) volumeEl.textContent = totalKg >= 1000 ? `${(totalKg / 1000).toFixed(1)}t` : `${Math.round(totalKg)} kg`;
  setRing('dashVolumeRing', totalKg / volumeGoal);

  // Sessions this week
  const sessionCount = weekWorkouts.length;
  const sessionGoal = 4;
  const sessionsEl = document.getElementById('dashSessionsValue');
  if (sessionsEl) sessionsEl.textContent = `${sessionCount}/${sessionGoal}`;
  setRing('dashSessionsRing', sessionCount / sessionGoal);

  // Running metrics
  const weekRuns = (db.runningLogs || []).filter(r => new Date(r.date + 'T12:00:00') >= weekStart);
  const runWeekKm = weekRuns.reduce((sum, r) => sum + (parseFloat(r.distance) || 0), 0);
  const runGoalKm = db.runningGoal?.target || 20;
  const runKmEl = document.getElementById('dashRunKmValue');
  if (runKmEl) runKmEl.textContent = `${runWeekKm.toFixed(1)} km`;
  setRing('dashRunKmRing', runWeekKm / runGoalKm);

  const runSessionCount = weekRuns.length;
  const runSessionGoal = 3;
  const runSessionsEl = document.getElementById('dashRunSessionsValue');
  if (runSessionsEl) runSessionsEl.textContent = `${runSessionCount}/${runSessionGoal}`;
  setRing('dashRunSessionsRing', runSessionCount / runSessionGoal);

  // Streak
  const streak = calcStreak(db.workouts, db.runningLogs);
  const streakEl = document.getElementById('dashStreakValue');
  const streakSub = document.getElementById('dashStreakSub');
  if (streakEl) streakEl.textContent = `${streak} ${streak === 1 ? 'día' : 'días'}`;
  if (streakSub) streakSub.textContent = streak === 0 ? 'Empieza hoy' : streak >= 7 ? 'Imparable' : 'Sigue así';

  // Greeting based on time
  const hour = new Date().getHours();
  const greetEl = document.getElementById('dashGreeting');
  if (greetEl) {
    const greeting = hour < 12 ? 'Buenos días' : hour < 18 ? 'Buenas tardes' : 'Buenas noches';
    greetEl.textContent = greeting;
  }

  // Recent activity (last 5 — workouts + runs unified)
  const allActivity = [
    ...db.workouts.map(w => ({ ...w, _type: 'strength' })),
    ...(db.runningLogs || []).map(r => ({ ...r, _type: 'running' })),
  ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);

  const listEl = document.getElementById('dashActivityList');
  if (!listEl) return;

  if (!allActivity.length) {
    listEl.innerHTML = `<div class="dash-empty">Sin actividad aún
      <button type="button" class="btn btn--secondary btn--sm dash-empty-cta" id="dashEmptyStart">Empezar una sesión</button></div>`;
    return;
  }

  listEl.innerHTML = allActivity.map(item => {
    if (item._type === 'running') {
      const typeLabel = RUN_TYPE_META[item.type]?.label || 'Carrera';
      const dist = item.distance ? `${item.distance.toFixed(1)} km` : '';
      const pace = item.pace ? `${formatPace(item.pace)} /km` : '';
      const dur = item.duration ? formatRunDuration(item.duration) : '';
      return `<div class="dash-act-card dash-act-run">
        <div class="dash-act-name"><span class="material-symbols-outlined dash-act-icon">directions_run</span>${esc(typeLabel)}</div>
        <div class="dash-act-detail">${[dist, pace].filter(Boolean).join(' · ')}</div>
        <div class="dash-act-detail">${dur}</div>
        <div class="dash-act-time">${formatDate(item.date)}</div>
      </div>`;
    }
    const hasPR = item.prs && item.prs.length > 0;
    const topExercises = item.exercises.slice(0, 2).map(e => esc(e.name)).join(', ');
    const totalSets = item.exercises.reduce((sum, e) => sum + e.sets.length, 0);
    return `<div class="dash-act-card${hasPR ? ' has-pr' : ''}">
      ${hasPR ? '<div class="badge badge--accent dash-act-chip">Récord</div>' : ''}
      <div class="dash-act-name"><span class="material-symbols-outlined dash-act-icon">fitness_center</span>${esc(item.session)}</div>
      <div class="dash-act-detail">${topExercises}</div>
      <div class="dash-act-detail">${totalSets} series</div>
      <div class="dash-act-time">${formatDate(item.date)}</div>
    </div>`;
  }).join('');
}
