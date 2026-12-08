// Editar el plan por operaciones y proponerlo (docs/PLAN-AGENTE-ENTRENADOR.md).
//
// Un agente por MCP no reescribe el plan: manda operaciones pequeñas («en la sesión B de la fase 2,
// sentadilla a 3×5») o un plan nuevo completo, y eso queda como PROPUESTA en `db.planProposals`.
// La app la enseña con su diff y solo al aceptarla toca el plan (D1). Todo aquí es puro: el Worker
// lo usa para validar y resumir, la app para aplicar, y ninguno de los dos guarda desde aquí.
//
// Lo que no es obvio:
//  - La propuesta guarda las OPERACIONES, no el plan resultante. Al aceptarla se vuelven a aplicar
//    sobre el plan de ese momento: si lo cambié entre medias, mis cambios no se pisan, y si la
//    operación ya no encaja, se dice en vez de aplicar a medias.
//  - Los ejercicios nuevos tienen que existir en el catálogo; los que ya estaban en el plan no se
//    revalidan (un plan importado con nombres propios sigue siendo editable).
//  - Bifurcar un plan de fábrica no lo cambia de plan: `_forkedFrom` hace que los entrenos con el
//    id de fábrica sigan contando (programs.js · sameProgram).

import { validateProgram, programPhaseKeys, getProgramById, isBuiltinProgram } from './programs.js';
import { unknownExercises, VALID_RUN_MODES } from './sessions.js';
import { getScheduleConfig, PLAN_STRENGTH, PLAN_RUNNING } from './schedule-config.js';
import { upsertGoal, removeGoal, validateGoal, GOAL_TYPES } from './goals.js';
import { markDeleted } from './data.js';
import { newUid } from './sync/schema.js';

export const LANES = ['strength', 'running'];
export const SOURCES = ['evidencia', 'coach', 'estimacion'];
export const PROPOSAL = {
  maxOps: 30,
  maxPendientes: 10,
  caducaDias: 14,      // una propuesta pendiente sin respuesta deja de valer
  historialDias: 60,   // las resueltas se quedan para que el agente vea qué pasó
};
const REVISIONS_MAX = 10;
const DIA = 864e5;
const DIAS = ['', 'L', 'M', 'X', 'J', 'V', 'S', 'D'];
const LANE_ES = { strength: 'Fuerza', running: 'Carrera' };
const META = new Set(['_meta', '_customId', '_forkedFrom', '_revisions', 'uid', 'updatedAt']);

const clone = o => (o == null ? o : JSON.parse(JSON.stringify(o)));
const laneOf = program => (program?._meta?.sport === 'running' ? 'running' : 'strength');
const phaseLabel = (lane, k) => (lane === 'running' ? `Semana ${k}` : `Fase ${k}`);
const phaseKeys = p => programPhaseKeys(p).filter(k => !META.has(k));

/** El contenido de un programa sin metadatos de sync ni versiones. */
export function programContent(p) {
  if (!p) return null;
  const { _customId, _forkedFrom, _revisions, uid, updatedAt, ...content } = p;
  return clone(content);
}

/** Los ids activos de los dos carriles y sus días. */
export function activePlan(db) {
  const cfg = getScheduleConfig(db);
  return {
    strength: db.program || null,
    running: db.runningProgram || null,
    days: { strength: cfg[PLAN_STRENGTH].anchors, running: db.runningProgram ? cfg[PLAN_RUNNING].anchors : [] },
  };
}

// ---- Formato de un ejercicio -------------------------------------------------------------------

/** Un ejercicio o un tramo de carrera en una línea («Sentadilla 3×5 · 100 kg», «Series 10×400m Z5»). */
export function fmtExercise(ex) {
  if (!ex) return '';
  if (VALID_RUN_MODES.has(ex.mode)) {
    const vol = ex.mode === 'run-intervals'
      ? `${ex.reps || '?'}×${ex.distance || ex.duration || '?'}${ex.recovery ? ` (rec. ${ex.recovery})` : ''}`
      : (ex.duration || ex.distance || '');
    return [ex.name, vol, ex.zone, ex.pace].filter(Boolean).join(' ');
  }
  const vol = ex.sets != null || ex.reps != null ? `${ex.sets ?? 1}×${ex.reps ?? '?'}` : '';
  const extra = [ex.kg != null && ex.kg !== '' ? `${ex.kg} kg` : '', ex.rest ? `desc. ${ex.rest}` : '', ex.rounds ? `${ex.rounds} rondas` : ''].filter(Boolean);
  return [ex.name, vol].filter(Boolean).join(' ') + (extra.length ? ` · ${extra.join(' · ')}` : '');
}

