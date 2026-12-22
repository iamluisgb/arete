// Sesiones sueltas (Fase 5.5): una sesión que Quirón propone y el atleta guarda
// para iniciarla como cualquier otra, SIN tocar su plan.
//
// Decisiones que sostienen el módulo:
//  - No son una fase ni un programa. Viven en `db.customSessions` y la UI las
//    expone como grupo aparte ("Tus sesiones"). Meterlas como fase habría dejado
//    `db.phase` apuntando a algo que no es el plan del atleta.
//  - Se direccionan por REFERENCIA (`cs:<id>`), no por nombre: dos sueltas pueden
//    llamarse igual y el nombre no es estable.
//  - Un workout guardado desde una suelta se lleva su especificación copiada
//    (`w.spec`), así borrar la suelta nunca rompe el historial ni la edición.

import { saveDB, markDeleted } from './data.js';
import { EXERCISE_MEDIA } from './exercise-media.js';
import { resolveExercise } from './exercise-ontology.js';
import { lookupMedia } from './ui/exercise-pict.js';

// Mismos modos que acepta un plan (programs.js los valida con estos sets).
export const VALID_MODES = new Set(['sets', 'result', 'interval', 'tabata', 'rounds', 'ladder', 'pyramid', 'amrap', 'emom', 'superset', 'workout']);
export const VALID_RUN_MODES = new Set(['run-steady', 'run-intervals']);

const MAX_ROUNDS = 50;
const MAX_STEPS = 30;
// Lo que la ficha y el cronómetro saben leer: «90s», «2min», «1min 30s». «1:30» lo tomarían por 1 s.
const DURATION = /^\d+\s*(s|min|h)(\s*\d+\s*s)?$/i;
const isDuration = v => (typeof v === 'number' && v > 0) || DURATION.test(String(v ?? '').trim());
const extraKeys = (o, ok) => Object.keys(o).filter(k => !ok.includes(k));

const REF_PREFIX = 'cs:';
const MAX_EXERCISES = 20;

/** Referencia estable de una suelta, tal como viaja en el <select> de Entrenar */
export function sessionRef(id) { return REF_PREFIX + id; }
export function isSessionRef(ref) { return typeof ref === 'string' && ref.startsWith(REF_PREFIX); }
export function refToId(ref) { return isSessionRef(ref) ? ref.slice(REF_PREFIX.length) : null; }

export function getCustomSessions(db) {
  return Array.isArray(db.customSessions) ? db.customSessions : [];
}

export function getCustomSession(db, id) {
  return getCustomSessions(db).find(s => s.id === id) || null;
}

/** Sueltas ordenadas para la UI: las usadas hace poco primero, luego las nuevas. */
export function listCustomSessions(db) {
  return [...getCustomSessions(db)].sort((a, b) =>
    (b.lastUsedAt || b.createdAt || 0) - (a.lastUsedAt || a.createdAt || 0));
}

/**
 * Valida un `mode: "workout"`: rondas fijas contra el reloj, cada una con sus ejercicios. Un campo
 * que la ficha no pinta se rechaza en vez de guardarse callado: quien edita creería que está puesto.
 * Devuelve string de error o null.
 */
