// La PWA recibe las carreras de Areté Run y le manda la sesión de hoy
// (docs/PLAN-ARETE-RUN.md · R0). El formato vive en js/run-handoff.js.
//
// - Vuelta: app.html#run=<paquete> (o un .json compartido, si no cabe en el
//   enlace). Se enseña la carrera con la sesión del plan a la que se asigna
//   (la que traiga, o la que toca) y se guarda como cualquier carrera:
//   runningLogs + la ruta en IndexedDB. Sin sesión del plan no cuenta para la
//   revisión semanal, la carga ni el avance de semana: por eso se propone.
// - Ida: «Empezar» de una carrera en Hoy abre /correr#s=<sesión resuelta>.
//   Hasta que Areté Run exista, solo con `?run-preview=1`.

import { saveDB } from '../data.js';
import { saveRunRoute, extractHeavyFields } from '../run-store.js';
import { getRunningPhases, getRunningProgramList, sameProgram } from '../programs.js';
import { buildQueue, PLAN_RUNNING } from '../schedule.js';
import { judgeRun } from '../week-review.js';
import { isRunDeloadWeek } from '../plan.js';
import { esc } from '../utils.js';
import { toast } from './toast.js';
import { track } from '../track.js';
import { getPaceZones, getHRZones, formatPace, formatRunDuration } from './running-helpers.js';
import { planRunSegments, runCap } from './run-caps.js';
import {
  decodePayload, encodePayload, validateRun, runToLog, zoneTimesFrom, findRunDuplicate,
  buildSessionPayload, readHash, RUN_PREFIX, RUN_APP_URL, SESSION_PREFIX,
} from '../run-handoff.js';
import { validateHrv, addHrv, HRV_PREFIX } from '../hrv.js';

// ── Vista previa ─────────────────────────────────────────

const PREVIEW_KEY = 'areteRunPreview';
try {
  const q = new URLSearchParams(location.search).get('run-preview');
  if (q === '1') localStorage.setItem(PREVIEW_KEY, '1');
  if (q === '0') localStorage.removeItem(PREVIEW_KEY);
} catch { /* sin localStorage: sin vista previa */ }

/** ¿«Empezar» abre Areté Run? Hasta publicar la app, solo en vista previa. */
export function runAppEnabled() {
  try { return localStorage.getItem(PREVIEW_KEY) === '1'; } catch { return false; }
}

// ── Ida ──────────────────────────────────────────────────

/** La sesión de hoy, resuelta para Areté Run (descarga y recorte ya aplicados). */
export function sessionPayload(db, name, date) {
  const week = db.runningWeek || 1;
  const segments = planRunSegments(db, week, name);
  if (!segments?.length) return null;
  const prog = getRunningProgramList().find(p => p.id === db.runningProgram);
  const cap = runCap(db, week, name);
  return buildSessionPayload({
    program: db.runningProgram || '',
    programName: prog?.name || '',
    week,
    weekName: getRunningPhases(db.runningProgram)?.[week]?.name || '',
    session: name,
    date,
    segments,
    paceZones: getPaceZones(db),
    hrZones: getHRZones(db),
    deload: isRunDeloadWeek(db),
    cap: cap && !cap.mantener ? { unidad: cap.unidad, tope: cap.tope } : null,
  });
}

/** Abre Areté Run con la sesión. Sin la app, /correr explica cómo tenerla. */
export async function openInRunApp(db, name, date) {
  const p = sessionPayload(db, name, date);
  if (!p) { toast('Esa sesión no está en tu semana de carrera', 'error'); return false; }
  location.href = `${RUN_APP_URL}${SESSION_PREFIX}${await encodePayload(p)}`;
  track('Areté Run abierto', {});
  return true;
}

// ── Vuelta ───────────────────────────────────────────────

