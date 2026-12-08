// Metas con fecha y las fases de la temporada contadas hacia atrás desde la meta A
// (odd/tasks/planificacion.md · fase 2, D2/D3; propuesta de plan híbrido del 8-dic).
//
// Una meta es un evento con fecha: una carrera (con distancia y, si quiere, tiempo
// objetivo), un HYROX u otra cosa atada a un dominio. Prioridad A, B o C como en el
// calendario de un atleta: solo una A, y es la que ordena la temporada.
//
// Las fases son una LECTURA de la temporada, no un plan que sustituya a los programas:
//   base general → específico → taper → evento.
// Específico de 6 a 12 semanas según la distancia (MTI, BoxRox para HYROX) y taper de 1 a 3.
// Las descargas siguen siendo las de los programas (js/plan.js). El atleta ve en qué tramo
// está y qué dominio ataca; los programas no cambian solos.
//
// Módulo puro: sin DOM. La UI es js/ui/goals-ui.js y Quirón lo lee en el snapshot.

import { computeProfile } from './domains.js';
import { markDeleted } from './data.js';
import { newUid } from './sync/schema.js';

const DIA = 86400000;
const SEMANA = 7 * DIA;

export const GOAL_TYPES = {
  carrera: 'Carrera',
  hyrox: 'HYROX',
  otro: 'Otra meta',
};

/** Qué dominios trabaja de lleno cada tipo de meta (ids de js/domains.js). */
export function goalDomains(goal) {
  if (!goal) return [];
  if (goal.tipo === 'carrera') return Number(goal.distanciaKm) <= 10 ? ['cardio', 'glyco'] : ['cardio'];
  if (goal.tipo === 'hyrox') return ['cardio', 'kb', 'glyco'];
  return goal.dominio ? [goal.dominio] : [];
}

/** Semanas de taper y de bloque específico según la meta. */
export function blockLengths(goal) {
  if (goal?.tipo === 'carrera') {
    const km = Number(goal.distanciaKm) || 0;
    if (km > 30) return { taper: 3, especifico: 12 };
    if (km > 12) return { taper: 2, especifico: 8 };
    return { taper: 1, especifico: 6 };
  }
  if (goal?.tipo === 'hyrox') return { taper: 1, especifico: 8 };
  return { taper: 1, especifico: 6 };
}

