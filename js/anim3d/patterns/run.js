// Zancada de carrera vista en una cinta: el atleta no avanza. Cada pierna recorre el mismo ciclo con
// medio de diferencia, y cada brazo va con la pierna contraria. s da una vuelta entera (0 = 1).
//
//   · apoyo de 0 a 0,35 del ciclo; el resto, la pierna va por el aire;
//   · la altura de la cadera sale del pie que está más abajo, más un poco de vuelo;
//   · corriendo suave el talón sube a media pantorrilla y la rodilla poco; en el sprint el talón llega
//     al glúteo, la rodilla a la altura de la cadera, y el tronco se inclina.

import { M, rad, v2, add2, shoulderFrom, V3, both, HIP_Z } from '../poses.js';
import { curves, toeAt, armAt } from './keyed.js';

// thigh: muslo hacia delante · knee: rodilla doblada · foot: punta arriba (+) o abajo (−), en grados.
const GAIT = {
  easy: [
    { t: 0, thigh: 24, knee: 14, foot: 4 }, { t: 0.14, thigh: 13, knee: 36, foot: 0 }, { t: 0.35, thigh: -20, knee: 16, foot: -48 },
    { t: 0.5, thigh: -10, knee: 66, foot: -72 }, { t: 0.66, thigh: 16, knee: 88, foot: -52 }, { t: 0.82, thigh: 36, knee: 66, foot: -12 },
    { t: 0.93, thigh: 32, knee: 26, foot: 6 }, { t: 1, thigh: 24, knee: 14, foot: 4 },
  ],
  sprint: [
    { t: 0, thigh: 26, knee: 24, foot: -10 }, { t: 0.14, thigh: 6, knee: 30, foot: -10 }, { t: 0.35, thigh: -28, knee: 14, foot: -58 },
    { t: 0.5, thigh: -8, knee: 92, foot: -85 }, { t: 0.64, thigh: 34, knee: 124, foot: -70 }, { t: 0.82, thigh: 76, knee: 98, foot: -8 },
    { t: 0.93, thigh: 54, knee: 48, foot: 4 }, { t: 1, thigh: 26, knee: 24, foot: -10 },
  ],
};

export function run(o = {}) {
  const sprint = !!o.sprint;
  const gait = curves(sprint ? GAIT.sprint : GAIT.easy, true);
  const lean = rad(sprint ? 14 : 6);
  return s => {
    const O = v2(0, 0);
    const fk = {};
    for (const [k, off] of [['l', 0.5], ['r', 0]]) {
      const g = gait((s + off) % 1);
      const th = rad(g.thigh), sh = rad(g.thigh - g.knee);
      const K = add2(O, v2(M.thigh * Math.sin(th), -M.thigh * Math.cos(th)));
      const A = add2(K, v2(M.shank * Math.sin(sh), -M.shank * Math.cos(sh)));
      const toe = toeAt(A, g.foot);
      fk[k] = { K, A, toe, low: Math.min(toe.y - 0.015 - 0.045 * Math.max(0, -Math.sin(rad(g.foot))), A.y - M.ankleH) };
    }
    const u = (s % 0.5) / 0.5;                          // medio ciclo: apoyo hasta 0,7 y luego vuelo
    const fly = u > 0.7 ? Math.sin(Math.PI * (u - 0.7) / 0.3) * (sprint ? 0.07 : 0.045) : 0;
    const H = v2(0, -Math.min(fk.l.low, fk.r.low) + fly);
    const S = shoulderFrom(H, lean);
    const at = (p, side) => V3(add2(p, H), side * HIP_Z * 0.9);
    return {
      H, tr: lean, headFollow: 0.8, props: [], track: V3(H),
      legs: both((k, side) => ({ K: at(fk[k].K, side), A: at(fk[k].A, side), toe: at(fk[k].toe, side) })),
      arms: both((k, side) => {
        // Adelante cuando la pierna de su lado está atrás.
        const swing = -Math.cos(2 * Math.PI * (s + (k === 'l' ? 0.5 : 0) + 0.1));
        const flex = swing * (sprint ? 52 : 32) + (sprint ? 2 : -6);
        return armAt(S, lean, side, flex, sprint ? 92 + 12 * swing : 88, { out: 0.05, wristZ: 0.2 - 0.05 * swing });
      }),
    };
  };
}
