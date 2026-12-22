// El motor de movimientos (js/anim3d/patterns/flow.js): lo que promete a quien
// escribe un ejercicio solo con datos. Los choques contra la malla se miden en
// el navegador: npm run anim3d -- check.
import { describe, it, expect } from 'vitest';
import { flow } from '../js/anim3d/patterns/flow.js';
import { MOVES, tuned } from '../js/anim3d/moves.js';
import { TUNED } from '../js/anim3d/moves.tuned.js';
import { M } from '../js/anim3d/poses.js';
import { dePie, suelo, plancha, hombrosEnPlancha } from '../js/anim3d/postures.js';

const S = [...Array(41).keys()].map(i => i / 40);

describe('motor de movimientos', () => {
  for (const mv of MOVES) {
    const pose = flow(tuned(mv.keys, TUNED[mv.id]), mv.opts);
    it(`${mv.id}: huesos de su longitud, rodillas sobre el suelo y nada que salte`, () => {
      let last = null;
      for (const s of S) {
        const p = pose(s);
        for (const k of ['l', 'r']) {
          expect(p.legs[k].K.distanceTo(p.legs[k].A)).toBeCloseTo(M.shank, 3);
          expect(p.legs[k].K.y).toBeGreaterThan(0.03);
          const h = p.arms[k].grip || p.arms[k].palm;
          expect(Number.isFinite(h.point.x + h.point.y + h.point.z)).toBe(true);
          if (last) expect(p.legs[k].K.distanceTo(last.legs[k].K), `rodilla ${k} en s=${s}`).toBeLessThan(0.2);
        }
        last = p;
      }
    });
    it(`${mv.id}: el autoajuste apunta a posturas que existen`, () => {
      for (const path of Object.keys(TUNED[mv.id] || {})) {
        const [i, part, field] = path.split('.');
        expect(field ? mv.keys[i]?.[part]?.[field] : mv.keys[i]?.[part], path).toBeTruthy();
      }
    });
  }

  it('un ajuste viejo sobre una postura que ya no existe se ignora: no tumba el catálogo', () => {
    const keys = [{ s: 0, ...dePie() }];
    expect(tuned(keys, { '3.handL.p': [0, 0, 0], '0.H': [0, 1] })[0].H).toEqual([0, 1]);
  });

  it('un apoyo no patina, y si no llega cede la cadera', () => {
    const x = hombrosEnPlancha().x;
    const pose = flow([{ s: 0, ...plancha(0.51), hand: suelo(x, 0.25) }, { s: 1, ...plancha(0.62), hand: suelo(x, 0.25) }]);
    for (const s of S) {
      const p = pose(s);
      expect(p.arms.r.palm.point.x).toBeCloseTo(x, 4);
      expect(p.arms.r.palm.point.y).toBeCloseTo(0, 4);
    }
    expect(pose(1).H.y).toBeLessThan(plancha(0.62).H[1]);
  });

  it('el brazo libre sube en arco: a mitad de camino sigue estirado', () => {
    const brazo = y => ({ p: [0.01, y, 0.02], at: 'S', f: [0, y, 0.1], d: [0, 0, -1] });
    const pose = flow([{ s: 0, ...dePie(), hand: brazo(-0.54) }, { s: 0.5, ...dePie(), hand: { ...brazo(0.01), p: [0.54, 0, 0.02] } }, { s: 1, ...dePie(), hand: brazo(0.54) }], { overhead: true });
    const hombro = s => { const p = pose(s); return p.arms.r.palm.point.distanceTo({ x: p.H.x - 0.029, y: p.H.y + 0.484, z: M.shoulderZ }); };
    for (const s of S) expect(hombro(s)).toBeGreaterThan(0.5);
  });
});
