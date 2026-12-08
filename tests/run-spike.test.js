import { describe, it, expect } from 'vitest';
import { plannedVolume, longestRecent, runSpike, capRunSegments, fmtVolumen } from '../js/run-spike.js';

const REF = new Date('2026-03-10T09:00:00');
const log = (date, min, km = 0) => ({ date, duration: min * 60, distance: km });
const tirada = (dur) => [
  { name: 'Calentamiento', mode: 'run-steady', duration: '10min', zone: 'Z1' },
  { name: 'Tirada', mode: 'run-steady', duration: dur, zone: 'Z2' },
];

describe('volumen planificado', () => {
  it('suma minutos; las series con ritmo cuentan, las de solo distancia no', () => {
    expect(plannedVolume(tirada('1h30'))).toEqual({ min: 100, km: null });
    expect(plannedVolume([{ mode: 'run-intervals', reps: 6, distance: '1km', pace: '4:30/km' }]).min).toBe(27);
    expect(plannedVolume([{ mode: 'run-intervals', reps: 12, distance: '200m', zone: 'Z5' }]).min).toBe(0);
  });
  it('en km solo si toda la sesión está en distancia', () => {
    expect(plannedVolume([{ mode: 'run-steady', distance: '18km' }]).km).toBe(18);
    expect(plannedVolume([{ mode: 'run-steady', distance: '2km' }, { mode: 'run-steady', duration: '10min' }]).km).toBeNull();
  });
});

describe('tirada pico (Frandsen 2025: >10 % sobre la más larga de 30 días)', () => {
  const db = { runningLogs: [log('2026-02-20', 80), log('2026-03-01', 90), log('2026-01-20', 150), log('2026-03-10', 200)] };

  it('la referencia es la más larga de los 30 días ANTERIORES (ni la de hoy ni las de hace más)', () => {
    expect(longestRecent(db, REF).min).toBe(90);
  });
  it('110 min sobre 90 es un salto del 22 %; el tope del +10 % es 95 min', () => {
    expect(runSpike(db, tirada('1h40'), REF)).toEqual({ unidad: 'min', plan: 110, maxima: 90, pct: 22, tope: 95 });
  });
  it('justo en el +10 % no avisa', () => {
    expect(runSpike(db, tirada('1h29'), REF)).toBeNull();
  });
  it('sin carreras en el último mes no hay referencia y no se avisa', () => {
    expect(runSpike({ runningLogs: [log('2026-01-01', 60)] }, tirada('2h'), REF)).toBeNull();
  });
  it('una salida corta no merece aviso aunque sea más larga', () => {
    expect(runSpike({ runningLogs: [log('2026-03-05', 15)] }, [{ mode: 'run-steady', duration: '25min' }], REF)).toBeNull();
  });
  it('en km cuando sesión e historial la tienen', () => {
    const d = { runningLogs: [log('2026-03-01', 80, 14)] };
    expect(runSpike(d, [{ name: 'Tirada', mode: 'run-steady', distance: '18km' }], REF)).toMatchObject({ unidad: 'km', plan: 18, maxima: 14, pct: 29, tope: 15.0 });
  });
});

describe('recortar al tope', () => {
  it('recorta la tirada, no el calentamiento', () => {
    const c = capRunSegments(tirada('1h40'), { unidad: 'min', tope: 95 });
    expect(c[0].duration).toBe('10min');
    expect(c[1].duration).toBe('1h25');
    expect(plannedVolume(c).min).toBe(95);
  });
  it('en km', () => {
    const c = capRunSegments([{ name: 'Tirada', mode: 'run-steady', distance: '18km' }], { unidad: 'km', tope: 15.5 });
    expect(c[0].distance).toBe('15.5km');
  });
  it('no toca el programa original', () => {
    const segs = tirada('2h');
    capRunSegments(segs, { unidad: 'min', tope: 60 });
    expect(segs[1].duration).toBe('2h');
  });
  it('formato legible', () => {
    expect(fmtVolumen(110, 'min')).toBe('1 h 50 min');
    expect(fmtVolumen(15.5, 'km')).toBe('15,5 km');
  });
});

describe('Quirón recibe la tirada pico en el snapshot', async () => {
  const { buildSnapshot } = await import('../js/ai/context.js');
  const { reindexCustomPrograms } = await import('../js/programs.js');
  it('una tirada de 1h30 con 60 min como la más larga del mes sale como TIRADA PICO con su tope', () => {
    const CARRERA = {
      _meta: { name: 'C', sport: 'running' }, _customId: 't-c',
      1: { name: 'Semana 1', sessions: { 'Rodaje largo': [{ name: 'Rodaje', mode: 'run-steady', duration: '1h30', zone: 'Z2' }] } },
    };
    const db = {
      workouts: [], bodyLogs: [], customPrograms: [CARRERA], program: 'arete', phase: 1,
      runningProgram: 't-c', runningWeek: 1, runningLogs: [log('2026-03-01', 60)],
      settings: { schedule: { arete: { anchors: [] }, running: { anchors: [1, 2, 3, 4, 5, 6, 7] } } },
    };
    reindexCustomPrograms(db);
    const snap = buildSnapshot(db, {}, REF);
    expect(snap).toMatch(/TIRADA PICO .*«Rodaje largo» son 1 h 30 min, \+50 % .*dejarla en 1 h 5 min/);
  });
});
