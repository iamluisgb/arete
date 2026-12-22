// Remo invertido: colgado boca arriba de una barra fija baja, talones en el
// suelo y el cuerpo en tabla. s = 0 brazos estirados; s = 1 pecho en la barra.
// Las manos y los talones no se mueven: el cuerpo gira sobre los talones.

import * as THREE from 'three';
import { M, ZAX, rad, clamp, lerp, solve, v2, shoulderFrom, V3, both, reach, rod } from '../poses.js';

const sm = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

export function invertedRow(o = {}) {
  const heel = v2(0.72, 0.07), gripZ = o.gripZ ?? 0.32, half = 0.62;
  // phi: el cuerpo sobre la horizontal; la cabeza, hacia -x.
  const body = phi => {
    const u = v2(-Math.cos(phi), Math.sin(phi)), n = v2(Math.sin(phi), Math.cos(phi));   // a la cabeza; hacia donde mira el pecho
    const at = (l, h = 0) => v2(heel.x + u.x * l + n.x * h, heel.y + u.y * l + n.y * h);
    const H = at(M.shank + M.thigh), tr = phi - Math.PI / 2;
    return { A: at(0), K: at(M.shank, 0.004), H, tr, S: shoulderFrom(H, tr), toe: at(-0.05, 0.15), at, len: M.shank + M.thigh + 0.484 };
  };
  const top = body(rad(o.phiTop ?? 33)), bar = top.at(top.len - (o.touch ?? 0.13), o.chest ?? 0.165);
  const dz = gripZ - M.shoulderZ, r = Math.sqrt((reach() - 0.002) ** 2 - dz * dz);
  const low = solve(p => -Math.hypot(body(p).S.x - bar.x, body(p).S.y - bar.y), -r, rad(2), rad(o.phiTop ?? 33));
  const props = [
    rod(new THREE.Vector3(bar.x, bar.y, -half), new THREE.Vector3(bar.x, bar.y, half)),
    ...[-1, 1].map(side => rod(new THREE.Vector3(bar.x, 0, side * half), new THREE.Vector3(bar.x, bar.y + 0.02, side * half), 0.024)),
  ];
  return s => {
    const b = body(lerp(low, rad(o.phiTop ?? 33), sm(s)));
    return {
      H: b.H, tr: b.tr, props, track: V3(b.S), headFollow: 0, retract: rad(12) * sm(s),
      legs: both((k, side) => ({ A: V3(b.A, side * 0.09), K: V3(b.K, side * 0.1), toe: V3(b.toe, side * 0.1) })),
      arms: both((k, side) => ({
        grip: { point: V3(bar, side * gripZ), axis: ZAX, forearm: new THREE.Vector3(0, -1, 0), back: new THREE.Vector3(...(o.knuckles ?? [-1, 0.3, 0])) },
        pole: new THREE.Vector3(0.35, -0.6, side * 0.35),
      })),
    };
  };
}