const fmtDays = days => (days || []).map(d => DIAS[d]).join('·') || 'ninguno';

// ---- Validación ---------------------------------------------------------------------------------

const allNames = p => {
  const out = new Set();
  for (const k of phaseKeys(p || {})) for (const exs of Object.values(p[k]?.sessions || {})) for (const ex of exs || []) if (ex?.name) out.add(ex.name);
  return out;
};

/**
 * Valida el programa de un carril. `antes` es la versión de la que sale: sus ejercicios no se
 * revalidan contra el catálogo. Devuelve un motivo o null.
 */
export function validateLane(program, lane, { antes = null } = {}) {
  const err = validateProgram(program);
  if (err) return err;
  if (laneOf(program) !== lane) {
    return lane === 'running' ? 'un plan de carrera lleva _meta.sport = "running"' : 'un plan de fuerza no lleva _meta.sport = "running"';
  }
  const keys = phaseKeys(program);
  if (keys.some(k => !/^\d+$/.test(k))) return `las ${lane === 'running' ? 'semanas' : 'fases'} se numeran 1, 2, 3…`;
  const nums = keys.map(Number).sort((a, b) => a - b);
  if (nums.some((n, i) => n !== i + 1)) return `las ${lane === 'running' ? 'semanas' : 'fases'} van seguidas desde la 1 (hay ${nums.join(', ')})`;
  const conocidos = allNames(antes);
  for (const k of keys) {
    const fase = program[k];
    if (lane === 'strength' && fase.weeks != null && !(Number.isInteger(fase.weeks) && fase.weeks >= 1 && fase.weeks <= 26)) {
      return `${phaseLabel(lane, k)}: weeks va de 1 a 26`;
    }
    for (const [nombre, exs] of Object.entries(fase.sessions)) {
      const donde = `${phaseLabel(lane, k)} · ${nombre}`;
      if (lane === 'running') {
        const malo = exs.find(ex => !VALID_RUN_MODES.has(ex.mode));
        if (malo) return `${donde}: «${malo.name}» necesita mode run-steady o run-intervals`;
        continue;
      }
      if (exs.some(ex => VALID_RUN_MODES.has(ex.mode))) return `${donde}: los tramos de carrera van en el plan de carrera`;
      const nuevos = unknownExercises(exs.filter(ex => !conocidos.has(ex.name)));
      if (nuevos.length) return `${donde}: ${nuevos.map(n => `«${n}»`).join(', ')} no está en el catálogo (búscalo con find_exercises y usa el nombre exacto)`;
    }
  }
  return null;
}

function validateDays(days) {
  if (!Array.isArray(days) || days.some(d => !Number.isInteger(d) || d < 1 || d > 7)) return 'los días van del 1 (lunes) al 7 (domingo)';
  if (new Set(days).size !== days.length) return 'hay días repetidos';
  return null;
}

// ---- Operaciones -------------------------------------------------------------------------------

