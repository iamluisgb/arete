// Ida y vuelta con Areté Run (docs/PLAN-ARETE-RUN.md · R0). Los fixtures de
// tests/fixtures/run-handoff/ son el contrato: Areté Run tiene una copia y prueba
// contra lo mismo.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  encodePayload, decodePayload, readHash, encodeInts, decodeInts, packRoute, unpackRoute,
  buildSessionPayload, readSessionPayload, validateRun, runToPayload, runToLog, zoneTimesFrom,
  findRunDuplicate, SESSION_PREFIX, RUN_PREFIX, MAX_CHARS,
} from '../js/run-handoff.js';
import { judgeRun } from '../js/week-review.js';
import { reindexCustomPrograms } from '../js/programs.js';

const fixture = n => JSON.parse(readFileSync(resolve('tests/fixtures/run-handoff', n), 'utf8'));
const SESION = fixture('session-series.json');
const CARRERA = fixture('run-series.json');

describe('codec', () => {
  it('ida y vuelta con gzip', async () => {
    const raw = await encodePayload(SESION);
    expect(raw).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(await decodePayload(raw)).toEqual(SESION);
  });
  it('lee también el paquete sin gzip (marca 0)', async () => {
    const json = new TextEncoder().encode(JSON.stringify({ a: 1 }));
    const bytes = new Uint8Array([0, ...json]);
    const raw = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(await decodePayload(raw)).toEqual({ a: 1 });
  });
  it('readHash solo con su prefijo y con algo detrás', () => {
    expect(readHash('#run=abc', RUN_PREFIX)).toBe('abc');
    expect(readHash('#run=', RUN_PREFIX)).toBeNull();
    expect(readHash('#s=abc', RUN_PREFIX)).toBeNull();
    expect(readHash('#s=abc', SESSION_PREFIX)).toBe('abc');
  });
  it('enteros con signo y ruta', () => {
    const ints = [0, 1, -1, 4041678, -370379, 65520, 0];
    expect(decodeInts(encodeInts(ints))).toEqual(ints);
    expect(() => decodeInts('_')).toThrow();
    const coords = [[40.41678, -3.70379, 655.2, 0], [40.41702, -3.70331, 656, 5000]];
    expect(unpackRoute(packRoute(coords))).toEqual(coords);
  });
  it('una hora a un punto por segundo cabe en el enlace', async () => {
    const coords = Array.from({ length: 3600 }, (_, i) => [
      40.4 + Math.sin(i / 300) * 0.01 + (i % 7) * 1e-5, -3.7 + i * 2.7e-5, 650 + Math.sin(i / 50) * 8, i * 1000,
    ]);
    const run = { ...validateRun(CARRERA).run, route: { coords }, hr5s: Array.from({ length: 720 }, (_, i) => 130 + (i % 40)) };
    const raw = await encodePayload(runToPayload(run));
    expect(raw.length).toBeLessThan(MAX_CHARS);
    const vuelta = validateRun(await decodePayload(raw)).run;
    expect(vuelta.route.coords).toHaveLength(3600);
    expect(vuelta.route.coords[1800][0]).toBeCloseTo(coords[1800][0], 4);
  });
});

describe('ida: la sesión', () => {
  it('buildSessionPayload produce el fixture (Z1 sin tope pasa a null)', () => {
    const p = buildSessionPayload({
      ...SESION,
      paceZones: SESION.zones.pace.map(z => ({ ...z, max: z.max ?? Infinity })),
      hrZones: SESION.zones.hr,
    });
    expect(p).toEqual(SESION);
    expect(readSessionPayload(p)).toBe(p);
  });
  it('se queda solo con los campos de tramo conocidos', () => {
    const p = buildSessionPayload({ session: 'X', date: '2026-12-09', segments: [{ name: 'R', mode: 'run-steady', duration: '40min', interno: 1, zone: '' }] });
    expect(p.segments).toEqual([{ name: 'R', mode: 'run-steady', duration: '40min' }]);
  });
  it('rechaza lo que no es una sesión', () => {
    expect(() => readSessionPayload({ v: 1, kind: 'run' })).toThrow();
    expect(() => readSessionPayload({ v: 1, kind: 'session', segments: [] })).toThrow();
  });
});

