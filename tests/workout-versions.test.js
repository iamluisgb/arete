// Los workouts corregidos empiezan de cero: un tiempo de la versión anterior no es récord, ni
// progreso, ni referencia. El historial no se toca. Los 11 del PR #23 son versión 2; Apollon entra
// también en la versión 2 al pasar a 90 s de descanso (con su propia fecha de corte).
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { CORRECTED_WORKOUTS, FACTORY_SIGNATURES, FACTORY_ROUNDS, isOldVersionResult, roundsSignature, workoutVersion, workoutVariant } from '../js/workout-versions.js';

const PLAN = JSON.parse(readFileSync('programs/freeletics.json', 'utf8'));
const NOMBRES = Object.keys(CORRECTED_WORKOUTS);
const faseDe = s => Number(Object.keys(PLAN).find(k => PLAN[k].sessions?.[s]));
const V243 = Date.parse('2026-12-19T10:03:00Z');
const V277 = Date.parse('2027-01-02T10:00:00Z');
const RETIRADOS = ['Hera', 'Iris'];

const hecho = (session, id, date, reps, extra = {}) => ({
  id, date, program: 'freeletics', phase: faseDe(session), session, notes: '',
  exercises: [{ name: session, sets: [{ kg: '', reps }], ...extra }],
});
const viejo = (w) => isOldVersionResult(w, w.exercises[0]);

describe('de qué versión es un resultado', () => {
  it('son los 12 corregidos, con las rondas que tienen hoy en el plan y su versión', () => {
    expect(NOMBRES).toHaveLength(12);
    for (const [n, rondas] of Object.entries(CORRECTED_WORKOUTS)) {
      expect(PLAN[faseDe(n)].sessions[n][0].rounds, n).toHaveLength(rondas);
      expect(workoutVersion(PLAN[faseDe(n)].sessions[n][0]), n).toBe(2);
    }
    expect(workoutVersion(PLAN[1].sessions.Aphrodite[0])).toBeUndefined();
  });

  it.each(NOMBRES)('%s: lo anterior no cuenta, lo que lleva la marca sí', (n) => {
    const R = CORRECTED_WORKOUTS[n];
    expect(viejo(hecho(n, Date.parse('2026-12-10T18:00:00Z'), '2026-12-10', `${R}R · 12:00`))).toBe(true);
    expect(viejo(hecho(n, V243 + 9e6, '2026-12-20', `${R}R · 12:00`, { version: 2 }))).toBe(false);
    expect(viejo(hecho(n, V243 + 9e6, '2026-12-20', '12:00', { version: 2 }))).toBe(false);
  });

  it('Apollon: lo guardado antes de la corrección es antiguo; la versión 2 (90 s) cuenta', () => {
    expect(viejo(hecho('Apollon', V243 + 9e6, '2026-12-20', '3R · 25:00'))).toBe(true);
    expect(viejo(hecho('Apollon', V277 - 9e6, '2026-12-31', '3R · 25:00'))).toBe(true);
    expect(viejo(hecho('Apollon', V277, '2027-01-02', '3R · 25:00', { version: 2 }))).toBe(false);
  });

  it('sin marca pero guardado con v243: cuenta si encaja con el workout de hoy', () => {
    expect(viejo(hecho('Nemesis', V243 + 6e4, '2026-12-19', '5R · 14:10'))).toBe(false);
    expect(viejo(hecho('Nemesis', V243 + 6e4, '2026-12-19', '14:10'))).toBe(false);
    expect(viejo(hecho('Nemesis', V243 - 6e4, '2026-12-19', '5R · 14:10'))).toBe(true);   // aún v242
    expect(viejo(hecho('Nemesis', V243 + 6e4, '2026-12-18', '5R · 14:10'))).toBe(true);   // hecho antes
  });

  it('sin marca y de un dispositivo sin actualizar: lo delatan las rondas o la falta de tiempo', () => {
    expect(viejo(hecho('Thanatos', V243 + 9e8, '2026-12-29', '6R · 21:05'))).toBe(true);
    expect(viejo(hecho('Atlas', V243 + 9e8, '2026-12-29', '3R · 30:00'))).toBe(true);
    expect(viejo(hecho('Morpheus', V243 + 9e8, '2026-12-29', '3R · 9:00'))).toBe(true);
    expect(viejo(hecho('Krios', V243 + 9e8, '2026-12-29', '3'))).toBe(true);
  });

  it('más rondas de las que tiene no cuenta ni con marca', () => {
    expect(viejo(hecho('Thanatos', V243 + 9e6, '2026-12-20', '6R · 21:05', { version: 2 }))).toBe(true);
  });

  it('el resto no cambia: Aphrodite, Triton, los nuevos y cualquier ejercicio', () => {
    for (const name of ['Aphrodite', 'Triton', 'Pino y dominadas', 'Zeus', 'Hera', 'Iris', 'Sentadilla', 'constructor']) {
      const w = { id: 1, date: '2026-01-01', exercises: [{ name, sets: [{ kg: '', reps: '3R · 12:00' }] }] };
      expect(viejo(w), name).toBe(false);
    }
  });
});

