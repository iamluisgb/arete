// Récords de un workout por tiempo («5R · 18:32», «18:32»). Un solo cálculo para la insignia de la
// ficha (js/ui/training.js) y el panel Récords personales (js/ui/settings.js): si cada pantalla
// tuviera el suyo, podrían enseñar dos récords distintos del mismo workout.
//
// Módulo puro: no lee programas ni toca la db.

import {
  otherVersionFilter, oldVersionNote, isFactoryWorkout, workoutVariant, activeCustomPlan, FACTORY_ROUNDS,
} from './workout-versions.js';

/**
 * «5R · 18:32», «18:32» o «1:02:33» → { rounds, secs }. null si no es el resultado de un workout.
 * Un tiempo sin rondas es el workout entero: cuenta con las `prescribed` (0 si no se saben).
 */
export function parseTimeResult(str, prescribed = 0) {
  const s = String(str ?? '');
  // «3:20 (R3/8)» es un EMOM o un tabata cortado a medias: ese tiempo no compite con nada.
  if (/\(R\d+\/\d+\)/i.test(s)) return null;
  const m = s.match(/(?:(\d+)\s*R\b\D*?)?(\d+):(\d{2})(?::(\d{2}))?/i);
  // «0R · 2:00»: parado antes de acabar la primera ronda. Tampoco compite.
  if (!m || (m[1] != null && +m[1] === 0)) return null;
  const secs = m[4] ? +m[2] * 3600 + +m[3] * 60 + +m[4] : +m[2] * 60 + +m[3];
  return { rounds: m[1] ? +m[1] : prescribed, secs };
}

/**
 * Rondas que manda hacer un ejercicio del plan, o 0 si no tiene un número fijo (AMRAP, EMOM, tabata,
 * intervalos, «máximas rondas»): ahí un tiempo suelto no dice cuántas se hicieron.
 */
export function prescribedRounds(def) {
  if (def?.mode === 'workout') return Array.isArray(def.rounds) ? def.rounds.length : 0;
  if (def?.mode === 'rounds') return Number(def.count) || 0;
  if (def?.mode || def?.type !== 'hiit') return 0;
  return Number(def.rounds) || (def.exercises?.length ? 1 : 0);   // lo mismo que hace su cronómetro
}

const namedIn = (programs, name) => Object.values(programs || {})
  .flatMap(fase => Object.values(fase?.sessions || {}).flat()).filter(e => e?.name === name);

/**
 * Rondas prescritas del workout con el que se hizo el resultado `ex` del entreno `w`; 0 si no se
 * saben. Por orden: la sesión con la que se guardó, el workout de fábrica, `def` (el de la ficha) y
 * `programs` (las fases del plan activo). Si el plan usa el mismo nombre con distintas rondas
 * («Circuito» en kettlebell, de 3 y de 5), no se elige una al azar.
 */
export function completeRounds(db, w, ex, { def, programs = activeCustomPlan(db) } = {}) {
  const spec = (w?.spec || []).find(e => e.name === ex.name);
  if (spec) return prescribedRounds(spec);
  if (!ex.variant && isFactoryWorkout(ex.name)) return FACTORY_ROUNDS[ex.name];
  const defs = (def ? [def] : namedIn(programs, ex.name)).filter(d => workoutVariant(d) === ex.variant);
  const rondas = new Set(defs.map(prescribedRounds));
  return rondas.size === 1 ? [...rondas][0] : 0;
}

/** ¿`a` es mejor que `b`? Más rondas primero; con las mismas, menos tiempo. */
export function isBetterTime(a, b) {
  return a.rounds !== b.rounds ? a.rounds > b.rounds : a.secs < b.secs;
}

/**
 * Mejor tiempo de `name` en `workouts`, o null si no hay ninguno. No cuentan los hechos con otra
 * versión del workout. `def` es el workout tal como se va a hacer, si se conoce; `programs`, las
 * fases del plan activo.
 * @returns {{ best: {rounds:number, secs:number}, bestStr: string, date: string, count: number }|null}
 */
export function bestTimeResult(db, name, { workouts = db.workouts, def, programs, isOther = otherVersionFilter(db, def ? [def] : []) } = {}) {
  let out = null, count = 0;
  for (const w of workouts || []) {
    for (const e of w.exercises || []) {
      if (e.name !== name) continue;
      const bestStr = e.sets?.[0]?.reps;
      const t = parseTimeResult(bestStr, completeRounds(db, w, e, { def, programs }));
      if (!t || isOther(w, e)) continue;
      count++;
      if (!out || isBetterTime(t, out.best)) out = { best: t, bestStr, date: w.date };
    }
  }
  return out && { ...out, count };
}

/**
 * ¿El resultado `ex` es un workout contra el reloj, donde menos tiempo es mejor? Un aguante
 * («Plancha 1:30») se escribe igual y es justo lo contrario: ante la duda, no. `def` es el
 * ejercicio en el plan o en la sesión con la que se guardó, si se conoce.
 */
export function isTimeTrial(ex, def) {
  const t = parseTimeResult(ex?.sets?.[0]?.reps);
  if (!t || ex.sets.length !== 1 || parseFloat(ex.sets[0].kg) > 0) return false;
  return t.rounds > 0 || ex.type === 'hiit' || def?.type === 'hiit' || def?.mode === 'workout'
    || prescribedRounds(def) > 0 || Boolean(ex.variant) || isFactoryWorkout(ex.name);
}

/**
 * Devuelve `(w, ex) => string`: lo que hay que añadir a un resultado en el historial en texto que
 * leen Quirón y el MCP. O es de otra versión, o es un tiempo sin rondas y se dice que está completo.
 */
export function resultNotes(db, programs) {
  const isOther = otherVersionFilter(db);
  return (w, ex) => {
    const old = oldVersionNote(w, ex, isOther);
    if (old || !parseTimeResult(ex.sets?.[0]?.reps) || parseTimeResult(ex.sets[0].reps).rounds) return old;
    const n = ex.sets.length === 1 && !ex.sets[0].kg ? completeRounds(db, w, ex, { programs }) : 0;
    return n ? ` (completo: ${n} ${n === 1 ? 'ronda' : 'rondas'})` : '';
  };
}
