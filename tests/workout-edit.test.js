// Quirón y los agentes editan un plan con workouts por rondas: se valida la forma, no se pierde nada
// del plan ni del historial, y los tiempos de rondas distintas no se mezclan.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { validateSession, validateSessionExercises, validateWorkoutRounds, unknownExercises } from '../js/sessions.js';

const json = f => JSON.parse(readFileSync(f, 'utf8'));
const PLAN = json('programs/freeletics.json');
const NEMESIS = () => structuredClone(PLAN[1].sessions.Nemesis[0]);
const cortado = () => { const ex = NEMESIS(); ex.rounds = ex.rounds.slice(0, 3); return ex.rounds; };

describe('validación de las rondas', () => {
  const w = (over = {}) => ({ name: 'Mi workout', mode: 'workout', rounds: [{ name: 'Ronda 1', exercises: [{ name: 'Burpees', reps: 10 }] }], ...over });
  const ronda = (...exercises) => w({ rounds: [{ exercises }] });

  it('valen todos los de fábrica, y sus ejercicios están en el catálogo', () => {
    for (const fase of Object.values(PLAN)) for (const [s, exs] of Object.entries(fase.sessions || {})) {
      expect(validateSessionExercises(exs), s).toBeNull();
      if (exs[0].mode === 'workout') expect(unknownExercises(exs), s).toEqual([]);
    }
  });

  it.each([
    [w({ rounds: 5 }), /lista de rondas/], [w({ rounds: [] }), /lista de rondas/], [w({ rounds: undefined }), /lista de rondas/],
    [w({ rounds: [{ exercises: [] }] }), /ronda 1 no tiene ejercicios/], [w({ rounds: [null] }), /ronda 1 no tiene ejercicios/],
    [w({ rounds: [{ rest: '30s', exercises: [{ name: 'Burpees', reps: 5 }] }] }), /lleva rest/],
    [w({ sets: 3 }), /sets no va en un workout/], [w({ rest: '1:30' }), /descanso entre rondas "1:30"/],
    [ronda({ name: 'Burpees' }), /no dice cuánto/], [ronda({ reps: 5 }), /no tiene nombre/], [ronda({ name: 'Burpees', reps: 0 }), /no se entienden/],
    [ronda({ name: 'Burpees', reps: 'muchas' }), /no se entienden/], [ronda({ name: 'Carrera', distance: '400 m' }), /lleva distance/],
    [ronda({ name: 'Plancha', duration: '1:30' }), /duración "1:30"/],
    [ronda({ name: 'Burpees', reps: 5 }, { name: 'Descanso', duration: '30s' }), /descanso dentro/],
    [ronda({ name: 'Descanso', duration: '30s', isRest: true }), /no tiene ejercicios/],
    [w({ rounds: Array(51).fill({ exercises: [{ name: 'Burpees', reps: 1 }] }) }), /51 rondas/],
  ])('rechaza %j', (ex, motivo) => expect(validateWorkoutRounds(ex)).toMatch(motivo));

  it('acepta distancias, tiempos, por lado y descansos; y una sesión suelta con uno', () => {
    const ex = ronda({ name: 'Sprint', reps: '2×40 m' }, { name: 'Descanso', duration: '1min 30s', isRest: true }, { name: 'Plancha', duration: '45s' }, { name: 'Zancadas', reps: 10, perSide: true });
    expect(validateSession({ name: 'Suelta', exercises: [ex] })).toBeNull();
  });

  it('rondas con ejercicios en otro modo: se dice, no se guarda a medias', () => {
    expect(validateSessionExercises([{ ...NEMESIS(), mode: 'sets', sets: 3, reps: '5' }])).toMatch(/"mode": "workout"/);
    expect(validateSessionExercises([{ name: 'T', mode: 'tabata', rounds: ['Swing', 'Snatch'] }])).toBeNull();
  });
});