describe('vuelta: la carrera', () => {
  it('valida el fixture', () => {
    const { run, error } = validateRun(CARRERA);
    expect(error).toBeUndefined();
    expect(run.laps.filter(l => l.kind === 'work')).toHaveLength(8);
    expect(run.route.coords).toHaveLength(4);
    expect(run.rpe).toBe(8);
    expect(run.partial).toBe(true);
  });
  it('dice por qué no la acepta', () => {
    expect(validateRun({ ...CARRERA, v: 2 }).error).toMatch(/Versión 2/);
    expect(validateRun({ ...CARRERA, date: 'ayer' }).error).toMatch(/fecha/);
    expect(validateRun({ ...CARRERA, distance: 0, duration: 0 }).error).toMatch(/distancia/);
    expect(validateRun({ ...CARRERA, route: { lat: '_', lon: '_' } }).error).toMatch(/cortada/);
  });
  it('limpia valores fuera de rango en vez de guardarlos', () => {
    const { run } = validateRun({ ...CARRERA, hr: 900, rpe: 14, sensacion: 'x'.repeat(1000), laps: [{ kind: 'raro', time: -5 }] });
    expect(run.hr).toBeNull();
    expect(run.rpe).toBeNull();
    expect(run.sensacion).toHaveLength(300);
    expect(run.laps[0]).toMatchObject({ kind: 'segment', time: 0 });
  });
  it('runToLog tiene la forma de una importada, con vueltas, esfuerzo y splits', () => {
    const { run } = validateRun({ ...CARRERA, laps: [...CARRERA.laps, { kind: 'km', time: 300, pace: 300 }] });
    const log = runToLog(run, { id: 7, type: 'intervalos' });
    expect(log).toMatchObject({ id: 7, source: 'arete-run', session: '10×400m', week: 3, rpe: 8, partial: true, runId: CARRERA.id, type: 'intervalos' });
    expect(log.splits).toEqual([{ km: 1, time: 300, pace: 300 }]);
    expect(log.hrTimeSeries).toHaveLength(10);
  });
  it('zonas de pulso desde la serie de 5 s', () => {
    expect(zoneTimesFrom([120, 165, 175, 0], SESION.zones.hr)).toEqual({ Z1: 0, Z2: 5, Z3: 0, Z4: 5, Z5: 5 });
  });
  it('duplicados: mismo id de Areté Run, o misma fecha y distancia', () => {
    const { run } = validateRun(CARRERA);
    expect(findRunDuplicate([{ runId: CARRERA.id, date: '2020-01-01', distance: 1 }], run)).toBeTruthy();
    expect(findRunDuplicate([{ date: run.date, distance: run.distance + 0.02 }], run)).toBeTruthy();
    expect(findRunDuplicate([{ date: run.date, distance: run.distance + 1 }], run)).toBeNull();
  });
});

describe('juzgar una sesión de series', () => {
  const PLAN = {
    _meta: { name: 'C', sport: 'running' }, _customId: 't-hand',
    3: { name: 'S3', sessions: { '10×400m': SESION.segments, Rodaje: [{ name: 'R', mode: 'run-steady', duration: '40min', zone: 'Z2' }] } },
  };
  const db = { customPrograms: [PLAN], runningProgram: 't-hand', runningWeek: 3, workouts: [], runningLogs: [] };
  reindexCustomPrograms(db);

  it('por series hechas y ritmo, no por volumen', () => {
    const { run } = validateRun(CARRERA);
    const log = runToLog(run, { id: 1, program: 't-hand', week: 3 });
    // 4 manuales cuentan 400 m; las otras, lo medido (395/405): 3200 m en 800 s → 4:10.
    expect(judgeRun(db, log)).toEqual({ estado: 'parcial', detalle: '8 de 10 series, a 4:10 de media (objetivo 4:10)' });
  });
  it('con todas las series, hecha aunque dure menos de lo planificado', () => {
    const laps = Array.from({ length: 10 }, (_, i) => ({ kind: 'work', i: i + 1, time: 98, distance: 400, planned: 400 }));
    const { run } = validateRun({ ...CARRERA, duration: 1500, laps });
    expect(judgeRun(db, runToLog(run, { id: 2, program: 't-hand', week: 3 })).estado).toBe('hecha');
  });
  it('sin vueltas (un GPX) se juzga por volumen como antes', () => {
    expect(judgeRun(db, { session: '10×400m', program: 't-hand', week: 3, duration: 600 }).detalle).toMatch(/min/);
  });
});