export function validateWorkoutRounds(ex) {
  const forma = '{ "name", "mode": "workout", "rest"?, "desc"?, "rounds": [ { "name": "Ronda 1", "exercises": [ { "name": "Burpees", "reps": 10 } ] } ] }';
  if (!Array.isArray(ex.rounds) || !ex.rounds.length) return `"rounds" tiene que ser la lista de rondas, no un número: ${forma}`;
  if (ex.rounds.length > MAX_ROUNDS) return `tiene ${ex.rounds.length} rondas (máximo ${MAX_ROUNDS})`;
  const sobra = ['sets', 'reps', 'exercises', 'kg', 'count', 'duration'].filter(k => ex[k] != null);
  if (sobra.length) return `${sobra.join(', ')} no va en un workout: las cantidades van dentro de cada ronda. ${forma}`;
  if (ex.rest != null && ex.rest !== '' && !isDuration(ex.rest)) return `el descanso entre rondas "${ex.rest}" no se entiende: usa "30s" o "2min"`;
  for (const [i, r] of ex.rounds.entries()) {
    const ronda = `ronda ${i + 1}`;
    if (!Array.isArray(r?.exercises) || !r.exercises.some(e => e && !e.isRest)) return `la ${ronda} no tiene ejercicios`;
    if (r.exercises.length > MAX_STEPS) return `la ${ronda} tiene ${r.exercises.length} pasos (máximo ${MAX_STEPS})`;
    const deMas = extraKeys(r, ['name', 'exercises']);
    if (deMas.length) return `la ${ronda} lleva ${deMas.join(', ')}, que no existe ahí: el descanso entre rondas es "rest" en el workout, o un paso { "name": "Descanso", "duration": "30s", "isRest": true }`;
    for (const e of r.exercises) {
      if (!e || !String(e.name || '').trim()) return `un ejercicio de la ${ronda} no tiene nombre`;
      const donde = `"${e.name}" en la ${ronda}`;
      const raro = extraKeys(e, ['name', 'reps', 'duration', 'perSide', 'isRest']);
      if (raro.length) return `${donde} lleva ${raro.join(', ')}: solo caben name, reps (o una distancia, "400 m"), duration, perSide e isRest`;
      if (e.duration != null && !isDuration(e.duration)) return `la duración "${e.duration}" de ${donde} no se entiende: usa "30s" o "2min"`;
      if (e.isRest || /^descanso$/i.test(String(e.name).trim())) {
        if (!e.isRest || e.duration == null) return `un descanso dentro de la ${ronda} es { "name": "Descanso", "duration": "30s", "isRest": true }`;
        continue;
      }
      if (e.reps == null && e.duration == null) return `${donde} no dice cuánto: pon reps o duration`;
      if (e.reps != null && !(typeof e.reps === 'number' ? e.reps > 0 : /^[1-9]/.test(String(e.reps).trim()))) return `las repeticiones "${e.reps}" de ${donde} no se entienden: usa un número o una distancia como "2×40 m"`;
    }
  }
  return null;
}

/** Los ejercicios que se hacen de verdad: de un workout, los de sus rondas (el suyo es un nombre propio). */
export function leafExercises(exercises) {
  return (exercises || []).flatMap(ex => (ex?.mode === 'workout'
    ? (Array.isArray(ex.rounds) ? ex.rounds : []).flatMap(r => (r?.exercises || []).filter(e => e && !e.isRest))
    : [ex]));
}

/**
 * Valida la lista de ejercicios de UNA sesión (de una suelta o de una fase de un
 * plan). Devuelve string de error o null. Fuente única: programs.js la usa para
 * validar cada sesión de un plan.
 * @param {Array} exercises
 * @param {string} label  contexto para el mensaje de error
 */
export function validateSessionExercises(exercises, label = 'la sesión') {
  if (!Array.isArray(exercises)) return `${label} no es un array de ejercicios`;
  if (!exercises.length) return `${label} no tiene ejercicios`;
  for (const ex of exercises) {
    if (!ex || !ex.name) return `un ejercicio de ${label} no tiene nombre`;
    if (ex.mode && !VALID_MODES.has(ex.mode) && !VALID_RUN_MODES.has(ex.mode)) {
      return `modo "${ex.mode}" no válido en "${ex.name}"`;
    }
    if (ex.mode === 'workout') {
      const err = validateWorkoutRounds(ex);
      if (err) return `"${ex.name}" en ${label}: ${err}`;
    } else if (Array.isArray(ex.rounds) && ex.rounds.some(r => r && typeof r === 'object')) {
      return `"${ex.name}" en ${label} lleva rondas con ejercicios: eso es "mode": "workout" (o quita "rounds")`;
    }
  }
  return null;
}

