// Zancadas y sentadilla búlgara. El tronco va casi vertical, la rodilla de
// delante queda sobre el tobillo y la de atrás baja hasta rozar el suelo.

import * as THREE from 'three';
import { M, rad, lerp, clamp, v2, shoulderFrom, V3, both, hang, bench, backBar, goblet, plantedLeg, bend3, HIP_Z } from '../poses.js';
import { ankleOver, footLeg } from './flow.js';

const sm = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const LEG = M.thigh + M.shank - 0.004;

/** Lo más alta que puede ir la cadera en `x` sin estirar de más la pierna que acaba en `A`. */
const maxHip = (x, A) => A.y + Math.sqrt(Math.max(LEG ** 2 - (x - A.x) ** 2, 0));

const loadOf = (load, S, tr) => (load === 'back' ? backBar(S, tr) : load === 'goblet' ? goblet(S, tr, 0.265)
  : { props: [], track: V3(S), arms: both((k, side) => hang(S, side, tr)) });

/**
 * Zancada al frente con la derecha. s = 0 de pie con los pies juntos; s = 1 abajo.
 * @param {object} o  load: 'none' | 'back' (barra) | 'goblet' (pesa rusa) · step: largo del paso (m)
 */
export function lunge(o = {}) {
  const step = o.step ?? 0.8, x0 = -0.085 - step / 2, z = 0.1;
  const rear = v2(x0 + M.toe.dx, 0.015);
  return s => {
    const u = sm(s / 0.5), d = sm((s - 0.38) / 0.62);
    const lift = 0.09 * Math.sin(Math.PI * clamp(s / 0.5, 0, 1));
    const F = v2(lerp(x0, x0 + step, u), M.ankleH + lift);
    const pitch = lerp(0, o.pitch ?? 58, sm(s / 0.95));
    const Ar = ankleOver(rear, pitch);
    const hx = lerp(x0, x0 + step - (o.back ?? 0.4), sm(s / 0.75));
    const hy = Math.min(lerp(0.974, o.low ?? 0.5, d), maxHip(hx, F), maxHip(hx, Ar));
    const H = v2(hx, hy), tr = rad(lerp(1, o.lean ?? 6, d)), S = shoulderFrom(H, tr);
    const A = V3(F, z);
    const K = bend3(V3(H, HIP_Z), A, M.thigh, M.shank, new THREE.Vector3(1, 0.2, 0));
    const legs = { r: { A, K, toe: A.clone().add(new THREE.Vector3(M.toe.dx, M.toe.dy, 0)) }, l: footLeg(H, -1, [rear.x, rear.y, z], pitch, [1, -0.2, 0]) };
    return { H, tr, legs, ...loadOf(o.load, S, tr) };
  };
}

/** Sentadilla búlgara: el empeine de atrás sobre un banco. Los pies no se mueven. */
export function bulgarian(o = {}) {
  const h = o.bench ?? 0.4, front = v2(0.2, M.ankleH);
  const Ar = v2(-0.62, h + 0.096), toe = v2(-0.76, h + 0.066);
  const props = [bench(-0.98, -0.1, { h, len: 0.62, width: 0.4 })];
  return s => {
    const p = sm(s);
    const hx = lerp(0.03, o.hipX ?? -0.17, p);
    const H = v2(hx, Math.min(lerp(0.95, o.low ?? 0.55, p), maxHip(hx, front), maxHip(hx, Ar)));
    const tr = rad(lerp(4, o.lean ?? 16, p)), S = shoulderFrom(H, tr);
    const leg = (A, side, pole, t) => ({ A: V3(A, side * 0.1), K: bend3(V3(H, side * HIP_Z), V3(A, side * 0.1), M.thigh, M.shank, pole), toe: V3(t, side * 0.1) });
    return {
      H, tr, props, track: V3(H),
      legs: { r: leg(front, 1, new THREE.Vector3(1, 0.2, 0), v2(front.x + M.toe.dx, front.y + M.toe.dy)), l: leg(Ar, -1, new THREE.Vector3(1, -1, 0), toe) },
      arms: both((k, side) => hang(S, side, tr)),
    };
  };
}
