// Récords por tiempo: un solo cálculo para la insignia de la ficha y el panel Récords personales.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseTimeResult, isBetterTime, bestTimeResult, isTimeTrial, prescribedRounds } from '../js/workout-records.js';
import { workoutVariant } from '../js/workout-versions.js';

const V243 = Date.parse('2026-12-19T10:03:00Z');
const hecho = (name, id, date, reps, { phase = 1, program = 'freeletics', ...extra } = {}) => ({
  id, date, program, phase, session: name, notes: '', exercises: [{ name, sets: [{ kg: '', reps }], ...extra }],
});

describe('leer y comparar un tiempo', () => {
  it.each([
    ['5R · 18:32', { rounds: 5, secs: 1112 }], ['18:32', { rounds: 0, secs: 1112 }],
    ['1R · 1:02:33', { rounds: 1, secs: 3753 }], ['62:33', { rounds: 0, secs: 3753 }],
    ['3:20 (R3/8)', null], ['0R · 2:00', null], ['12', null], ['', null], [undefined, null], ['2min', null],
  ])('%s', (txt, r) => expect(parseTimeResult(txt)).toEqual(r));

  it('más rondas gana; con las mismas, menos tiempo; el empate no es mejor', () => {
    const t = parseTimeResult;
    expect(isBetterTime(t('5R · 19:00'), t('5R · 20:00'))).toBe(true);
    expect(isBetterTime(t('5R · 20:00'), t('4R · 10:00'))).toBe(true);
    expect(isBetterTime(t('5R · 9:59'), t('5R · 10:00'))).toBe(true);
    expect(isBetterTime(t('5R · 20:00'), t('5R · 20:00'))).toBe(false);
  });

  it('un aguante no va contra el reloj aunque se escriba igual', () => {
    const ex = (name, reps, extra) => ({ name, sets: [{ kg: '', reps }], ...extra });
    expect(isTimeTrial(ex('Plancha', '1:30'))).toBe(false);
    expect(isTimeTrial(ex('Plancha', '1:30'), { name: 'Plancha', sets: 1, reps: '2min' })).toBe(false);
    expect(isTimeTrial(ex('Mi circuito', '14:20'), { mode: 'workout' })).toBe(true);
    expect(isTimeTrial(ex('HIIT-1', '14:20', { type: 'hiit' }))).toBe(true);
    expect(isTimeTrial(ex('Tormenta Perfecta', '4R · 14:20'))).toBe(true);
  });

  it('deja fuera los de la versión anterior', () => {
    const db = { workouts: [hecho('Nemesis', 1, '2026-12-05', '5R · 8:00'), hecho('Nemesis', V243 + 9e6, '2026-12-20', '5R · 15:00', { version: 2 })] };
    expect(bestTimeResult(db, 'Nemesis')).toMatchObject({ bestStr: '5R · 15:00', count: 1 });
    expect(bestTimeResult(db, 'Zeus')).toBeNull();
  });
});

