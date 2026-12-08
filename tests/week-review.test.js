import { describe, it, expect } from 'vitest';
import { mondayOf, lastWeekReview, weeklyLoad, daysSinceTraining, comeback } from '../js/week-review.js';
import { reindexCustomPrograms } from '../js/programs.js';

const REF = new Date('2026-12-09T10:00:00');   // miércoles; semana pasada: 30 nov – 6 dic
const FUERZA = {
  _meta: { name: 'F' }, _customId: 't-f',
  1: { name: 'Base', sessions: { A: [{ name: 'Sentadilla', sets: 3, reps: '5' }, { name: 'Press', sets: 3, reps: '5' }, { name: 'Remo', sets: 3, reps: '8' }] } },
};
const CARRERA = {
  _meta: { name: 'C', sport: 'running' }, _customId: 't-c',
  1: { name: 'S1', sessions: { Tirada: [{ name: 'Rodaje', mode: 'run-steady', duration: '1h', zone: 'Z2' }] } },
};
const sets = n => Array.from({ length: n }, () => ({ kg: '60', reps: '5' }));
const base = (over = {}) => {
  const db = {
    workouts: [], runningLogs: [], customPrograms: [FUERZA, CARRERA], program: 't-f', phase: 1,
    runningProgram: 't-c', runningWeek: 1,
    settings: { schedule: { arete: { anchors: [1, 3, 5] }, running: { anchors: [2, 4, 7] } } }, ...over,
  };
  reindexCustomPrograms(db);
  return db;
};

describe('la semana pasada', () => {
  it('lunes de la semana', () => {
    expect(mondayOf(REF)).toBe('2026-12-07');
  });
  it('fuerza completa o parcial; carrera dentro de ±20 %, parcial por debajo, más larga se dice', () => {
    const db = base({
      workouts: [
        { date: '2026-11-30', program: 't-f', phase: 1, session: 'A', exercises: [{ name: 'Sentadilla', sets: sets(3) }, { name: 'Press', sets: sets(3) }, { name: 'Remo', sets: sets(3) }] },
        { date: '2026-12-02', program: 't-f', phase: 1, session: 'A', exercises: [{ name: 'Sentadilla', sets: sets(3) }, { name: 'Press', sets: [{ kg: '', reps: '' }] }, { name: 'Remo', sets: [] }] },
        { date: '2026-12-08', session: 'A', exercises: [] },   // esta semana: fuera
      ],
      runningLogs: [
        { date: '2026-12-01', session: 'Tirada', week: 1, program: 't-c', duration: 50 * 60 },
        { date: '2026-12-03', session: 'Tirada', week: 1, program: 't-c', duration: 40 * 60 },
        { date: '2026-12-06', session: 'Tirada', week: 1, program: 't-c', duration: 80 * 60 },
      ],
    });
    const r = lastWeekReview(db, REF);
    expect(r.desde).toBe('2026-11-30');
    expect(r.items.map(i => [i.date, i.estado])).toEqual([
      ['2026-11-30', 'hecha'], ['2026-12-01', 'hecha'], ['2026-12-02', 'parcial'], ['2026-12-03', 'parcial'], ['2026-12-06', 'hecha'],
    ]);
    expect(r.items[1].detalle).toMatch(/50 min \(-17 %\), dentro de margen/);
    expect(r.items[2].detalle).toBe('1 de 3 ejercicios');
    expect(r.items[3].detalle).toBe('40 de 60 min (-33 %)');
    expect(r.items[4].detalle).toMatch(/\+33 %: alargarla no la convierte/);
    expect(r.previstas).toBe(6);
    expect(r.sinHacer).toBe(1);
  });
});

describe('carga en dos carriles', () => {
  it('minutos de carrera y series escritas por semana; marca la descarga', () => {
    const db = base({
      workouts: [{ date: '2026-12-01', deload: true, exercises: [{ name: 'X', sets: [...sets(2), { kg: '', reps: '' }] }] }],
      runningLogs: [{ date: '2026-12-02', duration: 1800 }, { date: '2026-12-08', duration: 2700 }],
    });
    const w = weeklyLoad(db, 3, REF);
    expect(w.map(x => x.weekStart)).toEqual(['2026-11-23', '2026-11-30', '2026-12-07']);
    expect(w[1]).toMatchObject({ runMin: 30, sets: 2, deload: true });
    expect(w[2]).toMatchObject({ runMin: 45, sets: 0, deload: false });
  });
});

describe('volver de un parón', () => {
  it('a partir de 14 días y con plan de carrera pasado de la semana 1 ofrece repetir la anterior', () => {
    const db = base({ runningWeek: 4, runningLogs: [{ date: '2026-11-20', duration: 1800 }] });
    expect(daysSinceTraining(db, REF)).toBe(19);
    expect(comeback(db, REF)).toEqual({ dias: 19, semanas: 2, semana: 4, repetir: 3, ultimo: '2026-11-20' });
  });
  it('no aplica con menos de 14 días, en la semana 1 o si ya ha entrenado hoy', () => {
    expect(comeback(base({ runningWeek: 4, runningLogs: [{ date: '2026-12-01', duration: 1 }] }), REF)).toBeNull();
    expect(comeback(base({ runningWeek: 1, runningLogs: [{ date: '2026-11-01', duration: 1 }] }), REF)).toBeNull();
    expect(comeback(base({ runningWeek: 4, runningLogs: [{ date: '2026-11-01', duration: 1 }, { date: '2026-12-09', duration: 1 }] }), REF)).toBeNull();
  });
});
