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

import { QUIRON_TOOLS, QUIRON_WRITE_TOOLS, makeToolExecutor, prescriptions, formatPrescriptions } from '../../../js/ai/tools.js';
import { buildSnapshot, goalsBlock } from '../../../js/ai/context.js';
import { planStatus, planTimeline, hybridWeeks, blockQueue } from '../../../js/plan.js';
import { lastWeekReview, weeklyLoad } from '../../../js/week-review.js';
import { longestRecent } from '../../../js/run-spike.js';
import { weekConflicts } from '../../../js/interference.js';
import { adaptPlan } from '../../../js/adapt.js';
import { upcomingGoals } from '../../../js/goals.js';
import { activePlan, currentPlan, addProposal, previewProposal, withdrawProposal, proposalState, PROPOSAL, SOURCES } from '../../../js/plan-edit.js';
import {
  loadPrograms, setActiveProgram, getPrograms, getProgramList, getAllPhases,
  getRunningProgramList, getRunningPhases, getActiveProgram, getProgramById, isBuiltinProgram,
} from '../../../js/programs.js';
import { validateWorkout, normalizeWorkout, validateRun, normalizeRun } from '../../../js/data.js';
import { stampVariants } from '../../../js/workout-versions.js';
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
  {
    name: 'get_plan_detail',
    description: 'El plan híbrido activo EN ESTRUCTURA, para poder editarlo: el programa de fuerza (fases con sus sesiones y ejercicios), el de carrera (semanas con sus sesiones y tramos), los días de cada carril (1 = lunes … 7 = domingo) y dónde está el atleta (fase y semana de fuerza, semana de carrera). Las fases, semanas y nombres de sesión que devuelve son los que usan las operaciones de propose_plan_edit. Léelo siempre antes de proponer un cambio.',
    inputSchema: EMPTY,
  },
  {
    name: 'get_week_review',
    description: 'Lo que se hizo en las últimas semanas contra lo planificado: cada sesión como hecha (carrera a ±20 % de lo previsto; fuerza con series en todos los ejercicios) o parcial (con detalle, p. ej. "32 de 45 min"), y cuántas previstas quedaron sin hacer. Lo no hecho NO se arrastra a la semana siguiente. Es la base de una revisión semanal.',
    inputSchema: { type: 'object', properties: { weeks: { type: 'integer', minimum: 1, maximum: 8, description: 'Cuántas semanas cerradas hacia atrás (1 por defecto: la pasada)' } } },
  },
  {
    name: 'get_load',
    description: 'Carga de las últimas 12 semanas en dos carriles que no se suman: minutos de carrera y series de fuerza por semana (con las de descarga marcadas), y la carrera más larga de los últimos 30 días. Para lesiones, la regla es no pasar más de un 10 % de esa carrera más larga en una sola salida (Frandsen 2025); el ratio agudo:crónico NO predice lesiones y no debe usarse para decidir.',
    inputSchema: EMPTY,
  },
  {
    name: 'get_goals',
    description: 'Las metas del atleta (con su id, para propose_goal): fecha, prioridad (una sola A ordena la temporada), fases contadas hacia atrás desde la fecha (base, específico, taper), en cuál está, semanas que faltan, proyección de tiempo y si la meta trabaja su dominio más bajo.',
    inputSchema: EMPTY,
  },
  {
    name: 'get_adjustment_signals',
    description: 'Lo que dice hoy el motor de ajuste de la app: descarga por atascos en los básicos o por recuperación, pérdida de forma tras un parón, días duros seguidos, y choques de interferencia de los próximos 7 días (pierna pesada junto a series o tirada larga). Parte de esto en vez de inventarte umbrales; cada señal trae su porqué.',
    inputSchema: EMPTY,
  },
  {
    name: 'get_proposals',
    description: 'Tus propuestas de cambio del plan y qué pasó con cada una: pendiente, aceptada, rechazada (con la respuesta del atleta si la dio), retirada o caducada (pasan ' + PROPOSAL.caducaDias + ' días sin respuesta). Míralas antes de proponer otra: no repitas una pendiente ni insistas en una rechazada.',
    inputSchema: { type: 'object', properties: { estado: { type: 'string', enum: ['pendiente', 'aceptada', 'rechazada', 'retirada', 'caducada'], description: 'Solo las de este estado' } } },
  },
];