const OPS = {
  set_session(p, op) {
    const fase = fase_(p, op);
    if (!Array.isArray(op.exercises) || !op.exercises.length) throw new Error('exercises tiene que ser una lista con al menos un ejercicio');
    fase.sessions[sesionName(op)] = clone(op.exercises);
  },
  remove_session(p, op) {
    const fase = fase_(p, op);
    sesion_(fase, op);
    if (Object.keys(fase.sessions).length === 1) throw new Error('es la única sesión de la fase: quita la fase o cámbiala');
    delete fase.sessions[op.session];
  },
  rename_session(p, op) {
    const fase = fase_(p, op);
    sesion_(fase, op);
    const nombre = String(op.name || '').trim();
    if (!nombre) throw new Error('falta name');
    if (fase.sessions[nombre]) throw new Error(`ya hay una sesión «${nombre}»`);
    // Conservar el orden de las sesiones.
    fase.sessions = Object.fromEntries(Object.entries(fase.sessions).map(([k, v]) => [k === op.session ? nombre : k, v]));
  },
  update_exercise(p, op) {
    const exs = sesion_(fase_(p, op), op);
    const i = ejercicio_(exs, op);
    if (!op.changes || typeof op.changes !== 'object') throw new Error('falta changes');
    const ex = { ...exs[i] };
    for (const [k, v] of Object.entries(op.changes)) {
      if (v === null) delete ex[k]; else ex[k] = v;
    }
    exs[i] = ex;
  },
  add_exercise(p, op) {
    const exs = sesion_(fase_(p, op), op);
    if (!op.exercise?.name) throw new Error('exercise tiene que ser un ejercicio con name');
    const pos = Number.isInteger(op.position) ? Math.max(0, Math.min(op.position, exs.length)) : exs.length;
    exs.splice(pos, 0, clone(op.exercise));
  },
  remove_exercise(p, op) {
    const exs = sesion_(fase_(p, op), op);
    if (exs.length === 1) throw new Error('es el único ejercicio de la sesión: quita la sesión');
    exs.splice(ejercicio_(exs, op), 1);
  },
  update_phase(p, op) {
    const fase = fase_(p, op);
    for (const [k, v] of Object.entries(op.changes || {})) {
      if (!['name', 'desc', 'weeks', 'deload'].includes(k)) throw new Error(`en una fase solo se cambia name, desc, weeks o deload (no ${k})`);
      if (v === null) delete fase[k]; else fase[k] = v;
    }
  },
  set_phase(p, op) {
    const k = String(op.phase ?? '');
    if (!/^\d+$/.test(k)) throw new Error('phase es un número');
    if (!op.sessions || typeof op.sessions !== 'object' || !Object.keys(op.sessions).length) throw new Error('sessions tiene que tener al menos una sesión');
    const fase = { name: op.name || phaseLabel(op.lane, k), ...(op.desc ? { desc: op.desc } : {}), sessions: clone(op.sessions) };
    if (op.weeks != null) fase.weeks = op.weeks;
    if (op.deload != null) fase.deload = op.deload;
    p[k] = fase;
  },
  remove_phase(p, op) {
    fase_(p, op);
    const keys = phaseKeys(p).map(Number).sort((a, b) => a - b);
    if (keys.length === 1) throw new Error('es la única: un plan necesita al menos una');
    // Renumerar para que sigan seguidas.
    const resto = keys.filter(n => n !== Number(op.phase)).map(n => p[n]);
    for (const n of keys) delete p[n];
    resto.forEach((f, i) => { p[i + 1] = f; });
  },
  rename_plan(p, op) {
    const nombre = String(op.name || '').trim();
    if (!nombre) throw new Error('falta name');
    p._meta = { ...p._meta, name: nombre, ...(op.desc != null ? { desc: op.desc } : {}) };
  },
};

function fase_(p, op) {
  const fase = p[String(op.phase)];
  if (!fase) throw new Error(`no hay ${phaseLabel(op.lane, op.phase)}`);
  return fase;
}
function sesionName(op) {
  const n = String(op.session || '').trim();
  if (!n) throw new Error('falta session');
  return n;
}
function sesion_(fase, op) {
  const exs = fase.sessions?.[sesionName(op)];
  if (!exs) throw new Error(`no hay sesión «${op.session}» (hay: ${Object.keys(fase.sessions || {}).join(', ')})`);
  return exs;
}
function ejercicio_(exs, op) {
  const i = Number.isInteger(op.index) ? op.index : exs.findIndex(ex => ex.name === op.exercise_name);
  if (!(i >= 0 && i < exs.length)) throw new Error(`no hay «${op.exercise_name ?? op.index}» en la sesión (hay: ${exs.map(e => e.name).join(', ')})`);
  return i;
}

/**
 * Aplica operaciones a un plan `{ strength, running, days }` (programas completos y días).
 * Devuelve `{ plan }` con una copia, o `{ error }` diciendo qué operación falló y por qué.
 */
export function applyOps(plan, ops) {
  if (!Array.isArray(ops) || !ops.length) return { error: 'operations tiene que ser una lista con al menos una operación' };
  if (ops.length > PROPOSAL.maxOps) return { error: `como mucho ${PROPOSAL.maxOps} operaciones por propuesta` };
  const out = { strength: clone(plan.strength), running: clone(plan.running), days: clone(plan.days) || { strength: [], running: [] } };
  for (const [i, op] of ops.entries()) {
    const donde = `operación ${i + 1} (${op?.op || '?'})`;
    try {
      if (op?.op === 'set_days') {
        if (!LANES.includes(op.lane)) throw new Error('lane es strength o running');
        const err = validateDays(op.days);
        if (err) throw new Error(err);
        out.days[op.lane] = [...op.days].sort((a, b) => a - b);
        continue;
      }
      const fn = OPS[op?.op];
      if (!fn) throw new Error(`no existe; las que hay: ${[...Object.keys(OPS), 'set_days'].join(', ')}`);
      if (!LANES.includes(op.lane)) throw new Error('lane es strength o running');
      if (!out[op.lane]) throw new Error(`no hay plan de ${op.lane === 'running' ? 'carrera' : 'fuerza'} activo`);
      fn(out[op.lane], op);
    } catch (e) {
      return { error: `${donde}: ${e.message}` };
    }
  }
  for (const lane of LANES) {
    if (!out[lane] || JSON.stringify(out[lane]) === JSON.stringify(plan[lane])) continue;
    const err = validateLane(out[lane], lane, { antes: plan[lane] });
    if (err) return { error: `${LANE_ES[lane]}: ${err}` };
  }
  return { plan: out };
}