/** Sesiones de la semana del plan a la que pertenece la carrera, y la propuesta. */
function opcionesSesion(db, run) {
  const mismoPlan = run.program && sameProgram(run.program, db.runningProgram || '');
  const week = mismoPlan && run.week ? run.week : (db.runningWeek || 1);
  const nombres = Object.keys(getRunningPhases(db.runningProgram || '')?.[week]?.sessions || {});
  const pendiente = week === (db.runningWeek || 1) ? buildQueue(db, PLAN_RUNNING)[0] : null;
  const propuesta = nombres.includes(run.session) ? run.session : (pendiente && nombres.includes(pendiente) ? pendiente : '');
  return { week, nombres, propuesta };
}

let pendiente = null;   // { run, week }

function resumen(run) {
  const partes = [];
  if (run.distance) partes.push(`${run.distance.toFixed(2).replace('.', ',')} km`);
  if (run.duration) partes.push(formatRunDuration(run.duration));
  if (run.pace) partes.push(`${formatPace(run.pace)} /km`);
  if (run.hr) partes.push(`${run.hr} ppm`);
  const series = run.laps.filter(l => l.kind === 'work').length;
  if (series) partes.push(`${series} series`);
  const fecha = new Date(run.date + 'T12:00:00').toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' });
  return `${fecha} · ${partes.join(' · ')}`;
}

/** Enseña la carrera recibida para asignarla y guardarla. */
export function showIncomingRun(db, run) {
  const $m = document.getElementById('runHandoffModal');
  if (!$m) return;
  const { week, nombres, propuesta } = opcionesSesion(db, run);
  pendiente = { run, week };
  document.getElementById('runHandoffSummary').textContent = resumen(run);
  const dup = findRunDuplicate(db.runningLogs, run);
  const $dup = document.getElementById('runHandoffDup');
  $dup.hidden = !dup;
  $dup.textContent = dup ? `Ya tienes una carrera de ese día de ${(dup.distance || 0).toFixed(2).replace('.', ',')} km. Si es la misma, descártala.` : '';
  const $sel = document.getElementById('runHandoffSession');
  $sel.innerHTML = nombres.map(n => `<option value="${esc(n)}"${n === propuesta ? ' selected' : ''}>${esc(n)}</option>`).join('')
    + `<option value=""${propuesta ? '' : ' selected'}>Ninguna (carrera libre)</option>`;
  document.getElementById('runHandoffHint').textContent = run.session && run.session !== propuesta
    ? `Areté Run la grabó como «${run.session}», que no está en tu semana ${week}.`
    : 'Con su sesión cuenta para la revisión semanal y para pasar de semana.';
  $m.classList.add('open');
  document.getElementById('runHandoffSave').focus();
}

async function guardar(db) {
  if (!pendiente) return;
  const { run, week } = pendiente;
  pendiente = null;
  document.getElementById('runHandoffModal').classList.remove('open');
  const session = document.getElementById('runHandoffSession').value;
  const { inferRunType, announceRunWeekAdvance } = await import('./running-plan.js');
  const segs = session ? getRunningPhases(db.runningProgram || '')?.[week]?.sessions?.[session] : null;
  const log = runToLog(run, {
    id: Date.now(),
    program: session ? (db.runningProgram || '') : (run.program || db.runningProgram || ''),
    week: session ? week : (run.week || db.runningWeek || 0),
    session,
    type: segs ? inferRunType(segs) : 'libre',
    zoneTimes: zoneTimesFrom(run.hr5s, getHRZones(db)),
  });
  if (!Array.isArray(db.runningLogs)) db.runningLogs = [];
  db.runningLogs.push(log);
  const heavy = extractHeavyFields(log);
  if (heavy) saveRunRoute(log.id, heavy);
  saveDB(db);
  track('Carrera de Areté Run', { series: run.laps.filter(l => l.kind === 'work').length > 0 ? 'sí' : 'no' });

  const running = await import('./running.js');
  running.checkAndNotifyPRs?.(db, log);
  const j = session ? judgeRun(db, log) : null;
  toast(j ? `«${session}»: ${j.estado}${j.detalle ? ` · ${j.detalle}` : ''}` : `Guardada: ${log.distance.toFixed(2)} km`, j?.estado === 'parcial' ? 'info' : 'success');
  announceRunWeekAdvance(db, () => running.refreshRunning(db));
  running.refreshRunning(db);
  window.dispatchEvent(new CustomEvent('arete:programs-changed'));
}

