// Las tools del MCP de Areté (docs/PLAN-PLUS.md · F3).
//
// Son LAS MISMAS que usa Quirón en la app (js/ai/tools.js), ejecutadas aquí sobre la db del
// atleta descifrada en memoria: Claude, Hermes o ChatGPT ven los mismos números que la app.
// Encima, tres cosas que Quirón no necesita como tool porque ya las tiene:
//   - get_snapshot: el resumen que Quirón recibe en cada turno (js/ai/context.js);
//   - get_plan: en qué punto del bloque está y lo que queda, semana a semana (js/plan.js);
//   - escrituras con datos ya estructurados (log_workout, log_run, log_body). Quirón las pide
//     como intención y la app las estructura con otra llamada al modelo; un agente externo ya
//     es ese modelo, así que manda el entreno hecho.
//
// ESTADO DE MÓDULO. js/programs.js guarda los programas cargados en variables del módulo, y un
// isolate de Workers atiende a varios usuarios a la vez: sin cuidado, los programas propios de
// un atleta se verían en la llamada de otro. Cada llamada a una tool pasa por `exclusive`, que
// carga los programas de ESA db y ejecuta sin soltar el turno a otra.

import { QUIRON_TOOLS, QUIRON_WRITE_TOOLS, makeToolExecutor } from '../../../js/ai/tools.js';
import { buildSnapshot } from '../../../js/ai/context.js';
import { planStatus, planTimeline, hybridWeeks } from '../../../js/plan.js';
import {
  loadPrograms, setActiveProgram, getPrograms, getProgramList, getAllPhases,
  getRunningProgramList, getRunningPhases, getActiveProgram,
} from '../../../js/programs.js';
import { validateWorkout, normalizeWorkout, validateRun, normalizeRun } from '../../../js/data.js';
import { SYNC_FILE_FORMAT, SYNC_FORMAT_VERSION } from '../../../js/sync/engine.js';

import catalog from '../../../programs.json' with { type: 'json' };
import progArete from '../../../programs/arete.json' with { type: 'json' };
import progKettlebell from '../../../programs/kettlebell.json' with { type: 'json' };
import progFreeletics from '../../../programs/freeletics.json' with { type: 'json' };
import progMediaMaraton from '../../../programs/running/media-maraton-1h40.json' with { type: 'json' };
import ayudaIndice from '../../../ayuda/indice.json' with { type: 'json' };

/** Los JSON que la app pide por red, empaquetados. tests/mcp.test.mjs comprueba que no falte
 *  ninguno del catálogo: un programa nuevo sin su import aquí se vería vacío por MCP. */
export const BUNDLED = {
  'programs.json': catalog,
  'programs/arete.json': progArete,
  'programs/kettlebell.json': progKettlebell,
  'programs/freeletics.json': progFreeletics,
  'programs/running/media-maraton-1h40.json': progMediaMaraton,
};

const READ_NAMES = new Set([...QUIRON_TOOLS.map((t) => t.function.name), 'get_next_prescription']);
const toMcp = (t) => ({ name: t.function.name, description: t.function.description, inputSchema: t.function.parameters || { type: 'object', properties: {} } });
const EMPTY = { type: 'object', properties: {} };

const EXTRA_READ = [
  {
    name: 'get_snapshot',
    description: 'Resumen del atleta tal como lo ve Quirón, el coach de la app: perfil, nivel por dominios y el que limita, plan y fase, qué toca hoy y lo pendiente, últimas sesiones, récords y avisos. Empieza por aquí: casi todas las preguntas se contestan con esto, y las demás tools sirven para excavar.',
    inputSchema: EMPTY,
  },
  {
    name: 'get_plan',
    description: 'En qué punto del plan está el atleta (fase, semana del bloque, descarga) y lo que queda, fase a fase con fechas proyectadas y semana a semana con fuerza y carrera. Las fechas son una proyección: una semana se cierra al hacer sus sesiones, no al pasar el calendario.',
    inputSchema: EMPTY,
  },
];