// ---- Diff ---------------------------------------------------------------------------------------

/** Lo que cambia de un programa a otro, en líneas que se leen solas. */
export function diffLane(a, b, lane) {
  const L = [];
  const pre = LANE_ES[lane];
  if (!a && b) return [`${pre}: plan nuevo «${b._meta?.name}»`];
  if (a && !b) return [`${pre}: sin plan`];
  if (!a || !b) return L;
  if (a._meta?.name !== b._meta?.name) L.push(`${pre}: el plan pasa a llamarse «${b._meta?.name}»`);
  const keys = [...new Set([...phaseKeys(a), ...phaseKeys(b)])].sort((x, y) => Number(x) - Number(y));
  for (const k of keys) {
    const fa = a[k], fb = b[k], donde = `${pre} · ${phaseLabel(lane, k)}`;
    if (!fa) { L.push(`${donde}: nueva «${fb.name}»${fb.weeks ? `, ${fb.weeks} semanas` : ''}, ${Object.keys(fb.sessions).length} sesiones`); continue; }
    if (!fb) { L.push(`${donde}: se quita «${fa.name}»`); continue; }
    for (const c of ['name', 'weeks', 'deload', 'desc']) {
      if (JSON.stringify(fa[c]) !== JSON.stringify(fb[c])) L.push(`${donde}: ${c === 'weeks' ? 'semanas' : c === 'deload' ? 'descarga' : c === 'name' ? 'nombre' : 'descripción'} ${fa[c] ?? '—'} → ${fb[c] ?? '—'}`);
    }
    const sa = fa.sessions || {}, sb = fb.sessions || {};
    for (const s of Object.keys(sa)) if (!sb[s]) L.push(`${donde} · ${s}: se quita`);
    for (const s of Object.keys(sb)) {
      if (!sa[s]) { L.push(`${donde} · ${s}: nueva (${sb[s].map(fmtExercise).join('; ')})`); continue; }
      L.push(...diffExercises(sa[s], sb[s]).map(t => `${donde} · ${s}: ${t}`));
    }
  }
  return L;
}

function diffExercises(a, b) {
  const L = [];
  const usados = new Set();
  for (const [i, ex] of b.entries()) {
    // Emparejar por nombre; si no, por posición (un cambio de ejercicio en el mismo hueco).
    let j = a.findIndex((x, n) => !usados.has(n) && x.name === ex.name);
    if (j < 0 && a[i] && !usados.has(i) && !b.some(y => y.name === a[i].name)) j = i;
    if (j < 0) { L.push(`añade ${fmtExercise(ex)}`); continue; }
    usados.add(j);
    const antes = fmtExercise(a[j]), despues = fmtExercise(ex);
    if (antes !== despues) L.push(`${antes} → ${despues}`);
    else if (JSON.stringify(a[j]) !== JSON.stringify(ex)) L.push(`${ex.name}: cambian los detalles`);
  }
  a.forEach((ex, n) => { if (!usados.has(n)) L.push(`quita ${fmtExercise(ex)}`); });
  return L;
}

/** Diff de un plan entero `{ strength, running, days }`. */
export function diffPlan(a, b) {
  const L = [...diffLane(a.strength, b.strength, 'strength'), ...diffLane(a.running, b.running, 'running')];
  for (const lane of LANES) {
    if (JSON.stringify(a.days?.[lane] || []) !== JSON.stringify(b.days?.[lane] || [])) {
      L.push(`${LANE_ES[lane]} · días: ${fmtDays(a.days?.[lane])} → ${fmtDays(b.days?.[lane])}`);
    }
  }
  return L;
}

// ---- Propuestas --------------------------------------------------------------------------------

