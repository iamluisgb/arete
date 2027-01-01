// Workouts de fábrica cuyo contenido se corrigió bajo el mismo nombre (PR #23,
// docs/FREELETICS.md). Un tiempo hecho con la versión anterior es de otro workout: se queda en el
// historial tal cual, pero no es récord, ni progreso, ni referencia del corregido.
//
// Lo mismo vale para un workout editado (por Quirón, un agente o el atleta): otras rondas bajo el
// mismo nombre son otro workout. Al guardar un resultado se apunta la huella de sus rondas
// (`variant`) si no son las de fábrica, y solo se comparan resultados de la misma huella. Deshacer
// la edición devuelve los récords de antes.
//
// Módulo puro y de solo lectura: aquí nadie borra ni reescribe un entreno guardado.

/**
 * Versión que se graba al guardar uno de estos workouts. Lo anterior no llevaba ninguna: la
 * primera corrección (2026-12-19) grabó 2; las posteriores suben solo para el workout que cambia.
 */
const VERSION = 2;

/** Workout corregido → rondas que tiene hoy (tests/freeletics.test.js lo coteja con el plan). */
export const CORRECTED_WORKOUTS = {
  Prometheus: 5, Nemesis: 5, Morpheus: 5, Nyx: 3, Athena: 5, Krios: 3,
  Persephone: 3, Hermes: 4, Thanatos: 4, Atlas: 1, Hades: 3, Apollon: 3,
};

// Corrección posterior a la primera (docs/FREELETICS.md, 2027-01-01): Apollon pasa a 90 s entre
// rondas. Lleva la versión 2 y su propia fecha de corte para que lo guardado con 60 s no cuente.
const LATER = {
  Apollon: { version: 2, day: '2027-01-01', at: Date.parse('2027-01-01T00:00:00Z') },
};

// Cuándo se publicó la primera corrección (arete-v243). Esa versión aún no grababa `version`.
const FIXED_DAY = '2026-12-19';
const FIXED_AT = Date.parse('2026-12-19T10:03:00Z');
const correctionOf = name => LATER[name] || { version: VERSION, day: FIXED_DAY, at: FIXED_AT };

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
  if (ex?.variant) return false;   // hecho con una versión editada: lo separa otherVersionFilter
  const rondas = Object.hasOwn(CORRECTED_WORKOUTS, ex?.name) ? CORRECTED_WORKOUTS[ex.name] : 0;
  if (!rondas) return false;
  const res = String(ex.sets?.[0]?.reps ?? '');
  const hechas = Number(res.match(/(\d+)\s*R\b/i)?.[1]) || 0;
  // Más rondas de las que tiene: ni con marca (un borrador de v243 podía traer el tiempo antiguo).
  if (hechas > rondas) return true;
  const c = correctionOf(ex.name);
  if (ex.version) return ex.version < c.version;
  if (!(Number(w?.id) >= c.at) || String(w?.date || '') < c.day) return true;
  return !/\d+:\d{2}/.test(res) || (hechas > 0 && hechas !== rondas);
}

/** Versión que debe llevar un resultado nuevo de este ejercicio, o undefined si no aplica. */
export function workoutVersion(ex) {
  return ex?.mode === 'workout' && Object.hasOwn(CORRECTED_WORKOUTS, ex.name) && !workoutVariant(ex) ? correctionOf(ex.name).version : undefined;
}

// ---- Workouts editados --------------------------------------------------------------------------

/**
 * Huella de las rondas de cada workout de fábrica (js/workout-versions.js · roundsSignature). Un
 * resultado sin `variant` se hizo con estas. Si tests/workout-versions.test.js falla aquí es que ha
 * cambiado un workout de fábrica: hay que decidir qué pasa con los tiempos ya guardados (`VERSION`
 * y `CORRECTED_WORKOUTS`) antes de actualizar la huella.
 */
export const FACTORY_SIGNATURES = {
  'Aphrodite': '1tnl1ex', 'Prometheus': '1ulyrnm', 'Nemesis': '182bkf6', 'Morpheus': 'cyiruc',
  'Nyx': '1bbndj2', 'Athena': '8q9r2l', 'Krios': 'dqwj33', 'Persephone': '1ky87w0',
  'Poseidon': '18m2e1x', 'Hermes': 'a9f11s', 'Thanatos': 'gl0mc0', 'Atlas': '1ognihl',
  'Hades': 'p23lg8', 'HIIT-1 (Clásico)': '1rbv3xb', 'HIIT-2 (Aguja)': '1msw4io', 'HIIT-3 (Tempo)': 'dljo8b',
  'Metis': 'cz5sbs', 'Venus': '1edy57p', 'Gaia': 'ex4rs5', 'Dione': '1744mvd',
  'Kentauros': 'owe1mt', 'Helios': '1qeavka', 'Apollon': '1noyhj0', 'Ares': '13azmgh',
  // Hera e Iris ya no están en el plan (retirados y no verificables en la app actual), pero se
  // conservan aquí su huella y sus rondas para que los tiempos guardados sigan comparándose.
  'Hera': '14p8j79', 'Iris': 'vfio93', 'Uranos': 'hrtr8r', 'Zeus': '1rmkn51',
  'Artemis': '1d2pstg', 'Kronos': '1lbas8t',
};