const SET = { type: 'object', properties: { kg: { type: ['number', 'string'], description: 'Carga en kg (vacío o 0 si es sin peso)' }, reps: { type: ['number', 'string'], description: 'Repeticiones, o un tiempo como "45s" en un aguante. En un workout contra el reloj, una sola serie con las rondas y el tiempo: "5R · 18:32". Un tiempo sin rondas ("18:32") cuenta como el workout completo: si no lo acabó, pon las que hizo' } } };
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

// Propuestas de plan (docs/PLAN-AGENTE-ENTRENADOR.md): no tocan el plan, quedan pendientes y el
// atleta las acepta o rechaza en la app. Por eso no hace falta confirmar antes con él.
const EXERCISE = { type: 'object', description: 'Un ejercicio de fuerza { name, sets, reps, kg?, rest?, type? } con name EXACTO de find_exercises; un workout por rondas contra el reloj { name (el del workout), mode: "workout", rest? ("60s", entre rondas), desc?, rounds: [{ name: "Ronda 1", exercises: [{ name, reps | duration, perSide? }] }] } donde reps admite distancias ("2×40 m") y un descanso dentro de la ronda es { name: "Descanso", duration: "30s", isRest: true }; o un tramo de carrera { name, mode: "run-steady"|"run-intervals", duration?, distance?, reps?, recovery?, zone?, pace? }' };
export const PROPOSAL_TOOLS = [
  {
    name: 'propose_hybrid_plan',
    description: 'Propone un plan NUEVO completo: fuerza y/o carrera, los días de cada carril y, si hay, la meta A. Queda como propuesta: el atleta la ve en la app con el resumen y la acepta o la rechaza; al aceptarla empieza desde la fase 1 y la semana 1. Antes: get_snapshot (nivel y dominio más bajo), get_goals, get_load y find_exercises para cada ejercicio. Un programa de fuerza es { "_meta": { "name", "desc" }, "1": { "name", "desc", "weeks": 4-6, "sessions": { "Sesión A": [ejercicios] } }, "2": … }; uno de carrera es { "_meta": { "name", "desc", "sport": "running" }, "1": { "name": "Semana 1", "sessions": { "Rodaje": [tramos] } }, … } con una clave por semana. También vale el id de un plan de fábrica (get_program_detail).',
    inputSchema: {
      type: 'object',
      required: ['name', 'reason'],
      properties: {
        name: { type: 'string', description: 'Nombre del plan, p. ej. "Media de marzo sin perder fuerza"' },
        strength: { type: ['object', 'string'], description: 'Programa de fuerza completo, o el id de uno de fábrica. Omitir si el plan es solo de carrera.' },
        running: { type: ['object', 'string'], description: 'Programa de carrera completo, o el id de uno de fábrica. Omitir si el plan es solo de fuerza.' },
        days: { type: 'object', description: 'Días de cada carril, 1 = lunes … 7 = domingo', properties: { strength: { type: 'array', items: { type: 'integer' } }, running: { type: 'array', items: { type: 'integer' } } } },
        goal: { type: 'object', description: 'Meta A opcional: { nombre, tipo (carrera|hyrox|fuerza|otra), fecha YYYY-MM-DD, distanciaKm (carrera), objetivo "h:mm:ss" }' },
        reason: { type: 'string', description: 'Por qué, en una o dos frases que lea el atleta. Cita el dato (de get_week_review, get_load, get_adjustment_signals…), no una regla genérica.' },
        source: { type: 'string', enum: SOURCES, description: 'De dónde sale: evidencia (estudios), coach (criterio de entrenador) o estimacion. coach por defecto.' },
      },
    },
  },
  {
    name: 'propose_plan_edit',
    description: 'Propone ajustar el plan ACTIVO con operaciones pequeñas (lee antes get_plan_detail). Queda pendiente hasta que el atleta la acepta en la app; al aceptarla se vuelve a aplicar sobre el plan de ese momento y se conserva la fase y la semana en curso. Operaciones (lane = "strength" | "running"; phase = número de fase de fuerza o de semana de carrera; session = nombre exacto de la sesión): update_exercise {lane, phase, session, exercise_name | index, changes: {campo: valor, o null para quitarlo}} (en un workout, `rounds` se cambia entero: manda todas las rondas, también las que no tocas); add_exercise {lane, phase, session, exercise, position?}; remove_exercise {lane, phase, session, exercise_name | index}; set_session {lane, phase, session, exercises} (crea o reemplaza); remove_session; rename_session {…, name}; update_phase {lane, phase, changes: {name, desc, weeks, deload}}; set_phase {lane, phase, name, desc?, weeks?, sessions} (crea o reemplaza); remove_phase {lane, phase} (renumera las siguientes); rename_plan {lane, name, desc?}; set_days {lane, days}. Si algo no encaja, el error dice qué operación y por qué.',
    inputSchema: {
      type: 'object',
      required: ['operations', 'reason'],
      properties: {
        operations: { type: 'array', maxItems: PROPOSAL.maxOps, items: { type: 'object', required: ['op'], properties: { op: { type: 'string' }, lane: { type: 'string', enum: ['strength', 'running'] }, phase: { type: ['integer', 'string'] }, session: { type: 'string' }, exercise_name: { type: 'string' }, index: { type: 'integer' }, changes: { type: 'object' }, exercise: EXERCISE, exercises: { type: 'array', items: EXERCISE }, position: { type: 'integer' }, name: { type: 'string' }, desc: { type: 'string' }, weeks: { type: 'integer' }, deload: { type: 'boolean' }, sessions: { type: 'object' }, days: { type: 'array', items: { type: 'integer' } } } } },
        reason: { type: 'string', description: 'Por qué, en una o dos frases que lea el atleta. Cita el dato (de get_week_review, get_load, get_adjustment_signals…), no una regla genérica.' },
        source: { type: 'string', enum: SOURCES, description: 'De dónde sale: evidencia (estudios), coach (criterio de entrenador) o estimacion. coach por defecto.' },
      },
    },
  },
  {
    name: 'propose_goal',
    description: 'Propone crear, cambiar o quitar una meta (ids en get_goals). Una meta A nueva pasa las demás A a B. Queda pendiente hasta que el atleta la acepta.',
    inputSchema: {
      type: 'object',
      required: ['reason'],
      properties: {
        action: { type: 'string', enum: ['upsert', 'remove'], description: 'upsert (crear o cambiar) por defecto' },
        id: { type: 'string', description: 'Id de la meta a cambiar o quitar; omitir para una nueva' },
        goal: { type: 'object', description: '{ nombre, tipo (carrera|hyrox|fuerza|otra), fecha YYYY-MM-DD, prioridad A|B|C, distanciaKm, objetivo "h:mm:ss" }; al cambiar, solo los campos que cambian' },
        reason: { type: 'string', description: 'Por qué, en una o dos frases que lea el atleta. Cita el dato (de get_week_review, get_load, get_adjustment_signals…), no una regla genérica.' },
        source: { type: 'string', enum: SOURCES, description: 'De dónde sale: evidencia (estudios), coach (criterio de entrenador) o estimacion. coach por defecto.' },
      },
    },
  },
  {
    name: 'withdraw_proposal',
    description: 'Retira una propuesta tuya que sigue pendiente (p. ej. porque los datos nuevos la dejan sin sentido).',
    inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
  },
];
const PROPOSAL_NAMES = new Set(PROPOSAL_TOOLS.map((t) => t.name));
const WRITE_NAMES = new Set([...WRITE_TOOLS, ...PROPOSAL_TOOLS].map((t) => t.name));