/** El plan activo, en contenido, para aplicar operaciones o compararlo. */
export function currentPlan(db, getProgram = getProgramById) {
  const ids = activePlan(db);
  return {
    strength: programContent(ids.strength ? getProgram(ids.strength) : null),
    running: programContent(ids.running ? getProgram(ids.running) : null),
    days: ids.days,
  };
}

/** Estado de una propuesta contando la caducidad. */
export function proposalState(p, now = Date.now()) {
  if (p.estado === 'pendiente' && now - p.creada > PROPOSAL.caducaDias * DIA) return 'caducada';
  return p.estado;
}

export const pendingProposals = (db, now = Date.now()) =>
  (db.planProposals || []).filter(p => proposalState(p, now) === 'pendiente').sort((a, b) => a.creada - b.creada);

function resolverPrograma(x, lane, getProgram) {
  if (x == null) return { program: null };
  if (typeof x === 'string' || x.id) {
    const id = typeof x === 'string' ? x : x.id;
    const p = getProgram(id);
    if (!p) return { error: `${LANE_ES[lane]}: no existe el plan «${id}»` };
    if (laneOf(p) !== lane) return { error: `${LANE_ES[lane]}: «${id}» es un plan de ${laneOf(p) === 'running' ? 'carrera' : 'fuerza'}` };
    return { program: programContent(p), id };
  }
  const program = clone(x);
  const err = validateLane(program, lane);
  return err ? { error: `${LANE_ES[lane]}: ${err}` } : { program };
}

function validateGoalArgs(g) {
  if (!g || typeof g !== 'object') return 'goal tiene que ser un objeto';
  if (g.tipo && !GOAL_TYPES[g.tipo]) return `tipo es uno de: ${Object.keys(GOAL_TYPES).join(', ')}`;
  return null;
}

/**
 * Comprueba y resume lo que propone un agente, sin tocar nada. Devuelve `{ resumen, payload }`
 * o `{ error }`. Tipos: `edit` (operaciones), `plan` (plan nuevo completo) y `goal`.
 */
export function previewProposal(db, tipo, args, { getProgram = getProgramById, ref = new Date() } = {}) {
  if (tipo === 'edit') {
    const antes = currentPlan(db, getProgram);
    const r = applyOps(antes, args.operations);
    if (r.error) return r;
    const resumen = diffPlan(antes, r.plan);
    if (!resumen.length) return { error: 'las operaciones no cambian nada del plan' };
    const ids = activePlan(db);
    return { resumen, payload: { operations: clone(args.operations), base: { strength: ids.strength, running: ids.running } } };
  }
  if (tipo === 'plan') {
    const nombre = String(args.name || '').trim();
    if (!nombre) return { error: 'falta name' };
    const fuerza = resolverPrograma(args.strength, 'strength', getProgram);
    if (fuerza.error) return fuerza;
    const carrera = resolverPrograma(args.running, 'running', getProgram);
    if (carrera.error) return carrera;
    if (!fuerza.program && !carrera.program) return { error: 'un plan lleva fuerza, carrera o las dos' };
    const days = { strength: args.days?.strength || [], running: args.days?.running || [] };
    for (const lane of LANES) {
      const prog = lane === 'strength' ? fuerza.program : carrera.program;
      if (!prog) { days[lane] = []; continue; }
      const err = validateDays(days[lane]);
      if (err) return { error: `days.${lane}: ${err}` };
      if (!days[lane].length) return { error: `days.${lane}: pon al menos un día` };
    }
    const choque = days.strength.filter(d => days.running.includes(d));
    let goal = null;
    if (args.goal) {
      const err = validateGoalArgs(args.goal) || validateGoal({ prioridad: 'A', ...args.goal }, ref);
      if (err) return { error: `goal: ${err}` };
      goal = { prioridad: 'A', ...clone(args.goal) };
    }
    const resumen = [`Plan nuevo «${nombre}»`];
    for (const [lane, r] of [['strength', fuerza], ['running', carrera]]) {
      if (!r.program) continue;
      const keys = phaseKeys(r.program);
      const largo = lane === 'running' ? `${keys.length} semanas` : `${keys.length} fase${keys.length === 1 ? '' : 's'}, ${keys.reduce((n, k) => n + (r.program[k].weeks || 4), 0)} semanas`;
      resumen.push(`${LANE_ES[lane]}: «${r.program._meta?.name}»${r.id ? ' (de fábrica)' : ''} · ${largo} · ${fmtDays(days[lane])}`);
    }
    if (choque.length) resumen.push(`Fuerza y carrera el mismo día: ${fmtDays(choque)}`);
    if (goal) resumen.push(`Meta A: ${goal.nombre} · ${goal.fecha}${goal.objetivo ? ` · ${goal.objetivo}` : ''}`);
    resumen.push('Empieza desde la primera fase y la primera semana.');
    return {
      resumen,
      payload: { name: nombre, strength: fuerza.id ? { id: fuerza.id } : fuerza.program, running: carrera.id ? { id: carrera.id } : carrera.program, days, goal },
    };
  }
  if (tipo === 'goal') {
    const accion = args.action || 'upsert';
    if (accion === 'remove') {
      const g = (db.goals || []).find(x => x.id === args.id);
      if (!g) return { error: `no hay ninguna meta con id ${args.id}` };
      return { resumen: [`Quitar la meta «${g.nombre}» (${g.fecha})`], payload: { action: 'remove', id: g.id } };
    }
    const err = validateGoalArgs(args.goal);
    if (err) return { error: err };
    const prueba = clone(db);
    const r = upsertGoal(prueba, { ...(args.id ? { id: args.id } : {}), ...args.goal }, { ref });
    if (r.error) return { error: r.error };
    const previa = args.id ? (db.goals || []).find(x => x.id === args.id) : null;
    const g = r.goal;
    const linea = `${g.prioridad} · ${g.nombre} · ${g.fecha}${g.objetivo ? ` · ${g.objetivo}` : ''}`;
    return {
      resumen: [previa ? `Meta: ${previa.prioridad} · ${previa.nombre} · ${previa.fecha} → ${linea}` : `Meta nueva: ${linea}`],
      payload: { action: 'upsert', ...(args.id ? { id: args.id } : {}), goal: clone(args.goal) },
    };
  }
  return { error: `tipo de propuesta desconocido: ${tipo}` };
}