describe('editar el plan', () => {
  let training, settings, progress, programs, edit, quiron;
  const q = sel => document.querySelector(sel);
  const hecho = (id, date, reps, extra = {}, program = 'freeletics') => ({
    id, date, program, phase: 1, session: 'Nemesis', notes: '', exercises: [{ name: 'Nemesis', sets: [{ kg: '', reps }], ...extra }],
  });
  const DB = (workouts = []) => ({
    workouts, bodyLogs: [], runningLogs: [], goals: [], planProposals: [], customPrograms: [], customSessions: [], deletedIds: [], tombstones: [],
    program: 'freeletics', phase: 1, settings: {},
  });
  const aceptar = (db, operations) => {
    const p = edit.addProposal(db, 'edit', { reason: 'Prueba', operations }, { autor: 'Claude' });
    expect(p.error).toBeUndefined();
    const r = edit.acceptProposal(db, p.proposal.id);
    expect(r.error).toBeUndefined();
    programs.reindexCustomPrograms(db); programs.setActiveProgram(db.program);
    return { ...r, resumen: p.proposal.resumen };
  };
  const recortar = { op: 'update_exercise', lane: 'strength', phase: 1, session: 'Nemesis', exercise_name: 'Nemesis', changes: { rounds: cortado() } };
  const abrir = (db, s = 'Nemesis') => {
    training.populateSessions(db, { expand: true });
    q('#trainSession').value = s;
    training.loadSessionTemplate(db, true);
  };
  const campo = () => q('[data-ex="0"][data-set="0"][data-field="reps"]');
  const guardar = (db, date, reps) => { abrir(db); q('#trainDate').value = date; campo().value = reps; training.saveWorkout(db); };
  const panel = db => { settings.render1RMs(db); return q('#rmPanel').textContent; };

  beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-22T12:00:00Z') });
    localStorage.clear();
    vi.stubGlobal('fetch', async url => ({ ok: true, json: async () => json(String(url)) }));
    vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
    document.body.innerHTML = readFileSync('app.html', 'utf8').match(/<body[^>]*>([\s\S]*)<\/body>/)[1].replace(/<script[\s\S]*?<\/script>/g, '');
    (await import('../js/ui/toast.js')).initToast();
    programs = await import('../js/programs.js');
    training = await import('../js/ui/training.js');
    settings = await import('../js/ui/settings.js');
    progress = await import('../js/ui/progress.js');
    edit = await import('../js/plan-edit.js');
    quiron = await import('../js/ui/quiron.js');
    await programs.loadPrograms(DB());
    programs.setActiveProgram('freeletics');
    return () => { vi.useRealTimers(); vi.unstubAllGlobals(); };
  });

  it('un cambio en un workout no toca nada más del plan, ni del historial, y se puede volver a editar', () => {
    const ws = [hecho(1, '2026-12-05', '5R · 8:00')];
    const db = DB(structuredClone(ws));
    const { resumen } = aceptar(db, [recortar]);
    expect(resumen).toEqual(['Fuerza · Fase 1 · Nemesis: Nemesis: 5 rondas: Crunches 50-40-30-20-10, Escaladores 10-20-30-40-50 → Nemesis: 3 rondas: Crunches 50-40-30, Escaladores 10-20-30']);
    const esperado = structuredClone(PLAN);
    esperado[1].sessions.Nemesis[0].rounds = cortado();
    expect(edit.programContent(db.customPrograms[0])).toEqual(esperado);
    expect(programs.getAllPhases().map(f => f.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(db.workouts).toEqual(ws);
    aceptar(db, [{ op: 'update_exercise', lane: 'strength', phase: 1, session: 'Athena', exercise_name: 'Athena', changes: { rest: '20s' } }]);
    esperado[1].sessions.Athena[0].rest = '20s';
    expect(edit.programContent(db.customPrograms[0])).toEqual(esperado);
  });

  it('una operación que dejaría el workout roto se rechaza y no toca nada', () => {
    const db = DB();
    for (const [changes, motivo] of [[{ rounds: 3 }, /lista de rondas/], [{ sets: 3 }, /sets no va/], [{ mode: null }, /"mode": "workout"/],
      [{ rounds: [{ exercises: [{ name: 'Salto mortal', reps: 3 }] }] }, /«Salto mortal» no está en el catálogo/]]) {
      expect(edit.addProposal(db, 'edit', { reason: 'x', operations: [{ ...recortar, changes }] }).error).toMatch(motivo);
    }
    expect(db.planProposals).toEqual([]);
    const nuevo = { name: 'Mi workout', mode: 'workout', rounds: [{ exercises: [{ name: 'Sprint', reps: '100 m' }, { name: 'Standups', reps: 10 }] }] };
    aceptar(db, [{ op: 'set_session', lane: 'strength', phase: 1, session: 'Mío', exercises: [nuevo] }]);
    expect(programs.getPrograms()[1].sessions['Mío']).toEqual([nuevo]);
  });

  it('editar algo ajeno al workout conserva récord, referencia y progreso de fábrica', () => {
    const db = DB([hecho(Date.parse('2026-12-20T10:00:00Z'), '2026-12-20', '5R · 15:00', { version: 2 }), hecho(Date.parse('2026-12-21T10:00:00Z'), '2026-12-21', '5R · 14:00', { version: 2 })]);
    aceptar(db, [{ op: 'update_phase', lane: 'strength', phase: 1, changes: { weeks: 6 } }]);
    expect(panel(db)).toContain('Nemesis · 2×5R · 14:00');
    abrir(db);
    expect(campo().value).toBe('5R · 14:00');
    expect(q('#exerciseList').textContent).toContain('tu récord');
    progress.initProgress(db);
    expect(q('#progressHistory').textContent).toContain('5R · 15:00');
    guardar(db, '2026-12-22', '5R · 13:30');
    expect(db.workouts[2].exercises[0]).toEqual({ name: 'Nemesis', sets: [{ kg: '', reps: '5R · 13:30' }], version: 2 });
  });

  it('con otras rondas empieza de cero; al deshacer vuelve el récord de antes', () => {
    const db = DB([hecho(1, '2026-12-05', '5R · 8:00'), hecho(Date.parse('2026-12-20T10:00:00Z'), '2026-12-20', '5R · 15:00', { version: 2 })]);
    const { snapshot } = aceptar(db, [recortar]);
    expect(panel(db)).toContain('Registra entrenamientos');
    abrir(db);
    expect(campo().value).toBe('');
    guardar(db, '2026-12-22', '3R · 7:00');
    const ex = db.workouts[2].exercises[0];
    expect(ex.variant).toBeTruthy();
    expect(ex.version).toBeUndefined();
    expect(panel(db)).toContain('Nemesis · 1×3R · 7:00');
    // Editar el entreno viejo desde el plan nuevo no lo convierte en uno de las rondas nuevas.
    training.startEdit(db.workouts[1], db);
    expect(campo().value).toBe('5R · 15:00');
    training.saveWorkout(db);
    expect(db.workouts[1].exercises[0]).toEqual({ name: 'Nemesis', sets: [{ kg: '', reps: '5R · 15:00' }], version: 2 });

    edit.restorePlanSnapshot(db, snapshot);
    programs.reindexCustomPrograms(db); programs.setActiveProgram(db.program);
    expect(db.program).toBe('freeletics');
    expect(db.workouts).toHaveLength(3);
    expect(panel(db)).toContain('Nemesis · 1×5R · 15:00');
  });

  it('más rondas que las de fábrica también cuentan como suyas', () => {
    const db = DB();
    const ex = NEMESIS(); ex.rounds.push(structuredClone(ex.rounds[4]));
    aceptar(db, [{ ...recortar, changes: { rounds: ex.rounds } }]);
    guardar(db, '2026-12-22', '6R · 20:00');
    expect(panel(db)).toContain('6R · 20:00');
  });

  it('lo que apuntan Quirón o un agente lleva la huella del plan activo, y el historial lo dice', async () => {
    const { applyWorkout } = await import('../js/data.js');
    const { makeToolExecutor } = await import('../js/ai/tools.js');
    const db = DB([hecho(Date.parse('2026-12-20T10:00:00Z'), '2026-12-20', '5R · 15:00', { version: 2 })]);
    const w = { date: '2026-12-22', session: 'Nemesis', exercises: [{ name: 'Nemesis', sets: [{ reps: '3R · 7:00' }] }, { name: 'Flexiones', sets: [{ reps: '10' }] }] };
    aceptar(db, [recortar]);
    applyWorkout(db, w);
    expect(db.workouts[1].exercises.map(e => Boolean(e.variant))).toEqual([true, false]);
    expect(panel(db)).toContain('3R · 7:00');
    const t = await makeToolExecutor(db)('get_exercise_history', { name: 'Nemesis' });
    expect(t).toMatch(/5R · 15:00 \(otra versión del workout/);
    expect(t).toMatch(/3R · 7:00$/m);
  });

  it('un entreno guardado se edita entero aunque su sesión ya tenga otros ejercicios', () => {
    const w = hecho(Date.parse('2026-12-20T10:00:00Z'), '2026-12-20', '5R · 8:00', { version: 2 });
    const db = DB([structuredClone(w)]);
    aceptar(db, [{ op: 'set_session', lane: 'strength', phase: 1, session: 'Nemesis', exercises: [{ name: 'Crunches', sets: 3, reps: '20' }, NEMESIS()] }]);
    abrir(db);
    // El tiempo sale en su ejercicio, no en las repeticiones del que ahora ocupa su sitio.
    expect(campo().value).toBe('');
    expect(q('[data-ex="1"][data-set="0"][data-field="reps"]').value).toBe('5R · 8:00');
    training.startEdit(db.workouts[0], db);
    training.saveWorkout(db);
    expect(db.workouts).toHaveLength(1);
    expect(db.workouts[0].exercises).toEqual(w.exercises);
    // Y al terminar, la sesión vuelve a ser la del plan.
    abrir(db);
    expect(document.querySelectorAll('#exerciseList .ex-card')).toHaveLength(2);
  });

  it('Quirón edita un plan que no cabe en su respuesta mandando solo los cambios', () => {
    const base = programs.getProgramById('freeletics');
    const { lane, ...op } = recortar;
    const r = quiron.applyPlanOps(base, [op]);
    expect(r.summary).toContain('3 rondas');
    const db = DB();
    const { action } = programs.applyProgramProposal(db, { program: r.program, basedOn: 'freeletics' });
    expect(action).toBe('fork');
    const esperado = structuredClone(PLAN);
    esperado[1].sessions.Nemesis[0].rounds = cortado();
    expect(edit.programContent(db.customPrograms[0])).toEqual(esperado);
    expect(base).toEqual(PLAN);
    expect(quiron.applyPlanOps(base, undefined).error).toMatch(/operations/);
    expect(quiron.applyPlanOps(base, [{ op: 'set_days', days: [1] }]).error).toMatch(/Programación semanal/);
    expect(quiron.applyPlanOps(base, [{ ...op, changes: { rounds: 3 } }]).error).toMatch(/lista de rondas/);
  });
});
