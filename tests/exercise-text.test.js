// Lo que leen Quirón y el MCP de cada ejercicio del plan. Antes solo salían series × repeticiones y
// un workout por rondas era «Nemesis ?×?».
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { exerciseText, roundsText } from '../js/exercise-text.js';
import { makeToolExecutor } from '../js/ai/tools.js';

const fases = (f) => { const { _meta, ...p } = JSON.parse(readFileSync(`programs/${f}.json`, 'utf8')); return p; };
const detalle = (f) => makeToolExecutor({ workouts: [] }, { getPrograms: () => fases(f) })('get_program_detail', {});

describe('get_program_detail', () => {
  it.each(['freeletics', 'arete', 'kettlebell'])('%s: ningún ejercicio sale sin objetivo, ni como objeto', async (f) => {
    const t = await detalle(f);
    expect(t).not.toMatch(/\?|undefined|null|\[object|NaN/);
    expect(t.length).toBeLessThan(16000);   // el tope de una respuesta del MCP (MAX_CHARS)
  });

  it('todos los ejercicios de todas las rondas, con su cantidad', async () => {
    const lineas = (await detalle('freeletics')).split('\n');
    for (const fase of Object.values(fases('freeletics'))) for (const [s, [ex]] of Object.entries(fase.sessions)) {
      if (ex.mode !== 'workout') continue;
      const l = lineas.find(x => x.startsWith(`  ${s}: `));
      expect(l, s).toContain(`${ex.rounds.length} ronda`);
      for (const e of ex.rounds.flatMap(r => r.exercises)) {
        if (!e.isRest) expect(l, s).toContain(e.name);
        expect(l, `${s} · ${e.name}`).toContain(String(e.duration || e.reps));
      }
      if (ex.rest) expect(l, s).toContain(`descanso ${ex.rest} entre rondas`);
    }
  });

  it('rondas que cambian, iguales, con distancias, y descansos dentro o entre rondas', async () => {
    const t = await detalle('freeletics');
    expect(t).toContain('\n  Nemesis: 5 rondas: Crunches 50-40-30-20-10, Escaladores 10-20-30-40-50\n');
    expect(t).toContain('Hermes: 4 rondas iguales: Sprint 2×20 m, Flexiones 10, descanso 30s, Sprint 2×20 m, Flexiones 10, descanso 30s, Sprint 2×20 m · descanso 60s entre rondas');
    expect(t).toContain('Persephone: 3 rondas: Zancadas 30-20-10, Burpees 30-20-10, Elevación de piernas 30-20-10, descanso al acabar cada ronda 30s-20s');
    expect(t).toContain('AMRAP 12min: Burpees 5');
    const k = await detalle('kettlebell');
    expect(k).toContain('Tormenta Perfecta: 4 rondas de High Pull 30s, Snatch 30s, Squat en Rack 30s, Swing 1 Mano 30s · descanso 30s entre rondas');
    expect(k).toContain('intervalos 4min (30s de trabajo, 30s de descanso)');
  });
});

describe('formato', () => {
  it('rondas distintas entre sí: una a una, juntando las iguales', () => {
    const r = (...exs) => ({ exercises: exs });
    const a = { name: 'Burpees', reps: 10 }, b = { name: 'Plancha', duration: '30s' };
    expect(roundsText([r(a), r(a), r(b, { name: 'Descanso', duration: '20s', isRest: true }, a)]))
      .toBe('3 rondas (rondas 1-2: Burpees 10; ronda 3: Plancha 30s, descanso 20s, Burpees 10)');
  });
  it('las series y las carreras se escriben como siempre', () => {
    expect(exerciseText({ name: 'Sentadilla', sets: 3, reps: '5', kg: 100, rest: '3min' })).toBe('Sentadilla 3×5 · 100 kg · desc. 3min');
    expect(exerciseText({ name: 'Series', mode: 'run-intervals', reps: 10, distance: '400m', zone: 'Z5', recovery: '90s' })).toBe('Series 10×400m (rec. 90s) Z5');
  });
});