describe('huella de los workouts de fábrica', () => {
  const deFabrica = ['arete', 'freeletics', 'kettlebell'].flatMap(f => Object.values(JSON.parse(readFileSync(`programs/${f}.json`, 'utf8')))
    .flatMap(fase => Object.values(fase.sessions || {}).flat()).filter(ex => ex.mode === 'workout'));

  // Si falla: ha cambiado un workout de fábrica y sus tiempos guardados son de otro. Antes de
  // actualizar la huella hay que decidir qué pasa con ellos (VERSION y CORRECTED_WORKOUTS).
  // Hera e Iris se retiraron del plan (no existen en la app actual) pero su huella y sus rondas
  // siguen en las tablas para que los tiempos guardados se sigan comparando y leyendo enteros.
  const sinRetirados = o => Object.fromEntries(Object.entries(o).filter(([n]) => !RETIRADOS.includes(n)));
  it('la tabla es la de los planes, más los dos retirados conservados', () => {
    expect(Object.fromEntries(deFabrica.map(ex => [ex.name, roundsSignature(ex)]))).toEqual(sinRetirados(FACTORY_SIGNATURES));
    expect(Object.fromEntries(deFabrica.map(ex => [ex.name, ex.rounds.length]))).toEqual(sinRetirados(FACTORY_ROUNDS));
    expect(FACTORY_ROUNDS).toMatchObject(CORRECTED_WORKOUTS);
    for (const n of RETIRADOS) { expect(FACTORY_SIGNATURES[n], n).toBeTruthy(); expect(FACTORY_ROUNDS[n], n).toBeGreaterThan(0); }
    for (const ex of deFabrica) expect(workoutVariant(ex), ex.name).toBeUndefined();
  });

  it('cambia con lo que se hace, no con cómo está escrito', () => {
    const n = () => structuredClone(PLAN[1].sessions.Nemesis[0]);
    const con = f => { const ex = n(); f(ex); return workoutVariant(ex); };
    expect(con(ex => { ex.desc = 'Otra nota'; ex.rounds[0].name = 'Primera'; ex.rounds[0].exercises[0].reps = '50'; })).toBeUndefined();
    for (const f of [ex => ex.rounds.pop(), ex => { ex.rest = '30s'; }, ex => { ex.rounds[0].exercises[0].reps = 40; }, ex => ex.rounds[0].exercises.reverse()]) expect(con(f)).toBeTruthy();
    expect(workoutVariant({ name: 'Nemesis', sets: 3, reps: '5' })).toBeUndefined();
  });
});

