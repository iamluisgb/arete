import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadPrograms, reindexCustomPrograms, getProgramById, sameProgram } from '../js/programs.js';
import {
  applyOps, diffPlan, currentPlan, previewProposal, addProposal, acceptProposal, rejectProposal,
  withdrawProposal, pendingProposals, proposalState, restorePlanSnapshot, planRevisions, restoreRevision,
  validateLane, PROPOSAL,
} from '../js/plan-edit.js';

const read = f => JSON.parse(readFileSync(new URL('../' + f, import.meta.url), 'utf8'));
const FILES = {
  'programs.json': read('programs.json'),
  'programs/arete.json': read('programs/arete.json'),
  'programs/kettlebell.json': read('programs/kettlebell.json'),
  'programs/freeletics.json': read('programs/freeletics.json'),
  'programs/running/media-maraton-1h40.json': read('programs/running/media-maraton-1h40.json'),
};
const NOW = Date.parse('2026-12-08T10:00:00Z');

const FUERZA = () => ({
  _meta: { name: 'Mi fuerza' },
  1: { name: 'Base', weeks: 4, sessions: { A: [{ name: 'Sentadilla', sets: 4, reps: '5' }, { name: 'Press de Banca', sets: 3, reps: '5' }], B: [{ name: 'Peso Muerto', sets: 2, reps: '5' }] } },
  2: { name: 'Fuerza', weeks: 4, sessions: { A: [{ name: 'Sentadilla', sets: 5, reps: '3' }] } },
});
const CARRERA = () => ({
  _meta: { name: 'Mi carrera', sport: 'running' },
  1: { name: 'Semana 1', sessions: { Rodaje: [{ name: 'Rodaje', mode: 'run-steady', duration: '40min', zone: 'Z2' }] } },
  2: { name: 'Semana 2', sessions: { Rodaje: [{ name: 'Rodaje', mode: 'run-steady', duration: '45min', zone: 'Z2' }] } },
  3: { name: 'Semana 3', sessions: { Rodaje: [{ name: 'Rodaje', mode: 'run-steady', duration: '50min', zone: 'Z2' }] } },
});

function base(over = {}) {
  const db = {
    workouts: [], runningLogs: [], goals: [], tombstones: [], planProposals: [],
    customPrograms: [{ ...FUERZA(), _customId: 'c-f' }, { ...CARRERA(), _customId: 'c-c' }],
    program: 'c-f', phase: 2, runningProgram: 'c-c', runningWeek: 3,
    settings: { schedule: { arete: { anchors: [1, 3, 5] }, running: { anchors: [2, 4, 7] } } },
    ...over,
  };
  reindexCustomPrograms(db);
  return db;
}

beforeAll(async () => {
  await loadPrograms({ customPrograms: [] }, { fetchJSON: async url => FILES[url] || null });
});