const SET = { type: 'object', properties: { kg: { type: ['number', 'string'], description: 'Carga en kg (vacío o 0 si es sin peso)' }, reps: { type: ['number', 'string'], description: 'Repeticiones, o un tiempo como "45s" en un aguante' } } };
export const WRITE_TOOLS = [
  {
    name: 'log_workout',
    description: 'Apunta un entreno de fuerza ya hecho en el historial del atleta. Usa los nombres de ejercicio del catálogo (find_exercises) o los del plan (get_program_detail): con otro nombre, el ejercicio no cuenta para su nivel. Una serie por elemento de `sets`. Aparece en la app en su próxima sincronización, marcado como apuntado por ti, y el atleta lo puede borrar. Confirma con el atleta antes de apuntar.',
    inputSchema: {
      type: 'object',
      required: ['exercises'],
      properties: {
        date: { type: 'string', description: 'YYYY-MM-DD (hoy si se omite)' },
        session: { type: 'string', description: 'Nombre de la sesión, p. ej. "Sesión A" o "Pierna"' },
        notes: { type: 'string' },
        exercises: { type: 'array', items: { type: 'object', required: ['name', 'sets'], properties: { name: { type: 'string' }, sets: { type: 'array', items: SET } } } },
      },
    },
  },
  {
    name: 'log_run',
    description: 'Apunta una carrera ya hecha. Hace falta distancia o duración. Aparece en la app en su próxima sincronización, marcada como apuntada por ti. Confirma con el atleta antes de apuntar.',
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'YYYY-MM-DD (hoy si se omite)' },
        distance: { type: 'number', description: 'Kilómetros' },
        duration: { type: 'string', description: '"mm:ss" o "h:mm:ss"' },
        type: { type: 'string', description: 'libre, rodaje, intervalos, tempo, fartlek, cuestas o competicion' },
        hr: { type: 'number', description: 'FC media (opcional)' },
        hrMax: { type: 'number', description: 'FC máxima (opcional)' },
        elevation: { type: 'number', description: 'Desnivel positivo en m (opcional)' },
        notes: { type: 'string' },
      },
    },
  },
  {
    name: 'log_body',
    description: 'Apunta el peso corporal (y si se quiere, otras medidas) de un día. Sin peso corporal la app no puede calcular los ratios de fuerza del perfil. Confirma con el atleta antes de apuntar.',
    inputSchema: {
      type: 'object',
      required: ['weight'],
      properties: {
        date: { type: 'string', description: 'YYYY-MM-DD (hoy si se omite)' },
        weight: { type: 'number', description: 'Peso en kg' },
      },
    },
  },
];
const WRITE_NAMES = new Set(WRITE_TOOLS.map((t) => t.name));

/** Las tools que se anuncian: las de escritura solo con un token que puede escribir. */
export function toolsFor({ canWrite }) {
  const read = [...EXTRA_READ, ...[...QUIRON_TOOLS, ...QUIRON_WRITE_TOOLS].filter((t) => READ_NAMES.has(t.function.name)).map(toMcp)];
  return canWrite ? [...read, ...WRITE_TOOLS] : read;
}

// ---- Exclusión mutua dentro del isolate -----------------------------------------------------