const toISO = t => new Date(t).toISOString().slice(0, 10);
const mediodia = iso => new Date(String(iso).slice(0, 10) + 'T12:00:00Z').getTime();
const hoyISO = ref => {
  const d = new Date(ref);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Metas que aún no han pasado, de la más cercana a la más lejana. */
export function upcomingGoals(db, ref = new Date()) {
  const hoy = hoyISO(ref);
  return (db?.goals || [])
    .filter(g => g && g.fecha && g.fecha >= hoy)
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
}

/** La meta A vigente (la más cercana si por error hubiera dos), o null. */
export function goalA(db, ref = new Date()) {
  return upcomingGoals(db, ref).find(g => g.prioridad === 'A') || null;
}

/**
 * Las fases de la temporada desde hoy hasta la meta, contadas hacia atrás:
 * `[{ id: 'base'|'especifico'|'taper'|'evento', nombre, desde, hasta, semanas, actual }]`.
 * Si no queda tiempo para todo, se come primero la base y luego el específico; el taper
 * no se recorta nunca (llegar cansado a la carrera es lo único que no se arregla).
 */
export function seasonPhases(goal, ref = new Date()) {
  if (!goal?.fecha) return [];
  const evento = mediodia(goal.fecha);
  const hoy = mediodia(hoyISO(ref));
  if (evento < hoy) return [];
  const quedan = Math.floor((evento - hoy) / SEMANA);
  const { taper, especifico } = blockLengths(goal);
  const t = Math.min(taper, quedan);
  const e = Math.min(especifico, quedan - t);
  const b = Math.max(0, quedan - t - e);

  const fases = [];
  let fin = evento - DIA;           // la víspera
  const tramo = (id, nombre, semanas) => {
    if (semanas <= 0) return;
    const desde = fin - semanas * SEMANA + DIA;
    fases.unshift({ id, nombre, desde: toISO(desde), hasta: toISO(fin), semanas });
    fin = desde - DIA;
  };
  tramo('taper', 'Taper', t);
  tramo('especifico', 'Específico', e);
  tramo('base', 'Base general', b);
  // La base empieza el día que se puso la meta (`desde`), o hoy si no lo dice: lo que sobre
  // de la división en semanas se le suma a ella. Sin `desde`, la semana de la base se
  // reiniciaría cada día.
  const inicio = goal.desde && goal.desde <= toISO(hoy) ? mediodia(goal.desde) : hoy;
  if (fases.length) fases[0].desde = toISO(Math.min(mediodia(fases[0].desde), inicio));
  fases.push({ id: 'evento', nombre: goal.nombre || GOAL_TYPES[goal.tipo] || 'Meta', desde: goal.fecha, hasta: goal.fecha, semanas: 0 });

  const hoyIso = toISO(hoy);
  for (const f of fases) f.actual = f.desde <= hoyIso && hoyIso <= f.hasta;
  return fases;
}

/** Semana en curso dentro de su fase: `{ fase, semana, de }` o null. */
export function currentPhase(goal, ref = new Date()) {
  const fases = seasonPhases(goal, ref);
  const f = fases.find(x => x.actual);
  if (!f || f.id === 'evento') return null;
  const semana = Math.floor((mediodia(hoyISO(ref)) - mediodia(f.desde)) / SEMANA) + 1;
  const de = Math.round((mediodia(f.hasta) - mediodia(f.desde) + DIA) / SEMANA);
  return { fase: f, semana: Math.min(semana, de), de };
}

/** Semanas enteras que faltan hasta la meta. */
export function weeksTo(goal, ref = new Date()) {
  return Math.max(0, Math.floor((mediodia(goal.fecha) - mediodia(hoyISO(ref))) / SEMANA));
}

/**
 * El dominio más bajo del perfil y si la meta lo trabaja.
 * @returns {null | { dominio: {id,name,level}, trabaja: boolean }}
 */
export function limitingFit(db, goal, ref = new Date()) {
  const lim = computeProfile(db, ref)?.limitedBy;
  if (!lim) return null;
  return { dominio: { id: lim.id, name: lim.name, level: lim.level }, trabaja: goalDomains(goal).includes(lim.id) };
}

// ---- Tiempo objetivo y proyección --------------------------------------------------------

/** '1:45:00' | '45:00' | '1h45' → segundos; null si no se entiende. */
export function parseTime(str) {
  const s = String(str || '').trim();
  let m = s.match(/^(\d+):(\d{2}):(\d{2})$/);
  if (m) return +m[1] * 3600 + +m[2] * 60 + +m[3];
  m = s.match(/^(\d+):(\d{2})$/);
  if (m) return +m[1] * 60 + +m[2];
  m = s.match(/^(\d+)h(\d{1,2})?$/i);
  if (m) return +m[1] * 3600 + (+m[2] || 0) * 60;
  return null;
}

/** 6540 → '1:49:00'; 1500 → '25:00'. */
export function fmtTime(sec) {
  const s = Math.round(sec);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}

/** Riegel (1981): T2 = T1 · (D2/D1)^1,06. Lo que usan casi todas las calculadoras de ritmo. */
export const riegel = (t1, d1, d2) => t1 * Math.pow(d2 / d1, 1.06);

/**
 * Tiempo estimado para una meta de carrera con la mejor carrera de los últimos 90 días
 * (3 km o más). Es una estimación con una fórmula, no una predicción: la UI lo dice.
 * @returns {null | { segundos, base: {date, distance, duration}, objetivo: number|null, diferencia: number|null }}
 */
export function projection(db, goal, ref = new Date()) {
  if (goal?.tipo !== 'carrera' || !(Number(goal.distanciaKm) > 0)) return null;
  const D = Number(goal.distanciaKm);
  const desde = mediodia(hoyISO(ref)) - 90 * DIA;
  let mejor = null;
  for (const r of db?.runningLogs || []) {
    const km = Number(r.distance) || 0;
    const sec = Number(r.duration) || 0;
    if (km < 3 || sec <= 0 || mediodia(r.date) < desde) continue;
    const t = riegel(sec, km, D);
    if (!mejor || t < mejor.segundos) mejor = { segundos: t, base: { date: String(r.date).slice(0, 10), distance: km, duration: sec } };
  }
  if (!mejor) return null;
  const objetivo = parseTime(goal.objetivo);
  return { ...mejor, segundos: Math.round(mejor.segundos), objetivo, diferencia: objetivo ? Math.round(mejor.segundos - objetivo) : null };
}

/** Valida una meta del formulario. Devuelve un texto de error o null. */
export function validateGoal(g, ref = new Date()) {
  if (!g?.nombre?.trim()) return 'Ponle un nombre.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(g.fecha || '')) return 'Falta la fecha.';
  if (g.fecha < hoyISO(ref)) return 'La fecha ya ha pasado.';
  if (!GOAL_TYPES[g.tipo]) return 'Elige el tipo de meta.';
  if (g.tipo === 'carrera' && !(Number(g.distanciaKm) > 0)) return 'Falta la distancia.';
  if (g.objetivo && parseTime(g.objetivo) == null) return 'El tiempo objetivo va como 1:45:00 o 45:00.';
  return null;
}

/**
 * Guarda una meta nueva o cambiada (la usan el formulario y las propuestas de un agente).
 * Solo hay una A: la nueva A pasa las demás a B. Devuelve { error } o { goal }. No persiste.
 */
export function upsertGoal(db, datos, { ref = new Date(), now = Date.now() } = {}) {
  const previa = datos.id ? (db.goals || []).find(x => x.id === datos.id) : null;
  if (datos.id && !previa) return { error: `No hay ninguna meta con id ${datos.id}.` };
  const tipo = datos.tipo ?? previa?.tipo;
  const g = {
    ...(previa || {}),
    ...datos,
    id: previa?.id || newUid(),
    nombre: String(datos.nombre ?? previa?.nombre ?? '').trim(),
    prioridad: datos.prioridad || previa?.prioridad || 'A',
    objetivo: tipo === 'carrera' ? String(datos.objetivo ?? previa?.objetivo ?? '').trim() : '',
    distanciaKm: tipo === 'carrera' ? Number(datos.distanciaKm ?? previa?.distanciaKm) || null : null,
    desde: previa?.desde || hoyISO(ref),
  };
  const err = validateGoal(g, ref);
  if (err) return { error: err };
  g.uid = g.uid || g.id;
  g.updatedAt = now;
  if (!Array.isArray(db.goals)) db.goals = [];
  if (g.prioridad === 'A') {
    for (const o of db.goals) if (o.id !== g.id && o.prioridad === 'A') { o.prioridad = 'B'; o.updatedAt = now; }
  }
  db.goals = [...db.goals.filter(x => x.id !== g.id), g];
  return { goal: g };
}

/** Quita una meta (con tombstone para el sync). Devuelve la meta quitada o null. No persiste. */
export function removeGoal(db, id) {
  const g = (db.goals || []).find(x => x.id === id);
  if (!g) return null;
  db.goals = db.goals.filter(x => x.id !== id);
  markDeleted(db, g.uid || g.id, 'goals');
  return g;
}
