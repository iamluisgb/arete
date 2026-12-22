// Índice de animaciones 3D: nombres exactos de los planes → animación.
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { setActiveProgram, reindexCustomPrograms } from '../js/programs.js';
import { anim3dId, ANIM3D_NAMES, POR_PLAN } from '../js/anim3d/catalog.js';
import { lookupMedia, tipFor } from '../js/ui/exercise-pict.js';

describe('animaciones 3D: qué ejercicio abre cada nombre', () => {
  it('«Squat» del plan de pesa rusa es la goblet, no la sentadilla con barra', () => {
    expect(anim3dId('Squat')).toBe('kb-sentadilla');
    expect(anim3dId('Sentadilla')).toBe('squat');
    expect(anim3dId('Deadlift')).toBe('kb-deadlift');
    expect(anim3dId('Peso Muerto')).toBe('deadlift');
  });
  it('agarre y apoyo distintos, animación distinta', () => {
    expect(anim3dId('Dominada Prono')).toBe('dominada');
    expect(anim3dId('Dominada Supino')).toBe('dominada-supina');
    expect(anim3dId('Fondos Paralelas')).toBe('fondos');
    expect(anim3dId('Plancha Abdominal')).toBe('plancha');
    expect(anim3dId('Flexiones rodillas')).toBe('flexiones-rodillas');
  });
  it('el mismo nombre con otro material o sin salto no comparte animación', () => {
    expect(anim3dId('Zancadas')).toBe('zancada');
    expect(anim3dId('Desplantes con Barra')).toBe('zancada-barra');
    expect(anim3dId('Desplante')).toBe('kb-zancada');
    expect(anim3dId('Press')).toBe('kb-press');
    expect(anim3dId('Elev. Piernas a Barra')).toBe('elevacion-piernas-barra');
    expect(anim3dId('Elevación de piernas')).toBe('elevacion-piernas');
    expect(anim3dId('Burpees')).toBe('burpee');
    expect(anim3dId('Burpee sin salto')).toBe('burpee-sin-salto');
  });
  it('cada animación tiene sus cuatro fotogramas, y el service worker los precachea', () => {
    const sw = readFileSync('sw.js', 'utf8');
    for (const id of Object.keys(ANIM3D_NAMES)) for (let i = 0; i < 4; i++) {
      const f = `assets/anim3d/frames/${id}-${i}.webp`;
      expect(existsSync(f), f).toBe(true);
      expect(sw, f).toContain(`'./${f}'`);
    }
  });
  it('el mismo nombre abre lo que toca en cada plan, también en uno bifurcado', () => {
    expect(anim3dId('Clean')).toBe('clean');
    expect(anim3dId('Push Press')).toBe('push-press');
    reindexCustomPrograms({ customPrograms: [{ _customId: 'mio', _forkedFrom: 'kettlebell', _meta: { name: 'Mío' } }] });
    for (const id of ['kettlebell', 'mio']) {
      setActiveProgram(id);
      expect(anim3dId('Clean'), id).toBe('kb-clean-colgado');
      expect(anim3dId('Push Press'), id).toBe('kb-push-press');
      expect(anim3dId('Swing'), id).toBe('kb-swing');
    }
    setActiveProgram('arete');
    expect(anim3dId('Clean')).toBe('clean');
  });
  it('los seis ejercicios de Freeletics enseñan el suyo, no el que se les parece', () => {
    const media = { 'Flexiones de manos': 'flexiones-manos', 'Elevación de piernas': 'elevacion-piernas', Standups: 'standup', Sprint: 'sprint', Carrera: 'carrera', 'Burpees con salto de rana': 'burpee-rana' };
    for (const [name, id] of Object.entries(media))
      expect(lookupMedia(name).frames, name).toEqual([0, 1, 2, 3].map(i => `assets/anim3d/frames/${id}-${i}.webp`));
    // El consejo era el de la flexión de suelo y el de la elevación colgado.
    expect(tipFor('Flexiones de manos')).toMatch(/cabeza/);
    expect(tipFor('Elevación de piernas')).toMatch(/suelo/);
  });
  it('sin animación, nada', () => {
    expect(anim3dId('Zancadas caminando')).toBeNull();   // avanza: no es la zancada en el sitio
    expect(anim3dId('Fondos')).toBeNull();          // banco o paralelas: ambiguo
    expect(anim3dId('')).toBeNull();
  });
  it('cada animación del índice existe en el catálogo del motor', () => {
    const src = readFileSync('js/anim3d/exercises.js', 'utf8') + readFileSync('js/anim3d/moves.js', 'utf8');
    const ids = [...src.matchAll(/\{ id: '([^']+)'/g)].map(m => m[1]);
    expect(Object.keys(ANIM3D_NAMES).sort()).toEqual(ids.sort());
  });
  it('los nombres del índice salen en algún plan', () => {
    const names = new Set();
    const walk = x => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === 'object') { if (typeof x.name === 'string') names.add(x.name); Object.values(x).forEach(walk); } };
    for (const p of ['arete', 'freeletics', 'kettlebell']) walk(JSON.parse(readFileSync(`programs/${p}.json`, 'utf8')));
    const porPlan = new Set(Object.values(POR_PLAN).flatMap(Object.values));
    const missing = Object.entries(ANIM3D_NAMES).filter(([id, ns]) => !porPlan.has(id) && !ns.some(n => names.has(n)));
    expect(missing).toEqual([]);
  });
});