/** Las tools que se anuncian: las de escritura solo con un token que puede escribir. */
export function toolsFor({ canWrite }) {
  const read = [...EXTRA_READ, ...[...QUIRON_TOOLS, ...QUIRON_WRITE_TOOLS].filter((t) => READ_NAMES.has(t.function.name)).map(toMcp)]
    .map((t) => decorate(t, READ_ONLY));
  if (!canWrite) return read;
  return [...read, ...WRITE_TOOLS.map((t) => decorate(t, LOG)), ...PROPOSAL_TOOLS.map((t) => decorate(t, PROPOSE))];
}

// Anotaciones (MCP 2025-06-18): el cliente decide cuándo pedir confirmación sin depender de que el
// modelo lea las instrucciones. Nada aquí borra: los log_* añaden (y no duplican si se repiten) y
// las propose_* solo dejan una propuesta que el atleta acepta en la app.
const READ_ONLY = { readOnlyHint: true, openWorldHint: false };
const LOG = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const PROPOSE = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };

const NUM = { type: ['number', 'null'] };
const OUTPUT_SCHEMAS = {
  get_next_prescription: {
    type: 'object', required: ['descarga', 'items'],
    properties: {
      descarga: { type: 'boolean', description: 'Semana de descarga del plan' },
      items: { type: 'array', items: { type: 'object', required: ['sesion', 'ejercicio', 'kg', 'reps', 'porque'], properties: {
        sesion: { type: 'string' }, ejercicio: { type: 'string' }, plan: { type: 'string', description: 'series×reps del plan' },
        kg: NUM, reps: NUM, porque: { type: 'string' },
      } } },
    },
  },
  get_load: {
    type: 'object', required: ['semanas', 'carrera_mas_larga_30_dias'],
    properties: {
      semanas: { type: 'array', items: { type: 'object', required: ['lunes', 'carrera_min', 'series_fuerza', 'descarga'], properties: {
        lunes: { type: 'string' }, carrera_min: { type: 'number' }, series_fuerza: { type: 'number' }, descarga: { type: 'boolean' },
      } } },
      carrera_mas_larga_30_dias: { type: 'object', properties: { min: { type: 'number' }, km: { type: 'number' } } },
      nota: { type: 'string' },
    },
  },
  get_week_review: {
    type: 'object', required: ['semanas'],
    properties: {
      semanas: { type: 'array', items: { type: 'object', properties: {
        desde: { type: 'string' }, hasta: { type: 'string' }, previstas: { type: 'number' }, sin_hacer: { type: 'number' },
        sesiones: { type: 'array', items: { type: 'object', properties: {
          fecha: { type: 'string' }, carril: { type: 'string' }, nombre: { type: 'string' },
          estado: { type: 'string', enum: ['hecha', 'parcial'] }, detalle: { type: 'string' },
        } } },
      } } },
      criterio: { type: 'string' },
    },
  },
};