describe('operaciones', () => {
  it('cambia series, añade un ejercicio del catálogo y cambia días; el diff se lee solo', () => {
    const db = base();
    const antes = currentPlan(db);
    const r = applyOps(antes, [
      { op: 'update_exercise', lane: 'strength', phase: 1, session: 'A', exercise_name: 'Sentadilla', changes: { sets: 3 } },
      { op: 'add_exercise', lane: 'strength', phase: 1, session: 'B', exercise: { name: 'Dominadas', sets: 3, reps: '8' } },
      { op: 'update_exercise', lane: 'running', phase: 3, session: 'Rodaje', index: 0, changes: { duration: '45min' } },
      { op: 'set_days', lane: 'running', days: [6, 2, 4] },
    ]);
    expect(r.error).toBeUndefined();
    expect(diffPlan(antes, r.plan)).toEqual([
      'Fuerza · Fase 1 · A: Sentadilla 4×5 → Sentadilla 3×5',
      'Fuerza · Fase 1 · B: añade Dominadas 3×8',
      'Carrera · Semana 3 · Rodaje: Rodaje 50min Z2 → Rodaje 45min Z2',
      'Carrera · días: M·J·D → M·J·S',
    ]);
    // El plan de partida no se toca.
    expect(antes.strength[1].sessions.A[0].sets).toBe(4);
  });

  it('un ejercicio inventado se rechaza con el motivo; uno que ya estaba en el plan no se revalida', () => {
    const db = base();
    const r = applyOps(currentPlan(db), [{ op: 'add_exercise', lane: 'strength', phase: 1, session: 'A', exercise: { name: 'Trabajo de pierna', sets: 3, reps: '10' } }]);
    expect(r.error).toMatch(/«Trabajo de pierna» no está en el catálogo/);
    const plan = currentPlan(db);
    plan.strength[1].sessions.A.push({ name: 'Ejercicio propio', sets: 1, reps: '5' });
    expect(applyOps(plan, [{ op: 'update_exercise', lane: 'strength', phase: 1, session: 'A', exercise_name: 'Sentadilla', changes: { sets: 3 } }]).error).toBeUndefined();
  });

  it('dice qué operación falla y por qué', () => {
    const db = base();
    expect(applyOps(currentPlan(db), [{ op: 'remove_session', lane: 'strength', phase: 2, session: 'A' }]).error)
      .toBe('operación 1 (remove_session): es la única sesión de la fase: quita la fase o cámbiala');
    expect(applyOps(currentPlan(db), [{ op: 'update_exercise', lane: 'strength', phase: 1, session: 'C', exercise_name: 'X', changes: {} }]).error)
      .toMatch(/no hay sesión «C» \(hay: A, B\)/);
    expect(applyOps(currentPlan(db), [{ op: 'set_session', lane: 'running', phase: 1, session: 'Series', exercises: [{ name: 'Series', reps: 6 }] }]).error)
      .toMatch(/necesita mode run-steady o run-intervals/);
    expect(applyOps(currentPlan(db), [{ op: 'set_days', lane: 'strength', days: [1, 1] }]).error).toMatch(/repetidos/);
  });

  it('quitar una semana renumera para que sigan seguidas', () => {
    const r = applyOps(currentPlan(base()), [{ op: 'remove_phase', lane: 'running', phase: 2 }]);
    expect(Object.keys(r.plan.running).filter(k => k !== '_meta')).toEqual(['1', '2']);
    expect(r.plan.running[2].sessions.Rodaje[0].duration).toBe('50min');
  });

  it('valida un plan de carrera que no lo es', () => {
    expect(validateLane(FUERZA(), 'running')).toMatch(/sport = "running"/);
    expect(validateLane({ ...CARRERA(), 5: CARRERA()[1] }, 'running')).toMatch(/seguidas desde la 1/);
  });
});