/**
 * Guarda una propuesta en `db.planProposals` (la muta). Devuelve `{ proposal }` o `{ error }`.
 * Quien la guarda es el Worker; la app solo la lee, la acepta o la rechaza.
 */
export function addProposal(db, tipo, args, { autor = 'Agente', now = Date.now(), getProgram = getProgramById, ref = new Date(now) } = {}) {
  const motivo = String(args.reason || '').trim();
  if (!motivo) return { error: 'falta reason: por qué propones esto, en una o dos frases' };
  const fuente = args.source || 'coach';
  if (!SOURCES.includes(fuente)) return { error: `source es uno de: ${SOURCES.join(', ')}` };
  if (pendingProposals(db, now).length >= PROPOSAL.maxPendientes) {
    return { error: `ya hay ${PROPOSAL.maxPendientes} propuestas sin responder: espera a que el atleta las revise o retira alguna (withdraw_proposal)` };
  }
  const r = previewProposal(db, tipo, args, { getProgram, ref });
  if (r.error) return r;
  purgeOld(db, now);
  const uid = newUid();
  const p = { uid, id: uid, autor, creada: now, updatedAt: now, tipo, payload: r.payload, resumen: r.resumen, motivo: motivo.slice(0, 600), fuente, estado: 'pendiente' };
  (db.planProposals ||= []).push(p);
  return { proposal: p };
}

function purgeOld(db, now) {
  const viejas = (db.planProposals || []).filter(p => p.estado !== 'pendiente' && now - (p.resuelta || p.creada) > PROPOSAL.historialDias * DIA);
  if (!viejas.length) return;
  db.planProposals = db.planProposals.filter(p => !viejas.includes(p));
  for (const p of viejas) markDeleted(db, p.uid, 'planProposals');
}

function resolver(p, estado, now, respuesta) {
  p.estado = estado;
  p.resuelta = now;
  p.updatedAt = now;
  if (respuesta) p.respuesta = String(respuesta).slice(0, 400);
}

/** El agente retira una suya pendiente. */
export function withdrawProposal(db, id, autor, now = Date.now()) {
  const p = (db.planProposals || []).find(x => x.id === id);
  if (!p) return { error: `no hay ninguna propuesta con id ${id}` };
  if (proposalState(p, now) !== 'pendiente') return { error: `la propuesta ya está ${proposalState(p, now)}` };
  if (p.autor !== autor) return { error: 'solo se pueden retirar las propuestas propias' };
  resolver(p, 'retirada', now);
  return { proposal: p };
}

