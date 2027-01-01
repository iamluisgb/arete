// El plan de Freeletics: cada workout está completo, sus ejercicios existen en el catálogo, lo que
// no es de Freeletics no se presenta como tal, y lo entrenado con la versión anterior sigue
// abriéndose y contando. Las fuentes de cada workout están en docs/FREELETICS.md.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolveExercise } from '../js/exercise-ontology.js';
import { lookupMedia } from '../js/ui/exercise-pict.js';

const PLAN = JSON.parse(readFileSync('programs/freeletics.json', 'utf8'));
const CATALOGO = JSON.parse(readFileSync('programs.json', 'utf8'));
const FASES = Object.entries(PLAN).filter(([k]) => k !== '_meta');
const esGods = f => f.name.startsWith('Gods');
const GODS = Object.fromEntries(FASES.filter(([, f]) => esGods(f)).flatMap(([, f]) => Object.entries(f.sessions)));
const PROPIAS = FASES.filter(([, f]) => !esGods(f)).flatMap(([, f]) => Object.entries(f.sessions));

// Rondas y total por ejercicio de cada workout, según docs/FREELETICS.md.
const ESPERADO = {
  Aphrodite: [5, { Burpees: 150, Sentadillas: 150, 'Sit-ups': 150 }],
  Prometheus: [5, { Escaladores: 110, Flexiones: 39, 'Sit-ups': 110, Sentadillas: 110, 'Jumping Jacks': 250 }],
  Nemesis: [5, { Crunches: 150, Escaladores: 150 }],
  Morpheus: [5, { Flexiones: 34, Zancadas: 70, 'Jumping Jacks': 140 }],
  Nyx: [3, { 'Sit-ups': 45, 'Elevación de piernas': 45, Standups: 45 }],
  Athena: [5, { Escaladores: 75, 'Sit-ups': 75, Sentadillas: 75 }],
  Krios: [3, { Dominadas: 45, Sentadillas: 45, 'Sit-ups': 45 }],
  Persephone: [3, { Zancadas: 60, Burpees: 60, 'Elevación de piernas': 60 }],
  Poseidon: [4, { Dominadas: 50, Flexiones: 50 }],
  Hermes: [4, { Sprint: '480 m', Flexiones: 80 }],
  Thanatos: [4, { Flexiones: 80, 'Sit-ups': 60, Escaladores: 200, Standups: 40, Burpees: 60 }],
  Atlas: [1, { Carrera: '2 km', Sentadillas: 50, Burpees: 50, Escaladores: 50, 'Elevación de piernas': 50, Saltos: 100 }],
  Hades: [3, { Burpees: 150, Dominadas: 45, Flexiones: 45, Sprint: '240 m' }],
  Metis: [3, { Burpees: 45, Escaladores: 45, Saltos: 45 }],
  Venus: [4, { Flexiones: 200, Crunches: 80, Sentadillas: 200 }],
  Gaia: [10, { 'Jumping Jacks': 400, Saltos: 300, Escaladores: 200, Standups: 100 }],
  Dione: [3, { 'Jumping Jacks': 450, Burpees: 150, 'Elevación de piernas': 150, 'Sit-ups': 150 }],
  Kentauros: [6, { 'Zancadas caminando': '240 m', Saltos: 120, 'Burpees con salto de rana': '240 m' }],
  Helios: [1, { Burpees: 200, Zancadas: 250, Escaladores: 300, 'Sit-ups': 125 }],
  Apollon: [3, { Burpees: 60, Sprint: '1200 m', Sentadillas: 60 }],
  Ares: [5, { Dominadas: 35, 'Sit-ups': 35, Sprint: '400 m' }],
  Uranos: [1, { Carrera: '2 km', Burpees: 50, Dominadas: 50, Escaladores: 50, Flexiones: 50, Saltos: 100 }],
  Zeus: [4, { 'Flexiones de manos': 40, Dominadas: 80, Flexiones: 120, 'Sit-ups': 160, Sentadillas: 200 }],
  Artemis: [1, { Burpees: 100, Dominadas: 50, Flexiones: 100, Sentadillas: 150 }],
  Kronos: [1, { Flexiones: 100, 'Sit-ups': 200, Sentadillas: 300, 'Elevación de piernas': 200, Dominadas: 100 }],
};