describe('un tiempo sin rondas es el workout completo', () => {
  const mejor = (name, tiempos, opts, extra = () => ({})) => bestTimeResult(
    { workouts: tiempos.map((t, i) => hecho(name, i + 1, `2026-12-0${i + 1}`, t, extra(i))) }, name, opts)?.bestStr;

  it('se compara con las rondas prescritas', () => {
    expect(mejor('Aphrodite', ['18:00', '5R · 20:00'])).toBe('18:00');
    expect(mejor('Aphrodite', ['5R · 17:00', '18:00'])).toBe('5R · 17:00');
    expect(mejor('Aphrodite', ['4R · 10:00', '18:00'])).toBe('18:00');
    expect(mejor('Aphrodite', ['0R · 2:00', '18:00'])).toBe('18:00');
  });

  it('rondas de cada modo; sin número fijo, ninguna', () => {
    const e = [{ name: 'X', reps: 5 }];
    expect(prescribedRounds({ mode: 'workout', rounds: [{}, {}] })).toBe(2);
    expect(prescribedRounds({ mode: 'rounds', count: 4, exercises: e })).toBe(4);
    expect(prescribedRounds({ type: 'hiit', rounds: 3, exercises: e })).toBe(3);
    expect(prescribedRounds({ type: 'hiit', exercises: e })).toBe(1);
    for (const def of [{ mode: 'rounds', count: 0, exercises: e }, { type: 'hiit', mode: 'amrap', exercises: e }, { mode: 'emom', exercises: e },
      { mode: 'tabata', rounds: [1, 2, 3] }, { mode: 'interval' }, { type: 'hiit' }, { name: 'Plancha', sets: 3, reps: '2min' }, undefined]) expect(prescribedRounds(def)).toBe(0);
  });

  it('un AMRAP o un nombre con distintas rondas en el plan se quedan como estaban', () => {
    const amrap = { name: 'A', type: 'hiit', mode: 'amrap', exercises: [{ name: 'X' }] };
    expect(mejor('A', ['18:00', '5R · 20:00'], { def: amrap })).toBe('5R · 20:00');
    const plan = (...counts) => ({ 1: { sessions: Object.fromEntries(counts.map((count, i) => [i, [{ name: 'Circuito', mode: 'rounds', count }]])) } });
    expect(mejor('Circuito', ['12:00', '3R · 14:00'], { programs: plan(5, 3) })).toBe('3R · 14:00');
    expect(mejor('Circuito', ['12:00', '3R · 14:00'], { programs: plan(3, 3) })).toBe('12:00');
  });

  it('un workout editado cuenta con sus propias rondas, y la sesión guardada manda', () => {
    const def = { name: 'Aphrodite', mode: 'workout', rounds: [1, 2, 3].map(() => ({ exercises: [{ name: 'Burpees', reps: 10 }] })) };
    const variant = workoutVariant(def);
    expect(mejor('Aphrodite', ['9:00', '3R · 10:00'], { def }, () => ({ variant }))).toBe('9:00');
    expect(mejor('Aphrodite', ['9:00', '3R · 8:00'], { def }, () => ({ variant }))).toBe('3R · 8:00');
    const db = { workouts: [{ ...hecho('Mío', 1, '2026-12-01', '9:00', { variant }), spec: [{ ...def, name: 'Mío' }] }, hecho('Mío', 2, '2026-12-02', '2R · 5:00', { variant })] };
    expect(bestTimeResult(db, 'Mío').bestStr).toBe('9:00');
  });

  it('los antiguos sin marca siguen fuera y no se escribe nada', () => {
    const db = { workouts: [hecho('Nemesis', 1, '2026-12-05', '8:00'), hecho('Nemesis', V243 + 9e6, '2026-12-20', '15:00')] };
    const antes = structuredClone(db);
    expect(bestTimeResult(db, 'Nemesis')).toMatchObject({ bestStr: '15:00', best: { rounds: 5 }, count: 1 });
    expect(db).toEqual(antes);
  });
});