/** El atleta la rechaza, con un motivo opcional que el agente leerá. */
export function rejectProposal(db, id, respuesta = '', now = Date.now()) {
  const p = (db.planProposals || []).find(x => x.id === id);
  if (!p || proposalState(p, now) !== 'pendiente') return { error: 'La propuesta ya no está pendiente.' };
  resolver(p, 'rechazada', now, respuesta);
  return { proposal: p };
}

// ---- Aplicar (en la app) ------------------------------------------------------------------------

const SNAP_KEYS = ['customPrograms', 'program', 'phase', 'runningProgram', 'runningWeek', 'plan', 'goals'];

/** Lo necesario para deshacer una propuesta aceptada. */
export function planSnapshot(db) {
  const s = Object.fromEntries(SNAP_KEYS.map(k => [k, clone(db[k])]));
  s.schedule = clone(db.settings?.schedule);
  return s;
}

/** Deshace: vuelve al snapshot y deja tombstone de los planes que se crearon después. */
export function restorePlanSnapshot(db, snap, now = Date.now()) {
  const antes = new Set((snap.customPrograms || []).map(p => p._customId));
  for (const p of db.customPrograms || []) if (!antes.has(p._customId)) markDeleted(db, p.uid || p._customId, 'customPrograms');
  const goalsAntes = new Set((snap.goals || []).map(g => g.id));
  for (const g of db.goals || []) if (!goalsAntes.has(g.id)) markDeleted(db, g.uid || g.id, 'goals');
  for (const k of SNAP_KEYS) {
    if (snap[k] === undefined) delete db[k]; else db[k] = clone(snap[k]);
  }
  // Lo restaurado tiene que ganar en el merge a lo que ya se sincronizó.
  for (const p of db.customPrograms || []) p.updatedAt = now;
  for (const g of db.goals || []) g.updatedAt = now;
  if (db.plan) db.plan.updatedAt = now;
  db.settings = { ...(db.settings || {}), schedule: clone(snap.schedule) };
  if (snap.schedule === undefined) delete db.settings.schedule;
}

/**
 * Pone `content` como plan del carril. Si el activo es propio, lo versiona (`_revisions`, con
 * autor); si es de fábrica, lo bifurca (`_forkedFrom`). `nuevo` crea un plan aparte. Conserva la
 * fase y la semana de carrera si sigue siendo el mismo plan.
 */
export function commitLane(db, lane, content, { autor = '', now = Date.now(), nuevo = false } = {}) {
  if (!Array.isArray(db.customPrograms)) db.customPrograms = [];
  const activo = lane === 'running' ? db.runningProgram : db.program;
  const idx = !nuevo && activo ? db.customPrograms.findIndex(p => p._customId === activo) : -1;
  let id;
  if (idx >= 0) {
    const cur = db.customPrograms[idx];
    const revs = [{ ts: now, autor, snapshot: programContent(cur) }, ...(cur._revisions || [])].slice(0, REVISIONS_MAX);
    db.customPrograms[idx] = { ...clone(content), _customId: cur._customId, ...(cur._forkedFrom ? { _forkedFrom: cur._forkedFrom } : {}), _revisions: revs, uid: cur.uid || cur._customId, updatedAt: now };
    id = cur._customId;
  } else {
    const slug = String(content._meta?.name || 'plan').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
    id = `custom_${slug}_${now}`;
    const forked = !nuevo && activo && isBuiltinProgram(activo) ? { _forkedFrom: activo } : {};
    db.customPrograms.push({ ...clone(content), _customId: id, ...forked, ...(autor ? { _autor: autor } : {}), uid: id, updatedAt: now });
  }
  const claves = phaseKeys(content).map(Number).sort((a, b) => a - b);
  if (lane === 'running') {
    db.runningWeek = nuevo || db.runningProgram == null ? 1 : Math.min(db.runningWeek || 1, claves[claves.length - 1]);
    db.runningProgram = id;
  } else {
    db.phase = !nuevo && claves.includes(db.phase) ? db.phase : claves[0];
    db.program = id;
  }
  return id;
}

function setDays(db, lane, days) {
  const key = lane === 'running' ? PLAN_RUNNING : PLAN_STRENGTH;
  db.settings = { ...(db.settings || {}) };
  db.settings.schedule = { ...(db.settings.schedule || {}), [key]: { ...(db.settings.schedule?.[key] || {}), anchors: [...days] } };
}

/**
 * Aplica una propuesta pendiente (la muta y la marca aceptada). Devuelve `{ snapshot, resumen }`
 * para deshacer, o `{ error }` si ya no encaja con el plan de hoy. Quien llama guarda la db y
 * reindexa los programas (programs.js · reindexCustomPrograms).
 */