describe('plan de Freeletics: estructura', () => {
  it('están los workouts verificados, y solo esos', () => {
    expect(Object.keys(GODS).sort()).toEqual(Object.keys(ESPERADO).sort());
  });

  it.each(Object.entries(GODS))('%s: rondas completas, numeradas y con objetivo en cada ejercicio', (nombre, exs) => {
    expect(exs).toHaveLength(1);
    const [w] = exs;
    expect(w.name).toBe(nombre);
    expect(w.mode).toBe('workout');
    expect(w.rounds.map(r => r.name)).toEqual(w.rounds.map((_, i) => `Ronda ${i + 1}`));
    if (w.rest) expect(w.rest).toMatch(/^\d+s$/);
    for (const r of w.rounds) {
      expect(r.exercises.length).toBeGreaterThan(0);
      for (const e of r.exercises) {
        if (e.isRest) expect(e).toEqual({ name: 'Descanso', duration: expect.stringMatching(/^\d+s$/), isRest: true });
        else expect(String(e.reps)).toMatch(/^([1-9]\d*|([1-9]\d*×)?[1-9]\d* k?m)$/);
      }
    }
  });

  it.each(Object.entries(ESPERADO))('%s: rondas y totales', async (nombre, [rondas, totales]) => {
    const { workoutTotals } = await import('../js/ui/training.js');
    const [w] = GODS[nombre];
    expect(w.rounds).toHaveLength(rondas);
    expect(Object.fromEntries(workoutTotals(w).map(t => [t.name, t.total])))
      .toEqual(Object.fromEntries(Object.entries(totales).map(([k, v]) => [k, String(v)])));
  });

  it('cada ejercicio está en la ontología; todos tienen imagen', () => {
    const nombres = new Set(Object.values(GODS).flatMap(([w]) => w.rounds.flatMap(r => r.exercises))
      .filter(e => !e.isRest).map(e => e.name));
    expect([...nombres].filter(n => !resolveExercise(n))).toEqual([]);
    expect([...nombres].filter(n => !lookupMedia(n))).toEqual([]);
  });

  it('Apollon descansa 90 s entre rondas y Thanatos hace 20 flexiones por ronda', () => {
    expect(GODS.Apollon[0].rest).toBe('90s');
    for (const r of GODS.Thanatos[0].rounds) expect(r.exercises[0]).toEqual({ name: 'Flexiones', reps: 20 });
  });

  it('Hera e Iris no están: retirados y no verificables en la app actual', () => {
    expect(Object.keys(GODS)).not.toContain('Hera');
    expect(Object.keys(GODS)).not.toContain('Iris');
  });

  it('lo que no es de Freeletics está en fases que lo dicen, y no se ha borrado nada', () => {
    for (const [, f] of FASES.filter(([, f]) => !esGods(f))) {
      expect(f.name).toMatch(/^Calistenia — /);
      expect(f.desc).toMatch(/No (es|son) de Freeletics/);
    }
    expect(PROPIAS.map(([n]) => n)).toEqual(['Tec-Burpee', 'Tec-Pushup', 'Tec-Squat', 'Tec-Pullup',
      'HIIT-1 (Clásico)', 'HIIT-2 (Aguja)', 'HIIT-3 (Tempo)', 'HIIT-4 (EMOM 10min)', 'HIIT-5 (AMRAP)',
      'Pino y dominadas']);
    expect(PLAN._meta.desc).toMatch(/^No afiliado a Freeletics/);
  });
});

// Las sesiones tal como se guardaban antes del cambio: fase, nombre y un resultado.
const ANTES = [
  ...['Aphrodite', 'Prometheus', 'Nemesis', 'Morpheus', 'Nyx', 'Athena', 'Krios'].map(s => [1, s]),
  ...['Persephone', 'Triton', 'Hermes'].map(s => [2, s]),
  ...['Thanatos', 'Atlas', 'Hades'].map(s => [3, s]),
  ...['Tec-Burpee', 'Tec-Pushup', 'Tec-Squat', 'Tec-Pullup'].map(s => [4, s]),
  ...['HIIT-1 (Clásico)', 'HIIT-2 (Aguja)', 'HIIT-3 (Tempo)', 'HIIT-4 (EMOM 10min)', 'HIIT-5 (AMRAP)'].map(s => [5, s]),
];
const guardado = (id, date, phase, session, reps = '3R · 18:32') => ({
  id, date, program: 'freeletics', phase, session, notes: '', exercises: [{ name: session, sets: [{ kg: '', reps }] }],
});