function decorate(t, annotations) {
  const out = { ...t, annotations: { ...annotations, ...(t.annotations || {}) } };
  if (OUTPUT_SCHEMAS[t.name]) out.outputSchema = OUTPUT_SCHEMAS[t.name];
  if (LIMITS[t.name]) out.description += ` Por defecto las ${LIMITS[t.name].def} más recientes (máximo ${LIMITS[t.name].max}); acota con from/to antes de pedir más.`;
  return out;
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
    plannedPerWeek: sessionNames.length, programs: getPrograms(),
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


// ---- Lectura para planificar (docs/PLAN-AGENTE-ENTRENADOR.md) ---------------------------------

const DIA = 864e5;
const dump = (o) => JSON.stringify(o, null, 1);
/** Una respuesta con datos: el texto es el mismo JSON (para clientes sin structuredContent). */
const structured = (o) => ({ text: JSON.stringify(o), structured: o });

const PLAN_READS = {
  get_plan_detail(db, args, ref) {
    const ids = activePlan(db);
    const cur = currentPlan(db);
    const st = planStatus(db, ref);
    const lane = (id, extra, program) => (id ? { id, de_fabrica: isBuiltinProgram(id), bifurcado_de: getProgramById(id)?._forkedFrom || null, ...extra, programa: program } : null);
    return dump({
      plan: db.plan || null,
      fuerza: lane(ids.strength, { fase_actual: db.phase, posicion: st ? { semana: st.week, de: st.weeks, tipo: st.kind, vuelta: st.cycle, descarga_en: st.deloadIn } : null }, cur.strength),
      carrera: lane(ids.running, { semana_actual: db.runningWeek || 1 }, cur.running),
      dias: ids.days,
      notas: [
        'dias: 1 = lunes … 7 = domingo.',
        'Editar un plan de fábrica lo bifurca a uno propio al aceptarse; el bloque y la semana siguen contando.',
        'Las fases de fuerza duran `weeks` semanas (4 si no) y llevan descarga detrás si duran 4 o más (`deload` lo fuerza o lo quita).',
      ],
    });
  },
  get_week_review(db, args, ref) {
    const n = Math.max(1, Math.min(8, Number(args.weeks) || 1));
    const semanas = [];
    for (let i = 0; i < n; i++) semanas.push(lastWeekReview(db, new Date(ref.getTime() - i * 7 * DIA)));
    return structured({
      semanas: semanas.filter(Boolean).map((w) => ({
        desde: w.desde, hasta: w.hasta, previstas: w.previstas, sin_hacer: w.sinHacer,
        sesiones: w.items.map((i) => ({ fecha: i.date, carril: i.plan, nombre: i.nombre, estado: i.estado, detalle: i.detalle || '' })),
      })),
      criterio: 'carrera hecha a ±20 % de lo planificado; fuerza hecha con series en todos los ejercicios. Lo no hecho no se arrastra.',
    });
  },
  get_load(db, args, ref) {
    return structured({
      semanas: weeklyLoad(db, 12, ref).map((w) => ({ lunes: w.weekStart, carrera_min: w.runMin, series_fuerza: w.sets, descarga: Boolean(w.deload) })),
      carrera_mas_larga_30_dias: longestRecent(db, ref),
      nota: 'La última semana es la que está en curso: no la compares en porcentaje con las cerradas.',
    });
  },
  get_goals(db, args, ref) {
    const metas = upcomingGoals(db, ref).map((g) => ({ id: g.id, nombre: g.nombre, tipo: g.tipo, fecha: g.fecha, prioridad: g.prioridad, distanciaKm: g.distanciaKm, objetivo: g.objetivo || null }));
    if (!metas.length) return 'El atleta no tiene metas con fecha. Puedes proponer una con propose_goal o dentro de propose_hybrid_plan.';
    return [...goalsBlock(db, ref), '', 'METAS (datos):', dump(metas)].join('\n');
  },
  get_adjustment_signals(db, args, ref) {
    const siguiente = blockQueue(db, ref)[0];
    const sesionHoy = siguiente ? getProgramById(db.program || 'arete')?.[String(db.phase)]?.sessions?.[siguiente] || [] : [];
    const ajustes = adaptPlan({ sesionHoy, estado: [], db, ref }).map(({ regla, nivel, porque }) => ({ regla, nivel, porque }));
    const interferencia = weekConflicts(db, ref).map((c) => ({ fecha: c.date, fuerza: c.strength, carrera: c.run, fuente: c.fuente, texto: c.text }));
    return dump({ siguiente_sesion_de_fuerza: siguiente || null, ajustes, interferencia, nota: ajustes.length || interferencia.length ? '' : 'Nada que ajustar: no cambies el plan sin un motivo en los datos.' });
  },
  get_proposals(db, args) {
    const now = Date.now();
    const out = (db.planProposals || [])
      .map((p) => ({ id: p.id, autor: p.autor, creada: new Date(p.creada).toISOString().slice(0, 10), tipo: p.tipo, estado: proposalState(p, now), resumen: p.resumen, motivo: p.motivo, fuente: p.fuente, respuesta_del_atleta: p.respuesta || null }))
      .filter((p) => !args.estado || p.estado === args.estado)
      .sort((a, b) => b.creada.localeCompare(a.creada));
    return out.length ? dump(out) : 'No hay propuestas' + (args.estado ? ` en estado ${args.estado}.` : '.');
  },
};

// ---- Respuestas cortas ------------------------------------------------------------------------
// Un historial entero en un turno agota el contexto del cliente (la queja más repetida en los MCP
// de deporte). Por MCP los historiales van más cortos que en Quirón, con un tope, y cualquier
// respuesta enorme se corta diciendo cómo acotarla.

export const LIMITS = {
  get_workouts: { def: 10, max: 40 },
  get_runs: { def: 10, max: 40 },
  get_body_logs: { def: 15, max: 60 },
  get_exercise_history: { def: 15, max: 60 },
};
export const MAX_CHARS = 16000;
function cap(t) {
  if (t.length <= MAX_CHARS) return t;
  return t.slice(0, MAX_CHARS) + `\n\n[Respuesta cortada a ${MAX_CHARS} caracteres: acota con from/to o con un limit menor.]`;
}

// ---- Lectura ----------------------------------------------------------------------------------

/** Ejecuta una tool de lectura sobre `db`. Devuelve texto. */
export async function runRead(db, name, args = {}, ref = new Date()) {
  return withPrograms(db, async () => {
    if (name === 'get_snapshot') return buildSnapshot(db, progContext(db), ref);
    if (name === 'get_plan') return planText(db, ref);
    if (Object.hasOwn(PLAN_READS, name)) return PLAN_READS[name](db, args || {}, ref);
    if (!READ_NAMES.has(name)) return null;
    if (name === 'get_next_prescription') {
      const phases = getPrograms();
      if (!phases || !Object.keys(phases).length) return { text: 'No hay programa de fuerza cargado.', structured: { descarga: false, items: [] } };
      const r = prescriptions(db, phases, getActiveProgram(), args?.name);
      return { text: formatPrescriptions(r, args?.name), structured: r };
    }
    const a = { ...(args || {}) };
    if (Object.hasOwn(LIMITS, name)) a.limit = Math.max(1, Math.min(LIMITS[name].max, Number(a.limit) || LIMITS[name].def));
    const execute = makeToolExecutor(db, { getPrograms, getActiveProgram, ayudaIndice });
    return cap(String(await execute(name, a)));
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
// Mismos ejercicios con las mismas series: el mismo entreno. Un cliente que reintenta tras un
// corte de red no puede dejar dos (lo avisa el README de hevy-mcp: es el fallo típico).
const huellaEntreno = (w) => JSON.stringify((w.exercises || []).map((e) => [String(e.name || '').trim().toLowerCase(), (e.sets || []).map((x) => `${x.kg ?? ''}x${x.reps ?? ''}`)]));

/**
 * Aplica una tool de escritura a `db` (la muta). Devuelve { text } para el agente, o { error }.
 * El elemento nuevo lleva uid y updatedAt (el merge del motor lo trata como uno más) y
 * `agent` con el nombre del token, para que la app diga quién lo apuntó.
 */
export function applyWrite(db, name, args = {}, agentName = 'Agente', now = Date.now()) {
  if (!WRITE_NAMES.has(name)) return { error: `Tool desconocida: ${name}` };
  if (PROPOSAL_NAMES.has(name)) return withPrograms(db, async () => applyProposal(db, name, args || {}, agentName, now));
  const date = String(args.date || today()).slice(0, 10);
  if (!ISO_DATE.test(date)) return { error: 'La fecha tiene que ser YYYY-MM-DD.' };
  const stamp = (item) => ({ ...item, uid: String(item.id), updatedAt: now, agent: agentName });

  if (name === 'log_workout') {
    const raw = { ...args, date };
    const why = validateWorkout(raw);
    if (why) return { error: `No se puede apuntar: ${why}. No se ha guardado nada.` };
    const norm = stampVariants(db, normalizeWorkout(raw));
    const igual = (db.workouts || []).find((x) => x?.date === norm.date && huellaEntreno(x) === huellaEntreno(norm));
    if (igual) return { text: `Ya estaba apuntado (${igual.session} del ${igual.date}): no se ha duplicado. No hace falta repetir la llamada.`, unchanged: true };
    const w = stamp({ id: newId(db, 'workouts'), ...norm, phase: db.phase ?? 1, program: db.program || 'arete' });
    (db.workouts ||= []).push(w);
    const series = w.exercises.reduce((n, e) => n + e.sets.length, 0);
    return { text: `Apuntado: ${w.session} del ${w.date}, ${w.exercises.length} ejercicio(s) y ${series} serie(s). Aparecerá en la app en su próxima sincronización.` };
  }
  if (name === 'log_run') {
    const raw = { ...args, date };
    const why = validateRun(raw);
    if (why) return { error: `No se puede apuntar: ${why}. No se ha guardado nada.` };
    const norm = normalizeRun(raw);
    const igual = (db.runningLogs || []).find((x) => x?.date?.slice(0, 10) === norm.date
      && Math.abs((Number(x.distance) || 0) - norm.distance) < 0.05 && Math.abs((Number(x.duration) || 0) - norm.duration) < 5);
    if (igual) return { text: `Ya estaba apuntada esa carrera del ${norm.date}: no se ha duplicado. No hace falta repetir la llamada.`, unchanged: true };
    const r = stamp({ id: newId(db, 'runningLogs'), ...norm, source: 'agent', program: db.runningProgram || '', week: db.runningWeek || 0 });
    (db.runningLogs ||= []).push(r);
    return { text: `Apuntada: carrera del ${r.date}${r.distance ? `, ${r.distance} km` : ''}. Aparecerá en la app en su próxima sincronización.` };
  }
  // log_body
  const weight = Number(args.weight);
  if (!(weight >= 20 && weight <= 400)) return { error: 'El peso tiene que estar en kg, entre 20 y 400. No se ha guardado nada.' };
  const kg = Math.round(weight * 10) / 10;
  if ((db.bodyLogs || []).some((x) => x?.date === date && Number(x.weight) === kg)) return { text: `Ya estaba apuntado: ${kg} kg el ${date}. No se ha duplicado.`, unchanged: true };
  const b = stamp({ id: newId(db, 'bodyLogs'), date, weight: kg });
  (db.bodyLogs ||= []).push(b);
  return { text: `Apuntado: ${b.weight} kg el ${b.date}.` };
}


const TIPO = { propose_hybrid_plan: 'plan', propose_plan_edit: 'edit', propose_goal: 'goal' };
const previewPayload = (db, tipo, args) => previewProposal(db, tipo, args, { getProgram: getProgramById }).payload ?? null;

/** Las propuestas: validan contra el plan de esta db, se guardan pendientes y no tocan nada más. */
function applyProposal(db, name, args, agentName, now) {
  if (name === 'withdraw_proposal') {
    const ya = (db.planProposals || []).find((p) => p.id === String(args.id || '') && p.estado === 'retirada' && p.autor === agentName);
    if (ya) return { text: `La propuesta ${ya.id} ya estaba retirada.`, unchanged: true };
    const r = withdrawProposal(db, String(args.id || ''), agentName, now);
    return r.error ? { error: `No se puede retirar: ${r.error}.` } : { text: `Retirada la propuesta ${r.proposal.id}.` };
  }
  const igual = (db.planProposals || []).find((p) => p.autor === agentName && p.tipo === TIPO[name] && proposalState(p, now) === 'pendiente'
    && JSON.stringify(p.payload) === JSON.stringify(previewPayload(db, TIPO[name], args)));
  if (igual) return { text: `Esa propuesta ya está pendiente (${igual.id}): no se ha duplicado. Espera a que el atleta la revise; get_proposals dice qué pasó.`, unchanged: true };
  const r = addProposal(db, TIPO[name], args, { autor: agentName, now, getProgram: getProgramById });
  if (r.error) return { error: `No se puede proponer: ${r.error}.` };
  const p = r.proposal;
  return { text: [`Propuesta ${p.id} guardada para que el atleta la revise en la app (Hoy y Entrenar → Plan). No cambia nada hasta que la acepte. Lo que verá:`, ...p.resumen.map((l) => `- ${l}`), '', 'Consulta qué pasó con get_proposals.'].join('\n') };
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
