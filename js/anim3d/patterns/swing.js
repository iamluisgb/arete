// Swing con pesa rusa: la cadera lanza y los brazos solo acompañan. s = 0 con
// la pesa entre las piernas (bisagra, no sentadilla: tibias casi verticales);
// s = 1 de pie, con la pesa a la altura del pecho.
//
//   · primero se abre la cadera y después suben los brazos: por eso el cuerpo
//     termina antes que la pesa;
//   · la bola sigue la línea de los brazos y abajo va un poco retrasada.

import * as THREE from 'three';
import { M, ANKLE_X, KB, ZAX, rad, lerp, clamp, solve, v2, add2, polar, shoulderFrom, plantedLeg, kettlebell, both, V3, reach } from '../poses.js';

const sm = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

/** @param {object} o  one: con una mano (la derecha) · back, top: ángulo de los brazos abajo y arriba (grados) */
export function swing(o = {}) {
  const stance = o.stance || { foot: 0.25, toeOut: 14 };
  const A = v2(ANKLE_X, M.ankleH);
  const x0 = shoulderFrom(add2(A, v2(0, M.shank + M.thigh)), 0).x;
  return s => {
    const d = 1 - sm(s / 0.62);
    const K = add2(A, polar(M.shank, rad(o.shank ?? 13) * d));
    const tr = rad(o.trunk ?? 62) * d - rad(1.5) * (1 - d);
    const hipOf = p => add2(K, v2(-M.thigh * Math.sin(p), M.thigh * Math.cos(p)));
    const H = hipOf(solve(p => -shoulderFrom(hipOf(p), tr).x, -lerp(x0, o.sx ?? 0.15, d), rad(-8), rad(80)));
    const S = shoulderFrom(H, tr);
    const gz = o.one ? 0 : 0.045, dz = M.shoulderZ - gz, r = Math.sqrt((reach() - 0.005) ** 2 - dz * dz);
    const a = rad(lerp(o.back ?? -26, o.top ?? 86, sm(s ** 1.15)));
    const f = v2(Math.sin(a), -Math.cos(a));
    const handle = V3(v2(S.x + r * f.x, S.y + r * f.y));
    const b = a - rad(o.lag ?? 25) * d, down = new THREE.Vector3(Math.sin(b), -Math.cos(b), 0);
    const grip = side => ({
      grip: { point: handle.clone().add(new THREE.Vector3(0, 0, side * gz)), axis: ZAX, forearm: new THREE.Vector3(-f.x, -f.y, 0), back: new THREE.Vector3(-f.y, f.x, 0) },
      pole: new THREE.Vector3(-0.3 * d, -0.4, side),
    });
    // Mano libre: acompaña por fuera, sin tocar la pesa.
    const fa = rad(lerp(-45, 38, sm(s)));
    const free = { wrist: new THREE.Vector3(S.x + 0.44 * Math.sin(fa), S.y - 0.44 * Math.cos(fa), -0.4), pole: new THREE.Vector3(-1, 0, -0.5) };
    return {
      H, tr, headFollow: 0.6, legs: both((k, side) => plantedLeg(A, K, side, stance)),
      props: [kettlebell(handle, ZAX, down)], track: handle,
      arms: o.one ? { r: grip(1), l: free } : both((k, side) => grip(side)),
    };
  };
}
