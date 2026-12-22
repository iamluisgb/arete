// Abdominales en el suelo, boca arriba: sit-up, crunch y elevación de piernas.
// La cadera no se mueve del suelo. El sit-up sube el tronco entero; el crunch
// solo despega las escápulas; en la elevación el tronco se queda quieto.

import * as THREE from 'three';
import { M, rad, lerp, clamp, v2, shoulderFrom, V3, both, bend3, flatFoot, HIP_Z } from '../poses.js';

const sm = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const HIP_Y = 0.115, FLAT_TR = -88;

/** Rodillas dobladas y pies planos en el suelo. */
const bentLegs = (H, footX = 0.42) => both((k, side) => {
  const A = new THREE.Vector3(H.x + footX, M.ankleH, side * 0.13);
  return { A, K: bend3(V3(H, side * HIP_Z), A, M.thigh, M.shank, new THREE.Vector3(0, 1, side * 0.05)), toe: flatFoot(A, side, 5) };
});

/** Puños junto a las sienes y codos abiertos: la cabeza no cuelga de las manos. */
const temples = () => both((k, side) => ({
  on: 'Head', off: new THREE.Vector3(-0.01, 0.05, side * 0.235), pole: new THREE.Vector3(0.05, 0, side), rests: true,
}));

/**
 * @param {object} o
 *   to: inclinación final del tronco (grados; -88 = tumbado) · curl: flexión de la columna a mitad y al final
 */
function trunkRaise(o) {
  const H = v2(o.hipX, HIP_Y), legs = bentLegs(H, o.footX);
  return s => {
    const p = sm(s);
    const curl = rad(o.curlMid * Math.sin(Math.PI * Math.min(p * o.lead, 1)) + o.curlEnd * p);
    const tr = rad(lerp(FLAT_TR, o.to, p)) ;
    return { H, tr, curl, legs, headFollow: 0, neck: -rad(o.chin) * sm(p * 3), props: [], track: V3(shoulderFrom(H, tr)), arms: temples() };
  };
}
export const situp = (o = {}) => trunkRaise({ hipX: -0.12, to: -6, footX: 0.5, curlMid: 26, curlEnd: 14, lead: 1, chin: 8, ...o });
export const crunch = (o = {}) => trunkRaise({ hipX: 0.05, to: FLAT_TR, curlMid: 0, curlEnd: 46, lead: 1, chin: 8, ...o });

/** Elevación de piernas: rectas, de rozar el suelo a la vertical; manos planas junto a la cadera. */
export function legRaise(o = {}) {
  const H = v2(o.hipX ?? 0, HIP_Y), tr = rad(FLAT_TR), S = shoulderFrom(H, tr);
  return s => {
    const a = rad(lerp(o.from ?? 5, o.to ?? 86, sm(s))), bend = rad(4);
    const d1 = v2(Math.cos(a + bend / 2), Math.sin(a + bend / 2)), d2 = v2(Math.cos(a - bend / 2), Math.sin(a - bend / 2));
    const K = v2(H.x + d1.x * M.thigh, H.y + d1.y * M.thigh), A = v2(K.x + d2.x * M.shank, K.y + d2.y * M.shank);
    // Pie relajado: la punta, a unos 40° de la tibia, hacia la cabeza.
    const toe = v2(A.x + 0.12 * d2.x - 0.1 * d2.y, A.y + 0.12 * d2.y + 0.1 * d2.x);
    return {
      H, tr, headFollow: 0, props: [], track: V3(A),
      legs: both((k, side) => ({ A: V3(A, side * 0.075), K: V3(K, side * 0.085), toe: V3(toe, side * 0.075) })),
      arms: both((k, side) => ({
        palm: { point: new THREE.Vector3(S.x + 0.5, 0.004, side * 0.3), fingers: new THREE.Vector3(1, 0, side * 0.05), down: new THREE.Vector3(0, -1, 0) },
        pole: new THREE.Vector3(0, 0.2, side),
      })),
    };
  };
}