describe('dónde se aplica', () => {
  let training, progress, settings, history, programs;
  const q = sel => document.querySelector(sel);
  const DB = (workouts, phase) => ({
    workouts, bodyLogs: [], runningLogs: [], customPrograms: [], customSessions: [], deletedIds: [], tombstones: [],
    program: 'freeletics', phase, settings: {},
  });
  const abrir = (db, s) => {
    training.populateSessions(db, { expand: true });
    q('#trainSession').value = s;
    training.loadSessionTemplate(db, true);
  };
  const campo = () => q('[data-ex="0"][data-set="0"][data-field="reps"]');
  const guardar = (db, s, date, reps) => {
    abrir(db, s); q('#trainDate').value = date; campo().value = reps; training.saveWorkout(db);
  };

  beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-21T12:00:00Z') });
    localStorage.clear();
    document.body.innerHTML = `
      <span id="phaseName"></span><select id="trainSession"></select><select id="historyFilter"></select>
      <div id="prefillBanner"><span id="prefillText"></span></div><div id="sessionOverview"></div>
      <div id="exerciseDots"></div><div id="exerciseList"></div>
      <div id="saveBar"><textarea id="trainNotes"></textarea><button id="saveWorkoutBtn"></button></div>
      <input id="trainDate" type="date"><div id="prCelebration"><div id="prList"></div></div><div id="toastContainer"></div>
      <select id="progressExercise"></select><div id="progressExList"></div><div id="progressChart"></div>
      <div id="progressStats"></div><div id="progressHistory"></div>
      <div id="rmTitle"></div><div id="rmPanel"></div>`;
    vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
    vi.stubGlobal('fetch', async url => {
      const f = String(url).replace(/^.*?(programs(?:\/[\w-]+)*\.json).*$/, '$1');
      return { ok: true, json: async () => JSON.parse(readFileSync(f, 'utf8')) };
    });
    (await import('../js/ui/toast.js')).initToast();
    programs = await import('../js/programs.js');
    training = await import('../js/ui/training.js');
    progress = await import('../js/ui/progress.js');
    settings = await import('../js/ui/settings.js');
    history = await import('../js/ui/history.js');
    await programs.loadPrograms(DB([], 1));
    programs.setActiveProgram('freeletics');
    return () => { vi.useRealTimers(); vi.unstubAllGlobals(); };
  });

  it.each(NOMBRES)('%s: al abrirlo no hay tiempo precargado, ni «Anterior», ni última vez', (n) => {
    const db = DB([hecho(n, 1, '2026-12-05', '6R · 21:05'), hecho(n, 2, '2026-12-08', `${CORRECTED_WORKOUTS[n]}R · 20:00`)], faseDe(n));
    abrir(db, n);
    expect(campo().value).toBe('');
    expect(q('#exerciseList').textContent).not.toMatch(/Anterior|récord/);
    expect(q('#prefillBanner').style.display).toBe('none');
    training.populateSessions(db);
    expect(q('#sessionOverview').textContent).not.toContain('Última vez');
  });

  it('el primer tiempo nuevo es el de referencia aunque sea peor, y solo lo bate otro nuevo', () => {
    const db = DB([hecho('Nemesis', 1, '2026-12-05', '5R · 8:00')], 1);
    guardar(db, 'Nemesis', '2026-12-20', '5R · 15:00');
    expect(db.workouts[1].exercises[0]).toEqual({ name: 'Nemesis', sets: [{ kg: '', reps: '5R · 15:00' }], version: 2 });
    abrir(db, 'Nemesis');
    expect(campo().value).toBe('5R · 15:00');
    expect(q('#exerciseList').textContent).not.toContain('8:00');
    vi.setSystemTime(new Date('2026-12-21T12:00:01Z'));
    guardar(db, 'Nemesis', '2026-12-21', '5R · 16:00');
    abrir(db, 'Nemesis');
    expect(q('#exerciseList').textContent).toContain('récord: 5R · 15:00');
  });

  it('Récords personales y Progreso: fuera los antiguos, dentro los nuevos', () => {
    const db = DB([hecho('Thanatos', 1, '2026-12-05', '6R · 21:05'), hecho('Nemesis', 2, '2026-12-06', '5R · 8:00')], 1);
    settings.render1RMs(db);
    expect(q('#rmPanel').textContent).toContain('Registra entrenamientos');
    progress.initProgress(db);
    expect([...q('#progressExercise').options]).toHaveLength(0);

    db.workouts.push(hecho('Thanatos', V243 + 9e6, '2026-12-20', '4R · 30:00', { version: 2 }));
    settings.render1RMs(db);
    expect(q('#rmPanel').textContent).toContain('Thanatos · 1×4R · 30:00');
    expect(q('#rmPanel').textContent).not.toContain('6R');
    progress.initProgress(db);
    expect([...q('#progressExercise').options].map(o => o.value)).toEqual(['Thanatos']);
    expect(q('#progressHistory').textContent).toContain('4R · 30:00');
    expect(q('#progressHistory').textContent).not.toContain('6R');
  });

  it('Aphrodite conserva récords, referencia y progreso', () => {
    const db = DB([hecho('Aphrodite', 1, '2026-11-01', '5R · 18:00'), hecho('Aphrodite', 2, '2026-12-05', '5R · 20:00')], 1);
    abrir(db, 'Aphrodite');
    expect(campo().value).toBe('5R · 20:00');
    expect(q('#exerciseList').textContent).toContain('récord: 5R · 18:00');
    settings.render1RMs(db);
    expect(q('#rmPanel').textContent).toContain('Aphrodite · 2×');
    progress.initProgress(db);
    expect(q('#progressHistory').textContent).toContain('5R · 18:00');
  });

  it('una sesión antigua se edita, sigue siendo antigua y no pierde nada', () => {
    const w = hecho('Nemesis', 1, '2026-12-05', '5R · 8:00');
    const db = DB([structuredClone(w)], 1);
    training.populateSessions(db);
    training.startEdit(db.workouts[0], db);
    expect(campo().value).toBe('5R · 8:00');
    campo().value = '5R · 8:30';
    training.saveWorkout(db);
    expect(db.workouts).toHaveLength(1);
    expect(db.workouts[0]).toMatchObject({ id: 1, date: '2026-12-05', session: 'Nemesis' });
    expect(db.workouts[0].exercises[0]).toEqual({ name: 'Nemesis', sets: [{ kg: '', reps: '5R · 8:30' }] });
    expect(viejo(db.workouts[0])).toBe(true);
  });

  it('editar una nueva conserva su marca', () => {
    const db = DB([hecho('Nemesis', V243 + 9e6, '2026-12-20', '5R · 15:00', { version: 2 })], 1);
    training.populateSessions(db);
    training.startEdit(db.workouts[0], db);
    campo().value = '5R · 14:30';
    training.saveWorkout(db);
    expect(db.workouts[0].exercises[0]).toMatchObject({ version: 2, sets: [{ reps: '5R · 14:30' }] });
  });

  it('mirar, abrir y calcular no modifica ninguna sesión guardada, y siguen contando', async () => {
    const ws = NOMBRES.map((n, i) => hecho(n, i + 1, `2026-12-0${(i % 9) + 1}`, '3R · 18:00'));
    const db = DB(structuredClone(ws), 2);
    for (const n of NOMBRES) { db.phase = faseDe(n); abrir(db, n); }
    settings.render1RMs(db); progress.initProgress(db);
    expect(db.workouts).toEqual(ws);
    expect(history.groupSets(db.workouts[0].exercises[0].sets)).toEqual(['1×3R · 18:00']);
    const { planStatus } = await import('../js/plan.js');
    const f2 = DB(ws.filter(w => w.phase === 2), 2);
    expect(planStatus(f2, new Date('2026-12-10T10:00:00')).weekDone).toBe(2);
  });

  it('Quirón y el MCP ven el historial entero, con los antiguos señalados', async () => {
    const { makeToolExecutor } = await import('../js/ai/tools.js');
    const { lastStrengthSessions } = await import('../js/ai/metrics.js');
    const db = DB([hecho('Nemesis', 1, '2026-12-05', '5R · 8:00'), hecho('Nemesis', V243 + 9e6, '2026-12-20', '5R · 15:00', { version: 2 }),
      hecho('Aphrodite', 2, '2026-12-01', '5R · 18:00')], 1);
    const run = makeToolExecutor(db);
    for (const txt of [await run('get_exercise_history', { name: 'nemesis' }), await run('get_workouts', {}), lastStrengthSessions(db.workouts).join('\n')]) {
      expect(txt).toMatch(/5R · 8:00 \(versión anterior/);
      expect(txt).toMatch(/5R · 15:00($|\n)/);
      expect(txt).not.toMatch(/18:00 \(/);
    }
  });

  it('Quirón y el MCP dicen que un tiempo sin rondas está completo, salvo si no se sabe', async () => {
    const { makeToolExecutor } = await import('../js/ai/tools.js');
    const { buildSnapshot } = await import('../js/ai/context.js');
    const kb = JSON.parse(readFileSync('programs/kettlebell.json', 'utf8'));
    const db = DB([hecho('Aphrodite', 1, '2026-12-01', '18:00'), hecho('Nemesis', 2, '2026-12-05', '8:00'), hecho('Atlas', V243 + 9e6, '2026-12-20', '9:00'),
      hecho('Zeus', 3, '2026-12-02', '4R · 20:00'), hecho('Tormenta Perfecta', 4, '2026-12-02', '11:00'), hecho('Circuito', 5, '2026-12-02', '12:00'),
      hecho('AMRAP 5min — Bloque 1', 6, '2026-12-02', '5:00'), hecho('Plancha', 7, '2026-12-02', '1:30')], 1);
    for (const txt of [await makeToolExecutor(db, { getPrograms: () => kb })('get_workouts', {}), buildSnapshot(db, { programs: kb }, new Date('2026-12-21T10:00:00Z'))]) {
      expect(txt).toContain('Aphrodite: 18:00 (completo: 5 rondas)');
      expect(txt).toContain('Atlas: 9:00 (completo: 1 ronda)');
      expect(txt).toContain('Tormenta Perfecta: 11:00 (completo: 4 rondas)');
      expect(txt).toMatch(/Nemesis: 8:00 \(versión anterior/);
      expect(txt.match(/\(completo/g)).toHaveLength(3);
    }
  });
});
