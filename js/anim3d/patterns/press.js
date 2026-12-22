// Patrón de press por encima de la cabeza: press militar y push press. La
// profundidad s va de 0 (rack) a 1 (bloqueo arriba).
//
//   · la barra sale de las clavículas, sube vertical por delante de la cara
//     (la cabeza se retira) y acaba sobre el mediopié, con los bíceps junto a
//     las orejas;
//   · los pies no se mueven; el tronco va en bloque y se inclina hacia atrás
//     solo lo justo para dejar pasar la barra.

import * as THREE from 'three';
import {
  M, ANKLE_X, MID_X, ZAX, rad, lerp, clamp,
  v2, add2, polar, shoulderFrom, torsoPoint, plantedLeg, barbell, both, V3,
} from '../poses.js';

const sm = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const bump = t => Math.sin(Math.PI * clamp(t, 0, 1));
const mixV = (a, b, t) => a.clone().lerp(b, t).normalize();

/**
 * Press de barra de pie.
 * @param {object} o
 *   push: push press (dip de rodillas e impulso antes de que suba la barra)
 *   stance, rackFwd, rackUp, lean, neck, gripZ: ajustes finos
 */
export function overheadPress(o = {}) {
  const stance = o.stance || { foot: 0.1, toeOut: 8 };
  const gripZ = o.gripZ ?? 0.24;
  return s => {
    const A = v2(ANKLE_X, M.ankleH);
    // Dip del push press: ~13° de rodilla, en el primer tercio.
    const d = o.push ? bump(s / 0.3) : 0;
    const p = o.push ? sm((s - 0.17) / 0.83) : sm(s);
    const th = rad(o.dipThigh ?? 5) * d, sh = rad(o.dipShank ?? 8) * d;
    const K = add2(A, polar(M.shank, sh));
    const H = add2(K, v2(-M.thigh * Math.sin(th), M.thigh * Math.cos(th)));

    // El tronco se inclina hacia atrás mientras la barra pasa por delante de la cara.
    const tr = -rad(o.lean ?? 5) * bump(p * 1.1) - rad(o.leanLock ?? 1) * p;
    const S = shoulderFrom(H, tr);

    // Barra: del rack (clavículas) al bloqueo (sobre el mediopié), vertical.
    const R = torsoPoint(S, tr, o.rackFwd ?? 0.15, o.rackUp ?? 0.05);
    const lockX = o.lockX ?? MID_X - 0.03;
    const dz = Math.abs(M.shoulderZ - gripZ);
    const lockY = S.y + Math.sqrt(Math.max((M.upper + M.fore + M.gripOff - 0.035) ** 2 - (lockX - S.x) ** 2 - dz * dz, 0));
    const y = lerp(R.y, lockY, p);
    const x = lerp(R.x, lockX, sm((p - (o.pass ?? 0.42)) / 0.35)) + (o.bulge ?? 0.03) * bump(p / 0.5);   // pasa por delante de la cara
    const bar = v2(x, y);

    const legs = both((k, side) => plantedLeg(A, K, side, stance));
    const pose = { H, tr, legs, props: [barbell(bar)], track: V3(bar), overhead: p > 0.3,
      // En el rack de press la muñeca se extiende mucho más que de pie (~100°): límite propio solo ahí.
      wristMax: p < 0.25 ? 112 : undefined,
      neck: rad(o.neck ?? 12) * bump(p * 1.1) };
    const U = (a, b) => mixV(new THREE.Vector3(...a), new THREE.Vector3(...b), p);
    // Antebrazos verticales en todo el recorrido: el codo va justo debajo de la
    // muñeca, visto de lado y de frente, y un poco por delante de la barra en el
    // rack. Con un `pole` fijo el codo se cerraba hacia dentro en el rack y se
    // abría como un poste a media subida.
    // Antebrazos verticales: el codo apunta a un punto justo debajo de la
    // muñeca (visto de lado y de frente). Con un `pole` fijo se cerraba hacia
    // dentro en el rack y se abría como un poste a media subida. `pole` es
    // relativo al hombro: twoBone se queda con su parte perpendicular a la
    // línea hombro-muñeca, que es justo la dirección hacia ese punto.
    pose.arms = both((k, side) => {
      const sh = V3(S, side * M.shoulderZ);
      // En el rack la muñeca queda por fuera y a la altura del hombro: el punto
      // se abre 10 cm para que el codo no se cierre, y se recoge al subir.
      const out = lerp(o.wristOut ?? 0.1, 0.02, sm(p / 0.4)), fwd = lerp(o.elbowFwd ?? 0.04, 0, sm(p / 0.4));
      const pole = V3(v2(bar.x + fwd, bar.y - M.fore), side * (gripZ + out)).sub(sh);
      return {
        grip: { point: V3(bar, side * gripZ), axis: ZAX,
          forearm: U([...(o.fa || [0.08, -1]), 0], [0, -1, 0]), back: U([...(o.bk || [-0.4, -0.9]), 0], [-1, -0.1, 0]) },
        pole,
      };
    });
    return pose;
  };
}