export function acceptProposal(db, id, { now = Date.now(), getProgram = getProgramById, ref = new Date(now) } = {}) {
  const p = (db.planProposals || []).find(x => x.id === id);
  if (!p || proposalState(p, now) !== 'pendiente') return { error: 'La propuesta ya no está pendiente.' };
  const snapshot = planSnapshot(db);
  let resumen = p.resumen;

  if (p.tipo === 'edit') {
    const ids = activePlan(db);
    const { base } = p.payload;
    for (const lane of LANES) {
      if ((base[lane] || null) !== (ids[lane] || null) && !(base[lane] && ids[lane] && (getProgram(ids[lane])?._forkedFrom === base[lane]))) {
        return { error: `Has cambiado de plan de ${lane === 'running' ? 'carrera' : 'fuerza'} desde que se hizo la propuesta: ya no se puede aplicar.` };
      }
    }
    const antes = currentPlan(db, getProgram);
    const r = applyOps(antes, p.payload.operations);
    if (r.error) return { error: `El plan ha cambiado y la propuesta ya no encaja: ${r.error}` };
    resumen = diffPlan(antes, r.plan);
    for (const lane of LANES) {
      if (r.plan[lane] && JSON.stringify(r.plan[lane]) !== JSON.stringify(antes[lane])) commitLane(db, lane, r.plan[lane], { autor: p.autor, now });
      if (JSON.stringify(r.plan.days[lane]) !== JSON.stringify(antes.days[lane])) setDays(db, lane, r.plan.days[lane]);
    }
  } else if (p.tipo === 'plan') {
    const { name, strength, running, days, goal } = p.payload;
    const ids = {};
    for (const [lane, x] of [['strength', strength], ['running', running]]) {
      if (!x) { if (lane === 'running') db.runningProgram = ''; continue; }
      if (x.id) {
        if (!getProgram(x.id)) return { error: `El plan «${x.id}» ya no existe.` };
        ids[lane] = x.id;
        if (lane === 'running') { db.runningProgram = x.id; db.runningWeek = 1; }
        else { db.program = x.id; db.phase = phaseKeys(getProgram(x.id)).map(Number).sort((a, b) => a - b)[0]; }
      } else {
        ids[lane] = commitLane(db, lane, x, { autor: p.autor, now, nuevo: true });
      }
      setDays(db, lane, days[lane]);
    }
    let metaId = null;
    if (goal) {
      const g = upsertGoal(db, goal, { ref, now });
      if (g.error) return { error: `La meta ya no vale: ${g.error}` };
      metaId = g.goal.id;
    }
    db.plan = { nombre: name, fuerza: ids.strength || null, carrera: ids.running || null, meta: metaId, inicio: new Date(now).toISOString().slice(0, 10), autor: p.autor, updatedAt: now };
  } else if (p.tipo === 'goal') {
    if (p.payload.action === 'remove') {
      if (!removeGoal(db, p.payload.id)) return { error: 'Esa meta ya no existe.' };
    } else {
      const g = upsertGoal(db, { ...(p.payload.id ? { id: p.payload.id } : {}), ...p.payload.goal }, { ref, now });
      if (g.error) return { error: `La meta ya no vale: ${g.error}` };
    }
  } else {
    return { error: 'Tipo de propuesta desconocido.' };
  }
  resolver(p, 'aceptada', now);
  return { snapshot, resumen };
}

/** Las versiones guardadas de los planes activos, de la más nueva a la más vieja. */
export function planRevisions(db) {
  const out = [];
  for (const lane of LANES) {
    const id = lane === 'running' ? db.runningProgram : db.program;
    const p = (db.customPrograms || []).find(x => x._customId === id);
    for (const [i, r] of (p?._revisions || []).entries()) out.push({ lane, id, index: i, ts: r.ts, autor: r.autor || '', nombre: r.snapshot?._meta?.name || '' });
  }
  return out.sort((a, b) => b.ts - a.ts);
}

/** Vuelve a una versión guardada (la actual pasa a ser una versión más, así que se puede volver). */
export function restoreRevision(db, lane, index, { now = Date.now() } = {}) {
  const id = lane === 'running' ? db.runningProgram : db.program;
  const p = (db.customPrograms || []).find(x => x._customId === id);
  const r = p?._revisions?.[index];
  if (!r) return { error: 'Esa versión ya no existe.' };
  commitLane(db, lane, r.snapshot, { autor: 'tú (vuelta a una versión anterior)', now });
  return { ok: true };
}