describe('el panel y la ficha dicen lo mismo', () => {
  let training, settings, programs;
  const DB = (workouts, program = 'freeletics', phase = 1) => ({
    workouts, bodyLogs: [], runningLogs: [], customPrograms: [], customSessions: [], deletedIds: [], tombstones: [], program, phase, settings: {},
  });
  const panel = (db) => {
    settings.render1RMs(db);
    return Object.fromEntries([...document.querySelectorAll('#rmPanel .tile')].map(t =>
      [t.querySelector('.tile-label').textContent.split(' · ')[0], t.querySelector('.tile-value').textContent]));
  };
  const ficha = (db, s) => {
    training.populateSessions(db, { expand: true });
    document.querySelector('#trainSession').value = s;
    training.loadSessionTemplate(db, true);
    return document.querySelector('#exerciseList .prev-data').textContent;
  };

  beforeEach(async () => {
    vi.resetModules();
    localStorage.clear();
    vi.stubGlobal('fetch', async url => ({ ok: true, json: async () => JSON.parse(readFileSync(String(url), 'utf8')) }));
    vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
    document.body.innerHTML = readFileSync('app.html', 'utf8').match(/<body[^>]*>([\s\S]*)<\/body>/)[1].replace(/<script[\s\S]*?<\/script>/g, '');
    (await import('../js/ui/toast.js')).initToast();
    programs = await import('../js/programs.js');
    training = await import('../js/ui/training.js');
    settings = await import('../js/ui/settings.js');
    await programs.loadPrograms(DB([]));
    return () => vi.unstubAllGlobals();
  });

  it.each([[['5R · 20:00', '5R · 18:00', '5R · 19:00']], [['5R · 18:00', '5R · 20:00', '4R · 10:00']]])('Aphrodite %j: 18:00', (tiempos) => {
    programs.setActiveProgram('freeletics');
    const db = DB(tiempos.map((t, i) => hecho('Aphrodite', i + 1, `2026-12-0${i + 1}`, t)));
    expect(panel(db).Aphrodite).toBe('5R · 18:00');
    expect(document.querySelector('#rmPanel .tile-delta').textContent).toContain(`${tiempos.indexOf('5R · 18:00') + 1}`);
    expect(ficha(db, 'Aphrodite')).toContain('récord: 5R · 18:00');
  });

  it.each([
    [['5R · 20:00', '18:00', '5R · 19:00'], '18:00'], [['18:00', '5R · 17:00', '5R · 19:00'], '5R · 17:00'],
  ])('sin rondas, Aphrodite %j: %s', (tiempos, mejor) => {
    programs.setActiveProgram('freeletics');
    const db = DB(tiempos.map((t, i) => hecho('Aphrodite', i + 1, `2026-12-0${i + 1}`, t)));
    const antes = structuredClone(db.workouts);
    expect(panel(db).Aphrodite).toBe(mejor);
    expect(ficha(db, 'Aphrodite')).toContain(`récord: ${mejor}`);
    db.workouts.push(hecho('Aphrodite', 9, '2026-12-09', '16:00'));
    expect(ficha(db, 'Aphrodite')).toContain('tu récord');
    expect(db.workouts.slice(0, 3)).toEqual(antes);
  });

  it('parar el cronómetro en la primera ronda no deja un tiempo que parezca completo', async () => {
    programs.setActiveProgram('freeletics');
    const db = DB([]);
    training.populateSessions(db, { expand: true });
    document.querySelector('#trainSession').value = 'Aphrodite';
    training.loadSessionTemplate(db, true);
    const timer = await import('../js/ui/training-timer.js');
    const nodo = () => ({ connect() {}, start() {}, stop() {}, frequency: {}, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {} } });
    vi.stubGlobal('AudioContext', class { currentTime = 0; destination = {}; createOscillator() { return nodo(); } createGain() { return nodo(); } resume() {} });
    vi.useFakeTimers();
    try {
      timer.startExTimer(0, 'workout', programs.getPrograms()[1].sessions.Aphrodite[0]);
      vi.advanceTimersByTime(60000);
      timer.stopExTimer(false);
    } finally { vi.useRealTimers(); }
    expect(document.querySelector('#exerciseList input[data-field="reps"]').value).toMatch(/^0R · \d+:\d{2}$/);
  });

  it('otro plan: un circuito de kettlebell, las repeticiones y los kilos siguen a máximo, y el aguante no se invierte', () => {
    programs.setActiveProgram('kettlebell');
    const k = (n, i, r, x) => hecho(n, i, `2026-12-0${i}`, r, { program: 'kettlebell', ...x });
    const db = DB([
      k('Tormenta Perfecta', 1, '4R · 12:00'), k('Tormenta Perfecta', 2, '11:10'),
      k('Swing', 3, '30'), k('Swing', 4, '42'), k('Swing', 5, '35'),
      k('Plancha', 6, '2:30'), k('Plancha', 7, '1:30'),
    ], 'kettlebell');
    db.workouts.push({ ...k('Clean', 8, '5'), exercises: [{ name: 'Clean', sets: [{ kg: '20', reps: '5' }, { kg: '24', reps: '3' }] }] });
    expect(panel(db)).toEqual({ 'Tormenta Perfecta': '11:10', Swing: '42', Plancha: '2:30', Clean: '24 kg' });
  });
});