/** Valida una sesión suelta completa ({ name, exercises }). String de error o null. */
export function validateSession(s) {
  if (!s || typeof s !== 'object') return 'no es un objeto';
  if (!s.name || !String(s.name).trim()) return 'falta el nombre de la sesión';
  const label = `"${String(s.name).trim()}"`;
  // El tope solo aplica a las sueltas: un plan importado puede tener sesiones largas.
  if (Array.isArray(s.exercises) && s.exercises.length > MAX_EXERCISES) {
    return `${label} tiene ${s.exercises.length} ejercicios (máximo ${MAX_EXERCISES})`;
  }
  return validateSessionExercises(s.exercises, label);
}

/** Nombres del catálogo que el generador debe usar (uno por ejercicio conocido). */
export function catalogExerciseNames() {
  return Object.values(EXERCISE_MEDIA).map(e => e.alias[0]).filter(Boolean);
}

/** Ejercicios que no están en el catálogo. De un workout, los de sus rondas. */
export function unknownExercises(exercises) {
  return [...new Set(leafExercises(exercises)
    .filter(ex => ex && ex.name && ex.type !== 'hiit' && !lookupMedia(ex.name) && !resolveExercise(ex.name))
    .map(ex => ex.name))];
}

/** Normaliza una sesión generada: recorta nombre y descarta claves vacías. */
export function normalizeSession(s) {
  return {
    name: String(s.name || 'Sesión').trim().slice(0, 60),
    desc: s.desc ? String(s.desc).slice(0, 200) : '',
    exercises: (s.exercises || []).map(ex => {
      const out = { name: String(ex.name || '').trim() };
      for (const k of ['sets', 'reps', 'type', 'mode', 'kg', 'rest', 'rounds', 'duration', 'intervals', 'desc', 'exercises', 'perSide']) {
        if (ex[k] != null && ex[k] !== '') out[k] = ex[k];
      }
      return out;
    }),
  };
}

/**
 * Nombre único frente a los ya ocupados (otras sueltas + sesiones del plan): el
 * historial y el prefill se leen por nombre, y dos "Pecho" son indistinguibles.
 */
export function uniqueSessionName(name, taken) {
  const base = String(name || 'Sesión').trim().slice(0, 60);
  const set = taken instanceof Set ? taken : new Set(taken || []);
  if (!set.has(base)) return base;
  for (let n = 2; n < 100; n++) {
    const candidate = `${base} (${n})`;
    if (!set.has(candidate)) return candidate;
  }
  return `${base} (${Date.now() % 1000})`;
}

/**
 * Guarda una sesión propuesta. Devuelve { id, name, token }; `token` deshace SOLO
 * esta sesión (nunca un snapshot global: revertiría también las creadas después).
 * @param {Object} db
 * @param {Object} session   { name, exercises }
 * @param {Object} meta      { taken?: string[], sourceTs?: number, origin?: string }
 */
export function applySessionProposal(db, session, meta = {}) {
  const norm = normalizeSession(session);
  const err = validateSession(norm);
  if (err) throw new Error(err);

  const taken = new Set([
    ...getCustomSessions(db).map(s => s.name),
    ...(meta.taken || []),
  ]);
  const entry = {
    id: `cs_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: uniqueSessionName(norm.name, taken),
    desc: norm.desc,
    exercises: norm.exercises,
    origin: meta.origin || 'quiron',
    sourceTs: meta.sourceTs || null,   // mensaje del chat que la originó
    createdAt: Date.now(),
    lastUsedAt: null,
  };
  if (!Array.isArray(db.customSessions)) db.customSessions = [];
  db.customSessions.push(entry);
  saveDB(db);
  return { id: entry.id, name: entry.name, token: { id: entry.id } };
}

/** Deshace un applySessionProposal (borra solo esa entrada). */
export function undoSessionCommit(db, token) {
  deleteCustomSession(db, token?.id);
}

export function deleteCustomSession(db, id) {
  if (!id) return;
  db.customSessions = getCustomSessions(db).filter(s => s.id !== id);
  markDeleted(db, id, 'customSessions');
  saveDB(db);
}

/** Marca la suelta como usada (ordena la lista y bloquea el undo de la propuesta). */
export function touchCustomSession(db, id) {
  const s = getCustomSession(db, id);
  if (!s) return;
  s.lastUsedAt = Date.now();
  saveDB(db);
}