describe('propuestas', () => {
  const edit = { operations: [{ op: 'update_exercise', lane: 'strength', phase: 2, session: 'A', exercise_name: 'Sentadilla', changes: { sets: 4 } }], reason: 'Dos semanas sin completar las cinco series.', source: 'coach' };

  it('proponer no toca el plan; aceptar lo versiona sin volver al principio y se deshace', () => {
    const db = base();
    const { proposal } = addProposal(db, 'edit', edit, { autor: 'Claude', now: NOW });
    expect(proposal.resumen).toEqual(['Fuerza · Fase 2 · A: Sentadilla 5×3 → Sentadilla 4×3']);
    expect(getProgramById('c-f')[2].sessions.A[0].sets).toBe(5);

    const r = acceptProposal(db, proposal.id, { now: NOW + 1000 });
    expect(r.error).toBeUndefined();
    reindexCustomPrograms(db);
    expect(getProgramById('c-f')[2].sessions.A[0].sets).toBe(4);
    expect(db.phase).toBe(2);
    expect(db.runningWeek).toBe(3);
    expect(proposal.estado).toBe('aceptada');
    expect(planRevisions(db)[0]).toMatchObject({ lane: 'strength', autor: 'Claude' });

    restorePlanSnapshot(db, r.snapshot, NOW + 2000);
    reindexCustomPrograms(db);
    expect(getProgramById('c-f')[2].sessions.A[0].sets).toBe(5);
  });

  it('se reaplica sobre el plan del momento: si ya no encaja, lo dice', () => {
    const db = base();
    const { proposal } = addProposal(db, 'edit', edit, { autor: 'Claude', now: NOW });
    db.customPrograms[0][2].sessions = { B: [{ name: 'Peso Muerto', sets: 3, reps: '3' }] };
    reindexCustomPrograms(db);
    expect(acceptProposal(db, proposal.id, { now: NOW }).error).toMatch(/ya no encaja: .*no hay sesión «A»/);
    expect(proposal.estado).toBe('pendiente');
  });

  it('editar un plan de fábrica lo bifurca y el bloque sigue siendo el mismo', () => {
    const db = base({ program: 'arete', phase: 1, customPrograms: [] });
    const { proposal, error } = addProposal(db, 'edit', {
      operations: [{ op: 'update_exercise', lane: 'strength', phase: 1, session: 'Sesión A', exercise_name: 'Sentadilla', changes: { sets: 4 } }],
      reason: 'Más volumen de pierna.',
    }, { autor: 'Claude', now: NOW });
    expect(error).toBeUndefined();
    acceptProposal(db, proposal.id, { now: NOW });
    reindexCustomPrograms(db);
    expect(db.program).toMatch(/^custom_/);
    expect(getProgramById(db.program)._forkedFrom).toBe('arete');
    expect(sameProgram('arete', db.program)).toBe(true);
    expect(getProgramById('arete')[1].sessions['Sesión A'][0].sets).toBe(3);
  });

  it('plan nuevo completo: dos carriles, días y meta A; empieza de cero', () => {
    const db = base();
    const args = {
      name: 'Media de marzo sin perder fuerza', strength: FUERZA(), running: 'mediaMaraton1h40',
      days: { strength: [1, 4], running: [2, 3, 6] }, reason: 'Meta en marzo.', source: 'coach',
      goal: { nombre: 'Media de Sevilla', tipo: 'carrera', distanciaKm: 21.0975, fecha: '2027-03-07', objetivo: '1:45:00' },
    };
    const { proposal, error } = addProposal(db, 'plan', args, { autor: 'Claude', now: NOW });
    expect(error).toBeUndefined();
    expect(proposal.resumen[0]).toBe('Plan nuevo «Media de marzo sin perder fuerza»');
    expect(proposal.resumen.join('\n')).toMatch(/Carrera: «Media Maratón 1h40» \(de fábrica\)/);
    acceptProposal(db, proposal.id, { now: NOW });
    expect(db.runningProgram).toBe('mediaMaraton1h40');
    expect(db.runningWeek).toBe(1);
    expect(db.phase).toBe(1);
    expect(db.program).not.toBe('c-f');
    expect(db.settings.schedule.running.anchors).toEqual([2, 3, 6]);
    expect(db.goals[0]).toMatchObject({ nombre: 'Media de Sevilla', prioridad: 'A' });
    expect(db.plan).toMatchObject({ nombre: 'Media de marzo sin perder fuerza', carrera: 'mediaMaraton1h40', meta: db.goals[0].id, autor: 'Claude' });
  });

  it('sin motivo no hay propuesta; caducan, se rechazan con respuesta y solo el autor retira', () => {
    const db = base();
    expect(addProposal(db, 'edit', { ...edit, reason: '' }).error).toMatch(/falta reason/);
    const { proposal } = addProposal(db, 'edit', edit, { autor: 'Claude', now: NOW });
    expect(proposalState(proposal, NOW + (PROPOSAL.caducaDias + 1) * 864e5)).toBe('caducada');
    expect(withdrawProposal(db, proposal.id, 'Hermes', NOW).error).toMatch(/propias/);
    rejectProposal(db, proposal.id, 'Esa semana viajo', NOW);
    expect(proposal).toMatchObject({ estado: 'rechazada', respuesta: 'Esa semana viajo' });
    expect(pendingProposals(db, NOW)).toEqual([]);
  });

  it('meta: cambiar una existente se resume con el antes y el después', () => {
    const db = base({ goals: [{ id: 'g1', uid: 'g1', nombre: '10K', tipo: 'carrera', distanciaKm: 10, fecha: '2027-01-10', prioridad: 'A', desde: '2026-12-01' }] });
    const r = previewProposal(db, 'goal', { id: 'g1', goal: { fecha: '2027-02-14' } }, { ref: new Date(NOW) });
    expect(r.resumen).toEqual(['Meta: A · 10K · 2027-01-10 → A · 10K · 2027-02-14']);
  });

  it('restaurar una versión anterior deja la actual como versión', () => {
    const db = base();
    const { proposal } = addProposal(db, 'edit', edit, { autor: 'Claude', now: NOW });
    acceptProposal(db, proposal.id, { now: NOW });
    restoreRevision(db, 'strength', 0, { now: NOW + 5 });
    reindexCustomPrograms(db);
    expect(getProgramById('c-f')[2].sessions.A[0].sets).toBe(5);
    expect(planRevisions(db).filter(r => r.lane === 'strength')).toHaveLength(2);
  });
});
