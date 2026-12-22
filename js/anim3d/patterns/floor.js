// Dos ejercicios que se confundían con otros en las ilustraciones: las flexiones de manos (en pino,
// no en plancha) y la elevación de piernas tumbado (no colgado de la barra).

import * as THREE from 'three';
import { M, rad, lerp, v2, shoulderFrom, V3, both, freeLeg, HIP_Z } from '../poses.js';

/**
 * Flexión en pino: el cuerpo recto boca abajo, manos algo más abiertas que los hombros y dedos al
 * frente. Al bajar, la cabeza va por delante de las manos (el trípode) y los codos hacia atrás.
 */
export function handstandPushup(o = {}) {
  const hz = o.handZ ?? 0.29, top = o.top ?? 0.52, bottom = o.bottom ?? 0.365;
  return s => {
    const S = v2(lerp(0, 0.1, s), lerp(top, bottom, s));
    const tr = Math.PI + rad(lerp(1, -4, s));
    const off = shoulderFrom(v2(0, 0), tr);
    const H = v2(S.x - off.x, S.y - off.y);
    const pose = {
      H, tr, headFollow: 0, neck: rad(lerp(6, 14, s)), overhead: true, wristMax: 100, props: [], track: V3(S),
      legs: both((k, side) => {
        // Piernas en la línea del tronco y pies en punta.
        const ang = Math.PI - (tr - Math.PI) + 0.02;
        const leg = freeLeg(H, ang, side, 0.07);
        const d = leg.A.clone().sub(leg.K).normalize();
        leg.toe = leg.A.clone().addScaledVector(d, 0.15).add(new THREE.Vector3(-0.05, 0, 0));
        return leg;
      }),
    };
    pose.arms = both((k, side) => ({
      palm: { point: new THREE.Vector3(0, 0, side * hz), down: new THREE.Vector3(0, -1, 0), fingers: new THREE.Vector3(1, 0, side * 0.2).normalize() },
      pole: new THREE.Vector3(-1, 0, side * 0.8),
    }));
    return pose;
  };
}

/**
 * Elevación de piernas: tumbado boca arriba, brazos a los lados con las palmas en el suelo, la
 * espalda pegada. Las piernas, juntas y casi rectas, van de rozar el suelo a la vertical.
 */
export function lyingLegRaise(o = {}) {
  return s => {
    const H = v2(o.x ?? -0.08, 0.112);
    const tr = -Math.PI / 2;
    const S = shoulderFrom(H, tr);
    return {
      H, tr, headFollow: 0, neck: 0, props: [], track: V3(H), wristMax: 100,
      legs: both((k, side) => freeLeg(H, rad(lerp(92, 176, s)), side, 0.075)),
      arms: both((k, side) => ({
        palm: { point: new THREE.Vector3(S.x + 0.5, 0.0, side * (HIP_Z + 0.21)), down: new THREE.Vector3(0, -1, 0), fingers: new THREE.Vector3(1, 0, 0) },
        pole: new THREE.Vector3(0, 0.3, side),
      })),
    };
  };
}
