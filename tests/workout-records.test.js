// Récords por tiempo: un solo cálculo para la insignia de la ficha y el panel Récords personales.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseTimeResult, isBetterTime, bestTimeResult, isTimeTrial } from '../js/workout-records.js';

const V243 = Date.parse('2026-12-19T10:03:00Z');
const hecho = (name, id, date, reps, { phase = 1, program = 'freeletics', ...extra } = {}) => ({
  id, date, program, phase, session: name, notes: '', exercises: [{ name, sets: [{ kg: '', reps }], ...extra }],
});

describe('leer y comparar un tiempo', () => {
  it.each([
    ['5R · 18:32', { rounds: 5, secs: 1112 }], ['18:32', { rounds: 0, secs: 1112 }],
    ['1R · 1:02:33', { rounds: 1, secs: 3753 }], ['62:33', { rounds: 0, secs: 3753 }],
    ['3:20 (R3/8)', null], ['12', null], ['', null], [undefined, null], ['2min', null],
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

  it('otro plan: un circuito de kettlebell, las repeticiones y los kilos siguen a máximo, y el aguante no se invierte', () => {
    programs.setActiveProgram('kettlebell');
    const k = (n, i, r, x) => hecho(n, i, `2026-12-0${i}`, r, { program: 'kettlebell', ...x });
    const db = DB([
      k('Tormenta Perfecta', 1, '4R · 12:00'), k('Tormenta Perfecta', 2, '4R · 11:10'),
      k('Swing', 3, '30'), k('Swing', 4, '42'), k('Swing', 5, '35'),
      k('Plancha', 6, '2:30'), k('Plancha', 7, '1:30'),
    ], 'kettlebell');
    db.workouts.push({ ...k('Clean', 8, '5'), exercises: [{ name: 'Clean', sets: [{ kg: '20', reps: '5' }, { kg: '24', reps: '3' }] }] });
    expect(panel(db)).toEqual({ 'Tormenta Perfecta': '4R · 11:10', Swing: '42', Plancha: '2:30', Clean: '24 kg' });
  });
});