let queue = Promise.resolve();
export function exclusive(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

async function withPrograms(db, fn) {
  return exclusive(async () => {
    await loadPrograms(db, { fetchJSON: async (url) => BUNDLED[url] || null });
    setActiveProgram(db.program || 'arete');
    return fn();
  });
}

/** El contexto de programas que recibe buildSnapshot (el mismo que arma js/ui/quiron.js). */
function progContext(db) {
  const active = getProgramList().find((p) => p.id === (db.program || 'arete'));
  const phase = getAllPhases().find((p) => p.id === db.phase);
  const sessionNames = Object.keys(getPrograms()[db.phase]?.sessions || {});
  const runProg = getRunningProgramList().find((p) => p.id === db.runningProgram);
  return {
    name: active?.name, phaseName: phase?.name, sessionNames,
    plannedPerWeek: sessionNames.length,
    runProgramName: runProg?.name, runWeek: runProg ? db.runningWeek : 0,
  };
}

function planText(db, ref = new Date()) {
  const st = planStatus(db, ref);
  if (!st) return 'El atleta no tiene un programa de fuerza con fases activo.';
  const L = [];
  L.push(st.kind === 'descarga'
    ? `AHORA: semana de descarga tras la fase ${st.phase}.`
    : `AHORA: fase ${st.phase}, semana ${st.week} de ${st.weeks}${st.cycle > 1 ? ` (${st.cycle}ª vuelta)` : ''}.`);
  const tl = planTimeline(db, ref);
  if (tl.length) {
    L.push('', 'FASES (fechas proyectadas):');
    for (const t of tl) L.push(`  ${t.kind === 'descarga' ? 'Descarga' : `${t.name} (${t.weeks} sem)`}: ${t.start} → ${t.end}${t.current ? ' ← ahora' : ''}`);
  }
  const semanas = hybridWeeks(db, { ref, runningPhases: db.runningProgram ? getRunningPhases(db.runningProgram) : null });
  if (semanas.length) {
    L.push('', 'SEMANA A SEMANA (lunes · fuerza · carrera):');
    for (const w of semanas) L.push(`  ${w.start} · ${w.fuerza ? w.fuerza.label : '—'} · ${w.carrera ? w.carrera.label : '—'}`);
  }
  L.push('', 'Las fechas se recalculan con cada entreno: si se pierde una semana, todo se corre.');
  return L.join('\n');
}

// ---- Lectura ----------------------------------------------------------------------------------

/** Ejecuta una tool de lectura sobre `db`. Devuelve texto. */
export async function runRead(db, name, args = {}, ref = new Date()) {
  return withPrograms(db, async () => {
    if (name === 'get_snapshot') return buildSnapshot(db, progContext(db), ref);
    if (name === 'get_plan') return planText(db, ref);
    if (!READ_NAMES.has(name)) return null;
    const execute = makeToolExecutor(db, { getPrograms, getActiveProgram, ayudaIndice });
    return String(await execute(name, args || {}));
  });
}

// ---- Escritura --------------------------------------------------------------------------------

const today = () => new Date().toISOString().slice(0, 10);
const newId = (db, key) => {
  // Mismo esquema que la app (Date.now() + aleatorio), sin chocar con lo que ya hay.
  const used = new Set((db[key] || []).map((x) => x && x.id));
  let id;
  do { id = Date.now() + Math.floor(Math.random() * 1000); } while (used.has(id));
  return id;
};
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Aplica una tool de escritura a `db` (la muta). Devuelve { text } para el agente, o { error }.
 * El elemento nuevo lleva uid y updatedAt (el merge del motor lo trata como uno más) y
 * `agent` con el nombre del token, para que la app diga quién lo apuntó.
 */
export function applyWrite(db, name, args = {}, agentName = 'Agente', now = Date.now()) {
  if (!WRITE_NAMES.has(name)) return { error: `Tool desconocida: ${name}` };
  const date = String(args.date || today()).slice(0, 10);
  if (!ISO_DATE.test(date)) return { error: 'La fecha tiene que ser YYYY-MM-DD.' };
  const stamp = (item) => ({ ...item, uid: String(item.id), updatedAt: now, agent: agentName });

  if (name === 'log_workout') {
    const raw = { ...args, date };
    const why = validateWorkout(raw);
    if (why) return { error: `No se puede apuntar: ${why}.` };
    const w = stamp({ id: newId(db, 'workouts'), ...normalizeWorkout(raw), phase: db.phase ?? 1, program: db.program || 'arete' });
    (db.workouts ||= []).push(w);
    const series = w.exercises.reduce((n, e) => n + e.sets.length, 0);
    return { text: `Apuntado: ${w.session} del ${w.date}, ${w.exercises.length} ejercicio(s) y ${series} serie(s). Aparecerá en la app en su próxima sincronización.` };
  }
  if (name === 'log_run') {
    const raw = { ...args, date };
    const why = validateRun(raw);
    if (why) return { error: `No se puede apuntar: ${why}.` };
    const r = stamp({ id: newId(db, 'runningLogs'), ...normalizeRun(raw), source: 'agent', program: db.runningProgram || '', week: db.runningWeek || 0 });
    (db.runningLogs ||= []).push(r);
    return { text: `Apuntada: carrera del ${r.date}${r.distance ? `, ${r.distance} km` : ''}. Aparecerá en la app en su próxima sincronización.` };
  }
  // log_body
  const weight = Number(args.weight);
  if (!(weight >= 20 && weight <= 400)) return { error: 'El peso tiene que estar en kg, entre 20 y 400.' };
  const b = stamp({ id: newId(db, 'bodyLogs'), date, weight: Math.round(weight * 10) / 10 });
  (db.bodyLogs ||= []).push(b);
  return { text: `Apuntado: ${b.weight} kg el ${b.date}.` };
}

/** El wrapper del motor de sync (js/sync/engine.js · buildPayload) con la db cambiada. */
export function rewrap(db, now = Date.now()) {
  return { format: SYNC_FILE_FORMAT, formatVersion: SYNC_FORMAT_VERSION, savedAt: now, device: 'mcp', db };
}

/** La db de dentro de un wrapper (o un backup antiguo sin wrapper). */
export function dbOf(wrapper) {
  if (!wrapper || typeof wrapper !== 'object') return null;
  if (wrapper.format === SYNC_FILE_FORMAT) return wrapper.db && typeof wrapper.db === 'object' ? wrapper.db : null;
  return wrapper;
}

export const isWrite = (name) => WRITE_NAMES.has(name);