/**
 * Rondas de cada workout de fábrica: las que cuenta un tiempo escrito sin ellas. Va aparte del plan
 * porque un resultado puede leerse con otro plan activo (tests/workout-versions.test.js lo coteja).
 */
export const FACTORY_ROUNDS = {
  'Aphrodite': 5, 'Prometheus': 5, 'Nemesis': 5, 'Morpheus': 5, 'Nyx': 3, 'Athena': 5, 'Krios': 3,
  'Persephone': 3, 'Poseidon': 4, 'Hermes': 4, 'Thanatos': 4, 'Atlas': 1, 'Hades': 3,
  'HIIT-1 (Clásico)': 4, 'HIIT-2 (Aguja)': 5, 'HIIT-3 (Tempo)': 3, 'Metis': 3, 'Venus': 4,
  'Gaia': 10, 'Dione': 3, 'Kentauros': 6, 'Helios': 1, 'Apollon': 3, 'Ares': 5, 'Hera': 5,
  'Iris': 1, 'Uranos': 1, 'Zeus': 4, 'Artemis': 1, 'Kronos': 1,
};

export const isFactoryWorkout = name => Object.hasOwn(FACTORY_SIGNATURES, name || '');

const limpio = v => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/** Huella corta de lo que se hace en un workout: ejercicios, cantidades y descansos, ronda a ronda. */
export function roundsSignature(ex) {
  const txt = JSON.stringify([limpio(ex?.rest), (Array.isArray(ex?.rounds) ? ex.rounds : []).map(r =>
    (r?.exercises || []).map(e => [limpio(e.name), limpio(e.reps), limpio(e.duration), e.perSide ? 1 : 0, e.isRest ? 1 : 0]))]);
  let h = 5381;
  for (let i = 0; i < txt.length; i++) h = ((h * 33) ^ txt.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/** Huella que debe llevar un resultado de este workout, o undefined si es el de fábrica (o no es un workout). */
export function workoutVariant(ex) {
  if (ex?.mode !== 'workout') return undefined;
  const sig = roundsSignature(ex);
  return isFactoryWorkout(ex.name) && FACTORY_SIGNATURES[ex.name] === sig ? undefined : sig;
}

const workoutIn = (exercises, name) => (exercises || []).find(e => e?.mode === 'workout' && e.name === name);

/** El plan propio activo, o undefined si el activo es de fábrica. */
export const activeCustomPlan = db => (db?.customPrograms || []).find(p => p._customId === db.program);

/** El workout `name` en el plan propio activo, o undefined. Uno de fábrica no puede estar editado. */
function editedWorkout(db, name) {
  const plan = activeCustomPlan(db);
  for (const fase of Object.values(plan || {})) {
    for (const exs of Object.values(fase?.sessions || {})) {
      const def = workoutIn(exs, name);
      if (def) return def;
    }
  }
  return undefined;
}

/** Huella con la que hay que guardar un resultado de `name` apuntado sin ficha (Quirón o el MCP). */
function activeVariant(db, name) {
  return workoutVariant(editedWorkout(db, name));
}

/** Marca un entreno apuntado sin ficha con la huella de sus workouts, si el plan los tiene editados. */
export function stampVariants(db, w) {
  for (const ex of w.exercises || []) {
    const v = activeVariant(db, ex.name);
    if (v) ex.variant = v;
  }
  return w;
}

/**
 * Devuelve `(w, ex) => boolean`: ¿ese resultado se hizo con una versión del workout distinta de la
 * de hoy? La de hoy es la de `defs` (los ejercicios de la sesión abierta), la del plan activo, la de
 * fábrica o, si el workout ya no está en ningún sitio, la del último resultado guardado.
 */
export function otherVersionFilter(db, defs = []) {
  const hoy = new Map();
  const variantHoy = (name) => {
    if (hoy.has(name)) return hoy.get(name);
    const def = workoutIn(defs, name) || editedWorkout(db, name);
    let v = def ? workoutVariant(def) : undefined;
    if (!def && !isFactoryWorkout(name)) {
      let fecha = '';
      for (const w of db?.workouts || []) {
        for (const e of w.exercises || []) if (e.name === name && String(w.date) >= fecha) { fecha = String(w.date); v = e.variant; }
      }
    }
    hoy.set(name, v);
    return v;
  };
  return (w, ex) => isOldVersionResult(w, ex) || ex?.variant !== variantHoy(ex?.name);
}

/** Nota para quien lee el historial en texto (Quirón y el MCP), o ''. */
export function oldVersionNote(w, ex, isOther = isOldVersionResult) {
  if (isOldVersionResult(w, ex)) return ' (versión anterior del workout: no comparable ni récord)';
  return isOther(w, ex) ? ' (otra versión del workout, con otras rondas: no comparable ni récord)' : '';
}
