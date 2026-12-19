// Workouts de fábrica cuyo contenido se corrigió bajo el mismo nombre (PR #23,
// docs/FREELETICS.md). Un tiempo hecho con la versión anterior es de otro workout: se queda en el
// historial tal cual, pero no es récord, ni progreso, ni referencia del corregido.
//
// Módulo puro y de solo lectura: aquí nadie borra ni reescribe un entreno guardado.

/** Versión que se graba al guardar uno de estos workouts. Lo anterior no llevaba ninguna. */
const VERSION = 2;

/** Workout corregido → rondas que tiene hoy (tests/freeletics.test.js lo coteja con el plan). */
export const CORRECTED_WORKOUTS = {
  Prometheus: 5, Nemesis: 5, Morpheus: 5, Nyx: 3, Athena: 5, Krios: 3,
  Persephone: 3, Hermes: 4, Thanatos: 4, Atlas: 1, Hades: 3,
};

// Cuándo se publicó la corrección (arete-v243). Esa versión aún no grababa `version`.
const FIXED_DAY = '2026-12-19';
const FIXED_AT = Date.parse('2026-12-19T10:03:00Z');

/**
 * ¿El resultado `ex` del entreno `w` se hizo con la versión anterior de un workout corregido?
 *
 * Manda la marca `version`. Sin ella (todo lo anterior, lo guardado con v243 y lo que apuntan
 * Quirón o un agente) solo vale como actual si encaja en todo: se guardó y se hizo después de la
 * corrección —`id` es el instante en que se guardó, y editar no lo cambia—, trae un tiempo y, si
 * dice rondas, son las de hoy. Ante la duda es antiguo: un récord de menos se repite; uno falso se
 * queda para siempre.
 */
export function isOldVersionResult(w, ex) {
  const rondas = Object.hasOwn(CORRECTED_WORKOUTS, ex?.name) ? CORRECTED_WORKOUTS[ex.name] : 0;
  if (!rondas) return false;
  const res = String(ex.sets?.[0]?.reps ?? '');
  const hechas = Number(res.match(/(\d+)\s*R\b/i)?.[1]) || 0;
  // Más rondas de las que tiene: ni con marca (un borrador de v243 podía traer el tiempo antiguo).
  if (hechas > rondas) return true;
  if (ex.version) return ex.version < VERSION;
  if (!(Number(w?.id) >= FIXED_AT) || String(w?.date || '') < FIXED_DAY) return true;
  return !/\d+:\d{2}/.test(res) || (hechas > 0 && hechas !== rondas);
}

/** Versión que debe llevar un resultado nuevo de este ejercicio, o undefined si no aplica. */
export function workoutVersion(ex) {
  return ex?.mode === 'workout' && Object.hasOwn(CORRECTED_WORKOUTS, ex.name) ? VERSION : undefined;
}

/** Nota para quien lee el historial en texto (Quirón y el MCP), o ''. */
export function oldVersionNote(w, ex) {
  return isOldVersionResult(w, ex) ? ' (versión anterior del workout: no comparable ni récord)' : '';
}