describe('plan de Freeletics: el historial anterior', () => {
  let training, programs, plan;
  const DB = (workouts, phase) => ({
    workouts, bodyLogs: [], runningLogs: [], customPrograms: [], customSessions: [], deletedIds: [],
    program: 'freeletics', phase, settings: {},
  });

  beforeEach(async () => {
    vi.resetModules();
    localStorage.clear();
    document.body.innerHTML = `
      <span id="phaseName"></span><select id="trainSession"></select><select id="historyFilter"></select>
      <div id="prefillBanner"><span id="prefillText"></span></div><div id="sessionOverview"></div>
      <div id="exerciseDots"></div><div id="exerciseList"></div>
      <div id="saveBar"><textarea id="trainNotes"></textarea><button id="saveWorkoutBtn"></button></div>
      <input id="trainDate" type="date"><div id="prCelebration"><div id="prList"></div></div><div id="toastContainer"></div>`;
    vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
    vi.stubGlobal('fetch', async url => {
      const f = String(url).replace(/^.*?(programs(?:\/[\w-]+)?\.json).*$/, '$1');
      return { ok: true, json: async () => (f === 'programs.json' ? CATALOGO : JSON.parse(readFileSync(f, 'utf8'))) };
    });
    (await import('../js/ui/toast.js')).initToast();
    programs = await import('../js/programs.js');
    training = await import('../js/ui/training.js');
    plan = await import('../js/plan.js');
    await programs.loadPrograms(DB([], 1));
    programs.setActiveProgram('freeletics');
  });

  it('cada sesión antigua corresponde a una que sigue en el plan', () => {
    for (const [fase, s] of ANTES) {
      const hoy = programs.currentSessionOf(guardado(1, '2026-12-01', fase, s));
      expect(PLAN[hoy.phase].sessions[hoy.session], `${fase} · ${s}`).toBeTruthy();
    }
  });

  it('cuentan para el bloque de su fase, incluida la que cambió de sitio', () => {
    const db = DB(['Persephone', 'Triton', 'Hermes'].map((s, i) => guardado(i + 1, `2026-12-0${i + 1}`, 2, s)), 2);
    const st = plan.planStatus(db, new Date('2026-12-05T10:00:00'));
    expect([st.done, st.week, st.weekDone]).toEqual([3, 2, 0]);
  });

  it.each(ANTES)('se abre para editar y conserva lo grabado: fase %i · %s', (fase, s) => {
    const w = guardado(7, '2026-12-01', fase, s);
    const db = DB([w], 1);
    training.populateSessions(db);
    training.startEdit(w, db);
    expect(document.getElementById('trainSession').value).toBe(s);
    expect(document.querySelector('[data-ex="0"][data-set="0"][data-field="reps"]').value).toBe('3R · 18:32');
    expect(db.workouts[0]).toEqual(guardado(7, '2026-12-01', fase, s));
  });

  it('Hera e Iris retirados: el entreno guardado se abre, se edita y no cambia', () => {
    for (const s of ['Hera', 'Iris']) {
      const w = guardado(9, '2026-12-28', 7, s);
      const db = DB([w], 7);
      training.populateSessions(db);
      training.startEdit(w, db);
      expect(document.getElementById('trainSession').value).toBe(s);
      expect(document.querySelector('[data-ex="0"][data-set="0"][data-field="reps"]').value).toBe('3R · 18:32');
      expect(db.workouts[0]).toEqual(w);
    }
  });

  it('«Triton» sigue siendo la última vez de la sesión que hoy se llama de otra forma', () => {
    const db = DB([guardado(1, '2026-12-01', 2, 'Triton')], 5);
    training.populateSessions(db);
    document.getElementById('trainSession').value = 'Pino y dominadas';
    training.loadSessionTemplate(db, true);
    expect(document.getElementById('sessionOverview').textContent).toContain('Última vez');
  });

  it('el resumen enseña qué tiene el workout antes de empezar', () => {
    const db = DB([], 1);
    training.populateSessions(db);
    document.getElementById('trainSession').value = 'Prometheus';
    training.loadSessionTemplate(db, true);
    const t = document.getElementById('sessionOverview').textContent;
    expect(t).toContain('5 rondas');
    expect(t).toContain('Jumping Jacks250');
  });
});