/** Un paquete ya decodificado (del enlace o del .json compartido). */
export function receiveRunObject(db, obj) {
  const r = validateRun(obj);
  if (r.error) { toast(r.error, 'error'); return false; }
  showIncomingRun(db, r.run);
  return true;
}

/** Lee `#run=` si lo hay y limpia el fragmento. Devuelve el paquete crudo o null. */
export function takeRunHash() {
  const raw = readHash(location.hash, RUN_PREFIX);
  if (raw) history.replaceState(null, '', location.pathname + location.search);
  return raw;
}

export async function receiveRunHash(db, raw) {
  if (!raw) return false;
  try {
    return receiveRunObject(db, await decodePayload(raw));
  } catch {
    toast('No he podido leer la carrera del enlace. Compártela desde Areté Run como fichero.', 'error');
    return false;
  }
}

/** La carrera que dejó el service worker al compartir un fichero (share_target). */
export async function receiveSharedFile(db) {
  let texto = null, nombre = '';
  try {
    const cache = await caches.open('arete-compartido');
    const res = await cache.match('ultimo');
    if (!res) return false;
    nombre = res.headers.get('x-nombre') || '';
    texto = await res.text();
    await cache.delete('ultimo');
  } catch { return false; }
  if (/\.(gpx|tcx)$/i.test(nombre)) {
    const running = await import('./running.js');
    return running.importActivityText(db, texto, nombre);
  }
  try {
    return receiveRunObject(db, JSON.parse(texto));
  } catch {
    toast('El fichero compartido no es una carrera de Areté Run, ni GPX ni TCX.', 'error');
    return false;
  }
}

// ── VFC por la mañana (R5) ───────────────────────────────

/** Lee `#hrv=` si lo hay y limpia el fragmento. */
export function takeHrvHash() {
  const raw = readHash(location.hash, HRV_PREFIX);
  if (raw) history.replaceState(null, '', location.pathname + location.search);
  return raw;
}

const ESTADO_HRV = {
  estimacion: n => `Medición guardada. Línea base: ${n} de 7 mañanas.`,
  baja: () => 'VFC por debajo de tu semana: hoy, mejor suave.',
  normal: () => 'VFC dentro de tu semana.',
  alta: () => 'VFC por encima de tu semana.',
};

export async function receiveHrvHash(db, raw) {
  if (!raw) return false;
  let obj;
  try { obj = await decodePayload(raw); } catch { toast('No he podido leer la medición del enlace.', 'error'); return false; }
  const r = validateHrv(obj);
  if (r.error) { toast(r.error, 'error'); return false; }
  const base = addHrv(db, r.hrv);
  saveDB(db);
  track('hrv_received');
  toast(ESTADO_HRV[base?.estado || 'estimacion'](base?.n ?? 0));
  window.dispatchEvent(new CustomEvent('arete:programs-changed'));
  return true;
}

export function initRunHandoff(db) {
  document.getElementById('runHandoffSave')?.addEventListener('click', () => guardar(db));
  const descartar = () => { pendiente = null; document.getElementById('runHandoffModal').classList.remove('open'); };
  document.getElementById('runHandoffDiscard')?.addEventListener('click', descartar);
  document.getElementById('runHandoffModal')?.addEventListener('click', e => { if (e.target.id === 'runHandoffModal') descartar(); });
  // Con la app ya abierta, un enlace nuevo solo cambia el fragmento.
  window.addEventListener('hashchange', () => {
    if (location.hash === '#run-file') { history.replaceState(null, '', location.pathname); receiveSharedFile(db); return; }
    const raw = takeRunHash();
    if (raw) { receiveRunHash(db, raw); return; }
    const hrv = takeHrvHash();
    if (hrv) receiveHrvHash(db, hrv);
  });
}
