import { describe, it, expect } from 'vitest';
import {
  goalA, upcomingGoals, seasonPhases, currentPhase, blockLengths, goalDomains, weeksTo,
  parseTime, fmtTime, riegel, projection, validateGoal,
} from '../js/goals.js';

const REF = new Date('2026-12-08T10:00:00');   // martes
const media = { id: 'g1', nombre: 'Media de Valencia', tipo: 'carrera', distanciaKm: 21.1, objetivo: '1:45:00', fecha: '2027-10-24', prioridad: 'A' };

describe('metas', () => {
  it('la A es la más cercana con prioridad A; las pasadas no cuentan', () => {
    const db = { goals: [media, { ...media, id: 'g0', fecha: '2026-11-01' }, { ...media, id: 'g2', prioridad: 'B', fecha: '2027-03-01' }] };
    expect(goalA(db, REF).id).toBe('g1');
    expect(upcomingGoals(db, REF).map(g => g.id)).toEqual(['g2', 'g1']);
    expect(goalA({ goals: [] }, REF)).toBeNull();
  });
  it('qué dominios trabaja cada meta', () => {
    expect(goalDomains(media)).toEqual(['cardio']);
    expect(goalDomains({ tipo: 'carrera', distanciaKm: 5 })).toEqual(['cardio', 'glyco']);
    expect(goalDomains({ tipo: 'hyrox' })).toContain('kb');
    expect(goalDomains({ tipo: 'otro', dominio: 'strength' })).toEqual(['strength']);
  });
  it('específico de 6 a 12 semanas y taper de 1 a 3 según la distancia', () => {
    expect(blockLengths({ tipo: 'carrera', distanciaKm: 10 })).toEqual({ taper: 1, especifico: 6 });
    expect(blockLengths(media)).toEqual({ taper: 2, especifico: 8 });
    expect(blockLengths({ tipo: 'carrera', distanciaKm: 42.2 })).toEqual({ taper: 3, especifico: 12 });
  });
});

describe('fases hacia atrás desde la meta', () => {
  it('base desde hoy, específico de 8 y taper de 2 que acaba la víspera', () => {
    const f = seasonPhases(media, REF);
    expect(f.map(x => x.id)).toEqual(['base', 'especifico', 'taper', 'evento']);
    expect(f[0].desde).toBe('2026-12-08');
    expect(f[0].actual).toBe(true);
    expect(f[2]).toMatchObject({ hasta: '2027-10-23', semanas: 2 });
    expect(f[1].semanas).toBe(8);
    expect(f[1].hasta < f[2].desde).toBe(true);
    expect(f[3]).toMatchObject({ desde: '2027-10-24', nombre: 'Media de Valencia' });
    expect(weeksTo(media, REF)).toBe(45);
  });
  it('sin tiempo para todo se come la base y luego el específico; el taper se queda', () => {
    const cerca = { ...media, fecha: '2027-01-12' };  // 5 semanas
    const f = seasonPhases(cerca, REF);
    expect(f.map(x => [x.id, x.semanas])).toEqual([['especifico', 3], ['taper', 2], ['evento', 0]]);
    expect(f[0].actual).toBe(true);
  });
  it('la semana en curso dentro de su fase', () => {
    const c = currentPhase({ ...media, desde: '2026-12-08' }, new Date('2026-12-23T10:00:00'));
    expect(c.fase.id).toBe('base');
    expect(c.semana).toBe(3);
  });
});

describe('proyección (Riegel)', () => {
  it('tiempos', () => {
    expect(parseTime('1:45:00')).toBe(6300);
    expect(parseTime('45:00')).toBe(2700);
    expect(parseTime('1h40')).toBe(6000);
    expect(parseTime('rápido')).toBeNull();
    expect(fmtTime(6540)).toBe('1:49:00');
    expect(fmtTime(1500)).toBe('25:00');
    expect(Math.round(riegel(3000, 10, 21.0975))).toBe(6619);
  });
  it('la mejor carrera de 3 km o más de los últimos 90 días; dice cuánto falta al objetivo', () => {
    const db = { runningLogs: [
      { date: '2026-11-20', distance: 10, duration: 3000 },
      { date: '2026-11-25', distance: 2, duration: 480 },       // demasiado corta
      { date: '2026-06-01', distance: 10, duration: 2400 },     // demasiado vieja
      { date: '2026-12-01', distance: 15, duration: 5100 },
    ] };
    const p = projection(db, media, REF);
    expect(p.base.date).toBe('2026-11-20');
    expect(p.objetivo).toBe(6300);
    expect(p.diferencia).toBe(p.segundos - 6300);
    expect(projection({ runningLogs: [] }, media, REF)).toBeNull();
    expect(projection(db, { tipo: 'hyrox', fecha: '2027-01-01' }, REF)).toBeNull();
  });
});

describe('validación del formulario', () => {
  it('pide nombre, fecha futura, tipo y distancia en carrera', () => {
    expect(validateGoal(media, REF)).toBeNull();
    expect(validateGoal({ ...media, nombre: ' ' }, REF)).toMatch(/nombre/);
    expect(validateGoal({ ...media, fecha: '2026-01-01' }, REF)).toMatch(/pasado/);
    expect(validateGoal({ ...media, distanciaKm: '' }, REF)).toMatch(/distancia/);
    expect(validateGoal({ ...media, objetivo: 'pronto' }, REF)).toMatch(/1:45:00/);
  });
});

describe('Quirón ve las metas', async () => {
  const { goalsBlock } = await import('../js/ai/context.js');
  it('la A, su temporada con la fase actual y la proyección', () => {
    const db = { goals: [{ ...media, desde: '2026-12-08' }], runningLogs: [{ date: '2026-11-20', distance: 10, duration: 3000 }], workouts: [], bodyLogs: [] };
    const txt = goalsBlock(db, REF).join('\n');
    expect(txt).toMatch(/A · Media de Valencia \(carrera\) el 2027-10-24 · 21\.1 km en 1:45:00/);
    expect(txt).toMatch(/AHORA: Base general, semana 1/);
    expect(txt).toMatch(/Proyección \(Riegel, estimación, no promesa\): 1:50:\d\d frente a 1:45:00/);
  });
});
